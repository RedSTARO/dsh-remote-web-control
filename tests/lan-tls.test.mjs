import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSecureContext } from 'node:tls';
import { loadLanTls } from '../plugin/lib/lan-tls.mjs';

test('provisioning reuses the dedicated CA, binds the right SAN and fails closed', { timeout: 15000 }, t => {
  const dir = mkdtempSync(join(tmpdir(), 'remotedsh-identity-'));
  t.after(() => {
    assert.equal(resolve(dir), dir);
    assert.ok(dir.startsWith(join(tmpdir(), 'remotedsh-identity-')));
    rmSync(dir, { recursive: true, force: true });
  });
  const ip = '192.168.2.5';
  const issue = () => execFileSync('sh', [fileURLToPath(new URL('../plugin/provision.sh', import.meta.url)), ip], {
    env: { ...process.env, REMOTEDSH_TLS_DIR: dir }, stdio: 'pipe', timeout: 6000,
  });
  assert.throws(() => loadLanTls(dir));
  issue();
  const root = readFileSync(join(dir, 'ca.pem'));
  const first = loadLanTls(dir);
  assert.equal(first.ip, ip);
  assert.ok(createSecureContext(first));
  issue();
  const second = loadLanTls(dir);
  assert.deepEqual(readFileSync(join(dir, 'ca.pem')), root);
  assert.notDeepEqual(second.cert, first.cert);
  assert.ok(createSecureContext(second));
  writeFileSync(join(dir, 'lan.json'), JSON.stringify({ ip: '192.168.2.6' }));
  assert.throws(() => loadLanTls(dir), /证书/);
});
