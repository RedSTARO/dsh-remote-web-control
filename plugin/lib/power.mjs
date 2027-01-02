import { spawn } from 'node:child_process';
import { createWindowsPower } from './windows-power.mjs';

/** Hold a temporary idle-sleep request for the lifetime of a remote listener. */
export function createPower({ platform = process.platform, launch = spawn, warn = console.warn } = {}) {
  if (platform === 'win32') return createWindowsPower({ platform, launch, warn });
  if (platform !== 'darwin' && platform !== 'linux') return { start() {}, stop() {} };

  const linux = platform === 'linux';
  const executable = linux ? '/usr/bin/systemd-inhibit' : '/usr/bin/caffeinate';
  const report = message => warn(`[remote-web] ${executable}: ${message}`);
  let helper;

  function run(args) {
    let child;
    try {
      child = launch(executable, args, {
        stdio: [linux ? 'pipe' : 'ignore', 'ignore', 'pipe'],
        env: { LC_ALL: 'C' },
      });
    } catch (error) {
      report(error.message);
      return;
    }
    const active = { child, stopping: false };
    helper = active;
    let diagnostic = '';
    // On spawn failure Node can return a ChildProcess without any stdio.
    const onError = error => { diagnostic = error.message; };
    child.on('error', onError);
    child.stdin?.on('error', () => {}); // The helper can exit before stop closes its pipe.
    child.stderr?.on('error', onError);
    child.stderr?.on('data', chunk => { diagnostic = (diagnostic + chunk).slice(0, 1024); });
    active.closed = new Promise(resolve => {
      child.once('close', (code, signal) => {
        clearTimeout(active.timeout);
        helper = undefined;
        resolve();
        if (active.stopping) return;
        // Older systemd-inhibit releases predate interactive authorization and
        // its opt-out flag. Never retry a denied request or a stopped listener.
        if (linux && args[0] === '--no-ask-password' && /(?:unrecognized|unknown) option.*--no-ask-password/u.test(diagnostic)) {
          run(args.slice(1));
          return;
        }
        report(diagnostic.trim() || `exited unexpectedly (${signal ?? code})`);
      });
    });
    // An idle helper must not keep the Host alive. Both requests also end if
    // the Host exits without disposing the controller (pipe EOF / watched PID).
    child.unref?.();
    child.stdin?.unref?.();
    child.stderr?.unref?.();
  }

  return {
    start({ turnOffDisplay = true } = {}) {
      if (helper) return;
      if (linux) {
        // Only inhibit logind's idle action, not manual sleep, shutdown or lid
        // handling. cat exits on EOF, releasing the lock with no detached job.
        run(['--no-ask-password', '--what=idle', '--who=DSH', '--why=Remote web access is active', '/bin/cat']);
      } else {
        // Allow the usual display timeout by default; never force a display off.
        run(['-i', ...(turnOffDisplay === false ? ['-d'] : []), '-w', String(process.pid)]);
      }
    },
    stop() {
      const active = helper;
      if (!active) return;
      if (!active.stopping) {
        active.stopping = true;
        // Also cover a helper still waiting for the system bus during shutdown.
        active.timeout = setTimeout(() => active.child.kill('SIGKILL'), 1000);
        if (linux) active.child.stdin?.end();
        else active.child.kill('SIGTERM');
      }
      return active.closed;
    },
  };
}
