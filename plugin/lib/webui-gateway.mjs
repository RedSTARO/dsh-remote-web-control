import { createServer } from 'node:https';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createHash, createHmac, randomBytes, timingSafeEqual, X509Certificate } from 'node:crypto';
import { canonicalIp, isLoopback, loadLanTls } from './lan-tls.mjs';
import { normalizeDomain } from './domain.mjs';
import { sameWifi } from './wifi.mjs';
import { WebUiMux } from './webui-mux.mjs';
import { listRemoteDirectories } from './remote-directories.mjs';
import { CONTROL_PATH, ControlError, handleControl } from './control-route.mjs';

// The signed-out document cannot load DSH assets. Mirror its light/dark neutrals
// here without loading any scripts, stylesheets or other resources before login.
const LOGIN = (error = '') => `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>远程网页控制</title>
<style>
:root{color-scheme:light dark;--page:rgb(245 246 247);--card:rgb(255 255 255);--field:var(--card);
  --ink:rgb(15 17 21);--on-primary:var(--card);--hover:rgb(67 69 74);--border:rgb(0 0 0 / 16%);
  --focus:rgb(65 118 230);--error:rgb(236 19 19)}
@media(prefers-color-scheme:dark){:root{--page:rgb(21 21 23);--card:rgb(44 44 46);--field:rgb(53 54 56);
  --ink:rgb(249 250 251);--on-primary:rgb(15 17 21);--hover:rgb(235 238 242);--border:rgb(255 255 255 / 20%);
  --focus:rgb(122 170 255);--error:rgb(242 90 90)}}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-items:center;padding-block:16px;
  font:14px/22px -apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;background:var(--page);color:var(--ink)}
form{width:min(380px,calc(100vw - 32px));min-width:0;display:grid;gap:6px;padding:24px;border-radius:20px;
  border:.5px solid var(--border);background:var(--card)}
h1{font-size:18px;line-height:28px;font-weight:500;margin:0 0 14px}
label{font-size:13px;line-height:20px;font-weight:500}
input,button{font:inherit;min-width:0;width:100%;min-height:36px;padding:0 12px;border-radius:12px;
  border:.5px solid var(--border);background:var(--field);color:inherit}
input:focus{border-color:var(--focus)}input[aria-invalid]{border-color:var(--error)}
button{margin-top:14px;border:1px solid transparent;background:var(--ink);color:var(--on-primary);cursor:pointer}
@media(hover:hover){button:hover{background:var(--hover)}}button:active{background:var(--hover)}
:focus-visible{outline:2px solid var(--focus);outline-offset:2px}
.err{color:var(--error);color:color-mix(in srgb,var(--error) 90%,var(--ink));font-size:13px;line-height:20px}
@media(pointer:coarse){input,button{min-height:44px}input{font-size:16px}}</style>
<form method="post" action="/__login"><h1>远程网页控制</h1><label for="passphrase">远程访问口令</label>
<input id="passphrase" name="password" type="password" autofocus autocomplete="current-password" required${error ? ' aria-invalid="true" aria-describedby="problem"' : ''}>
${error ? `<span class="err" id="problem" role="alert">${error}</span>` : ''}<button type="submit">进入</button></form></html>`;

const MAX_LOGIN_BODY = 4096;
const COOKIE = '__Host-dsh_remote_web';
const SESSION_MS = 12 * 60 * 60 * 1000;
const DISCOVERY_HEADERS = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };

function authority(ip, port) { return `${ip.includes(':') ? `[${ip}]` : ip}:${port}`; }

function verifyDomain(domain, tls) {
  if (domain && !new X509Certificate(tls.cert).checkHost(domain, { subject: 'never', wildcards: false })) {
    throw new Error('直连域名与 HTTPS 证书不匹配，请先为该域名签发证书');
  }
}

function localRequest(req) {
  return isLoopback(canonicalIp(req.socket.localAddress)) && isLoopback(canonicalIp(req.socket.remoteAddress));
}

export const LAN_PORT = 3081;
export function validateListenerPort(host, port, tls) {
  if (port === LAN_PORT) return;
  // Only an injected loopback fixture can use temporary ports. loadLanTls rejects loopback.
  if (host === '127.0.0.1' && tls?.ip === host && Number.isInteger(port) && port >= 0 && port <= 65535) return;
  throw new Error(`内网 HTTPS 和 WSS 端口固定为 ${LAN_PORT}`);
}

export function isProbeKey(value) { return typeof value === 'string' && /^[0-9a-f]{64}$/u.test(value); }
function digest(value) { return createHash('sha256').update(String(value)).digest(); }
function secret() { return randomBytes(32).toString('base64url'); }
function cookieToken(header) {
  for (const part of (header ?? '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && COOKIE === part.slice(0, at).trim()) return part.slice(at + 1).trim();
  }
  return undefined;
}
/** HTTPS adapter for the current Host. The authenticated user is this Host's owner. */
export class WebUiGateway {
  #probeKey;
  constructor({ adapter, host, port, domain = '', publicUrl, password, control, probeKey = randomBytes(32).toString('hex'), tls = loadLanTls(), isCurrent, publish, interfaces }) {
    if (!isProbeKey(probeKey)) throw new TypeError('Invalid RemoteDSH probe key');
    // The host policy supplies a verified multi-address identity. An old
    // wildcard setting by itself must not widen a fixed-address deployment.
    this.dualStack = tls.dualStack === true;
    if (this.dualStack ? host !== '::' || !interfaces || !isCurrent || !tls.localName : !['0.0.0.0', '::', tls.ip].includes(host)) {
      throw new Error('监听地址与内网 HTTPS 证书不匹配');
    }
    validateListenerPort(host, port, tls);
    this.adapter = adapter; this.host = this.dualStack ? '::' : tls.ip; this.port = port;
    this.caCertificate = tls.caCertificate;
    this.loopback = tls.loopback === true;
    this.domain = normalizeDomain(domain);
    if (this.loopback && (host !== '127.0.0.1' || tls.ip !== host || tls.localName || this.domain || publicUrl || publish)) {
      throw new Error('本机入口只能绑定回环地址');
    }
    if (!this.dualStack) verifyDomain(this.domain, tls);
    if (tls.localName && isCurrent) {
      if (!/^remotedsh-[0-9a-f]{12}\.local$/u.test(tls.localName)
          || !new X509Certificate(tls.cert).checkHost(tls.localName, { subject: 'never', wildcards: false })) {
        throw new Error('Wi-Fi 名称与 HTTPS 证书不匹配');
      }
      if (this.dualStack) {
        this.isCurrent = isCurrent;
        this.publications = new Map();
        this.setInterfaces(interfaces, tls);
      } else this.wifi = { ip: tls.ip, prefix: tls.prefix, localName: tls.localName, isCurrent };
      this.publish = publish;
    }
    this.control = control;
    this.publicUrl = publicUrl;
    this.publicOrigin = publicUrl ? new URL(publicUrl).origin : undefined;
    if (this.publicOrigin && !this.publicOrigin.startsWith('https://')) throw new Error('公网入口必须使用 HTTPS');
    this.password = password ?? randomBytes(9).toString('base64url');
    this.#probeKey = probeKey;
    this.sessions = new Map(); this.sockets = new Set(); this.tasks = new Set();
    this.mux = new WebUiMux({ adapter });
    this.server = this.createListener(tls, isCurrent);
    // Both localhost address families share the same sessions and WebSockets.
    // A resolver can choose a different family on the next connection.
    if (this.loopback) this.server6 = this.createListener(tls, isCurrent);
  }
  createListener(tls, isCurrent) {
    const server = createServer({ cert: tls.cert, key: tls.key, minVersion: 'TLSv1.2', handshakeTimeout: 8000,
      maxHeaderSize: 65536 }, (req, res) => {
      if (!this.hostAllowed(req)) { res.writeHead(421); res.end(); return; }
      res.setHeader('permissions-policy', 'microphone=(self), camera=()');
      // An RPC may itself be waiting for HMR to unload this gateway. Drain the
      // transport, not the Host operation, once the response has disconnected.
      const controller = new AbortController();
      const closed = new Promise(resolve => res.once('close', () => {
        if (!res.writableEnded) controller.abort();
        resolve();
      }));
      const handled = this.handle(req, res, controller.signal).catch(error => {
        if (res.destroyed || this.closing) return;
        try { if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' }); res.end(String(error?.message ?? error)); } catch { res.destroy(); }
      });
      const task = Promise.race([handled, closed]);
      this.tasks.add(task); task.finally(() => this.tasks.delete(task));
    });
    server.prependListener('connection', socket => {
      // Reachable clients may sign in from any subnet. Only the local binding
      // must still be current; HTTPS and WSS keep their authentication checks.
      if (this.closing || (isCurrent && !isCurrent()) || (this.loopback && socket.remoteAddress !== '::1'
        && !socket.remoteAddress?.startsWith('127.'))) { socket.destroy(); return; }
      this.sockets.add(socket); socket.once('close', () => this.sockets.delete(socket));
      socket.on('error', () => socket.destroy());
    });
    server.on('clientError', (_error, socket) => socket.destroy());
    server.on('upgrade', (req, socket, head) => {
      socket.on('error', () => socket.destroy());
      try {
        if (!this.hostAllowed(req)) return socket.destroy();
        const target = new URL(req.url ?? '/', `https://${req.headers.host}`);
        if (target.host !== req.headers.host || target.protocol !== 'https:' || target.pathname !== '/api/remote.mux') return socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
        const session = this.getSession(req);
        if (!session) return socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
        if (!this.originAllowed(req)) return socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
        session.sockets.add(socket);
        socket.once('close', () => session.sockets.delete(socket));
        this.mux.handleUpgrade(req, socket, head, this.getPeer(session));
      } catch { socket.destroy(); }
    });
    return server;
  }
  bind(server, host) {
    return new Promise((resolve, reject) => {
      server.once('error', reject);
      // Node propagates the context of listen() to HTTPS and upgraded sockets,
      // including listeners recreated on auto-start, retry or a Wi-Fi change.
      const bind = () => server.listen({ port: this.port, host, ipv6Only: false }, () => { server.off('error', reject); resolve(); });
      if (this.adapter.registerListener) this.adapter.registerListener(bind);
      else bind();
    });
  }
  async listen() {
    try {
      await this.bind(this.server, this.host);
    } catch (error) {
      // No IPv6 support on this host. Keep HTTPS on the same port and cover
      // every IPv4 interface. Never mask a port collision or permission error.
      if (!this.dualStack || !['EAFNOSUPPORT', 'EADDRNOTAVAIL', 'EPROTONOSUPPORT'].includes(error.code)) throw error;
      this.host = '0.0.0.0';
      await this.bind(this.server, this.host);
    }
    this.port = this.server.address().port;
    if (this.server6) {
      try { await this.bind(this.server6, '::1'); }
      catch (error) {
        // IPv6 can be disabled in the container. Never widen the bind to ::.
        if (!['EAFNOSUPPORT', 'EADDRNOTAVAIL', 'EPROTONOSUPPORT'].includes(error.code)) throw error;
        this.server6 = undefined;
      }
    }
    await this.refreshPublication();
    return this.urls();
  }
  async refreshPublication() {
    if (this.dualStack) {
      if (!this.publish || this.closing) return;
      for (const link of this.wifiLinks) {
        const entry = this.publications.get(link.ip);
        if (entry?.publication?.active || Date.now() < (entry?.retryAt ?? 0)) continue;
        const next = { localName: this.localName, retryAt: Date.now() + 15_000 };
        this.publications.set(link.ip, next);
        const isCurrent = () => !this.closing && this.isCurrent() && this.publications.get(link.ip) === next;
        try {
          const publication = await this.publish({ ...link, localName: this.localName, isCurrent });
          if (isCurrent()) next.publication = publication;
          else publication.close();
        } catch { /* Retry only this interface. IP access is independent of mDNS. */ }
      }
      return;
    }
    if (!this.publish || this.closing || this.publication?.active || Date.now() < (this.retryNameAt ?? 0) || !this.wifi.isCurrent()) return;
    this.retryNameAt = Date.now() + 15_000;
    try {
      const publication = await this.publish(this.wifi);
      if (this.closing || !this.wifi.isCurrent()) publication.close();
      else this.publication = publication;
    }
    catch { /* Wi-Fi may forbid multicast. Keep serving the certified IP and retry independently. */ }
  }
  // A new certificate is installed for future handshakes without replacing
  // the listening socket or interrupting unrelated HTTPS/WSS sessions.
  setInterfaces(snapshot, tls) {
    if (tls) {
      if (!tls.dualStack || !tls.localName || !tls.ips.includes('127.0.0.1') || !tls.ips.includes('::1')) {
        throw new Error('缺少双栈 HTTPS 证书');
      }
      verifyDomain(this.domain, tls);
      if (this.server) {
        this.server.setSecureContext({ cert: tls.cert, key: tls.key, minVersion: 'TLSv1.2' });
        if (this.caCertificate.fingerprint256 !== tls.caCertificate.fingerprint256) this.revokeNow();
      }
      this.caCertificate = tls.caCertificate;
      this.certifiedIps = new Set(tls.ips);
      this.localName = tls.localName;
      this.expires = tls.expires;
    }
    const allowed = new Set(snapshot.ips.filter(ip => this.certifiedIps.has(ip)));
    const links = snapshot.links.filter(link => allowed.has(link.ip));
    const retired = new Set([...(this.allowedIps ?? [])].filter(ip => !allowed.has(ip)));
    for (const old of this.wifiLinks ?? []) {
      if (!links.some(link => sameWifi(old, link))) retired.add(old.ip);
    }
    this.allowedIps = allowed;
    this.wifiLinks = links;
    for (const [ip, entry] of this.publications) {
      if (retired.has(ip) || (tls && entry.localName !== this.localName)) {
        this.publications.delete(ip);
        entry.publication?.close();
      }
    }
    if (!retired.size) return;
    for (const [token, session] of this.sessions) if (retired.has(session.ip)) this.revokeSession(token);
    for (const socket of this.sockets) if (retired.has(canonicalIp(socket.localAddress))) socket.destroy();
  }
  get origin() { return `https://${authority(this.dualStack ? this.wifiLinks[0]?.ip ?? '127.0.0.1' : this.host, this.port)}`; }
  get wifiUrl() {
    if (this.dualStack) return this.wifiLinks.some(link => this.publications.get(link.ip)?.publication?.active)
      ? `https://${this.localName}:${this.port}` : undefined;
    return this.publication?.active ? `https://${this.wifi.localName}:${this.port}` : undefined;
  }
  get wifiNameUnavailable() {
    if (this.dualStack) return this.wifiLinks.some(link => !this.publications.get(link.ip)?.publication?.active);
    return Boolean(this.wifi && !this.wifiUrl);
  }
  get shareLinks() {
    return this.wifiLinks.map(({ ip, name, prefix }) => ({ ip, name, prefix, url: `https://${ip}:${this.port}` }));
  }
  // Extra addresses are visible on the host, not advertised via mDNS or the
  // remote discovery API. A link-local IPv6 URL would require a client zone ID.
  get otherAddresses() {
    const listed = new Set(this.wifiLinks.map(link => link.ip));
    return [...this.allowedIps].filter(ip => !listed.has(ip) && !isLoopback(ip) && !/^fe[89ab][\da-f]:/u.test(ip)
      && (this.host !== '0.0.0.0' || !ip.includes(':'))).map(ip => `https://${authority(ip, this.port)}`);
  }
  urls() {
    const addresses = this.dualStack ? this.connectionUrls() : [this.wifiUrl, this.origin];
    const direct = this.domain && `https://${this.domain}:${this.port}`;
    return [...new Set([this.publicUrl, direct, ...addresses].filter(Boolean))];
  }
  connectionUrls() {
    if (this.dualStack) return [this.wifiUrl, ...this.shareLinks.map(link => link.url)].filter(Boolean);
    return this.host.startsWith('127.') ? [] : [this.wifiUrl, this.origin].filter(Boolean);
  }
  hostAllowed(req) {
    const host = req.headers.host;
    const direct = Boolean(this.domain) && host === `${this.domain}:${this.port}`;
    if (this.dualStack) {
      const ip = canonicalIp(req.socket.localAddress);
      if (!req.socket.encrypted || !this.allowedIps.has(ip) || Date.now() >= this.expires) return false;
      if (isLoopback(ip)) return localRequest(req) && (direct || host === authority(ip, this.port) || host === `localhost:${this.port}`);
      return direct || host === authority(ip, this.port) || (host === `${this.localName}:${this.port}` && this.wifiLinks.some(link => link.ip === ip));
    }
    return req.socket.encrypted === true && (direct || host === `${this.host}:${this.port}`
      || (this.loopback && (host === `localhost:${this.port}` || host === `[::1]:${this.port}`))
      || Boolean(this.wifi && host === `${this.wifi.localName}:${this.port}`));
  }
  get clients() { return this.sessions.size; }
  getSession(req) {
    const token = cookieToken(req.headers.cookie);
    const session = this.sessions.get(token);
    if (!session || session.host !== req.headers.host) return undefined;
    if (Date.now() >= session.expires) { this.revokeSession(token); return undefined; }
    return session;
  }
  // A result over HTTPS must use the Peer that received the event over WSS.
  getPeer(session) { return session.peer ??= this.adapter.createPeer(); }
  revokeSession(token) {
    const session = this.sessions.get(token);
    if (!session) return;
    this.sessions.delete(token);
    clearTimeout(session.timer);
    for (const socket of session.sockets) socket.destroy();
    if (session.peer) {
      const task = this.adapter.releasePeer(session.peer).catch(error => console.error('[remote-web-control] Peer release failed:', error));
      this.tasks.add(task); task.finally(() => this.tasks.delete(task));
    }
  }
  originAllowed(req) {
    const origin = req.headers.origin;
    if (origin === undefined) return true;
    if (origin === `https://${req.headers.host}`) return true;
    if (origin !== this.publicOrigin) return false;
    if (this.dualStack) return this.wifiLinks.some(link => req.headers.host === authority(link.ip, this.port));
    return req.headers.host === `${this.host}:${this.port}`;
  }
  setCookie(req, res) {
    const token = secret();
    const timer = setTimeout(() => this.revokeSession(token), SESSION_MS);
    timer.unref();
    this.sessions.set(token, { host: req.headers.host, ip: canonicalIp(req.socket.localAddress), expires: Date.now() + SESSION_MS, timer, sockets: new Set() });
    res.setHeader('set-cookie', `${COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Secure; Max-Age=${String(SESSION_MS / 1000)}`);
  }
  async handle(req, res, signal) {
    const origin = `https://${req.headers.host}`;
    const url = new URL(req.url ?? '/', origin);
    if (url.origin !== origin) { res.writeHead(421); res.end(); return; }
    if (url.pathname === '/__remote-dsh/probe') {
      if (req.method !== 'HEAD') { res.writeHead(405, { ...DISCOVERY_HEADERS, allow: 'HEAD' }); res.end(); return; }
      const nonce = req.headers['x-remotedsh-nonce'];
      if (typeof nonce !== 'string' || !/^[0-9a-f]{32}$/u.test(nonce)) { res.writeHead(400, DISCOVERY_HEADERS); res.end(); return; }
      const proof = createHmac('sha256', Buffer.from(this.#probeKey, 'ascii')).update(`remotedsh-probe-v1:${nonce}`, 'ascii').digest('hex');
      res.writeHead(204, { ...DISCOVERY_HEADERS, 'x-remotedsh-proof': proof }); res.end(); return;
    }
    if (url.pathname === '/__remote-dsh/connections') {
      if (req.method !== 'GET') { res.writeHead(405, { ...DISCOVERY_HEADERS, allow: 'GET' }); res.end(); return; }
      // Never accept the legacy ?token= sign-in flow on this route.
      if (!this.getSession(req)) { res.writeHead(401, DISCOVERY_HEADERS); res.end(); return; }
      const manifest = { version: 1, probeKey: this.#probeKey, urls: this.connectionUrls() };
      res.writeHead(200, { ...DISCOVERY_HEADERS, 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(manifest)); return;
    }
    if (url.pathname === '/__login') {
      if (req.method === 'GET' || req.method === 'HEAD') {
        const loggedIn = Boolean(this.getSession(req));
        res.writeHead(loggedIn ? 303 : 200, loggedIn ? { location: '/' } : { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        res.end(req.method === 'HEAD' || loggedIn ? undefined : LOGIN()); return;
      }
      if (req.method !== 'POST') { res.writeHead(405); res.end(); return; }
      if (!this.originAllowed(req)) { res.writeHead(403); res.end('cross-origin'); return; }
      let body = '';
      try { for await (const chunk of req) { body += chunk; if (body.length > MAX_LOGIN_BODY) throw new Error('body-too-large'); } }
      catch { res.writeHead(413); res.end(); return; }
      if (this.closing || res.destroyed) return;
      const provided = new URLSearchParams(body).get('password') ?? '';
      if (!timingSafeEqual(digest(provided), digest(this.password))) {
        res.writeHead(401, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        res.end(LOGIN('口令错误，请核对主机设置的远程访问口令。')); return;
      }
      this.setCookie(req, res); res.writeHead(303, { location: '/', 'cache-control': 'no-store' }); res.end(); return;
    }
    if (url.pathname === '/__logout') {
      if (this.getSession(req)) this.revokeSession(cookieToken(req.headers.cookie));
      res.writeHead(303, { location: '/__login', 'set-cookie': `${COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Secure; Max-Age=0` }); res.end(); return;
    }
    if (url.pathname === CONTROL_PATH && this.control) {
      const session = this.getSession(req);
      const admit = () => {
        if (!session || this.getSession(req) !== session) throw new ControlError(401, 'unauthorized');
        if (!this.originAllowed(req)) throw new ControlError(403, 'cross-origin');
      };
      // This route is not forwarded to the Host's local-only start/stop handler.
      return handleControl(req, res, body => this.control(body, admit, this.dualStack && localRequest(req)), admit);
    }
    const session = this.getSession(req);
    if (!session) {
      // A link carrying the current password authenticates once, then the token leaves the address bar.
      const token = url.searchParams.get('token');
      if (token !== null && (req.method === 'GET' || req.method === 'HEAD') && timingSafeEqual(digest(token), digest(this.password))) {
        const rest = new URLSearchParams(url.searchParams); rest.delete('token');
        const query = rest.toString();
        this.setCookie(req, res);
        res.writeHead(303, { location: url.pathname + (query ? `?${query}` : ''), 'cache-control': 'no-store' }); res.end(); return;
      }
      if ((req.method === 'GET' || req.method === 'HEAD') && (url.pathname === '/' || url.pathname === '/index.html')) {
        res.writeHead(303, { location: '/__login', 'cache-control': 'no-store' }); res.end(); return;
      }
      res.writeHead(401, { 'content-type': 'text/plain; charset=utf-8' }); res.end('unauthorized'); return;
    }
    if (req.method === 'POST' && !this.originAllowed(req)) { res.writeHead(403); res.end('cross-origin'); return; }
    // A stale browser client must not open the Host's native dialog either.
    if (url.pathname === '/api/directoryPicker/pick') {
      res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
      res.end('Use the workspace directory browser instead of the host-native picker.'); return;
    }
    if (url.pathname === '/__remote-directories') {
      if (req.method !== 'GET') { res.writeHead(405, { allow: 'GET' }); res.end(); return; }
      const headers = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-type': 'application/json; charset=utf-8' };
      try {
        const directories = await listRemoteDirectories(url.searchParams.get('path') ?? undefined);
        res.writeHead(200, headers); res.end(JSON.stringify(directories));
      } catch {
        res.writeHead(400, headers); res.end(JSON.stringify({ error: 'Directory unavailable' }));
      }
      return;
    }
    if (url.pathname === '/plugins/events') return this.sse(req, res);
    return this.forward(req, res, url, session, signal);
  }
  async forward(req, res, url, session, signal) {
    const api = url.pathname.startsWith('/api/');
    const init = { method: req.method, headers: this.forwardHeaders(req), signal };
    if (!['GET', 'HEAD'].includes(req.method)) {
      if (!api) { res.writeHead(405, { allow: 'GET, HEAD' }); res.end(); return; }
      const mode = this.adapter.requestBodyMode({ method: req.method, url });
      init.body = mode === 'streaming' ? Readable.toWeb(req) : await this.readBody(req);
      if (mode === 'streaming') init.duplex = 'half';
    }
    // The login may have been revoked while a buffered request body was arriving.
    if (this.closing || res.destroyed) return;
    if (this.getSession(req) !== session) { res.writeHead(401); res.end('unauthorized'); return; }
    const request = new Request(url, init);
    const peer = this.getPeer(session);
    const response = await (api ? this.adapter.fetch(request, peer) : this.adapter.readResource(request, peer));
    if (this.closing || res.destroyed) { await response.body?.cancel(); return; }
    this.copyHeaders(res, response);
    if (!api && response.headers.get('content-type')?.includes('text/html')) res.setHeader('cache-control', 'no-store');
    res.writeHead(response.status);
    if (req.method === 'HEAD' || response.body === null) { res.end(); return; }
    await this.pipe(response.body, res);
  }
  sse(req, res) {
    if (req.method !== 'GET') { res.writeHead(405, { allow: 'GET' }); res.end(); return; }
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
    const send = value => { if (!res.destroyed) res.write(`data: ${JSON.stringify(value)}\n\n`); };
    const graph = () => send({ type: 'graph', graph: this.adapter.graph() });
    const offGraph = this.adapter.onGraphChanged(graph);
    const offRebuilt = this.adapter.onRebuilt((id, rev) => send({ type: 'rebuilt', id, rev }));
    const heartbeat = setInterval(() => { if (!res.destroyed) res.write(': ping\n\n'); }, 15000); heartbeat.unref();
    graph();
    res.once('close', () => { clearInterval(heartbeat); offGraph(); offRebuilt(); });
  }
  forwardHeaders(req) {
    const headers = {};
    for (const [name, value] of Object.entries(req.headers)) {
      if (value === undefined) continue;
      if (['host', 'cookie', 'connection', 'keep-alive', 'upgrade', 'proxy-connection', 'transfer-encoding', 'x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto'].includes(name)) continue;
      headers[name] = Array.isArray(value) ? value.join(', ') : value;
    }
    return headers;
  }
  copyHeaders(res, response) {
    for (const [name, value] of response.headers) {
      if (['set-cookie', 'connection', 'keep-alive', 'transfer-encoding'].includes(name)) continue;
      try { res.setHeader(name, value); } catch { /* Skip a header Node refuses for this response. */ }
    }
    res.setHeader('x-content-type-options', 'nosniff');
  }
  async readBody(req) {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    return Buffer.concat(chunks);
  }
  async pipe(body, res) {
    try { await pipeline(Readable.fromWeb(body), res); }
    catch { res.destroy(); }
  }
  revokeNow() { for (const token of this.sessions.keys()) this.revokeSession(token); this.mux.revokeNow(); for (const socket of [...this.sockets]) socket.destroy(); }
  async close() {
    this.closing = true;
    this.publication?.close();
    for (const entry of this.publications?.values() ?? []) entry.publication?.close();
    this.publications?.clear();
    const closed = Promise.all([this.server, this.server6].filter(Boolean).map(server => new Promise(resolve => server.close(() => resolve()))));
    this.revokeNow();
    await this.mux.close();
    await closed;
    await Promise.allSettled([...this.tasks]);
  }
}
