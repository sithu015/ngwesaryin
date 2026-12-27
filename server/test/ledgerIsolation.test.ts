import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../src/app.js';
import { getPool, getRedis } from '../src/db.js';

interface Session {
  accessToken: string;
  userId: string;
  email: string;
}

async function register(label: string): Promise<Session> {
  const email = `${label}-${randomUUID()}@example.test`;
  const res = await app.request('/api/v2/auth/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: 'correct-horse', displayName: label }),
  });
  const body = await res.json();
  expect(res.status, JSON.stringify(body)).toBe(201);
  expect(body.accessToken).toBeTruthy();
  expect(body.user?.uid).toBeTruthy();
  return { accessToken: body.accessToken, userId: body.user.uid, email };
}

function authHeaders(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
}

beforeAll(async () => {
  await getRedis().flushdb();
});

afterAll(async () => {
  await getPool().end().catch(() => {});
  getRedis().disconnect();
});

describe('PostgreSQL /api/v2 authorization and ledger math', () => {
  it('rejects ledger reads without a bearer token', async () => {
    const res = await app.request('/api/v2/ledger/state');
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe('AUTH_REQUIRED');
  });

  it('rejects a forged bearer token', async () => {
    const res = await app.request('/api/v2/ledger/state', {
      headers: { authorization: 'Bearer not-a-real-token' },
    });
    expect(res.status).toBe(401);
  });

  it('logs a registered account in and returns its own ledger', async () => {
    const account = await register('login');
    const login = await app.request('/api/v2/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: account.email, password: 'correct-horse' }),
    });
    const loginBody = await login.json();
    expect(login.status, JSON.stringify(loginBody)).toBe(200);
    expect(loginBody.accessToken).toBeTruthy();

    const state = await app.request('/api/v2/ledger/state', {
      headers: authHeaders(loginBody.accessToken),
    });
    expect(state.status).toBe(200);
    const snapshot = await state.json();
    expect(Array.isArray(snapshot.wallets)).toBe(true);
    expect(snapshot.wallets.some((wallet: { id: string }) => wallet.id === 'cash')).toBe(true);
  });

  it('keeps one account from reading or writing another account ledger', async () => {
    const alice = await register('alice');
    const bob = await register('bob');
    const marker = `alice-only-${randomUUID()}`;

    const posted = await app.request('/api/v2/ledger/transactions', {
      method: 'POST',
      headers: { ...authHeaders(alice.accessToken), 'x-idempotency-key': randomUUID() },
      body: JSON.stringify({
        id: `tx_${randomUUID()}`,
        walletId: 'cash',
        type: 'expense',
        amount: 1250,
        category: 'cat_expense_other',
        date: '2026-10-02',
        note: marker,
      }),
    });
    const postedBody = await posted.json();
    expect(posted.status, JSON.stringify(postedBody)).toBe(201);

    const aliceState = await app.request('/api/v2/ledger/state', { headers: authHeaders(alice.accessToken) });
    const aliceSnap = await aliceState.json();
    expect(aliceState.status).toBe(200);
    expect(aliceSnap.transactions.some((tx: { note?: string }) => tx.note === marker)).toBe(true);

    const bobState = await app.request('/api/v2/ledger/state', { headers: authHeaders(bob.accessToken) });
    const bobSnap = await bobState.json();
    expect(bobState.status).toBe(200);
    expect(bobSnap.transactions.some((tx: { note?: string }) => tx.note === marker)).toBe(false);
    expect(bobSnap.transactions.every((tx: { userId?: string }) => !tx.userId || tx.userId === bob.userId)).toBe(true);

    const crossWrite = await app.request('/api/v2/ledger/transactions', {
      method: 'POST',
      headers: { ...authHeaders(bob.accessToken), 'x-idempotency-key': randomUUID() },
      body: JSON.stringify({
        walletId: 'cash',
        workspaceOwnerId: alice.userId,
        type: 'expense',
        amount: 50,
        category: 'cat_expense_other',
        date: '2026-10-03',
        note: 'bob-should-not-write-alice',
      }),
    });
    expect(crossWrite.status).toBe(403);

    const aliceAgain = await app.request('/api/v2/ledger/state', { headers: authHeaders(alice.accessToken) });
    const aliceAfter = await aliceAgain.json();
    expect(
      aliceAfter.transactions.some((tx: { note?: string }) => tx.note === 'bob-should-not-write-alice'),
    ).toBe(false);
  });

  it('returns server-formatted NUMERIC totals that stay exact for 0.1 + 0.2', async () => {
    const account = await register('numeric');
    for (const amount of [0.1, 0.2]) {
      const posted = await app.request('/api/v2/ledger/transactions', {
        method: 'POST',
        headers: { ...authHeaders(account.accessToken), 'x-idempotency-key': randomUUID() },
        body: JSON.stringify({
          walletId: 'cash',
          type: 'expense',
          amount,
          category: 'cat_expense_other',
          date: '2026-10-04',
        }),
      });
      const body = await posted.json();
      expect(posted.status, JSON.stringify(body)).toBe(201);
    }

    const trial = await app.request('/api/v2/ledger/trial-balance', {
      headers: authHeaders(account.accessToken),
    });
    const balance = await trial.json();
    expect(trial.status, JSON.stringify(balance)).toBe(200);
    expect(typeof balance.totalDebits).toBe('string');
    expect(typeof balance.totalCredits).toBe('string');
    expect(balance.totalDebits).toBe(balance.totalCredits);
    expect(balance.balanced).toBe(true);
    expect(balance.totalDebits).toMatch(/^\d+\.\d{4}$/);
    // 0.1 + 0.2 is 0.3000 in NUMERIC. A JavaScript Number sum is not 0.3.
    expect(0.1 + 0.2).not.toBe(0.3);
    expect(balance.totalDebits).toBe('0.3000');
    expect(balance.entryCount).toBe(2);
  });
});
