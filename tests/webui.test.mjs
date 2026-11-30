import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter, on, once } from 'node:events';
import { mkdir, realpath } from 'node:fs/promises';
import path from 'node:path';
import WebSocket from 'ws';
import { hostFixture, prompt, rpcRequest } from './host-fixture.mjs';
import { createWebUiAdapter } from '../plugin/lib/webui-adapter.mjs';
import { WebUiGateway } from '../plugin/lib/webui-gateway.mjs';
import * as Plugin from '../plugin/index.js';

function control(origin) {
  return async body => {
    const response = await fetch(`${origin}/remote-web-control/control`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-dsh-remote-control': '1' }, body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  };
}

test('saved custom password enables startup after remount without exposing it', { timeout: 20000 }, async t => {
  const f = await hostFixture(t);
  const mount = async () => {
    const scope = f.ctx.plugin(Plugin, { host: '127.0.0.1', port: 0, turnOffDisplay: false });
    await scope;
    return scope;
  };
  const send = control(f.origin);
  const first = await mount();
  const password = '测试-unique + password';
  assert.equal((await send({ action: 'save', autoStart: true })).status, 400);
  const saved = await send({ action: 'save', autoStart: true, password, turnOffDisplay: false });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.password, undefined);
  assert.equal(saved.body.state, 'disabled');
  assert.equal(saved.body.turnOffDisplay, false);
  await first.dispose();
  const second = await mount();
  const { body } = await send({ action: 'status' });
  assert.equal(body.autoStart, true);
  assert.equal(body.hasCustomPassword, true);
  assert.equal(body.state, 'active');
  assert.equal(body.turnOffDisplay, false);
  assert.equal(body.password, undefined);
  const login = await request(body.urls[0], '/__login', {}, { method: 'POST', body: new URLSearchParams({ password }), redirect: 'manual' });
  assert.equal(login.status, 303);
  assert.ok(cookieOf(login));
  await send({ action: 'stop' });
  assert.equal((await send({ action: 'save', autoStart: false, clearPassword: true })).body.hasCustomPassword, false);
  await second.dispose();
  await mount();
  assert.equal((await send({ action: 'status' })).body.state, 'disabled');
});

function request(origin, path, headers = {}, init = {}) {
  return fetch(`${origin}${path}`, { ...init, headers: { ...headers, ...init.headers } });
}

function cookieOf(response) {
  return response.headers.get('set-cookie')?.split(';')[0];
}

test('the real Host GUI is served through a password listener and stays closed until started', { timeout: 20000 }, async t => {
  const f = await hostFixture(t);
  const scope = f.ctx.plugin(Plugin, { host: '127.0.0.1', port: 0, publicUrl: '', turnOffDisplay: false });
  await scope;
  t.after(async () => { await scope.dispose(); });
  const send = control(f.origin);
  assert.equal((await send({ action: 'status' })).body.state, 'disabled');
  assert.equal((await request(f.origin, '/remote-web-control/control')).status, 405);
  assert.equal((await request(f.origin, '/remote-web-control/control', {}, { method: 'POST', body: '{}' })).status, 403);

  const started = await send({ action: 'start', host: '127.0.0.1', port: 0, publicUrl: '' });
  assert.equal(started.status, 200);
  assert.equal(started.body.state, 'active');
  assert.match(started.body.password, /^[A-Za-z0-9_-]{12}$/u);
  const origin = started.body.urls.find(url => url.startsWith('http://127.0.0.1:'));

  const loginRedirect = await request(origin, '/', {}, { redirect: 'manual' });
  assert.equal(loginRedirect.status, 303);
  assert.equal(loginRedirect.headers.get('location'), '/__login');
  assert.equal((await request(origin, '/assets/app.js')).status, 401);
  assert.equal((await request(origin, '/api/session/list', {}, { method: 'POST', body: '{}' })).status, 401);
  assert.equal((await request(origin, '/plugins/events')).status, 401);

  const loginPage = await request(origin, '/__login');
  assert.equal(loginPage.status, 200); assert.match(await loginPage.text(), /访问口令/u);
  const wrong = await request(origin, '/__login', {}, { method: 'POST', body: 'password=nope', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  assert.equal(wrong.status, 401);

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
  assert.equal((await request(origin, '/remote-web-control/control', { cookie })).status, 404);
  assert.equal((await request(origin, '/remote-web-control/control', { cookie }, { method: 'POST', headers: { 'content-type': 'application/json', 'x-dsh-remote-control': '1' }, body: '{"action":"stop"}' })).status, 405);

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
  const ws = new WebSocket(origin.replace('http:', 'ws:') + '/api/remote.mux', { headers: { cookie, origin: wsOrigin } });
  ws.on('error', () => {});
  await once(ws, 'open');
  const frames = [];
  ws.on('message', data => frames.push(JSON.parse(data)));
  ws.send(JSON.stringify({ type: 'open', streamId: 'state', endpoint: 'session/observeState', payload: { args: { request: { sessionId: 'shared' } } } }));
  const end = Date.now() + 3000;
  while (!frames.some(frame => frame.type === 'item') && Date.now() < end) await new Promise(resolve => setTimeout(resolve, 20));
  assert.ok(frames.some(frame => frame.type === 'item' && frame.streamId === 'state'));

  const unauthenticated = new WebSocket(origin.replace('http:', 'ws:') + '/api/remote.mux', { headers: { origin: wsOrigin } });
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

  const gateway = new WebUiGateway({ adapter: createWebUiAdapter(f.ctx), host: '127.0.0.1', port: 0 });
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
    const ws = new WebSocket(origin.replace('http:', 'ws:') + '/api/remote.mux', { headers: { cookie, origin } });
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
  const gateway = new WebUiGateway({ adapter, host: '127.0.0.1', port: 0, publicUrl: '' });
  const urls = await gateway.listen();
  t.after(async () => { await gateway.close(); });
  const origin = urls.find(url => url.startsWith('http://127.0.0.1:'));
  const login = await request(origin, '/__login', { 'content-type': 'application/x-www-form-urlencoded' }, { method: 'POST', body: `password=${encodeURIComponent(gateway.password)}`, redirect: 'manual' });
  const cookie = cookieOf(login);
  const ws = new WebSocket(origin.replace('http:', 'ws:') + '/api/remote.mux', { headers: { cookie, origin } });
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
  ws.terminate();
});
