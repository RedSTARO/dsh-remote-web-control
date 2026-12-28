import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after } from 'node:test';
import { getCACertificates, setDefaultCACertificates } from 'node:tls';

// The node:test worker alone trusts its ephemeral loopback fixture. No real
// server identity, password, global insecure-TLS flags or OS trust changes.
const dir = mkdtempSync(join(tmpdir(), 'remotedsh-loopback-'));
const previous = getCACertificates();
after(() => {
  setDefaultCACertificates(previous);
  if (resolve(dir) !== dir || !dir.startsWith(join(tmpdir(), 'remotedsh-loopback-'))) throw Error('Bad fixture directory');
  rmSync(dir, { recursive: true, force: true });
});
export const testWifiName = 'remotedsh-123456abcdef.local';
execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes',
  '-keyout', 'test.key', '-out', 'test.pem', '-days', '1', '-subj', '/CN=RemoteDSH tests',
  '-addext', `subjectAltName=IP:127.0.0.1,DNS:${testWifiName}`, '-addext', 'extendedKeyUsage=serverAuth'], { cwd: dir, stdio: 'pipe' });
export const testTls = { ip: '127.0.0.1', cert: readFileSync(join(dir, 'test.pem')), key: readFileSync(join(dir, 'test.key')) };
setDefaultCACertificates([...previous, testTls.cert.toString()]);
