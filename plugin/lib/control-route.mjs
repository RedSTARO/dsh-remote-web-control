export const CONTROL_PATH = '/remote-web-control/control';
const MAX_CONTROL_BODY = 64 * 1024;

export class ControlError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

/** Shared JSON transport; the caller supplies the Host or signed-in remote operation. */
export async function handleControl(req, res, invoke, admit) {
  const send = (status, value, headers = {}) => {
    if (res.destroyed) return;
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers });
    res.end(JSON.stringify(value));
  };
  let onClose;
  try {
    admit?.();
    if (req.method !== 'POST') return send(405, { error: 'method-not-allowed' }, { allow: 'POST' });
    if (req.headers['x-dsh-remote-control'] !== '1') return send(403, { error: 'forbidden' });
    const chunks = [];
    let size = 0;
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      size += chunk.length;
      if (size > MAX_CONTROL_BODY) return send(413, { error: '请求内容过大' }, { connection: 'close' });
      chunks.push(chunk);
    }
    const text = Buffer.concat(chunks).toString('utf8');
    let body;
    try { body = text ? JSON.parse(text) : {}; }
    catch { return send(400, { error: 'invalid-json' }); }
    if (res.destroyed) return;
    // Stop closes the listener and waits for HTTP handlers. A remote request
    // queued behind Stop must not keep that shutdown waiting on itself.
    const closed = new Promise(resolve => {
      onClose = () => resolve(undefined);
      res.once('close', onClose);
    });
    const result = await Promise.race([closed, invoke(body)]);
    if (result !== undefined) send(200, result);
  } catch (error) {
    send(error instanceof ControlError ? error.status : 400, { error: error?.message ?? String(error) });
  } finally {
    if (onClose) res.off('close', onClose);
  }
}
