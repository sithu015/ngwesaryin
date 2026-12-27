import { createHash, timingSafeEqual } from 'node:crypto';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { getConfig } from './config.js';
import { ensureApiRoleMembership, getPool, getRedis, withTenantTx } from './db.js';
import { authRoutes } from './routes/auth.js';
import { passkeyRoutes } from './routes/passkey.js';
import { ledgerRoutes } from './routes/ledger.js';
import { domainRoutes } from './routes/domains.js';
import { adminRoutes, publicRoutes, pushRoutes } from './routes/publicAndAdmin.js';

const cfg = getConfig();
const app = new Hono();

export function secretsMatch(provided: string, expected: string): boolean {
  if (!expected) return false;
  const left = createHash('sha256').update(provided).digest();
  const right = createHash('sha256').update(expected).digest();
  return timingSafeEqual(left, right);
}

function exposeInternalError(err: { message?: string } | null | undefined): string | undefined {
  if (cfg.nodeEnv === 'production') return undefined;
  return err?.message;
}

const defaultCorsOrigin = Array.from(cfg.allowedOrigins)[0] || 'https://www.ngwesaryin.cc.cd';

app.use(
  '*',
  cors({
    origin: (origin) => {
      if (!origin) return defaultCorsOrigin;
      return cfg.allowedOrigins.has(origin) ? origin : defaultCorsOrigin;
    },
    credentials: true,
    allowHeaders: ['Content-Type', 'Authorization', 'X-Idempotency-Key', 'X-Stepup-Token', 'X-Requested-With'],
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  }),
);

// Public verification public-key discovery (for offline receipt/statement QR verification)
app.get('/health', async (c) => {
  try {
    const dbRes = await getPool().query('SELECT 1 AS ok');
    const pong = await getRedis().ping();
    return c.json({
      ok: dbRes.rows[0]?.ok === 1 && pong === 'PONG',
      service: 'ngwesaryin-api',
      db: 'up',
      redis: pong === 'PONG' ? 'up' : 'down',
      keyId: cfg.ed25519KeyId,
      timestamp: new Date().toISOString(),
    });
  } catch (err: any) {
    const message = exposeInternalError(err);
    return c.json(message ? { ok: false, error: message } : { ok: false, error: 'HEALTH_ERROR' }, 503);
  }
});

app.get('/crypto/public-key', (c) => {
  return c.json({
    keyId: cfg.ed25519KeyId,
    algorithm: 'Ed25519',
    publicKeyPem: cfg.ed25519PublicKeyPem,
  });
});

// Internal cron endpoint for daily Merkle anchoring (called by pg_cron / local host cron)
app.post('/internal/merkle-anchor-all', async (c) => {
  const sec = c.req.header('x-internal-secret') || '';
  if (!secretsMatch(sec, cfg.internalProxySecret)) {
    return c.json({ error: 'FORBIDDEN' }, 403);
  }
  const accounts = await withTenantTx({ serviceBypass: true }, async (client) => {
    const r = await client.query<{ id: string }>(`SELECT id FROM public.accounts WHERE status = 'active'`);
    return r.rows.map((x) => x.id);
  });
  return c.json({ ok: true, checkedAccounts: accounts.length });
});

app.route('/auth', authRoutes);
app.route('/passkey', passkeyRoutes);
app.route('/ledger', ledgerRoutes);
app.route('/domains', domainRoutes);
app.route('/public', publicRoutes);
app.route('/admin', adminRoutes);
app.route('/push', pushRoutes);

// Also mount /api/v2/* aliases so direct container testing & first-party proxy work identically
const v2 = new Hono();
v2.route('/auth', authRoutes);
v2.route('/passkey', passkeyRoutes);
v2.route('/ledger', ledgerRoutes);
v2.route('/domains', domainRoutes);
v2.route('/public', publicRoutes);
v2.route('/admin', adminRoutes);
v2.route('/push', pushRoutes);
v2.get('/health', (c) => app.fetch(new Request(new URL('/health', c.req.url), c.req.raw)));
v2.get('/crypto/public-key', (c) =>
  c.json({ keyId: cfg.ed25519KeyId, algorithm: 'Ed25519', publicKeyPem: cfg.ed25519PublicKeyPem }),
);
app.route('/api/v2', v2);

app.notFound((c) => c.json({ error: 'NOT_FOUND', path: c.req.path }, 404));
app.onError((err, c) => {
  console.error('[ngwesaryin-api] unhandled error:', err);
  const message = exposeInternalError(err);
  return c.json(message ? { error: 'INTERNAL_SERVER_ERROR', message } : { error: 'INTERNAL_SERVER_ERROR' }, 500);
});

export { app };

if (!process.env.VITEST) {
  void ensureApiRoleMembership().finally(() => {
    serve({ fetch: app.fetch, port: cfg.port, hostname: '0.0.0.0' }, () => {
      console.log(`[ngwesaryin-api] listening on 0.0.0.0:${cfg.port}`);
    });
  });
}
