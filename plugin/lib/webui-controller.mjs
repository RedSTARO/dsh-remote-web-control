import { randomBytes } from 'node:crypto';
import { isIPv4 } from 'node:net';
import { isProbeKey, WebUiGateway } from './webui-gateway.mjs';
import { createWindowsPower } from './windows-power.mjs';
import { ControlError } from './control-route.mjs';

export const ACCESS_KEY = 'local-remote-web-control/access';
export const INSTANCE_KEY = 'local-remote-web-control/instance';

function recordedProbeKey(record) {
  const probeKey = record?.kind === 'grant' ? record.payload?.probeKey : undefined;
  return isProbeKey(probeKey) ? probeKey : undefined;
}

async function loadProbeKey(credentials) {
  const existing = recordedProbeKey(await credentials.readRecord(INSTANCE_KEY));
  if (existing) return existing;
  // Check again under the credential provider's write lock before creating the key.
  const record = await credentials.modifyRecord(INSTANCE_KEY, async current => {
    if (recordedProbeKey(current)) return undefined;
    return { kind: 'grant', payload: { probeKey: randomBytes(32).toString('hex') } };
  });
  const key = recordedProbeKey(record);
  if (!key) throw new Error('RemoteDSH probe key was not persisted');
  return key;
}

function settings(input, defaults) {
  const host = String(input.host ?? defaults.host).trim().replace(/^\[|\]$/gu, '');
  if (host !== '::' && !isIPv4(host)) throw new Error('监听地址必须是证书对应的局域网 IPv4 地址');
  const port = input.port ?? defaults.port;
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('端口必须是 0–65535 范围内的整数');
  const turnOffDisplay = input.turnOffDisplay ?? defaults.turnOffDisplay ?? true;
  if (typeof turnOffDisplay !== 'boolean') throw new Error('关闭显示器设置必须是布尔值');
  const publicUrl = (input.publicUrl ?? defaults.publicUrl).trim();
  if (publicUrl) {
    let url; try { url = new URL(publicUrl); } catch { throw new Error('publicUrl 必须是完整 URL'); }
    if (url.protocol !== 'https:' || url.pathname !== '/' || url.search || url.hash || url.username || url.password) throw new Error('publicUrl 必须是 HTTPS 根地址');
    return { host, port, publicUrl: url.origin, turnOffDisplay };
  }
  return { host, port, publicUrl, turnOffDisplay };
}

function validatePassword(password) {
  if (typeof password !== 'string' || password.length < 12 || Buffer.byteLength(password) > 256 || !password.trim() || /[\r\n\0]/u.test(password)) {
    throw new Error('自定义口令至少需要 12 个字符，最多 256 字节，且不能全为空白或包含换行');
  }
}

/** Owns the listener and its persisted remote access grant. */
export class WebUiController {
  constructor({ adapter, config, credentials, power = createWindowsPower(), tls }) {
    this.adapter = adapter; this.config = { ...config }; this.credentials = credentials;
    this.tls = tls;
    this.power = power;
    this.gateway = undefined; this.state = 'disabled'; this.error = undefined;
    this.queue = Promise.resolve(); this.disposed = false;
  }
  run(task) {
    const result = this.queue.then(task);
    this.queue = result.catch(() => {});
    return result;
  }
  initialize() {
    return this.run(async () => {
      try {
        const record = await this.credentials.readRecord(ACCESS_KEY);
        if (record?.kind !== 'grant') return;
        // Old cleartext public links cannot be advertised by the TLS listener.
        const previous = record.payload;
        this.config = settings(/^http:/i.test(previous.publicUrl) ? { ...previous, publicUrl: '' } : previous, this.config);
        this.saved = record.payload;
        if (this.saved.autoStart === true) {
          validatePassword(this.saved.password);
          await this.autoStart();
        }
      } catch (error) {
        this.state = 'error'; this.error = error.message;
      }
    });
  }
  async autoStart(handoffTries = 3) {
    if (this.disposed || this.gateway || !this.saved?.autoStart) return;
    try { await this.start({}); }
    catch (error) {
      // HMR can start the new gateway while the old listener is draining.
      // Retry briefly on the same port; never choose a second port. Wi-Fi
      // may also not have acquired the certified IP yet during a cold boot.
      const handoff = error.cause?.code === 'EADDRINUSE' && handoffTries > 0;
      if (this.disposed || (!handoff && error.cause?.code !== 'EADDRNOTAVAIL')) throw error;
      this.retry = setTimeout(() => {
        this.run(() => this.autoStart(handoff ? handoffTries - 1 : handoffTries)).catch(error => {
          this.state = 'error'; this.error = error.message;
        });
      }, handoff ? 1000 : 10000);
      this.retry.unref();
    }
  }
  snapshot(password) {
    return {
      state: this.state,
      host: this.gateway?.host ?? this.config.host,
      port: this.gateway?.port ?? this.config.port,
      publicUrl: this.gateway?.publicUrl ?? this.config.publicUrl,
      turnOffDisplay: this.gateway ? this.activeTurnOffDisplay : this.config.turnOffDisplay !== false,
      // The form edits the next start, not the address/password in use now.
      settings: { host: this.config.host, port: this.config.port, publicUrl: this.config.publicUrl, turnOffDisplay: this.config.turnOffDisplay !== false },
      autoStart: this.saved?.autoStart === true,
      hasCustomPassword: Boolean(this.saved?.password),
      urls: this.gateway?.urls() ?? [],
      clients: this.gateway?.clients ?? 0,
      ...(this.error === undefined ? {} : { error: this.error }),
      ...(password === undefined ? {} : { password }),
    };
  }
  invoke(request, admitRemote) {
    return this.run(async () => {
      // Check the session again here in case it expired or was revoked while queued.
      admitRemote?.();
      if (this.disposed || !request || typeof request !== 'object' || Array.isArray(request)) throw new Error('invalid-request');
      if (admitRemote && request.action !== 'status' && request.action !== 'save') throw new ControlError(403, 'host-only');
      switch (request.action) {
        case 'status': return this.snapshot();
        case 'save': return this.save(request);
        case 'start': return this.start(request);
        case 'stop': return this.stop();
        default: throw new Error('invalid-action');
      }
    });
  }
  async save(request) {
    const next = settings(request, this.config);
    const { password: enteredPassword = '' } = request;
    const password = request.clearPassword === true ? '' : enteredPassword === '' ? this.saved?.password ?? '' : enteredPassword;
    if (password !== '') validatePassword(password);
    const autoStart = request.autoStart ?? (this.saved?.autoStart === true);
    if (typeof autoStart !== 'boolean') throw new Error('自动开启设置必须是布尔值');
    if (autoStart && !password) throw new Error('自动开启需要先设置自定义口令');
    const payload = { ...next, autoStart, password };
    await this.credentials.modifyRecord(ACCESS_KEY, async () => ({ kind: 'grant', payload }));
    this.saved = payload; this.config = next;
    if (!this.gateway) { this.error = undefined; this.state = 'disabled'; }
    return this.snapshot();
  }
  async start(request) {
    if (this.gateway) throw new Error('already-running');
    clearTimeout(this.retry);
    const next = settings(request, this.config);
    const password = request.password || this.saved?.password;
    if (password !== undefined && password !== '') validatePassword(password);
    this.state = 'starting'; this.error = undefined;
    let gateway;
    try {
      const probeKey = await loadProbeKey(this.credentials);
      gateway = new WebUiGateway({ adapter: this.adapter, ...next, password: password || undefined, probeKey, tls: this.tls,
        control: (body, admitRemote) => this.invoke(body, admitRemote),
      });
      await gateway.listen();
    } catch (error) {
      try { await gateway?.close(); } catch { /* The listener never started. */ }
      this.state = 'error'; this.error = `监听 ${next.host}:${next.port} 失败：${error?.message ?? String(error)}`;
      throw new Error(this.error, { cause: error });
    }
    this.gateway = gateway; this.state = 'active';
    this.activeTurnOffDisplay = next.turnOffDisplay;
    if (!this.saved) this.config = next;
    if (!this.disposed) this.power.start({ turnOffDisplay: next.turnOffDisplay });
    return this.snapshot(password ? undefined : gateway.password);
  }
  async stop() {
    clearTimeout(this.retry);
    this.state = 'stopping';
    try {
      const powerStopped = this.power.stop();
      try { await this.gateway?.close(); } finally { await powerStopped; }
    }
    catch (error) { this.state = 'error'; this.error = `停止失败：${error?.message ?? String(error)}`; throw error; }
    this.gateway = undefined; this.state = 'disabled'; this.error = undefined;
    return this.snapshot();
  }
  dispose() {
    this.disposed = true;
    clearTimeout(this.retry);
    void this.power.stop();
    return this.run(async () => { try { await this.stop(); } finally { await this.adapter.dispose(); } });
  }
}
