// [v7.7.83] Three sync bugs:
// 1. Offline delete flushed ~60s after reconnect (30s backoff cap
//    honoured by the online drain + 30s heartbeat), and no surface
//    showed the pending-delete count (the row is already gone).
// 2. routeDeleteDocToPostgres had no tombstones / sharedWallets-doc
//    case: unshare + purge tombstone deletes dead-lettered.
// 3. Manual pull treated a cached vault snapshot as server truth:
//    success toast + lastSyncedAt moved while Cloud was unreachable.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resetRetryClockOnReconnect, backoffMsForRetry } from '../autoSync';

const executed: string[] = [];
vi.mock('../../lib/syncTransport', () => ({
  executeSyncTask: async (task: any) => { executed.push(task.entityId); return { outcome: 'confirmed', viaRest: true }; },
}));

const win = new EventTarget() as any;
Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
win.navigator = navigator;
win.location = { hostname: 'localhost' };
const doc = new EventTarget() as any;
doc.visibilityState = 'visible';
(globalThis as any).window = win;
(globalThis as any).document = doc;
const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); },
  key: (i: number) => [...store.keys()][i] ?? null,
  clear: () => store.clear(),
  get length() { return store.size; },
};
const { SyncQueueManager } = await import('../../lib/syncQueue');

// [v7.7.93] Windows leg: CRLF checkouts must read the same source
// text as LF ones (multi-line pins below), backslash paths too.
const read = (rel: string) =>
  readFileSync(new URL(rel.replace(/\\/g, '/'), import.meta.url), 'utf8').replace(/\r\n/g, '\n');

beforeEach(() => { executed.length = 0; store.clear(); vi.useFakeTimers(); });
afterEach(() => vi.useRealTimers());

describe('1. back-online resets the retry clock', () => {
  it('pure helper: waiting tasks reset, in-flight untouched, retryCount kept', () => {
    const items = [
      { status: 'failed', retryCount: 6, lastAttemptAt: 1000 },
      { status: 'pending', retryCount: 2, lastAttemptAt: 1000 },
      { status: 'in_progress', retryCount: 3, lastAttemptAt: 1000 },
      { status: 'pending', retryCount: 0 },
    ];
    expect(resetRetryClockOnReconnect(items)).toBe(2);
    expect(items[0]).toEqual({ status: 'pending', retryCount: 6, lastAttemptAt: 0 });
    expect(items[1].lastAttemptAt).toBe(0);
    expect(items[2].lastAttemptAt).toBe(1000);
    expect(backoffMsForRetry(6)).toBe(30_000);
  });

  it('a backed-off offline delete flushes at once on the online event, not after backoff+heartbeat', async () => {
    const q = new SyncQueueManager();
    q.enqueue('transactions', 'tx-gone', 'delete', 'u1');
    // Simulate the offline failures: capped 30s backoff, just attempted.
    const item = (q as any).queue[0];
    item.retryCount = 6;
    item.lastAttemptAt = Date.now();
    item.status = 'failed';
    expect(q.getPendingDeleteCount()).toBe(1);
    win.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(200);
    expect(executed).toContain('tx-gone');
    expect(q.getPendingDeleteCount()).toBe(0);
    expect(q.getQueue()).toEqual([]);
  });

  it('pending-delete count is shown on sync-status surfaces', () => {
    const sidebar = read('../../components/Sidebar.tsx');
    expect(sidebar).toContain('getPendingDeleteCount()');
    expect(sidebar).toContain('ဖျက်ရန် ကျန်');
    const drawer = read('../../components/SyncStatusDrawer.tsx');
    expect(drawer).toContain("queueItems.filter((q) => q.operation === 'delete')");
    expect(drawer).toContain('ဖျက်ရန် ကျန်');
    const queue = read('../../lib/syncQueue.ts');
    expect(queue).toContain("window.addEventListener('online', () => this.handleBackOnline())");
  });
});

describe('2. tombstones / sharedWallets delete cases exist end to end', () => {
  it('router routes both, bridge calls the endpoints, Cloud accepts owner-only', () => {
    const router = read('../../lib/postgresDocRouter.ts');
    const del = router.slice(router.indexOf('export async function routeDeleteDocToPostgres'));
    expect(del).toContain("case 'tombstones':");
    expect(del).toContain('return pgDeleteTombstone(docId, idempotencyKey);');
    expect(del).toContain("parts.length === 2 && parts[0] === 'sharedWallets'");
    expect(del).toContain('return pgDeleteSharedWalletDoc(parts[1], idempotencyKey);');

    const bridge = read('../../lib/postgresSyncBridge.ts');
    expect(bridge).toContain('`/domains/shared-wallets/${encodeURIComponent(sharedDocId)}`');
    expect(bridge).toContain('`/domains/tombstones/${encodeURIComponent(id)}`');

    const domains = read('../../../server/src/routes/domains.ts');
    expect(domains).toContain("domainRoutes.delete('/shared-wallets/:sharedDocId'");
    expect(domains).toContain("domainRoutes.delete('/tombstones/:id'");
    expect(domains).toContain('SHARED_WALLET_NOT_OWNED');
    expect(domains).toContain('DELETE FROM public.tombstones WHERE owner_id = $1 AND id = $2');
  });
});

describe('3. cached manual pull is never server truth', () => {
  it('lastSyncedAt, prefs, tombstones gated on fromCache; toast honest', () => {
    const auth = read('../../context/AuthContext.tsx');
    expect(auth).toContain('const { state, fromCache } = await pgHydrateLedgerState');
    expect(auth).toContain('if (!fromCache) {\n          const now = new Date();\n          setLastSyncedAt(now);');
    expect(auth).toContain('if (!fromCache && state.accountPrefs)');
    expect(auth).toContain('tombstoneTxIds: fromCache ? [] : serverVoidedTxIds(state)');
    expect(auth).toContain('transactionsFromServer: !fromCache');

    const ops = read('../../hooks/useSyncOperations.ts');
    expect(ops).toContain('if (!cloudData.fromCache) {');
    expect(ops).toContain("cloudData.fromCache ? 'failed' : 'success'");
    expect(ops).toContain('Cloud ကို မရောက်ပါ');
  });

  it('version 7.7.86/495, no banned words in changelog', () => {
    const v = JSON.parse(read('../../../public/version.json'));
    expect(v.version).toBe('v7.8.9');
    expect(v.buildNumber).toBe(518);
    const text = JSON.stringify([v.changesMy, v.changesEn]).toLowerCase();
    expect(text).not.toContain('admin');
    expect(text).not.toContain('server');
  });
});
