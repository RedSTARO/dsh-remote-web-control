import { readdir, readFile, stat } from 'node:fs/promises';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const plugin = join(root, 'plugin');
const manifest = JSON.parse(await readFile(join(plugin, 'package.json'), 'utf8'));
assert.equal(manifest.name, '@local/dsh-remote-web-control');
assert.equal(manifest.dsh.client.platform, 'web');
assert.equal(manifest.scripts, undefined, 'Plugin must not execute install scripts');
for (const path of ['index.js', 'client.js', 'cordis.patch.yml', 'locale/en.json', 'locale/zh.json', 'icon.svg']) assert.ok((await stat(join(plugin, path))).isFile(), path);
for (const entry of await readdir(join(plugin, 'lib'))) {
  if (!/\.[cm]?js$/u.test(entry)) continue;
  assert.ok(manifest.files.includes(`lib/${entry}`) || manifest.files.includes(`lib/*${entry.slice(entry.lastIndexOf('.'))}`));
  const result = spawnSync(process.execPath, ['--check', join(plugin, 'lib', entry)], { stdio: 'inherit' });
  assert.equal(result.status, 0, entry);
}
for (const file of ['index.js', 'client.js']) {
  const result = spawnSync(process.execPath, ['--check', join(plugin, file)], { stdio: 'inherit' }); assert.equal(result.status, 0, file);
}
for (const language of ['en', 'zh']) {
  const locale = JSON.parse(await readFile(join(plugin, 'locale', `${language}.json`), 'utf8'));
  assert.ok(locale.meta.title && locale.meta.description, 'localized display metadata');
}
const icon = await readFile(join(plugin, 'icon.svg'), 'utf8');
assert.ok(Buffer.byteLength(icon) <= 256 * 1024); assert.match(icon, /<svg\b/u); assert.doesNotMatch(icon, /<script|(?:href|src)=["']https?:|<foreignObject|onload=/u);
const client = await readFile(join(plugin, 'client.js'), 'utf8');
assert.match(client, /settings\.section/u); assert.match(client, /remote-web-control\/control/u);
assert.doesNotMatch(client, /require\(['"]@deepseek-ai\//u);
assert.doesNotMatch(client, /document\.body|appendChild|innerHTML/u);
const host = await readFile(join(plugin, 'index.js'), 'utf8');
assert.doesNotMatch(host, /authenticatedUrl|browserPeer|tools\.register|desktopRemoteControl/u);
assert.ok(!Object.hasOwn(JSON.parse(await readFile(join(root, 'package.json'), 'utf8')), 'postinstall'));
console.log('Manifest, distribution resources, syntax and fail-closed static checks passed. Visual verification is separate.');
