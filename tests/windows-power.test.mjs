import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createWindowsPower } from '../plugin/lib/windows-power.mjs';
import { WebUiController } from '../plugin/lib/webui-controller.mjs';
import { testTls } from './test-tls.mjs';

class Child extends EventEmitter {
  stdin = Object.assign(new EventEmitter(), { end: () => { this.ends += 1; } });
  stderr = new EventEmitter();
  ends = 0;
}

test('Windows power helper is single-instance and releases on stop', async () => {
  const children = [];
  const power = createWindowsPower({ platform: 'win32', launch: (exe, args, options) => {
    assert.match(exe, /\\powershell\.exe$/i);
    assert.equal(args.at(-2), '-EncodedCommand');
    assert.equal(options.windowsHide, true);
    const child = new Child();
    children.push(child);
    return child;
  } });
  power.start();
  power.start();
  assert.equal(children.length, 1);
  const stopping = power.stop();
  assert.equal(power.stop(), stopping);
  assert.equal(children[0].ends, 1);
  children[0].emit('close', 0);
  await stopping;
  power.start();
  assert.equal(children.length, 2);
  const stoppedAgain = power.stop();
  children[1].emit('close', 0);
  await stoppedAgain;
});

test('Windows power helper has no side effects on other platforms', () => {
  const power = createWindowsPower({ platform: 'linux', launch: () => assert.fail('unexpected launch') });
  power.start();
  assert.equal(power.stop(), undefined);
});

test('Windows power helper turns displays off by default and can leave them on', async () => {
  const scripts = [];
  const children = [];
  const power = createWindowsPower({ platform: 'win32', launch: (exe, args) => {
    scripts.push(Buffer.from(args.at(-1), 'base64').toString('utf16le'));
    const child = new Child();
    children.push(child);
    return child;
  } });
  power.start();
  assert.match(scripts[0], /\[RemoteWebPower\]::Run\(3000, \$true\)/u);
  const first = power.stop();
  children[0].emit('close', 0);
  await first;
  power.start({ turnOffDisplay: false });
  assert.match(scripts[1], /\[RemoteWebPower\]::Run\(3000, \$false\)/u);
  assert.match(scripts[1], /Continuous \| SystemRequired \| \(turnOffDisplay \? 0u : DisplayRequired\)/u);
  const second = power.stop();
  children[1].emit('close', 0);
  await second;
});

test('the saved display preference is validated, persisted, and applied to the power helper', async () => {
  const records = new Map();
  const credentials = {
    async readRecord(key) { return records.get(key); },
    async modifyRecord(key, update) { const next = await update(records.get(key)); records.set(key, next); return next; },
  };
  const starts = [];
  const config = { host: '127.0.0.1', port: 0, publicUrl: '' };
  const power = () => ({ start: options => starts.push(options), stop() {} });
  const controller = new WebUiController({ adapter: { dispose() {} }, config, credentials, power: power(), tls: testTls });
  const restarted = new WebUiController({ adapter: { dispose() {} }, config, credentials, power: power(), tls: testTls });
  try {
    await assert.rejects(controller.invoke({ action: 'save', turnOffDisplay: 'off' }), /关闭显示器设置/u);
    assert.equal((await controller.invoke({ action: 'save', turnOffDisplay: false })).turnOffDisplay, false);
    await controller.invoke({ action: 'start' });
    assert.deepEqual(starts, [{ turnOffDisplay: false }]);
    await controller.invoke({ action: 'stop' });
    await restarted.initialize();
    assert.equal((await restarted.invoke({ action: 'status' })).turnOffDisplay, false);
    await restarted.invoke({ action: 'start' });
    assert.deepEqual(starts, [{ turnOffDisplay: false }, { turnOffDisplay: false }]);
  } finally {
    await controller.dispose();
    await restarted.dispose();
  }
});

test('power follows successful listener starts, stops, and disposal', async () => {
  let held = false;
  let starts = 0;
  const power = { start(options) { held = true; starts += 1; assert.deepEqual(options, { turnOffDisplay: true }); }, stop() { held = false; } };
  const credentials = {
    async readRecord() { return undefined; },
    async modifyRecord(_key, update) { return update(undefined); },
  };
  const options = { adapter: { dispose() { assert.equal(held, false); } }, config: { host: '127.0.0.1', port: 0, publicUrl: '' }, credentials, power, tls: testTls };
  const controller = new WebUiController(options);
  const other = new WebUiController({ ...options, power: { start: () => assert.fail('power started after bind failure'), stop() {} } });
  try {
    assert.equal(held, false);
    const listener = await controller.invoke({ action: 'start' });
    assert.equal(held, true);
    await assert.rejects(other.invoke({ action: 'start', port: listener.port }));
    await controller.invoke({ action: 'stop' });
    assert.equal(held, false);
    await controller.invoke({ action: 'start' });
    assert.equal(held, true);
    assert.equal(starts, 2);
  } finally {
    await controller.dispose();
    await other.dispose();
  }
  assert.equal(held, false);
});
