// Integration assembly, not a second dsh process. Only LLM, root storage and client-modules metadata are fakes.
import { Context, Service } from '@deepseek-ai/cordis';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import * as Connection from '@deepseek-ai/dsh-client-connection';
import Gateway from '@deepseek-ai/dsh-api-gateway';
import RemoteAccess from '@deepseek-ai/dsh-api-remote-access';
import Sessions from '@deepseek-ai/dsh-session';
import Registry from '@deepseek-ai/dsh-typert-registry';
import Tools from '@deepseek-ai/dsh-tools';
import Loop from '@deepseek-ai/dsh-agent-loop';
import Controller from '@deepseek-ai/dsh-api-session-controller';
import * as Executor from '@deepseek-ai/dsh-tool-executor-native';
import WebServer from '@deepseek-ai/dsh-host-webserver';
import { WebUiController } from '../plugin/lib/webui-controller.mjs';
import { testTls } from './test-tls.mjs';

const require = createRequire(import.meta.url);
const fromController = createRequire(require.resolve('@deepseek-ai/dsh-api-session-controller'));
const initializeWebUi = WebUiController.prototype.initialize;
export async function dependency(name, via) {
  const owner = via ? createRequire(fromController.resolve(`@deepseek-ai/dsh-${via}`)) : fromController;
  return import(pathToFileURL(owner.resolve(`@deepseek-ai/dsh-${name}`)).href);
}
export const prompt = (sessionId, text, mode = 'followup') => ({ sessionId, requestId: crypto.randomUUID(), content: [{ type: 'text', text }], mode });
export function rpcRequest(method, args) {
  return new Request(`https://remote.invalid/api/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'client-request', rpcId: crypto.randomUUID(), method, payload: { args } }) });
}
export async function until(predicate, message = 'condition', timeoutMs = 3000) {
  const end = Date.now() + timeoutMs;
  while (!predicate()) { if (Date.now() > end) throw new Error(`Timed out: ${message}`); await new Promise(resolve => setImmediate(resolve)); }
}

export async function hostFixture(t) {
  // Inject the private test identity and ephemeral port after public config validation,
  // before loading a saved grant. Never bind the production port or change power state.
  t.mock.method(WebUiController.prototype, 'initialize', function (...args) {
    this.power = { start() {}, stop() {} };
    this.tls = testTls;
    this.config.port = 0;
    return initializeWebUi.apply(this, args);
  });
  const root = await mkdtemp(join(tmpdir(), 'dsh-real-host-'));
  const ctx = new Context();
  const failures = [];
  ctx.on('internal/error', error => { failures.push(error); });
  t.after(async () => {
    await ctx.fiber.dispose();
    // Verify the concrete resolved deletion target, never a user profile/session directory.
    if (!resolve(root).startsWith(resolve(tmpdir()) + '\\') && !resolve(root).startsWith(resolve(tmpdir()) + '/')) throw new Error('unsafe fixture root');
    await rm(root, { recursive: true, force: true });
  });
  const [Agent, SystemPrompt, Projection, Query, DefaultModel, Attachment, Uploads, Fs, Workspace, Storage, Domain, Commands, FileReferences, Credentials, Persistence] = await Promise.all([
    dependency('agent'), dependency('system-prompt'), dependency('session-projection'), dependency('session-query'), dependency('agent-default-model'), dependency('attachment'), dependency('client-file-upload'), dependency('fs'), dependency('workspace'), dependency('storage'), dependency('storage-domain', 'workspace'), dependency('commands'), dependency('file-reference'), dependency('credentials'), dependency('session-persistence'),
  ]);
  class EmptyPersistence extends Persistence.SessionPersistence {
    logs = new Map();
    async list() { return [...this.logs.values()].map(log => ({ header: log.header, inheritedEventCount: 0 })); }
    async stat(id) { return this.logs.get(id); }
    async create(header) {
      const log = { header, events: [] }; this.logs.set(header.id, log);
      return { header, inheritedEventCount: 0, append: async events => { log.events.push(...events); await writeFile(join(root, `${header.id}.jsonl`), log.events.map(e => JSON.stringify(e)).join('\n')); }, close: async () => {}, flush: async () => {} };
    }
  }
  class TextAttachments extends Attachment.AttachmentStore {
    imageLimits = { maxMessageImageBytes: 1024, maxMessageImages: 1 };
  }
  class TestCredentials extends Credentials.CredentialProvider {
    records = new Map();
    async readRecord(key) { return this.records.get(key); }
    async modifyRecord(key, update) { const next = await update(this.records.get(key)); if (next !== undefined) this.records.set(key, next); return next; }
    async resolve() { return undefined; }
  }
  const calls = [];
  class Llm extends Service {
    constructor(c) { super(c, 'llm'); }
    async prepareCall(config, signal) { return { config, stream: request => this.stream({ ...request, signal }) }; }
    async *stream(request) {
      calls.push(request);
      const block = { type: 'text', text: 'fixture answer' };
      yield { type: 'block-start', index: 0, blockType: block.type };
      yield { type: 'block-end', index: 0, block };
      yield { type: 'finish', reason: { kind: 'stop' } };
    }
    async resolveModelInfo() { return { id: 'fake', inputModalities: ['text'] }; }
    async listModels() { return []; }
  }
  async function mount(plugin, config = {}) {
    const fiber = ctx.plugin(plugin, config);
    await fiber;
    if (fiber.error) throw fiber.error;
    return fiber;
  }
  await mount(Storage.default);
  ctx.storage.backend.register('test', { kv: { async open(descriptor) {
    const state = { global: null, tables: Object.fromEntries(descriptor.tables.map(name => [name, {}])) };
    const persist = () => writeFile(join(root, `${descriptor.name}.json`), JSON.stringify(state));
    return { loadAll: async () => structuredClone(state), setGlobal: async value => { state.global = value; await persist(); }, putRecord: async (table, key, value) => { state.tables[table][key] = value; await persist(); }, deleteRecord: async (table, key) => { delete state.tables[table][key]; await persist(); }, deleteRecords: async (table, keys) => { for (const key of keys) delete state.tables[table][key]; await persist(); }, close: async () => {} };
  } } });
  ctx.provide('storage.backend.test', {});
  await mount(Domain, { backend: 'test' });
  await mount(EmptyPersistence);
  await mount(Sessions);
  await mount(Projection.default);
  await mount(Agent.default);
  await mount(SystemPrompt.default, { includeHarnessIdentity: false, includeRuntimeContext: false });
  await mount(Llm);
  await mount(Tools);
  await mount(Executor);
  await mount(Loop);
  await mount(Query.default);
  await mount(Workspace.default);
  await mount(Registry);
  await mount(RemoteAccess);
  await mount(TestCredentials);
  await mount(TextAttachments);
  await mount(Fs.default);
  await mount(Commands.default);
  await mount(FileReferences.default);
  await mount(DefaultModel.default, { provider: 'fixture', model: 'fake' });
  await mount(WebServer, { host: '127.0.0.1', port: 0, compression: 'none' });
  await mount(Connection);
  await mount(Gateway);
  await mount(Uploads.default);
  await mount(Controller, { nativeOpen: false });
  const workspace = await ctx.workspaceRegistry.create(root);
  for (const sessionId of ['shared', 'private']) await ctx.agents.create({ sessionId, meta: { cwd: root }, agentOptions: { provider: 'fixture', model: 'fake' }, setup: (_c, a) => { a.model.select({ provider: 'fixture', model: 'fake' }); } });
  await workspace.attachSession('shared');
  ctx.provide('clientModules', {
    graph: () => ({ rev: 'test-rev', entries: [], batches: [], release: { version: '0.2.2-rc.1' } }),
    onGraphChanged: () => () => {}, onRebuilt: () => () => {},
  });
  ctx.webServer.register({ kind: 'exact', path: '/', resource: async (request, peer) => {
    const shell = '<!doctype html><html><head><script type="module" src="./assets/app.js"></script></head><body><div id="root"></div></body></html>';
    const html = request.method === 'HEAD' ? null : ctx.webServer.renderIndex(shell, peer ?? ctx.connection.browserPeer);
    return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  } });
  return { ctx, root, failures, calls, agent: ctx.agents.get('shared'), origin: ctx.webServer.getOrigin() };
}
