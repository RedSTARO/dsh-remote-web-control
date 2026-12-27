import { X509Certificate } from 'node:crypto';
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
  const cert = read('server.pem');
  const leaf = new X509Certificate(cert);
  const ca = new X509Certificate(read('ca.pem'));
  const now = Date.now();
  if (!ca.ca || !leaf.checkIP(ip) || !leaf.verify(ca.publicKey) || leaf.ca
      || [leaf, ca].some(c => now < Date.parse(c.validFrom) || now >= Date.parse(c.validTo))) {
    throw new Error('内网 HTTPS 证书无效、已过期或与配置的地址不匹配');
  }
  return { ip, cert, key: read('server.key') };
}

export function lanAccess(ip) {
  const allowed = new BlockList();
  allowed.addSubnet(ip, 24);
  return address => isIPv4(address) && allowed.check(address);
}
