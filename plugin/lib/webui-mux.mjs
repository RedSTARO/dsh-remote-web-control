import { WebSocketServer } from 'ws';

const PARTS_HEADER = 'x-remotedsh-mux-parts';
const PART_CHARS = 64 * 1024;

/** Same framing as the Host's /api/remote.mux, including the uplink half. */
export class WebUiMux {
  constructor({ adapter }) {
    this.adapter = adapter;
    this.server = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 * 1024, perMessageDeflate: false });
    this.server.on('headers', (headers, req) => {
      if (req.headers[PARTS_HEADER] === '1') headers.push('X-RemoteDSH-Mux-Parts: 1');
    });
    this.tasks = new Set();
    this.upgrades = new Set();
  }
  get clients() { return this.server.clients.size; }
  handleUpgrade(req, socket, head, peer) {
    this.server.handleUpgrade(req, socket, head, ws => {
      const streams = new Map();
      const parts = req.headers[PARTS_HEADER] === '1' ? [] : undefined;
      let partTimer;
      const opened = Date.now();
      let peak = 0, frames = 0, events = 'none', socketError = false;
      let writes = Promise.resolve(), dead = false;
      const send = text => { writes = writes.then(() => new Promise((resolve, reject) => {
        if (ws.readyState !== ws.OPEN) return resolve();
        frames++;
        peak = Math.max(peak, text.length);
        ws.send(text, error => { if (error) reject(error); else resolve(); });
      })).catch(() => undefined); return writes; };
      const json = (frame) => JSON.stringify(frame);
      const stop = () => {
        if (dead) return; dead = true;
        clearTimeout(partTimer);
        if (parts) parts.length = 0;
        for (const item of streams.values()) {
          // An open/next blocked behind HMR cannot settle until teardown returns.
          this.tasks.delete(item.task);
          item.inbox.fail(new Error('socket-closed'));
          item.control.abort(new Error('socket-closed'));
        }
        streams.clear();
      };
      this.upgrades.add(stop);
      ws.on('error', () => { socketError = true; stop(); });
      ws.once('close', code => {
        // Never log peer-supplied text, addresses, frame bodies or session IDs.
        if (code !== 1000 && !this.closing) {
          console.warn(`[remote-web-control] mux closed code=${code} ms=${Date.now() - opened} frames=${frames} peakChars=${peak} events=${events} socketError=${socketError}`);
        }
        stop(); this.upgrades.delete(stop);
      });
      ws.on('message', (data, binary) => {
        if (dead || ws.readyState !== ws.OPEN || binary) return;
        let message;
        let text = data.toString();
        // Authenticated Android sockets may split a single JSON envelope
        // across ordered WSS messages, avoiding OkHttp's send-queue ceiling.
        // Neither prefix can start a regular DSH object. Never dispatch pieces.
        if (parts && (text[0] === '+' || text[0] === '=')) {
          if (text.length < 2 || text.length > PART_CHARS + 1 || (text[0] === '=' && !parts.length)) {
            ws.close(1008, 'invalid-part'); return;
          }
          parts.push(text.slice(1));
          if (text[0] === '+') {
            // Bound idle retention, not the length or transfer time of a live message.
            if (partTimer) partTimer.refresh();
            else partTimer = setTimeout(() => { parts.length = 0; ws.close(1008, 'unfinished-frame'); }, 90_000).unref();
            return;
          }
          clearTimeout(partTimer);
          partTimer = undefined;
          text = parts.join('');
          parts.length = 0;
        } else if (parts?.length) {
          ws.close(1008, 'interleaved-frame'); return;
        }
        try { message = JSON.parse(text); } catch { ws.close(1008, 'invalid-frame'); return; }
        if (!message || typeof message !== 'object' || typeof message.streamId !== 'string') { ws.close(1008, 'invalid-frame'); return; }
        if (message.type === 'open') {
          if (streams.has(message.streamId) || typeof message.endpoint !== 'string' || message.endpoint.length === 0) { ws.close(1008, 'invalid-frame'); return; }
          const control = new AbortController(), inbox = new Inbox();
          const eventStream = message.endpoint === '$events';
          if (eventStream) events = 'opening';
          const item = { control, inbox, eventStream }; streams.set(message.streamId, item);
          // Track only live streams. A long-running Host must not retain one
          // Promise for every completed subscription until the next restart.
          const task = (async () => {
            try {
              const iterable = await this.adapter.openStream(message.endpoint, message.payload, inbox, peer, control.signal);
              if (dead) {
                const iterator = iterable[Symbol.asyncIterator]?.() ?? iterable[Symbol.iterator]();
                await iterator.return?.();
                return;
              }
              for await (const value of iterable) {
                if (dead) break;
                if (eventStream) events = 'active';
                await send(value === undefined ? json({ type: 'item', streamId: message.streamId }) : json({ type: 'item', streamId: message.streamId, value }));
              }
              if (eventStream && !control.signal.aborted) events = 'ended';
              if (!dead) await send(json({ type: 'end', streamId: message.streamId }));
            } catch (error) {
              if (!dead) {
                if (eventStream && !control.signal.aborted) events = 'error';
                let failure = { code: 'unknown', message: 'Remote operation failed', details: {} };
                try { failure = this.adapter.failure(error); } catch { /* Keep the generic failure frame. */ }
                await send(json({ type: 'error', streamId: message.streamId, error: failure }));
              }
            } finally { streams.delete(message.streamId); }
          })();
          item.task = task;
          if (!dead) this.tasks.add(task);
          const settled = () => this.tasks.delete(task);
          void task.then(settled, settled);
          return;
        }
        if (message.type === 'item') { streams.get(message.streamId)?.inbox.push(message.value); return; }
        if (message.type === 'end') { streams.get(message.streamId)?.inbox.end(); return; }
        if (message.type === 'cancel') {
          const item = streams.get(message.streamId);
          if (item?.eventStream) events = 'cancelled';
          if (item) { item.inbox.fail(new Error('cancelled')); item.control.abort(new Error('cancelled')); }
          return;
        }
        ws.close(1008, 'invalid-frame');
      });
    });
  }
  revokeNow() { for (const stop of [...this.upgrades]) stop(); for (const ws of this.server.clients) ws.terminate(); }
  async close() {
    this.closing = true;
    this.revokeNow();
    await new Promise(resolve => this.server.close(() => resolve()));
    await Promise.allSettled([...this.tasks]);
  }
}

const BACKLOG_BYTES = 8 * 1024 * 1024;
const DONE = { value: undefined, done: true };

class Inbox {
  constructor() { this.items = []; this.bytes = 0; this.ended = false; this.failed = undefined; this.wake = undefined; this.closed = false; }
  push(value) {
    if (this.failed || this.closed) return;
    const size = Buffer.byteLength(JSON.stringify(value ?? null));
    // Do not count the first item awaiting delivery against the backlog.
    // A single large item always makes progress, even with a slow consumer.
    if (this.items.length && this.bytes - this.items[0].size + size > BACKLOG_BYTES) {
      this.fail(new Error('uplink-overflow')); return;
    }
    this.items.push({ value, size }); this.bytes += size; this.signal();
  }
  end() { if (this.ended) return; this.ended = true; this.signal(); }
  fail(error) { if (this.failed) return; this.failed = error; this.items = []; this.bytes = 0; this.signal(); }
  signal() { const wake = this.wake; this.wake = undefined; wake?.(); }
  [Symbol.asyncIterator]() { return this; }
  async next() {
    for (;;) {
      if (this.closed) return DONE;
      const entry = this.items.shift();
      if (entry) { this.bytes -= entry.size; return { value: entry.value, done: false }; }
      if (this.failed) throw this.failed;
      if (this.ended) return DONE;
      await new Promise(resolve => { this.wake = resolve; });
    }
  }
  async return() { this.closed = true; this.items = []; this.bytes = 0; this.signal(); return DONE; }
  async throw(error) { this.closed = true; this.signal(); throw error; }
}
