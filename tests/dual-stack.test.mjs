import test from 'node:test';
import assert from 'node:assert/strict';
import { X509Certificate } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { request } from 'node:https';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { provisionKeys } from '../plugin/provision.mjs';
import WebSocket from 'ws';
import { canonicalIp, verifyInterfaceTls } from '../plugin/lib/lan-tls.mjs';
import { interfaceSnapshot, interfaceTls, networkPolicy, wifiTls } from '../plugin/lib/wifi.mjs';
import { WebUiController } from '../plugin/lib/webui-controller.mjs';
import { WebUiGateway } from '../plugin/lib/webui-gateway.mjs';

const row = (address, netmask = '255.255.255.0') => ({ address, netmask, family: address.includes(':') ? 'IPv6' : 'IPv4' });
const wifi = '10.209.30.125', ap = '10.44.172.75', cellular = '10.85.207.236', vpn = '198.18.0.1';
const both = { wlan2: [row(ap)], wlan0: [row(wifi, '255.255.254.0')], rmnet_data2: [row(cellular), row('2001:db8::9')],
  tun0: [row(vpn)], eth0: [row('fd00::1'), row('fe80::123%eth0')] };
const snapshot = (interfaces, changes = {}) => interfaceSnapshot(interfaces, (name, field) => ({
  operstate: 'up', ifindex: name === 'wlan0' ? '23' : '37', carrier_changes: changes[name] ?? '1',
})[field]);

async function provision(t) {
  const parent = realpathSync(tmpdir());
  const dir = mkdtempSync(join(parent, 'remotedsh-dual-'));
  t.after(() => {
    assert.equal(realpathSync(dir), dir);
    assert.equal(dirname(dir), parent);
    assert.ok(dir.startsWith(join(parent, 'remotedsh-dual-')));
    rmSync(dir, { recursive: true, force: true });
  });
  await provisionKeys(dir);
  await wifiTls(wifi, dir);
  return { dir, ca: readFileSync(join(dir, 'ca.pem')) };
}

test('address inventory is deterministic and does not confuse discoverability with TCP reachability', () => {
  const s = snapshot(both);
  assert.deepEqual(s, snapshot(Object.fromEntries(Object.entries(both).reverse())));
  assert.deepEqual(s.ips, [wifi, ap, cellular, vpn, '127.0.0.1', '::1', '2001:db8::9', 'fd00::1', 'fe80::123'].sort());
  assert.deepEqual(s.links.map(l => [l.name, l.ip, l.prefix]), [['wlan0', wifi, 23], ['wlan2', ap, 24]]);
  assert.deepEqual(snapshot({}).ips, ['127.0.0.1', '::1']);
  assert.deepEqual(snapshot({ wlan0: [row(wifi), row(ap), row(ap)], tun0: [row('::ffff:10.44.172.75')] }).links.map(l => l.ip), [wifi, ap]);
  assert.deepEqual(snapshot({ eth0: ['0.0.0.0', '::', 'ff02::1', '224.0.0.251', 'not-an-ip'].map(ip => row(ip)) }).ips, ['127.0.0.1', '::1']);
  assert.equal(canonicalIp('::ffff:a2c:ac4b'), ap);
  assert.equal(canonicalIp('::ffff:127.0.0.1'), '127.0.0.1');
  assert.equal(canonicalIp('fd00:0000:0:0:0:0:0:0001'), 'fd00::1');
});

test('wildcard policy covers desktop interfaces without Linux sysfs or Android names', () => {
  for (const host of [undefined, '::', '0.0.0.0']) {
    const policy = networkPolicy(host);
    assert.equal(policy.dualStack, true);
    for (const name of ['WLAN', 'Wi-Fi 2', '以太网', 'en0', 'enp3s0', 'wlp5s0', 'wlan0', 'ap0', 'bridge100']) {
      const s = policy.current({ [name]: [row(wifi)], vpn: [row('fd01::2')], 'renamed-1': [row(ap)] }, () => undefined);
      assert.deepEqual(s.ips, [wifi, ap, 'fd01::2', '127.0.0.1', '::1'].sort());
      assert.equal(s.links[0].ip, wifi);
    }
  }
});

test('SANs match the exact interface set and renew without modifying the CA or legacy fixed identity', {
  timeout: 30000,
}, async t => {
  const { dir, ca } = await provision(t);
  const legacy = readFileSync(join(dir, 'server.pem'));
  const { ips } = snapshot(both);
  const tls = await interfaceTls(ips, dir);
  const cert = new X509Certificate(tls.cert);
  assert.ok(cert.verify(new X509Certificate(ca).publicKey));
  assert.ok(ips.every(ip => cert.checkIP(ip)));
  assert.equal(cert.checkHost('localhost'), 'localhost');
  assert.equal(cert.checkHost(tls.localName), tls.localName);
  assert.deepEqual((await interfaceTls([...ips].reverse(), dir)).cert, tls.cert);
  const offline = snapshot({});
  assert.throws(() => verifyInterfaceTls(offline.ips, tls.cert, tls.key, ca), /证书/);
  const next = await interfaceTls(offline.ips, dir);
  assert.equal(new X509Certificate(next.cert).checkIP(wifi), undefined);
  assert.deepEqual(next.caCertificate, tls.caCertificate);
  for (const ip of ['::', '0.0.0.0', 'ff02::1', '::ffff:127.0.0.1', '10.0.0.1,DNS:other.test']) {
    await assert.rejects(interfaceTls([...ips, ip], dir), /无效/);
  }
  assert.deepEqual(readFileSync(join(dir, 'server.pem')), legacy);
  assert.deepEqual(readFileSync(join(dir, 'ca.pem')), ca);
});

// Exercise the real listen(), host checks, certificate refresh, and WSS without
// putting a test server on the LAN. Only the OS bind is redirected to loopback.
async function fixture(t) {
  const { dir, ca } = await provision(t);
  const bindings = [], publications = [], attempts = [];
  const bind = WebUiGateway.prototype.bind;
  t.mock.method(WebUiGateway.prototype, 'bind', function (server, host) {
    assert.equal(host, '::');
    assert.equal(this.port, 3081);
    const listen = server.listen;
    t.mock.method(server, 'listen', function (options, callback) {
      bindings.push(options);
      return listen.call(this, { ...options, host: '127.0.0.1', port: 0 }, callback);
    });
    return bind.call(this, server, host);
  });
  const policy = {
    dualStack: true, current: () => policy.snapshot, snapshot: snapshot(both), interval: 60_000,
    async identity(ips, domain) {
      attempts.push(ips);
      if (policy.fail) throw new Error('test signing failed');
      const tls = await interfaceTls(ips, dir, domain);
      policy.whileSigning?.();
      return tls;
    },
    async publish(link) {
      if (policy.blocked === link.ip) throw new Error('no multicast');
      const pub = { ...link, active: true, close() { this.active = false; } };
      publications.push(pub);
      return pub;
    },
  };
  const power = { starts: 0, start() { this.starts++; this.held = true; }, stop() { this.held = false; } };
  const controller = new WebUiController({ power,
    adapter: { createPeer: () => ({}), async releasePeer() {}, dispose() {} },
    config: { host: '::', port: 3081, publicUrl: '' }, wifi: policy,
    credentials: { async readRecord() {}, async modifyRecord(_key, update) { return update(); } },
  });
  t.after(() => controller.dispose());
  const move = async next => {
    policy.snapshot = next;
    await controller.run(() => controller.reconcileWifi());
    return controller.snapshot();
  };
  return { ca, policy, controller, bindings, attempts, publications, move, power };
}

function get(gateway, ca, { host = 'localhost', servername = 'localhost', password, cookie, path = '/__login', origin } = {}) {
  return new Promise((resolve, reject) => {
    const req = request({ hostname: '127.0.0.1', port: gateway.port, servername, ca, agent: false,
      headers: { host: `${host}:${gateway.port}`, ...(cookie && { cookie }), ...(origin && { origin }) },
      path, method: password ? 'POST' : 'GET', signal: AbortSignal.timeout(3000),
    }, res => {
      const leaf = res.socket.getPeerCertificate();
      res.resume(); res.once('end', () => resolve({ code: res.statusCode, leaf, headers: res.headers }));
    });
    req.once('error', reject);
    req.end(password && new URLSearchParams({ password }).toString());
  });
}

test('the exact configured DNS name works on HTTPS and WSS across renewal, without widening discovery or cookie scope', {
  timeout: 30000,
}, async t => {
  const { ca, controller, policy, move } = await fixture(t);
  const domain = 'dsh.example.test';
  const started = await controller.invoke({ action: 'start', domain });
  assert.equal(started.state, 'active', started.error);
  const gateway = controller.gateway;
  const host = `${domain}:${gateway.port}`, origin = `https://${host}`;
  assert.ok(started.urls.includes(origin));
  assert.ok(!gateway.connectionUrls().includes(origin));
  const direct = { host: domain, servername: domain, origin };
  const login = await get(gateway, ca, { ...direct, password: started.password });
  assert.equal(login.code, 303);
  const cookie = login.headers['set-cookie'][0].split(';')[0];
  assert.equal((await get(gateway, ca, { cookie, path: '/__remote-dsh/connections' })).code, 401);
  assert.equal((await get(gateway, ca, { ...direct, host: `other.${domain}` })).code, 421);
  assert.equal((await get(gateway, ca, { ...direct, password: started.password, origin: `https://localhost:${gateway.port}` })).code, 403);
  const allowed = (localAddress, encrypted = true) => gateway.hostAllowed({ headers: { host },
    socket: { localAddress, remoteAddress: '10.0.0.2', encrypted } });
  assert.ok(allowed(wifi));
  assert.equal(allowed(wifi, false), false);
  assert.equal(allowed('127.0.0.1'), false);
  const ws = new WebSocket(`wss://127.0.0.1:${gateway.port}/api/remote.mux`, {
    servername: domain, ca, headers: { host, origin, cookie },
  });
  t.after(() => ws.terminate());
  await once(ws, 'open', { signal: t.signal });
  const changed = await move(snapshot({ wlan2: [row(ap)] }));
  assert.ok(changed.urls.includes(origin));
  assert.equal(allowed(wifi), false);
  assert.ok(allowed(ap));
  const renewed = await get(gateway, ca, { ...direct, cookie });
  assert.equal(renewed.code, 303);
  assert.notEqual(renewed.leaf.fingerprint256, login.leaf.fingerprint256);
  assert.equal(ws.readyState, WebSocket.OPEN);
  const wrong = await policy.identity(policy.snapshot.ips, 'other.example.test');
  assert.throws(() => gateway.setInterfaces(policy.snapshot, wrong), /证书/);
  assert.equal((await get(gateway, ca, direct)).code, 200);
});

test('one dual-stack bind validates each real destination, separates discovery, and preserves live WSS across handoffs', {
  timeout: 30000,
}, async t => {
  const { ca, policy, controller, bindings, attempts, publications, move, power } = await fixture(t);
  const started = await controller.invoke({ action: 'start', host: ap });
  assert.equal(started.state, 'active', started.error);
  assert.equal(started.dualStack, true);
  assert.equal(started.listenHost, '::');
  assert.equal(started.host, wifi);
  assert.deepEqual(bindings, [{ host: '::', port: 3081, ipv6Only: false }]);
  const g = controller.gateway;
  assert.equal(g.server6, undefined);
  assert.equal(controller.loopback, undefined);
  assert.equal(started.loopbackUrl, `https://127.0.0.1:${g.port}`);
  assert.deepEqual(started.wifiLinks.map(l => l.ip), [wifi, ap]);
  assert.deepEqual(started.urls, [started.wifiUrl, `https://${wifi}:${g.port}`, `https://${ap}:${g.port}`]);
  assert.deepEqual(g.connectionUrls(), started.urls);
  assert.ok(started.otherAddresses.includes(`https://[fd00::1]:${g.port}`));
  assert.ok(started.otherAddresses.includes(`https://${vpn}:${g.port}`));
  assert.equal((await controller.invoke({ action: 'status' }, () => {})).otherAddresses, undefined);
  assert.equal((await controller.invoke({ action: 'status', viaLoopback: true }, () => {})).loopbackUrl, undefined);
  const accepts = (localAddress, host, remoteAddress = '192.168.44.22') => g.hostAllowed({
    socket: { localAddress, remoteAddress, encrypted: true }, headers: { host: `${host}:${g.port}` },
  });
  for (const address of [wifi, ap, cellular, vpn]) assert.ok(accepts(`::ffff:${address}`, address));
  assert.ok(accepts('fd00::1', '[fd00::1]'));
  assert.ok(accepts('::1', 'localhost', '::1'));
  assert.ok(accepts('::ffff:127.0.0.1', '127.0.0.1', '::ffff:127.0.0.1'));
  for (const address of [wifi, ap]) assert.ok(accepts(address, g.localName));
  for (const [ip, host] of [[wifi, ap], [ap, wifi], [wifi, 'localhost'], [ap, 'other.invalid'], [vpn, g.localName],
    ['127.0.0.1', 'localhost'], ['::1', '[::1]'], ['192.168.3.4', '192.168.3.4'], ['::', '[::]']]) assert.equal(accepts(ip, host), false);
  assert.equal((await get(g, ca, { host: wifi })).code, 421);
  assert.equal((await get(g, ca, { password: started.password, origin: 'https://other.invalid' })).code, 403);
  const login = await get(g, ca, { password: started.password });
  assert.equal(login.code, 303);
  const cookie = login.headers['set-cookie'][0].split(';')[0];
  const origin = `https://localhost:${g.port}`;
  const ws = new WebSocket(`wss://127.0.0.1:${g.port}/api/remote.mux`, {
    servername: 'localhost', ca, headers: { host: `localhost:${g.port}`, origin, cookie },
  });
  t.after(() => ws.terminate());
  await once(ws, 'open', { signal: t.signal });
  await move(snapshot(both));
  assert.equal(attempts.length, 1);
  assert.equal(publications.length, 2);
  const [first, second] = publications;
  await move(snapshot(both, { wlan0: '3' }));
  assert.equal(first.active, false);
  assert.equal(first.isCurrent(), false);
  assert.equal(second.active, true);
  assert.equal(attempts.length, 1, 'carrier change alone does not reissue TLS');
  policy.fail = true;
  const changed = snapshot({ wlan2: [row(ap)], wlan0: [row('10.209.30.10')] });
  const partial = await move(changed);
  assert.equal(partial.state, 'active');
  assert.match(partial.error, /signing failed/u);
  assert.equal(accepts(wifi, wifi), false);
  assert.equal(accepts('10.209.30.10', '10.209.30.10'), false);
  assert.deepEqual(partial.wifiLinks.map(l => l.ip), [ap]);
  policy.fail = false;
  const restored = await move(changed);
  assert.equal(restored.error, undefined);
  assert.equal(accepts('10.209.30.10', '10.209.30.10'), true);
  const updated = await get(g, ca, { cookie });
  assert.equal(updated.code, 303);
  assert.notEqual(updated.leaf.fingerprint256, login.leaf.fingerprint256);
  assert.ok(new X509Certificate(updated.leaf.raw).checkIP('10.209.30.10'));
  assert.equal(new X509Certificate(updated.leaf.raw).checkIP(wifi), undefined);
  const offline = await move(snapshot({}));
  assert.equal(offline.state, 'active');
  assert.equal(offline.host, '');
  assert.deepEqual(offline.urls, []);
  assert.equal(offline.loopbackUrl, started.loopbackUrl);
  assert.ok(publications.every(p => !p.active));
  assert.equal(bindings.length, 1);
  assert.equal(power.starts, 1);
  assert.equal(controller.gateway, g);
  assert.equal(ws.readyState, WebSocket.OPEN);
  const closed = once(ws, 'close', { signal: t.signal });
  const stopped = await controller.invoke({ action: 'stop' });
  await closed;
  assert.equal(stopped.loopbackUrl, undefined);
  assert.equal(power.held, false);
  assert.equal(stopped.caCertificate, undefined);
  assert.equal(g.server.listening, false);
  assert.equal((await move(snapshot(both))).state, 'disabled');
});

test('address races never bind a stale identity; independent mDNS failures leave both IPs available', {
  timeout: 30000,
}, async t => {
  const { policy, controller, bindings, publications, move } = await fixture(t);
  policy.whileSigning = () => { policy.snapshot = snapshot({}); };
  const starting = await controller.invoke({ action: 'start' });
  assert.equal(starting.state, 'waiting');
  assert.equal(bindings.length, 0);
  policy.whileSigning = undefined;
  assert.equal((await move(snapshot({}))).state, 'active');
  policy.blocked = wifi;
  const online = await move(snapshot(both));
  assert.equal(controller.gateway.password, starting.password);
  assert.equal(online.wifiLinks.length, 2);
  assert.ok(online.wifiUrl);
  assert.equal(online.wifiNameUnavailable, true, 'one link is still retrying multicast');
  assert.deepEqual(publications.map(link => link.ip), [ap]);
  policy.blocked = undefined;
  controller.gateway.publications.get(wifi).retryAt = 0;
  assert.equal((await move(snapshot(both))).wifiNameUnavailable, false);
  assert.deepEqual(publications.map(link => link.ip), [ap, wifi]);
  assert.equal(bindings.length, 1);
});

test('IPv4-only kernels still cover every adapter, but conflicts never change the port or address', async () => {
  for (const code of ['EAFNOSUPPORT', 'EADDRINUSE', 'EACCES']) {
    const attempts = [];
    const gateway = {
      host: '::', dualStack: true, port: 3081, server: { address: () => ({ port: 3081 }) },
      async bind(_, host) {
        attempts.push([host, this.port]);
        if (host === '::') throw Object.assign(new Error(code), { code });
      },
      async refreshPublication() {}, urls: () => [],
    };
    const start = WebUiGateway.prototype.listen.call(gateway);
    if (code === 'EAFNOSUPPORT') {
      await start;
      assert.deepEqual(attempts, [['::', 3081], ['0.0.0.0', 3081]]);
    } else {
      await assert.rejects(start, { code });
      assert.deepEqual(attempts, [['::', 3081]]);
    }
  }
});
