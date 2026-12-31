import { createPrivateKey, X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { BlockList, isIPv4, isIPv6, SocketAddress } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';

const privateIPs = new BlockList();
privateIPs.addSubnet('10.0.0.0', 8);
privateIPs.addSubnet('172.16.0.0', 12);
privateIPs.addSubnet('192.168.0.0', 16);

export function validateLanIp(ip) {
  if (!isIPv4(ip) || !privateIPs.check(ip)) throw new Error('需要指定私有局域网 IPv4 地址');
}

// Only host-side files select the identity. A remote settings request cannot
// supply a key, choose a file to read, or switch the endpoint back to HTTP.
export function loadLanTls(directory = join(homedir(), '.config', 'remotedsh-https')) {
  const read = file => readFileSync(join(directory, file));
  const { ip } = JSON.parse(read('lan.json'));
  validateLanIp(ip);
  return verifyLanTls(ip, read('server.pem'), read('server.key'), read('ca.pem'));
}

// The public root, unlike a DHCP lease or the leaf, is stable across renewals.
// This is a name, not authentication: clients still verify the full certificate.
function caId(ca) {
  return ca.fingerprint256.replaceAll(':', '').slice(0, 12).toLowerCase();
}

export function wifiName(ca) {
  return `remotedsh-${caId(ca)}.local`;
}

export function verifyLanTls(ip, cert, key, root, localName, domain = '') {
  validateLanIp(ip);
  const { leaf, ca, ...identity } = verifyLeaf(cert, key, root);
  const dns = { subject: 'never', wildcards: false };
  if (!leaf.checkIP(ip) || (localName && (localName !== wifiName(ca)
      || !leaf.checkHost(localName, dns) || leaf.subjectAltName.split(', ').length !== (domain ? 3 : 2)))
      || (domain && !leaf.checkHost(domain, dns))) {
    throw new Error('内网 HTTPS 证书与配置的地址不匹配');
  }
  return { ...identity, ip, ...(localName ? { localName } : {}) };
}

// Dual-stack sockets report an IPv4 destination as ::ffff:a.b.c.d. Zone IDs
// identify the interface, not the address encoded by an X.509 IP SAN.
export function canonicalIp(value) {
  if (isIPv4(value)) return value;
  if (typeof value !== 'string' || !isIPv6(value)) return;
  const ip = new SocketAddress({ family: 'ipv6', address: value.split('%')[0] }).address;
  return ip.startsWith('::ffff:') && isIPv4(ip.slice(7)) ? ip.slice(7) : ip;
}

export function isLoopback(ip) {
  return ip === '::1' || (isIPv4(ip) && ip.startsWith('127.'));
}

export function isUnicast(ip) {
  if (isIPv4(ip)) return !ip.startsWith('0.') && Number(ip.split('.')[0]) < 224;
  return isIPv6(ip) && ip !== '::' && !ip.startsWith('ff') && !ip.includes('%');
}

// Only a host-derived inventory may authorize the wildcard listener. In
// particular, never use a request Host, SNI or public URL to sign a name.
export function verifyInterfaceTls(ips, cert, key, root, domain = '') {
  const { leaf, ca, ...identity } = verifyLeaf(cert, key, root);
  const localName = wifiName(ca);
  const dns = { subject: 'never', wildcards: false };
  if (!ips.includes('127.0.0.1') || !ips.includes('::1')
      || !leaf.checkHost('localhost', dns) || !leaf.checkHost(localName, dns)
      || (domain && !leaf.checkHost(domain, dns))
      || ips.some(ip => !isUnicast(ip) || !leaf.checkIP(ip))
      || leaf.subjectAltName.split(', ').length !== ips.length + (domain ? 3 : 2)) {
    throw new Error('HTTPS 证书与当前网卡地址不匹配');
  }
  return { ...identity, dualStack: true, ips: [...ips], localName };
}

// A separate, host-selected identity. Never make loopback a valid LAN IP:
// LAN configuration, discovery, and mDNS must not offer it to other devices.
export function verifyLoopbackTls(cert, key, root) {
  const { leaf, ca, ...identity } = verifyLeaf(cert, key, root);
  if (!leaf.checkIP('127.0.0.1') || !leaf.checkIP('::1') || !leaf.checkHost('localhost', { subject: 'never', wildcards: false })) {
    throw new Error('本机 HTTPS 证书与回环地址不匹配');
  }
  return { ...identity, ip: '127.0.0.1', loopback: true };
}

function verifyLeaf(cert, key, root) {
  const leaf = new X509Certificate(cert);
  const ca = new X509Certificate(root);
  const now = Date.now();
  if (!ca.ca || !leaf.verify(ca.publicKey) || leaf.ca || !leaf.checkPrivateKey(createPrivateKey(key))
      || [leaf, ca].some(c => now < Date.parse(c.validFrom) || now >= Date.parse(c.validTo))) {
    throw new Error('内网 HTTPS 证书无效、已过期或与配置的地址不匹配');
  }
  // Export only this verified certificate's DER, never the PEM file (which may
  // contain additional blocks) or an identity read again after a rotation.
  const caCertificate = Object.freeze({
    filename: `RemoteDSH-${caId(ca)}-CA.cer`,
    fingerprint256: ca.fingerprint256,
    derBase64: ca.raw.toString('base64'),
  });
  return { leaf, ca, cert, key, caCertificate, expires: Math.min(Date.parse(leaf.validTo), Date.parse(ca.validTo)) };
}
