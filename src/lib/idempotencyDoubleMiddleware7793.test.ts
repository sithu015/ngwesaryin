/**
 * [v7.7.93] Idempotency double-middleware regression.
 *
 * Root cause: ledger.ts registered idempotencyMiddleware under both
 * '/transactions' and '/transactions/*'. Hono matches BOTH patterns
 * for POST /transactions ('/transactions/*' alone already matches
 * the exact path and subpaths), so the middleware ran twice: the
 * outer run claimed the Idempotency-Key, the inner run then waited
 * on that same claim until CLAIM_WAIT_MS expired and returned
 * 409 IDEMPOTENCY_IN_PROGRESS — no transaction was created.
 *
 * Fix: exact '/transactions' pattern removed, plus a context-flag
 * re-entry guard in idempotencyMiddleware so any future duplicated
 * pattern skips the second run instead of self-deadlocking.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { Hono } from 'hono';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');

function ledgerPatterns(): string[] {
  const src = read('../../server/src/routes/ledger.ts');
  const m = src.match(/for \(const p of \[([^\]]+)\]\) \{\s*\n\s*ledgerRoutes\.use\(p, requireAuth, idempotencyMiddleware\);/);
  expect(m, 'ledger idempotency pattern list not found').toBeTruthy();
  return [...m![1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
}

describe('ledger idempotency patterns (v7.7.93)', () => {
  it('exact /transactions is NOT listed; wildcard covers exact + subpath', () => {
    const patterns = ledgerPatterns();
    expect(patterns).toEqual(['/transactions/*', '/transfers', '/sync']);
    expect(patterns).not.toContain('/transactions');
  });

  it('Hono matching: middleware runs exactly once per mutating route', async () => {
    const counts = new Map<string, number>();
    const app = new Hono();
    for (const p of ledgerPatterns()) {
      app.use(p, async (c, next) => {
        counts.set(c.req.path, (counts.get(c.req.path) || 0) + 1);
        await next();
      });
    }
    app.post('/transactions', (c) => c.json({ ok: true }));
    app.put('/transactions/:id', (c) => c.json({ ok: true }));
    app.delete('/transactions/:id', (c) => c.json({ ok: true }));
    app.post('/transfers', (c) => c.json({ ok: true }));
    app.post('/sync', (c) => c.json({ ok: true }));
    app.get('/state', (c) => c.json({ ok: true }));

    for (const [method, path] of [
      ['POST', '/transactions'],
      ['PUT', '/transactions/tx1'],
      ['DELETE', '/transactions/tx1'],
      ['POST', '/transfers'],
      ['POST', '/sync'],
    ] as const) {
      const res = await app.request(path, { method });
      expect(res.status).toBe(200);
    }
    expect(counts.get('/transactions')).toBe(1);
    expect(counts.get('/transactions/tx1')).toBe(2); // PUT + DELETE, once each
    expect(counts.get('/transfers')).toBe(1);
    expect(counts.get('/sync')).toBe(1);

    const res = await app.request('/state');
    expect(res.status).toBe(200);
    expect(counts.has('/state')).toBe(false);
  });

  it('old duplicated list really did double-match POST /transactions', async () => {
    // Documents the bug: '/transactions' + '/transactions/*' both match.
    let runs = 0;
    const app = new Hono();
    for (const p of ['/transactions', '/transactions/*']) {
      app.use(p, async (_c, next) => {
        runs += 1;
        await next();
      });
    }
    app.post('/transactions', (c) => c.json({ ok: true }));
    const res = await app.request('/transactions', { method: 'POST' });
    expect(res.status).toBe(200);
    expect(runs).toBe(2);
  });
});

describe('idempotency re-entry guard (v7.7.93)', () => {
  it('guard flag is pinned in server/src/idempotency.ts before claim logic', () => {
    const src = read('../../server/src/idempotency.ts');
    const guardAt = src.indexOf("seen.get('idempotencySeen')");
    const claimAt = src.indexOf('tryClaim(ownerId, endpoint, key, requestHash)');
    expect(guardAt).toBeGreaterThan(-1);
    expect(src).toContain("if (seen.get('idempotencySeen')) return next();");
    expect(src).toContain("seen.set('idempotencySeen', true);");
    expect(claimAt).toBeGreaterThan(guardAt);
  });

  it('double registration with the guard runs the claim body once', async () => {
    // Same flag semantics as idempotencyMiddleware: first run sets
    // the context flag and does the work, second run next()s through.
    let claimRuns = 0;
    const guarded = async (c: any, next: () => Promise<void>) => {
      if (c.get('idempotencySeen')) return next();
      c.set('idempotencySeen', true);
      claimRuns += 1;
      await next();
    };
    const app = new Hono();
    app.use('/transactions', guarded);
    app.use('/transactions/*', guarded);
    app.post('/transactions', (c) => c.json({ ok: true }));
    const res = await app.request('/transactions', { method: 'POST' });
    expect(res.status).toBe(200);
    expect(claimRuns).toBe(1);
  });
});

describe('version agreement (v7.8.0)', () => {
  it('package, version.json, sw.js stamp agree: 7.8.0 / build 509, no banned wording', () => {
    const v = JSON.parse(read('../../public/version.json'));
    expect(v.version).toBe('v7.8.8');
    expect(v.buildNumber).toBe(517);
    expect(v.changesMy).toHaveLength(3);
    expect(v.changesEn).toHaveLength(3);
    expect(JSON.stringify(v).toLowerCase()).not.toContain('admin');
    expect(JSON.stringify(v).toLowerCase()).not.toContain('server');
    expect(read('../../public/sw.js')).toContain("const APP_VERSION = 'v7.8.8';");
    expect(JSON.parse(read('../../package.json')).version).toBe('7.8.8');
    const meta = read('../data/versionMeta.ts');
    expect(meta).toContain("CURRENT_APP_VERSION = 'v7.8.8'");
    expect(meta).toContain('CURRENT_BUILD_NUMBER = 517');
    const history = read('../data/versionHistory.ts');
    expect(history).toContain("version: 'v7.7.93'");
    expect(history).toContain('buildNumber: 502');
  });
});
