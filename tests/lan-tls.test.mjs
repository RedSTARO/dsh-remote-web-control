import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSecureContext } from 'node:tls';
import { X509Certificate } from 'node:crypto';
import { loadLanTls, verifyLanTls, wifiName } from '../plugin/lib/lan-tls.mjs';
import { wifiTls } from '../plugin/lib/wifi.mjs';

test('provisioning reuses the dedicated CA, binds the right SAN and fails closed', { timeout: 15000 }, t => {
  const dir = mkdtempSync(join(tmpdir(), 'remotedsh-identity-'));
  t.after(() => {
    assert.equal(resolve(dir), dir);
    assert.ok(dir.startsWith(join(tmpdir(), 'remotedsh-identity-')));
    rmSync(dir, { recursive: true, force: true });
  });
  const ip = '192.168.2.5';
  const issue = (directory = dir) => execFileSync('sh', [fileURLToPath(new URL('../plugin/provision.sh', import.meta.url)), ip], {
    env: { ...process.env, REMOTEDSH_TLS_DIR: directory }, stdio: 'pipe', timeout: 6000,
  });
  assert.throws(() => loadLanTls(dir));
  issue();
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
  issue(other);
  const independent = loadLanTls(other);
  assert.notEqual(independent.caCertificate.filename, first.caCertificate.filename);
  assert.notEqual(independent.caCertificate.fingerprint256, first.caCertificate.fingerprint256);
  assert.throws(() => verifyLanTls(ip, first.cert, first.key, readFileSync(join(other, 'ca.pem'))), /证书/u);
  issue();
  const second = loadLanTls(dir);
  assert.deepEqual(readFileSync(join(dir, 'ca.pem')), root);
  assert.notDeepEqual(second.cert, first.cert);
  assert.deepEqual(second.caCertificate, first.caCertificate);
  assert.ok(createSecureContext(second));
  writeFileSync(join(dir, 'lan.json'), JSON.stringify({ ip: '192.168.2.6' }));
  assert.throws(() => loadLanTls(dir), /证书/);
});

test('Wi-Fi migrates old IP-only leaves and reissues for a different address without replacing the CA', {
  timeout: 15000, skip: process.platform !== 'linux',
}, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'remotedsh-roam-'));
  t.after(() => {
    assert.equal(resolve(dir), dir);
    assert.ok(dir.startsWith(join(tmpdir(), 'remotedsh-roam-')));
    rmSync(dir, { recursive: true, force: true });
  });
  const first = '192.168.2.5', next = '10.42.0.10';
  execFileSync('sh', [fileURLToPath(new URL('../plugin/provision.sh', import.meta.url)), first], {
    env: { ...process.env, REMOTEDSH_TLS_DIR: dir }, stdio: 'pipe', timeout: 6000,
  });
  const root = readFileSync(join(dir, 'ca.pem'));
  const ca = new X509Certificate(root);
  const expected = wifiName(ca);
  assert.match(expected, /^remotedsh-[0-9a-f]{12}\.local$/u);
  const original = loadLanTls(dir);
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
  assert.equal(loadLanTls(dir).ip, next);
  assert.deepEqual(readFileSync(join(dir, 'ca.pem')), root);
  assert.ok(Date.now() < changed.renewAt && changed.renewAt < changed.expires);
  await assert.rejects(wifiTls('0.0.0.0', dir));
  assert.equal(loadLanTls(dir).ip, next);
});
