import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { apply } from '../plugin/index.js';

// Reads the distribution through package exports, not a fake rendered screenshot.
test('linked bundle exports localized display metadata, original artwork and browser entry', async () => {
  const require = createRequire(import.meta.url);
  for (const locale of ['en', 'zh']) {
    const data = JSON.parse(await readFile(require.resolve(`@local/dsh-remote-web-control/locale/${locale}.json`), 'utf8'));
    assert.ok(data.meta.title); assert.ok(data.meta.description);
  }
  const icon = await readFile(require.resolve('@local/dsh-remote-web-control/icon'), 'utf8');
  assert.match(icon, /viewBox="0 0 96 96"/u); assert.doesNotMatch(icon, /<script|href=/u);
  const client = await readFile(require.resolve('@local/dsh-remote-web-control/client'), 'utf8');
  assert.match(client, /settings\.section/u); assert.match(client, /remote-web-control\/control/u);
  assert.doesNotMatch(client, /fetch\('\/api|localStorage|sessionStorage/u);
});

test('a control route collision cannot start a second listener', async () => {
  let reads = 0;
  const services = { connection: { createSharedFetchHandler: () => ({}) } };
  const ctx = {
    get: key => services[key], on() {}, effect: setup => setup(),
    webServer: { register() { throw new Error('route already taken'); } },
    credentials: { async readRecord() { reads++; } },
  };
  assert.throws(() => apply(ctx, {}), /route already taken/);
  await Promise.resolve();
  assert.equal(reads, 0);
});
