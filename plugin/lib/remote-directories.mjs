import { opendir, realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

const limit = 500;

export async function listRemoteDirectories(input = homedir()) {
  // This is an owner-only picker for local host folders, not a file download API.
  const local = value => process.platform === 'win32' ? /^[a-z]:[\\/]/i.test(value) : path.isAbsolute(value);
  if (input.length > 4096 || input.includes('\0') || !local(input)) {
    throw new Error('请输入主机上的本地绝对目录路径。');
  }
  const current = await realpath(input);
  if (!local(current) || !(await stat(current)).isDirectory()) throw new Error('不是本地目录。');
  const directories = [];
  let truncated = false;
  for await (const entry of await opendir(current)) {
    if (!entry.isDirectory()) continue;
    if (directories.length === limit) { truncated = true; break; }
    directories.push({ name: entry.name, path: path.join(current, entry.name) });
  }
  directories.sort((a, b) => a.name.localeCompare(b.name));
  const parent = path.dirname(current);
  return { current, parent: parent === current ? null : parent, directories, truncated };
}
