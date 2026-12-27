import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  token: null as string | null,
  refreshInFlight: false,
  routed: false,
  routeCalls: 0,
  setDocCalls: 0,
  enqueued: [] as Array<{ entityType: string; entityId: string; targetUid: string; data?: unknown }>,
}));

vi.mock('./dbEngine', () => ({
  isPostgresEngine: () => true,
}));

vi.mock('./postgresApiClient', () => ({
  getInMemoryAccessToken: () => state.token,
  isAccessTokenRefreshInFlight: () => state.refreshInFlight,
}));

vi.mock('./postgresDocRouter', () => ({
  canRouteDocToPostgres: () => Boolean(state.token) && !state.refreshInFlight,
  routeSetDocToPostgres: async () => {
    state.routeCalls += 1;
    return state.routed;
  },
  routeDeleteDocToPostgres: async () => {
    state.routeCalls += 1;
    return state.routed;
  },
}));

vi.mock('./syncQueue', () => ({
  syncQueue: {
    isDeleteBlocked: () => false,
    enqueue: (entityType: string, entityId: string, _op: string, targetUid: string, data?: unknown) => {
      state.enqueued.push({ entityType, entityId, targetUid, data });
      return 'queued';
    },
    enqueueTxDelete: () => 'queued-delete',
    removeUpsertOnly: () => {},
  },
}));

vi.mock('firebase/firestore', async () => {
  const actual = await vi.importActual<typeof import('firebase/firestore')>('firebase/firestore');
  return {
    ...actual,
    setDoc: async () => {
      state.setDocCalls += 1;
    },
    updateDoc: async () => {
      state.setDocCalls += 1;
    },
    deleteDoc: async () => {
      state.setDocCalls += 1;
    },
  };
});

describe('postgres writes never fall through to Firestore', () => {
  beforeEach(() => {
    state.token = null;
    state.refreshInFlight = false;
    state.routed = false;
    state.routeCalls = 0;
    state.setDocCalls = 0;
    state.enqueued = [];
  });

  it('enqueues and skips Firestore when the access token is missing', async () => {
    const { safeSetDoc } = await import('./firebase');
    const ok = await safeSetDoc(
      { path: 'users/user_1/transactions/tx_1' },
      { id: 'tx_1', amount: 10, walletId: 'cash', type: 'expense', date: '2026-12-15' },
    );
    expect(ok).toBe(false);
    expect(state.routeCalls).toBe(0);
    expect(state.setDocCalls).toBe(0);
    expect(state.enqueued).toEqual([
      {
        entityType: 'transactions',
        entityId: 'tx_1',
        targetUid: 'user_1',
        data: { id: 'tx_1', amount: 10, walletId: 'cash', type: 'expense', date: '2026-12-15' },
      },
    ]);
  });

  it('enqueues and skips Firestore while refresh is in flight', async () => {
    state.token = 'access-token';
    state.refreshInFlight = true;
    const { safeSetDoc } = await import('./firebase');
    const ok = await safeSetDoc(
      { path: 'users/user_1/wallets/cash' },
      { id: 'cash', name: 'Cash' },
    );
    expect(ok).toBe(false);
    expect(state.routeCalls).toBe(0);
    expect(state.setDocCalls).toBe(0);
    expect(state.enqueued).toEqual([
      { entityType: 'wallets', entityId: 'cash', targetUid: 'user_1', data: { id: 'cash', name: 'Cash' } },
    ]);
  });

  it('enqueues and skips Firestore when the router cannot handle the path', async () => {
    state.token = 'access-token';
    state.routed = false;
    const { safeSetDoc } = await import('./firebase');
    const ok = await safeSetDoc(
      { path: 'users/user_1/transactions/tx_2' },
      { id: 'tx_2', amount: 4, walletId: 'cash', type: 'expense', date: '2026-12-15' },
    );
    expect(ok).toBe(false);
    expect(state.routeCalls).toBe(1);
    expect(state.setDocCalls).toBe(0);
    expect(state.enqueued).toEqual([
      {
        entityType: 'transactions',
        entityId: 'tx_2',
        targetUid: 'user_1',
        data: { id: 'tx_2', amount: 4, walletId: 'cash', type: 'expense', date: '2026-12-15' },
      },
    ]);
  });

  it('does not queue a partial update as a full-document upsert', async () => {
    const { safeUpdateDoc } = await import('./firebase');
    const ok = await safeUpdateDoc(
      { path: 'users/user_1/transactions/tx_3' },
      { note: 'partial-only' },
    );
    expect(ok).toBe(false);
    expect(state.setDocCalls).toBe(0);
    expect(state.enqueued).toEqual([]);
  });

  it('queues a failed shared-wallet write and skips Firestore', async () => {
    state.token = `hdr.${btoa(JSON.stringify({ sub: 'user_1' }))}.sig`;
    state.routed = false;
    const { safeSetDoc } = await import('./firebase');
    const ok = await safeSetDoc(
      { path: 'sharedWallets/user_1_wallet_cash' },
      { id: 'cash', name: 'Shared Cash', originalId: 'cash' },
    );
    expect(ok).toBe(false);
    expect(state.setDocCalls).toBe(0);
    expect(state.enqueued).toEqual([
      {
        entityType: 'sharedWallets',
        entityId: 'user_1_wallet_cash',
        targetUid: 'user_1',
        data: { id: 'cash', name: 'Shared Cash', originalId: 'cash' },
      },
    ]);
  });

  it('records postgres delete intent and does not fall through to Firestore', async () => {
    state.token = null;
    const { safeDeleteDoc } = await import('./firebase');
    const ok = await safeDeleteDoc({ path: 'users/user_1/transactions/tx_del' });
    expect(ok).toBe(false);
    expect(state.setDocCalls).toBe(0);
  });
});
