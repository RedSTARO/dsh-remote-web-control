import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSecureContext } from 'node:tls';
import { X509Certificate } from 'node:crypto';
import { loadLanTls, verifyLanTls, verifyLoopbackTls, wifiName } from '../plugin/lib/lan-tls.mjs';
import { interfaceTls, loopbackTls, wifiTls } from '../plugin/lib/wifi.mjs';
import { provisionKeys } from '../plugin/provision.mjs';
import { openssl } from '../plugin/lib/host-tls.mjs';
import { normalizeDomain } from '../plugin/lib/domain.mjs';

async function legacyIdentity(dir, ip, input = '') {
  if (process.platform !== 'win32') {
    execFileSync('sh', [fileURLToPath(new URL('../plugin/provision.sh', import.meta.url)), ip, input], {
      env: { ...process.env, REMOTEDSH_TLS_DIR: dir }, stdio: 'pipe', timeout: 6000,
    });
    return;
  }
  // Reproduce the original IP-only certificate for migration tests without
  // a shell, /dev/stdin or POSIX chmod on Windows.
  const domain = normalizeDomain(input);
  await provisionKeys(dir);
  await openssl(dir, ['req', '-new', '-x509', '-key', 'server.key', '-CA', 'ca.pem', '-CAkey', 'ca.key',
    '-days', '365', '-subj', `/CN=${ip}`, '-out', 'server.pem', '-addext', 'basicConstraints=critical,CA:FALSE',
    '-addext', 'extendedKeyUsage=serverAuth', '-addext', `subjectAltName=IP:${ip}${domain ? `,DNS:${domain}` : ''}`]);
  writeFileSync(join(dir, 'lan.json'), JSON.stringify({ ip }));
}

test('provisioning reuses the dedicated CA, binds the right SAN and fails closed', { timeout: 30000 }, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'remotedsh-identity-'));
  t.after(() => {
    assert.equal(resolve(dir), dir);
    assert.ok(dir.startsWith(join(tmpdir(), 'remotedsh-identity-')));
    rmSync(dir, { recursive: true, force: true });
  });
  const ip = '192.168.2.5';
  const issue = (directory = dir, domain) => legacyIdentity(directory, ip, domain);
  assert.throws(() => loadLanTls(dir));
  await issue();
  const root = readFileSync(join(dir, 'ca.pem'));
  const first = loadLanTls(dir);
  assert.equal(first.ip, ip);
  assert.ok(createSecureContext(first));
  const der = readFileSync(join(dir, 'RemoteDSH-LAN-CA.cer'));
  assert.deepEqual(Buffer.from(first.caCertificate.derBase64, 'base64'), der);
  assert.equal(first.caCertificate.fingerprint256, new X509Certificate(der).fingerprint256);
  // A PEM bundle is not a download. Extra blocks must never enter the DER.
  const bundle = Buffer.concat([root, first.key]);
  assert.deepEqual(verifyLanTls(ip, first.cert, first.key, bundle).caCertificate, first.caCertificate);
  const other = join(dir, 'other');
  await issue(other);
  const independent = loadLanTls(other);
  assert.notEqual(independent.caCertificate.filename, first.caCertificate.filename);
  assert.notEqual(independent.caCertificate.fingerprint256, first.caCertificate.fingerprint256);
  assert.throws(() => verifyLanTls(ip, first.cert, first.key, readFileSync(join(other, 'ca.pem'))), /证书/u);
  await assert.rejects(issue(dir, 'example.com,DNS:other.test'));
  await issue(dir, 'Office.Example.com');
  const second = loadLanTls(dir);
  assert.equal(new X509Certificate(second.cert).checkHost('office.example.com'), 'office.example.com');
  assert.deepEqual(readFileSync(join(dir, 'ca.pem')), root);
  assert.notDeepEqual(second.cert, first.cert);
  assert.deepEqual(second.caCertificate, first.caCertificate);
  assert.ok(createSecureContext(second));
  writeFileSync(join(dir, 'lan.json'), JSON.stringify({ ip: '192.168.2.6' }));
  assert.throws(() => loadLanTls(dir), /证书/);
});

test('Wi-Fi migrates old IP-only leaves and reissues for a different address without replacing the CA', {
  timeout: 60000,
}, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'remotedsh-roam-'));
  t.after(() => {
    assert.equal(resolve(dir), dir);
    assert.ok(dir.startsWith(join(tmpdir(), 'remotedsh-roam-')));
    rmSync(dir, { recursive: true, force: true });
  });
  const first = '192.168.2.5', next = '10.42.0.10';
  await legacyIdentity(dir, first);
  const root = readFileSync(join(dir, 'ca.pem'));
  const ca = new X509Certificate(root);
  const expected = wifiName(ca);
  assert.match(expected, /^remotedsh-[0-9a-f]{12}\.local$/u);
  const original = loadLanTls(dir);
  const local = await loopbackTls(dir);
  const localLeaf = new X509Certificate(local.cert);
  assert.equal(local.loopback, true);
  assert.equal(local.ip, '127.0.0.1');
  assert.ok(localLeaf.verify(ca.publicKey));
  assert.equal(localLeaf.checkHost('localhost', { subject: 'never' }), 'localhost');
  assert.ok(localLeaf.checkIP('::1'));
  assert.ok(localLeaf.checkIP('127.0.0.1'));
  assert.equal(localLeaf.checkIP(first), undefined);
  assert.equal(localLeaf.checkHost(expected), undefined);
  assert.deepEqual(local.caCertificate, original.caCertificate);
  assert.deepEqual(loadLanTls(dir).cert, original.cert);
  assert.throws(() => verifyLoopbackTls(original.cert, original.key, root), /回环/u);
  await assert.rejects(wifiTls('127.0.0.1', dir));
  const upgraded = await wifiTls(first, dir);
  assert.notDeepEqual(original.cert, upgraded.cert);
  assert.equal(upgraded.localName, expected);
  assert.equal(new X509Certificate(upgraded.cert).checkHost(expected), expected);
  assert.deepEqual((await wifiTls(first, dir)).cert, upgraded.cert, 'unchanged IP must not cause re-signing');
  const changed = await wifiTls(next, dir);
  const leaf = new X509Certificate(changed.cert);
  assert.equal(changed.localName, expected);
  assert.deepEqual(changed.caCertificate, original.caCertificate);
  assert.ok(leaf.verify(ca.publicKey));
  assert.equal(leaf.checkHost(expected), expected);
  assert.equal(leaf.checkIP(next), next);
  assert.equal(leaf.checkIP(first), undefined);
  assert.equal(leaf.checkIP('127.0.0.1'), undefined);
  assert.equal(leaf.checkHost('localhost'), undefined);
  assert.deepEqual((await loopbackTls(dir)).cert, local.cert);
  assert.equal(loadLanTls(dir).ip, next);
  assert.deepEqual(readFileSync(join(dir, 'ca.pem')), root);
  assert.ok(Date.now() < changed.renewAt && changed.renewAt < changed.expires);
  for (const issue of [
    (ip, domain) => wifiTls(ip, dir, domain),
    (ip, domain) => interfaceTls([ip, '127.0.0.1', '::1'], dir, domain),
  ]) {
    const name = 'home.example.com';
    await assert.rejects(issue(first, `${name},DNS:other.test`));
    const named = await issue(first, name);
    assert.equal(new X509Certificate(named.cert).checkHost(name), name);
    assert.deepEqual((await issue(first, name)).cert, named.cert);
    const moved = new X509Certificate((await issue(next, name)).cert);
    assert.equal(moved.checkHost(name), name);
    assert.equal(moved.checkIP(first), undefined);
    const changedName = new X509Certificate((await issue(next, 'office.example.com')).cert);
    assert.equal(changedName.checkHost(name), undefined);
    assert.equal(changedName.checkHost('office.example.com'), 'office.example.com');
    const cleared = await issue(next, '');
    assert.equal(new X509Certificate(cleared.cert).checkHost('office.example.com'), undefined);
    assert.deepEqual(cleared.caCertificate, original.caCertificate);
  }
  await assert.rejects(wifiTls('0.0.0.0', dir));
  assert.equal(loadLanTls(dir).ip, next);
  writeFileSync(join(dir, 'lan.json'), 'not a LAN configuration');
  assert.deepEqual((await loopbackTls(dir)).cert, local.cert, 'invalid LAN state cannot prevent local access');
  assert.equal(readFileSync(join(dir, 'lan.json'), 'utf8'), 'not a LAN configuration');
});
