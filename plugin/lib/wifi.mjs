import { execFile } from 'node:child_process';
import { randomBytes, X509Certificate } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { lstat, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { isIPv4 } from 'node:net';
import { homedir, networkInterfaces } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { canonicalIp, isUnicast, validateLanIp, verifyInterfaceTls, verifyLanTls, verifyLoopbackTls, wifiName } from './lan-tls.mjs';
import { publishWifiName } from './wifi-name.mjs';
import { normalizeDomain } from './domain.mjs';

const run = promisify(execFile);
const DAY = 86_400_000;
const IDENTITY = join(homedir(), '.config', 'remotedsh-https');

// mDNS and the shareable LAN list are limited to Wi-Fi and Android SoftAP
// interfaces. They never decide which IPs can receive a dual-stack request.
const WIRELESS = /^(?:wlan|softap|swlan|ap|ap_br_wlan|ap_br_softap)\d+$/u;

export function wifiAddress(interfaces, state, name = 'wlan0') {
  if (state !== 'up' || !WIRELESS.test(name)) return;
  const addresses = (interfaces[name] ?? []).filter(a => a.family === 'IPv4' && !a.internal);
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

function readLink(name, field) {
  const path = field === 'forwarding' ? `/proc/sys/net/ipv4/conf/${name}/forwarding` : `/sys/class/net/${name}/${field}`;
  try { return readFileSync(path, 'utf8').trim(); }
  catch { return undefined; } // An interface can disappear between reads.
}

// Certificate addresses and discoverable links have different scopes. Include
// every assigned unicast address in TLS, even when no Wi-Fi is connected.
export function interfaceSnapshot(interfaces = networkInterfaces(), read = readLink) {
  const ips = new Set(['127.0.0.1', '::1']);
  const links = [];
  for (const [name, rows] of Object.entries(interfaces)) {
    for (const row of rows) {
      const ip = canonicalIp(row.address);
      if (ip && isUnicast(ip)) ips.add(ip);
    }
    if (!WIRELESS.test(name)) continue;
    const state = read(name, 'operstate');
    if (state !== 'up' && !(state === 'unknown' && read(name, 'carrier') === '1')) continue;
    const index = read(name, 'ifindex');
    const link = index ? `${index}:${read(name, 'carrier_changes') ?? ''}` : undefined;
    for (const row of rows) {
      const address = wifiAddress({ [name]: [row] }, 'up', name);
      if (address) links.push({ ...address, name, link });
    }
  }
  links.sort((a, b) => Number(b.name === 'wlan0') - Number(a.name === 'wlan0')
    || a.name.localeCompare(b.name) || a.ip.localeCompare(b.ip));
  return { ips: [...ips].sort(), links: links.filter((link, i) => links.findIndex(other => other.ip === link.ip) === i) };
}

export function selectWifi(interfaces, read = readLink) {
  const aps = [], secondary = [];
  let primary;
  for (const name of Object.keys(interfaces)) {
    if (!WIRELESS.test(name)) continue;
    const state = read(name, 'operstate');
    // Some SoftAP drivers report UNKNOWN even while the link has carrier.
    const carrierUp = state === 'unknown' && read(name, 'carrier') === '1';
    const address = wifiAddress(interfaces, carrierUp ? 'up' : state, name);
    if (!address) continue;
    const network = { ...address, name };
    if (name === 'wlan0') primary = network;
    else if (name.startsWith('wlan')) secondary.push(network);
    else aps.push(network);
  }
  // A second numbered WLAN can also be a second station. Prefer wlan0 on
  // dual Wi-Fi unless Android has enabled forwarding for tethering. With
  // mobile data there is normally just one addressed WLAN (e.g. wlan2).
  const candidates = aps.length ? aps : !primary ? secondary : secondary.filter(n => read(n.name, 'forwarding') === '1');
  if (candidates.length > 1) return;
  const network = candidates[0] ?? primary;
  if (!network) return;
  // Binding an IP shared by two interfaces cannot select the intended link.
  if (Object.entries(interfaces).some(([name, rows]) => name !== network.name && rows.some(a => a.address === network.ip))) return;
  const index = read(network.name, 'ifindex');
  if (index) network.link = `${index}:${read(network.name, 'carrier_changes') ?? ''}`;
  return network;
}

function current() {
  try { return selectWifi(networkInterfaces()); }
  catch { return undefined; }
}

export function sameWifi(a, b) {
  return Boolean(a && b && a.name === b.name && a.ip === b.ip && a.prefix === b.prefix && a.link === b.link);
}

async function privateFile(path, directory = false) {
  const st = await lstat(path);
  if (!(directory ? st.isDirectory() : st.isFile()) || st.uid !== process.getuid() || (st.mode & 0o077)) {
    throw new Error('请检查内网证书目录或密钥的所有者和权限');
  }
}

// Only renew the leaf. In particular a missing signing key must never cause
// the plugin to generate a new root or replace a client's trust anchor.
export async function wifiTls(ip, dir = IDENTITY, domain = '') {
  validateLanIp(ip);
  return droidTls(ip, dir, undefined, normalizeDomain(domain));
}

export async function loopbackTls(dir = IDENTITY) {
  return droidTls('127.0.0.1', dir);
}

export async function interfaceTls(ips, dir = IDENTITY, domain = '') {
  if (!ips.includes('127.0.0.1') || !ips.includes('::1') || ips.some(ip => !isUnicast(ip) || ip !== canonicalIp(ip))) {
    throw new Error('无效的本机网卡地址');
  }
  return droidTls('localhost', dir, [...new Set(ips)].sort(), normalizeDomain(domain));
}

async function droidTls(ip, dir, ips, domain = '') {
  const loopback = ip === '127.0.0.1';
  await privateFile(dir, true);
  await privateFile(join(dir, 'server.key'));
  const key = await readFile(join(dir, 'server.key'));
  const root = await readFile(join(dir, 'ca.pem'));
  const ca = new X509Certificate(root);
  const localName = wifiName(ca);
  const daysLeft = Math.floor((Date.parse(ca.validTo) - Date.now()) / DAY);
  if (!ca.ca || Date.parse(ca.validFrom) > Date.now() || daysLeft < 2) throw new Error('内网 CA 无效或即将过期');
  const renewBefore = Math.min(30, Math.floor(daysLeft / 2)) * DAY;
  const certPath = join(dir, ips ? 'interfaces.pem' : loopback ? 'loopback.pem' : 'server.pem');
  const configPath = join(dir, 'lan.json');
  const verify = cert => ips ? verifyInterfaceTls(ips, cert, key, root, domain)
    : loopback ? verifyLoopbackTls(cert, key, root) : verifyLanTls(ip, cert, key, root, localName, domain);
  let identity;
  try {
    identity = verify(await readFile(certPath));
  } catch (error) {
    if (error.code && error.code !== 'ENOENT') throw error;
  }
  const renew = !identity || identity.expires <= Date.now() + renewBefore;
  // The phone can start offline. Never read or overwrite the LAN lease when
  // issuing its stable local certificate, including during a Wi-Fi change.
  const previous = loopback || ips ? null : await readFile(configPath, 'utf8').then(JSON.parse, error => {
    if (error.code !== 'ENOENT') throw error;
    return {};
  });
  if (renew || (previous && previous.ip !== ip)) {
    const temp = await mkdtemp(join(dir, '.wifi-'));
    try {
      if (renew) {
        await privateFile(join(dir, 'ca.key'));
        const ext = join(temp, 'server.ext');
        const baseNames = ips ? [...ips.map(address => `IP:${address}`), 'DNS:localhost', `DNS:${localName}`].join(',')
          : loopback ? 'IP:127.0.0.1,IP:::1,DNS:localhost' : `IP:${ip},DNS:${localName}`;
        const names = domain ? `${baseNames},DNS:${domain}` : baseNames;
        await writeFile(ext, `basicConstraints=critical,CA:FALSE\nsubjectAltName=${names}\nextendedKeyUsage=serverAuth\nkeyUsage=critical,digitalSignature\n`, { mode: 0o600 });
        const openssl = async args => {
          try {
            return (await run('/usr/bin/openssl', args, { cwd: dir, timeout: 5000, env: { PATH: '/usr/bin:/bin', LC_ALL: 'C' } })).stdout;
          } catch { throw new Error('无法使用原 CA 签发内网证书，请检查 OpenSSL 和本机密钥'); }
        };
        const csr = join(temp, 'server.csr');
        await openssl(['req', '-new', '-key', 'server.key', '-passin', 'pass:', '-subj', `/CN=${ip}`, '-out', csr]);
        const pem = await openssl(['x509', '-req', '-in', csr, '-CA', 'ca.pem', '-CAkey', 'ca.key', '-passin', 'pass:',
          '-set_serial', `0x${randomBytes(16).toString('hex')}`, '-sha256', '-days', String(Math.min(365, daysLeft - 1)), '-extfile', ext]);
        identity = verify(Buffer.from(pem));
        await writeFile(join(temp, 'server.pem'), pem, { mode: 0o600 });
      }
      if (previous) await writeFile(join(temp, 'lan.json'), JSON.stringify({ ...previous, ip }) + '\n', { mode: 0o600 });
      // Both files are staged on the same filesystem. If interrupted between
      // renames the next reconciliation repairs just the stale address record.
      if (renew) await rename(join(temp, 'server.pem'), certPath);
      if (previous) await rename(join(temp, 'lan.json'), configPath);
    } finally {
      if (dirname(resolve(temp)) !== resolve(dir) || !temp.startsWith(join(dir, '.wifi-'))) throw new Error('无效的证书临时目录');
      await rm(temp, { recursive: true, force: true });
    }
  }
  return { ...identity, renewAt: identity.expires - renewBefore };
}

export function droidWifi(host = '::') {
  if (process.platform === 'linux' && existsSync('/run/droidspaces')) {
    if (host === '::') return { dualStack: true, current: interfaceSnapshot,
      identity: (ips, domain) => interfaceTls(ips, IDENTITY, domain), publish: publishWifiName, interval: 2000 };
    return { current, identity: (ip, domain) => wifiTls(ip, IDENTITY, domain),
      loopbackIdentity: loopbackTls, publish: publishWifiName, interval: 2000 };
  }
}
