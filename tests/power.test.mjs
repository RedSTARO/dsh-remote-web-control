import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createPower } from '../plugin/lib/power.mjs';

// No system power command is run, even on a host with all helpers installed.
class Child extends EventEmitter {
  stdin = Object.assign(new EventEmitter(), { end: () => { this.ends += 1; }, unref() {} });
  stderr = Object.assign(new EventEmitter(), { unref() {} });
  ends = 0;
  signals = [];
  unref() { this.unreferenced = true; }
  kill(signal) { this.signals.push(signal); }
}

function fixture(platform) {
  const calls = [], warnings = [];
  const power = createPower({ platform, warn: message => warnings.push(message), launch(exe, args, options) {
    const child = new Child();
    if (options.stdio[0] === 'ignore') child.stdin = null;
    calls.push({ exe, args, options, child });
    return child;
  } });
  return { power, calls, warnings };
}

test('macOS binds idle protection to the Host PID and holds the display only by request', async () => {
  const { power, calls, warnings } = fixture('darwin');
  power.start();
  power.start({ turnOffDisplay: false });
  assert.equal(calls.length, 1);
  const { exe, args, options, child } = calls[0];
  assert.equal(exe, '/usr/bin/caffeinate');
  assert.deepEqual(args, ['-i', '-w', String(process.pid)]);
  assert.deepEqual(options.stdio, ['ignore', 'ignore', 'pipe']);
  assert.equal(child.unreferenced, true);
  const stopping = power.stop();
  assert.equal(power.stop(), stopping);
  assert.deepEqual(child.signals, ['SIGTERM']);
  child.emit('close', null, 'SIGTERM');
  await stopping;
  power.start({ turnOffDisplay: false });
  assert.deepEqual(calls[1].args, ['-i', '-d', '-w', String(process.pid)]);
  const next = power.stop();
  calls[1].child.emit('close', 0);
  await next;
  assert.deepEqual(warnings, []);
});

test('Linux limits the lock to idle and binds it to stdin until stopped', async () => {
  const { power, calls, warnings } = fixture('linux');
  assert.equal(power.stop(), undefined);
  power.start({ turnOffDisplay: false });
  power.start();
  const { exe, args, options, child } = calls[0];
  assert.equal(exe, '/usr/bin/systemd-inhibit');
  assert.deepEqual(args.filter(arg => arg.startsWith('--what=')), ['--what=idle']);
  assert.ok(args.includes('--no-ask-password'));
  assert.equal(args.at(-1), '/bin/cat');
  assert.deepEqual(options.stdio, ['pipe', 'ignore', 'pipe']);
  assert.ok(!options.shell && !options.detached);
  assert.equal(child.unreferenced, true);
  const stopping = power.stop();
  assert.equal(power.stop(), stopping);
  power.start();
  assert.equal(calls.length, 1);
  assert.equal(child.ends, 1);
  child.stdin.emit('error', new Error('EPIPE'));
  child.emit('close', 0);
  await stopping;
  assert.deepEqual(child.signals, []);
  assert.equal(power.stop(), undefined);
  assert.deepEqual(warnings, []);
});

test('older systemd-inhibit can retry once on the unsupported option, never on denial or after stop', async () => {
  const { power, calls, warnings } = fixture('linux');
  const optionError = "systemd-inhibit: unrecognized option '--no-ask-password'";
  power.start();
  calls[0].child.stderr.emit('data', optionError);
  calls[0].child.emit('close', 1);
  assert.deepEqual(calls[1].args, calls[0].args.slice(1));
  calls[1].child.stderr.emit('data', optionError);
  calls[1].child.emit('close', 1);
  assert.equal(calls.length, 2);
  power.start();
  calls[2].child.stderr.emit('data', 'Failed to inhibit: Access denied');
  calls[2].child.emit('close', 1);
  assert.equal(calls.length, 3);
  assert.match(warnings[1], /Access denied/u);
  power.start();
  calls[3].child.stderr.emit('data', optionError);
  const stopping = power.stop();
  calls[3].child.emit('close', 1);
  await stopping;
  assert.equal(calls.length, 4);
  assert.equal(warnings.length, 2);
});

test('missing, denied or prematurely closed helpers do not fail the listener', () => {
  const { power, calls, warnings } = fixture('linux');
  power.start();
  calls[0].child.emit('error', new Error('ENOENT'));
  calls[0].child.emit('close', -2);
  assert.match(warnings[0], /ENOENT/u);
  assert.equal(power.stop(), undefined);
  power.start();
  calls[1].child.emit('close', 1);
  assert.match(warnings[1], /exited unexpectedly/u);
  const denied = createPower({ platform: 'darwin', warn: message => warnings.push(message), launch() { throw new Error('EACCES'); } });
  denied.start();
  assert.equal(denied.stop(), undefined);
  assert.match(warnings[2], /EACCES/u);
});

test('a spawn failure before stdio initialization is safe even during disposal', async () => {
  const child = new EventEmitter();
  const warnings = [];
  const power = createPower({ platform: 'linux', launch: () => child, warn: message => warnings.push(message) });
  power.start();
  const stopping = power.stop();
  child.emit('error', new Error('EMFILE'));
  child.emit('close', -1);
  await stopping;
  assert.equal(power.stop(), undefined);
  assert.deepEqual(warnings, []);
});

test('a stalled helper is terminated and its timeout cannot affect a later run', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { power, calls, warnings } = fixture('linux');
  power.start();
  const stopping = power.stop();
  t.mock.timers.tick(1000);
  assert.deepEqual(calls[0].child.signals, ['SIGKILL']);
  calls[0].child.emit('close', null, 'SIGKILL');
  await stopping;
  power.start();
  const next = power.stop();
  calls[1].child.emit('close', 0);
  await next;
  t.mock.timers.tick(1000);
  assert.deepEqual(calls[1].child.signals, []);
  assert.deepEqual(warnings, []);
});

test('the factory retains Windows behavior and does not guess on unsupported hosts', async () => {
  const { power, calls } = fixture('win32');
  power.start({ turnOffDisplay: false });
  assert.match(calls[0].exe, /\\powershell\.exe$/iu);
  assert.match(Buffer.from(calls[0].args.at(-1), 'base64').toString('utf16le'), /::Run\(3000, \$false\)/u);
  const stopping = power.stop();
  calls[0].child.emit('close', 0);
  await stopping;
  const other = fixture('freebsd');
  other.power.start();
  assert.equal(other.power.stop(), undefined);
  assert.deepEqual(other.calls, []);
});
