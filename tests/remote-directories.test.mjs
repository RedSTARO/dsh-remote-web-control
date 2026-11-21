import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { listRemoteDirectories } from '../plugin/lib/remote-directories.mjs';

test('remote picker lists host directories and supports absolute paths with spaces and Unicode', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'dsh-picker-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, '工作 区'));
  await writeFile(path.join(root, 'not a directory.txt'), '');
  const current = await realpath(root);
  const workspace = path.join(current, '工作 区');
  assert.deepEqual(await listRemoteDirectories(root), {
    current, parent: path.dirname(current), directories: [{ name: '工作 区', path: workspace }], truncated: false,
  });
  assert.equal((await listRemoteDirectories(workspace)).parent, current);
  await assert.rejects(() => listRemoteDirectories(path.join(root, 'not a directory.txt')));
  await assert.rejects(() => listRemoteDirectories('relative'));
});
