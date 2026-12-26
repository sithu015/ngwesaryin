import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  getSyncPullState,
  recordSyncPull,
  resetSyncPullStateForTest,
  subscribeSyncPullState,
  type SyncPullState,
} from '../syncPullState';
import { CURRENT_APP_VERSION, CURRENT_BUILD_NUMBER, VERSION_HISTORY } from '../../data/versionHistory';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

// [v7.8.9] Regression: auto-pull kept syncing (live ledger/state
// fetches) but the displayed last Sync time froze at the last manual
// pull/push, because runPgHydrate only recorded syncPullState and
// never touched lastSyncedAt / ngwe_last_synced. AuthContext now
// subscribes: live pull moves the display, cached/failed never do.
describe('v7.8.9 last Sync time follows auto-pull', () => {
  beforeEach(() => resetSyncPullStateForTest());

  it('live pull notifies subscribers with lastLiveAt; cached/failed do not fake it', () => {
    const seen: SyncPullState[] = [];
    const unsub = subscribeSyncPullState((pull) => seen.push(pull));
    const t0 = new Date(2026, 11, 27, 3, 56).getTime();

    recordSyncPull({ ok: true }, t0);
    expect(seen.at(-1)).toEqual({ status: 'live', at: t0, lastLiveAt: t0 });

    recordSyncPull({ ok: true, fromCache: true }, t0 + 60_000);
    expect(seen.at(-1)?.status).toBe('cached');
    expect(seen.at(-1)?.lastLiveAt).toBe(t0);

    recordSyncPull({ ok: false }, t0 + 120_000);
    expect(seen.at(-1)?.status).toBe('failed');
    expect(seen.at(-1)?.lastLiveAt).toBe(t0);
    expect(getSyncPullState().lastLiveAt).toBe(t0);

    unsub();
    recordSyncPull({ ok: true }, t0 + 180_000);
    expect(seen).toHaveLength(3);
  });

  it('AuthContext subscribes and moves lastSyncedAt only on live', () => {
    const auth = read('src/context/AuthContext.tsx');
    expect(auth).toContain(
      "import { subscribeSyncPullState } from '../utils/syncPullState';",
    );
    expect(auth).toContain('useEffect(() => subscribeSyncPullState((pull) => {');
    expect(auth).toContain(
      "if (pull.status !== 'live' || !pull.lastLiveAt) return;",
    );
    expect(auth).toContain('setLastSyncedAt(at);');
    expect(auth).toContain(
      "safeSetItem('ngwe_last_synced', at.toISOString());",
    );
    const listeners = read('src/hooks/useCloudListeners.ts');
    expect(listeners).toContain('recordSyncPull({ ok: !fromCache, fromCache });');
    expect(listeners).toContain('recordSyncPull({ ok: false });');
  });

  it('version v7.8.9/518, changelog has no banned words', () => {
    expect(CURRENT_APP_VERSION).toBe('v7.8.9');
    expect(CURRENT_BUILD_NUMBER).toBe(518);
    expect(VERSION_HISTORY[0].version).toBe('v7.8.9');
    expect(VERSION_HISTORY[0].buildNumber).toBe(518);
    expect(VERSION_HISTORY[1].version).toBe('v7.8.8');
    expect(VERSION_HISTORY[1].buildNumber).toBe(517);
    const top = VERSION_HISTORY[0];
    const text = [
      top.titleMy, top.titleEn, top.descriptionMy, top.descriptionEn,
      ...top.changesMy, ...top.changesEn,
    ].join(' ').toLowerCase();
    for (const banned of ['admin', 'server', 'postgres', 'firebase', '403', 'serialize']) {
      expect(text).not.toContain(banned);
    }
  });
});
