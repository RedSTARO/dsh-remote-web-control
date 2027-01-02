import { createSocket } from 'node:dgram';
import { BlockList, isIPv4 } from 'node:net';
import { validateLanIp } from './lan-tls.mjs';

// Only the A record for this device. No browsing, service index, TXT records,
// discovery secrets or extra Web listener. TLS remains the identity check.
const GROUP = '224.0.0.251';
const PORT = 5353;
const TTL = 10;

function wireName(name) {
  if (!/^remotedsh-[0-9a-f]{12}\.local$/u.test(name)) throw new Error('Invalid Wi-Fi name');
  return Buffer.from(name.split('.').map(label => String.fromCharCode(label.length) + label).join('') + '\0');
}

// Android's one-shot resolver can send a regular DNS question from an
// ephemeral port. Echo its ID and question, unlike a multicast response.
// Also accept combined A/AAAA queries that repeat the name by pointer.
function question(data, expected) {
  if (data.length < 17 || data.length > 1500 || (data.readUInt16BE(2) & 0xfa00)) return;
  const count = data.readUInt16BE(4);
  if (!count || count > 8) return;
  let offset = 12;
  const matches = new Map();
  for (let i = 0; i < count; i++) {
    const start = offset;
    let name;
    if (data[offset] >= 0xc0) {
      if (offset + 2 > data.length) return;
      name = matches.get(data.readUInt16BE(offset) & 0x3fff);
      offset += 2;
    } else {
      while (offset < data.length && data[offset] !== 0) {
        const size = data[offset++];
        if (size > 63) return;
        offset += size;
      }
      offset++;
      if (offset - start === expected.length) {
        const candidate = data.subarray(start, offset);
        if (candidate.toString('latin1').toLowerCase() === expected.toString('latin1')) {
          name = candidate;
          matches.set(start, name);
        }
      }
    }
    if (offset + 4 > data.length) return;
    const type = data.readUInt16BE(offset), cls = data.readUInt16BE(offset + 2);
    offset += 4;
    if (name && (type === 1 || type === 255) && (cls & 0x7fff) === 1) {
      return { name, type, unicast: Boolean(cls & 0x8000) };
    }
  }
}

function answer(name, ip, ttl, legacy) {
  const header = Buffer.alloc(12);
  header.writeUInt16BE(0x8400, 2); // authoritative response
  header.writeUInt16BE(1, 6);
  const fields = Buffer.alloc(14);
  fields.writeUInt16BE(1, 0); // A
  fields.writeUInt16BE(legacy ? 1 : 0x8001, 2); // cache-flush on mDNS only
  fields.writeUInt32BE(ttl, 4);
  fields.writeUInt16BE(4, 8);
  fields.set(ip.split('.').map(Number), 10);
  if (!legacy) return Buffer.concat([header, name, fields]);
  header.writeUInt16BE(legacy.id, 0);
  header.writeUInt16BE(1, 4);
  return Buffer.concat([header, legacy.name, Buffer.from([0, legacy.type, 0, 1, 0xc0, 0x0c]), fields]);
}

export async function publishWifiName({ ip, prefix, localName, isCurrent }, makeSocket = createSocket) {
  validateLanIp(ip);
  // mDNS is link-local. This scope only governs UDP name replies, not Web access.
  if (!Number.isInteger(prefix) || prefix < 1 || prefix > 32) throw new Error('无效的 IPv4 前缀长度');
  const link = new BlockList();
  link.addSubnet(ip, prefix);
  const name = wireName(localName);
  const record = answer(name, ip, TTL);
  const socket = makeSocket({ type: 'udp4', reuseAddr: true });
  let active = false, closed = false, repeat, lastGroupReply = 0;
  function close() {
    if (closed) return;
    closed = true;
    active = false;
    clearTimeout(repeat);
    try { socket.close(); } catch { /* bind failed */ }
  }
  function send(packet, port = PORT, address = GROUP) {
    if (!active || !isCurrent()) return;
    try { socket.send(packet, port, address, error => { if (error) close(); }); }
    catch { close(); }
  }
  socket.on('error', close);
  socket.on('message', (data, peer) => {
    if (!active || !peer.port || !isIPv4(peer.address) || !link.check(peer.address)) return;
    const q = question(data, name);
    if (!q) return;
    if (peer.port !== PORT) {
      const packet = answer(name, ip, TTL, { ...q, id: data.readUInt16BE(0) });
      send(packet, peer.port, peer.address);
    } else if (q.unicast) send(record, PORT, peer.address);
    else if (Date.now() - lastGroupReply >= 1000) {
      lastGroupReply = Date.now();
      send(record);
    }
  });
  try {
    await new Promise((resolve, reject) => {
      socket.once('error', reject);
      // Winsock requires binding a local address before joining multicast.
      // Elsewhere keep other local mDNS daemons' unicast replies separate.
      socket.bind(PORT, process.platform === 'win32' ? '0.0.0.0' : GROUP, () => { socket.off('error', reject); resolve(); });
    });
    socket.addMembership(GROUP, ip);
    socket.setMulticastInterface(ip);
    socket.setMulticastTTL(255);
    socket.setTTL(255);
    socket.unref();
    active = true;
    send(record);
    repeat = setTimeout(() => send(record), 1000);
    repeat.unref();
    return { get active() { return active; }, close };
  } catch (error) { close(); throw error; }
}
