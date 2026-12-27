import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  token: null as string | null,
  refreshInFlight: false,
  routed: false,
  routeCalls: 0,
  setDocCalls: 0,
  enqueued: [] as Array<{ entityType: string; entityId: string; targetUid: string }>,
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
    enqueue: (entityType: string, entityId: string, _op: string, targetUid: string) => {
      state.enqueued.push({ entityType, entityId, targetUid });
      return 'queued';
    },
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
      { id: 'tx_1', amount: 10 },
    );
    expect(ok).toBe(false);
    expect(state.routeCalls).toBe(0);
    expect(state.setDocCalls).toBe(0);
    expect(state.enqueued).toEqual([{ entityType: 'transactions', entityId: 'tx_1', targetUid: 'user_1' }]);
  });

  it('enqueues and skips Firestore while refresh is in flight', async () => {
    state.token = 'access-token';
    state.refreshInFlight = true;
    const { safeSetDoc } = await import('./firebase');
    const ok = await safeSetDoc(
      { path: 'users/user_1/wallets/cash' },
      { id: 'cash' },
    );
    expect(ok).toBe(false);
    expect(state.routeCalls).toBe(0);
    expect(state.setDocCalls).toBe(0);
    expect(state.enqueued).toEqual([{ entityType: 'wallets', entityId: 'cash', targetUid: 'user_1' }]);
  });

  it('enqueues and skips Firestore when the router cannot handle the path', async () => {
    state.token = 'access-token';
    state.routed = false;
    const { safeSetDoc } = await import('./firebase');
    const ok = await safeSetDoc(
      { path: 'users/user_1/transactions/tx_2' },
      { id: 'tx_2' },
    );
    expect(ok).toBe(false);
    expect(state.routeCalls).toBe(1);
    expect(state.setDocCalls).toBe(0);
    expect(state.enqueued).toEqual([{ entityType: 'transactions', entityId: 'tx_2', targetUid: 'user_1' }]);
  });
});
