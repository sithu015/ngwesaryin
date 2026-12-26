// [v7.7.68] Root-cause hardening for SERIALIZABLE write bursts (40001),
// cross-tab/15m auth 401/refresh reuse races, and terminal-void resurrection.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  clearLedgerLockAliases,
  rememberLedgerLockAlias,
  resolveLedgerLockKey,
  withLedgerOwnerLock,
} from '../../../server/src/ledgerLock';
import { isTerminallyVoidedTransaction, type QueryClient } from '../../../server/src/ledgerAccess';
import {
  isLedgerSerializedEntity,
  partitionQueueExecutionChunks,
  type SyncQueueItem,
} from '../../lib/syncQueue';
import {
  apiRequest,
  ensureFreshAccessToken,
  isAccessTokenExpiringSoon,
  parseJwtExpMs,
  refreshAccessTokenSingleFlight,
  setInMemoryAccessToken,
  withAuthCookieLock,
} from '../../lib/postgresApiClient';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');

function makeJwtWithExp(expSec: number): string {
  const b64 = (obj: unknown) =>
    Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
  return `${b64({ alg: 'EdDSA', typ: 'JWT' })}.${b64({ sub: 'u1', exp: expSec })}.sig`;
}

function makeQueueItem(entityType: SyncQueueItem['entityType'], id: string): SyncQueueItem {
  return {
    id: `q_${id}`,
    entityType,
    entityId: id,
    operation: 'upsert',
    targetUid: 'u1',
    timestamp: 1,
    retryCount: 0,
    status: 'pending',
  };
}

describe('server per-owner ledger mutex (ledgerLock)', () => {
  beforeEach(() => {
    clearLedgerLockAliases();
  });

  it('serializes concurrent writers on the same owner without overlap', async () => {
    let active = 0;
    let maxActive = 0;
    const order: number[] = [];

    const tasks = Array.from({ length: 6 }, (_, i) =>
      withLedgerOwnerLock('owner:u1', async () => {
        active++;
        maxActive = Math.max(maxActive, active);
        await new Promise((r) => setTimeout(r, (6 - i) * 2));
        order.push(i);
        active--;
        return i;
      }),
    );

    const results = await Promise.all(tasks);
    expect(maxActive).toBe(1);
    expect(order).toEqual([0, 1, 2, 3, 4, 5]);
    expect(results).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('allows distinct owners to execute in parallel and isolates failures', async () => {
    let u2EnteredWhileU1Locked = false;
    let u1Done = false;

    const p1 = withLedgerOwnerLock('owner:u1', async () => {
      await new Promise((r) => setTimeout(r, 20));
      u1Done = true;
      throw new Error('boom');
    }).catch(() => 'caught');

    const p2 = withLedgerOwnerLock('owner:u2', async () => {
      u2EnteredWhileU1Locked = !u1Done;
      return 'ok-u2';
    });

    const p3 = withLedgerOwnerLock('owner:u1', async () => 'recovered');

    expect(await Promise.all([p1, p2, p3])).toEqual(['caught', 'ok-u2', 'recovered']);
    expect(u2EnteredWhileU1Locked).toBe(true);
  });

  it('unifies guest/actor/aliased Firebase UID onto the normalized owner lock key', () => {
    expect(resolveLedgerLockKey('pg-1', undefined, null)).toBe('owner:pg-1');
    expect(resolveLedgerLockKey('pg-1', 'guest', null)).toBe('owner:pg-1');
    expect(resolveLedgerLockKey('pg-1', 'pg-1', 'sw-9')).toBe('sw:sw-9');

    rememberLedgerLockAlias('fb-uid-1', 'pg-1');
    rememberLedgerLockAlias('guest', 'should-not-alias');
    expect(resolveLedgerLockKey('pg-1', 'fb-uid-1', null)).toBe('owner:pg-1');
    expect(resolveLedgerLockKey('pg-1', 'guest', null)).toBe('owner:pg-1');
  });
});

describe('terminal-void resurrection guard (ledgerAccess + ledger routes)', () => {
  it('blocks resurrection when tombstones or terminal journal_entry_voids exist', async () => {
    const tombstoneClient: QueryClient = {
      async query<T = Record<string, any>>(text: string) {
        if (text.includes('public.tombstones')) {
          return { rows: [{ id: 'tx_voided_1' }] as unknown as T[] };
        }
        return { rows: [] as T[] };
      },
    };
    expect(await isTerminallyVoidedTransaction(tombstoneClient, 'u1', 'tx_voided_1_v3')).toBe(true);

    const voidTableClient: QueryClient = {
      async query<T = Record<string, any>>(text: string, params?: unknown[]) {
        if (text.includes('public.tombstones')) return { rows: [] as T[] };
        expect(params?.[2]).toBe('tx_dec16');
        return { rows: [{ target_entry_id: 'tx_dec16_v6' }] as unknown as T[] };
      },
    };
    expect(await isTerminallyVoidedTransaction(voidTableClient, 'u1', 'tx_dec16')).toBe(true);

    const cleanClient: QueryClient = {
      async query() {
        return { rows: [] };
      },
    };
    expect(await isTerminallyVoidedTransaction(cleanClient, 'u1', 'tx_fresh')).toBe(false);
    expect(await isTerminallyVoidedTransaction(cleanClient, '', 'tx_fresh')).toBe(false);
  });

  it('wires withLedgerOwnerLock and isTerminallyVoidedTransaction into ledger mutation routes', () => {
    const ledgerSrc = read('../../../server/src/routes/ledger.ts');
    expect(ledgerSrc).toContain('withLedgerOwnerLock');
    expect(ledgerSrc).toContain('isTerminallyVoidedTransaction');
    // Pin invariant: normalizeWorkspaceOwnerId(client appears strictly 3 times.
    expect(ledgerSrc.match(/normalizeWorkspaceOwnerId\(client/g)?.length).toBe(3);
  });
});

describe('syncQueue ledger serialization', () => {
  it('runs transactions and sharedWallets strictly 1-by-1 while batching metadata <= 5', () => {
    expect(isLedgerSerializedEntity('transactions')).toBe(true);
    expect(isLedgerSerializedEntity('sharedWallets')).toBe(true);
    expect(isLedgerSerializedEntity('categories')).toBe(false);

    const items: SyncQueueItem[] = [
      makeQueueItem('categories', 'c1'),
      makeQueueItem('budgets', 'b1'),
      makeQueueItem('categories', 'c2'),
      makeQueueItem('budgets', 'b2'),
      makeQueueItem('shops', 's1'),
      makeQueueItem('wallets', 'w1'),
      makeQueueItem('transactions', 't1'),
      makeQueueItem('transactions', 't2'),
      makeQueueItem('sharedWallets', 'sw1'),
      makeQueueItem('categories', 'c3'),
    ];

    const chunks = partitionQueueExecutionChunks(items);
    expect(chunks.map((c) => c.map((x) => x.entityId))).toEqual([
      ['c1', 'b1', 'c2', 'b2', 's1'],
      ['w1'],
      ['t1'],
      ['t2'],
      ['sw1'],
      ['c3'],
    ]);
  });
});

describe('proactive access token refresh & auth 401 elimination', () => {
  beforeEach(() => {
    setInMemoryAccessToken(null);
    vi.restoreAllMocks();
  });

  it('detects JWT expiry accurately and ignores malformed/non-JWT strings', () => {
    const nowMs = 1_800_000_000_000;
    const expSoonToken = makeJwtWithExp(Math.floor(nowMs / 1000) + 30);
    const freshToken = makeJwtWithExp(Math.floor(nowMs / 1000) + 600);

    expect(parseJwtExpMs(expSoonToken)).toBe((Math.floor(nowMs / 1000) + 30) * 1000);
    expect(parseJwtExpMs('opaque-token')).toBeNull();
    expect(isAccessTokenExpiringSoon(expSoonToken, 60, nowMs)).toBe(true);
    expect(isAccessTokenExpiringSoon(freshToken, 60, nowMs)).toBe(false);
    expect(isAccessTokenExpiringSoon('opaque-token', 60, nowMs)).toBe(false);
  });

  it('proactively refreshes expiring JWT before heartbeat so 0 401s occur', async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const expiringSoon = makeJwtWithExp(nowSec + 10);
    const renewed = makeJwtWithExp(nowSec + 900);
    setInMemoryAccessToken(expiringSoon);

    const calls: Array<{ url: string; authHeader: string | null }> = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      calls.push({ url, authHeader: headers.get('Authorization') });
      if (url.endsWith('/auth/refresh')) {
        return new Response(JSON.stringify({ accessToken: renewed }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const out = await apiRequest<{ ok: boolean }>('/auth/heartbeat', { method: 'POST', body: '{}' });
    expect(out.ok).toBe(true);
    expect(calls).toEqual([
      { url: '/api/v2/auth/refresh', authHeader: null },
      { url: '/api/v2/auth/heartbeat', authHeader: `Bearer ${renewed}` },
    ]);
  });

  it('shares a single in-flight refresh and skips refresh when token is already fresh', async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const fresh = makeJwtWithExp(nowSec + 900);
    setInMemoryAccessToken(fresh);

    let refreshHits = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        refreshHits++;
        await new Promise((r) => setTimeout(r, 10));
        return new Response(JSON.stringify({ accessToken: fresh }), { status: 200 });
      }),
    );

    expect(await ensureFreshAccessToken()).toBe(fresh);
    expect(refreshHits).toBe(0);

    const [a, b, c] = await Promise.all([
      refreshAccessTokenSingleFlight(),
      refreshAccessTokenSingleFlight(),
      refreshAccessTokenSingleFlight(),
    ]);
    expect([a, b, c]).toEqual([fresh, fresh, fresh]);
    expect(refreshHits).toBe(1);
  });

  it('serializes cookie mutations across concurrent callers via withAuthCookieLock and skips duplicate refresh after token update', async () => {
    let activeCookieHolders = 0;
    let maxConcurrent = 0;
    await Promise.all(
      [1, 2, 3, 4].map((idx) =>
        withAuthCookieLock(async () => {
          activeCookieHolders++;
          maxConcurrent = Math.max(maxConcurrent, activeCookieHolders);
          await new Promise((r) => setTimeout(r, (5 - idx) * 2));
          activeCookieHolders--;
        }),
      ),
    );
    expect(maxConcurrent).toBe(1);

    const nowSec = Math.floor(Date.now() / 1000);
    const oldTok = makeJwtWithExp(nowSec + 500);
    const rotatedTok = makeJwtWithExp(nowSec + 900);
    setInMemoryAccessToken(oldTok);

    let refreshHits = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const authHdr = new Headers(init?.headers).get('Authorization');
        if (url.endsWith('/auth/refresh')) {
          refreshHits++;
          return new Response(JSON.stringify({ accessToken: rotatedTok }), { status: 200 });
        }
        if (authHdr === `Bearer ${oldTok}`) {
          // Simulate another concurrent request updating memoryAccessToken while our 401 was in flight
          setInMemoryAccessToken(rotatedTok);
          return new Response(JSON.stringify({ error: 'UNAUTHORIZED' }), { status: 401 });
        }
        expect(authHdr).toBe(`Bearer ${rotatedTok}`);
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }),
    );

    const res = await apiRequest<{ ok: boolean }>('/auth/heartbeat', { method: 'POST', body: '{}' });
    expect(res.ok).toBe(true);
    expect(refreshHits).toBe(0);
  });

  it('publishes v7.7.77 / build 486 metadata cleanly without restricted keywords', () => {
    const pkg = JSON.parse(read('../../../package.json'));
    const versionJson = JSON.parse(read('../../../public/version.json'));
    expect(pkg.version).toBe('7.8.9');
    expect(versionJson.version).toBe('v7.8.9');
    expect(versionJson.buildNumber).toBe(518);
    const text = JSON.stringify([versionJson.changesMy, versionJson.changesEn]).toLowerCase();
    for (const banned of ['admin', 'server', 'postgres', 'firebase', '403', 'serialize']) {
      expect(text).not.toContain(banned);
    }
  });
});
