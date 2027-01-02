import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { lstat } from 'node:fs/promises';
import { dirname, isAbsolute, join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const windows = process.platform === 'win32';
const systemRoot = process.env.SystemRoot || 'C:\\Windows';

// The CA must never be handed to a binary found in a workspace or the current
// working directory. Use installed system tools, without shell expansion.
export function opensslPath() {
  const paths = windows
    ? [...new Set([process.env.ProgramW6432, process.env.ProgramFiles, 'C:\\Program Files'])]
      .filter(p => p && isAbsolute(p)).flatMap(p => [join(p, 'OpenSSL-Win64/bin/openssl.exe'),
        join(p, 'OpenSSL-Win32/bin/openssl.exe'), join(p, 'Git/usr/bin/openssl.exe')])
    : [...(process.platform === 'darwin' ? ['/opt/homebrew/opt/openssl@3/bin/openssl', '/usr/local/opt/openssl@3/bin/openssl'] : []),
      '/usr/bin/openssl', '/bin/openssl', '/usr/local/bin/openssl', '/data/data/com.termux/files/usr/bin/openssl'];
  const binary = paths.find(p => existsSync(p));
  if (!binary) throw new Error('未找到 OpenSSL，请安装 OpenSSL 3（Windows 也支持安装在 Program Files 的 Git）');
  return binary;
}

export async function openssl(dir, args) {
  const binary = opensslPath();
  const env = windows ? { SystemRoot: systemRoot, PATH: `${dirname(binary)};${join(systemRoot, 'System32')}` }
    : { PATH: '/usr/bin:/bin', LC_ALL: 'C' };
  try {
    return (await run(binary, args, { cwd: dir, windowsHide: true, timeout: 8000, env })).stdout;
  } catch { throw new Error('无法签发 HTTPS 证书，请检查 OpenSSL 和本机密钥'); }
}

// Windows does not implement getuid()/POSIX modes. Check NTFS identities by
// SID, not by localized account names. No file content is sent to PowerShell.
const checkAcl = `
$ErrorActionPreference = 'Stop'
$sid = [System.Security.Principal.SecurityIdentifier]
$user = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$trusted = @($user, 'S-1-5-18', 'S-1-5-32-544')
foreach ($name in ($env:REMOTE_TLS_FILES -split ',')) {
  $path = if ($name -eq '.') { $env:REMOTE_TLS_DIR } else { Join-Path $env:REMOTE_TLS_DIR $name }
  $item = Get-Item -LiteralPath $path -Force
  if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { exit 1 }
  $acl = Get-Acl -LiteralPath $path
  if ($acl.GetOwner($sid).Value -notin $trusted) { exit 1 }
  $allowed = @($acl.GetAccessRules($true, $true, $sid) | Where-Object { $_.AccessControlType -eq 'Allow' })
  if (!$allowed.Count) { exit 1 }
  foreach ($rule in $allowed) { if ($rule.IdentityReference.Value -notin $trusted) { exit 1 } }
}`;

export async function checkPrivate(dir, files = []) {
  const invalid = () => new Error('请检查证书目录和密钥的权限：仅限本人及受信任的系统管理员访问');
  for (const name of ['.', ...files]) {
    const st = await lstat(join(dir, name));
    if (!(name === '.' ? st.isDirectory() : st.isFile())) throw invalid();
    if (!windows && (typeof process.getuid !== 'function' || st.uid !== process.getuid() || (st.mode & 0o077))) throw invalid();
  }
  if (!windows) return;
  try {
    const ps = join(systemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe');
    await run(ps, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', checkAcl], {
      windowsHide: true, timeout: 8000, env: { ...process.env, REMOTE_TLS_DIR: dir, REMOTE_TLS_FILES: ['.', ...files].join(',') },
    });
  } catch { throw invalid(); }
}
