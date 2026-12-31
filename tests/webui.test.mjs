import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, X509Certificate } from 'node:crypto';
import { EventEmitter, on, once } from 'node:events';
import { mkdir, realpath } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import WebSocket from 'ws';
import { hostFixture, prompt, rpcRequest } from './host-fixture.mjs';
import { createWebUiAdapter } from '../plugin/lib/webui-adapter.mjs';
import { WebUiController } from '../plugin/lib/webui-controller.mjs';
import { WebUiGateway } from '../plugin/lib/webui-gateway.mjs';
import * as Plugin from '../plugin/index.js';
import { testCa, testTls } from './test-tls.mjs';

const CONTROL_PATH = '/remote-web-control/control';
const CONTROL_HEADERS = { 'content-type': 'application/json', 'x-dsh-remote-control': '1' };
const LOOPBACK_SETTINGS = { host: '127.0.0.1', port: 0, publicUrl: '', turnOffDisplay: false };

async function mountControl(f, settings = {}) {
  const scope = f.ctx.plugin(Plugin, { ...LOOPBACK_SETTINGS, ...settings, port: 3081 });
  await scope;
  if (scope.error) throw scope.error;
  return scope;
}

function requestControl(origin, body, headers = CONTROL_HEADERS) {
  return request(origin, CONTROL_PATH, headers, {
    method: 'POST', body: JSON.stringify(body), redirect: 'manual', signal: AbortSignal.timeout(5000),
  });
}

async function readControl(response) {
  assert.match(response.headers.get('content-type') ?? '', /^application\/json(?:;|$)/u);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  return { status: response.status, body: await response.json() };
}

function control(origin, headers = {}) {
  return async body => readControl(await requestControl(origin, body, { ...CONTROL_HEADERS, ...headers }));
}

async function assertControlDenied(pendingResponse, status) {
  const response = await pendingResponse;
  assert.equal(response.status, status);
  assert.equal(response.headers.get('location'), null);
  assert.equal(response.headers.get('set-cookie'), null);
  const { body } = await readControl(response);
  assert.equal(typeof body.error, 'string');
  assert.equal(body.caCertificate, undefined);
  assert.ok(!JSON.stringify(body).includes(testTls.caCertificate.derBase64));
  return body;
}

function assertControlSnapshot(response, expected, passwords) {
  assert.equal(response.status, 200);
  const { state, host, port, publicUrl, turnOffDisplay, settings, urls, autoStart, hasCustomPassword } = response.body;
  assert.deepEqual({ state, live: { host, port, publicUrl, turnOffDisplay }, settings, urls, autoStart, hasCustomPassword }, expected);
  assert.equal(Object.hasOwn(response.body, 'password'), false);
  const json = JSON.stringify(response.body);
  for (const password of passwords) assert.ok(!json.includes(password), 'control response must not include a password');
}

test('Desktop saves auto-start across remount and can edit settings while active', { timeout: 20000 }, async t => {
  const f = await hostFixture(t);
  const send = control(f.origin);
  const first = await mountControl(f);
  const password = '测试-unique + password';
  assert.equal((await send({ action: 'save', autoStart: true })).status, 400);
  const saved = await send({ action: 'save', autoStart: true, password, turnOffDisplay: false });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.password, undefined);
  assert.equal(saved.body.state, 'disabled');
  assert.equal(saved.body.turnOffDisplay, false);
  await first.dispose();
  const second = await mountControl(f);
  const { body } = await send({ action: 'status' });
  assert.equal(body.autoStart, true);
  assert.equal(body.hasCustomPassword, true);
  assert.equal(body.state, 'active');
  assert.equal(body.turnOffDisplay, false);
  assert.equal(body.password, undefined);
  const [origin] = body.urls;
  const cookie = await signIn(origin, password);
  const live = { ...LOOPBACK_SETTINGS, port: Number(new URL(origin).port) };
  // Check a different bind address and fixed port without actually binding them.
  const pending = { host: '127.0.0.1', port: live.port === 65535 ? 65534 : 65535, publicUrl: 'https://desktop-next.example.invalid', turnOffDisplay: true };
  const expected = { state: 'active', live, settings: pending, urls: [origin], autoStart: true, hasCustomPassword: true };
  assertControlSnapshot(await send({ action: 'save', ...pending, autoStart: true }), expected, [password]);
  assertControlSnapshot(await control(origin, { cookie, origin })({ action: 'status' }), expected, [password]);
  await send({ action: 'stop' });
  assert.equal((await send({ action: 'save', autoStart: false, clearPassword: true })).body.hasCustomPassword, false);
  await second.dispose();
  await mountControl(f);
  assert.equal((await send({ action: 'status' })).body.state, 'disabled');
});

function request(origin, path, headers = {}, init = {}) {
  return fetch(`${origin}${path}`, { ...init, headers: { ...headers, ...init.headers } });
}

function cookieOf(response) {
  return response.headers.get('set-cookie')?.split(';')[0];
}

function login(origin, password) {
  return request(origin, '/__login', {}, { method: 'POST', body: new URLSearchParams({ password }), redirect: 'manual' });
}

async function signIn(origin, password) {
  const response = await login(origin, password);
  await response.text();
  assert.equal(response.status, 303);
  const cookie = cookieOf(response);
  assert.ok(cookie);
  return cookie;
}

test('host and signed-in remote status expose only the active public CA as DER, never TLS material or login secrets', { timeout: 20000 }, async t => {
  const f = await hostFixture(t);
  await mountControl(f);
  const host = control(f.origin), status = { action: 'status' };
  assert.equal((await host(status)).body.caCertificate, undefined);
  const { body: started } = await host({ action: 'start' });
  const [origin] = started.urls;
  const cookie = await signIn(origin, started.password);
  const remote = control(origin, { cookie, origin });
  const id = createHash('sha256').update(testCa.raw).digest('hex').slice(0, 12);
  const expected = { filename: `RemoteDSH-${id}-CA.cer`, fingerprint256: testCa.fingerprint256, derBase64: testCa.raw.toString('base64') };
  assert.deepEqual(started.caCertificate, expected);
  const forged = { filename: 'forged.cer', derBase64: 'ZmFrZQ==' };
  for (const response of [await host(status), await remote({ ...status, caCertificate: forged }),
    await remote({ action: 'save', caCertificate: forged, tls: { caCertificate: forged } })]) {
    assert.equal(response.status, 200);
    const { body } = response;
    assert.deepEqual(body.caCertificate, expected);
    const bytes = Buffer.from(body.caCertificate.derBase64, 'base64');
    assert.deepEqual(bytes, testCa.raw);
    const downloaded = new X509Certificate(bytes);
    assert.equal(downloaded.ca, true);
    assert.equal(new X509Certificate(testTls.cert).verify(downloaded.publicKey), true);
    const json = JSON.stringify(body);
    assert.doesNotMatch(json, /PRIVATE KEY|"(?:key|cert|tls|probeKey|password)"|"type":"Buffer"/u);
    for (const value of [started.password, cookie, testTls.key.toString('base64')]) assert.ok(!json.includes(value));
  }
  assert.equal((await host({ action: 'stop' })).body.caCertificate, undefined);
  assert.equal((await host(status)).body.caCertificate, undefined);
});

test('remote settings control checks login, origin, method, and the control header', { timeout: 20000 }, async t => {
  const f = await hostFixture(t);
  await mountControl(f);
  const send = control(f.origin);
  const started = await send({ action: 'start' });
  assert.equal(started.status, 200);
  const [origin] = started.body.urls;
  const status = { action: 'status' };
  const save = { action: 'save', publicUrl: 'https://blocked.example.invalid' };

  await assertControlDenied(requestControl(origin, status), 401);
  await assertControlDenied(requestControl(origin, save), 401);
  await assertControlDenied(requestControl(origin, status, { ...CONTROL_HEADERS, cookie: 'dsh_remote_web=invalid' }), 401);
  await assertControlDenied(request(origin, `${CONTROL_PATH}?${new URLSearchParams({ token: started.body.password })}`, {}, { redirect: 'manual' }), 401);

  const cookie = await signIn(origin, started.body.password);
  const signedIn = { ...CONTROL_HEADERS, cookie, origin };
  await assertControlDenied(requestControl(origin, status, { ...signedIn, origin: 'https://cross-origin.example.invalid' }), 403);
  await assertControlDenied(requestControl(origin, status, { cookie, origin }), 403);
  await assertControlDenied(requestControl(origin, save, { ...signedIn, origin: 'https://cross-origin.example.invalid' }), 403);
  await assertControlDenied(requestControl(origin, save, { cookie, origin, 'content-type': 'application/json' }), 403);
  await assertControlDenied(requestControl(origin, save, { ...signedIn, 'x-dsh-remote-control': '0' }), 403);
  await assertControlDenied(requestControl(origin, { action: 'start' }, signedIn), 403);
  await assertControlDenied(requestControl(origin, { action: 'stop' }, signedIn), 403);
  await assertControlDenied(request(origin, CONTROL_PATH, signedIn, { redirect: 'manual' }), 405);

  const secret = 'test-pass';
  // Node's parser can include part of malformed JSON in its error message.
  const malformed = await assertControlDenied(request(origin, CONTROL_PATH, signedIn, {
    method: 'POST', body: `{"action":"save","password":${secret}}`, redirect: 'manual',
  }), 400);
  assert.ok(!JSON.stringify(malformed).includes(secret), 'invalid JSON must not echo its contents');
  await assertControlDenied(requestControl(origin, { ...save, padding: 'a'.repeat(64 * 1024) }, signedIn), 413);

  assertControlSnapshot(await control(origin, { cookie, origin })(status), {
    state: 'active', live: { ...LOOPBACK_SETTINGS, port: Number(new URL(origin).port) }, settings: LOOPBACK_SETTINGS,
    urls: [origin], autoStart: false, hasCustomPassword: false,
  }, [started.body.password]);
  const logout = await request(origin, '/__logout', { cookie }, { redirect: 'manual' });
  assert.equal(logout.status, 303);
  await logout.text();
  await assertControlDenied(requestControl(origin, status, signedIn), 401);
  await assertControlDenied(requestControl(origin, save, signedIn), 401);
  assert.deepEqual((await send(status)).body.settings, LOOPBACK_SETTINGS);
});

test('signed-in remote edits apply at the next start without changing the live listener or login', { timeout: 20000 }, async t => {
  const f = await hostFixture(t);
  const initial = { ...LOOPBACK_SETTINGS, publicUrl: 'https://current.example.invalid' };
  const first = await mountControl(f, initial);
  const desktop = control(f.origin);
  const started = await desktop({ action: 'start' });
  assert.equal(started.status, 200);
  const oldPassword = started.body.password;
  assert.match(oldPassword, /^[A-Za-z0-9_-]{12}$/u);
  const origin = started.body.urls.find(url => url.startsWith('https://127.0.0.1:'));
  assert.ok(origin);
  const cookie = await signIn(origin, oldPassword);
  const remote = control(origin, { cookie, origin });
  const status = { action: 'status' };
  const live = { ...initial, port: Number(new URL(origin).port) };
  const liveSnapshot = { state: 'active', live, urls: [initial.publicUrl, origin], settings: initial, autoStart: false, hasCustomPassword: false };
  const newPassword = '下一次 unique + password';
  const passwords = [oldPassword, newPassword];
  assertControlSnapshot(await remote(status), liveSnapshot, passwords);

  const ws = new WebSocket(origin.replace('https:', 'wss:') + '/api/remote.mux', { headers: { cookie, origin } });
  t.after(() => ws.terminate());
  await once(ws, 'open', { signal: t.signal });
  const pending = { ...LOOPBACK_SETTINGS, publicUrl: 'https://next.example.invalid', turnOffDisplay: true };
  const savedSnapshot = { ...liveSnapshot, settings: pending, autoStart: true, hasCustomPassword: true };
  assertControlSnapshot(await remote({ action: 'save', ...pending, autoStart: true, password: newPassword }), savedSnapshot, passwords);
  assertControlSnapshot(await remote(status), savedSnapshot, passwords);
  assertControlSnapshot(await desktop(status), savedSnapshot, passwords);
  // Saving a new public URL must not change the Origin checks of existing logins.
  assertControlSnapshot(await control(origin, { cookie, origin: initial.publicUrl })(status), savedSnapshot, passwords);
  await assertControlDenied(requestControl(origin, status, { ...CONTROL_HEADERS, cookie, origin: pending.publicUrl }), 403);

  const pong = once(ws, 'pong', { signal: AbortSignal.timeout(3000) });
  ws.ping('still here');
  assert.deepEqual(await pong, [Buffer.from('still here')]);
  const denied = await login(origin, newPassword);
  assert.equal(denied.status, 401, 'the saved password is not live yet');
  await denied.text();
  await signIn(origin, oldPassword);

  const closed = once(ws, 'close', { signal: AbortSignal.timeout(3000) });
  const [stopped] = await Promise.all([desktop({ action: 'stop' }), closed]);
  assertControlSnapshot(stopped, { ...savedSnapshot, state: 'disabled', live: pending, urls: [] }, passwords);
  await first.dispose();
  await mountControl(f, initial);
  const restarted = await desktop(status);
  assert.equal(restarted.status, 200);
  const newOrigin = restarted.body.urls.find(url => url.startsWith('https://127.0.0.1:'));
  assert.ok(newOrigin);
  const restartedSnapshot = { ...savedSnapshot, live: { ...pending, port: Number(new URL(newOrigin).port) }, urls: [pending.publicUrl, newOrigin] };
  assertControlSnapshot(restarted, restartedSnapshot, passwords);
  await assertControlDenied(requestControl(newOrigin, status, { ...CONTROL_HEADERS, cookie, origin: newOrigin }), 401);
  const oldLogin = await login(newOrigin, oldPassword);
  assert.equal(oldLogin.status, 401);
  await oldLogin.text();
  const newCookie = await signIn(newOrigin, newPassword);
  assertControlSnapshot(await control(newOrigin, { cookie: newCookie, origin: pending.publicUrl })(status), restartedSnapshot, passwords);
  await assertControlDenied(requestControl(newOrigin, status, { ...CONTROL_HEADERS, cookie: newCookie, origin: initial.publicUrl }), 403);
  assert.deepEqual(f.failures, []);
});

test('Desktop stop closes a queued remote save without applying it', { timeout: 15000 }, async t => {
  const f = await hostFixture(t);
  await mountControl(f);
  const desktop = control(f.origin);
  const started = await desktop({ action: 'start' });
  assert.equal(started.status, 200);
  const [origin] = started.body.urls;
  const cookie = await signIn(origin, started.body.password);

  // Pause stop just before it revokes the sessions and closes their sockets.
  const closing = Promise.withResolvers();
  const allowClose = Promise.withResolvers();
  const close = WebUiGateway.prototype.close;
  t.mock.method(WebUiGateway.prototype, 'close', async function () {
    closing.resolve();
    await allowClose.promise;
    return close.call(this);
  });
  const queued = Promise.withResolvers();
  const allowTeardown = Promise.withResolvers();
  const invoke = WebUiController.prototype.invoke;
  t.mock.method(WebUiController.prototype, 'invoke', function (body, admit) {
    const result = invoke.call(this, body, admit);
    if (!admit || body.action !== 'save') return result;
    queued.resolve();
    // Let fixture disposal unwind even if close regresses and waits on this handler.
    return Promise.race([result, allowTeardown.promise]);
  });
  const timer = new AbortController();
  const timedOut = delay(3500, undefined, { signal: timer.signal }).then(() => assert.fail('Stop or remote save did not settle'));
  try {
    const [stopped] = await Promise.race([timedOut, Promise.all([
      desktop({ action: 'stop' }),
      closing.promise.then(() => {
        if (timer.signal.aborted) return;
        const save = requestControl(origin, { action: 'save', publicUrl: 'https://discarded.example.invalid' }, { ...CONTROL_HEADERS, cookie, origin });
        return Promise.all([assert.rejects(save, TypeError), queued.promise.then(allowClose.resolve)]);
      }),
    ])]);
    assert.equal(stopped.status, 200);
    assert.equal(stopped.body.state, 'disabled');
  } finally {
    timer.abort();
    allowClose.resolve();
    allowTeardown.resolve();
  }
  const status = await desktop({ action: 'status' });
  assert.equal(status.status, 200);
  assert.deepEqual(status.body.settings, LOOPBACK_SETTINGS);
});

test('the real Host GUI is served through a password listener and stays closed until started', { timeout: 20000 }, async t => {
  const f = await hostFixture(t);
  await mountControl(f);
  const send = control(f.origin);
  assert.equal((await send({ action: 'status' })).body.state, 'disabled');
  await assertControlDenied(request(f.origin, CONTROL_PATH), 405);
  await assertControlDenied(requestControl(f.origin, {}, {}), 403);

  const started = await send({ action: 'start', host: '127.0.0.1', port: 0, publicUrl: '' });
  assert.equal(started.status, 200);
  assert.equal(started.body.state, 'active');
  assert.match(started.body.password, /^[A-Za-z0-9_-]{12}$/u);
  const origin = started.body.urls.find(url => url.startsWith('https://127.0.0.1:'));

  const loginRedirect = await request(origin, '/', {}, { redirect: 'manual' });
  assert.equal(loginRedirect.status, 303);
  assert.equal(loginRedirect.headers.get('location'), '/__login');
  assert.equal((await request(origin, '/assets/app.js')).status, 401);
  assert.equal((await request(origin, '/api/session/list', {}, { method: 'POST', body: '{}' })).status, 401);
  assert.equal((await request(origin, '/plugins/events')).status, 401);

  const loginPage = await request(origin, '/__login');
  assert.equal(loginPage.status, 200);
  const page = await loginPage.text();
  assert.match(page, /<label for="passphrase">远程访问口令<\/label>/u);
  assert.match(page, /<input id="passphrase"[^>]+autocomplete="current-password"/u);
  assert.match(page, /box-sizing:border-box/u);
  assert.match(page, /calc\(100vw - 32px\)/u);
  assert.match(page, /prefers-color-scheme:dark/u);
  assert.match(page, /\.err\{[^}]*color-mix\(in srgb,var\(--error\) 90%,var\(--ink\)\)/u);
  assert.doesNotMatch(page, /<(?:script|link|iframe)\b/iu);
  const wrong = await request(origin, '/__login', {}, { method: 'POST', body: 'password=nope', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  assert.equal(wrong.status, 401);
  assert.match(await wrong.text(), /role="alert">口令错误/u);

  const login = await request(origin, '/__login', { 'content-type': 'application/x-www-form-urlencoded' }, { method: 'POST', body: `password=${encodeURIComponent(started.body.password)}`, redirect: 'manual' });
  assert.equal(login.status, 303); const cookie = cookieOf(login); assert.ok(cookie);

  const index = await request(origin, '/', { cookie });
  assert.equal(index.status, 200);
  assert.equal(index.headers.get('cache-control'), 'no-store');
  const html = await index.text();
  assert.match(html, /__DSH_REMOTE_WEB__[^<]*<\/script><script type="module"/u);
  assert.match(html, /<div id="root">/u);
  assert.doesNotMatch(html, /__DSH_DIRECTORY_PICKER__|__remote-picker\.js/u);
  assert.equal((await request(origin, '/', { cookie }, { method: 'HEAD' })).status, 200);
  const desktopIndex = await request(f.origin, '/');
  assert.equal(desktopIndex.status, 200);
  assert.doesNotMatch(await desktopIndex.text(), /__DSH_REMOTE_WEB__/u);

  assert.equal((await request(origin, '/__remote-directories')).status, 401);
  assert.equal((await request(origin, '/__remote-directories', { cookie }, { method: 'POST' })).status, 405);
  const target = path.join(await realpath(f.root), '远程 工作区');
  await mkdir(target);
  const listPath = '/__remote-directories?' + new URLSearchParams({ path: path.dirname(target) });
  const folders = await request(origin, listPath, { cookie });
  assert.equal(folders.status, 200);
  assert.equal(folders.headers.get('cache-control'), 'no-store');
  assert.deepEqual((await folders.json()).directories, [{ name: '远程 工作区', path: target }]);
  assert.equal((await request(origin, '/__remote-directories?path=relative', { cookie })).status, 400);
  const nativePick = await request(origin, '/api/directoryPicker/pick', { cookie }, { method: 'POST' });
  assert.equal(nativePick.status, 403);
  assert.match(await nativePick.text(), /host-native picker/u);
  const events = await request(origin, '/plugins/events', { cookie });
  assert.equal(events.status, 200); assert.match(events.headers.get('content-type'), /text\/event-stream/u);
  const first = await events.body.getReader().read();
  assert.match(Buffer.from(first.value).toString(), /"type":"graph"/u);

  const promptResponse = await request(origin, '/api/session/prompt', { cookie, 'content-type': 'application/json' }, { method: 'POST', body: await rpcRequest('session/prompt', { request: prompt('shared', 'remote browser prompt') }).text() });
  assert.equal(promptResponse.status, 200);
  const promptResult = await promptResponse.json();
  assert.equal(promptResult.result.ok, true);
  await f.agent.whenIdle();
  const users = f.agent.session.deriveMessages().filter(message => message.role === 'user');
  assert.ok(users.some(message => message.content[0].text === 'remote browser prompt'));

  const wsOrigin = new URL(origin).origin;
  const ws = new WebSocket(origin.replace('https:', 'wss:') + '/api/remote.mux', { headers: { cookie, origin: wsOrigin } });
  ws.on('error', () => {});
  await once(ws, 'open');
  const frames = [];
  ws.on('message', data => frames.push(JSON.parse(data)));
  ws.send(JSON.stringify({ type: 'open', streamId: 'state', endpoint: 'session/observeState', payload: { args: { request: { sessionId: 'shared' } } } }));
  const end = Date.now() + 3000;
  while (!frames.some(frame => frame.type === 'item') && Date.now() < end) await new Promise(resolve => setTimeout(resolve, 20));
  assert.ok(frames.some(frame => frame.type === 'item' && frame.streamId === 'state'));

  const unauthenticated = new WebSocket(origin.replace('https:', 'wss:') + '/api/remote.mux', { headers: { origin: wsOrigin } });
  unauthenticated.on('error', () => {});
  const outcome = await Promise.race([once(unauthenticated, 'unexpected-response').then(([, res]) => res.statusCode), once(unauthenticated, 'open').then(() => 'open')]);
  assert.equal(outcome, 401);

  const closed = new Promise(resolve => ws.once('close', resolve));
  const stopped = await send({ action: 'stop' });
  assert.equal(stopped.body.state, 'disabled');
  await closed;
  assert.equal(f.failures.length, 0);
});

test('forwarded question answers use the same Host Peer as their event stream', { timeout: 10000 }, async t => {
  const f = await hostFixture(t);
  const events = new EventEmitter();
  const unregister = f.ctx.typertGateway.registerRemoteEvents(async function* (signal) {
    for await (const [event] of on(events, 'request', { signal })) yield event;
  }, { home: f.root });
  t.after(unregister);

  const gateway = new WebUiGateway({ adapter: createWebUiAdapter(f.ctx), host: '127.0.0.1', port: 0, tls: testTls });
  const [origin] = await gateway.listen();
  t.after(() => gateway.close());
  const login = async () => {
    const res = await request(origin, '/__login', {}, { method: 'POST', body: new URLSearchParams({ password: gateway.password }), redirect: 'manual' });
    assert.equal(res.status, 303);
    const cookie = cookieOf(res);
    assert.ok(cookie);
    return cookie;
  };
  const cookie = await login();
  const otherCookie = await login();
  const attach = async () => {
    const ws = new WebSocket(origin.replace('https:', 'wss:') + '/api/remote.mux', { headers: { cookie, origin } });
    t.after(() => ws.terminate());
    const frames = on(ws, 'message', { signal: AbortSignal.timeout(5000) });
    const readFrame = async () => {
      const { value: [data] } = await frames.next();
      return JSON.parse(data);
    };
    await once(ws, 'open');
    ws.send(JSON.stringify({ type: 'open', streamId: 'events', endpoint: '$events', payload: { args: {} } }));
    const ready = await readFrame();
    assert.equal(ready.type, 'item');
    assert.equal(ready.value.type, 'ready');
    return { ws, readFrame, clientId: ready.value.clientId };
  };
  const first = await attach();
  const { ws, readFrame, clientId } = await attach();
  const closed = once(first.ws, 'close');
  first.ws.close();
  await closed;

  const settlement = Promise.withResolvers();
  const options = [{ label: 'Option A' }, { label: 'Option B' }];
  events.emit('request', {
    event: 'user-questions/request',
    context: { agentId: 'shared', subject: f.agent, value: f.ctx },
    request: { agent: f.agent, questions: [{ id: 'color', question: 'Pick an option', options }] },
    resolve: value => settlement.resolve(value),
    reject: error => settlement.resolve({ error }),
  });
  const question = await readFrame();
  assert.equal(question.value.type, 'waterfall');
  assert.equal(question.value.event, 'user-questions/request');
  assert.deepEqual(question.value.request.questions[0].options, options);

  const answer = { answers: [{ id: 'color', selected: ['Option B'] }] };
  const outcome = { kind: 'result', value: answer };
  const submit = async cookie => {
    const body = await rpcRequest('$events/result', { clientId, eventId: question.value.eventId, outcome }).text();
    const res = await request(origin, '/api/$events/result', { cookie, origin, 'content-type': 'application/json' }, { method: 'POST', body });
    assert.equal(res.status, 200);
    return (await res.json()).result;
  };
  const denied = await submit(otherCookie);
  assert.equal(denied.ok, false);
  assert.equal(denied.error.code, 'gateway/interactions-forbidden');
  const accepted = await submit(cookie);
  assert.equal(accepted.ok, true, JSON.stringify(accepted));
  assert.deepEqual(await settlement.promise, outcome);

  const loggedOut = once(ws, 'close');
  assert.equal((await request(origin, '/__logout', { cookie }, { redirect: 'manual' })).status, 303);
  await loggedOut;
  assert.equal((await request(origin, '/api/session/list', { cookie }, { method: 'POST' })).status, 401);
  assert.equal((await request(origin, '/__login', { cookie: otherCookie }, { redirect: 'manual' })).status, 303);
});

test('mux relays duplex uplink items and ends the stream', { timeout: 10000 }, async t => {
  const received = [];
  const adapter = {
    createPeer: () => ({ dispose: async () => {} }),
    releasePeer: peer => peer.dispose(),
    openStream: async (endpoint, payload, uplink) => (async function* () {
      yield { ready: endpoint };
      for await (const value of uplink) received.push(value);
      yield { ended: true };
    })(),
    failure: error => ({ code: 'test', message: String(error?.message ?? error), details: {} }),
  };
  const gateway = new WebUiGateway({ adapter, host: '127.0.0.1', port: 0, publicUrl: '', tls: testTls });
  const urls = await gateway.listen();
  t.after(async () => { await gateway.close(); });
  const origin = urls.find(url => url.startsWith('https://127.0.0.1:'));
  const login = await request(origin, '/__login', { 'content-type': 'application/x-www-form-urlencoded' }, { method: 'POST', body: `password=${encodeURIComponent(gateway.password)}`, redirect: 'manual' });
  const cookie = cookieOf(login);
  const ws = new WebSocket(origin.replace('https:', 'wss:') + '/api/remote.mux', { headers: { cookie, origin } });
  ws.on('error', () => {});
  await once(ws, 'open');
  const frames = [];
  ws.on('message', data => frames.push(JSON.parse(data)));
  ws.send(JSON.stringify({ type: 'open', streamId: 'echo', endpoint: 'test/echo', payload: { args: {} } }));
  const end = Date.now() + 3000;
  while (!frames.some(frame => frame.type === 'item') && Date.now() < end) await new Promise(resolve => setTimeout(resolve, 10));
  ws.send(JSON.stringify({ type: 'item', streamId: 'echo', value: { hello: 'world' } }));
  ws.send(JSON.stringify({ type: 'end', streamId: 'echo' }));
  while (!frames.some(frame => frame.type === 'end') && Date.now() < end) await new Promise(resolve => setTimeout(resolve, 10));
  assert.deepEqual(received, [{ hello: 'world' }]);
  assert.ok(frames.some(frame => frame.type === 'end' && frame.streamId === 'echo'));
  assert.equal(gateway.mux.tasks.size, 0, 'settled streams have no lifetime beyond the end frame');
  ws.terminate();
});

test('negotiated uplink relays a large item once, followed by normal traffic on the same WSS', { timeout: 20000 }, async t => {
  const adapter = {
    createPeer: () => ({}), async releasePeer() {},
    async *openStream(_endpoint, _payload, uplink) { for await (const value of uplink) yield value; },
  };
  const gateway = new WebUiGateway({ adapter, host: '127.0.0.1', port: 0, tls: testTls });
  t.after(() => gateway.close());
  const [origin] = await gateway.listen();
  const cookie = await signIn(origin, gateway.password);
  const connect = async parts => {
    const ws = new WebSocket(origin.replace('https:', 'wss:') + '/api/remote.mux', {
      headers: { cookie, origin, ...(parts ? { 'X-RemoteDSH-Mux-Parts': '1' } : {}) },
    });
    t.after(() => ws.terminate());
    let negotiated;
    ws.on('upgrade', response => { negotiated = response.headers['x-remotedsh-mux-parts']; });
    await once(ws, 'open', { signal: t.signal });
    assert.equal(negotiated, parts ? '1' : undefined);
    return ws;
  };
  const ws = await connect(true);
  const messages = on(ws, 'message', { signal: t.signal });
  const next = async () => JSON.parse((await messages.next()).value[0].toString());
  const streamId = 'echo';
  ws.send(JSON.stringify({ type: 'open', streamId, endpoint: 'test/echo', payload: { args: {} } }));
  const value = 'x'.repeat(17 * 1024 * 1024) + '中🌍';
  const text = JSON.stringify({ type: 'item', streamId, value });
  for (let i = 0; i < text.length; i += 65536) {
    const piece = (i + 65536 >= text.length ? '=' : '+') + text.slice(i, i + 65536);
    await new Promise((resolve, reject) => ws.send(piece, error => error ? reject(error) : resolve()));
  }
  const small = { type: 'item', streamId, value: 'still connected' };
  ws.send(JSON.stringify(small));
  ws.send(JSON.stringify({ type: 'end', streamId }));
  const result = await next();
  assert.equal(result.type, 'item');
  assert.ok(result.value === value);
  assert.deepEqual(await next(), small);
  assert.deepEqual(await next(), { type: 'end', streamId });
  assert.equal(ws.readyState, WebSocket.OPEN);
  await messages.return();
  for (const negotiated of [true, false]) {
    const invalid = await connect(negotiated);
    const closed = once(invalid, 'close', { signal: t.signal });
    invalid.send(negotiated ? '=unexpected' : '+unnegotiated');
    assert.equal((await closed)[0], 1008);
  }
});
