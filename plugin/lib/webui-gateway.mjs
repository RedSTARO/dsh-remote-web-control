import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { BlockList, isIP } from 'node:net';
import { networkInterfaces } from 'node:os';
import { WebUiMux } from './webui-mux.mjs';
import { listRemoteDirectories } from './remote-directories.mjs';
import { CONTROL_PATH, ControlError, handleControl } from './control-route.mjs';

const LOGIN = (error = '') => `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>远程网页控制</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:16px system-ui;background:#0f1115;color:#e6e8ee}form{width:min(360px,86vw);display:grid;gap:14px;background:#171a21;padding:28px;border-radius:16px;border:1px solid #2a2f3a}h1{font-size:20px;margin:0}p{margin:0;color:#9aa1b2;font-size:14px}input,button{font:inherit;padding:10px 12px;border-radius:9px;border:1px solid #333a48;background:#0f1115;color:inherit}button{background:#3b6cf6;border-color:#3b6cf6;cursor:pointer}.err{color:#ff6b6b;font-size:13px}</style>
<h1>远程网页控制</h1><p>请输入远程访问口令。</p><form method="post" action="/__login"><input name="password" type="password" autofocus autocomplete="current-password" placeholder="访问口令" required>${error ? `<span class="err">${error}</span>` : ''}<button type="submit">进入</button></form></html>`;

const MAX_LOGIN_BODY = 4096;
const COOKIE = 'dsh_remote_web';
const SESSION_MS = 12 * 60 * 60 * 1000;
const DISCOVERY_HEADERS = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };

// These literal addresses are not reachable from another device as unicast routes.
const nonRemoteAddresses = new BlockList();
nonRemoteAddresses.addSubnet('0.0.0.0', 8);
nonRemoteAddresses.addSubnet('127.0.0.0', 8);
nonRemoteAddresses.addSubnet('169.254.0.0', 16);
nonRemoteAddresses.addSubnet('224.0.0.0', 4);
nonRemoteAddresses.addAddress('255.255.255.255');
nonRemoteAddresses.addAddress('::', 'ipv6');
nonRemoteAddresses.addAddress('::1', 'ipv6');
nonRemoteAddresses.addSubnet('fe80::', 10, 'ipv6');
nonRemoteAddresses.addSubnet('ff00::', 8, 'ipv6');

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
function parseOrigin(value) {
  try { const url = new URL(value); return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : undefined; } catch { return undefined; }
}
function httpUrl(host, port) { return `http://${host.includes(':') ? `[${host}]` : host}:${port}`; }
function remoteOrigin(value) {
  const origin = parseOrigin(value);
  if (!origin) return undefined;
  const host = new URL(origin).hostname.replace(/^\[|\]$/gu, '');
  const name = host.replace(/\.$/u, '');
  if (name === 'localhost' || name.endsWith('.localhost')) return undefined;
  const family = isIP(host);
  return family && nonRemoteAddresses.check(host, family === 4 ? 'ipv4' : 'ipv6') ? undefined : origin;
}

/** Password-gated reverse proxy for the current Host. The authenticated user is this Host's owner. */
export class WebUiGateway {
  #probeKey;
  constructor({ adapter, host, port, publicUrl, password, control, probeKey = randomBytes(32).toString('hex') }) {
    if (!isProbeKey(probeKey)) throw new TypeError('Invalid RemoteDSH probe key');
    this.adapter = adapter; this.host = host; this.port = port;
    this.control = control;
    this.publicUrl = publicUrl; this.publicOrigin = publicUrl ? parseOrigin(publicUrl) : undefined;
    this.password = password ?? randomBytes(9).toString('base64url');
    this.#probeKey = probeKey;
    this.sessions = new Map(); this.sockets = new Set(); this.tasks = new Set();
    this.mux = new WebUiMux({ adapter });
    this.server = createServer({ maxHeaderSize: 65536 }, (req, res) => {
      const task = this.handle(req, res).catch(error => {
        try { if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' }); res.end(String(error?.message ?? error)); } catch { res.destroy(); }
      });
      this.tasks.add(task); task.finally(() => this.tasks.delete(task));
    });
    this.server.on('connection', socket => {
      this.sockets.add(socket); socket.once('close', () => this.sockets.delete(socket));
      socket.on('error', () => socket.destroy());
    });
    this.server.on('clientError', (_error, socket) => socket.destroy());
    this.server.on('upgrade', (req, socket, head) => {
      socket.on('error', () => socket.destroy());
      try {
        if (new URL(req.url ?? '/', 'http://x').pathname !== '/api/remote.mux') return socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
        const session = this.getSession(req);
        if (!session) return socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
        if (!this.originAllowed(req)) return socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
        session.sockets.add(socket);
        socket.once('close', () => session.sockets.delete(socket));
        this.mux.handleUpgrade(req, socket, head, this.getPeer(session));
      } catch { socket.destroy(); }
    });
  }
  async listen() {
    await new Promise((resolve, reject) => {
      const fail = error => reject(error);
      this.server.once('error', fail);
      this.server.listen(this.port, this.host, () => { this.server.off('error', fail); resolve(); });
    });
    this.port = this.server.address().port;
    return this.urls();
  }
  urls() {
    const urls = [];
    const add = host => urls.push(httpUrl(host, this.port));
    if (this.publicUrl) urls.push(this.publicUrl);
    const wild4 = this.host === '0.0.0.0', wild6 = this.host === '::';
    // A wildcard IPv6 bind accepts IPv4 too unless the platform disables dual-stack.
    if (!wild4 && !wild6) add(this.host);
    if (wild4 || wild6) add('127.0.0.1');
    if (wild6) add('::1');
    if (wild4 || wild6) {
      for (const list of Object.values(networkInterfaces())) {
        for (const item of list ?? []) {
          if (item.internal) continue;
          if (item.family === 'IPv4') add(item.address);
          else if (item.family === 'IPv6' && !item.address.startsWith('fe80')) add(item.address);
        }
      }
    }
    return [...new Set(urls)];
  }
  connectionUrls(listInterfaces = networkInterfaces) {
    const urls = new Set();
    const add = value => { const origin = remoteOrigin(value); if (origin) urls.add(origin); };
    if (this.publicOrigin) add(this.publicOrigin);
    // Use the socket's normalized bind address; `::` is dual-stack by default.
    const boundHost = this.server.address()?.address ?? this.host;
    const wild4 = ['0.0.0.0', '::ffff:0.0.0.0', '::ffff:0:0'].includes(boundHost);
    const wild6 = boundHost === '::';
    if (!wild4 && !wild6) add(httpUrl(boundHost, this.port));
    else {
      for (const list of Object.values(listInterfaces())) {
        for (const item of list ?? []) {
          if (item.internal || item.address.includes('%')) continue;
          const family = isIP(item.address);
          if (family === 4 || (family === 6 && wild6)) add(httpUrl(item.address, this.port));
        }
      }
    }
    return [...urls];
  }
  get clients() { return this.sessions.size; }
  getSession(req) {
    const token = cookieToken(req.headers.cookie);
    const session = this.sessions.get(token);
    if (session && Date.now() >= session.expires) { this.revokeSession(token); return undefined; }
    return session;
  }
  // A forwarded event result over HTTP must use the Peer that received it over WebSocket.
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
    const parsed = parseOrigin(origin);
    if (parsed === undefined) return false;
    if (this.publicOrigin !== undefined && parsed === this.publicOrigin) return true;
    return parsed === `http://${req.headers.host ?? ''}` || parsed === `https://${req.headers.host ?? ''}`;
  }
  setCookie(req, res) {
    const token = secret();
    const timer = setTimeout(() => this.revokeSession(token), SESSION_MS);
    timer.unref();
    this.sessions.set(token, { expires: Date.now() + SESSION_MS, timer, sockets: new Set() });
    // Keep direct HTTP sign-in usable even when the same listener is behind a public HTTPS proxy.
    const secure = req.headers['x-forwarded-proto'] === 'https'
      || (this.publicOrigin?.startsWith('https:') && parseOrigin(`https://${req.headers.host ?? ''}`) === this.publicOrigin);
    res.setHeader('set-cookie', `${COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${String(SESSION_MS / 1000)}${secure ? '; Secure' : ''}`);
  }
  async handle(req, res) {
    const url = new URL(req.url ?? '/', 'http://remote.invalid');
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
      const provided = new URLSearchParams(body).get('password') ?? '';
      if (!timingSafeEqual(digest(provided), digest(this.password))) {
        res.writeHead(401, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        res.end(LOGIN('口令错误，请回到 Desktop 查看当前口令。')); return;
      }
      this.setCookie(req, res); res.writeHead(303, { location: '/', 'cache-control': 'no-store' }); res.end(); return;
    }
    if (url.pathname === '/__logout') {
      this.revokeSession(cookieToken(req.headers.cookie));
      res.writeHead(303, { location: '/__login', 'set-cookie': `${COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0` }); res.end(); return;
    }
    if (url.pathname === CONTROL_PATH && this.control) {
      const session = this.getSession(req);
      const admit = () => {
        if (!session || this.getSession(req) !== session) throw new ControlError(401, 'unauthorized');
        if (!this.originAllowed(req)) throw new ControlError(403, 'cross-origin');
      };
      // This route is not forwarded to the Host's local-only start/stop handler.
      return handleControl(req, res, body => this.control(body, admit), admit);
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
    if (url.pathname.startsWith('/api/')) return this.api(req, res, url, session);
    return this.resource(req, res, url, session);
  }
  async resource(req, res, url, session) {
    if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405, { allow: 'GET, HEAD' }); res.end(); return; }
    const request = new Request(new URL(url.pathname + url.search, 'http://remote.invalid'), { method: req.method, headers: this.forwardHeaders(req) });
    const response = await this.adapter.readResource(request, this.getPeer(session));
    this.copyHeaders(res, response);
    if (response.headers.get('content-type')?.includes('text/html')) res.setHeader('cache-control', 'no-store');
    res.writeHead(response.status);
    if (req.method === 'HEAD' || response.body === null) { res.end(); return; }
    await this.pipe(response.body, res);
  }
  async api(req, res, url, session) {
    const mode = this.adapter.requestBodyMode({ method: req.method, url });
    const init = { method: req.method, headers: this.forwardHeaders(req) };
    if (!['GET', 'HEAD'].includes(req.method)) {
      init.body = mode === 'streaming' ? Readable.toWeb(req) : await this.readBody(req);
      if (mode === 'streaming') init.duplex = 'half';
    }
    // The login may have been revoked while a buffered request body was arriving.
    if (this.getSession(req) !== session) { res.writeHead(401); res.end('unauthorized'); return; }
    const request = new Request(new URL(url.pathname + url.search, 'http://remote.invalid'), init);
    const response = await this.adapter.fetch(request, this.getPeer(session));
    this.copyHeaders(res, response);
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
    this.revokeNow();
    await this.mux.close();
    await new Promise(resolve => this.server.close(() => resolve()));
    await Promise.allSettled([...this.tasks]);
  }
}
