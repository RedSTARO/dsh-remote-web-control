import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

const flows = ['sidebar.workspaces.directoryFlow', 'conversation.hero.workspace.directoryFlow', 'workspace.picker.directoryFlow'];
const pickerFactory = 'remote-web-control.directoryPicker';
const controlPath = 'api/dsh-remote-env/control';
const home = 'C:\\Users\\host';
const folder = 'D:\\工程 & 测试';
const remoteHome = '/home/owner';
const remoteFolder = '/home/owner/工程 & 测试';
const anchor = 'C:\\Users\\host\\.dsh-remote-env\\workspaces\\06632a3f-3b1b-4f7c-a000-9459258a7879';
const nativeWorkspaceId = '2e76652e-04eb-4a19-90cc-71eb7b5740ac';
const environment = { kind: 'wsl', id: 'bbe382ac-c0d3-4c34-9032-2a96d7d60d35', label: 'Debian', distribution: 'Debian' };
const webSource = await readFile(new URL('../plugin/client.js', import.meta.url), 'utf8');
// These are independently installable bundles. Exercise them together when checked out side by side.
const envSource = await readFile(new URL('../../dsh-remote-env/plugin/client.js', import.meta.url), 'utf8').catch(error => {
  if (error.code === 'ENOENT') return null;
  throw error;
});

const response = (value, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => value });
const success = value => response({ ok: true, value });
const language = { active: 'zh' };
const observe = (initial) => ({ getSnapshot: () => initial, subscribe: () => () => {} });
const selector = source => select => select(React.useSyncExternalStore(source.subscribe, source.getSnapshot));

// Model only which registered component the native owner renders. Real
// components own their state, requests and callbacks; no layout or browser
// behavior (positioning, focus, Escape delivery, etc.) is under test here.
async function fixture(t, {
  seat = flows[0], remote = true, withPicker = remote, envFirst = false, adopt, bridge, hostBrowse,
  addRemote = () => ({ anchor, nativeWorkspaceId }), rejectListing = () => false, canCreate = true, catalogStatus = 200,
} = {}) {
  const entries = new Map(), factories = new Map(), dictionaries = new Map(), listeners = new Map();
  const slotListeners = new Set();
  let slotRevision = 0;
  const slotChanges = {
    getSnapshot: () => slotRevision,
    subscribe(listener) { slotListeners.add(listener); return () => slotListeners.delete(listener); },
  };
  function slotChanged() {
    slotRevision++;
    for (const listener of slotListeners) listener();
  }
  const unmount = [], injections = [], menus = [], nativeCalls = [], hostBrowseCalls = [], listings = [], controls = [], factoryCalls = [];
  const picked = [], ownerErrors = [], flowErrors = [];
  const catalog = { environments: [environment], workspaces: [] };
  const workspaces = { list: observe({ phase: 'ready', items: [] }) };
  let cancelled = 0, openFlow, root;
  t.after(() => {
    if (root) act(() => root.unmount());
    for (const dispose of unmount.reverse()) dispose();
  });

  const fetch = async (url, init) => {
    if (url === controlPath) {
      const request = JSON.parse(init.body);
      controls.push(request);
      switch (request.action) {
        case 'list': return catalogStatus === 200 ? success(catalog) : response({}, catalogStatus);
        case 'browse': {
          assert.equal(request.id, environment.id);
          const path = request.path ?? remoteHome;
          assert.ok(path === remoteHome || path === remoteFolder);
          return success({ path, directories: path === remoteHome ? [{ name: '工程 & 测试', path: remoteFolder }] : [], truncated: false });
        }
        case 'addWorkspace': return success(await addRemote(request));
        default: assert.fail(`Unexpected remote-env action: ${request.action}`);
      }
    }
    const parsed = new URL(url, 'http://test.invalid');
    assert.equal(parsed.pathname, '/__remote-directories');
    const path = parsed.searchParams.get('path');
    assert.ok(path === null || path === folder);
    listings.push(url);
    if (rejectListing(path)) return response({ error: 'Directory unavailable' }, 400);
    return response({ current: path ?? home, parent: null, directories: [], truncated: false });
  };
  const locale = {
    ...observe(language),
    register(ns, id, dict) {
      if (id === 'zh') dictionaries.set(ns, dict);
      else if (typeof id === 'object') dictionaries.set(ns, id.zh);
      return () => {};
    },
    bind(ns) { return (key, args = {}) => (dictionaries.get(ns)?.[key] ?? key).replace(/\{(\w+)\}/g, (_, name) => args[name] ?? ''); },
  };
  function managed(setup) {
    const result = setup();
    // Cordis consumes yielded slot disposers as one effect and tears them
    // down in reverse order; nested inject calls return idempotent disposers.
    const disposers = typeof result === 'function' ? [result] : [...(result ?? [])];
    let active = true;
    const dispose = () => {
      if (!active) return;
      active = false;
      for (const off of disposers.reverse()) off();
    };
    unmount.push(dispose);
    return dispose;
  }
  function register(registrant, options, component) {
    const row = { registrant, options, component };
    const occupants = entries.get(options.name) ?? [];
    entries.set(options.name, occupants);
    occupants.push(row);
    slotChanged();
    return () => {
      const position = occupants.indexOf(row);
      if (position === -1) return;
      occupants.splice(position, 1);
      slotChanged();
    };
  }
  function winner(name) {
    return [...(entries.get(name) ?? [])].sort((a, b) => (a.options.priority ?? 0) - (b.options.priority ?? 0))[0];
  }
  function StockFlow({ open }) {
    React.useEffect(() => { if (open) nativeCalls.push('stock fallback'); }, [open]);
    return null;
  }
  for (const name of flows) register('stock', { name }, StockFlow);
  function load(source) {
    let module;
    const window = { __DSH_REMOTE_WEB__: remote, __ModuleLoader__: { load(value) { module = value; } } };
    if (bridge) window.__DSH_DIRECTORY_PICKER__ = { pick: (...args) => { nativeCalls.push('bridge'); return bridge(...args); } };
    runInNewContext(source, { window, fetch, AbortController, AbortSignal, URLSearchParams, queueMicrotask });
    const ctx = {
      locale, workspaces,
      uiWorkspace: {
        async pickDirectory() { nativeCalls.push('rpc'); return folder; },
        async listDirectory(path) {
          hostBrowseCalls.push(path);
          if (hostBrowse) return hostBrowse(path);
          throw Object.assign(new Error('Host serves the native picker'), {
            rpcError: { code: 'directory-picker/unavailable', details: { capability: 'native' } },
          });
        },
      },
      remoteAccess: {
        whenAccess(action, setup) {
          assert.equal(action, 'workspace/create');
          return canCreate ? managed(setup) : () => {};
        },
      },
      contextMenus: {
        register(menu) { menus.push(menu); return () => menus.splice(menus.indexOf(menu), 1); },
      },
      inject(names, setup) { return names.every(name => ctx[name]) ? managed(() => setup(ctx)) : () => {}; },
      get: service => ctx[service], effect: managed,
      on(name, listener) {
        const subscribers = listeners.get(name) ?? new Set();
        listeners.set(name, subscribers);
        subscribers.add(listener);
        const dispose = () => subscribers.delete(listener);
        unmount.push(dispose);
        return dispose;
      },
      slots: {
        inject(name, setup) { injections.push(name); return managed(setup); },
        register(options, component) { return register(module.id, options, component); },
        registerFactory(options, component) {
          assert.ok(!factories.has(options.name), `duplicate factory ${options.name}`);
          factories.set(options.name, { options, component });
          const remove = () => factories.delete(options.name);
          unmount.push(remove);
          return remove;
        },
      },
    };
    const { apply } = module.factory(name => { assert.equal(name, 'react'); return React; });
    apply(ctx);
  }
  await act(async () => {
    if (withPicker && !envFirst) load(webSource);
    load(envSource);
    if (withPicker && envFirst) load(webSource);
  });
  for (const name of flows) {
    const expected = canCreate && catalogStatus === 200 ? -2 : withPicker && remote ? -1 : 0;
    assert.equal(winner(name).options.priority ?? 0, expected, `winner priority in ${name}`);
  }
  assert.equal(factories.get(pickerFactory)?.options.scope, withPicker && remote ? 'root' : undefined);

  function entryProps(entry) {
    const { hooks = {}, ...props } = entry.options.inject?.() ?? {};
    const bound = Object.fromEntries(Object.entries(hooks).map(([name, source]) => [
      `use${name[0].toUpperCase()}${name.slice(1)}`, selector(source),
    ]));
    return { ...props, ...bound, ...(entry.options.locale ? { t: locale.bind(entry.options.locale) } : {}) };
  }
  function renderFactorySlot(name, input, { fallback } = {}) {
    assert.equal(name, pickerFactory);
    assert.deepEqual(Object.keys(input).sort(), ['busy', 'onCancel', 'onError', 'onPicked', 'open']);
    factoryCalls.push(name);
    const factory = factories.get(name);
    if (!factory) return fallback;
    const props = entryProps(factory);
    for (const key of Object.keys(input)) assert.ok(!(key in props), `Factory input shadows injected ${key}`);
    return React.createElement(factory.component, { ...props, ...input, useWorkspaces: selector(workspaces.list) });
  }
  function Owner() {
    React.useSyncExternalStore(slotChanges.subscribe, slotChanges.getSnapshot);
    const entry = winner(seat);
    const [open, setOpen] = React.useState(false);
    const [busy, setBusy] = React.useState(false);
    const [error, setError] = React.useState(null);
    const pending = React.useRef(false);
    openFlow = () => { setError(null); setOpen(true); };
    const onPicked = (path) => {
      assert.equal(pending.current, false, 'one path may be returned per open');
      pending.current = true;
      picked.push(path);
      setBusy(true);
      void Promise.resolve().then(() => adopt?.(path)).catch(reason => {
        ownerErrors.push(reason.message);
        setError(reason.message);
      }).finally(() => { pending.current = false; setOpen(false); setBusy(false); });
    };
    // In the app, this owner is the stock WorkspacePickFlow. It keeps the
    // occupant open during adoption and owns navigation and adoption errors.
    return React.createElement(React.Fragment, null,
      React.createElement(entry.component, { ...entryProps(entry), open, busy, onPicked,
        useWorkspaces: selector(workspaces.list), renderFactorySlot,
        onCancel: () => { cancelled++; setOpen(false); },
        onError: message => { flowErrors.push(message); setError(message); setOpen(false); },
      }),
      error ? React.createElement('p', { role: 'alert' }, error) : null);
  }
  await act(async () => {
    root = TestRenderer.create(React.createElement(Owner), {
      createNodeMock(element) {
        if (element.type !== 'dialog') return null;
        // Opaque ref for the component's imperative dialog lifecycle only.
        return { ownerDocument: { activeElement: null }, showModal() {}, close() {}, contains: () => false };
      },
    });
  });
  const dialog = () => root.root.findByType('dialog');
  const button = name => root.root.findAllByType('button').find(node => node.children.includes(name));
  const click = async name => {
    const control = button(name);
    assert.ok(control, `missing button: ${name}`);
    assert.ok(!control.props.disabled, `disabled button: ${name}`);
    await act(async () => { control.props.onClick(); });
  };
  return { root, dialog, button, click, listings, controls, picked, ownerErrors, flowErrors, nativeCalls, hostBrowseCalls,
    factoryCalls, injections, menus, winner, catalogue: catalog, cancelled: () => cancelled,
    open: async () => { await act(async () => { openFlow(); }); },
    resetConnection: async () => { await act(async () => {
      for (const listener of listeners.get('connection/reset') ?? []) listener();
    }); },
    typePath: async value => { await act(async () => {
      const input = dialog().findAllByType('input').find(node => node.props.type === 'text' || node.props.type === undefined);
      assert.ok(input, 'folder path input');
      input.props.onChange({ target: { value } });
    }); },
    cancel: async () => { await act(async () => { dialog().props.onCancel({ preventDefault() {} }); }); },
  };
}

const options = { skip: envSource === null ? 'Requires the sibling dsh-remote-env checkout' : false };

test('all three native add flows use the real remote-Web Host picker Factory and report one path', options, async t => {
  for (const [index, seat] of flows.entries()) {
    const committed = Promise.withResolvers();
    const f = await fixture(t, { seat, envFirst: index % 2 !== 0, adopt: () => committed.promise });
    await f.open();
    await f.click('DSH 主机文件夹');
    assert.equal(f.dialog().findByType('h2').children.join(''), '选择工作区目录');
    assert.deepEqual(f.listings, ['/__remote-directories']);
    await f.typePath(folder);
    await f.click('打开路径');
    assert.equal(new URL(f.listings.at(-1), 'http://test.invalid').searchParams.get('path'), folder);
    const select = f.button('选择此目录').props.onClick;
    await act(async () => { select(); select(); });
    assert.deepEqual(f.picked, [folder]);
    assert.deepEqual(f.nativeCalls, []);
    assert.deepEqual(f.hostBrowseCalls, []);
    assert.ok(f.factoryCalls.length > 0);
    assert.ok(f.button('取消').props.disabled, 'the native owner keeps the chooser busy until adoption settles');
    await act(async () => { committed.resolve(); });
    assert.equal(f.root.toJSON(), null);
  }
});

test('remote-Web Host picker honors cancel, retries browse failures, and surfaces adoption failures from the owner', options, async t => {
  let cannotList = true, adoptionAttempts = 0;
  const f = await fixture(t, {
    rejectListing: path => path === folder && cannotList,
    adopt() { if (++adoptionAttempts === 1) throw new Error('fixture workspace unavailable'); },
  });
  await f.open();
  await f.click('DSH 主机文件夹');
  await f.cancel();
  assert.deepEqual(f.picked, []);
  assert.equal(f.cancelled(), 1);
  assert.equal(f.root.toJSON(), null);

  await f.open();
  await f.click('DSH 主机文件夹');
  await f.typePath(folder);
  await f.click('打开路径');
  assert.match(JSON.stringify(f.root.toJSON()), /无法读取此目录/u);
  assert.ok(f.button('选择此目录').props.disabled);
  assert.deepEqual(f.picked, []);
  cannotList = false;
  await f.click('打开路径');
  await f.click('选择此目录');
  assert.deepEqual(f.picked, [folder]);
  assert.deepEqual(f.flowErrors, []);
  assert.deepEqual(f.ownerErrors, ['fixture workspace unavailable']);
  assert.match(JSON.stringify(f.root.toJSON()), /fixture workspace unavailable/u);
  assert.equal(f.root.root.findAllByType('dialog').length, 0);
  await f.open();
  await f.click('DSH 主机文件夹');
  await f.click('选择此目录');
  assert.deepEqual(f.picked, [folder, home]);
  assert.equal(f.root.toJSON(), null);
  assert.deepEqual(f.nativeCalls, []);
});

test('remote-Web without the companion Factory never opens a Desktop folder dialog', options, async t => {
  const f = await fixture(t, { withPicker: false, bridge: async () => folder });
  await f.open();
  await f.click('DSH 主机文件夹');
  assert.match(JSON.stringify(f.root.toJSON()), /当前连接没有可用的 DSH 主机目录选择器/u);
  assert.deepEqual(f.picked, []);
  assert.deepEqual(f.nativeCalls, []);
  assert.deepEqual(f.listings, []);
  await f.click('返回');
  assert.ok(f.button('SSH / WSL 目录'));
});

test('Desktop Host folder choice uses the bridge or the Host chooser fallback', options, async t => {
  for (const bridge of [undefined, async () => folder]) {
    const f = await fixture(t, { remote: false, bridge });
    await f.open();
    await f.click('DSH 主机文件夹');
    assert.deepEqual(f.nativeCalls, [bridge ? 'bridge' : 'rpc']);
    assert.deepEqual(f.picked, [folder]);
    assert.deepEqual(f.factoryCalls, []);
    assert.equal(f.root.toJSON(), null);
  }
});

test('Desktop keeps Host browsing when the composed backend can list directories, even with a bridge', options, async t => {
  const f = await fixture(t, {
    remote: false, bridge: async () => folder,
    hostBrowse: path => {
      const target = path ?? home;
      return { path: target, home,
        crumbs: target === home ? [{ name: 'host', path: home, hidden: false }]
          : [{ name: 'host', path: home, hidden: false }, { name: '工程 & 测试', path: folder, hidden: false }],
        entries: target === home ? [{ name: '工程 & 测试', path: folder, hidden: false }] : [], truncated: false };
    },
  });
  await f.open();
  await f.click('DSH 主机文件夹');
  assert.equal(f.dialog().findByType('h2').children.join(''), '选择 DSH 主机上的文件夹');
  await f.typePath(folder);
  await act(async () => { f.dialog().findByType('form').props.onSubmit({ preventDefault() {} }); });
  await f.click('选择此目录');
  assert.deepEqual(f.hostBrowseCalls, [undefined, folder]);
  assert.deepEqual(f.nativeCalls, []);
  assert.deepEqual(f.picked, [folder]);
});

test('the first SSH/WSL workspace returns its anchor to the native owner without an independent entry', options, async t => {
  const adding = Promise.withResolvers();
  const f = await fixture(t, { seat: flows[1], addRemote: () => adding.promise });
  assert.deepEqual(f.catalogue.workspaces, []);
  for (const name of ['main', 'sidebar.footer.action', 'sidebar.panellist', 'conversation.hero.workspace', 'sidebar.workspaces']) {
    assert.ok(!f.injections.includes(name), `no independent or replacing entry in ${name}`);
  }
  assert.equal(f.menus.some(menu => menu.target === 'workspace'), true);
  await f.open();
  await f.click('SSH / WSL 目录');
  assert.equal(f.dialog().findAllByType('input').length, 1, 'only the path is required, not a second workspace name');
  await f.typePath(remoteFolder);
  const select = f.button('选择此目录').props.onClick;
  await act(async () => { select(); select(); });
  assert.ok(f.button('取消').props.disabled);
  assert.deepEqual(f.controls.filter(request => request.action === 'addWorkspace'), [
    { action: 'addWorkspace', environmentId: environment.id, path: remoteFolder },
  ]);
  assert.deepEqual(f.picked, []);
  await act(async () => { adding.resolve({ anchor, nativeWorkspaceId }); });
  assert.deepEqual(f.picked, [anchor], 'only the real Host anchor goes to native workspace adoption');
  assert.deepEqual(f.factoryCalls, []);
  assert.deepEqual(f.nativeCalls, []);
  assert.equal(f.root.toJSON(), null);
});

test('reconnecting while the native add flow is open does not hand the request to another picker', options, async t => {
  const f = await fixture(t, { remote: false });
  await f.open();
  await f.click('SSH / WSL 目录');
  await f.resetConnection();
  assert.equal(f.cancelled(), 1, 'the old source choice is cancelled, not handed to another plugin');
  assert.deepEqual(f.nativeCalls, []);
  assert.deepEqual(f.picked, []);
  assert.equal(f.root.toJSON(), null);
  await f.open();
  assert.ok(f.button('SSH / WSL 目录'), 'retry begins with an explicit source choice');
});

test('remote-env leaves the companion flow in place without workspace-create or owner-catalog access', options, async t => {
  for (const denied of [{ canCreate: false }, { catalogStatus: 403 }]) {
    const f = await fixture(t, denied);
    for (const name of flows) assert.equal(f.winner(name).registrant, '@local/dsh-remote-web-control');
  }
});
