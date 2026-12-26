// [v7.7.72] Journal / Planner auto-refresh + token race.
//
// v7.7.70 made the LEDGER instant (SSE listener, light-check gate,
// reactive token branch in useCloudListeners), but journal/planner
// entries live in useJournal, which (a) only refetched on 'online'
// or a manual sync request, and (b) read the PG token once at
// effect time — a late token left notes on the Firestore branch all
// session. A note written on another device therefore still waited
// for manual sync / remount. Pinned here: the remote-change
// announcement, the coalesced (single-flight + throttled + trailing)
// journal refresh, the reactive token presence + latch in both
// journal effects, and the pending-local-edit protections the more
// frequent fetch relies on.
// Windows: source reads normalise CRLF; path comparisons normalise
// separators first (backslash case below).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  JOURNAL_REFRESH_MIN_INTERVAL_MS,
  LEDGER_CHANGED_EVENT,
  createCoalescedRefresh,
  dispatchLedgerChanged,
} from '../autoSync';

const read = (rel: string) =>
  readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const LISTENERS = read('../../hooks/useCloudListeners.ts');
const JOURNAL = read('../../hooks/useJournal.ts');

const flush = async () => {
  for (let i = 0; i < 6; i++) await Promise.resolve();
};

/** Manual clock + timers so throttle windows are exact, never slept. */
function harness() {
  let now = 0;
  let seq = 0;
  const timers = new Map<number, { fn: () => void; at: number }>();
  return {
    now: () => now,
    setTimer: (fn: () => void, ms: number) => {
      const id = ++seq;
      timers.set(id, { fn, at: now + ms });
      return id;
    },
    clearTimer: (id: number) => { timers.delete(id); },
    advance: (ms: number) => {
      now += ms;
      for (const [id, t] of [...timers.entries()]) {
        if (t.at <= now) {
          timers.delete(id);
          t.fn();
        }
      }
    },
    timerCount: () => timers.size,
  };
}

describe('ledger-changed announcement', () => {
  it('dispatches ngwe:ledger-changed with the reason', () => {
    const seen: any[] = [];
    dispatchLedgerChanged('sse', { dispatchEvent: (e: any) => { seen.push(e); } });
    expect(LEDGER_CHANGED_EVENT).toBe('ngwe:ledger-changed');
    expect(seen).toHaveLength(1);
    expect(seen[0].type).toBe('ngwe:ledger-changed');
    expect(seen[0].detail).toEqual({ reason: 'sse' });
  });

  it('a throwing target never breaks the pull that announced it', () => {
    expect(() =>
      dispatchLedgerChanged('focus', { dispatchEvent: () => { throw new Error('nope'); } }),
    ).not.toThrow();
  });

  it('every automatic remote-change pull announces; manual does not double-fire', () => {
    // SSE instant leg
    expect(LISTENERS).toContain("dispatchLedgerChanged('sse')");
    // light-check changed, its failure fallback, and the periodic full pull
    expect(LISTENERS).toContain("dispatchLedgerChanged('light-check')");
    expect(LISTENERS).toContain("dispatchLedgerChanged('light-check-failed')");
    expect(LISTENERS).toContain("dispatchLedgerChanged('interval-full')");
    // back-online, and focus/visible via the trigger reason
    expect(LISTENERS).toContain("dispatchLedgerChanged('online')");
    expect(LISTENERS).toContain('dispatchLedgerChanged(reason)');
    // The unchanged light-check stays silent: announcement sits
    // inside the changed branch, not on every 15s poll.
    const changedBranch = LISTENERS.slice(
      LISTENERS.indexOf('if (changed && !cancelled)'),
      LISTENERS.indexOf('.catch(() => {', LISTENERS.indexOf('if (changed && !cancelled)')),
    );
    expect(changedBranch).toContain("dispatchLedgerChanged('light-check')");
    // Manual sync: journal hears ngwe:pg-sync-request itself.
    expect(LISTENERS).toContain('const onSyncReq = () => autoSyncNow();');
  });
});

describe('coalesced journal refresh (no fetch storms, nothing dropped)', () => {
  it('an SSE burst coalesces to one fetch plus one trailing fetch', async () => {
    const h = harness();
    let runs = 0;
    const r = createCoalescedRefresh(async () => { runs++; }, h);
    for (let i = 0; i < 10; i++) r.request();
    await flush();
    expect(runs).toBe(1);
    // The burst is remembered, not dropped — but only after the window.
    h.advance(JOURNAL_REFRESH_MIN_INTERVAL_MS - 1);
    await flush();
    expect(runs).toBe(1);
    h.advance(1);
    await flush();
    expect(runs).toBe(2);
    // Nothing pending any more: time alone fetches nothing.
    h.advance(60_000);
    await flush();
    expect(runs).toBe(2);
  });

  it('a change landing during a slow fetch re-runs right after it', async () => {
    const h = harness();
    let runs = 0;
    let release: () => void = () => {};
    const r = createCoalescedRefresh(() => {
      runs++;
      return new Promise<void>((resolve) => { release = resolve; });
    }, h);
    r.request();
    expect(runs).toBe(1);
    r.request(); // remote note lands mid-fetch
    r.request();
    h.advance(JOURNAL_REFRESH_MIN_INTERVAL_MS + 5_000); // slow mobile data
    release();
    await flush();
    expect(runs).toBe(2); // trailing, immediate — window already passed
    release();
    await flush();
    expect(runs).toBe(2);
  });

  it('dispose cancels the trailing fetch and later requests (unmount)', async () => {
    const h = harness();
    let runs = 0;
    const r = createCoalescedRefresh(async () => { runs++; }, h);
    r.request();
    r.request();
    await flush();
    expect(h.timerCount()).toBe(1);
    r.dispose();
    expect(h.timerCount()).toBe(0);
    h.advance(60_000);
    r.request();
    await flush();
    expect(runs).toBe(1);
  });

  it('a failed fetch never wedges the refresher', async () => {
    const h = harness();
    let runs = 0;
    const r = createCoalescedRefresh(async () => {
      runs++;
      if (runs === 1) throw new Error('offline');
    }, h);
    r.request();
    await flush();
    h.advance(JOURNAL_REFRESH_MIN_INTERVAL_MS);
    r.request();
    await flush();
    expect(runs).toBe(2);
  });
});

describe('journal wiring', () => {
  it('PG month branch listens for ledger-changed and cleans up', () => {
    expect(JOURNAL).toContain('const refresher = createCoalescedRefresh(runPgFetch);');
    expect(JOURNAL).toContain('window.addEventListener(LEDGER_CHANGED_EVENT, onRefresh);');
    expect(JOURNAL).toContain('window.removeEventListener(LEDGER_CHANGED_EVENT, onRefresh);');
    expect(JOURNAL).toContain('refresher.dispose();');
    // Existing legs stay: back-online + manual sync request.
    expect(JOURNAL).toContain("window.addEventListener('online', onRefresh);");
    expect(JOURNAL).toContain("window.addEventListener('ngwe:pg-sync-request', onRefresh);");
    // The listener lives in the PG branch only — Firestore keeps
    // its realtime onSnapshot and gets no extra fetch.
    expect(JOURNAL.indexOf('LEDGER_CHANGED_EVENT, onRefresh')).toBeLessThan(
      JOURNAL.indexOf('const monthQuery = query('),
    );
  });

  it('pending local edits stay protected under the frequent fetch', () => {
    // Stale cloud copy of an entry being edited: local wins.
    expect(JOURNAL).toContain('if (baseRevision !== undefined && cloud.revision <= baseRevision)');
    // Both sides moved: keep both, lose nothing.
    expect(JOURNAL).toContain('preserveDivergentJournalEntry(local, cloud)');
    // Prune-by-absence never touches pending / in-flight entries.
    expect(JOURNAL).toContain('if (pending.has(id) || pendingBaseRef.current.has(id)) continue;');
    // Every auto-refresh still goes through that same merge.
    expect(JOURNAL).toContain('mergeCloudEntries(rows, range);');
  });

  it('late PG token: reactive presence + latch in both journal effects', () => {
    expect(JOURNAL).toContain('useSyncExternalStore(');
    expect(JOURNAL).toContain('subscribeAccessTokenPresence,');
    expect(JOURNAL).toContain('getHasAccessToken,');
    expect(JOURNAL).toContain('const pgBranchLatchRef = useRef<string | null>(null);');
    expect(JOURNAL).toContain('return pgBranchLatchRef.current === ownerUid;');
    // Month effect and tombstone effect both re-run on presence flips.
    expect(JOURNAL).toContain('}, [enabled, uid, isGuest, monthKey, mergeCloudEntries, hasPgToken]);');
    expect(JOURNAL).toContain('}, [enabled, uid, isGuest, commitEntries, hasPgToken]);');
    // Both branches decide through the latch, not a one-shot token read.
    expect(JOURNAL).toContain('if (isPgJournalActive(ownerUid)) {');
    expect(JOURNAL).toContain('if (isPgJournalActive(uid as string)) return;');
  });

  it('windows backslash paths normalise before comparison', () => {
    const norm = (p: string) => p.replace(/\\/g, '/');
    expect(norm('D:\\Ngwesaryin\\src\\hooks\\useJournal.ts').endsWith('hooks/useJournal.ts')).toBe(true);
    expect(norm('D:\\Ngwesaryin\\src\\utils\\autoSync.ts').endsWith('utils/autoSync.ts')).toBe(true);
  });

  it('version v7.7.86 / build 495, bullets, no restricted keywords', () => {
    const v = JSON.parse(read('../../../public/version.json'));
    expect(v.version).toBe('v7.8.8');
    expect(v.buildNumber).toBe(517);
    expect(v.releasedAt).toBe('2026-12-21T08:30:00.000Z');
    expect(v.changesMy).toHaveLength(3);
    expect(v.changesEn).toHaveLength(3);
    const text = JSON.stringify([v.changesMy, v.changesEn]).toLowerCase();
    for (const banned of ['admin', 'server', 'postgres', 'firebase', '403', 'serialize']) {
      expect(text).not.toContain(banned);
    }
    expect(read('../../../public/sw.js')).toContain("const APP_VERSION = 'v7.8.8';");
    expect(JSON.parse(read('../../../package.json')).version).toBe('7.8.8');
  });
});
