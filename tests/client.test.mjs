import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { useSyncExternalStoreWithSelector } from 'use-sync-external-store/shim/with-selector.js';

// Run the distributed ModuleLoader factory with real React. Selector binding models
// ui-renderer bind.ts; this tests subscription behavior, not browser/DOM appearance.
async function fixture(t, { active = 'zh', remote = false, respond } = {}) {
  const source = await readFile(new URL('../plugin/client.js', import.meta.url), 'utf8');
  const dictionaries = new Map(), listeners = new Set(), effects = [], registrations = [], calls = [];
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
    const request = JSON.parse(options.body);
    calls.push({ url, options, request });
    const reply = await (respond?.(request, calls.length) ?? { state: 'disabled', host: '0.0.0.0', port: 3081, publicUrl: '', urls: [], clients: 0 });
    return { ok: reply.ok ?? true, status: reply.status ?? 200, async json() { return reply.body ?? reply; } };
  };
  runInNewContext(source, { window, fetch, URL });
  assert.equal(module.id, '@local/dsh-remote-web-control');
  const plugin = module.factory(name => { assert.equal(name, 'react'); return React; });
  assert.deepEqual(Array.from(plugin.inject), ['slots', 'locale']);
  plugin.apply({ locale,
    effect(setup) { const off = setup(); effects.push(off); return off; },
    slots: {
      inject(name, setup) { assert.equal(name, 'settings.section'); const off = setup(); effects.push(off); return off; },
      register(options, component) { registrations.push({ options, component }); return () => { registrations.pop(); }; },
    },
  });
  assert.equal(registrations.length, 1);
  const { component: Page, options } = registrations[0], injected = options.inject();
  assert.equal(options.name, 'settings.section'); assert.equal(options.id, 'local-remote-web-control'); assert.equal(options.order, 30);
  const bindings = Object.fromEntries(Object.entries(injected.hooks).map(([name, observable]) => [
    `use${name[0].toUpperCase()}${name.slice(1)}`, selector => {
      assert.equal(typeof selector, 'function', 'observable hook requires an explicit selector');
      return useSyncExternalStoreWithSelector(observable.subscribe, observable.getSnapshot, undefined, selector);
    },
  ]));
  const { hooks: _hooks, ...values } = injected;
  let root;
  await act(async () => { root = TestRenderer.create(React.createElement(Page, { ...values, ...bindings, close() {} })); });
  // The open-time status request settles after the mounting effect; flush it before assertions.
  await act(async () => { await new Promise(resolve => setImmediate(resolve)); });
  t.after(() => {
    act(() => root.unmount());
    for (const off of effects.reverse()) off?.();
    assert.equal(listeners.size, 0); assert.equal(dictionaries.size, 0); assert.equal(registrations.length, 0);
  });
  return { root, options, injected, calls,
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

test('remote pages do not fetch management, show no controls, and stay localized', async t => {
  const f = await fixture(t, { remote: true, respond() { assert.fail('remote page must not fetch'); } });
  assert.equal(f.calls.length, 0); assert.match(f.text(), /这是远程页面，请在原 Desktop 设置管理入口/u);
  assert.equal(f.root.root.findAllByType('button').length, 0); assert.equal(f.root.root.findAllByType('input').length, 0);
  await assert.rejects(f.injected.invoke({ action: 'start' }), /original Desktop/u);
  await f.language('en'); assert.match(f.text(), /This is a remote page/u); assert.equal(f.calls.length, 0);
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
  await f.input('端口', '0'); await f.click('开启远程 WebUI'); assert.equal(f.calls.length, 1);
  assert.match(f.text(), /1–65535/u);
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
