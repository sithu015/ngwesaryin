import { beforeAll, describe, expect, it } from 'vitest';
import { Redis } from 'ioredis';
import pg from 'pg';

const VICTIM_NOTE = 'VICTIM_SECRET_NOTE_DO_NOT_LEAK';
const VICTIM_TX_ID = 'tx_victim_cash_expense';
const TODAY = '2026-12-15';

type Session = {
  accessToken: string;
  userId: string;
  email: string;
};

let app: { request: (input: string, init?: RequestInit) => Response | Promise<Response> };
let userA: Session;
let userB: Session;

async function readJson(res: Response): Promise<any> {
  const text = await res.text();
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return { raw: text };
  }
}

function assertNoVictimLeak(payload: unknown): void {
  const serialized = JSON.stringify(payload ?? null);
  expect(serialized).not.toContain(VICTIM_NOTE);
  expect(serialized).not.toContain('12345');
}

async function api(
  path: string,
  opts: { method?: string; token?: string; body?: unknown } = {},
): Promise<{ status: number; body: any }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  const res = await app.request(path, {
    method: opts.method || 'GET',
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  return { status: res.status, body: await readJson(res) };
}

async function register(email: string): Promise<Session> {
  const res = await api('/auth/register', {
    method: 'POST',
    body: { email, password: 'correct-horse', displayName: email.split('@')[0] },
  });
  expect(res.status).toBe(201);
  expect(res.body.accessToken).toBeTruthy();
  expect(res.body.user?.uid).toBeTruthy();
  return { accessToken: res.body.accessToken, userId: res.body.user.uid, email };
}

beforeAll(async () => {
  const redis = new Redis(process.env.REDIS_URL || 'redis://127.0.0.1:6379');
  await redis.flushdb();
  await redis.quit();

  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  await pool.query('SELECT 1');
  await pool.end();

  ({ app } = await import('./index.js'));

  const stamp = Date.now();
  userA = await register(`usera.${stamp}@example.com`);
  userB = await register(`userb.${stamp}@example.com`);

  const created = await api('/ledger/transactions', {
    method: 'POST',
    token: userB.accessToken,
    body: {
      id: VICTIM_TX_ID,
      walletId: 'cash',
      type: 'expense',
      amount: 12345,
      category: 'cat_expense_other',
      date: TODAY,
      note: VICTIM_NOTE,
      currency: 'MMK',
    },
  });
  expect(created.status).toBe(201);

  const shared = await api('/domains/shared-wallets/share', {
    method: 'POST',
    token: userB.accessToken,
    body: {
      walletId: 'cash',
      name: 'Victim Cash',
      members: [],
    },
  });
  expect(shared.status).toBe(200);
  expect(shared.body.sharedDocId).toBe(`${userB.userId}_wallet_cash`);
});

describe('cross-account ledger isolation', () => {
  it('does not return User B ledger state or the secret note to User A', async () => {
    const state = await api(`/ledger/state?workspaceId=${encodeURIComponent(userB.userId)}`, {
      token: userA.accessToken,
    });
    expect(state.status).toBe(200);
    assertNoVictimLeak(state.body);
    const ids = (state.body.transactions || []).map((tx: { id: string }) => tx.id);
    expect(ids).not.toContain(VICTIM_TX_ID);
  });

  it('rejects a version-conflict probe against User B and leaks no decrypted row', async () => {
    const res = await api(`/ledger/transactions/${VICTIM_TX_ID}`, {
      method: 'PUT',
      token: userA.accessToken,
      body: {
        workspaceOwnerId: userB.userId,
        walletId: 'cash',
        type: 'expense',
        amount: 1,
        expectedVersion: 0,
        note: 'attacker-probe',
      },
    });
    expect([403, 404]).toContain(res.status);
    expect(res.body.current).toBeUndefined();
    assertNoVictimLeak(res.body);
  });

  it('rejects User A updating User B transaction', async () => {
    const res = await api(`/ledger/transactions/${VICTIM_TX_ID}`, {
      method: 'PUT',
      token: userA.accessToken,
      body: {
        workspaceOwnerId: userB.userId,
        walletId: 'cash',
        type: 'expense',
        amount: 999,
        note: 'attacker-update',
      },
    });
    expect([403, 404]).toContain(res.status);
    assertNoVictimLeak(res.body);

    const victim = await api('/ledger/state', { token: userB.accessToken });
    const row = (victim.body.transactions || []).find((tx: { id: string }) => tx.id === VICTIM_TX_ID);
    expect(row?.note).toBe(VICTIM_NOTE);
    expect(Number(row?.amount)).toBe(12345);
  });

  it('rejects User A upserting over User B transaction id', async () => {
    const res = await api('/ledger/transactions/upsert', {
      method: 'POST',
      token: userA.accessToken,
      body: {
        id: VICTIM_TX_ID,
        workspaceOwnerId: userB.userId,
        walletId: 'cash',
        type: 'expense',
        amount: 50,
        note: 'attacker-upsert',
        date: TODAY,
      },
    });
    expect([403, 404]).toContain(res.status);
    assertNoVictimLeak(res.body);
  });

  it('rejects User A deleting User B transaction', async () => {
    const res = await api(
      `/ledger/transactions/${VICTIM_TX_ID}?workspaceId=${encodeURIComponent(userB.userId)}`,
      { method: 'DELETE', token: userA.accessToken },
    );
    expect([403, 404]).toContain(res.status);
    assertNoVictimLeak(res.body);

    const victim = await api('/ledger/state', { token: userB.accessToken });
    const row = (victim.body.transactions || []).find((tx: { id: string }) => tx.id === VICTIM_TX_ID);
    expect(row?.id).toBe(VICTIM_TX_ID);
    expect(row?.note).toBe(VICTIM_NOTE);
  });

  it('does not treat a suffix wallet id as User B cash wallet', async () => {
    const sharedDocId = `${userB.userId}_wallet_cash`;
    const invite = await api('/domains/shared-wallets/share', {
      method: 'POST',
      token: userB.accessToken,
      body: {
        walletId: 'cash',
        sharedDocId,
        name: 'Victim Cash',
        members: [
          {
            email: userA.email,
            role: 'viewer',
            permissions: {
              canView: true,
              canAddIncome: false,
              canEditIncome: false,
              canDeleteIncome: false,
              canAddExpense: false,
              canEditExpense: false,
              canDeleteExpense: false,
            },
          },
        ],
      },
    });
    expect(invite.status).toBe(200);

    const suffix = await api(`/ledger/transactions/${VICTIM_TX_ID}`, {
      method: 'PUT',
      token: userA.accessToken,
      body: {
        workspaceOwnerId: userB.userId,
        walletId: 'notcash',
        type: 'expense',
        amount: 1,
        expectedVersion: 0,
      },
    });
    expect([403, 404]).toContain(suffix.status);
    expect(suffix.body.current).toBeUndefined();
    assertNoVictimLeak(suffix.body);

    const exactButViewer = await api(`/ledger/transactions/${VICTIM_TX_ID}`, {
      method: 'PUT',
      token: userA.accessToken,
      body: {
        workspaceOwnerId: userB.userId,
        walletId: 'cash',
        type: 'expense',
        amount: 1,
        expectedVersion: 0,
      },
    });
    expect([403, 404]).toContain(exactButViewer.status);
    expect(exactButViewer.body.current).toBeUndefined();
    assertNoVictimLeak(exactButViewer.body);
  });
});

describe('shared-wallet share ownership', () => {
  it('rejects User A rewriting members of User B shared workspace', async () => {
    const sharedDocId = `${userB.userId}_wallet_cash`;
    const before = await api('/domains/shared-wallets/share', {
      method: 'POST',
      token: userA.accessToken,
      body: {
        walletId: 'cash',
        sharedDocId,
        name: 'Hijacked Cash',
        members: [{ email: userA.email, role: 'owner' }],
      },
    });
    expect([403, 409]).toContain(before.status);
    assertNoVictimLeak(before.body);

    const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
    const ws = await pool.query<{ owner_id: string; name: string }>(
      'SELECT owner_id, name FROM public.shared_workspaces WHERE id = $1',
      [sharedDocId],
    );
    const members = await pool.query<{ member_account_id: string | null; role: string }>(
      'SELECT member_account_id, role FROM public.shared_workspace_members WHERE shared_workspace_id = $1',
      [sharedDocId],
    );
    await pool.end();

    expect(ws.rows[0]?.owner_id).toBe(userB.userId);
    expect(ws.rows[0]?.name).toBe('Victim Cash');
    const attacker = members.rows.find((row) => row.member_account_id === userA.userId);
    expect(attacker?.role).toBe('viewer');
  });
});
