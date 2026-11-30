import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { WebUiController, ACCESS_KEY, INSTANCE_KEY } from '../plugin/lib/webui-controller.mjs';
import { WebUiGateway } from '../plugin/lib/webui-gateway.mjs';

const CONNECTIONS = '/__remote-dsh/connections';
const PROBE = '/__remote-dsh/probe';
const NONCE = '0123456789abcdef'.repeat(2);

async function localGateway(t, options) {
  const gateway = new WebUiGateway({ adapter: {}, host: '127.0.0.1', port: 0, ...options });
  t.after(() => gateway.close());
  const urls = await gateway.listen();
  return { gateway, origin: urls.find(url => url.startsWith('http://127.0.0.1:')) };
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

// Use node:http for fixture Host/Origin overrides; fetch controls the Host header.
function requestWithHost(origin, path, { body, headers, method = 'GET' }) {
  return new Promise((resolve, reject) => {
    const req = httpRequest(`${origin}${path}`, { method, headers: { ...headers, ...(body ? { 'content-length': Buffer.byteLength(body) } : {}) } }, res => {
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
  assert.deepEqual(manifest, { version: 1, probeKey: manifest.probeKey, urls: ['https://remote.example.test'] });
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

test('RemoteDSH advertises canonical unicast candidates for the actual listener, not Desktop-only links', () => {
  const addresses = () => ({
    'loopback': [{ address: '127.0.0.1', internal: true }, { address: '2001:db8::1', internal: true }],
    'one': [
      { address: '192.168.2.7' }, { address: '0.0.0.0' }, { address: '127.1.2.3' }, { address: '169.254.2.3' },
      { address: 'FD00:0000:0000:0000:0000:0000:0000:0004' }, { address: '::1' }, { address: '::' },
      { address: 'fe80::1%3' }, { address: 'fea0::1' }, { address: '::ffff:127.1.2.3' }, { address: 'ff02::1' },
    ],
    'two': [{ address: '10.58.20.3' }, { address: '192.168.2.7' }, { address: 'fd00::4' }, { address: '2001:db8::5' }],
  });
  const gateway = (host, publicUrl) => new WebUiGateway({ host, port: 3081, publicUrl });
  assert.deepEqual(gateway('::', 'https://DSH.Example.Test:443/').connectionUrls(addresses), [
    'https://dsh.example.test', 'http://192.168.2.7:3081', 'http://[fd00::4]:3081', 'http://10.58.20.3:3081', 'http://[2001:db8::5]:3081',
  ]);
  const ipv4Urls = ['http://192.168.2.7:3081', 'http://10.58.20.3:3081'];
  assert.deepEqual(gateway('0.0.0.0', 'http://192.168.2.7:3081/').connectionUrls(addresses), ipv4Urls);
  assert.deepEqual(gateway('::ffff:0.0.0.0').connectionUrls(addresses), ipv4Urls);
  assert.deepEqual(gateway('FD00:0000::5', 'https://localhost.:443/').connectionUrls(addresses), ['http://[fd00::5]:3081']);
  assert.deepEqual(gateway('127.0.0.1').connectionUrls(addresses), []);
  assert.deepEqual(gateway('fe80::1%5', 'https://[::ffff:127.1.2.3]:443/').connectionUrls(addresses), []);
});

test('RemoteDSH identity survives a listener restart, controller recreation and a password change', { timeout: 10000 }, async t => {
  const records = new Map();
  const writes = [];
  const makeController = () => new WebUiController({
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

test('configured public HTTPS keeps Secure cookies without breaking direct HTTP LAN sign-in', { timeout: 10000 }, async t => {
  const password = 'local-test-password';
  const { gateway, origin } = await localGateway(t, { publicUrl: 'https://dsh.example.test', password });
  const body = new URLSearchParams({ password }).toString();
  const lanHost = `192.168.2.7:${gateway.port}`;
  const lanHeaders = { host: lanHost, origin: `http://${lanHost}`, 'content-type': 'application/x-www-form-urlencoded' };
  const direct = await requestWithHost(origin, '/__login', { method: 'POST', body, headers: lanHeaders });
  assert.equal(direct.statusCode, 303);
  assert.doesNotMatch(direct.headers['set-cookie'][0], /; Secure(?:;|$)/u);
  assert.match(direct.headers['set-cookie'][0], /; HttpOnly; SameSite=Lax; Path=\//u);
  const cookie = direct.headers['set-cookie'][0].split(';')[0];
  assert.equal((await requestWithHost(origin, CONNECTIONS, { headers: { host: lanHost, cookie } })).statusCode, 200);
  assert.equal((await requestWithHost(origin, CONNECTIONS, { headers: { host: 'dsh.example.test' } })).statusCode, 401);

  for (const headers of [
    { ...lanHeaders, host: 'DSH.EXAMPLE.TEST:443', origin: 'https://dsh.example.test' },
    { ...lanHeaders, origin: 'https://dsh.example.test', 'x-forwarded-proto': 'https' },
  ]) {
    const secure = await requestWithHost(origin, '/__login', { method: 'POST', body, headers });
    assert.equal(secure.statusCode, 303);
    assert.match(secure.headers['set-cookie'][0], /; Secure(?:;|$)/u);
  }
  const tokenLogin = await requestWithHost(origin, `/?token=${password}&keep=1`, { headers: { host: lanHost } });
  assert.equal(tokenLogin.statusCode, 303);
  assert.equal(tokenLogin.headers.location, '/?keep=1');
  assert.doesNotMatch(tokenLogin.headers['set-cookie'][0], /; Secure(?:;|$)/u);
});
