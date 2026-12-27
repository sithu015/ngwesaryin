import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Redis } from 'ioredis';
import pg from 'pg';
import { withTenantTx } from './db.js';
import { secretsMatch } from './index.js';

type Session = { accessToken: string; userId: string; email: string };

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
  opts: { method?: string; token?: string; body?: unknown; headers?: Record<string, string> } = {},
): Promise<{ status: number; body: any }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  const res = await app.request(path, {
    method: opts.method || 'GET',
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  return { status: res.status, body: await readJson(res) };
}

async function register(email: string, password = 'correct-horse'): Promise<Session> {
  const res = await api('/auth/register', {
    method: 'POST',
    body: { email, password, displayName: email.split('@')[0] },
  });
  expect(res.status).toBe(201);
  return { accessToken: res.body.accessToken, userId: res.body.user.uid, email };
}

async function flushRedis(): Promise<void> {
  const redis = new Redis(process.env.REDIS_URL || 'redis://127.0.0.1:6379');
  await redis.flushdb();
  await redis.quit();
}

beforeAll(async () => {
  await flushRedis();
  ({ app } = await import('./index.js'));
});

beforeEach(async () => {
  await flushRedis();
});

describe('least-privilege database role', () => {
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

  it('lets a shared member post without service bypass', async () => {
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

    const state = await api('/ledger/state', { token: owner.accessToken });
    const row = (state.body.transactions || []).find((tx: { id: string }) => tx.id === `tx_shared_${stamp}`);
    expect(row?.note).toBe('member-posted');
  });
});

describe('public shop exposure and writes', () => {
  it('hides phone and KPay from unauthenticated shop reads', async () => {
    const stamp = Date.now();
    const owner = await register(`shopowner.${stamp}@example.com`);
    const shopId = `shop_${stamp}`;
    const saved = await api('/public/shops', {
      method: 'POST',
      token: owner.accessToken,
      body: {
        id: shopId,
        name: 'Corner Shop',
        phone: '091111111',
        phones: ['091111111'],
        kpayNumber: 'KPAY-SECRET',
        items: [],
      },
    });
    expect(saved.status).toBe(200);

    const anon = await api('/public/shops');
    const anonShop = (anon.body.shops || []).find((shop: { id: string }) => shop.id === shopId);
    expect(anonShop?.name).toBe('Corner Shop');
    expect(anonShop?.phone).toBeUndefined();
    expect(anonShop?.phones).toBeUndefined();
    expect(anonShop?.kpayNumber).toBeUndefined();

    const authed = await api('/public/shops', { token: owner.accessToken });
    const authedShop = (authed.body.shops || []).find((shop: { id: string }) => shop.id === shopId);
    expect(authedShop?.phone).toBe('091111111');
    expect(authedShop?.kpayNumber).toBe('KPAY-SECRET');
  });

  it('rejects a non-owner rewriting another shop and allows an items-only update', async () => {
    const stamp = Date.now();
    const owner = await register(`shopa.${stamp}@example.com`);
    const other = await register(`shopb.${stamp}@example.com`);
    const shopId = `shop_lock_${stamp}`;
    expect(
      (
        await api('/public/shops', {
          method: 'POST',
          token: owner.accessToken,
          body: { id: shopId, name: 'Owner Shop', items: [{ name: 'Rice', price: 1000 }] },
        })
      ).status,
    ).toBe(200);

    const hijack = await api('/public/shops', {
      method: 'POST',
      token: other.accessToken,
      body: { id: shopId, name: 'Hijacked Shop', phone: '099999999', items: [] },
    });
    expect(hijack.status).toBe(403);

    const itemsOnly = await api('/public/shops', {
      method: 'POST',
      token: other.accessToken,
      body: { id: shopId, items: [{ name: 'Rice', price: 1200 }] },
    });
    expect(itemsOnly.status).toBe(200);

    const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
    const row = await pool.query<{ name: string; added_by_uid: string; items: Array<{ price: number }> }>(
      'SELECT name, added_by_uid, items FROM public.public_shops WHERE id = $1',
      [shopId],
    );
    await pool.end();
    expect(row.rows[0]?.name).toBe('Owner Shop');
    expect(row.rows[0]?.added_by_uid).toBe(owner.userId);
    expect(row.rows[0]?.items?.[0]?.price).toBe(1200);
  });
});

describe('password and admin policy', () => {
  it('rejects registration passwords shorter than 8 characters', async () => {
    const res = await api('/auth/register', {
      method: 'POST',
      body: { email: `short.${Date.now()}@example.com`, password: '1234567', displayName: 'Short' },
    });
    expect(res.status).toBe(400);
  });

  it('does not honor admin for an unverified master-email registration', async () => {
    const email = 'khunthanshwe@gmail.com';
    const res = await api('/auth/register', {
      method: 'POST',
      body: { email, password: 'correct-horse', displayName: 'Master' },
    });
    if (res.status === 201) {
      expect(res.body.user?.emailVerified).toBe(false);
      expect(res.body.user?.isAdmin).toBe(false);
      const denied = await api('/admin/overview', { token: res.body.accessToken });
      expect(denied.status).toBe(403);
    } else {
      expect(res.status).toBe(409);
    }
  });

  it('lets a password master admin sign in when email_verified was false', async () => {
    const email = 'khunthanshwe@gmail.com';
    const registerRes = await api('/auth/register', {
      method: 'POST',
      body: { email, password: 'correct-horse', displayName: 'Master' },
    });
    expect([201, 409]).toContain(registerRes.status);

    const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
    const { deriveBlindIndex } = await import('./crypto/envelope.js');
    const pepper = Buffer.from(process.env.BLIND_INDEX_PEPPER_HEX || '', 'hex');
    const blind = deriveBlindIndex(email, pepper);
    await pool.query(
      'UPDATE public.accounts SET email_verified = false, is_admin = true WHERE email_blind_idx = $1',
      [blind],
    );
    await pool.end();

    const login = await api('/auth/login', {
      method: 'POST',
      body: { email, password: 'correct-horse' },
    });
    expect(login.status).toBe(200);
    expect(login.body.user?.emailVerified).toBe(true);
    expect(login.body.user?.isAdmin).toBe(true);

    const overview = await api('/admin/overview', { token: login.body.accessToken });
    expect(overview.status).toBe(200);
  });

  it('rejects a 7-character password on /password/set', async () => {
    const user = await register(`pwset.${Date.now()}@example.com`);
    const res = await api('/auth/password/set', {
      method: 'POST',
      token: user.accessToken,
      body: { currentPassword: 'correct-horse', newPassword: '1234567' },
    });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('INVALID_PASSWORD_LENGTH');
  });
});

describe('internal secret and error hygiene', () => {
  it('compares secrets without accepting a wrong value', () => {
    expect(secretsMatch('test-internal-proxy-secret', 'test-internal-proxy-secret')).toBe(true);
    expect(secretsMatch('wrong-secret', 'test-internal-proxy-secret')).toBe(false);
    expect(secretsMatch('', 'test-internal-proxy-secret')).toBe(false);
  });

  it('rejects the internal anchor job when the secret does not match', async () => {
    const res = await api('/internal/merkle-anchor-all', {
      method: 'POST',
      headers: { 'x-internal-secret': 'nope' },
    });
    expect(res.status).toBe(403);
  });
});
