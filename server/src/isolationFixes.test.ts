import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Redis } from 'ioredis';
import pg from 'pg';
import { getPool, withTenantTx } from './db.js';
import { ledgerPostFailure } from './routes/ledger.js';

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

describe('role switch and pool hygiene', () => {
  it('fails closed when the login role cannot SET ROLE ngwesaryin_app', async () => {
    const pool = new pg.Pool({
      connectionString: 'postgresql://ngwe_norole:ngwe_norole@127.0.0.1:5432/ngwe_authz',
    });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await expect(client.query('SET LOCAL ROLE ngwesaryin_app')).rejects.toThrow(/permission denied|must be member/i);
    } finally {
      await client.query('ROLLBACK').catch(() => {});
      client.release();
      await pool.end();
    }
  });

  it('lets a non-superuser API login SET ROLE when it is a member of ngwesaryin_app', async () => {
    const pool = new pg.Pool({
      connectionString: 'postgresql://ngwe_api:ngwe_api@127.0.0.1:5432/ngwe_authz',
    });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE ngwesaryin_app');
      const role = await client.query<{ current_user: string }>('SELECT current_user');
      expect(role.rows[0]?.current_user).toBe('ngwesaryin_app');
      await client.query('COMMIT');
    } finally {
      client.release();
      await pool.end();
    }
  });

  it('does not leave a pooled connection as ngwesaryin_app after commit or rollback', async () => {
    const user = await register(`pool.${Date.now()}@example.com`);
    await withTenantTx({ userId: user.userId }, async (client) => {
      const role = await client.query<{ current_user: string }>('SELECT current_user');
      expect(role.rows[0]?.current_user).toBe('ngwesaryin_app');
    });
    const afterCommit = await getPool().query<{ current_user: string }>('SELECT current_user');
    expect(afterCommit.rows[0]?.current_user).not.toBe('ngwesaryin_app');

    await expect(
      withTenantTx({ userId: user.userId }, async () => {
        throw new Error('force-rollback');
      }),
    ).rejects.toThrow('force-rollback');
    const afterRollback = await getPool().query<{ current_user: string }>('SELECT current_user');
    expect(afterRollback.rows[0]?.current_user).not.toBe('ngwesaryin_app');
  });

  it('lets serviceBypass read across accounts after the role switch', async () => {
    const stamp = Date.now();
    const owner = await register(`bypass.owner.${stamp}@example.com`);
    const created = await api('/ledger/transactions', {
      method: 'POST',
      token: owner.accessToken,
      body: {
        id: `tx_bypass_${stamp}`,
        walletId: 'cash',
        type: 'expense',
        amount: 42,
        category: 'cat_expense_other',
        date: '2026-12-15',
        currency: 'MMK',
      },
    });
    expect(created.status).toBe(201);

    const seen = await withTenantTx({ serviceBypass: true }, async (client) => {
      const role = await client.query<{ current_user: string }>('SELECT current_user');
      const rows = await client.query('SELECT id FROM public.journal_entries WHERE owner_id = $1', [owner.userId]);
      return { role: role.rows[0]?.current_user, count: rows.rowCount };
    });
    expect(seen.role).toBe('ngwesaryin_app');
    expect(seen.count).toBeGreaterThan(0);
  });
});

describe('partition coverage for app-role writes', () => {
  it('posts a backdated 2025-06-15 journal row as the app role', async () => {
    const owner = await register(`backdate.${Date.now()}@example.com`);
    const created = await api('/ledger/transactions', {
      method: 'POST',
      token: owner.accessToken,
      body: {
        id: `tx_backdate_${Date.now()}`,
        walletId: 'cash',
        type: 'expense',
        amount: 15,
        category: 'cat_expense_other',
        date: '2025-06-15',
        note: 'yearly-partition',
        currency: 'MMK',
      },
    });
    expect(created.status).toBe(201);
  });

  it('posts into a month whose partition is missing', async () => {
    const admin = new pg.Pool({ connectionString: process.env.DATABASE_URL });
    await admin.query('DROP TABLE IF EXISTS public.ledger_lines_2027_11 CASCADE');
    await admin.query('DROP TABLE IF EXISTS public.journal_entries_2027_11 CASCADE');
    await admin.end();

    const owner = await register(`missingpart.${Date.now()}@example.com`);
    const created = await api('/ledger/transactions', {
      method: 'POST',
      token: owner.accessToken,
      body: {
        id: `tx_missing_part_${Date.now()}`,
        walletId: 'cash',
        type: 'expense',
        amount: 18,
        category: 'cat_expense_other',
        date: '2027-11-04',
        currency: 'MMK',
      },
    });
    expect(created.status).toBe(201);
  });
});

describe('shared member mutations and escalation', () => {
  it('lets a shared member edit and delete, including a null-wallet category line', async () => {
    const stamp = Date.now();
    const owner = await register(`edit.owner.${stamp}@example.com`);
    const member = await register(`edit.member.${stamp}@example.com`);
    const shared = await api('/domains/shared-wallets/share', {
      method: 'POST',
      token: owner.accessToken,
      body: {
        walletId: 'cash',
        name: 'Editable Cash',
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

    const txId = `tx_member_edit_${stamp}`;
    const posted = await api('/ledger/transactions', {
      method: 'POST',
      token: member.accessToken,
      body: {
        id: txId,
        walletId: 'cash',
        workspaceOwnerId: owner.userId,
        type: 'expense',
        amount: 80,
        category: 'cat_expense_other',
        date: '2026-12-15',
        note: 'member-original',
        currency: 'MMK',
      },
    });
    expect(posted.status).toBe(201);

    const edited = await api(`/ledger/transactions/${txId}`, {
      method: 'PUT',
      token: member.accessToken,
      body: {
        workspaceOwnerId: owner.userId,
        walletId: 'cash',
        type: 'expense',
        amount: 90,
        category: 'cat_expense_other',
        date: '2026-12-15',
        note: 'member-edited',
      },
    });
    expect(edited.status).toBe(200);

    const deleted = await api(
      `/ledger/transactions/${edited.body.id || txId}?workspaceId=${encodeURIComponent(owner.userId)}`,
      { method: 'DELETE', token: member.accessToken },
    );
    expect(deleted.status).toBe(200);
  });

  it('blocks a member from escalating role or permissions', async () => {
    const stamp = Date.now();
    const owner = await register(`esc.owner.${stamp}@example.com`);
    const member = await register(`esc.member.${stamp}@example.com`);
    const shared = await api('/domains/shared-wallets/share', {
      method: 'POST',
      token: owner.accessToken,
      body: {
        walletId: 'cash',
        name: 'Escalation Cash',
        members: [{ email: member.email, role: 'viewer', permissions: { canView: true } }],
      },
    });
    expect(shared.status).toBe(200);

    await expect(
      withTenantTx({ userId: member.userId }, async (client) => {
        await client.query(
          `UPDATE public.shared_workspace_members
              SET role = 'owner', permissions = '{"canView":true,"canEditExpense":true}'::jsonb
            WHERE shared_workspace_id = $1 AND member_account_id = $2`,
          [shared.body.sharedDocId, member.userId],
        );
      }),
    ).rejects.toThrow(/SHARED_MEMBER_UPDATE_FORBIDDEN|permission denied|row-level security/i);

    const scope = await api(`/domains/shared-wallets/${encodeURIComponent(shared.body.sharedDocId)}/scope`, {
      method: 'PATCH',
      token: member.accessToken,
      body: { includeInTotals: false },
    });
    expect(scope.status).toBe(200);
  });
});

describe('shared wallet id, transfer, and key isolation', () => {
  it('rejects a foreign canonical sharedDocId the caller does not own', async () => {
    const stamp = Date.now();
    const victim = await register(`canon.victim.${stamp}@example.com`);
    const attacker = await register(`canon.attacker.${stamp}@example.com`);
    const squat = await api('/domains/shared-wallets/share', {
      method: 'POST',
      token: attacker.accessToken,
      body: {
        walletId: 'cash',
        sharedDocId: `${victim.userId}_wallet_cash`,
        name: 'Squatted Cash',
        members: [],
      },
    });
    expect(squat.status).toBe(403);

    const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
    const ws = await pool.query('SELECT id FROM public.shared_workspaces WHERE id = $1', [
      `${victim.userId}_wallet_cash`,
    ]);
    await pool.end();
    expect(ws.rowCount).toBe(0);
  });

  it('transfers ownership and lets the new owner read the wallet', async () => {
    const stamp = Date.now();
    const owner = await register(`xfer.owner.${stamp}@example.com`);
    const next = await register(`xfer.next.${stamp}@example.com`);
    const createdWallet = await api('/domains/wallets', {
      method: 'POST',
      token: owner.accessToken,
      body: { id: 'family', name: 'Family Cash', currency: 'MMK' },
    });
    expect(createdWallet.status).toBe(200);

    const shared = await api('/domains/shared-wallets/share', {
      method: 'POST',
      token: owner.accessToken,
      body: {
        walletId: 'family',
        name: 'Transfer Cash',
        members: [{ email: next.email, role: 'editor', permissions: { canView: true } }],
      },
    });
    expect(shared.status).toBe(200);

    const step = await api('/auth/stepup/password', {
      method: 'POST',
      token: owner.accessToken,
      body: { password: 'correct-horse' },
    });
    expect(step.status).toBe(200);

    const transferred = await api(
      `/domains/shared-wallets/${encodeURIComponent(shared.body.sharedDocId)}/transfer-ownership`,
      {
        method: 'POST',
        token: owner.accessToken,
        headers: { 'X-Stepup-Token': step.body.stepupToken },
        body: { newOwnerEmail: next.email },
      },
    );
    expect(transferred.status).toBe(200);

    const newOwnerState = await api('/ledger/state', { token: next.accessToken });
    const newOwnerWallet = (newOwnerState.body.wallets || []).find((w: { id: string }) => w.id === 'family');
    expect(newOwnerWallet).toBeTruthy();

    const former = await api('/ledger/state', { token: owner.accessToken });
    const formerOwned = (former.body.wallets || []).find((w: { id: string }) => w.id === 'family');
    expect(formerOwned).toBeUndefined();
  });

  it('hides another account user_keys row under the app role', async () => {
    const stamp = Date.now();
    const owner = await register(`keys.owner.${stamp}@example.com`);
    const stranger = await register(`keys.stranger.${stamp}@example.com`);
    const seen = await withTenantTx({ userId: stranger.userId }, async (client) => {
      const rows = await client.query('SELECT owner_id FROM security.user_keys WHERE owner_id = $1', [owner.userId]);
      const own = await client.query('SELECT owner_id FROM security.user_keys WHERE owner_id = $1', [stranger.userId]);
      return { other: rows.rowCount, own: own.rowCount };
    });
    expect(seen.other).toBe(0);
    expect(seen.own).toBe(1);
  });

  it('does not let an admin JWT bypass tenant RLS on ledger state', async () => {
    const stamp = Date.now();
    const victim = await register(`admin.victim.${stamp}@example.com`);
    const adminUser = await register(`admin.actor.${stamp}@example.com`);
    const secret = `ADMIN_SHOULD_NOT_SEE_${stamp}`;
    const created = await api('/ledger/transactions', {
      method: 'POST',
      token: victim.accessToken,
      body: {
        id: `tx_admin_iso_${stamp}`,
        walletId: 'cash',
        type: 'expense',
        amount: 77,
        category: 'cat_expense_other',
        date: '2026-12-15',
        note: secret,
        currency: 'MMK',
      },
    });
    expect(created.status).toBe(201);

    const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
    await pool.query('UPDATE public.accounts SET is_admin = true, email_verified = true WHERE id = $1', [
      adminUser.userId,
    ]);
    await pool.end();

    const login = await api('/auth/login', {
      method: 'POST',
      body: { email: adminUser.email, password: 'correct-horse' },
    });
    expect(login.status).toBe(200);
    expect(login.body.user?.isAdmin).toBe(true);

    const state = await api(`/ledger/state?workspaceId=${encodeURIComponent(victim.userId)}`, {
      token: login.body.accessToken,
    });
    expect(state.status).toBe(200);
    expect(JSON.stringify(state.body)).not.toContain(secret);

    const seen = await withTenantTx({ userId: adminUser.userId }, async (client) => {
      const flag = await client.query<{ is_admin: string }>(`SELECT current_setting('app.is_admin', true) AS is_admin`);
      const rows = await client.query('SELECT id FROM public.journal_entries WHERE owner_id = $1', [victim.userId]);
      return { flag: flag.rows[0]?.is_admin, count: rows.rowCount };
    });
    expect(seen.flag).not.toBe('true');
    expect(seen.count).toBe(0);
  });
});

describe('production ledger error hygiene', () => {
  it('omits raw ledger exception text in production', () => {
    const payload = ledgerPostFailure({ message: 'relation journal_entries_2028_01 does not exist' }, 'production');
    expect(payload).toEqual({ error: 'LEDGER_POST_FAILED' });
    expect(payload.message).toBeUndefined();
  });
});
