import { serve } from '@hono/node-server';
import { getConfig } from './config.js';
import { app, secretsMatch } from './app.js';

const cfg = getConfig();

export { app, secretsMatch };

if (!process.env.VITEST) {
  serve({ fetch: app.fetch, port: cfg.port, hostname: '0.0.0.0' }, () => {
    console.log(`[ngwesaryin-api] listening on 0.0.0.0:${cfg.port}`);
  });
}
