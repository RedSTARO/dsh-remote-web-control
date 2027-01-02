import { randomBytes, X509Certificate } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { isIPv4 } from 'node:net';
import { homedir, networkInterfaces } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { checkPrivate, openssl } from './host-tls.mjs';
import { canonicalIp, isUnicast, validateLanIp, verifyInterfaceTls, verifyLanTls, verifyLoopbackTls, wifiName } from './lan-tls.mjs';
import { publishWifiName } from './wifi-name.mjs';
import { normalizeDomain } from './domain.mjs';

const DAY = 86_400_000;
const IDENTITY = join(homedir(), '.config', 'remotedsh-https');

// Discovery is deliberately narrower than the TLS socket. Never derive a
// certificate's address list from an adapter name or a client request.
const WIRELESS = /^(?:wlan|softap|swlan|ap|ap_br_wlan|ap_br_softap)\d+$/u;
const LAN = /^(?:wl[pxo][\da-z]+|en[\da-z]+|eth\d+|bridge\d+|(?:wlan|wi[-‐‑ ]?fi|ethernet|以太网|无线网络连接|本地连接|无线局域网)(?:[ *-]*\d+)?)$/iu;

export function wifiAddress(interfaces, state, name = 'wlan0') {
  if (state !== 'up' || !WIRELESS.test(name)) return;
  const addresses = (interfaces[name] ?? []).filter(a => (a.family === 'IPv4' || a.family === 4) && !a.internal);
  if (addresses.length !== 1) return;
  return lanAddress(addresses[0]);
}

function lanAddress({ address: ip, netmask, family, internal }) {
  if (internal || (family !== 'IPv4' && family !== 4)) return;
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
  if (process.platform !== 'linux' && process.platform !== 'android') return;
  if (!/^[a-z0-9_-]+$/iu.test(name)) return;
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
    if (!WIRELESS.test(name) && !LAN.test(name)) continue;
    const state = read(name, 'operstate');
    // Windows and macOS have no sysfs. os.networkInterfaces() already gives
    // assigned addresses; only reject a link when a down state is known.
    if (state && state !== 'up' && !(state === 'unknown' && read(name, 'carrier') === '1')) continue;
    const index = read(name, 'ifindex');
    const link = index ? `${index}:${read(name, 'carrier_changes') ?? ''}` : undefined;
    for (const row of rows) {
      const address = lanAddress(row);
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

// Only renew the leaf. In particular a missing signing key must never cause
// the plugin to generate a new root or replace a client's trust anchor.
export async function wifiTls(ip, dir = IDENTITY, domain = '') {
  validateLanIp(ip);
  return hostTls(ip, dir, undefined, normalizeDomain(domain));
}

export async function loopbackTls(dir = IDENTITY) {
  return hostTls('127.0.0.1', dir);
}

export async function interfaceTls(ips, dir = IDENTITY, domain = '') {
  if (!ips.includes('127.0.0.1') || !ips.includes('::1') || ips.some(ip => !isUnicast(ip) || ip !== canonicalIp(ip))) {
    throw new Error('无效的本机网卡地址');
  }
  return hostTls('localhost', dir, [...new Set(ips)].sort(), normalizeDomain(domain));
}

async function hostTls(ip, dir, ips, domain = '') {
  const loopback = ip === '127.0.0.1';
  const canSign = existsSync(join(dir, 'ca.key'));
  await checkPrivate(dir, canSign ? ['server.key', 'ca.key'] : ['server.key']);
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
        if (!canSign) throw new Error('缺少原 CA 签名密钥，无法更新 HTTPS 证书');
        const ext = join(temp, 'server.ext');
        const baseNames = ips ? [...ips.map(address => `IP:${address}`), 'DNS:localhost', `DNS:${localName}`].join(',')
          : loopback ? 'IP:127.0.0.1,IP:::1,DNS:localhost' : `IP:${ip},DNS:${localName}`;
        const names = domain ? `${baseNames},DNS:${domain}` : baseNames;
        await writeFile(ext, `basicConstraints=critical,CA:FALSE\nsubjectAltName=${names}\nextendedKeyUsage=serverAuth\nkeyUsage=critical,digitalSignature\n`, { mode: 0o600 });
        const csr = join(temp, 'server.csr');
        await openssl(dir, ['req', '-new', '-key', 'server.key', '-passin', 'pass:', '-subj', `/CN=${ip}`, '-out', relative(dir, csr)]);
        const pem = await openssl(dir, ['x509', '-req', '-in', relative(dir, csr), '-CA', 'ca.pem', '-CAkey', 'ca.key', '-passin', 'pass:',
          '-set_serial', `0x${randomBytes(16).toString('hex')}`, '-sha256', '-days', String(Math.min(365, daysLeft - 1)), '-extfile', relative(dir, ext)]);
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

export function networkPolicy(host = '::') {
  if (host === '::' || host === '0.0.0.0') return { dualStack: true, current: interfaceSnapshot,
    identity: (ips, domain) => interfaceTls(ips, IDENTITY, domain), publish: publishWifiName, interval: 2000 };
  // Retain explicit non-wildcard deployments, including the legacy Android
  // single-link mode. The default policy above is identical on every host.
  if (process.platform === 'linux' && existsSync('/run/droidspaces')) {
    return { current, identity: (ip, domain) => wifiTls(ip, IDENTITY, domain),
      loopbackIdentity: loopbackTls, publish: publishWifiName, interval: 2000 };
  }
}
