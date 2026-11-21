import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createWindowsPower } from '../plugin/lib/windows-power.mjs';
import { WebUiController } from '../plugin/lib/webui-controller.mjs';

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

test('power follows successful listener starts, stops, and disposal', async () => {
  let held = false;
  let starts = 0;
  const power = { start() { held = true; starts += 1; }, stop() { held = false; } };
  const options = { adapter: { dispose() { assert.equal(held, false); } }, config: { host: '127.0.0.1', port: 0, publicUrl: '' }, power };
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
