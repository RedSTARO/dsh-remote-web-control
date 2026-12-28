import { execFile } from 'node:child_process';
import { randomBytes, X509Certificate } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { lstat, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { isIPv4 } from 'node:net';
import { homedir, networkInterfaces } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { validateLanIp, verifyLanTls, wifiName } from './lan-tls.mjs';
import { publishWifiName } from './wifi-name.mjs';

const run = promisify(execFile);
const DAY = 86_400_000;
const IDENTITY = join(homedir(), '.config', 'remotedsh-https');

// In DroidSpaces the network namespace is shared with Android. Do not fall
// back to a cellular, hotspot, VPN, bridge or wildcard address.
export function wifiAddress(interfaces, state) {
  if (state !== 'up') return;
  const addresses = (interfaces.wlan0 ?? []).filter(a => a.family === 'IPv4' && !a.internal);
  if (addresses.length !== 1) return;
  const { address: ip, netmask } = addresses[0];
  try { validateLanIp(ip); } catch { return; }
  if (!isIPv4(netmask)) return;
  const mask = netmask.split('.').map(n => Number(n).toString(2).padStart(8, '0')).join('');
  if (!/^1+0*$/u.test(mask)) return;
  const prefix = mask.lastIndexOf('1') + 1;
  // Reject any advertised network extending outside its RFC 1918 block.
  if (prefix < (ip.startsWith('10.') ? 8 : ip.startsWith('172.') ? 12 : 16)) return;
  return { ip, prefix };
}

function current() {
  try {
    const read = field => readFileSync(`/sys/class/net/wlan0/${field}`, 'utf8').trim();
    const network = wifiAddress(networkInterfaces(), read('operstate'));
    if (!network) return;
    // A fast reconnect may reuse both address and mask between two polls.
    // Rejoin the multicast group even if the new wlan0 has the old IP.
    try { network.link = `${read('ifindex')}:${read('carrier_changes')}`; }
    catch { /* Some Android kernels expose only operstate. */ }
    return network;
  } catch { return undefined; }
}

export function sameWifi(a, b) {
  return Boolean(a && b && a.ip === b.ip && a.prefix === b.prefix && a.link === b.link);
}

async function privateFile(path, directory = false) {
  const st = await lstat(path);
  if (!(directory ? st.isDirectory() : st.isFile()) || st.uid !== process.getuid() || (st.mode & 0o077)) {
    throw new Error('请检查内网证书目录或密钥的所有者和权限');
  }
}

// Only renew the leaf. In particular a missing signing key must never cause
// the plugin to generate a new root or replace a client's trust anchor.
export async function wifiTls(ip, dir = IDENTITY) {
  validateLanIp(ip);
  await privateFile(dir, true);
  await privateFile(join(dir, 'server.key'));
  const key = await readFile(join(dir, 'server.key'));
  const root = await readFile(join(dir, 'ca.pem'));
  const ca = new X509Certificate(root);
  const localName = wifiName(ca);
  const daysLeft = Math.floor((Date.parse(ca.validTo) - Date.now()) / DAY);
  if (!ca.ca || Date.parse(ca.validFrom) > Date.now() || daysLeft < 2) throw new Error('内网 CA 无效或即将过期');
  const renewBefore = Math.min(30, Math.floor(daysLeft / 2)) * DAY;
  const certPath = join(dir, 'server.pem'), configPath = join(dir, 'lan.json');
  let identity;
  try {
    identity = verifyLanTls(ip, await readFile(certPath), key, root, localName);
  } catch (error) {
    if (error.code && error.code !== 'ENOENT') throw error;
  }
  const renew = !identity || identity.expires <= Date.now() + renewBefore;
  const previous = await readFile(configPath, 'utf8').then(JSON.parse, error => {
    if (error.code !== 'ENOENT') throw error;
    return {};
  });
  if (renew || previous.ip !== ip) {
    const temp = await mkdtemp(join(dir, '.wifi-'));
    try {
      if (renew) {
        await privateFile(join(dir, 'ca.key'));
        const ext = join(temp, 'server.ext');
        await writeFile(ext, `basicConstraints=critical,CA:FALSE\nsubjectAltName=IP:${ip},DNS:${localName}\nextendedKeyUsage=serverAuth\nkeyUsage=critical,digitalSignature\n`, { mode: 0o600 });
        const openssl = async args => {
          try {
            return (await run('/usr/bin/openssl', args, { cwd: dir, timeout: 5000, env: { PATH: '/usr/bin:/bin', LC_ALL: 'C' } })).stdout;
          } catch { throw new Error('无法使用原 CA 签发内网证书，请检查 OpenSSL 和本机密钥'); }
        };
        const csr = join(temp, 'server.csr');
        await openssl(['req', '-new', '-key', 'server.key', '-passin', 'pass:', '-subj', `/CN=${ip}`, '-out', csr]);
        const pem = await openssl(['x509', '-req', '-in', csr, '-CA', 'ca.pem', '-CAkey', 'ca.key', '-passin', 'pass:',
          '-set_serial', `0x${randomBytes(16).toString('hex')}`, '-sha256', '-days', String(Math.min(365, daysLeft - 1)), '-extfile', ext]);
        identity = verifyLanTls(ip, Buffer.from(pem), key, root, localName);
        await writeFile(join(temp, 'server.pem'), pem, { mode: 0o600 });
      }
      await writeFile(join(temp, 'lan.json'), JSON.stringify({ ...previous, ip }) + '\n', { mode: 0o600 });
      // Both files are staged on the same filesystem. If interrupted between
      // renames the next reconciliation repairs just the stale address record.
      if (renew) await rename(join(temp, 'server.pem'), certPath);
      await rename(join(temp, 'lan.json'), configPath);
    } finally {
      if (dirname(resolve(temp)) !== resolve(dir) || !temp.startsWith(join(dir, '.wifi-'))) throw new Error('无效的证书临时目录');
      await rm(temp, { recursive: true, force: true });
    }
  }
  return { ...identity, renewAt: identity.expires - renewBefore };
}

export function droidWifi() {
  if (process.platform === 'linux' && existsSync('/run/droidspaces')) {
    return { current, identity: wifiTls, publish: publishWifiName, interval: 2000 };
  }
}
