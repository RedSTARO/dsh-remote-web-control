import { createPrivateKey, X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { BlockList, isIPv4 } from 'node:net';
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

export function verifyLanTls(ip, cert, key, root, localName) {
  validateLanIp(ip);
  const leaf = new X509Certificate(cert);
  const ca = new X509Certificate(root);
  const now = Date.now();
  if (!ca.ca || !leaf.checkIP(ip) || !leaf.verify(ca.publicKey) || leaf.ca || !leaf.checkPrivateKey(createPrivateKey(key))
      || (localName && (localName !== wifiName(ca) || !leaf.checkHost(localName, { subject: 'never', wildcards: false })))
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
  return { ip, cert, key, caCertificate, ...(localName ? { localName } : {}), expires: Math.min(Date.parse(leaf.validTo), Date.parse(ca.validTo)) };
}
