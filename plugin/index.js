import z from '@deepseek-ai/schemastery';
import { WebUiController } from './lib/webui-controller.mjs';
import { createWebUiAdapter } from './lib/webui-adapter.mjs';

export const name = 'local-remote-web-control';
export const inject = ['webServer', 'connection', 'typertGateway', 'clientModules', 'credentials'];

export const Config = z.object({
  host: z.string().default('::'),
  port: z.natural().min(0).max(65535).default(3081),
  publicUrl: z.string().default(''),
  turnOffDisplay: z.boolean().default(true),
});

const MAX_CONTROL_BODY = 64 * 1024;

/**
 * Serve the current Host's normal Web UI through an optional password-protected listener.
 * Start automatically only when a saved access grant opts in.
 */
export function apply(ctx, config) {
  const controller = new WebUiController({ adapter: createWebUiAdapter(ctx), config, credentials: ctx.credentials });
  ctx.effect(() => {
    void controller.initialize();
    return () => controller.dispose();
  }, 'remote-web: listener lifetime');
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/remote-web-control/control',
    handler: (req, res) => control(req, res, controller),
  }), 'remote-web: Desktop control route');
}

async function control(req, res, controller) {
  const send = (status, value) => {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(value));
  };
  if (req.method !== 'POST') return send(405, { error: 'method-not-allowed' });
  if (req.headers['x-dsh-remote-control'] !== '1') return send(403, { error: 'forbidden' });
  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) { size += chunk.length; if (size > MAX_CONTROL_BODY) throw new Error('请求内容过大'); chunks.push(chunk); }
    const text = Buffer.concat(chunks).toString('utf8');
    const body = text ? JSON.parse(text) : {};
    send(200, await controller.invoke(body));
  } catch (error) {
    send(400, { error: error?.message ?? String(error) });
  }
}
