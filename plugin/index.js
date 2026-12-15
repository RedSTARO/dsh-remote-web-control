import z from '@deepseek-ai/schemastery';
import { WebUiController } from './lib/webui-controller.mjs';
import { createWebUiAdapter } from './lib/webui-adapter.mjs';
import { CONTROL_PATH, handleControl } from './lib/control-route.mjs';

export const name = 'local-remote-web-control';
export const inject = ['webServer', 'connection', 'typertGateway', 'clientModules', 'credentials'];

export const Config = z.object({
  host: z.string().default('::'),
  port: z.natural().min(0).max(65535).default(3081),
  publicUrl: z.string().default(''),
  turnOffDisplay: z.boolean().default(true),
});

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
    path: CONTROL_PATH,
    handler: (req, res) => handleControl(req, res, body => controller.invoke(body)),
  }), 'remote-web: Host control route');
}
