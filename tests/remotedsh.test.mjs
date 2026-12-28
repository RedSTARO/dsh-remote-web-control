import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { request as httpsRequest } from 'node:https';
import { testTls } from './test-tls.mjs';
import { Config } from '../plugin/index.js';
import { validateLanIp } from '../plugin/lib/lan-tls.mjs';
import { WebUiController, ACCESS_KEY, INSTANCE_KEY } from '../plugin/lib/webui-controller.mjs';
import { WebUiGateway } from '../plugin/lib/webui-gateway.mjs';

const CONNECTIONS = '/__remote-dsh/connections';
const PROBE = '/__remote-dsh/probe';
const NONCE = '0123456789abcdef'.repeat(2);

async function localGateway(t, options) {
  const gateway = new WebUiGateway({ adapter: {}, host: '127.0.0.1', port: 0, tls: testTls, ...options });
  t.after(() => gateway.close());
  const urls = await gateway.listen();
  return { gateway, origin: urls.find(url => url.startsWith('https://127.0.0.1:')) };
}

function login(origin, password) {
  return fetch(`${origin}/__login`, { method: 'POST', body: new URLSearchParams({ password }), redirect: 'manual' });
}

function assertDiscoveryHeaders(response) {
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  for (const header of ['location', 'set-cookie', 'access-control-allow-origin']) assert.equal(response.headers.get(header), null);
}

function probe(origin, nonce = NONCE) {
  return fetch(`${origin}${PROBE}`, { method: 'HEAD', headers: { 'X-RemoteDSH-Nonce': nonce }, redirect: 'manual' });
}

function expectedProof(key, nonce) {
  return createHmac('sha256', Buffer.from(key, 'ascii')).update(`remotedsh-probe-v1:${nonce}`, 'ascii').digest('hex');
}

async function signInAndReadManifest(origin, password) {
  const signedIn = await login(origin, password);
  assert.equal(signedIn.status, 303);
  const cookie = signedIn.headers.get('set-cookie')?.split(';')[0];
  assert.ok(cookie);
  const response = await fetch(`${origin}${CONNECTIONS}`, { headers: { cookie } });
  assert.equal(response.status, 200);
  return { response, cookie };
}

// Verify the loopback SAN even when overriding the Host header for the fixture.
function requestWithHost(origin, path, { body, headers, method = 'GET' }) {
  return new Promise((resolve, reject) => {
    const req = httpsRequest(`${origin}${path}`, { method, servername: '', headers: { ...headers, ...(body ? { 'content-length': Buffer.byteLength(body) } : {}) } }, res => {
      res.resume();
      res.on('end', () => resolve(res));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end(body);
  });
}

test('RemoteDSH manifest requires an existing session cookie and is never forwarded to the Host', { timeout: 10000 }, async t => {
  const password = 'test-only-password';
  const { gateway, origin } = await localGateway(t, {
    adapter: { createPeer: () => assert.fail('Discovery must not allocate a Peer') },
    publicUrl: 'https://REMOTE.example.test:443/', password,
  });
  for (const [path, headers] of [[CONNECTIONS, {}], [CONNECTIONS, { cookie: 'dsh_remote_web=invalid' }], [`${CONNECTIONS}?token=${password}`, {}]]) {
    const denied = await fetch(`${origin}${path}`, { headers, redirect: 'manual' });
    assert.equal(denied.status, 401);
    assertDiscoveryHeaders(denied);
    assert.equal(await denied.text(), '');
  }
  assert.equal(gateway.clients, 0);

  const { response, cookie } = await signInAndReadManifest(origin, password);
  assertDiscoveryHeaders(response);
  assert.match(response.headers.get('content-type'), /^application\/json(?:;|$)/u);
  const manifest = await response.json();
  assert.match(manifest.probeKey, /^[0-9a-f]{64}$/u);
  assert.deepEqual(manifest, { version: 1, probeKey: manifest.probeKey, urls: [] });
  assert.equal((await probe(origin)).headers.get('x-remotedsh-proof'), expectedProof(manifest.probeKey, NONCE));
  assert.deepEqual(gateway.urls(), ['https://REMOTE.example.test:443/', origin], 'Desktop links remain unchanged');
  for (const method of ['HEAD', 'POST', 'OPTIONS']) {
    const denied = await fetch(`${origin}${CONNECTIONS}`, { method, headers: { cookie }, redirect: 'manual' });
    assert.equal(denied.status, 405);
    assert.equal(denied.headers.get('allow'), 'GET');
    assertDiscoveryHeaders(denied);
    assert.equal(await denied.text(), '');
  }
  assert.equal(gateway.clients, 1);
  assert.equal((await fetch(`${origin}/__logout`, { headers: { cookie }, redirect: 'manual' })).status, 303);
  assert.equal((await fetch(`${origin}${CONNECTIONS}`, { headers: { cookie } })).status, 401);
});

test('RemoteDSH HEAD probe proves the ASCII key without granting access', { timeout: 10000 }, async t => {
  const key = '0123456789abcdef'.repeat(4);
  const { gateway, origin } = await localGateway(t, {
    adapter: { createPeer: () => assert.fail('A probe must not allocate a Peer') }, probeKey: key,
  });
  for (const nonce of [NONCE, 'fedcba9876543210'.repeat(2)]) {
    const response = await probe(origin, nonce);
    assert.equal(response.status, 204);
    assertDiscoveryHeaders(response);
    assert.equal(response.headers.get('x-remotedsh-proof'), expectedProof(key, nonce));
    assert.equal(await response.text(), '');
  }
  for (const nonce of [undefined, '', NONCE.toUpperCase(), NONCE.slice(1), `${NONCE}0`, 'g'.repeat(32), `${NONCE}, ${NONCE}`]) {
    const response = await fetch(`${origin}${PROBE}`, { method: 'HEAD', headers: nonce === undefined ? {} : { 'X-RemoteDSH-Nonce': nonce } });
    assert.equal(response.status, 400);
    assertDiscoveryHeaders(response);
    assert.equal(response.headers.get('x-remotedsh-proof'), null);
  }
  for (const method of ['GET', 'POST', 'OPTIONS']) {
    const response = await fetch(`${origin}${PROBE}`, { method, headers: { 'X-RemoteDSH-Nonce': NONCE } });
    assert.equal(response.status, 405);
    assert.equal(response.headers.get('allow'), 'HEAD');
    assert.equal(response.headers.get('x-remotedsh-proof'), null);
  }
  assert.equal(gateway.clients, 0);
  assert.equal((await fetch(`${origin}/api/session/list`, { headers: { 'X-RemoteDSH-Nonce': NONCE } })).status, 401);
});

test('legacy wildcard settings select only the certified LAN origin on 3081', () => {
  const ip = '192.168.2.5';
  for (const host of ['::', '127.0.0.1', '0.0.0.0', '198.18.0.1', '192.168.2.5/24']) assert.throws(() => validateLanIp(host));
  for (const host of ['::', '0.0.0.0', ip]) {
    const gateway = new WebUiGateway({ host, port: 3081, tls: { ...testTls, ip } });
    assert.deepEqual(gateway.urls(), ['https://192.168.2.5:3081']);
    assert.deepEqual(gateway.connectionUrls(), gateway.urls());
    for (const port of [0, 3082]) assert.throws(() => new WebUiGateway({ host, port, tls: { ...testTls, ip } }), /3081/u);
  }
  assert.throws(() => new WebUiGateway({ host: '192.168.2.6', port: 3081, tls: testTls }));
  assert.throws(() => new WebUiGateway({ host: '::', port: 3081, tls: testTls, publicUrl: 'http://remote.invalid' }));
});

test('public config, save and start require 3081 even for a loopback address in the request', async () => {
  assert.equal(Config({}).port, 3081);
  const controller = new WebUiController({ config: Config({ port: 3081 }) });
  for (const port of [0, 3080, 3082, '3081', 65536]) {
    assert.throws(() => Config({ port }), /3081/u);
    for (const host of ['::', '0.0.0.0', '192.168.2.5', '127.0.0.1']) {
      for (const action of ['save', 'start']) {
        await assert.rejects(controller.invoke({ action, host, port, tls: { ip: '127.0.0.1' } }), /3081/u);
      }
    }
  }
  assert.equal(controller.snapshot().state, 'disabled');
  assert.equal(controller.snapshot().settings.port, 3081);
});

test('an old port blocks auto-start without losing the saved password or rewriting the grant', async () => {
  const password = 'test-only-password';
  const payload = { ...Config({}), port: 0, password, autoStart: true };
  const writes = [];
  const controller = new WebUiController({ config: Config({}), credentials: {
    async readRecord(key) { assert.equal(key, ACCESS_KEY); return { kind: 'grant', payload }; },
    async modifyRecord(key, update) { writes.push([key, await update()]); },
  } });
  await controller.initialize();
  const status = controller.snapshot();
  assert.equal(status.state, 'error');
  assert.match(status.error, /3081/u);
  assert.equal(status.hasCustomPassword, true);
  assert.deepEqual(status.urls, []);
  assert.deepEqual(writes, []);
  await controller.invoke({ action: 'save', port: 3081 });
  assert.deepEqual(writes, [[ACCESS_KEY, { kind: 'grant', payload: { ...payload, port: 3081 } }]]);
});

test('RemoteDSH identity survives a listener restart, controller recreation and a password change', { timeout: 10000 }, async t => {
  const records = new Map();
  const writes = [];
  const makeController = () => new WebUiController({
    tls: testTls,
    adapter: { dispose() {} }, config: { host: '127.0.0.1', port: 0, publicUrl: '' }, power: { start() {}, stop() {} },
    credentials: {
      async readRecord(key) { return structuredClone(records.get(key)); },
      async modifyRecord(key, modify) {
        const next = await modify(await this.readRecord(key));
        if (next !== undefined) { records.set(key, structuredClone(next)); writes.push(key); }
        return this.readRecord(key);
      },
    },
  });
  const first = makeController();
  t.after(() => first.dispose());
  const firstPassword = 'test-password-one', secondPassword = 'test-password-two';
  await first.initialize();
  await first.invoke({ action: 'save', autoStart: true, password: firstPassword });
  const started = await first.invoke({ action: 'start' });
  assert.equal(started.password, undefined);
  assert.equal(started.probeKey, undefined);
  const original = await signInAndReadManifest(started.urls[0], firstPassword);
  const { probeKey: key } = await original.response.json();
  assert.match(key, /^[0-9a-f]{64}$/u);
  assert.deepEqual(records.get(INSTANCE_KEY), { kind: 'grant', payload: { probeKey: key } });
  assert.equal(records.get(ACCESS_KEY).payload.probeKey, undefined);

  await first.invoke({ action: 'stop' });
  const restarted = await first.invoke({ action: 'start' });
  assert.equal((await probe(restarted.urls[0])).headers.get('x-remotedsh-proof'), expectedProof(key, NONCE));
  await first.invoke({ action: 'stop' });
  await first.invoke({ action: 'save', autoStart: true, password: secondPassword });
  await first.dispose();

  const second = makeController();
  t.after(() => second.dispose());
  await second.initialize();
  const autoStarted = await second.invoke({ action: 'status' });
  assert.equal(autoStarted.state, 'active');
  const [origin] = autoStarted.urls;
  assert.equal((await probe(origin)).headers.get('x-remotedsh-proof'), expectedProof(key, NONCE));
  assert.equal((await fetch(`${origin}${CONNECTIONS}`, { headers: { cookie: original.cookie } })).status, 401);
  assert.equal((await login(origin, firstPassword)).status, 401);
  const current = await signInAndReadManifest(origin, secondPassword);
  assert.equal((await current.response.json()).probeKey, key);
  assert.deepEqual(writes, [ACCESS_KEY, INSTANCE_KEY, ACCESS_KEY]);
});

test('a slow old listener releases the same port to the HTTPS gateway on automatic startup', { timeout: 8000 }, async t => {
  const { gateway, origin } = await localGateway(t, {});
  const port = gateway.port;
  const payload = { host: '127.0.0.1', port, password: 'test-password-switch', autoStart: true, publicUrl: '' };
  const controller = new WebUiController({ adapter: { dispose() {} }, config: {}, tls: testTls,
    credentials: { async readRecord(name) { return { kind: 'grant', payload: name === ACCESS_KEY ? payload : { probeKey: 'a'.repeat(64) } }; } },
    power: { start() {}, stop() {} },
  });
  t.after(() => controller.dispose());
  await controller.initialize();
  assert.equal(controller.snapshot().state, 'error');
  assert.match(controller.snapshot().error, /EADDRINUSE/);
  await gateway.close();
  await new Promise(resolve => setTimeout(resolve, 1300));
  assert.equal(controller.snapshot().state, 'active');
  assert.deepEqual(controller.snapshot().urls, [origin]);
  assert.equal((await probe(origin)).status, 204);
});

test('only TLS accepts login; cookie issuance and removal are host-only and Secure', { timeout: 10000 }, async t => {
  const password = 'local-test-password';
  const { origin } = await localGateway(t, { password });
  const body = new URLSearchParams({ password }).toString();
  const lanHost = new URL(origin).host;
  const lanHeaders = { host: lanHost, origin, 'content-type': 'application/x-www-form-urlencoded' };
  await assert.rejects(fetch(`http://${lanHost}/__login`, { signal: AbortSignal.timeout(2500) }), TypeError);
  const denied = await requestWithHost(origin, '/__login', { method: 'POST', body, headers: { ...lanHeaders, origin: `http://${lanHost}` } });
  assert.equal(denied.statusCode, 403);
  const direct = await requestWithHost(origin, '/__login', { method: 'POST', body, headers: lanHeaders });
  assert.equal(direct.statusCode, 303);
  assert.match(direct.headers['set-cookie'][0], /^__Host-dsh_remote_web=[a-zA-Z0-9_-]{43}; HttpOnly; SameSite=Lax; Path=\/; Secure;/u);
  assert.equal(direct.headers['permissions-policy'], 'microphone=(self), camera=()');
  const cookie = direct.headers['set-cookie'][0].split(';')[0];
  assert.equal((await requestWithHost(origin, CONNECTIONS, { headers: { host: lanHost, cookie } })).statusCode, 200);
  assert.equal((await requestWithHost(origin, CONNECTIONS, { headers: { host: '192.168.2.6:3081', cookie } })).statusCode, 421);
  const logout = await requestWithHost(origin, '/__logout', { headers: { host: lanHost, cookie } });
  assert.match(logout.headers['set-cookie'][0], /^__Host-dsh_remote_web=; .*Secure; Max-Age=0$/u);
  const tokenLogin = await requestWithHost(origin, `/?token=${password}&keep=1`, { headers: { host: lanHost } });
  assert.equal(tokenLogin.statusCode, 303);
  assert.equal(tokenLogin.headers.location, '/?keep=1');
  assert.match(tokenLogin.headers['set-cookie'][0], /; Secure(?:;|$)/u);
});
