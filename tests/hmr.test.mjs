import test from 'node:test';
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import WebSocket from 'ws';
import { createWebUiAdapter } from '../plugin/lib/webui-adapter.mjs';
import { ACCESS_KEY, WebUiController } from '../plugin/lib/webui-controller.mjs';
import { WebUiGateway } from '../plugin/lib/webui-gateway.mjs';
import { testTls, testWifiName } from './test-tls.mjs';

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

function adapterFor(hmr, operation) {
  const services = {
    hmr,
    connection: {
      createPeer: () => ({ dispose() {} }),
      createSharedFetchHandler: () => ({ requestBodyMode: () => 'buffered', fetch: async () => new Response(await operation()) }),
    },
    typertGateway: { wireStream: { async *open() { yield await operation(); } } },
  };
  return createWebUiAdapter({ get: key => services[key], on() {} });
}

async function checkConnections(t, gateway) {
  const client = await login(gateway);
  for (let i = 0; i < 2; i++) assert.equal(await (await client.rpc()).text(), 'independent');
  const ws = await client.stream();
  try {
    const [data] = await once(ws, 'message', { signal: t.signal });
    assert.equal(JSON.parse(data).value, 'independent');
  } finally { ws.terminate(); }
}

for (const hook of [false, true]) {
  test(`HTTPS and WSS detach only HMR during activation (${hook ? 'hook' : 'stock store'})`, { timeout: 8000 }, async t => {
    const executing = new AsyncLocalStorage(), unrelated = new AsyncLocalStorage();
    const hmr = Object.freeze(hook ? {
      withoutTransaction: register => executing.exit(register),
      get executing() { assert.fail('prefer the hook'); },
    } : { runExclusive() {}, executing });
    const adapter = adapterFor(hmr, () => executing.getStore() ? 'nested' : unrelated.getStore());
    await unrelated.run('independent', () => executing.run(true, async () => {
      const gateway = await start(t, adapter);
      assert.equal(executing.getStore(), true, 'registration must not clear the parent transaction');
      await checkConnections(t, gateway);
    }));
  });
}

test('non-transactional hosts bind normally; incompatible HMR cannot silently open a broken listener', () => {
  for (const hmr of [undefined, { get executing() { assert.fail('unrelated state'); } }]) {
    assert.equal(adapterFor(hmr).registerListener(() => 42), 42);
  }
  const hmr = { runExclusive() {}, executing: { exit() { assert.fail('not a Node async store'); } } };
  assert.throws(() => adapterFor(hmr).registerListener(() => assert.fail('must not bind')), /DSH HMR/);
  const executing = new AsyncLocalStorage();
  executing.run(true, () => {
    const adapter = adapterFor({ runExclusive() {}, executing });
    assert.throws(() => adapter.registerListener(() => { throw Error('bind failed'); }), /bind failed/);
    assert.equal(executing.getStore(), true);
  });
});

// No profile, external listener or real Wi-Fi: use only the CLI's Cordis queue
// and a private loopback certificate. Run against a stock install via test:hmr.
const cli = process.env.DSH_INSTALL_DIR;
test('real HMR: auto-start and Wi-Fi rebind queue remote writes without relaxing true nesting', {
  timeout: 12000,
  skip: !cli || !process.execArgv.includes('--expose-internals') ? 'Set DSH_INSTALL_DIR and run npm run test:hmr' : false,
}, async t => {
  const require = createRequire(join(cli, 'package.json'));
  assert.equal(require('./package.json').name, '@deepseek-ai/dsh');
  const { Context } = require('@deepseek-ai/cordis');
  const ctx = new Context();
  t.after(() => ctx.fiber.dispose());
  for (const [name, config] of [
    ['cordis-plugin-timer', {}], ['cordis-plugin-loader', { baseUrl: import.meta.url }],
    ['dsh-hmr', { base: new URL('.', import.meta.url).href, root: [] }],
  ]) {
    const fiber = (ctx.use ?? ctx.plugin).call(ctx, require(`@deepseek-ai/${name}`).default, config);
    await fiber;
    if (fiber.error) throw fiber.error;
  }
  const hmr = ctx.get('hmr');
  const events = [];
  const waiting = Promise.withResolvers();
  const adapter = adapterFor(hmr, () => {
    waiting.resolve();
    return hmr.runExclusive(async () => { events.push('request'); return 'independent'; });
  });
  const listen = WebUiGateway.prototype.listen;
  t.mock.method(WebUiGateway.prototype, 'listen', function () {
    assert.equal(this.host, '127.0.0.1');
    assert.equal(this.port, 3081);
    this.port = 0; // Ephemeral port after public settings validation, only in this test.
    return listen.call(this);
  });
  let network = { ip: testTls.ip, prefix: 24, link: '1' };
  const controller = new WebUiController({
    adapter, config: { host: '::', port: 3081, publicUrl: '' },
    credentials: { async readRecord(key) { return { kind: 'grant', payload: key === ACCESS_KEY
      ? { autoStart: true, password: 'test-only-startup' } : { probeKey: 'a'.repeat(64) } }; } },
    wifi: { current: () => network, interval: 60000,
      identity: async () => ({ ...testTls, localName: testWifiName, renewAt: Infinity }) },
    power: { stop() {} },
  });
  t.after(() => controller.dispose());
  let request;
  await hmr.runExclusive(async () => {
    await controller.initialize();
    assert.equal(controller.state, 'active', controller.error);
    await assert.rejects(hmr.runExclusive(async () => {}), /cannot be nested/);
    const client = await login(controller.gateway);
    request = client.rpc();
    await waiting.promise; // HTTP accepted while the queue is still held.
    events.push('activated');
  });
  assert.equal(await (await request).text(), 'independent');
  assert.deepEqual(events, ['activated', 'request']);
  await checkConnections(t, controller.gateway);
  const previous = controller.gateway;
  network = { ...network, link: '2' };
  await hmr.runExclusive(() => controller.reconcileWifi());
  assert.equal(previous.server.listening, false);
  assert.equal(controller.state, 'active', controller.error);
  assert.notEqual(controller.gateway, previous);
  await checkConnections(t, controller.gateway);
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
