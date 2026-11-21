import { spawn } from 'node:child_process';
import { win32 } from 'node:path';

// Run on one OS thread: Windows drops the idle-sleep request when that thread exits.
// A pending read doubles as a cancellable display-off timer and a parent lifetime signal.
const script = turnOffDisplay => String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.IO;
using System.Runtime.InteropServices;

public static class RemoteWebPower {
    private const uint Continuous = 0x80000000;
    private const uint SystemRequired = 0x00000001;
    private const uint DisplayRequired = 0x00000002;

    [DllImport("kernel32.dll")]
    private static extern uint SetThreadExecutionState(uint flags);

    [DllImport("user32.dll", EntryPoint = "SendNotifyMessageW")]
    private static extern bool SendNotifyMessage(IntPtr window, uint message, UIntPtr wParam, IntPtr lParam);

    public static void Run(int delayMs, bool turnOffDisplay) {
        // Besides blocking idle sleep, keep the display awake when it is not turned off.
        uint flags = Continuous | SystemRequired | (turnOffDisplay ? 0u : DisplayRequired);
        if (SetThreadExecutionState(flags) == 0)
            throw new InvalidOperationException("Could not prevent Windows idle sleep.");
        try {
            var stop = Console.OpenStandardInput().ReadAsync(new byte[1], 0, 1);
            if (turnOffDisplay && !stop.Wait(delayMs)) {
                // HWND_BROADCAST, WM_SYSCOMMAND, SC_MONITORPOWER, power off.
                if (!SendNotifyMessage(new IntPtr(0xffff), 0x0112, new UIntPtr(0xf170), new IntPtr(2)))
                    Console.Error.WriteLine("Could not turn off Windows displays.");
                stop.Wait();
            } else {
                stop.Wait();
            }
        } finally {
            SetThreadExecutionState(Continuous);
        }
    }
}
'@
[RemoteWebPower]::Run(3000, ${turnOffDisplay ? '$true' : '$false'})
`;

/** Best-effort, Windows-only power management for a running remote listener. */
export function createWindowsPower({ platform = process.platform, launch = spawn, warn = console.warn } = {}) {
  let helper;
  return {
    start({ turnOffDisplay = true } = {}) {
      if (platform !== 'win32' || helper) return;
      const encodedScript = Buffer.from(script(turnOffDisplay === true), 'utf16le').toString('base64');
      const executable = win32.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      try {
        const child = launch(executable, ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', encodedScript], {
          windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'],
        });
        const active = { child, stopping: false };
        helper = active;
        // An early exit can break the stdin pipe while we are closing it.
        child.stdin.on('error', () => {});
        child.stderr.on('data', (chunk) => {
          if (!active.stopping) warn(`[remote-web] Windows power helper: ${String(chunk).trim()}`);
        });
        active.closed = new Promise((resolve) => {
          child.once('error', (error) => {
            if (!active.stopping) warn(`[remote-web] Windows power helper: ${error.message}`);
          });
          child.once('close', (code) => {
            if (helper === active) helper = undefined;
            if (!active.stopping) warn(`[remote-web] Windows power helper exited unexpectedly (${code})`);
            resolve();
          });
        });
      } catch (error) {
        warn(`[remote-web] Windows power helper: ${error.message}`);
      }
    },
    stop() {
      if (!helper) return;
      if (!helper.stopping) {
        helper.stopping = true;
        const active = helper;
        active.child.stdin.end();
        // Bound cleanup if PowerShell is still compiling or cannot read the pipe.
        const timeout = setTimeout(() => active.child.kill(), 1000);
        void active.closed.then(() => clearTimeout(timeout));
      }
      return helper.closed;
    },
  };
}
