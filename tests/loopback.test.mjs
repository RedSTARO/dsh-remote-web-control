import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request } from 'node:https';
import WebSocket from 'ws';
import { testTls, testLoopbackTls, testWifiName } from './test-tls.mjs';
import { WebUiController } from '../plugin/lib/webui-controller.mjs';
import { WebUiGateway } from '../plugin/lib/webui-gateway.mjs';

function fixture(t) {
  const listen = WebUiGateway.prototype.listen;
  const bindings = [];
  t.mock.method(WebUiGateway.prototype, 'listen', function () {
    assert.equal(this.port, 3081);
    assert.equal(this.host, '127.0.0.1');
    this.port = 0; // Only loopback sockets on ephemeral ports in the test process.
    return listen.call(this);
  });
  const wifi = {
    interval: 60_000, current: () => wifi.network,
    identity: async () => ({ ...testTls, localName: testWifiName, renewAt: Infinity }),
    loopbackIdentity: async () => testLoopbackTls,
  };
  const controller = new WebUiController({
    adapter: { registerListener(bind) { bindings.push(bind); bind(); }, createPeer() { return {}; }, async releasePeer() {}, dispose() {} },
    config: { host: '::', port: 3081, publicUrl: '' }, wifi,
    credentials: { async readRecord() {}, async modifyRecord(_key, update) { return update(); } },
  });
  t.after(() => controller.dispose());
  const move = async network => {
    wifi.network = network;
    await controller.run(() => controller.reconcileWifi());
    return controller.snapshot();
  };
  return { controller, move, wifi, bindings };
}

const lan = { name: 'wlan0', ip: '127.0.0.1', prefix: 24, link: '23:1' };
const manifest = '/__remote-dsh/connections';

function via(gateway, host, path, { password, cookie, origin, ipv6 = false } = {}) {
  return new Promise((resolve, reject) => {
    const req = request({ hostname: ipv6 ? '::1' : '127.0.0.1', port: gateway.port, path, agent: false,
      servername: gateway.loopback ? 'localhost' : testWifiName,
      headers: { host: `${host}:${gateway.port}`, ...(cookie && { cookie }), ...(origin && { origin }) },
      method: password ? 'POST' : 'GET', signal: AbortSignal.timeout(3000),
    }, res => {
      res.resume(); res.once('end', () => resolve(res)); res.once('error', reject);
    });
    req.once('error', reject);
    req.end(password ? new URLSearchParams({ password }).toString() : undefined);
  });
}

test('a phone can start offline, sign in through localhost and keep WSS over LAN changes', { timeout: 12000 }, async t => {
  const { controller, move, bindings } = fixture(t);
  const started = await controller.invoke({ action: 'start', publicUrl: 'https://public.invalid' });
  assert.equal(started.state, 'active', started.loopbackError);
  assert.equal(started.host, '');
  assert.deepEqual(started.urls, []);
  assert.deepEqual(started.caCertificate, testLoopbackTls.caCertificate);
  const local = controller.loopback;
  assert.equal(local.origin, started.loopbackUrl);
  assert.equal(local.publicUrl, undefined);
  assert.equal(local.server.address().address, '127.0.0.1');
  assert.equal(bindings.length, local.server6 ? 2 : 1);
  assert.equal((await fetch(local.origin + '/__login')).status, 200);
  if (local.server6) {
    assert.equal(local.server6.address().address, '::1');
    assert.equal((await fetch(`https://[::1]:${local.port}/__login`)).status, 200);
  }
  const origin = `https://localhost:${local.port}`;
  assert.equal((await via(local, 'localhost', manifest)).statusCode, 401);
  assert.equal((await via(local, testWifiName, '/__login')).statusCode, 421);
  assert.equal((await via(local, 'localhost', '/__login', { password: started.password, origin: local.origin })).statusCode, 403);
  const login = await via(local, 'localhost', '/__login', { password: started.password, origin });
  assert.equal(login.statusCode, 303);
  const cookie = login.headers['set-cookie'][0].split(';')[0];
  assert.equal((await via(local, '127.0.0.1', manifest, { cookie })).statusCode, 401);
  assert.equal((await via(local, 'localhost', manifest, { cookie, ipv6: !!local.server6 })).statusCode, 200);
  assert.deepEqual(local.connectionUrls(), []);
  const ws = new WebSocket(`wss://127.0.0.1:${local.port}/api/remote.mux`, { servername: 'localhost',
    headers: { host: `localhost:${local.port}`, origin, cookie } });
  t.after(() => ws.terminate());
  await once(ws, 'open', { signal: t.signal });
  for (const link of [lan, { ...lan, name: 'wlan2' }, undefined]) {
    const status = await move(link);
    assert.equal(status.loopbackUrl, started.loopbackUrl);
    assert.equal(controller.loopback, local);
    assert.equal(status.clients, 1);
    assert.equal(ws.readyState, WebSocket.OPEN);
    assert.equal((await via(local, 'localhost', manifest, { cookie })).statusCode, 200);
    if (link) {
      assert.equal(controller.gateway.password, started.password);
      assert.equal((await via(controller.gateway, 'localhost', '/__login')).statusCode, 421);
      assert.equal((await controller.invoke({ action: 'status', viaLoopback: true }, () => {})).loopbackUrl, undefined);
      assert.equal((await controller.invoke({ action: 'save' }, () => {})).loopbackUrl, undefined);
    }
  }
  const closed = once(ws, 'close', { signal: t.signal });
  const stopped = await controller.invoke({ action: 'stop' });
  await closed;
  assert.equal(stopped.state, 'disabled');
  assert.equal(stopped.loopbackUrl, undefined);
  assert.equal(stopped.caCertificate, undefined);
  assert.equal(local.server.listening, false);
  assert.ok(!local.server6?.listening);
  assert.equal((await move(lan)).loopbackUrl, undefined);
});

test('LAN and local retries are independent and never change the requested port', async t => {
  const { controller, move, wifi } = fixture(t);
  wifi.network = lan;
  wifi.loopbackIdentity = async () => { throw new Error('local certificate unavailable'); };
  const start = await controller.invoke({ action: 'start' });
  assert.equal(start.state, 'active');
  assert.match(start.loopbackError, /local certificate unavailable/);
  assert.equal(start.loopbackUrl, undefined);
  const original = controller.gateway;
  wifi.loopbackIdentity = async () => testLoopbackTls;
  controller.loopbackRetryAt = 0;
  const both = await move(lan);
  assert.ok(both.loopbackUrl);
  assert.equal(both.loopbackError, undefined);
  assert.equal(original, controller.gateway);
  wifi.identity = async () => { throw new Error('LAN error'); };
  const localOnly = await move({ ...lan, link: '23:3' });
  assert.equal(localOnly.state, 'active');
  assert.equal(localOnly.loopbackUrl, both.loopbackUrl);
  assert.match(localOnly.error, /LAN error/);
  assert.deepEqual(localOnly.urls, []);
  assert.equal((await fetch(both.loopbackUrl + '/__login')).status, 200);
  await controller.dispose();
  assert.equal(controller.snapshot().loopbackUrl, undefined);
});

test('the local identity cannot be attached to a public origin, LAN address or publication', () => {
  const opts = { host: '127.0.0.1', port: 3081, tls: testLoopbackTls };
  for (const extra of [{ host: '::' }, { host: '192.168.2.4' }, { publicUrl: 'https://example.test' }, { publish() {} }]) {
    assert.throws(() => new WebUiGateway({ ...opts, ...extra }), /地址/u);
  }
});
