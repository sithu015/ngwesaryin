import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Redis } from 'ioredis';
import pg from 'pg';
import { withTenantTx } from './db.js';
import { ledgerPostFailure } from './routes/ledger.js';

type Session = { accessToken: string; userId: string; email: string; cookie?: string };

let app: { request: (input: string, init?: RequestInit) => Response | Promise<Response> };

async function readJson(res: Response): Promise<any> {
  const text = await res.text();
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return { raw: text };
  }
}

async function api(
  path: string,
  opts: { method?: string; token?: string; body?: unknown; cookie?: string } = {},
): Promise<{ status: number; body: any; cookie?: string }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.cookie) headers.Cookie = opts.cookie;
  const res = await app.request(path, {
    method: opts.method || 'GET',
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const setCookie = res.headers.get('set-cookie') || '';
  const cookie = setCookie.split(';')[0] || undefined;
  return { status: res.status, body: await readJson(res), cookie };
}

async function register(email: string, password = 'correct-horse'): Promise<Session> {
  const res = await api('/auth/register', {
    method: 'POST',
    body: { email, password, displayName: email.split('@')[0] },
  });
  expect(res.status).toBe(201);
  return { accessToken: res.body.accessToken, userId: res.body.user.uid, email, cookie: res.cookie };
}

async function flushRedis(): Promise<void> {
  const redis = new Redis(process.env.REDIS_URL || 'redis://127.0.0.1:6379');
  await redis.flushdb();
  redis.disconnect();
}

beforeAll(async () => {
  await flushRedis();
  ({ app } = await import('./index.js'));
});

beforeEach(async () => {
  await flushRedis();
});

describe('live authorization isolation', () => {
  it('runs tenant transactions as ngwesaryin_app and hides another account journal', async () => {
    const stamp = Date.now();
    const owner = await register(`owner.${stamp}@example.com`);
    const stranger = await register(`stranger.${stamp}@example.com`);

    const created = await api('/ledger/transactions', {
      method: 'POST',
      token: owner.accessToken,
      body: {
        id: `tx_rls_${stamp}`,
        walletId: 'cash',
        type: 'expense',
        amount: 500,
        category: 'cat_expense_other',
        date: '2026-12-15',
        note: 'owner-only-note',
        currency: 'MMK',
      },
    });
    expect(created.status).toBe(201);

    const seen = await withTenantTx({ userId: stranger.userId }, async (client) => {
      const role = await client.query<{ current_user: string }>('SELECT current_user');
      const rows = await client.query('SELECT id FROM public.journal_entries WHERE owner_id = $1', [owner.userId]);
      return { role: role.rows[0]?.current_user, count: rows.rowCount };
    });
    expect(seen.role).toBe('ngwesaryin_app');
    expect(seen.count).toBe(0);
  });

  it('lets a shared member post an expense', async () => {
    const stamp = Date.now();
    const owner = await register(`shareowner.${stamp}@example.com`);
    const member = await register(`sharemember.${stamp}@example.com`);
    const shared = await api('/domains/shared-wallets/share', {
      method: 'POST',
      token: owner.accessToken,
      body: {
        walletId: 'cash',
        name: 'Shared Cash',
        members: [
          {
            email: member.email,
            role: 'editor',
            permissions: {
              canView: true,
              canAddIncome: true,
              canEditIncome: true,
              canDeleteIncome: true,
              canAddExpense: true,
              canEditExpense: true,
              canDeleteExpense: true,
            },
          },
        ],
      },
    });
    expect(shared.status).toBe(200);

    const posted = await api('/ledger/transactions', {
      method: 'POST',
      token: member.accessToken,
      body: {
        id: `tx_shared_${stamp}`,
        walletId: 'cash',
        workspaceOwnerId: owner.userId,
        type: 'expense',
        amount: 250,
        category: 'cat_expense_other',
        date: '2026-12-15',
        note: 'member-posted',
        currency: 'MMK',
      },
    });
    expect(posted.status).toBe(201);
  });

  it('writes a backdated 2025 journal entry', async () => {
    const stamp = Date.now();
    const owner = await register(`backdate.${stamp}@example.com`);
    const created = await api('/ledger/transactions', {
      method: 'POST',
      token: owner.accessToken,
      body: {
        id: `tx_old_${stamp}`,
        walletId: 'cash',
        type: 'expense',
        amount: 200,
        category: 'cat_expense_other',
        date: '2025-06-15',
        currency: 'MMK',
      },
    });
    expect(created.status).toBe(201);
  });

  it('rejects a shared wallet id the caller does not own', async () => {
    const stamp = Date.now();
    const victim = await register(`victim.${stamp}@example.com`);
    const attacker = await register(`attacker.${stamp}@example.com`);
    const stolen = await api('/domains/shared-wallets/share', {
      method: 'POST',
      token: attacker.accessToken,
      body: {
        walletId: 'cash',
        sharedDocId: `${victim.userId}_wallet_cash`,
        name: 'Stolen',
        members: [],
      },
    });
    expect(stolen.status).toBe(403);
    expect(stolen.body.error).toBe('SHARED_WALLET_ID_FORBIDDEN');
  });

  it('hides another account wrapped key under the app role', async () => {
    const stamp = Date.now();
    const owner = await register(`keys.${stamp}@example.com`);
    const stranger = await register(`keys2.${stamp}@example.com`);
    const seen = await withTenantTx({ userId: stranger.userId }, async (client) => {
      const rows = await client.query('SELECT owner_id FROM security.user_keys WHERE owner_id = $1', [owner.userId]);
      return rows.rowCount;
    });
    expect(seen).toBe(0);
  });

  it('promotes a password master admin on login', async () => {
    const password = 'correct-horse';
    const existing = await api('/auth/login', {
      method: 'POST',
      body: { email: 'master-admin@example.com', password },
    });
    const userId = existing.status === 200
      ? existing.body.user.uid
      : (await register('master-admin@example.com', password)).userId;
    const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
    await pool.query(
      `UPDATE public.accounts SET email_verified = false, is_admin = false WHERE id = $1`,
      [userId],
    );
    await pool.end();

    const login = await api('/auth/login', {
      method: 'POST',
      body: { email: 'master-admin@example.com', password },
    });
    expect(login.status).toBe(200);
    expect(login.body.user.isAdmin).toBe(true);
    expect(login.body.user.emailVerified).toBe(true);
  });

  it('omits raw ledger exception text in production', () => {
    const payload = ledgerPostFailure({ message: 'relation journal_entries_2028_01 does not exist' }, 'production');
    expect(payload).toEqual({ error: 'LEDGER_POST_FAILED' });
  });
});
