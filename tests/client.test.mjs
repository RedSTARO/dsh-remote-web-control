import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveObjectURL } from 'node:buffer';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { useSyncExternalStoreWithSelector } from 'use-sync-external-store/shim/with-selector.js';
import { testCa, testTls } from './test-tls.mjs';

// Run the distributed ModuleLoader factory with real React. Selector binding models
// ui-renderer bind.ts; this tests subscription behavior, not browser/DOM appearance.
const directorySlots = ['sidebar.workspaces.directoryFlow', 'conversation.hero.workspace.directoryFlow',
  'workspace.picker.directoryFlow', 'workspace.dialogs.directoryFlow'];

async function fixture(t, { active = 'zh', remote = false, respond, listDirectories, slots = directorySlots, timers = {} } = {}) {
  const source = await readFile(new URL('../plugin/client.js', import.meta.url), 'utf8');
  const dictionaries = new Map(), listeners = new Set(), effects = [], registrations = [], calls = [], scans = [];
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
  runInNewContext(source, { window, fetch, URL, URLSearchParams, AbortController, atob, Blob, ...timers });
  assert.equal(module.id, '@local/dsh-remote-web-control');
  const plugin = module.factory(name => { assert.equal(name, 'react'); return React; });
  assert.deepEqual(Array.from(plugin.inject), ['slots', 'locale']);
  plugin.apply({ locale,
    effect(setup) { const off = setup(); effects.push(off); return off; },
    slots: {
      inject(name, setup) {
        assert.ok(name === 'settings.section' || name === 'settings.section.icon' || directorySlots.includes(name));
        if (directorySlots.includes(name) && !slots.includes(name)) return () => {};
        const off = setup(); effects.push(off); return off;
      },
      register(options, component) { registrations.push({ options, component }); return () => { registrations.pop(); }; },
    },
  });
  assert.deepEqual(registrations.map(({ options }) => options.name), ['settings.section', 'settings.section.icon', ...(remote ? slots : [])]);
  assert.equal(registrations[1].options.id, registrations[0].options.id);
  assert.ok(registrations.slice(2).every(({ component }) => component === registrations[2].component));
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
const active = { ...disabled, state: 'active', urls: ['https://192.168.2.5:3081/'], clients: 1 };

const wifiUrl = 'https://remotedsh-123456abcdef.local:3081';
const wifiStatus = { ...active, host: '10.42.0.10', wifiAuto: true, wifiFollowing: true, wifiPrefix: 23,
  wifiUrl, urls: [wifiUrl, 'https://10.42.0.10:3081'] };
const wifiLinks = [
  { name: 'wlan0', prefix: 23, ip: '10.42.0.10', url: 'https://10.42.0.10:3081' },
  { name: 'wlan2', prefix: 24, ip: '10.44.172.75', url: 'https://10.44.172.75:3081' },
];
const dualStatus = { ...wifiStatus, dualStack: true, listenHost: '::', wifiLinks, caCertificate: testTls.caCertificate,
  urls: [wifiUrl, ...wifiLinks.map(link => link.url)] };

test('dual-stack host shows each wireless link, never offers a wildcard URL, and updates on handoff', async t => {
  const loopbackUrl = 'https://127.0.0.1:3081';
  let current = { ...dualStatus, loopbackUrl, urls: [...dualStatus.urls, 'https://[::]:3081', 'https://0.0.0.0:3081'] };
  let timer;
  const timers = { setTimeout(fn) { return timer = fn; }, clearTimeout(fn) { if (timer === fn) timer = null; } };
  const f = await fixture(t, { timers, respond: () => current });
  const links = () => f.root.root.findAllByType('a').filter(a => !a.props.download).map(a => a.props.href);
  assert.deepEqual(links(), [loopbackUrl, ...dualStatus.urls]);
  assert.match(f.text(), /\[::\]:3081/u);
  assert.match(f.text(), /蜂窝网和 VPN/u);
  assert.match(f.text(), /公网 IPv6/u);
  assert.match(f.text(), /wlan0 · \/23/u);
  assert.match(f.text(), /wlan2 · \/24/u);
  assert.match(f.text(), /所在局域网对应的 IPv4 地址/u);
  assert.doesNotMatch(f.text(), /DroidSpaces|安卓宿主机/u);
  assert.match(f.text(), /不含 https:\/\/ 和 :3081/u);
  assert.doesNotMatch(f.text(), /IP 栏只填|https:\/\/\[::\]|https:\/\/0\.0\.0\.0/u);
  current = { ...dualStatus, loopbackUrl, wifiNameUnavailable: true };
  await act(async () => { await timer(); });
  assert.match(f.text(), /部分或全部网络暂时无法发布/u);
  assert.deepEqual(links(), [loopbackUrl, ...dualStatus.urls]);
  await f.input('公网 URL（可选，仅 HTTPS）', 'https://pending.example');
  current = { ...dualStatus, loopbackUrl, host: wifiLinks[1].ip, wifiLinks: [wifiLinks[1]], urls: [wifiLinks[1].url],
    wifiUrl: undefined, wifiNameUnavailable: true };
  await act(async () => { await timer(); });
  assert.deepEqual(links(), [loopbackUrl, wifiLinks[1].url]);
  assert.match(f.text(), /暂时无法发布/u);
  assert.doesNotMatch(f.text(), /wlan0|10\.42\.0\.10/u);
  assert.equal(f.checkbox('公网 URL（可选，仅 HTTPS）').props.value, 'https://pending.example');
  current = { ...dualStatus, loopbackUrl, host: '', wifiLinks: [], wifiUrl: undefined, urls: [] };
  await act(async () => { await timer(); });
  assert.deepEqual(links(), [loopbackUrl]);
  assert.match(f.text(), /其他可达网卡仍可接收连接/u);
  assert.doesNotMatch(f.text(), /本机已开启 · 等待内网地址|wlan2|10\.44\.172\.75/u);
  await f.language('en');
  assert.match(f.text(), /All interfaces · IPv4 and IPv6/u);
  assert.match(f.text(), /Other reachable interfaces still accept connections/u);
  current = { ...disabled, dualStack: true, wifiAuto: true, wifiFollowing: false, listenHost: '::' };
  await f.click('Stop remote Web UI');
  assert.deepEqual(links(), []);
  assert.doesNotMatch(f.text(), /\[::\]:3081/u);
  assert.match(f.text(), /public IPv6 address/u, 'warn before starting');
});

test('address refresh, desktop power controls and IPv4 fallback describe the actual host', async t => {
  let current = { ...dualStatus, state: 'waiting', displayControl: 'windows' };
  const f = await fixture(t, { timers: { setTimeout, clearTimeout }, respond: () => current });
  assert.match(f.text(), /正在更新网卡地址和 HTTPS 证书/u);
  assert.doesNotMatch(f.text(), /等待 Wi-Fi/u);
  assert.ok(f.checkbox('开启远程访问时关闭主机显示器（熄屏，仅 Windows）'));
  current = { ...dualStatus, displayControl: 'mac', otherAddresses: ['https://[fd01::12]:3081', 'http://unsafe.test', 'https://0.0.0.0:3081'] };
  await f.click('刷新状态');
  assert.ok(f.checkbox('允许主机显示器按系统设置熄屏'));
  const hrefs = () => f.root.root.findAllByType('a').map(a => a.props.href);
  assert.ok(hrefs().includes('https://[fd01::12]:3081'));
  assert.ok(!hrefs().some(url => /unsafe|0\.0\.0\.0/u.test(url)));
  current = { ...dualStatus, displayControl: 'system', listenHost: '0.0.0.0' };
  await f.click('刷新状态');
  assert.match(f.text(), /系统未提供 IPv6/u);
  assert.doesNotMatch(f.text(), /\[::\]:3081|关闭主机显示器|允许主机显示器/u);
});

test('signed-in dual-stack settings show both networks as text without directing a remote device to loopback', async t => {
  const f = await fixture(t, { remote: true, respond: () => dualStatus });
  assert.deepEqual(f.root.root.findAllByType('a').filter(a => !a.props.download), []);
  const labels = f.root.root.findAllByType('bdi').map(b => b.children[0]);
  for (const url of dualStatus.urls) assert.ok(labels.includes(url), url);
  assert.doesNotMatch(f.text(), /127\.0\.0\.1|localhost|IP 栏只填/u);
  assert.match(f.text(), /添加地址/u);
  assert.match(f.text(), /wlan2/u);
  assert.match(f.text(), /wlan0/u);
  assert.equal(f.button('停止远程 WebUI'), undefined);
  await f.language('en');
  assert.match(f.text(), /Wi-Fi, Ethernet and hotspots can work at the same time/u);
  assert.match(f.text(), /public IPv6 address/u);
  assert.deepEqual(f.calls.map(call => call.request), [{ action: 'status' }]);
});

test('host notes and domains survive polling; only a live domain is offered for direct access', async t => {
  const direct = 'https://live.example.com:3081', proxy = 'https://proxy.example.com:8443';
  let timer;
  const timers = { setTimeout(fn) { return timer = fn; }, clearTimeout(fn) { if (timer === fn) timer = null; } };
  let settings = { note: '家里', domain: 'next.example.com', publicUrl: '' };
  const f = await fixture(t, { timers, respond(request) {
    if (request.action === 'save') {
      settings = { publicUrl: request.publicUrl ? proxy : '', ...(request.note && { note: request.note }), ...(request.domain && { domain: request.domain }) };
    }
    return { ...dualStatus, settings, domain: 'live.example.com', publicUrl: proxy, urls: [direct, proxy, ...dualStatus.urls] };
  } });
  const field = '直连域名（可选）', note = '备注（可选）', publicUrl = '公网 URL（可选，仅 HTTPS）';
  assert.equal(f.checkbox(note).props.maxLength, 80);
  assert.equal(f.checkbox(note).props.value, '家里');
  assert.equal(f.checkbox(field).props.value, 'next.example.com');
  assert.equal(f.checkbox(field).props.inputMode, 'url');
  assert.notEqual(f.checkbox(publicUrl).props.type, 'url');
  const links = () => f.root.root.findAllByType('a').filter(a => !a.props.download);
  assert.deepEqual(links().map(a => a.props.href), [direct, proxy, ...dualStatus.urls]);
  assert.equal(links()[0].parent.findByType('span').children[0], '直连域名');
  assert.equal(links()[1].parent.findByType('span').children[0], '反向代理');
  assert.ok(f.root.root.findAllByType('code').some(code => code.children[0] === 'live.example.com'));
  await f.input(note, '  开发机  ');
  await f.input(field, ' dsh.example.com ');
  await f.input(publicUrl, 'proxy.example.com:8443');
  await act(async () => { await timer(); });
  await f.click('刷新状态');
  assert.equal(f.checkbox(note).props.value, '  开发机  ');
  assert.equal(f.checkbox(field).props.value, ' dsh.example.com ');
  await f.click('保存设置');
  assert.deepEqual(f.calls.at(-1).request, { action: 'save', note: '开发机', domain: 'dsh.example.com', port: 3081,
    publicUrl: 'proxy.example.com:8443', turnOffDisplay: true, autoStart: false, clearPassword: false });
  assert.ok(f.root.root.findAllByType('bdi').some(b => b.children[0] === '开发机'));
  assert.equal(f.checkbox(publicUrl).props.value, proxy);
  assert.equal(links()[0].props.href, direct);
  await f.input(note, '');
  await f.input(field, '');
  await f.click('保存设置');
  assert.equal(f.calls.at(-1).request.note, '');
  assert.equal(f.calls.at(-1).request.domain, '');
  assert.equal(f.checkbox(field).props.value, '');
  assert.doesNotMatch(f.text(), /开发机/u);
  await f.language('en');
  assert.match(f.text(), /Direct domain \(optional\)/u);
  assert.match(f.text(), /Note \(optional\)/u);
  assert.match(f.text(), /Reverse proxy/u);
});

test('direct domain accepts a bare DNS name at start, but flags URLs, IPs and ports inline', async t => {
  const f = await fixture(t);
  const field = '直连域名（可选）';
  assert.match(f.text(), /确认证书包含该域名/u);
  for (const value of ['https://dsh.example', 'dsh.example:3081', 'localhost', '192.168.2.5', 'dsh.example/path']) {
    await f.input(field, value);
    await f.click('开启远程 WebUI');
    assert.equal(f.calls.length, 1);
    assert.equal(f.checkbox(field).props['aria-invalid'], true);
    assert.equal(f.checkbox(field).props['aria-describedby'], f.root.root.findByProps({ role: 'alert' }).props.id);
  }
  await f.input(field, 'dsh.example');
  await f.input('备注（可选）', '工作站');
  assert.equal(f.checkbox(field).props['aria-invalid'], false);
  await f.click('开启远程 WebUI');
  assert.equal(f.calls[1].request.domain, 'dsh.example');
  assert.equal(f.calls[1].request.note, '工作站');
});

test('remote clients may edit notes and proxy origins but cannot request signing a domain', async t => {
  const domain = 'dsh.example', direct = `https://${domain}:3081`;
  const f = await fixture(t, { remote: true, respond: () => ({ ...dualStatus, domain, settings: { domain, note: '旧备注' }, urls: [direct, ...dualStatus.urls] }) });
  assert.ok(f.root.root.findAllByType('bdi').some(node => node.children[0] === direct));
  assert.equal(f.root.root.findAllByType('a').filter(a => !a.props.download).length, 0);
  assert.doesNotMatch(f.text(), /直连域名（可选）/u);
  await f.input('备注（可选）', '测试机');
  await f.input('公网 URL（可选，仅 HTTPS）', 'proxy.example');
  await f.click('保存设置');
  assert.equal(f.calls[1].request.note, '测试机');
  assert.equal(f.calls[1].request.publicUrl, 'proxy.example');
  assert.ok(!Object.hasOwn(f.calls[1].request, 'domain'));
});

test('host settings download the exact CA as a named DER blob, then release it on stale status, stop and unmount', async t => {
  const { caCertificate } = testTls;
  const online = { ...active, host: '192.168.2.5', caCertificate };
  let current = disabled;
  const f = await fixture(t, { respond(request) {
    if (request.action === 'start') current = online;
    if (request.action === 'stop') current = disabled;
    return current;
  } });
  const download = () => f.root.root.findAllByType('a').find(a => a.props.download);
  assert.equal(download(), undefined);
  assert.match(f.text(), /node provision\.mjs/u);
  await f.click('开启远程 WebUI');
  const { href, download: filename } = download().props;
  assert.match(href, /^blob:/u);
  assert.equal(filename, caCertificate.filename);
  assert.match(filename, /^RemoteDSH-[0-9a-f]{12}-CA\.cer$/u);
  const blob = resolveObjectURL(href);
  assert.equal(blob.type, 'application/pkix-cert');
  assert.deepEqual(Buffer.from(await blob.arrayBuffer()), testCa.raw);
  assert.ok(f.root.root.findAllByType('code').some(code => code.children[0] === testCa.fingerprint256));
  assert.ok(!f.text().includes(caCertificate.derBase64));
  assert.match(f.text(), /RemoteDSH 首页点“导入证书”/u);
  assert.ok(f.root.root.findAllByType('code').some(code => code.children[0] === online.host));
  assert.match(f.text(), /对照主机屏幕/u);
  assert.match(f.text(), /https:\/\/192\.168\.2\.5:3081/u);
  await f.click('刷新状态');
  assert.equal(download().props.href, href, 'polling the same identity must not interrupt a download');
  current = { ok: false, status: 503, body: { error: 'offline' } };
  await f.click('刷新状态');
  assert.equal(download(), undefined);
  assert.equal(resolveObjectURL(href), undefined);
  current = online;
  await f.click('刷新状态');
  const next = download().props.href;
  await f.click('停止远程 WebUI');
  assert.equal(download(), undefined);
  assert.equal(resolveObjectURL(next), undefined);
  await f.click('开启远程 WebUI');
  const last = download().props.href;
  t.after(() => assert.equal(resolveObjectURL(last), undefined));
});

test('signed-in remote settings offer the stable URL, localize certificate instructions and drop the blob on 401', async t => {
  let current = { ...wifiStatus, caCertificate: testTls.caCertificate };
  const f = await fixture(t, { remote: true, respond: () => current });
  const link = f.root.root.findByType('a');
  const { href } = link.props;
  assert.equal(link.props.download, testTls.caCertificate.filename);
  assert.deepEqual(Buffer.from(await resolveObjectURL(href).arrayBuffer()), testCa.raw);
  assert.ok(f.root.root.findAllByType('bdi').some(node => node.children[0] === wifiUrl));
  assert.ok(f.root.root.findAllByType('code').some(code => code.children[0] === wifiStatus.host));
  assert.match(f.text(), /可信主机的本地设置/u);
  assert.match(f.text(), /“IP 或域名”中填写/u);
  assert.match(f.text(), /勾选确认，点「信任并保存」/u);
  assert.match(f.text(), /点主机卡片，用这台主机的访问口令登录/u);
  assert.match(f.text(), /留空地址使用自动发现/u);
  await f.language('en');
  assert.match(f.text(), /Import certificate/u);
  assert.match(f.text(), /SHA-256 fingerprint/u);
  assert.match(f.text(), /check the box and tap Trust and save/u);
  assert.match(f.text(), /Tap the host card and sign in/u);
  assert.match(f.text(), /leave the address blank for automatic discovery/u);
  assert.equal(f.root.root.findByType('a').props.href, href);
  assert.deepEqual(f.calls.map(call => call.request), [{ action: 'status' }]);
  current = { ok: false, status: 401 };
  await f.click('Refresh status');
  assert.equal(f.root.root.findByType('a').props.href, '/__login');
  assert.equal(resolveObjectURL(href), undefined);
  assert.ok(!f.text().includes(testCa.fingerprint256));
});

test('waiting and retrying Wi-Fi states never prompt users to press the disabled Start button', async t => {
  let current = { ...disabled, state: 'waiting', wifiAuto: true, wifiFollowing: true };
  const f = await fixture(t, { respond: () => current, timers: { setTimeout, clearTimeout } });
  assert.match(f.text(), /Wi-Fi 或手机热点就绪并开启 HTTPS 后即可下载证书/u);
  assert.equal(f.button('开启远程 WebUI').props.disabled, true);
  current = { ...current, state: 'error', error: 'Wi-Fi HTTPS: no certificate' };
  await f.click('刷新状态');
  assert.match(f.text(), /主机正在自动重试/u);
  assert.doesNotMatch(f.text(), /请在主机上开启远程 WebUI/u);
  assert.equal(f.button('开启远程 WebUI').props.disabled, true);
  await f.language('en');
  assert.match(f.text(), /host is retrying automatically/u);
  assert.doesNotMatch(f.text(), /Start remote Web UI on the host/u);
});

test('host-only access works without a LAN and is not offered after Stop', async t => {
  const loopbackUrl = 'https://127.0.0.1:3081';
  let current = { ...disabled, host: '', state: 'active', wifiAuto: true, wifiFollowing: true, loopbackUrl, caCertificate: testTls.caCertificate };
  const f = await fixture(t, { respond: () => current, timers: { setTimeout, clearTimeout } });
  assert.match(f.text(), /本机已开启/u);
  assert.match(f.text(), /仅限本机访问/u);
  assert.match(f.text(), /其他设备：请等 Wi-Fi 或热点/u);
  assert.match(f.text(), /使用本机地址（localhost）/u);
  assert.doesNotMatch(f.text(), /https:\/\/:3081|当前内网地址/u);
  assert.equal(f.button('开启远程 WebUI').props.disabled, true);
  assert.ok(f.root.root.findAllByType('a').some(a => a.props.href === loopbackUrl));
  assert.ok(f.root.root.findAllByType('a').some(a => a.props.download));
  current = { ...wifiStatus, loopbackUrl, caCertificate: testTls.caCertificate };
  await f.click('刷新状态');
  assert.deepEqual(f.root.root.findAllByType('a').filter(a => !a.props.download).map(a => a.props.href), [loopbackUrl, ...wifiStatus.urls]);
  assert.match(f.text(), /其他设备：保留 HTTPS/u);
  current = { ...wifiStatus, loopbackError: 'localhost HTTPS: busy' };
  await f.click('刷新状态');
  assert.match(f.text(), /本机入口暂不可用/u);
  assert.doesNotMatch(f.text(), /127\.0\.0\.1/u);
  current = { ...disabled, wifiAuto: true, wifiFollowing: false };
  await f.click('停止远程 WebUI');
  assert.doesNotMatch(f.text(), /127\.0\.0\.1|本机入口暂不可用/u);
});

test('local Wi-Fi status updates automatically without losing a draft or offering stale links', async t => {
  let pending, reply = wifiStatus;
  const timers = {
    setTimeout(fn, ms) { assert.equal(ms, 4000); assert.equal(pending, undefined); return pending = fn; },
    clearTimeout(fn) { if (pending === fn) pending = undefined; },
  };
  const tick = () => act(async () => { const refresh = pending; pending = undefined; await refresh(); });
  const f = await fixture(t, { timers, respond: () => reply });
  const links = () => f.root.root.findAllByType('a').map(a => a.props.href);
  assert.deepEqual(links(), wifiStatus.urls);
  assert.match(f.text(), /固定入口/u);
  assert.match(f.text(), /自动跟随 Wi-Fi/u);
  assert.match(f.text(), /不限制来源网段/u);
  assert.match(f.text(), /跨网段时 .local 名称可能无法解析/u);
  assert.match(f.text(), /\/23/u);
  await f.input('公网 URL（可选，仅 HTTPS）', 'https://pending.example');
  reply = { ok: false, status: 503, body: { error: 'offline' } };
  await tick();
  assert.deepEqual(links(), []);
  assert.match(f.text(), /offline/u);
  const delayed = Promise.withResolvers();
  reply = delayed.promise;
  let request;
  await act(async () => { request = f.button('刷新状态').props.onClick(); });
  assert.deepEqual(links(), []);
  await act(async () => {
    delayed.resolve({ ...wifiStatus, host: '10.44.172.75', wifiInterface: 'wlan2', wifiPrefix: 24, urls: [wifiUrl, 'https://10.44.172.75:3081'] });
    await request;
  });
  assert.deepEqual(links(), [wifiUrl, 'https://10.44.172.75:3081']);
  assert.match(f.text(), /wlan2/u);
  assert.match(f.text(), /“网关”通常是主机 IP/u);
  assert.ok(f.root.root.findAllByType('code').some(code => code.children[0] === '10.44.172.75'));
  assert.doesNotMatch(f.text(), /wlan0|10\.42\.0\.10/u);
  assert.equal(f.checkbox('公网 URL（可选，仅 HTTPS）').props.value, 'https://pending.example');
  reply = { ...wifiStatus, state: 'waiting', urls: [], host: '', wifiUrl: undefined, wifiPrefix: undefined };
  await tick();
  assert.match(f.text(), /等待 Wi-Fi/u);
  assert.doesNotMatch(f.text(), /wlan2|10\.44\.172\.75/u);
  assert.deepEqual(links(), []);
  reply = { ...wifiStatus, wifiUrl: undefined, wifiNameUnavailable: true, urls: [wifiStatus.urls[1]] };
  await tick();
  assert.match(f.text(), /暂时无法发布/u);
  assert.match(f.text(), /添加地址/u);
  assert.ok(f.root.root.findAllByType('code').some(code => code.children[0] === wifiStatus.host));
  assert.deepEqual(links(), [wifiStatus.urls[1]]);
  reply = { ...disabled, wifiAuto: true, wifiFollowing: false };
  await f.click('停止远程 WebUI');
  assert.equal(pending, undefined);
});

test('remote settings display the stable URL as text with migration steps, never run a background poll', async t => {
  const f = await fixture(t, { remote: true, respond: () => wifiStatus });
  assert.ok(f.text().includes(wifiUrl));
  assert.ok(f.text().includes('https://10.42.0.10:3081'));
  assert.match(f.text(), /添加地址/u);
  assert.equal(f.root.root.findAllByType('a').length, 0);
  assert.equal(f.button('停止远程 WebUI'), undefined);
});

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
  assert.deepEqual(f.calls[1].request, { action: 'start', host: '0.0.0.0', port: 3081, note: '', domain: '', publicUrl: '', turnOffDisplay: true });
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
  const initial = { ...active, settings: { host: '::', port: 4098, publicUrl: '', turnOffDisplay: true } };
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
  assert.match(f.text(), /HTTPS 和 WSS 固定共用 3081 端口/u);
  assert.doesNotMatch(f.text(), /4098/u);
  assert.equal(f.root.root.findAllByProps({ type: 'number' }).length, 0);
  await f.input('公网 URL（可选，仅 HTTPS）', 'https://remote.example.test');
  await f.input('自定义口令（至少 12 个字符）', 'test-only-password');
  await act(async () => { f.checkbox('DSH 启动时自动开启').props.onChange({ target: { checked: true } }); });
  await act(async () => { f.checkbox('开启远程访问时关闭主机显示器（熄屏，仅 Windows）').props.onChange({ target: { checked: false } }); });
  await f.click('保存设置');
  assert.deepEqual(f.calls[1].request, { action: 'save', host: '::', port: 3081, note: '', publicUrl: 'https://remote.example.test', autoStart: true, turnOffDisplay: false, clearPassword: false, password: 'test-only-password' });
  for (const call of f.calls) assert.equal(call.url, '/remote-web-control/control');
  assert.match(f.text(), /设置已保存/u);
  assert.doesNotMatch(f.text(), /test-only-password/u);
  assert.equal(f.root.root.findAllByType('a').length, 0, 'the remote page does not offer links to the Host’s loopback');
  await f.language('en'); assert.match(f.text(), /Settings saved/u);
  assert.match(f.text(), /HTTPS and WSS use only port 3081/u);
  await f.input('LAN address (certificate IPv4)', '192.168.2.5');
  assert.doesNotMatch(f.text(), /Settings saved/u);
  await f.click('Refresh status');
  assert.equal(f.checkbox('LAN address (certificate IPv4)').props.value, '192.168.2.5', 'refreshing status preserves a pending edit');
  assert.equal(f.checkbox('Start automatically when DSH starts').props.checked, true);
  await f.click('Save settings');
  assert.equal(f.calls.at(-1).request.port, 3081);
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

test('removing a saved password unchecks and disables the auto-start switch until saved', async t => {
  const f = await fixture(t, { respond: request => request.action === 'save' ? disabled : { ...disabled, autoStart: true, hasCustomPassword: true } });
  const autoStart = f.checkbox('DSH 启动时自动开启');
  assert.equal(autoStart.props.role, 'switch');
  assert.equal(autoStart.props['aria-checked'], true);
  await f.input('自定义口令（至少 12 个字符）', 'entered-not-saved');
  await act(async () => f.checkbox('移除已保存的口令').props.onChange({ target: { checked: true } }));
  assert.equal(autoStart.props['aria-checked'], false);
  assert.equal(autoStart.props.disabled, true);
  assert.equal(f.button('开启远程 WebUI').props.disabled, true);
  assert.equal(f.checkbox('自定义口令（至少 12 个字符）').props.value, '');
  assert.equal(f.calls.length, 1);
  await f.click('保存设置');
  assert.equal(f.calls[1].request.clearPassword, true);
  assert.equal(f.calls[1].request.autoStart, false);
  assert.ok(!Object.hasOwn(f.calls[1].request, 'password'));
  assert.equal(autoStart.props.disabled, false);
  assert.equal(f.button('开启远程 WebUI').props.disabled, false);
});

test('all mounted directory slots report one path per open without a companion factory', async t => {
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
    for (const shiftKey of [false, true]) {
      let stopped = false;
      picker.view.root.findByType('dialog').props.onKeyDown({ key: 'Tab', shiftKey,
        stopPropagation() { stopped = true; }, preventDefault: () => assert.fail('keep native traversal') });
      assert.ok(stopped);
    }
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
  assert.deepEqual(f.scans.map(scan => scan.path), directorySlots.flatMap(() => [null, folder]));
  assert.deepEqual(f.calls.map(call => call.request), [{ action: 'status' }]);
});

test('only the active DSH owner handles directory adoption; late scans cannot commit after withdrawal', async t => {
  const slots = directorySlots.slice(0, 3);
  const late = Promise.withResolvers();
  const f = await fixture(t, { remote: true, slots, listDirectories: () => late.promise });
  const picker = await f.picker(slots[2]);
  await picker.update({ open: true });
  const first = f.scans[0].options.signal;
  await picker.update({ open: false });
  assert.equal(first.aborted, true);
  await act(async () => late.resolve({ current: '/withdrawn', directories: [] }));
  assert.deepEqual(picker.outcomes, []);
  assert.equal(picker.view.toJSON(), null);
});

test('picker keeps IME Escape local and its labeled close button cancels exactly once', async t => {
  const f = await fixture(t, { remote: true, listDirectories: () => ({ current: '/home', directories: [] }) });
  const picker = await f.picker();
  await picker.update({ open: true });
  const dialog = picker.view.root.findByType('dialog');
  let stopped = false, prevented = false;
  dialog.props.onKeyDown({ key: 'Escape', nativeEvent: { isComposing: true },
    stopPropagation() { stopped = true; }, preventDefault() { prevented = true; } });
  assert.ok(stopped && prevented);
  assert.deepEqual(picker.outcomes, []);
  const close = dialog.findByProps({ 'aria-label': '关闭' });
  assert.equal(close.type, 'button');
  await act(async () => { close.props.onClick(); dialog.props.onCancel({ preventDefault() {} }); });
  assert.deepEqual(picker.outcomes, ['cancel']);
});

test('picker guards legacy IME keys and consumes a late closing key only once', async t => {
  const f = await fixture(t, { remote: true, listDirectories: path => ({ current: path ?? '/home', directories: [] }) });
  const picker = await f.picker();
  await picker.update({ open: true });
  await picker.input('/home/工作区');
  const input = picker.view.root.findByType('input');
  const dialog = picker.view.root.findByType('dialog');
  async function press(key, keyCode) {
    let stopped = false, prevented = false;
    const event = { key, nativeEvent: { keyCode, isComposing: false },
      stopPropagation() { stopped = true; }, preventDefault() { prevented = true; } };
    await act(async () => { await (key === 'Enter' ? input : dialog).props.onKeyDown(event); });
    assert.ok(stopped);
    return prevented;
  }
  assert.equal(await press('Escape', 229), true);
  assert.equal(await press('Enter', 229), false, 'leave confirmation to the IME');
  input.props.onCompositionStart();
  input.props.onCompositionEnd();
  assert.equal(await press('Escape', 27), true);
  assert.equal(await press('Escape', 27), false, 'the following Escape may dismiss');
  input.props.onCompositionEnd();
  assert.equal(await press('Enter', 13), false);
  assert.equal(f.scans.length, 1);
  input.props.onCompositionEnd();
  dialog.props.onKeyUp();
  assert.equal(await press('Enter', 13), true);
  assert.equal(f.scans.at(-1).path, '/home/工作区');
  input.props.onCompositionStart();
  input.props.onBlur();
  assert.equal(await press('Escape', 27), false);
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
  assert.equal(picker.view.root.findByType('input').props['aria-invalid'], true);
  assert.equal(picker.view.root.findByType('input').props['aria-describedby'], picker.view.root.findByProps({ role: 'alert' }).props.id);
  await picker.input(folder);
  const input = picker.view.root.findByType('input');
  assert.equal(input.props['aria-invalid'], false);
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
  assert.equal(picker.view.root.findByType('progress').props['aria-label'], '正在读取主机目录…');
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

test('desktop always starts on 3081 even if a previous status reported port zero', async t => {
  const f = await fixture(t, { respond: request => request.action === 'start' ? active : { ...disabled, port: 0 } });
  assert.equal(f.root.root.findAllByProps({ type: 'number' }).length, 0);
  await f.input('监听地址（证书对应的内网 IPv4）', '192.168.2.5');
  await f.input('公网 URL（可选，仅 HTTPS）', 'https://remote.example.com');
  await f.click('开启远程 WebUI');
  assert.deepEqual(f.calls[1].request, { action: 'start', host: '192.168.2.5', port: 3081, note: '', domain: '', publicUrl: 'https://remote.example.com', turnOffDisplay: true });
});

test('display-off preference defaults on, persists with save, and rides start', async t => {
  const f = await fixture(t, { respond: request => request.action === 'start' ? { ...active, password: 'random-secret-for-manual-copy' } : { ...disabled, turnOffDisplay: request.turnOffDisplay } });
  const box = f.checkbox('开启远程访问时关闭主机显示器（熄屏，仅 Windows）');
  assert.equal(box.props.role, 'switch');
  assert.equal(box.props['aria-checked'], true);
  assert.equal(box.props.checked, true);
  await act(async () => { box.props.onChange({ target: { checked: false } }); });
  assert.equal(box.props['aria-checked'], false);
  assert.equal(f.checkbox('开启远程访问时关闭主机显示器（熄屏，仅 Windows）').props.checked, false);
  await f.click('开启远程 WebUI');
  assert.deepEqual(f.calls[1].request, { action: 'start', host: '0.0.0.0', port: 3081, note: '', domain: '', publicUrl: '', turnOffDisplay: false });
  await f.click('停止远程 WebUI');
  await f.click('保存设置');
  assert.deepEqual(f.calls[3].request, { action: 'save', host: '0.0.0.0', port: 3081, note: '', domain: '', publicUrl: '', turnOffDisplay: false, autoStart: false, clearPassword: false });
});

test('a saved display-off preference is restored from status', async t => {
  const f = await fixture(t, { respond: () => ({ ...disabled, turnOffDisplay: false }) });
  assert.equal(f.checkbox('开启远程访问时关闭主机显示器（熄屏，仅 Windows）').props.checked, false);
  assert.match(f.text(), /主机显示器保持常亮/u);
});

test('blank addresses never dispatch start and backend public-origin errors are shown unchanged', async t => {
  const f = await fixture(t, { respond: request => request.action === 'start' ? { ok: false, status: 400, body: { error: 'publicUrl must be an HTTP(S) origin without a path' } } : disabled });
  await f.input('监听地址（证书对应的内网 IPv4）', '  '); await f.click('开启远程 WebUI'); assert.equal(f.calls.length, 1);
  assert.match(f.text(), /请填写监听地址/u);
  const field = f.checkbox('监听地址（证书对应的内网 IPv4）');
  assert.equal(field.props['aria-invalid'], true);
  assert.equal(field.props['aria-describedby'], f.root.root.findByProps({ role: 'alert' }).props.id);
  await f.input('监听地址（证书对应的内网 IPv4）', '::'); await f.input('公网 URL（可选，仅 HTTPS）', 'https://example.com/path');
  assert.equal(field.props['aria-invalid'], false);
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
  assert.equal(f.root.root.findByType('progress').props['aria-label'], '正在启动');
  for (const button of f.root.root.findAllByType('button')) assert.equal(button.props.disabled, true);
  await act(async () => { resolveStart({ ...active, password: 'once' }); await pending; });
  assert.equal(f.root.root.findAllByType('progress').length, 0);
  assert.equal(f.button('停止远程 WebUI').props.disabled, false);
});

test('opening an active status never retrieves a password or renders non-HTTPS links', async t => {
  const f = await fixture(t, { respond: () => ({ ...active, password: 'must-not-be-read-from-status', urls: [...active.urls, 'http://192.168.2.5:3081/', 'javascript:alert(1)'] }) });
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
