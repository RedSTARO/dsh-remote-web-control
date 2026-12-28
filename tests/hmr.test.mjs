import test from 'node:test';
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { once } from 'node:events';
import { setImmediate } from 'node:timers/promises';
import WebSocket from 'ws';
import { createWebUiAdapter } from '../plugin/lib/webui-adapter.mjs';
import { WebUiGateway } from '../plugin/lib/webui-gateway.mjs';
import { testTls } from './test-tls.mjs';

async function start(t, adapter) {
  const gateway = new WebUiGateway({ adapter, tls: testTls, host: testTls.ip, port: 0 });
  t.after(() => { if (!gateway.closing) return gateway.close(); });
  await gateway.listen();
  return gateway;
}

async function login(gateway) {
  const { origin, password } = gateway;
  const login = await fetch(`${origin}/__login`, {
    method: 'POST', body: new URLSearchParams({ password }), redirect: 'manual',
  });
  assert.equal(login.status, 303);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  return {
    rpc: () => fetch(`${origin}/api/fixture`, { method: 'POST', headers: { cookie }, body: '{}' }),
    async stream() {
      const ws = new WebSocket(`${origin.replace('https:', 'wss:')}/api/remote.mux`, { headers: { origin, cookie } });
      await once(ws, 'open');
      ws.send(JSON.stringify({ type: 'open', streamId: 'fixture', endpoint: 'test/events' }));
      return ws;
    },
  };
}

test('HTTPS and WSS connections are independent even before gateway activation commits', { timeout: 8000 }, async t => {
  const executing = new AsyncLocalStorage();
  const hmr = { withoutTransaction: register => executing.exit(register) };
  const context = () => executing.getStore() ? 'nested' : 'independent';
  const services = {
    hmr,
    connection: {
      createPeer: () => ({ dispose() {} }),
      createSharedFetchHandler: () => ({ requestBodyMode: () => 'buffered', fetch: async () => new Response(context()) }),
    },
    typertGateway: { wireStream: { async *open() { yield context(); } } },
  };
  const adapter = createWebUiAdapter({ get: key => services[key], on() {} });
  const gateway = await executing.run(true, async () => {
    const listener = await start(t, adapter);
    assert.equal(executing.getStore(), true, 'registration must not clear the parent transaction');
    return listener;
  });
  const client = await login(gateway);
  for (let i = 0; i < 2; i++) assert.equal(await (await client.rpc()).text(), 'independent');
  const ws = await client.stream();
  const [data] = await once(ws, 'message', { signal: t.signal });
  assert.equal(JSON.parse(data).value, 'independent');
});

test('a forwarded RPC can reload its own listener; late responses release their bodies', { timeout: 8000 }, async t => {
  const released = Promise.withResolvers(), cancelled = Promise.withResolvers();
  let releases = 0, signal;
  const gateway = await start(t, {
    createPeer: () => ({}), requestBodyMode: () => 'buffered',
    async releasePeer() { releases++; await setImmediate(); released.resolve(); },
    async fetch(request) {
      signal = request.signal;
      // Plugin Manager waits for the old listener to dispose before it can return.
      await gateway.close();
      return new Response(new ReadableStream({ cancel: () => cancelled.resolve() }));
    },
  });
  const client = await login(gateway);
  await assert.rejects(client.rpc(), TypeError);
  await Promise.all([released.promise, cancelled.promise]);
  assert.equal(signal.aborted, true);
  assert.equal(releases, 1);
  assert.equal(gateway.clients, 0);
  assert.equal(gateway.server.listening, false);
  assert.equal(gateway.tasks.size, 0);
});

test('shutdown does not wait for an opening stream blocked on the same reload', { timeout: 8000 }, async t => {
  const opening = Promise.withResolvers(), finish = Promise.withResolvers(), returned = Promise.withResolvers();
  let signal;
  const gateway = await start(t, {
    createPeer: () => ({}), async releasePeer() {},
    async openStream(_endpoint, _payload, _inbox, _peer, abort) {
      signal = abort;
      opening.resolve();
      await finish.promise;
      return {
        [Symbol.asyncIterator]() { return this; },
        async next() { returned.reject(new Error('must not start a detached stream')); return { done: true }; },
        async return() { returned.resolve(); return { done: true }; },
      };
    },
  });
  const ws = await (await login(gateway)).stream();
  const closed = once(ws, 'close');
  await opening.promise;
  try {
    await gateway.close();
    await closed;
    assert.equal(signal.aborted, true);
    assert.equal(gateway.mux.tasks.size, 0);
  } finally { finish.resolve(); }
  await returned.promise;
});
