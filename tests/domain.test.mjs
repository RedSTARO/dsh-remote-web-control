import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeDomain, normalizePublicUrl } from '../plugin/lib/domain.mjs';
import { WebUiController } from '../plugin/lib/webui-controller.mjs';

test('direct names reject addresses, reserved identities, URL syntax and certificate directives', () => {
  assert.equal(normalizeDomain(' DSH-1.Example.COM '), 'dsh-1.example.com');
  assert.equal(normalizeDomain('例子.中国'), 'xn--fsqu00a.xn--fiqs8s');
  assert.equal(normalizeDomain('home.local'), 'home.local');
  for (const name of ['*.example.com', 'host..test', 'localhost', '127.1', '192.168.1.1', '0x7f.1',
    'https://host.test', 'user@host.test', '-a.test', 'a.test:3081', 'x.test/', 'x.test#', 'x.test?token=1',
    'remotedsh-0123456789ab.local', 'a.test,DNS:b.test', 'a.test\nDNS:b.test', 'x'.repeat(64) + '.test', 42]) {
    assert.throws(() => normalizeDomain(name));
  }
  assert.equal(normalizePublicUrl('proxy.test'), 'https://proxy.test');
  assert.equal(normalizePublicUrl('Proxy.TEST:8443'), 'https://proxy.test:8443');
  assert.equal(normalizePublicUrl('https://proxy.test:443/'), 'https://proxy.test');
  for (const url of ['http://proxy.test', 'user@proxy.test', 'a.test?x', 'a.test/a', 'a.test:0', 'a.test:65536']) {
    assert.throws(() => normalizePublicUrl(url));
  }
});

test('settings survive reload, allow clearing notes, and never sign a remote-supplied domain', async () => {
  let grant;
  const create = () => new WebUiController({ config: { host: '::', port: 3081, publicUrl: '' }, credentials: {
    async readRecord() { return grant; }, async modifyRecord(key, update) { grant = await update(grant); return grant; },
  } });
  const first = create();
  const { settings } = await first.invoke({ action: 'save', note: ' 家里 ', domain: 'Host.Test', publicUrl: 'proxy.test:8443' });
  assert.equal(settings.note, '家里');
  assert.equal(settings.domain, 'host.test');
  assert.equal(settings.publicUrl, 'https://proxy.test:8443');
  const second = create();
  await second.initialize();
  assert.deepEqual(second.snapshot().settings, settings);
  for (const note of ['a\nb', 'x'.repeat(81), 5]) await assert.rejects(second.invoke({ action: 'save', note }), /备注/u);
  await assert.rejects(second.invoke({ action: 'save', domain: 'new.test' }, () => {}), { status: 403 });
  const edited = await second.invoke({ action: 'save', note: '' }, () => {});
  assert.equal(edited.settings.note, undefined);
  assert.equal(edited.settings.domain, 'host.test');
  const cleared = await second.invoke({ action: 'save', domain: '' });
  assert.equal(cleared.settings.domain, undefined);
  assert.equal(grant.payload.domain, '');
});
