// Explicit, one-time provisioning. Never imported by the running listener.
import { X509Certificate } from 'node:crypto';
import { existsSync } from 'node:fs';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPrivate, openssl } from './lib/host-tls.mjs';
import { interfaceSnapshot, interfaceTls } from './lib/wifi.mjs';
import { normalizeDomain } from './lib/domain.mjs';

export async function provisionKeys(directory) {
  const dir = resolve(directory);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const exists = name => existsSync(join(dir, name));
  const keys = ['ca.key', 'server.key'].filter(exists);
  await checkPrivate(dir, keys);
  if (exists('ca.key') !== exists('ca.pem') || (!exists('ca.pem') &&
      ['server.key', 'server.pem', 'interfaces.pem', 'loopback.pem', 'lan.json', 'RemoteDSH-LAN-CA.cer'].some(exists))) {
    throw new Error('原 CA 文件不完整，已停止。请恢复原证书和密钥，避免破坏已有配对。');
  }
  if (!exists('ca.pem')) {
    await openssl(dir, ['req', '-new', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes',
      '-keyout', 'ca.key', '-out', 'ca.pem', '-days', '3650', '-sha256', '-subj', '/CN=RemoteDSH private LAN CA',
      '-addext', 'basicConstraints=critical,CA:TRUE,pathlen:0', '-addext', 'keyUsage=critical,keyCertSign,cRLSign']);
    if (process.platform !== 'win32') await chmod(join(dir, 'ca.key'), 0o600);
  }
  if (!exists('server.key')) {
    await openssl(dir, ['genpkey', '-algorithm', 'EC', '-pkeyopt', 'ec_paramgen_curve:P-256', '-out', 'server.key']);
    if (process.platform !== 'win32') await chmod(join(dir, 'server.key'), 0o600);
  }
  const ca = new X509Certificate(await readFile(join(dir, 'ca.pem')));
  if (!ca.ca) throw new Error('无效的主机 CA');
  const der = join(dir, 'RemoteDSH-LAN-CA.cer');
  if (!exists('RemoteDSH-LAN-CA.cer')) await writeFile(der, ca.raw, { flag: 'wx', mode: 0o600 });
  else if (!ca.raw.equals(await readFile(der))) throw new Error('公开 CA 文件不匹配，已停止');
  return ca;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const domain = normalizeDomain(process.argv[2]);
  const dir = join(homedir(), '.config', 'remotedsh-https');
  const ca = await provisionKeys(dir);
  await interfaceTls(interfaceSnapshot().ips, dir, domain);
  console.log('远控 HTTPS 证书已就绪。CA SHA-256:', ca.fingerprint256);
}
