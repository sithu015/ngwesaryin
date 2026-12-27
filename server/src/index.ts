import { serve } from '@hono/node-server';
import { getConfig } from './config.js';
import { app } from './app.js';

const cfg = getConfig();

serve({ fetch: app.fetch, port: cfg.port, hostname: '0.0.0.0' }, () => {
  console.log(`[ngwesaryin-api] listening on 0.0.0.0:${cfg.port}`);
});

export { app };
