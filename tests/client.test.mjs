import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { useSyncExternalStoreWithSelector } from 'use-sync-external-store/shim/with-selector.js';

// Run the distributed ModuleLoader factory with real React. Selector binding models
// ui-renderer bind.ts; this tests subscription behavior, not browser/DOM appearance.
const directorySlots = ['sidebar.workspaces.directoryFlow', 'conversation.hero.workspace.directoryFlow', 'workspace.picker.directoryFlow'];
const directoryFactory = 'remote-web-control.directoryPicker';

async function fixture(t, { active = 'zh', remote = false, respond, listDirectories } = {}) {
  const source = await readFile(new URL('../plugin/client.js', import.meta.url), 'utf8');
  const dictionaries = new Map(), listeners = new Set(), effects = [], registrations = [], factories = new Map(), calls = [], scans = [];
  let snapshot = Object.freeze({ active, revision: 0, locales: [] }), module, subscriptions = 0;
  const locale = {
    register(ns, id, dict) { dictionaries.set(`${ns}:${id}`, dict); return () => dictionaries.delete(`${ns}:${id}`); },
    bind(ns) { return key => dictionaries.get(`${ns}:${snapshot.active}`)?.[key] ?? key; },
    getSnapshot() { return snapshot; },
    subscribe(fn) { subscriptions++; listeners.add(fn); return () => listeners.delete(fn); },
  };
  const window = { __ModuleLoader__: { load(value) { module = value; } }, __DSH_REMOTE_WEB__: remote };
  for (const name of ['dshDesktop', 'localStorage', 'sessionStorage', 'document']) {
    Object.defineProperty(window, name, { get() { throw new Error(`Unexpected ${name} dependency`); } });
  }
  const fetch = async (url, options) => {
    if (url.startsWith('/__remote-directories')) {
      const path = new URL(url, 'http://remote.invalid').searchParams.get('path');
      scans.push({ path, options });
      const reply = await listDirectories?.(path, options.signal);
      assert.ok(reply, 'a directory scan was expected');
      return { ok: (reply.status ?? 200) === 200, status: reply.status ?? 200, async json() { return reply; } };
    }
    const request = JSON.parse(options.body);
    calls.push({ url, options, request });
    const reply = await (respond?.(request, calls.length) ?? { state: 'disabled', host: '0.0.0.0', port: 3081, publicUrl: '', urls: [], clients: 0 });
    return { ok: reply.ok ?? true, status: reply.status ?? 200, async json() { return reply.body ?? reply; } };
  };
  runInNewContext(source, { window, fetch, URL, URLSearchParams, AbortController });
  assert.equal(module.id, '@local/dsh-remote-web-control');
  const plugin = module.factory(name => { assert.equal(name, 'react'); return React; });
  assert.deepEqual(Array.from(plugin.inject), ['slots', 'locale']);
  plugin.apply({ locale,
    effect(setup) { const off = setup(); effects.push(off); return off; },
    slots: {
      inject(name, setup) {
        assert.ok(name === 'settings.section' || directorySlots.includes(name));
        const off = setup(); effects.push(off); return off;
      },
      register(options, component) { registrations.push({ options, component }); return () => { registrations.pop(); }; },
      registerFactory(options, component) {
        factories.set(options.name, { options, component });
        effects.push(() => factories.delete(options.name));
      },
    },
  });
  assert.deepEqual(registrations.map(({ options }) => options.name), remote ? ['settings.section', ...directorySlots] : ['settings.section']);
  assert.deepEqual([...factories.keys()], remote ? [directoryFactory] : []);
  if (remote) {
    assert.equal(factories.get(directoryFactory).options.scope, 'root');
    assert.ok(registrations.slice(1).every(({ component }) => component === factories.get(directoryFactory).component));
  }
  const { options } = registrations[0], injected = options.inject();
  assert.equal(options.name, 'settings.section'); assert.equal(options.id, 'local-remote-web-control'); assert.equal(options.order, 30);
  function render({ component, options }, props) {
    const { hooks, ...values } = options.inject();
    const bindings = Object.fromEntries(Object.entries(hooks).map(([name, observable]) => [
      `use${name[0].toUpperCase()}${name.slice(1)}`, selector => {
        assert.equal(typeof selector, 'function', 'observable hook requires an explicit selector');
        return useSyncExternalStoreWithSelector(observable.subscribe, observable.getSnapshot, undefined, selector);
      },
    ]));
    return React.createElement(component, { ...values, ...bindings, ...props });
  }
  let root;
  const pickerViews = [];
  await act(async () => { root = TestRenderer.create(render(registrations[0], { close() {} })); });
  // The open-time status request settles after the mounting effect; flush it before assertions.
  await act(async () => { await new Promise(resolve => setImmediate(resolve)); });
  t.after(() => {
    act(() => { for (const view of pickerViews) view.unmount(); root.unmount(); });
    for (const off of effects.reverse()) off?.();
    assert.equal(listeners.size, 0); assert.equal(dictionaries.size, 0); assert.equal(registrations.length, 0);
  });
  return { root, options, injected, calls, scans,
    async picker(name = directorySlots[0]) {
      const entry = registrations.find(({ options }) => options.name === name);
      assert.ok(entry); assert.equal(entry.options.priority, -1);
      const outcomes = [];
      let owner = {
        open: false, busy: false,
        onPicked: path => outcomes.push({ path }),
        onCancel: () => outcomes.push('cancel'),
        onError: error => outcomes.push({ error }),
      };
      let view;
      await act(async () => { view = TestRenderer.create(render(entry, owner)); });
      pickerViews.push(view);
      return { view, outcomes,
        button: label => view.root.findAllByType('button').find(button => button.children.includes(label)),
        text: () => JSON.stringify(view.toJSON()),
        async click(label) {
          const button = this.button(label); assert.ok(button, label); assert.equal(button.props.disabled, false, label);
          await act(async () => { await button.props.onClick(); });
        },
        async input(value) { await act(async () => { view.root.findByType('input').props.onChange({ target: { value } }); }); },
        async update(patch) { owner = { ...owner, ...patch }; await act(async () => view.update(render(entry, owner))); },
      };
    },
    text: () => JSON.stringify(root.toJSON()),
    subscriptions: () => subscriptions,
    button: label => root.root.findAllByType('button').find(button => button.children.includes(label)),
    checkbox: label => {
      const field = root.root.findAllByType('label').find(node => node.children.includes(label));
      assert.ok(field, label);
      return field.findByType('input');
    },
    async click(label) { const button = this.button(label); assert.ok(button, label); assert.equal(button.props.disabled, false, label); await act(async () => { await button.props.onClick(); }); },
    async input(label, value) { const field = root.root.findAllByType('label').find(node => node.children.includes(label)); assert.ok(field, label); await act(async () => { field.findByType('input').props.onChange({ target: { value } }); }); },
    async language(id) { await act(async () => { snapshot = Object.freeze({ ...snapshot, active: id, revision: snapshot.revision + 1 }); for (const fn of listeners) fn(); }); },
  };
}

const disabled = { state: 'disabled', host: '0.0.0.0', port: 3081, publicUrl: '', urls: [], clients: 0 };
const active = { ...disabled, state: 'active', urls: ['http://127.0.0.1:3081/'], clients: 1 };

test('stock Desktop needs no native bridge: status, start, clickable URLs, password, refresh and stop', async t => {
  const f = await fixture(t, { respond(request, count) {
    if (request.action === 'start') return { ...active, password: 'random-secret-for-manual-copy' };
    if (request.action === 'stop') return disabled;
    return count > 2 ? active : disabled;
  } });
  assert.match(f.text(), /远程网页控制/u); assert.match(f.text(), /完整 owner 权限/u);
  assert.match(f.text(), /工具、文件、终端、插件/u); assert.match(f.text(), /不取消已经提交的任务/u);
  assert.equal(f.root.root.findByType('section').props.lang, 'zh');
  assert.deepEqual(f.calls.map(call => call.request), [{ action: 'status' }]);
  assert.equal(f.button('停止远程 WebUI').props.disabled, true);
  await f.click('开启远程 WebUI');
  assert.deepEqual(f.calls[1].request, { action: 'start', host: '0.0.0.0', port: 3081, publicUrl: '', turnOffDisplay: true });
  assert.equal(f.button('开启远程 WebUI').props.disabled, true);
  const password = f.root.root.findByType('textarea');
  assert.equal(password.props.value, 'random-secret-for-manual-copy'); assert.equal(password.props.readOnly, true);
  let selected = false; password.props.onFocus({ target: { select() { selected = true; } } }); assert.equal(selected, true);
  const link = f.root.root.findByType('a');
  assert.equal(link.props.href, active.urls[0]); assert.equal(link.props.target, '_blank'); assert.match(link.props.rel, /noopener/u);
  await f.click('刷新状态'); assert.equal(f.root.root.findByType('textarea').props.value, 'random-secret-for-manual-copy');
  await f.click('停止远程 WebUI'); assert.equal(f.root.root.findAllByType('textarea').length, 0);
  assert.deepEqual(f.calls.map(call => call.request.action), ['status', 'start', 'status', 'stop']);
  for (const call of f.calls) {
    assert.equal(call.url, 'remote-web-control/control'); assert.equal(call.options.method, 'POST');
    assert.deepEqual(JSON.parse(JSON.stringify(call.options.headers)), { 'content-type': 'application/json', 'x-dsh-remote-control': '1' });
  }
});

test('settings follows snapshot.active selector changes with stable injection and subscriptions', async t => {
  const f = await fixture(t);
  assert.equal(f.injected, f.options.inject()); assert.equal(f.injected.hooks.language, f.options.inject().hooks.language);
  assert.equal(f.subscriptions(), 1); assert.equal(f.options.label(), '远程网页控制');
  await f.language('en');
  assert.match(f.text(), /Remote web control/u); assert.match(f.text(), /Full owner access/u);
  assert.equal(f.root.root.findByType('section').props.lang, 'en'); assert.equal(f.options.label(), 'Remote web control');
  await f.language('zh'); assert.match(f.text(), /远程网页控制/u);
  assert.equal(f.subscriptions(), 1); assert.equal(f.calls.length, 1);
});

test('non-ok status JSON preserves its exact concrete error with Chinese label', async t => {
  const f = await fixture(t, { respond: () => ({ ok: false, status: 403, body: { error: 'Desktop only: Origin http://bad.example refused' } }) });
  const alert = f.root.root.findByProps({ role: 'alert' });
  assert.deepEqual(alert.children, ['操作失败', ': ', 'Desktop only: Origin http://bad.example refused']);
  assert.equal(f.button('开启远程 WebUI').props.disabled, true);
  assert.equal(f.button('刷新状态').props.disabled, false);
});

test('a returned error status is visible verbatim and permits retry', async t => {
  const f = await fixture(t, { respond: () => ({ ...disabled, state: 'error', error: 'listen EADDRINUSE: address already in use 0.0.0.0:3081' }) });
  assert.match(f.text(), /操作失败/u); assert.match(f.text(), /listen EADDRINUSE: address already in use 0.0.0.0:3081/u);
  assert.equal(f.button('开启远程 WebUI').props.disabled, false);
});

test('remote settings show the live listener but edit and save the next start without start/stop controls', async t => {
  const initial = { ...active, settings: { host: '::1', port: 4098, publicUrl: '', turnOffDisplay: true } };
  let current = initial;
  const f = await fixture(t, { remote: true, respond(request) {
    if (request.action === 'save') {
      const { host, port, publicUrl, turnOffDisplay, autoStart } = request;
      current = { ...active, settings: { host, port, publicUrl, turnOffDisplay }, autoStart, hasCustomPassword: true };
    }
    return current;
  } });
  assert.deepEqual(f.calls.map(call => call.request), [{ action: 'status' }]);
  assert.match(f.text(), /当前监听地址/u);
  assert.equal(f.root.root.findByType('bdi').children[0], '0.0.0.0:3081');
  assert.match(f.text(), /下次开启时使用的设置/u);
  assert.match(f.text(), /保存不会中断当前连接/u);
  assert.doesNotMatch(f.text(), /请在原 Desktop/u);
  assert.equal(f.button('开启远程 WebUI'), undefined);
  assert.equal(f.button('停止远程 WebUI'), undefined);
  assert.equal(f.checkbox('端口').props.value, '4098');
  await f.input('端口', '4099');
  await f.input('公网 URL（可选，仅 HTTP(S) 独占 origin）', 'https://remote.example.test');
  await f.input('自定义口令（至少 12 个字符）', 'test-only-password');
  await act(async () => { f.checkbox('DSH 启动时自动开启').props.onChange({ target: { checked: true } }); });
  await act(async () => { f.checkbox('开启远程访问时关闭主机显示器（熄屏，仅 Windows）').props.onChange({ target: { checked: false } }); });
  await f.click('保存设置');
  assert.deepEqual(f.calls[1].request, { action: 'save', host: '::1', port: 4099, publicUrl: 'https://remote.example.test', autoStart: true, turnOffDisplay: false, clearPassword: false, password: 'test-only-password' });
  for (const call of f.calls) assert.equal(call.url, '/remote-web-control/control');
  assert.match(f.text(), /设置已保存/u);
  assert.doesNotMatch(f.text(), /test-only-password/u);
  assert.equal(f.root.root.findAllByType('a').length, 0, 'the remote page does not offer links to the Host’s loopback');
  await f.language('en'); assert.match(f.text(), /Settings saved/u);
  await f.input('Port', '0');
  assert.doesNotMatch(f.text(), /Settings saved/u);
  await f.click('Refresh status');
  assert.equal(f.checkbox('Port').props.value, '0', 'refreshing status preserves a pending edit');
  assert.equal(f.checkbox('Start automatically when DSH starts').props.checked, true);
  await f.click('Save settings');
  assert.equal(f.calls.at(-1).request.port, 0, 'a dynamic port is valid in the settings form');
});

test('a remote settings request returning 401 disables edits and links to sign in again', async t => {
  const f = await fixture(t, { remote: true, respond: request => request.action === 'save' ? { ok: false, status: 401 } : active });
  await f.input('自定义口令（至少 12 个字符）', 'test-only-password');
  await f.click('保存设置');
  assert.match(f.text(), /远程登录已过期/u);
  assert.doesNotMatch(f.text(), /设置已保存|test-only-password/u);
  assert.equal(f.root.root.findByType('a').props.href, '/__login');
  assert.equal(f.button('保存设置'), undefined);
  assert.equal(f.root.root.findAllByType('input').length, 0);
  assert.equal(f.button('刷新状态').props.disabled, false);
});

test('all three remote Add workspace slots open the same browser picker and report one path per open', async t => {
  const home = 'C:\\Users\\host-user', folder = home + '\\工作 区';
  const f = await fixture(t, { remote: true, listDirectories(path) {
    if (path === folder) return { current: folder, parent: home, directories: [], truncated: false };
    assert.equal(path, null);
    return { current: home, parent: 'C:\\Users', directories: [{ name: '工作 区', path: folder }], truncated: false };
  } });
  for (const name of directorySlots) {
    const picker = await f.picker(name);
    assert.equal(picker.view.toJSON(), null);
    await picker.update({ open: true });
    assert.match(picker.text(), /选择工作区目录/u);
    assert.match(picker.text(), /主机上的目录/u);
    await picker.click('工作 区');
    assert.match(picker.text(), /没有子目录/u);
    const confirm = picker.button('选择此目录').props.onClick;
    await act(async () => { confirm(); confirm(); });
    await picker.update({ busy: true });
    assert.deepEqual(picker.outcomes, [{ path: folder }]);
    assert.equal(picker.button('取消').props.disabled, true);
    picker.view.root.findByType('dialog').props.onCancel({ preventDefault() {} });
    assert.deepEqual(picker.outcomes, [{ path: folder }]);
    await picker.update({ open: false, busy: false });
    assert.equal(picker.view.toJSON(), null);
  }
  assert.deepEqual(f.scans.map(scan => scan.path), [null, folder, null, folder, null, folder]);
  assert.deepEqual(f.calls.map(call => call.request), [{ action: 'status' }]);
});

test('typed host paths recover from failure and work across drives; Escape cancels without adopting', async t => {
  const home = 'C:\\Users\\host-user', parent = 'C:\\Users', folder = 'D:\\别的盘 & 目录';
  const f = await fixture(t, { remote: true, active: 'en', listDirectories(path) {
    if (path === 'not absolute') return { status: 400 };
    const current = path ?? home;
    return { current, parent: current === home ? parent : null, directories: [], truncated: false };
  } });
  const picker = await f.picker();
  await picker.update({ open: true });
  await picker.click('Parent folder');
  assert.equal(f.scans.at(-1).path, parent);
  await picker.input('not absolute');
  assert.equal(picker.button('Select this folder').props.disabled, true);
  await picker.click('Open path');
  assert.match(picker.text(), /Could not read this folder/u);
  assert.equal(picker.view.root.findByType('input').props.value, 'not absolute');
  await picker.input(folder);
  const input = picker.view.root.findByType('input');
  const enter = isComposing => ({ key: 'Enter', nativeEvent: { isComposing }, preventDefault() {}, stopPropagation() {} });
  await act(async () => { await input.props.onKeyDown(enter(true)); });
  assert.equal(f.scans.at(-1).path, 'not absolute');
  await act(async () => { await input.props.onKeyDown(enter(false)); });
  assert.equal(f.scans.at(-1).path, folder);
  assert.equal(picker.button('Select this folder').props.disabled, false);
  assert.deepEqual(picker.outcomes, []);
  await act(async () => { picker.view.root.findByType('dialog').props.onCancel({ preventDefault() {} }); });
  assert.deepEqual(picker.outcomes, ['cancel']);
});

test('typing and closing abort directory scans, and expired login is distinguished', async t => {
  const pending = Promise.withResolvers();
  const f = await fixture(t, { remote: true, listDirectories(path) {
    if (path === null) return pending.promise;
    return { status: 401 };
  } });
  const picker = await f.picker();
  await picker.update({ open: true });
  assert.match(picker.text(), /正在读取主机目录/u);
  const initial = f.scans[0].options.signal;
  await picker.input('D:\\Projects');
  assert.equal(initial.aborted, true);
  await act(async () => pending.resolve({ current: 'C:\\Users', directories: [] }));
  assert.equal(picker.view.root.findByType('input').props.value, 'D:\\Projects');
  await picker.click('打开路径');
  assert.match(picker.text(), /远程登录已过期/u);
  assert.equal(picker.view.root.findByType('a').props.href, '/__login');
  await picker.update({ open: false });
  await picker.update({ open: true });
  await act(async () => { picker.button('主目录').props.onClick(); picker.button('取消').props.onClick(); });
  assert.equal(f.scans.at(-1).options.signal.aborted, true);
  assert.deepEqual(picker.outcomes, ['cancel']);
});

test('bind address, port and optional public origin are sent through the same callback', async t => {
  const f = await fixture(t, { respond: request => request.action === 'start' ? active : disabled });
  await f.input('监听地址（IPv4 或 IPv6）', '127.0.0.1'); await f.input('端口', '4099');
  await f.input('公网 URL（可选，仅 HTTP(S) 独占 origin）', 'https://remote.example.com');
  await f.click('开启远程 WebUI');
  assert.deepEqual(f.calls[1].request, { action: 'start', host: '127.0.0.1', port: 4099, publicUrl: 'https://remote.example.com', turnOffDisplay: true });
});

test('display-off preference defaults on, persists with save, and rides start', async t => {
  const f = await fixture(t, { respond: request => request.action === 'start' ? { ...active, password: 'random-secret-for-manual-copy' } : { ...disabled, turnOffDisplay: request.turnOffDisplay } });
  const box = f.checkbox('开启远程访问时关闭主机显示器（熄屏，仅 Windows）');
  assert.equal(box.props.checked, true);
  await act(async () => { box.props.onChange({ target: { checked: false } }); });
  assert.equal(f.checkbox('开启远程访问时关闭主机显示器（熄屏，仅 Windows）').props.checked, false);
  await f.click('开启远程 WebUI');
  assert.deepEqual(f.calls[1].request, { action: 'start', host: '0.0.0.0', port: 3081, publicUrl: '', turnOffDisplay: false });
  await f.click('停止远程 WebUI');
  await f.click('保存设置');
  assert.deepEqual(f.calls[3].request, { action: 'save', host: '0.0.0.0', port: 3081, publicUrl: '', turnOffDisplay: false, autoStart: false, clearPassword: false });
});

test('a saved display-off preference is restored from status', async t => {
  const f = await fixture(t, { respond: () => ({ ...disabled, turnOffDisplay: false }) });
  assert.equal(f.checkbox('开启远程访问时关闭主机显示器（熄屏，仅 Windows）').props.checked, false);
  assert.match(f.text(), /主机显示器保持常亮/u);
});

test('invalid ports never dispatch start and backend public-origin errors are shown unchanged', async t => {
  const f = await fixture(t, { respond: request => request.action === 'start' ? { ok: false, status: 400, body: { error: 'publicUrl must be an HTTP(S) origin without a path' } } : disabled });
  await f.input('端口', '65536'); await f.click('开启远程 WebUI'); assert.equal(f.calls.length, 1);
  assert.match(f.text(), /0–65535/u);
  await f.input('端口', '3081'); await f.input('公网 URL（可选，仅 HTTP(S) 独占 origin）', 'https://example.com/path');
  await f.click('开启远程 WebUI');
  assert.match(f.text(), /publicUrl must be an HTTP\(S\) origin without a path/u);
});

test('pending operations disable buttons and coalesce duplicate clicks', async t => {
  let resolveStart;
  const f = await fixture(t, { respond(request) {
    if (request.action === 'start') return new Promise(resolve => { resolveStart = resolve; });
    return disabled;
  } });
  const click = f.button('开启远程 WebUI').props.onClick;
  let pending;
  await act(async () => { pending = click(); await click(); });
  assert.equal(f.calls.length, 2);
  for (const button of f.root.root.findAllByType('button')) assert.equal(button.props.disabled, true);
  await act(async () => { resolveStart({ ...active, password: 'once' }); await pending; });
  assert.equal(f.button('停止远程 WebUI').props.disabled, false);
});

test('opening an already active status never retrieves a password or renders non-HTTP links', async t => {
  const f = await fixture(t, { respond: () => ({ ...active, password: 'must-not-be-read-from-status', urls: [...active.urls, 'javascript:alert(1)'] }) });
  assert.equal(f.root.root.findAllByType('textarea').length, 0); assert.doesNotMatch(f.text(), /must-not-be-read/u);
  assert.equal(f.root.root.findAllByType('a').length, 1);
  assert.deepEqual(f.calls.map(call => call.request.action), ['status']);
});

test('starting and stopping states prevent starting and configuration edits', async t => {
  for (const state of ['starting', 'stopping']) {
    const f = await fixture(t, { respond: () => ({ ...disabled, state }) });
    assert.equal(f.button('开启远程 WebUI').props.disabled, true);
    for (const input of f.root.root.findAllByType('input')) assert.equal(input.props.disabled, true);
    assert.equal(f.button('停止远程 WebUI').props.disabled, state === 'stopping');
  }
});
