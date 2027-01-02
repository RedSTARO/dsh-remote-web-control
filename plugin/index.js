import z from '@deepseek-ai/schemastery';
import { WebUiController } from './lib/webui-controller.mjs';
import { LAN_PORT } from './lib/webui-gateway.mjs';
import { createWebUiAdapter } from './lib/webui-adapter.mjs';
import { CONTROL_PATH, handleControl } from './lib/control-route.mjs';
import { networkPolicy } from './lib/wifi.mjs';

export const name = 'local-remote-web-control';
export const inject = ['webServer', 'connection', 'typertGateway', 'clientModules', 'credentials'];

export const Config = z.object({
  host: z.string().default('::'),
  port: z.const(LAN_PORT).default(LAN_PORT).disabled(),
  domain: z.string().default(''),
  note: z.string().default(''),
  publicUrl: z.string().default(''),
  turnOffDisplay: z.boolean().default(true),
});

/**
 * Serve the current Host's normal Web UI through an optional password-protected listener.
 * Start automatically only when a saved access grant opts in.
 */
export function apply(ctx, config) {
  const controller = new WebUiController({ adapter: createWebUiAdapter(ctx), config, credentials: ctx.credentials, wifi: networkPolicy(config.host) });
  // Reserve the control route before attempting to listen. A collision must
  // never leave an unmanaged listener or read an auto-start grant.
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: CONTROL_PATH,
    handler: (req, res) => handleControl(req, res, body => controller.invoke(body)),
  }), 'remote-web: Host control route');
  ctx.effect(() => {
    void controller.initialize();
    return () => controller.dispose();
  }, 'remote-web: listener lifetime');
}
