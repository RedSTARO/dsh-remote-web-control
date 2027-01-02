import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { request } from 'node:https';
import WebSocket from 'ws';
import { testTls, testWifiName } from './test-tls.mjs';
import { wifiAddress, selectWifi, sameWifi } from '../plugin/lib/wifi.mjs';
import { publishWifiName } from '../plugin/lib/wifi-name.mjs';
import { WebUiGateway } from '../plugin/lib/webui-gateway.mjs';
import { WebUiController } from '../plugin/lib/webui-controller.mjs';

const ip = '10.42.0.10', client = '10.42.1.20';
const wifi = { ip, prefix: 23, link: '23:1' };
const localName = testWifiName;
const identity = { ...testTls, localName, renewAt: Date.now() + 86400000 };

test('wlan0 uses the actual /23 and ignores VPN, cellular and ambiguous addresses', () => {
  const iface = { family: 'IPv4', internal: false, address: ip, netmask: '255.255.254.0' };
  const others = { tun0: [iface], rmnet_data0: [iface], wlan1: [iface] };
  const network = wifiAddress({ ...others, wlan0: [iface] }, 'up');
  assert.deepEqual(network, { ip, prefix: 23 });
  assert.equal(wifiAddress(others, 'up'), undefined);
  assert.equal(wifiAddress({ wlan0: [iface] }, 'down'), undefined);
  assert.equal(wifiAddress({ wlan0: [iface, iface] }, 'up'), undefined);
  for (const patch of [{ address: '198.18.0.1' }, { netmask: '255.255.0.255' }, { netmask: '254.0.0.0' }, { internal: true }]) {
    assert.equal(wifiAddress({ wlan0: [{ ...iface, ...patch }] }, 'up'), undefined);
  }
  assert.equal(sameWifi(wifi, { ...wifi, link: '23:3' }), false);
  assert.equal(sameWifi(wifi, { ...wifi, prefix: 24 }), false);
  assert.equal(sameWifi(wifi, { ...wifi }), true);
});

const lan = address => ({ family: 'IPv4', internal: false, address, netmask: '255.255.255.0' });
const station = { wlan0: [lan('192.168.2.4')] };
const hotspot = { wlan2: [lan('10.44.172.75')] }; // Android can choose a gateway other than .1.
const mobile = { rmnet_data2: [lan('10.85.207.236')], tun0: [lan('10.3.4.5')] };
const links = (states = {}) => (name, field) => ({ operstate: 'up', ...states[name] })[field];

test('DroidSpaces follows the actual SoftAP lease, never the private cellular or VPN address', () => {
  const ignored = { ...mobile, wwan2: [lan(ip)], p2p0: [lan(ip)], 'wifi-aware0': [lan(ip)], br0: [lan(ip)],
    eth0: [lan(ip)], docker0: [lan(ip)], 'wlan0.1': [lan(ip)], ap_br_eth0: [lan(ip)], 'wlan2/../tun0': [lan(ip)] };
  assert.equal(selectWifi(ignored, () => assert.fail('no sysfs lookup for unrelated interfaces')), undefined);
  for (const name of ['wlan0', 'wlan1', 'wlan2', 'softap0', 'ap0', 'swlan0', 'ap_br_wlan2', 'ap_br_softap0']) {
    const interfaces = { ...ignored, [name]: [...hotspot.wlan2, { family: 'IPv6', address: 'fe80::1' }] };
    const network = selectWifi(interfaces, links({ [name]: { ifindex: '42', carrier_changes: '3' } }));
    assert.deepEqual(network, { name, ip: '10.44.172.75', prefix: 24, link: '42:3' });
  }
  const ready = selectWifi(hotspot, links());
  assert.deepEqual(selectWifi(hotspot, links({ wlan2: { operstate: 'unknown', carrier: '1' } })), ready);
  for (const operstate of [undefined, 'down', 'dormant', 'unknown']) {
    assert.equal(selectWifi(hotspot, links({ wlan2: { operstate, carrier: '0' } })), undefined);
  }
  for (const patch of [{ address: '198.18.0.1' }, { address: '0.0.0.0' }, { internal: true },
    { netmask: '255.0.255.0' }, { netmask: '254.0.0.0' }]) {
    assert.equal(selectWifi({ wlan2: [{ ...hotspot.wlan2[0], ...patch }] }, links()), undefined);
  }
  assert.equal(selectWifi({ wlan2: [...hotspot.wlan2, lan(ip)] }, links()), undefined);
  assert.equal(selectWifi({ ...hotspot, tun0: hotspot.wlan2 }, links()), undefined);
  assert.equal(selectWifi({ ...hotspot, wlan1: [lan(ip)] }, links()), undefined);
  assert.equal(sameWifi(ready, selectWifi({ wlan0: hotspot.wlan2 }, links())), false);
});

test('prefer a tethered interface over a station and return to Wi-Fi when it goes away', () => {
  const both = { ...station, ...hotspot, ...mobile };
  assert.equal(selectWifi(both, links()).name, 'wlan0');
  assert.equal(selectWifi(both, links({ wlan2: { forwarding: '1' } })).name, 'wlan2');
  assert.equal(selectWifi(both, links({ wlan0: { operstate: 'down' } })).name, 'wlan2');
  assert.equal(selectWifi(both, links({ wlan2: { operstate: undefined } })).name, 'wlan0');
  assert.equal(selectWifi({ ...station, ap_br_wlan1: hotspot.wlan2 }, links()).name, 'ap_br_wlan1');
  assert.equal(selectWifi({ ...station, softap0: hotspot.wlan2, ap0: [lan(ip)] }, links()), undefined);
});

class TestSocket extends EventEmitter {
  sent = [];
  bind(port, address, ready) { assert.equal(port, 5353); assert.equal(address, process.platform === 'win32' ? '0.0.0.0' : '224.0.0.251'); ready(); }
  addMembership(group, network) { assert.equal(group, '224.0.0.251'); assert.equal(network, ip); }
  setMulticastInterface(network) { assert.equal(network, ip); }
  setMulticastTTL(ttl) { assert.equal(ttl, 255); }
  setTTL(ttl) { assert.equal(ttl, 255); }
  unref() {}
  send(data, port, address, done) { this.sent.push({ data, port, address }); done(); }
  close() { this.closed = true; }
}

function query(name = localName, type = 1, qu = false) {
  const labels = name.split('.').flatMap(label => [label.length, ...Buffer.from(label)]);
  return Buffer.from([0x53, 0x7a, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, ...labels, 0, 0, type, qu ? 128 : 0, 1]);
}

test('only the current Wi-Fi subnet can resolve the exact A record, including Android one-shot DNS', async t => {
  const socket = new TestSocket();
  let current = true;
  const pub = await publishWifiName({ ...wifi, localName, isCurrent: () => current }, () => socket);
  t.after(() => pub.close());
  assert.equal(pub.active, true);
  const ask = (data, port = 5353, address = client) => socket.emit('message', data, { port, address });
  const announce = socket.sent.shift();
  assert.equal(announce.address, '224.0.0.251');
  assert.equal(announce.data.readUInt16BE(0), 0);
  assert.equal(announce.data.readUInt16BE(2), 0x8400);
  assert.equal(announce.data.readUInt16BE(announce.data.length - 12), 0x8001);
  assert.deepEqual([...announce.data.subarray(-4)], [10, 42, 0, 10]);
  ask(query(), 53790, '10.42.2.1');
  ask(query(), 53790, '198.18.0.1');
  ask(query('another.local'));
  ask(query(localName, 28));
  ask(announce.data);
  ask(query().subarray(0, -1));
  assert.equal(socket.sent.length, 0);
  const android = query(localName.toUpperCase());
  ask(android, 53888);
  const legacy = socket.sent.shift();
  assert.equal(legacy.address, client);
  assert.equal(legacy.port, 53888);
  assert.equal(legacy.data.readUInt16BE(0), android.readUInt16BE(0));
  assert.deepEqual(legacy.data.subarray(12, android.length), android.subarray(12));
  assert.equal(legacy.data.readUInt16BE(legacy.data.length - 12), 1);
  assert.equal(legacy.data.readUInt32BE(legacy.data.length - 10), 10);
  ask(query(localName, 1, true));
  assert.deepEqual(socket.sent.shift(), { data: announce.data, address: client, port: 5353 });
  const combined = Buffer.concat([query(localName, 28), Buffer.from([0xc0, 12, 0, 1, 0, 1])]);
  combined.writeUInt16BE(2, 4);
  ask(combined);
  assert.deepEqual(socket.sent.shift(), announce);
  current = false;
  ask(query(), 53210);
  assert.equal(socket.sent.length, 0);
  pub.close();
  assert.equal(pub.active, false);
  assert.equal(socket.closed, true);
});

function localRequest(gateway, path, { host, origin, cookie, password, localAddress } = {}) {
  const body = password ? new URLSearchParams({ password }).toString() : undefined;
  const headers = { host: host ?? `${localName}:${gateway.port}`, ...(origin && { origin }), ...(cookie && { cookie }) };
  return new Promise((resolve, reject) => {
    const r = request(`${gateway.origin}${path}`, { localAddress, servername: localName, method: body ? 'POST' : 'GET', headers, agent: false }, res => {
      res.resume(); res.once('end', () => resolve(res)); res.once('error', reject);
    });
    r.once('error', reject); r.end(body);
  });
}

test('routed clients outside the listener subnet can sign in and use WSS, but still need a session', {
  timeout: 8000, skip: process.platform !== 'linux',
}, async t => {
  // Linux routes the whole 127/8 locally. Use real sockets outside both the
  // old fixed /24 and Wi-Fi /23 filters without touching a network interface.
  const localAddress = '127.0.4.2';
  const password = 'local-fixture-only';
  for (const roaming of [false, true]) {
    let current = true;
    const gateway = new WebUiGateway({
      adapter: { createPeer: () => ({}), async releasePeer() {} }, host: testTls.ip, port: 0, password,
      tls: roaming ? { ...identity, prefix: 23 } : testTls,
      isCurrent: roaming ? () => current : undefined,
    });
    t.after(() => { if (!gateway.closing) return gateway.close(); });
    await gateway.listen();
    const origin = roaming ? `https://${localName}:${gateway.port}` : gateway.origin;
    const opts = { host: new URL(origin).host, origin, localAddress };
    assert.equal((await localRequest(gateway, '/__login', opts)).statusCode, 200);
    assert.equal((await localRequest(gateway, '/__remote-dsh/connections', opts)).statusCode, 401);
    const login = await localRequest(gateway, '/__login', { ...opts, password });
    assert.equal(login.statusCode, 303);
    const cookie = login.headers['set-cookie'][0].split(';')[0];
    const ws = new WebSocket(gateway.origin.replace('https:', 'wss:') + '/api/remote.mux', {
      localAddress, servername: localName, headers: { host: opts.host, origin, cookie },
    });
    t.after(() => ws.terminate());
    await once(ws, 'open', { signal: t.signal });
    assert.equal(gateway.mux.clients, 1);
    ws.close();
    await once(ws, 'close', { signal: t.signal });
    if (roaming) {
      current = false;
      await assert.rejects(localRequest(gateway, '/__login', opts), { code: 'ECONNRESET' });
    }
    await gateway.close();
  }
});

test('verified name and IP both reach HTTPS, with separate host-bound logins and same-origin WSS', { timeout: 8000 }, async t => {
  const password = 'loopback-test-only';
  const adapter = { createPeer: () => ({}), async releasePeer() {} };
  const options = { adapter, host: testTls.ip, port: 0, tls: identity, isCurrent: () => true, password };
  assert.throws(() => new WebUiGateway({ ...options, tls: { ...identity, localName: 'remotedsh-abcdef123456.local' } }));
  const gateway = new WebUiGateway({ ...options, publish: async () => ({ active: true, close() {} }) });
  t.after(() => gateway.close());
  await gateway.listen();
  const origin = `https://${localName}:${gateway.port}`;
  assert.deepEqual(gateway.urls(), [origin, gateway.origin]);
  assert.equal((await localRequest(gateway, '/__login')).statusCode, 200);
  assert.equal((await localRequest(gateway, '/', { host: `other.local:${gateway.port}` })).statusCode, 421);
  assert.equal((await localRequest(gateway, '/__login', { origin: gateway.origin, password })).statusCode, 403);
  const login = await localRequest(gateway, '/__login', { origin, password });
  assert.equal(login.statusCode, 303);
  const cookie = login.headers['set-cookie'][0].split(';')[0];
  const manifest = '/__remote-dsh/connections';
  assert.equal((await localRequest(gateway, manifest, { cookie, host: new URL(gateway.origin).host })).statusCode, 401);
  assert.equal((await localRequest(gateway, manifest, { cookie })).statusCode, 200);
  const ws = new WebSocket(gateway.origin.replace('https:', 'wss:') + '/api/remote.mux', {
    servername: localName, headers: { host: new URL(origin).host, origin, cookie },
  });
  t.after(() => ws.terminate());
  await once(ws, 'open', { signal: t.signal });
  assert.equal(gateway.mux.clients, 1);
  ws.close();
  await once(ws, 'close', { signal: t.signal });
});

test('multicast failure does not stop HTTPS; publishing retries without replacing the listener', async t => {
  let attempt = 0, closed = false;
  const gateway = new WebUiGateway({ adapter: {}, host: testTls.ip, port: 0, tls: identity, isCurrent: () => true,
    async publish() {
      if (++attempt === 1) throw new Error('multicast unavailable');
      return { active: true, close() { closed = true; } };
    },
  });
  t.after(() => { if (!gateway.closing) return gateway.close(); });
  await gateway.listen();
  assert.deepEqual(gateway.urls(), [gateway.origin]);
  assert.equal((await fetch(gateway.origin + '/__login')).status, 200);
  gateway.retryNameAt = 0;
  await gateway.refreshPublication();
  assert.equal(gateway.wifiUrl, `https://${localName}:${gateway.port}`);
  assert.equal(attempt, 2);
  await gateway.close();
  assert.equal(closed, true);
});

test('controller follows address, mask, link and disconnects, leaving no old gateway on errors or Stop', async t => {
  let network, fail, whileSigning;
  const events = [];
  // No real Wi-Fi changes, credentials, external traffic or production port.
  t.mock.method(WebUiGateway.prototype, 'listen', async function () {
    Object.defineProperty(this.server, 'listening', { value: true });
    events.push(['bind', this.host, this.port]);
    await this.refreshPublication();
  });
  t.mock.method(WebUiGateway.prototype, 'close', async function () {
    events.push(['close', this.host]);
    this.publication?.close();
    this.revokeNow();
    await this.mux.close();
  });
  const ctrl = new WebUiController({ adapter: { dispose() {} }, config: { host: '192.168.2.5', port: 3081, publicUrl: '' },
    credentials: { async readRecord() {}, async modifyRecord(name, update) { return update(); } },
    wifi: { current: () => network, interval: 60000,
      async identity(address) {
        if (fail) throw new Error('no certificate');
        whileSigning?.();
        return { ...identity, ip: address };
      },
      async publish({ ip }) { events.push(['publish', ip]); return { active: true, close() { events.push(['unpublish', ip]); } }; },
    },
  });
  t.after(() => ctrl.dispose());
  const start = await ctrl.invoke({ action: 'start' });
  assert.equal(start.state, 'waiting');
  assert.equal(start.caCertificate, undefined);
  assert.equal(start.host, '');
  assert.ok(start.password);
  async function move(next) {
    network = next;
    await ctrl.run(() => ctrl.reconcileWifi());
    return ctrl.snapshot();
  }
  const original = selectWifi(station, links({ wlan0: { ifindex: '23', carrier_changes: '0' } }));
  const first = await move(original);
  assert.equal(first.wifiInterface, 'wlan0');
  assert.equal(first.wifiUrl, `https://${localName}:3081`);
  assert.equal(first.state, 'active');
  assert.deepEqual(first.caCertificate, testTls.caCertificate);
  assert.equal(first.password, undefined);
  assert.equal(ctrl.gateway.password, start.password);
  const before = ctrl.gateway;
  await move({ ...original });
  assert.equal(ctrl.gateway, before);
  const switched = await move(wifi);
  assert.equal(switched.wifiUrl, first.wifiUrl);
  assert.deepEqual(switched.caCertificate, first.caCertificate);
  assert.deepEqual(switched.urls, [first.wifiUrl, `https://${ip}:3081`]);
  assert.equal(switched.wifiPrefix, 23);
  assert.equal(ctrl.gateway.password, start.password);
  assert.deepEqual(events, [['bind', original.ip, 3081], ['publish', original.ip], ['close', original.ip],
    ['unpublish', original.ip], ['bind', ip, 3081], ['publish', ip]]);
  const previous = ctrl.gateway;
  await move({ ...wifi, prefix: 24 });
  assert.notEqual(ctrl.gateway, previous);
  const sameIp = ctrl.gateway;
  await move({ ...wifi, prefix: 24, link: '23:3' });
  assert.notEqual(ctrl.gateway, sameIp);
  assert.equal((await move(selectWifi(mobile, links()))).state, 'waiting');
  assert.equal(ctrl.snapshot().wifiInterface, undefined);
  assert.equal(ctrl.snapshot().caCertificate, undefined);
  assert.deepEqual(ctrl.snapshot().urls, []);
  const tethered = await move(selectWifi({ ...mobile, ...hotspot }, links()));
  assert.equal(tethered.wifiInterface, 'wlan2');
  assert.deepEqual(tethered.urls, [first.wifiUrl, 'https://10.44.172.75:3081']);
  assert.deepEqual(ctrl.gateway.connectionUrls(), tethered.urls);
  assert.equal(ctrl.gateway.password, start.password);
  assert.deepEqual(tethered.caCertificate, first.caCertificate);
  const hotspotGateway = ctrl.gateway;
  await move(selectWifi({ wlan0: hotspot.wlan2 }, links()));
  assert.notEqual(ctrl.gateway, hotspotGateway, 'same IP and mask on a different interface must rejoin mDNS');
  assert.deepEqual((await move(original)).urls, first.urls);
  assert.deepEqual(events.slice(-4), [['close', '10.44.172.75'], ['unpublish', '10.44.172.75'],
    ['bind', original.ip, 3081], ['publish', original.ip]]);
  fail = true;
  assert.equal((await move(wifi)).state, 'error');
  assert.equal(ctrl.snapshot().caCertificate, undefined);
  assert.equal(ctrl.gateway, undefined);
  fail = false;
  whileSigning = () => { network = original; };
  assert.equal((await move(wifi)).state, 'waiting');
  assert.equal(ctrl.gateway, undefined, 'no bind after a race with another network');
  whileSigning = undefined;
  assert.equal((await move(wifi)).state, 'active');
  await ctrl.invoke({ action: 'stop' });
  assert.equal((await move(original)).state, 'disabled');
  assert.equal(ctrl.gateway, undefined);
  assert.equal(events.at(-1)[0], 'unpublish');
});
