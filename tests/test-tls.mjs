import { execFileSync } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after } from 'node:test';
import { getCACertificates, setDefaultCACertificates } from 'node:tls';
import { verifyLanTls, verifyLoopbackTls, wifiName } from '../plugin/lib/lan-tls.mjs';
import { opensslPath } from '../plugin/lib/host-tls.mjs';

// The node:test worker alone trusts its ephemeral loopback fixture. No real
// server identity, password, global insecure-TLS flags or OS trust changes.
const dir = mkdtempSync(join(tmpdir(), 'remotedsh-loopback-'));
const previous = getCACertificates();
after(() => {
  setDefaultCACertificates(previous);
  if (resolve(dir) !== dir || !dir.startsWith(join(tmpdir(), 'remotedsh-loopback-'))) throw Error('Bad fixture directory');
  rmSync(dir, { recursive: true, force: true });
});
const issue = args => execFileSync(opensslPath(), ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', ...args],
  { cwd: dir, stdio: 'pipe', windowsHide: true, timeout: 5000 });
issue(['-keyout', 'ca.key', '-out', 'ca.pem', '-days', '2', '-subj', '/CN=RemoteDSH test CA',
  '-addext', 'basicConstraints=critical,CA:TRUE,pathlen:0', '-addext', 'keyUsage=critical,keyCertSign,cRLSign']);
const root = readFileSync(join(dir, 'ca.pem'));
export const testCa = new X509Certificate(root);
export const testWifiName = wifiName(testCa);
// Verify a real LAN identity through the production path. Bind only its second,
// loopback SAN for socket tests; LAN configuration still rejects loopback.
const ip = '192.168.2.5';
issue(['-CA', 'ca.pem', '-CAkey', 'ca.key', '-keyout', 'test.key', '-out', 'test.pem', '-days', '1', '-subj', '/CN=RemoteDSH tests',
  '-addext', `subjectAltName=IP:127.0.0.1,IP:${ip},DNS:${testWifiName}`, '-addext', 'extendedKeyUsage=serverAuth',
  '-addext', 'basicConstraints=critical,CA:FALSE']);
const identity = verifyLanTls(ip, readFileSync(join(dir, 'test.pem')), readFileSync(join(dir, 'test.key')), root);
export const testTls = { ...identity, ip: '127.0.0.1' };
issue(['-CA', 'ca.pem', '-CAkey', 'ca.key', '-keyout', 'lo.key', '-out', 'lo.pem', '-days', '1', '-subj', '/CN=localhost',
  '-addext', 'subjectAltName=IP:127.0.0.1,IP:::1,DNS:localhost', '-addext', 'extendedKeyUsage=serverAuth',
  '-addext', 'basicConstraints=critical,CA:FALSE']);
export const testLoopbackTls = { ...verifyLoopbackTls(readFileSync(join(dir, 'lo.pem')), readFileSync(join(dir, 'lo.key')), root), renewAt: Infinity };
setDefaultCACertificates([...previous, root.toString()]);
