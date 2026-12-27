import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  token: 'token' as string | null,
  routed: false,
  enqueued: [] as Array<{ entityType: string; entityId: string; targetUid: string; data?: unknown }>,
}));

vi.mock('firebase/app', () => ({
  initializeApp: () => ({}),
}));

vi.mock('firebase/auth', () => ({
  getAuth: () => ({ currentUser: { uid: 'pg-user' } }),
  GoogleAuthProvider: class {
    setCustomParameters() {}
  },
}));

vi.mock('firebase/firestore', () => ({
  initializeFirestore: () => ({}),
  getFirestore: () => ({}),
  persistentLocalCache: () => ({}),
  persistentMultipleTabManager: () => ({}),
  persistentSingleTabManager: () => ({}),
  enableNetwork: async () => {},
  disableNetwork: async () => {},
  setDoc: vi.fn(),
  deleteDoc: vi.fn(),
  updateDoc: vi.fn(),
}));

vi.mock('@/firebase-applet-config.json', () => ({
  default: {},
}));

vi.mock('./dbEngine', () => ({
  isPostgresEngine: () => true,
}));

vi.mock('./postgresApiClient', () => ({
  getInMemoryAccessToken: () => state.token,
}));

vi.mock('./postgresDocRouter', () => ({
  canRouteDocToPostgres: () => Boolean(state.token),
  routeSetDocToPostgres: async () => state.routed,
  isPostgresOwnedPath: (path: string) => path.startsWith('users/') || path.startsWith('sharedWallets/'),
}));

vi.mock('./syncQueue', () => ({
  syncQueue: {
    enqueue: (entityType: string, entityId: string, _op: string, targetUid: string, data?: unknown) => {
      state.enqueued.push({ entityType, entityId, targetUid, data });
      return 'queued';
    },
  },
}));

vi.mock('../utils/pgIdentity', () => ({
  getOwnPgUid: () => 'pg-user',
}));

vi.mock('../utils/autoSync', () => ({
  dispatchCloudTxConfirmed: () => {},
}));

vi.mock('../utils/queueDedupe', () => ({
  newIdempotencyKey: () => 'idem-1',
}));

vi.mock('../utils/identity', () => ({
  generateEntityId: () => 'id-1',
}));

import { safeSetDoc, safeUpdateDoc } from './firebase';

beforeEach(() => {
  state.token = 'token';
  state.routed = false;
  state.enqueued = [];
});

describe('postgres write retries', () => {
  it('queues a full shared-wallet transaction when the Postgres write fails', async () => {
    const ok = await safeSetDoc(
      { path: 'sharedWallets/owner_wallet_cash/transactions/tx1' },
      { id: 'tx1', amount: 100, type: 'expense', date: '2026-12-15', walletId: 'cash' },
    );
    expect(ok).toBe(false);
    expect(state.enqueued).toEqual([
      expect.objectContaining({
        entityType: 'sharedWallets',
        entityId: 'owner_wallet_cash/transactions/tx1',
        targetUid: 'pg-user',
      }),
    ]);
  });

  it('does not queue a partial update as an upsert', async () => {
    const ok = await safeUpdateDoc(
      { path: 'users/pg-user/transactions/tx1' },
      { note: 'partial' },
    );
    expect(ok).toBe(false);
    expect(state.enqueued).toEqual([]);
  });
});
