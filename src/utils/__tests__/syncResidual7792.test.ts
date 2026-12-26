// [v7.7.93] Residual sync honesty on top of Lin v7.7.91 (pending-queue
// dedupe/coalesce, idempotency keys, proxy-secret gate): duplicate
// failed items coalesce to one per entity, a fresh enqueue
// supersedes the failed copy, the change stamp advances only after
// a LIVE pull, and the sync drawer shows live/cached/failed plus an
// engine-honest error heading. Real queue manager, real stamp
// gate, real pull state.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  SyncQueueManager,
  coalesceDeadLetter,
  sameSyncTaskEntity,
  withoutDeadLettersFor,
  type SyncQueueItem,
} from '../../lib/syncQueue';
import { createLedgerStampGate } from '../autoSync';
import {
  getSyncPullState,
  recordSyncPull,
  resetSyncPullStateForTest,
  syncPullLabel,
} from '../syncPullState';
import { syncErrorLabel } from '../syncErrorMessage';

const read = (rel: string) =>
  readFileSync(new URL(rel.replace(/\\/g, '/'), import.meta.url), 'utf8');
const normPath = (p: string) => p.replace(/\\/g, '/');

const QUEUE_KEY = 'ngwe_transactional_sync_queue';
const DEAD_KEY = 'ngwe_sync_queue_dead_letter';

function task(over: Partial<SyncQueueItem>): SyncQueueItem {
  return {
    id: 'task-1',
    entityType: 'transactions',
    entityId: 'tx-1',
    operation: 'upsert',
    targetUid: 'u1',
    timestamp: 1,
    retryCount: 0,
    status: 'pending',
    ...over,
  } as SyncQueueItem;
}

function seedStorage(queue: SyncQueueItem[], dead: SyncQueueItem[]) {
  const store = new Map<string, string>([
    [QUEUE_KEY, JSON.stringify(queue)],
    [DEAD_KEY, JSON.stringify(dead)],
  ]);
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
  return store;
}

const fourPicks = [1, 2, 3, 4].map((n) =>
  task({
    id: `task-pick-${n}`,
    entityType: 'globalWalletPick',
    entityId: 'u1',
    status: 'failed',
    retryCount: 10,
    data: { globalWalletIds: ['w1'], globalWalletExplicit: true, globalWalletUpdatedAt: n },
    lastError: 'Postgres route did not confirm',
  }),
);

describe('dead-letter coalesce: one failed item per entity, newest wins', () => {
  it('four identical failures coalesce to the newest, others untouched', () => {
    const other = task({ id: 't-other', entityId: 'tx-2', status: 'failed' });
    let dead = coalesceDeadLetter([other], fourPicks[0]);
    dead = coalesceDeadLetter(dead, fourPicks[1]);
    dead = coalesceDeadLetter(dead, fourPicks[2]);
    dead = coalesceDeadLetter(dead, fourPicks[3]);
    expect(dead).toHaveLength(2);
    expect(dead.find((i) => i.entityType === 'globalWalletPick')?.id).toBe('task-pick-4');
    expect(dead.find((i) => i.entityType === 'globalWalletPick')?.status).toBe('failed');
    expect(dead[0]).toEqual(other);
    // Same entity, different target user: a different task, kept.
    const otherUser = task({ id: 't-u2', entityType: 'globalWalletPick', entityId: 'u1', targetUid: 'u2' });
    expect(sameSyncTaskEntity(fourPicks[0], otherUser)).toBe(false);
    expect(coalesceDeadLetter(dead, otherUser)).toHaveLength(3);
  });
});

describe('enqueue / batch supersede the failed copy', () => {
  it('enqueue removes the same-entity dead letter (real manager, persisted)', () => {
    const store = seedStorage([], [
      task({ id: 't-dead', status: 'failed', retryCount: 10, lastError: 'boom' }),
      task({ id: 't-dead-2', entityId: 'tx-2', status: 'failed' }),
    ]);
    const q = new SyncQueueManager();
    expect(q.getFailedItems()).toHaveLength(2);
    q.enqueue('transactions', 'tx-1', 'upsert', 'u1', { amount: 7 });
    expect(q.getFailedItems().map((i) => i.id)).toEqual(['t-dead-2']);
    expect(q.getQueue()).toHaveLength(1);
    expect(JSON.parse(store.get(DEAD_KEY)!).map((i: any) => i.id)).toEqual(['t-dead-2']);
  });

  it('seeded duplicate state: 4 failed picks + fresh pick enqueue -> 0 failed, 1 queued', () => {
    seedStorage([], fourPicks);
    const q = new SyncQueueManager();
    expect(q.getFailedItems()).toHaveLength(4);
    // Prefs have Cloud storage since v7.7.90: the pick still queues
    // (no per-device gate), and supersedes every failed copy.
    const id = q.enqueue('globalWalletPick', 'u1', 'upsert', 'u1', {
      globalWalletIds: ['w2'],
      globalWalletExplicit: true,
      globalWalletUpdatedAt: 99,
    });
    expect(id).not.toBe('');
    expect(q.getFailedItems()).toEqual([]);
    expect(q.getQueue()).toHaveLength(1);
    expect(q.getQueue()[0].entityType).toBe('globalWalletPick');
  });

  it('enqueueBatch supersedes the same-entity dead letter too', () => {
    const store = seedStorage([], [
      task({ id: 't-dead', status: 'failed', retryCount: 10 }),
      task({ id: 't-dead-2', entityId: 'tx-2', status: 'failed' }),
    ]);
    const q = new SyncQueueManager();
    q.enqueueBatch([
      { entityType: 'transactions', entityId: 'tx-1', operation: 'upsert', targetUid: 'u1', data: { amount: 7 } },
    ]);
    expect(q.getFailedItems().map((i) => i.id)).toEqual(['t-dead-2']);
    expect(q.getQueue()).toHaveLength(1);
    expect(JSON.parse(store.get(DEAD_KEY)!).map((i: any) => i.id)).toEqual(['t-dead-2']);
  });

  it('delete-wins survives: an upsert never clears a dead-lettered delete (enqueue + batch)', () => {
    seedStorage([], [task({ id: 't-del', operation: 'delete', status: 'failed' })]);
    const q = new SyncQueueManager();
    expect(q.enqueue('transactions', 'tx-1', 'upsert', 'u1', { amount: 7 })).toBe('');
    expect(q.getFailedItems()).toHaveLength(1);
    expect(q.getQueue()).toEqual([]);
    q.enqueueBatch([
      { entityType: 'transactions', entityId: 'tx-1', operation: 'upsert', targetUid: 'u1', data: { amount: 7 } },
    ]);
    expect(q.getFailedItems()).toHaveLength(1);
    expect(q.getQueue()).toEqual([]);
    expect(withoutDeadLettersFor(q.getFailedItems(), task({ entityId: 'tx-9' }))).toHaveLength(1);
  });

  it('pending delete + dead upsert: refused upsert clears nothing', () => {
    seedStorage(
      [task({ id: 't-pend-del', operation: 'delete', status: 'pending' })],
      [task({ id: 't-dead-up', status: 'failed', retryCount: 10 })],
    );
    const q = new SyncQueueManager();
    expect(q.enqueue('transactions', 'tx-1', 'upsert', 'u1', { amount: 7 })).toBe('');
    expect(q.getFailedItems().map((i) => i.id)).toEqual(['t-dead-up']);
    expect(q.getQueue().map((i) => i.id)).toEqual(['t-pend-del']);
  });

  it('replace path supersedes too, and Lin key rotation still applies', () => {
    seedStorage(
      [task({ id: 't-pend', status: 'pending', data: { amount: 1, id: 'tx-1', userId: 'u1' }, idempotencyKey: '11111111-1111-4111-8111-111111111111' })],
      [task({ id: 't-dead', status: 'failed', retryCount: 10 })],
    );
    const q = new SyncQueueManager();
    q.enqueue('transactions', 'tx-1', 'upsert', 'u1', { amount: 2 });
    expect(q.getFailedItems()).toEqual([]);
    expect(q.getQueue()).toHaveLength(1);
    expect(q.getQueue()[0].id).toBe('t-pend');
    expect(q.getQueue()[0].idempotencyKey).not.toBe('11111111-1111-4111-8111-111111111111');
  });
});

describe('stamp gate: ready pulls, failure/cached loses nothing', () => {
  it('onReady pulls first, then advances only on live success', async () => {
    let pulls = 0;
    let live = false; // failed OR cached hydrate: pull returns false
    const gate = createLedgerStampGate(async () => { pulls++; return live; });
    expect(await gate.onReady('s1')).toBe(false);
    expect(pulls).toBe(1); // it DID pull, even though the pull was not live
    expect(gate.current()).toBeNull(); // signal kept for the next check
    live = true;
    expect(await gate.onReady('s1')).toBe(true);
    expect(gate.current()).toBe('s1');
  });

  it('light-check changed + failed/cached hydrate keeps the old stamp; retry lands it', async () => {
    let live = true;
    const gate = createLedgerStampGate(async () => live);
    await gate.onReady('s1');
    live = false;
    expect(await gate.onLightCheck({ changed: true, stamp: 's2' })).toBe(false);
    expect(gate.current()).toBe('s1'); // next light-check still sees s2
    live = true;
    expect(await gate.onLightCheck({ changed: true, stamp: 's2' })).toBe(true);
    expect(gate.current()).toBe('s2');
  });

  it('unchanged light-check pulls nothing and keeps the stamp', async () => {
    let pulls = 0;
    const gate = createLedgerStampGate(async () => { pulls++; return true; });
    await gate.onReady('s1');
    expect(await gate.onLightCheck({ changed: false, stamp: 's1' })).toBe(false);
    expect(pulls).toBe(1);
    expect(gate.current()).toBe('s1');
  });

  it('a ready with no stamp still pulls and invents no stamp', async () => {
    let pulls = 0;
    const gate = createLedgerStampGate(async () => { pulls++; return true; });
    expect(await gate.onReady(null)).toBe(true);
    expect(pulls).toBe(1);
    expect(gate.current()).toBeNull();
  });
});

describe('honest pull state + error label', () => {
  beforeEach(() => resetSyncPullStateForTest());

  it('live, then cached, then failed — last live time never faked', () => {
    const t0 = new Date(2026, 11, 21, 14, 5).getTime();
    expect(syncPullLabel(getSyncPullState(), 'en')).toContain('not finished');
    recordSyncPull({ ok: true }, t0);
    expect(getSyncPullState()).toEqual({ status: 'live', at: t0, lastLiveAt: t0 });
    expect(syncPullLabel(getSyncPullState(), 'en')).toContain('14:05');
    // Cached is never live, even if a caller claims ok.
    recordSyncPull({ ok: true, fromCache: true }, t0 + 60_000);
    expect(getSyncPullState().status).toBe('cached');
    expect(getSyncPullState().lastLiveAt).toBe(t0);
    expect(syncPullLabel(getSyncPullState(), 'en')).toContain('(cached)');
    expect(syncPullLabel(getSyncPullState(), 'my')).toContain('(cached)');
    recordSyncPull({ ok: false }, t0 + 120_000);
    expect(getSyncPullState().status).toBe('failed');
    const label = syncPullLabel(getSyncPullState(), 'en');
    expect(label).toContain('could not be fetched yet');
    expect(label.toLowerCase()).not.toContain('internet'); // no network blame
  });

  it('error heading names the engine this session writes to', () => {
    expect(syncErrorLabel('postgres', 'en')).toBe('Cloud sync error:');
    expect(syncErrorLabel('postgres', 'my')).not.toContain('Firestore');
    expect(syncErrorLabel('firestore', 'en')).toBe('Firestore Error Message:');
    expect(syncErrorLabel('firestore', 'my')).toBe('Firestore Operation Error:');
  });
});

describe('wiring (the paths the user actually hits)', () => {
  const LISTENERS = read('../../hooks/useCloudListeners.ts');
  const DRAWER = read('../../components/SyncStatusDrawer.tsx');
  const QUEUE = read('../../lib/syncQueue.ts');
  const APP = read('../../App.tsx');

  it('SSE ready pulls through the gate; Lin reconnect reason + hydrate-error toast kept', () => {
    expect(LISTENERS).toContain('void stampGate.onReady(stamp);');
    expect(LISTENERS).toContain("dispatchLedgerChanged('sse-reconnect');");
    expect(LISTENERS).not.toContain("dispatchLedgerChanged('sse-ready')");
    expect(LISTENERS).toContain('void stampGate.onLightCheck({ changed, stamp });');
    expect(LISTENERS).toContain('recordSyncPull({ ok: !fromCache, fromCache });');
    expect(LISTENERS).toContain('recordSyncPull({ ok: false });');
    expect(LISTENERS).toContain('return !fromCache;');
    expect(LISTENERS).not.toContain('if (stamp) ledgerStamp = stamp;');
    expect(LISTENERS).not.toContain('let ledgerStamp');
    // Lin v7.7.90 legs preserved, not reverted by this residual.
    expect(LISTENERS).toContain("new CustomEvent('ngwe:pg-hydrate-error'");
    expect(APP).toContain("window.addEventListener('ngwe:pg-hydrate-error', onHydrateError);");
    expect(APP).toContain('detail.globalWalletIds');
    expect(QUEUE).toContain('subscribeAccessTokenPresence');
    expect(QUEUE).toContain("'ngwe_ledger_recovery_v4_at'");
  });

  it('queue coalesce + supersede wired, delete-wins gate first, no per-device gate', () => {
    expect(QUEUE).toContain('this.deadLetter = coalesceDeadLetter(this.deadLetter, task);');
    expect(QUEUE).toContain('withoutDeadLettersFor(this.deadLetter, entity)');
    expect(QUEUE).toContain('this.supersedeDeadLettersFor(newItem);');
    const enqueueAt = QUEUE.indexOf('private upsertQueuedTask(');
    const gateAt = QUEUE.indexOf('this.isDeleteBlocked(entityType, entityId)', enqueueAt);
    const pendingDeleteGateAt = QUEUE.indexOf("prev.operation === 'delete'", enqueueAt);
    const supersedeAt = QUEUE.indexOf('this.supersedeDeadLettersFor(newItem);', enqueueAt);
    expect(pendingDeleteGateAt).toBeGreaterThan(gateAt);
    expect(supersedeAt).toBeGreaterThan(pendingDeleteGateAt);
    expect(gateAt).toBeGreaterThan(enqueueAt);
    expect(supersedeAt).toBeGreaterThan(gateAt);
    expect(QUEUE).not.toContain('pgPerDeviceSettings');
    expect(QUEUE).not.toContain('isPerDeviceSettingOnEngine');
    expect(QUEUE).not.toContain('prunePerDeviceSetting');
  });

  it('drawer shows pull state (PG only) and the engine label in both places', () => {
    expect(DRAWER).toContain('data-sync-pull-state={pullState.status}');
    expect(DRAWER).toContain('{isPostgresEngine() && (');
    expect(DRAWER.split('syncErrorLabel(resolveDbEngine(), lang)')).toHaveLength(3); // 2 uses
    expect(DRAWER).not.toContain("pick('Firestore Operation Error:'");
    expect(DRAWER).not.toContain('data-wallet-pick-per-device');
  });

  it('Lin v7.7.91 legs intact: pending coalesce, idempotency, proxy gate', () => {
    expect(QUEUE).toContain('coalesceQueueTasks');
    expect(QUEUE).toContain('private upsertQueuedTask(');
    expect(QUEUE).toContain('newIdempotencyKey()');
    expect(QUEUE).toContain('getTaskIdempotencyKey');
    expect(read('../../lib/postgresApiClient.ts')).toContain("headers.set('Idempotency-Key', options.idempotencyKey)");
    expect(read('../../../functions/api/v2/[[path]].ts')).toContain('x-internal-proxy-secret');
    expect(read('../../../server/src/config.ts')).toContain('INTERNAL_PROXY_SECRET');
    expect(read('../../lib/queueDedupeIdempotency7791.test.ts')).toContain('coalesceQueueTasks');
  });

  it('backslash paths read the same files (Windows)', () => {
    expect(normPath('src\\hooks\\useCloudListeners.ts')).toBe('src/hooks/useCloudListeners.ts');
    expect(read('..\\..\\hooks\\useCloudListeners.ts')).toContain('createLedgerStampGate');
    expect(read('..\\..\\lib\\syncQueue.ts')).toContain('coalesceDeadLetter');
  });

  it('version 7.8.0 / 509, releasedAt untouched, 3 bullets, no admin/server wording', () => {
    const v = JSON.parse(read('../../../public/version.json'));
    expect(v.version).toBe('v7.8.9');
    expect(v.buildNumber).toBe(518);
    expect(v.releasedAt).toBe('2026-12-21T08:30:00.000Z');
    expect(v.changesMy).toHaveLength(3);
    expect(v.changesEn).toHaveLength(3);
    expect(JSON.stringify(v).toLowerCase()).not.toContain('admin');
    expect(JSON.stringify(v).toLowerCase()).not.toContain('server');
    expect(read('../../../public/sw.js')).toContain("const APP_VERSION = 'v7.8.9';");
    expect(read('../../../public/sw.js')).toContain("const ICON_CACHE_NAME = 'ngwesaryin-icons-v1';");
    expect(JSON.parse(read('../../../package.json')).version).toBe('7.8.9');
  });
});
