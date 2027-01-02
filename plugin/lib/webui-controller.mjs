import { randomBytes } from 'node:crypto';
import { isIPv4 } from 'node:net';
import { isProbeKey, validateListenerPort, WebUiGateway } from './webui-gateway.mjs';
import { createPower } from './power.mjs';
import { ControlError } from './control-route.mjs';
import { sameWifi } from './wifi.mjs';
import { normalizeDomain, normalizePublicUrl } from './domain.mjs';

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

function settings(input, defaults, tls) {
  const host = String(input.host ?? defaults.host).trim().replace(/^\[|\]$/gu, '');
  if (host !== '::' && !isIPv4(host)) throw new Error('监听地址必须是证书对应的局域网 IPv4 地址');
  const { port = defaults.port } = input;
  validateListenerPort(host, port, tls);
  const turnOffDisplay = input.turnOffDisplay ?? defaults.turnOffDisplay ?? true;
  if (typeof turnOffDisplay !== 'boolean') throw new Error('关闭显示器设置必须是布尔值');
  const publicUrl = normalizePublicUrl(input.publicUrl ?? defaults.publicUrl ?? '');
  const domain = normalizeDomain(input.domain ?? defaults.domain);
  const note = input.note ?? defaults.note ?? '';
  if (typeof note !== 'string' || note.trim().length > 80 || /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\uFFFE\uFFFF]/u.test(note)) {
    throw new Error('备注最多 80 个字符，不含换行或控制符');
  }
  return { host, port, publicUrl, turnOffDisplay, domain, note: note.trim() };
}

function validatePassword(password) {
  if (typeof password !== 'string' || password.length < 12 || Buffer.byteLength(password) > 256 || !password.trim() || /[\r\n\0]/u.test(password)) {
    throw new Error('自定义口令至少需要 12 个字符，最多 256 字节，且不能全为空白或包含换行');
  }
}

/** Owns the listener and its persisted remote access grant. */
export class WebUiController {
  constructor({ adapter, config, credentials, power = createPower(), tls, wifi }) {
    this.adapter = adapter; this.config = { ...config }; this.credentials = credentials;
    this.tls = tls;
    this.wifi = wifi;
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
        const previous = record.payload;
        // Keep the existing password even if a legacy port blocks auto-start.
        this.saved = previous;
        // Old cleartext public links cannot be advertised by the TLS listener.
        this.config = settings(/^http:/i.test(previous.publicUrl) ? { ...previous, publicUrl: '' } : previous, this.config, this.tls);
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
  // A host-controlled policy, never a value selected by an incoming request.
  // Injected test identities and explicit fixed deployments keep fixed mode.
  get followWifi() { return Boolean(this.wifi && !this.tls); }
  get dualStack() { return this.followWifi && this.wifi.dualStack === true; }

  async reconcileInterfaces(session) {
    const isCurrent = () => !this.disposed && this.wifiSession === session;
    const active = this.gateway;
    if (active && (!active.server.listening || Date.now() >= active.expires)) {
      this.gateway = undefined;
      try { await active.close(); } finally { await this.power.stop(); }
    }
    const snapshot = this.wifi.current();
    const gateway = this.gateway;
    // Retire removed addresses immediately, even if refreshing the certificate
    // for an added address fails. Keep serving the remaining certified IPs.
    gateway?.setInterfaces(snapshot);
    const needsIdentity = !gateway || Date.now() >= this.renewAt || snapshot.ips.length !== gateway.certifiedIps.size
      || snapshot.ips.some(ip => !gateway.certifiedIps.has(ip));
    if (needsIdentity) {
      const tls = await this.wifi.identity(snapshot.ips, session.domain);
      if (!isCurrent()) return;
      const current = this.wifi.current();
      if (current.ips.length !== snapshot.ips.length || current.ips.some((ip, i) => ip !== snapshot.ips[i])) {
        gateway?.setInterfaces(current);
        if (!gateway) this.state = 'waiting';
        return;
      }
      if (gateway) gateway.setInterfaces(current, tls);
      else {
        const next = new WebUiGateway({
          adapter: this.adapter, ...session, host: '::', tls, interfaces: current, isCurrent, publish: this.wifi.publish,
          control: (body, admitRemote, local) => this.invoke(body, admitRemote, local),
        });
        try {
          await next.listen();
          if (!isCurrent()) { await next.close(); return; }
        } catch (error) {
          await next.close().catch(() => {});
          throw error;
        }
        this.gateway = next;
        this.activeTurnOffDisplay = session.turnOffDisplay;
        this.power.start({ turnOffDisplay: session.turnOffDisplay });
      }
      this.renewAt = tls.renewAt;
    }
    this.state = 'active'; this.error = undefined;
    await this.gateway.refreshPublication();
  }

  // The phone and DroidSpaces share lo. Its gateway has the same live grant
  // but its own cookies and sockets, so a LAN handoff cannot log the phone out.
  async reconcileLoopback(session) {
    if (!this.wifi.loopbackIdentity || this.disposed || this.wifiSession !== session) return;
    const local = this.loopback;
    if (local?.server.listening && Date.now() < this.loopbackRenewAt
        && (!this.gateway || local.caCertificate.fingerprint256 === this.gateway.caCertificate.fingerprint256)) return;
    if (Date.now() < this.loopbackRetryAt) return;
    this.loopback = undefined;
    let gateway;
    try {
      await local?.close();
      const tls = await this.wifi.loopbackIdentity();
      const isCurrent = () => !this.disposed && this.wifiSession === session;
      if (!isCurrent()) return;
      if (!tls.loopback || (this.gateway && tls.caCertificate.fingerprint256 !== this.gateway.caCertificate.fingerprint256)) {
        throw new Error('本机与内网入口的 CA 不一致');
      }
      gateway = new WebUiGateway({
        adapter: this.adapter, host: '127.0.0.1', port: session.port, tls, isCurrent,
        password: session.password, probeKey: session.probeKey,
        control: (body, admitRemote) => this.invoke(body, admitRemote, true),
      });
      await gateway.listen();
      if (!isCurrent()) { await gateway.close(); return; }
      this.loopback = gateway;
      this.loopbackRenewAt = tls.renewAt;
      this.loopbackError = undefined;
    } catch (error) {
      await gateway?.close().catch(() => {});
      this.loopbackError = `localhost HTTPS: ${error.message}`;
      this.loopbackRetryAt = Date.now() + (error.code === 'EADDRINUSE' ? this.wifi.interval : 30_000);
    }
  }

  async reconcileWifi() {
    const session = this.wifiSession;
    if (!session || this.disposed) return;
    clearTimeout(this.wifiTimer);
    let delay = this.wifi.interval;
    try {
      if (this.dualStack) return await this.reconcileInterfaces(session);
      const network = this.wifi.current();
      if (this.gateway?.server.listening && sameWifi(this.network, network) && Date.now() < this.renewAt) {
        await this.gateway.refreshPublication();
        return;
      }
      // Drop old clients, cookies and selection even on a mask-only change.
      // Do not keep listening on the old LAN if issuing a new certificate fails.
      const previous = this.gateway;
      this.gateway = undefined; this.network = undefined; this.error = undefined;
      this.state = 'waiting';
      if (previous) await previous.close();
      if (!network || this.disposed) return;
      const isCurrent = () => !this.disposed && this.wifiSession === session && sameWifi(network, this.wifi.current());
      if (!isCurrent()) return;
      const tls = await this.wifi.identity(network.ip, session.domain);
      if (!isCurrent()) return;
      const gateway = new WebUiGateway({
        adapter: this.adapter, ...session, host: network.ip, tls: { ...tls, prefix: network.prefix }, isCurrent, publish: this.wifi.publish,
        control: (body, admitRemote) => this.invoke(body, admitRemote),
      });
      try {
        await gateway.listen();
        if (!isCurrent()) { await gateway.close(); return; }
      } catch (error) {
        await gateway.close().catch(() => {});
        throw error;
      }
      this.gateway = gateway; this.network = network; this.renewAt = tls.renewAt;
      this.activeTurnOffDisplay = session.turnOffDisplay;
      this.state = 'active';
    } catch (error) {
      this.state = this.gateway?.server.listening ? 'active' : 'error';
      this.error = `${this.dualStack ? '[::]:3081' : 'Wi-Fi'} HTTPS: ${error.message}`;
      if (error.code !== 'EADDRINUSE' && error.code !== 'EADDRNOTAVAIL') delay = this.dualStack ? 5000 : 30_000;
    } finally {
      // Also run on an offline cold start and on a failed LAN bind. A local
      // failure is reported separately and must not disable a working LAN.
      if (!this.dualStack) await this.reconcileLoopback(session);
      if (!this.disposed && this.wifiSession === session) {
        this.wifiTimer = setTimeout(() => {
          void this.run(() => this.reconcileWifi());
        }, delay);
        this.wifiTimer.unref();
      }
    }
  }
  snapshot(password, showLocal = true) {
    const shared = this.dualStack && this.gateway?.server.listening ? this.gateway : undefined;
    const local = showLocal && this.loopback?.server.listening ? this.loopback : undefined;
    const primary = shared?.wifiLinks[0] ?? this.network;
    const loopbackUrl = showLocal && shared ? `https://127.0.0.1:${shared.port}` : local?.origin;
    const caCertificate = this.state === 'active' && this.gateway?.server.listening ? this.gateway.caCertificate : local?.caCertificate;
    return {
      state: local ? 'active' : this.state,
      ...(loopbackUrl ? { loopbackUrl } : {}),
      ...(showLocal && this.loopbackError ? { loopbackError: this.loopbackError } : {}),
      ...(caCertificate ? { caCertificate } : {}),
      ...(this.dualStack ? { dualStack: true, listenHost: shared?.host ?? '::', wifiLinks: shared?.shareLinks ?? [],
        ...(showLocal && shared ? { otherAddresses: shared.otherAddresses } : {}) } : {}),
      displayControl: process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'mac' : 'system',
      ...(this.followWifi ? { wifiAuto: true, wifiFollowing: Boolean(this.wifiSession), wifiPrefix: primary?.prefix,
        wifiInterface: primary?.name,
        wifiUrl: this.gateway?.wifiUrl, wifiNameUnavailable: this.gateway?.wifiNameUnavailable ?? false } : {}),
      host: this.dualStack ? primary?.ip ?? '' : this.gateway?.host ?? (this.followWifi ? '' : this.config.host),
      port: this.gateway?.port ?? this.config.port,
      publicUrl: this.gateway?.publicUrl ?? this.config.publicUrl,
      ...(this.gateway?.domain ? { domain: this.gateway.domain } : {}),
      turnOffDisplay: this.gateway ? this.activeTurnOffDisplay : this.config.turnOffDisplay !== false,
      // The form edits the next start, not the address/password in use now.
      settings: { host: this.config.host, port: this.config.port, publicUrl: this.config.publicUrl, turnOffDisplay: this.config.turnOffDisplay !== false,
        ...(this.config.domain ? { domain: this.config.domain } : {}), ...(this.config.note ? { note: this.config.note } : {}) },
      autoStart: this.saved?.autoStart === true,
      hasCustomPassword: Boolean(this.saved?.password),
      urls: this.gateway?.urls() ?? [],
      clients: (this.gateway?.clients ?? 0) + (this.loopback?.clients ?? 0),
      ...(this.error === undefined ? {} : { error: this.error }),
      ...(password === undefined ? {} : { password }),
    };
  }
  invoke(request, admitRemote, viaLoopback = false) {
    return this.run(async () => {
      // Check the session again here in case it expired or was revoked while queued.
      admitRemote?.();
      if (this.disposed || !request || typeof request !== 'object' || Array.isArray(request)) throw new Error('invalid-request');
      if (admitRemote && request.action !== 'status' && request.action !== 'save') throw new ControlError(403, 'host-only');
      // Only the local Host may authorize adding a DNS SAN to its private CA's leaf.
      if (admitRemote && Object.hasOwn(request, 'domain')) throw new ControlError(403, 'host-only');
      switch (request.action) {
        case 'status': return this.snapshot(undefined, !admitRemote || viaLoopback);
        case 'save': return this.save(request, !admitRemote || viaLoopback);
        case 'start': return this.start(request);
        case 'stop': return this.stop();
        default: throw new Error('invalid-action');
      }
    });
  }
  async save(request, showLocal) {
    const next = settings(request, this.config, this.tls);
    const { password: enteredPassword = '' } = request;
    const password = request.clearPassword === true ? '' : enteredPassword === '' ? this.saved?.password ?? '' : enteredPassword;
    if (password !== '') validatePassword(password);
    const autoStart = request.autoStart ?? (this.saved?.autoStart === true);
    if (typeof autoStart !== 'boolean') throw new Error('自动开启设置必须是布尔值');
    if (autoStart && !password) throw new Error('自动开启需要先设置自定义口令');
    const payload = { ...next, autoStart, password };
    await this.credentials.modifyRecord(ACCESS_KEY, async () => ({ kind: 'grant', payload }));
    this.saved = payload; this.config = next;
    if (!this.gateway && !this.wifiSession) { this.error = undefined; this.state = 'disabled'; }
    return this.snapshot(undefined, showLocal);
  }
  async start(request) {
    if (this.gateway || this.wifiSession) throw new Error('already-running');
    clearTimeout(this.retry);
    const next = settings(request, this.config, this.tls);
    const password = request.password || this.saved?.password;
    if (password !== undefined && password !== '') validatePassword(password);
    this.state = 'starting'; this.error = undefined;
    let gateway;
    try {
      const probeKey = await loadProbeKey(this.credentials);
      if (this.followWifi) {
        // Keep the live password (including a manual, one-time generated one)
        // across address changes. A saved edit applies only on the next start.
        const activePassword = password || randomBytes(18).toString('base64url');
        this.wifiSession = { ...next, password: activePassword, probeKey };
        if (!this.saved) this.config = next;
        await this.reconcileWifi();
        return this.snapshot(password ? undefined : activePassword);
      }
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
    clearTimeout(this.wifiTimer);
    this.wifiSession = undefined; this.network = undefined;
    const local = this.loopback;
    this.loopback = undefined; this.loopbackError = undefined; this.loopbackRetryAt = undefined;
    this.state = 'stopping';
    try {
      const powerStopped = this.power.stop();
      try { await Promise.all([this.gateway?.close(), local?.close()]); } finally { await powerStopped; }
    }
    catch (error) { this.state = 'error'; this.error = `停止失败：${error?.message ?? String(error)}`; throw error; }
    this.gateway = undefined; this.state = 'disabled'; this.error = undefined;
    return this.snapshot();
  }
  dispose() {
    this.disposed = true;
    clearTimeout(this.retry);
    clearTimeout(this.wifiTimer);
    void this.power.stop();
    return this.run(async () => { try { await this.stop(); } finally { await this.adapter.dispose(); } });
  }
}
