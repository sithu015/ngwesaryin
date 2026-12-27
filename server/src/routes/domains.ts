import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { getConfig } from '../config.js';
import { deriveBlindIndex, toNumeric4 } from '../crypto/envelope.js';
import {
  appendAuditLog,
  decryptSensitiveText,
  encryptSensitiveText,
  getOrCreateOwnerDek,
  withTenantTx,
} from '../db.js';
import { consumeStepUpToken, extractClientIp, requireAuth, type AuthVariables } from '../middleware/auth.js';
import { resolveLedgerLockKey, withLedgerOwnerLock } from '../ledgerLock.js';
import { decideShareAccess } from '../shareGuard.js';
import { idempotencyMiddleware } from '../idempotency.js';
import { publishLedgerChanged } from '../syncNotify.js';

// Domain mutations (wallet/category/budget/debt/pot) change the same
// /ledger/state snapshot, so notify SSE subscribers like ledger writes do.
function notifyOwnChanged(ownerId: string, sharedWorkspaceId?: string | null) {
  void publishLedgerChanged({ ownerId, sharedWorkspaceId: sharedWorkspaceId || null, actorId: ownerId });
}
import { postJournalEntryInTx, reverseJournalEntryInTx } from './ledger.js';
import {
  computeDebtPaidFromRepayments,
  normalizeDebtStatusForDb,
  normalizeDebtTypeForDb,
} from './debtMapping.js';

let debtParityColumnsCache: boolean | null = null;
async function hasDebtParityColumns(client: { query: (sql: string, params?: any[]) => Promise<any> }): Promise<boolean> {
  if (debtParityColumnsCache === true) return true;
  try {
    const res = await client.query(
      `SELECT COUNT(*)::int AS cnt FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'debts'
          AND column_name = ANY($1::text[])`,
      [['phone_enc', 'phone_iv_tag', 'created_by', 'created_by_name']],
    );
    const ok = Number(res.rows?.[0]?.cnt || 0) === 4;
    if (ok) debtParityColumnsCache = true;
    return ok;
  } catch {
    return false;
  }
}

export const domainRoutes = new Hono<{ Variables: Partial<AuthVariables> }>();

domainRoutes.use('*', requireAuth);
// [v7.7.91] Queue-task idempotency (claim/replay/409) on mutations.
domainRoutes.use('*', idempotencyMiddleware);

// ----------------------------------------------------------------------------
// Wallets CRUD & Reconcile
// ----------------------------------------------------------------------------
domainRoutes.post('/wallets', async (c) => {
  const auth = c.get('auth')!;
  const body = (await c.req.json().catch(() => null)) as Record<string, any> | null;
  if (!body?.id || !body?.name) return c.json({ error: 'INVALID_WALLET' }, 400);

  await withTenantTx({ userId: auth.sub }, async (client) => {
    const dek = await getOrCreateOwnerDek(client, auth.sub);
    const acctEnc = encryptSensitiveText(dek, body.accountNumber || '');
    const initBal = Number(body.initialBalance ?? body.balance ?? 0);
    await client.query(
      `INSERT INTO public.wallets (
         id, owner_id, shared_workspace_id, name, name_en, name_th, name_zh,
         currency_code, exchange_rate, initial_balance, cached_balance,
         include_in_totals, is_default, is_shared, color, icon,
         hidden_category_ids, account_number_enc, account_number_iv_tag, last_edited_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$2)
       ON CONFLICT (owner_id, id) DO UPDATE
         SET name = EXCLUDED.name,
             name_en = EXCLUDED.name_en,
             name_th = EXCLUDED.name_th,
             name_zh = EXCLUDED.name_zh,
             currency_code = EXCLUDED.currency_code,
             exchange_rate = EXCLUDED.exchange_rate,
             initial_balance = EXCLUDED.initial_balance,
             include_in_totals = EXCLUDED.include_in_totals,
             is_default = EXCLUDED.is_default,
             color = EXCLUDED.color,
             icon = EXCLUDED.icon,
             hidden_category_ids = EXCLUDED.hidden_category_ids,
             account_number_enc = EXCLUDED.account_number_enc,
             account_number_iv_tag = EXCLUDED.account_number_iv_tag,
             status = 'active',
             deleted_at = NULL,
             version = public.wallets.version + 1,
             last_edited_by = EXCLUDED.last_edited_by,
             updated_at = now()`,
      [
        String(body.id),
        auth.sub,
        body.sharedDocId || null,
        String(body.name),
        body.nameEn || body.name,
        body.nameTh || null,
        body.nameZh || null,
        String(body.currency || 'MMK').toUpperCase().slice(0, 3),
        Number(body.exchangeRate || 1),
        toNumeric4(initBal),
        toNumeric4(body.balance ?? initBal),
        body.includeInTotals !== false,
        Boolean(body.isDefault),
        Boolean(body.sharedWith?.length || body.sharedDocId),
        body.color || '#10b981',
        body.icon || 'Wallet',
        Array.isArray(body.hiddenCategoryIds) ? body.hiddenCategoryIds : [],
        acctEnc.enc,
        acctEnc.ivTag,
      ],
    );
  });

  notifyOwnChanged(auth.sub);
  return c.json({ ok: true, id: body.id });
});

domainRoutes.delete('/wallets/:id', async (c) => {
  const auth = c.get('auth')!;
  const id = c.req.param('id');
  await withTenantTx({ userId: auth.sub }, async (client) => {
    await client.query(
      `UPDATE public.wallets SET status = 'deleted', deleted_at = now(), updated_at = now() WHERE owner_id = $1 AND id = $2`,
      [auth.sub, id],
    );
    await client.query(
      `INSERT INTO public.tombstones (id, owner_id, entity_type) VALUES ($1, $2, 'wallets') ON CONFLICT DO NOTHING`,
      [id, auth.sub],
    );
  });
  notifyOwnChanged(auth.sub);
  return c.json({ ok: true });
});

domainRoutes.post('/wallets/:id/reconcile', async (c) => {
  const auth = c.get('auth')!;
  const walletId = c.req.param('id');
  const body = (await c.req.json().catch(() => null)) as { actualBalance?: number; date?: string; note?: string } | null;
  if (typeof body?.actualBalance !== 'number' || !Number.isFinite(body.actualBalance)) {
    return c.json({ error: 'INVALID_ACTUAL_BALANCE' }, 400);
  }

  const out = await withLedgerOwnerLock(resolveLedgerLockKey(auth.sub), () => withTenantTx({ userId: auth.sub, isolationLevel: 'SERIALIZABLE' }, async (client) => {
    const wRes = await client.query<{ cached_balance: string; currency_code: string; shared_workspace_id: string | null }>(
      'SELECT cached_balance::text, currency_code, shared_workspace_id FROM public.wallets WHERE owner_id = $1 AND id = $2 FOR UPDATE',
      [auth.sub, walletId],
    );
    const w = wRes.rows[0];
    if (!w) return { notFound: true as const };

    const currentBal = Number(w.cached_balance);
    const delta = body.actualBalance! - currentBal;
    if (Math.abs(delta) < 0.0001) return { noop: true as const, balance: currentBal };

    const jeId = `rec_${Date.now()}_${randomUUID().slice(0, 6)}`;
    await postJournalEntryInTx(client, {
      id: jeId,
      ownerId: auth.sub,
      actorId: auth.sub,
      sharedWorkspaceId: w.shared_workspace_id,
      entryDate: body.date || new Date().toISOString().slice(0, 10),
      type: delta > 0 ? 'income' : 'expense',
      entryType: 'reconcile',
      category: 'cat_reconcile',
      walletId,
      currencyCode: w.currency_code,
      amount: Math.abs(delta),
      note: body.note || 'Balance Reconcile Adjustment',
      isReconcile: true,
      reconcileDelta: delta,
    });
    return { noop: false as const, id: jeId, delta, newBalance: body.actualBalance! };
  }));

  if ('notFound' in out) return c.json({ error: 'WALLET_NOT_FOUND' }, 404);
  return c.json(out);
});

// ----------------------------------------------------------------------------
// Shared Workspaces: Share, Permissions, Scope Override, Step-Up Ownership Transfer
// ----------------------------------------------------------------------------
domainRoutes.post('/shared-wallets/share', async (c) => {
  const auth = c.get('auth')!;
  const cfg = getConfig();
  const body = (await c.req.json().catch(() => null)) as {
    walletId: string;
    sharedDocId?: string;
    name: string;
    nameEn?: string;
    currency?: string;
    exchangeRate?: number;
    color?: string;
    icon?: string;
    ownerName?: string;
    ownerEmail?: string;
    members: Array<{ email: string; permissions?: Record<string, boolean>; role?: string }>;
  } | null;
  if (!body?.walletId || !body?.name) return c.json({ error: 'INVALID_SHARED_WALLET' }, 400);

  const canonicalSharedDocId = `${auth.sub}_wallet_${body.walletId}`;
  const sharedDocId = String(body.sharedDocId || canonicalSharedDocId).trim();
  if (!sharedDocId) return c.json({ error: 'INVALID_SHARED_WALLET' }, 400);
  const outcome = await withLedgerOwnerLock(resolveLedgerLockKey(auth.sub, null, sharedDocId), () =>
    withTenantTx({ userId: auth.sub, serviceBypass: true }, async (client) => {
    // Ownership guard: caller must own the wallet, and an existing shared
    // workspace with this id must already belong to the caller + wallet.
    // A client id must be the caller's canonical id, or an id the caller already owns.
    const walletRes = await client.query<{ owner_id: string }>(
      'SELECT owner_id FROM public.wallets WHERE id = $1 AND owner_id = $2',
      [body.walletId, auth.sub],
    );
    const existingRes = await client.query<{ owner_id: string; wallet_id: string }>(
      'SELECT owner_id, wallet_id FROM public.shared_workspaces WHERE id = $1',
      [sharedDocId],
    );
    const decision = decideShareAccess({
      actorId: auth.sub,
      walletId: body.walletId,
      walletOwnerId: walletRes.rows[0]?.owner_id,
      existingOwnerId: existingRes.rows[0]?.owner_id,
      existingWalletId: existingRes.rows[0]?.wallet_id,
    });
    if (!decision.ok) return decision;
    if (sharedDocId !== canonicalSharedDocId && existingRes.rows[0]?.owner_id !== auth.sub) {
      return { ok: false as const, status: 403 as const, error: 'SHARED_WALLET_ID_FORBIDDEN' };
    }
    const dek = await getOrCreateOwnerDek(client, auth.sub);
    const ownerEmailEnc = encryptSensitiveText(dek, body.ownerEmail || auth.email || '', true);

    await client.query(
      `UPDATE public.wallets SET is_shared = true, shared_workspace_id = $3, updated_at = now() WHERE owner_id = $1 AND id = $2`,
      [auth.sub, body.walletId, sharedDocId],
    );

    await client.query(
      `INSERT INTO public.shared_workspaces (
         id, wallet_id, owner_id, owner_name, owner_email_enc, owner_email_iv_tag, owner_email_blind_idx,
         name, name_en, currency_code, exchange_rate, color, icon
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
       ON CONFLICT (id) DO UPDATE
         SET name = EXCLUDED.name,
             name_en = EXCLUDED.name_en,
             color = EXCLUDED.color,
             icon = EXCLUDED.icon,
             exchange_rate = EXCLUDED.exchange_rate,
             status = 'active',
             version = public.shared_workspaces.version + 1,
             updated_at = now()`,
      [
        sharedDocId,
        body.walletId,
        auth.sub,
        body.ownerName || 'Owner',
        ownerEmailEnc.enc,
        ownerEmailEnc.ivTag,
        ownerEmailEnc.blindIdx,
        body.name,
        body.nameEn || body.name,
        (body.currency || 'MMK').toUpperCase().slice(0, 3),
        Number(body.exchangeRate || 1),
        body.color || '#6366f1',
        body.icon || 'Users',
      ],
    );

    // Clear removed members & upsert requested members
    const cleanEmails = (body.members || []).map((m) => m.email.trim().toLowerCase()).filter(Boolean);
    const blindList = cleanEmails.map((em) => deriveBlindIndex(em, cfg.blindIndexPepper));
    await client.query(
      `DELETE FROM public.shared_workspace_members
        WHERE shared_workspace_id = $1
          AND member_account_id IS DISTINCT FROM $2
          AND NOT (member_email_blind_idx = ANY($3::text[]))`,
      [sharedDocId, auth.sub, blindList],
    );

    for (const m of body.members || []) {
      const cleanEmail = m.email.trim().toLowerCase();
      if (!cleanEmail) continue;
      const blindIdx = deriveBlindIndex(cleanEmail, cfg.blindIndexPepper);
      const emEnc = encryptSensitiveText(dek, cleanEmail, true);
      const acctMatch = await client.query<{ id: string }>('SELECT id FROM public.accounts WHERE email_blind_idx = $1', [blindIdx]);
      const memberUid = acctMatch.rows[0]?.id || null;
      await client.query(
        `INSERT INTO public.shared_workspace_members (
           shared_workspace_id, member_account_id, member_email_blind_idx,
           member_email_enc, member_email_iv_tag, role, permissions, joined_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (shared_workspace_id, member_email_blind_idx) DO UPDATE
           SET member_account_id = COALESCE(EXCLUDED.member_account_id, public.shared_workspace_members.member_account_id),
               permissions = EXCLUDED.permissions,
               role = EXCLUDED.role,
               updated_at = now()`,
        [
          sharedDocId,
          memberUid,
          blindIdx,
          emEnc.enc,
          emEnc.ivTag,
          m.role || 'member',
          JSON.stringify(m.permissions || { canView: true, canAddIncome: true, canEditIncome: false, canDeleteIncome: false, canAddExpense: true, canEditExpense: false, canDeleteExpense: false }),
          memberUid ? new Date().toISOString() : null,
        ],
      );
    }
    return { ok: true as const };
    }),
  );
  if (!outcome.ok) return c.json({ error: outcome.error }, outcome.status);
  notifyOwnChanged(auth.sub, sharedDocId);
  return c.json({ ok: true, sharedDocId });
});

domainRoutes.patch('/shared-wallets/:sharedDocId/scope', async (c) => {
  const auth = c.get('auth')!;
  const sharedDocId = c.req.param('sharedDocId');
  const body = (await c.req.json().catch(() => null)) as { includeInTotals?: boolean } | null;
  await withTenantTx({ userId: auth.sub }, async (client) => {
    await client.query(
      `UPDATE public.shared_workspace_members
          SET include_in_member_totals = $3, updated_at = now()
        WHERE shared_workspace_id = $1 AND member_account_id = $2`,
      [sharedDocId, auth.sub, body?.includeInTotals !== false],
    );
  });
  return c.json({ ok: true });
});

// [v7.7.83] Unshare: delete the shared workspace doc
// (sharedWallets/{sharedDocId}). The client router had no case for
// this path, so every unshare on a Cloud session failed, retried
// and dead-lettered while members kept access. Owner-only; the
// wallet itself stays with the owner (unshared), members lose
// access, and an already-gone workspace is an idempotent ok (the
// client also deletes the legacy bare-wallet-id doc). A workspace
// owned by someone else is a hard 403 — never silently ok.
domainRoutes.delete('/shared-wallets/:sharedDocId', async (c) => {
  const auth = c.get('auth')!;
  const sharedDocId = c.req.param('sharedDocId');
  const outcome = await withLedgerOwnerLock(resolveLedgerLockKey(auth.sub, null, sharedDocId), () =>
    withTenantTx({ userId: auth.sub, serviceBypass: true }, async (client) => {
      const swRes = await client.query<{ owner_id: string; wallet_id: string }>(
        'SELECT owner_id, wallet_id FROM public.shared_workspaces WHERE id = $1 FOR UPDATE',
        [sharedDocId],
      );
      const sw = swRes.rows[0];
      if (!sw) return { ok: true as const };
      if (sw.owner_id !== auth.sub) return { ok: false as const };
      await client.query(
        'DELETE FROM public.shared_workspace_members WHERE shared_workspace_id = $1',
        [sharedDocId],
      );
      await client.query(
        `UPDATE public.shared_workspaces SET status = 'deleted', updated_at = now() WHERE id = $1`,
        [sharedDocId],
      );
      await client.query(
        `UPDATE public.wallets SET is_shared = false, shared_workspace_id = NULL, updated_at = now()
          WHERE owner_id = $1 AND shared_workspace_id = $2`,
        [auth.sub, sharedDocId],
      );
      return { ok: true as const };
    }),
  );
  if (!outcome.ok) return c.json({ error: 'SHARED_WALLET_NOT_OWNED' }, 403);
  notifyOwnChanged(auth.sub, sharedDocId);
  return c.json({ ok: true });
});

// [v7.7.83] Delete one of the caller's own tombstone rows
// (users/{uid}/tombstones/{id}). The client router had no case, so
// account-purge / clear flows dead-lettered on Cloud sessions.
// Owner-scoped and idempotent: a missing row is already deleted.
domainRoutes.delete('/tombstones/:id', async (c) => {
  const auth = c.get('auth')!;
  const id = c.req.param('id');
  await withTenantTx({ userId: auth.sub }, async (client) => {
    await client.query(
      'DELETE FROM public.tombstones WHERE owner_id = $1 AND id = $2',
      [auth.sub, id],
    );
  });
  notifyOwnChanged(auth.sub);
  return c.json({ ok: true });
});

// Step-Up Gated Shared Wallet Ownership Transfer
domainRoutes.post('/shared-wallets/:sharedDocId/transfer-ownership', async (c) => {
  const auth = c.get('auth')!;
  const stepUp = await consumeStepUpToken(c, auth.sub);
  if (!stepUp.ok) return stepUp.response;

  const sharedDocId = c.req.param('sharedDocId');
  const body = (await c.req.json().catch(() => null)) as { newOwnerEmail?: string } | null;
  const targetEmail = String(body?.newOwnerEmail || '').trim().toLowerCase();
  if (!targetEmail) return c.json({ error: 'NEW_OWNER_EMAIL_REQUIRED' }, 400);

  const cfg = getConfig();
  const targetBlind = deriveBlindIndex(targetEmail, cfg.blindIndexPepper);

  const outcome = await withLedgerOwnerLock(resolveLedgerLockKey(auth.sub, null, sharedDocId), () => withTenantTx({ userId: auth.sub, serviceBypass: true, isolationLevel: 'SERIALIZABLE' }, async (client) => {
    const swRes = await client.query('SELECT * FROM public.shared_workspaces WHERE id = $1 AND owner_id = $2 FOR UPDATE', [sharedDocId, auth.sub]);
    const sw = swRes.rows[0];
    if (!sw) return { ok: false as const, code: 'SHARED_WALLET_NOT_OWNED' };

    const targetAccRes = await client.query('SELECT id, account_uuid FROM public.accounts WHERE email_blind_idx = $1', [targetBlind]);
    const targetAcc = targetAccRes.rows[0];
    if (!targetAcc || targetAcc.id === auth.sub) return { ok: false as const, code: 'TARGET_USER_INVALID' };

    const newDek = await getOrCreateOwnerDek(client, targetAcc.id);
    const oldOwnerEmailEnc = encryptSensitiveText(newDek, auth.email || '', true);

    // Move wallet ownership & workspace ownership atomically
    await client.query('UPDATE public.shared_workspaces SET owner_id = $2, updated_at = now() WHERE id = $1', [sharedDocId, targetAcc.id]);
    await client.query(
      `UPDATE public.wallets SET owner_id = $2, updated_at = now() WHERE owner_id = $1 AND id = $3`,
      [auth.sub, targetAcc.id, sw.wallet_id],
    );
    // Upgrade new owner membership & preserve former owner as editor member
    await client.query(
      `UPDATE public.shared_workspace_members SET role = 'owner' WHERE shared_workspace_id = $1 AND member_account_id = $2`,
      [sharedDocId, targetAcc.id],
    );
    if (auth.email) {
      await client.query(
        `INSERT INTO public.shared_workspace_members (shared_workspace_id, member_account_id, member_email_blind_idx, member_email_enc, member_email_iv_tag, role, permissions, joined_at)
         VALUES ($1, $2, $3, $4, $5, 'editor', '{"canView":true,"canAddIncome":true,"canEditIncome":true,"canDeleteIncome":true,"canAddExpense":true,"canEditExpense":true,"canDeleteExpense":true}'::jsonb, now())
         ON CONFLICT (shared_workspace_id, member_email_blind_idx) DO UPDATE SET role = 'editor'`,
        [sharedDocId, auth.sub, deriveBlindIndex(auth.email, cfg.blindIndexPepper), oldOwnerEmailEnc.enc, oldOwnerEmailEnc.ivTag],
      );
    }

    await appendAuditLog(client, {
      actorId: auth.sub,
      actorEmail: auth.email,
      action: 'shared_ownership_transfer',
      targetId: `${sharedDocId}->${targetAcc.id}`,
      result: 'success',
      detailSummary: `stepup=${stepUp.method}`,
      ip: extractClientIp(c),
    });

    return { ok: true as const, newOwnerUid: targetAcc.id };
  }));

  if (!outcome.ok) return c.json(outcome, 400);
  return c.json(outcome);
});

// ----------------------------------------------------------------------------
// Categories & Budgets
// ----------------------------------------------------------------------------
domainRoutes.post('/categories', async (c) => {
  const auth = c.get('auth')!;
  const body = (await c.req.json().catch(() => null)) as Record<string, any> | null;
  if (!body?.id || !body?.name || !body?.type) return c.json({ error: 'INVALID_CATEGORY' }, 400);

  await withTenantTx({ userId: auth.sub }, async (client) => {
    await client.query(
      `INSERT INTO public.categories (
         id, owner_id, type, name, name_en, name_th, name_zh, icon, color, sub_categories, is_custom, last_edited_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$2)
       ON CONFLICT (owner_id, id) DO UPDATE
         SET name = EXCLUDED.name, name_en = EXCLUDED.name_en, name_th = EXCLUDED.name_th, name_zh = EXCLUDED.name_zh,
             icon = EXCLUDED.icon, color = EXCLUDED.color, sub_categories = EXCLUDED.sub_categories,
             status = 'active', deleted_at = NULL, version = public.categories.version + 1, updated_at = now()`,
      [
        String(body.id),
        auth.sub,
        body.type === 'income' ? 'income' : 'expense',
        String(body.name),
        body.nameEn || body.name,
        body.nameTh || null,
        body.nameZh || null,
        body.icon || 'Tag',
        body.color || '#64748b',
        JSON.stringify(Array.isArray(body.subCategories) ? body.subCategories : []),
        Boolean(body.isCustom),
      ],
    );
  });
  notifyOwnChanged(auth.sub);
  return c.json({ ok: true });
});

domainRoutes.delete('/categories/:id', async (c) => {
  const auth = c.get('auth')!;
  await withTenantTx({ userId: auth.sub }, async (client) => {
    await client.query(
      `UPDATE public.categories SET status = 'deleted', deleted_at = now(), updated_at = now() WHERE owner_id = $1 AND id = $2`,
      [auth.sub, c.req.param('id')],
    );
  });
  notifyOwnChanged(auth.sub);
  return c.json({ ok: true });
});

domainRoutes.post('/budgets', async (c) => {
  const auth = c.get('auth')!;
  const body = (await c.req.json().catch(() => null)) as Record<string, any> | null;
  if (!body?.id && !body?.categoryId) return c.json({ error: 'INVALID_BUDGET' }, 400);
  const id = String(body.id || body.categoryId);
  await withTenantTx({ userId: auth.sub }, async (client) => {
    await client.query(
      `INSERT INTO public.budgets (
         id, owner_id, category_id, category_ids, calc_type, value, wallet_id, period, carry_over, last_edited_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$2)
       ON CONFLICT (owner_id, id) DO UPDATE
         SET category_ids = EXCLUDED.category_ids, calc_type = EXCLUDED.calc_type, value = EXCLUDED.value,
             wallet_id = EXCLUDED.wallet_id, period = EXCLUDED.period, carry_over = EXCLUDED.carry_over,
             status = 'active', deleted_at = NULL, version = public.budgets.version + 1, updated_at = now()`,
      [
        id,
        auth.sub,
        String(body.categoryId || id),
        Array.isArray(body.categoryIds) ? body.categoryIds : [],
        body.calcType === 'percentage' ? 'percentage' : 'fixed',
        toNumeric4(body.value || 0),
        String(body.walletId || 'all'),
        ['monthly', 'weekly', 'yearly'].includes(body.period) ? body.period : 'monthly',
        Boolean(body.carryOver),
      ],
    );
  });
  notifyOwnChanged(auth.sub);
  return c.json({ ok: true, id });
});

domainRoutes.delete('/budgets/:id', async (c) => {
  const auth = c.get('auth')!;
  await withTenantTx({ userId: auth.sub }, async (client) => {
    await client.query(
      `UPDATE public.budgets SET status = 'deleted', deleted_at = now(), updated_at = now() WHERE owner_id = $1 AND id = $2`,
      [auth.sub, c.req.param('id')],
    );
  });
  notifyOwnChanged(auth.sub);
  return c.json({ ok: true });
});

// ----------------------------------------------------------------------------
// Debts & Atomic Repayments
// ----------------------------------------------------------------------------
domainRoutes.post('/debts', async (c) => {
  const auth = c.get('auth')!;
  const body = (await c.req.json().catch(() => null)) as Record<string, any> | null;
  if (!body?.id || !body?.personName) return c.json({ error: 'INVALID_DEBT' }, 400);

  const debtId = String(body.id);
  const dbType = normalizeDebtTypeForDb(body.type);
  const totalAmountNum = Number(body.totalAmount || 0);
  const explicitStatus = normalizeDebtStatusForDb(body.status);
  const currencyCode = String(body.currency || 'MMK').toUpperCase().slice(0, 3);

  await withLedgerOwnerLock(resolveLedgerLockKey(auth.sub), () => withTenantTx({ userId: auth.sub, isolationLevel: 'SERIALIZABLE' }, async (client) => {
    const dek = await getOrCreateOwnerDek(client, auth.sub);
    const personEnc = encryptSensitiveText(dek, String(body.personName), true);
    const noteEnc = encryptSensitiveText(dek, String(body.note || ''));
    const parityCols = await hasDebtParityColumns(client);
    const hasRepaymentsArray = Array.isArray(body.repayments);

    const validRepayments = hasRepaymentsArray
      ? (body.repayments as any[]).filter((r) => r && r.id && Number(r.amount) > 0)
      : [];

    let resolvedPaid = Number(body.paidAmount || 0);
    let resolvedStatus: 'pending' | 'settled' | 'deleted' = explicitStatus;

    if (parityCols) {
      const phoneEnc = encryptSensitiveText(dek, String(body.phone || ''));
      await client.query(
        `INSERT INTO public.debts (
           id, owner_id, shared_workspace_id, type, person_name_enc, person_name_iv_tag, person_blind_idx,
           phone_enc, phone_iv_tag, currency_code, total_amount, paid_amount, start_date, due_date,
           note_enc, note_iv_tag, wallet_id, status, created_by, created_by_name, last_edited_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)
         ON CONFLICT (owner_id, id) DO UPDATE
           SET shared_workspace_id = EXCLUDED.shared_workspace_id,
               type = EXCLUDED.type, person_name_enc = EXCLUDED.person_name_enc,
               person_name_iv_tag = EXCLUDED.person_name_iv_tag, person_blind_idx = EXCLUDED.person_blind_idx,
               phone_enc = EXCLUDED.phone_enc, phone_iv_tag = EXCLUDED.phone_iv_tag,
               currency_code = EXCLUDED.currency_code, total_amount = EXCLUDED.total_amount,
               paid_amount = EXCLUDED.paid_amount, start_date = EXCLUDED.start_date, due_date = EXCLUDED.due_date,
               note_enc = EXCLUDED.note_enc, note_iv_tag = EXCLUDED.note_iv_tag,
               wallet_id = EXCLUDED.wallet_id, status = EXCLUDED.status,
               created_by = COALESCE(public.debts.created_by, EXCLUDED.created_by),
               created_by_name = COALESCE(public.debts.created_by_name, EXCLUDED.created_by_name),
               last_edited_by = EXCLUDED.last_edited_by,
               deleted_at = NULL, version = public.debts.version + 1, updated_at = now()`,
        [
          debtId,
          auth.sub,
          body.sharedWalletId ? String(body.sharedWalletId) : null,
          dbType,
          personEnc.enc,
          personEnc.ivTag,
          personEnc.blindIdx,
          phoneEnc.enc,
          phoneEnc.ivTag,
          currencyCode,
          toNumeric4(totalAmountNum),
          toNumeric4(resolvedPaid),
          String(body.startDate || new Date().toISOString().slice(0, 10)).slice(0, 10),
          body.dueDate ? String(body.dueDate).slice(0, 10) : null,
          noteEnc.enc,
          noteEnc.ivTag,
          body.walletId || null,
          resolvedStatus,
          body.createdBy ? String(body.createdBy) : auth.sub,
          body.createdByName ? String(body.createdByName) : null,
          body.lastEditedBy ? String(body.lastEditedBy) : auth.sub,
        ],
      );
    } else {
      await client.query(
        `INSERT INTO public.debts (
           id, owner_id, shared_workspace_id, type, person_name_enc, person_name_iv_tag, person_blind_idx,
           currency_code, total_amount, paid_amount, start_date, due_date,
           note_enc, note_iv_tag, wallet_id, status, last_edited_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
         ON CONFLICT (owner_id, id) DO UPDATE
           SET shared_workspace_id = EXCLUDED.shared_workspace_id,
               type = EXCLUDED.type, person_name_enc = EXCLUDED.person_name_enc,
               person_name_iv_tag = EXCLUDED.person_name_iv_tag, person_blind_idx = EXCLUDED.person_blind_idx,
               currency_code = EXCLUDED.currency_code, total_amount = EXCLUDED.total_amount,
               paid_amount = EXCLUDED.paid_amount, start_date = EXCLUDED.start_date, due_date = EXCLUDED.due_date,
               note_enc = EXCLUDED.note_enc, note_iv_tag = EXCLUDED.note_iv_tag,
               wallet_id = EXCLUDED.wallet_id, status = EXCLUDED.status,
               last_edited_by = EXCLUDED.last_edited_by,
               deleted_at = NULL, version = public.debts.version + 1, updated_at = now()`,
        [
          debtId,
          auth.sub,
          body.sharedWalletId ? String(body.sharedWalletId) : null,
          dbType,
          personEnc.enc,
          personEnc.ivTag,
          personEnc.blindIdx,
          currencyCode,
          toNumeric4(totalAmountNum),
          toNumeric4(resolvedPaid),
          String(body.startDate || new Date().toISOString().slice(0, 10)).slice(0, 10),
          body.dueDate ? String(body.dueDate).slice(0, 10) : null,
          noteEnc.enc,
          noteEnc.ivTag,
          body.walletId || null,
          resolvedStatus,
          body.lastEditedBy ? String(body.lastEditedBy) : auth.sub,
        ],
      );
    }

    if (hasRepaymentsArray) {
      const keepIds = validRepayments.map((r) => String(r.id));
      if (keepIds.length > 0) {
        await client.query(
          `UPDATE public.debt_repayments
              SET deleted_at = now()
            WHERE owner_id = $1 AND debt_id = $2 AND deleted_at IS NULL AND NOT (id = ANY($3::text[]))`,
          [auth.sub, debtId, keepIds],
        );
      } else {
        await client.query(
          `UPDATE public.debt_repayments
              SET deleted_at = now()
            WHERE owner_id = $1 AND debt_id = $2 AND deleted_at IS NULL`,
          [auth.sub, debtId],
        );
      }

      for (const rep of validRepayments) {
        const repNoteEnc = encryptSensitiveText(dek, String(rep.note || ''));
        const repDate = String(rep.date || new Date().toISOString().slice(0, 10)).slice(0, 10);
        await client.query(
          `INSERT INTO public.debt_repayments (
             id, debt_id, owner_id, amount, currency_code, repayment_date, wallet_id, transaction_id, note_enc, note_iv_tag, deleted_at
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,NULL)
           ON CONFLICT (owner_id, id) DO UPDATE
             SET debt_id = EXCLUDED.debt_id,
                 amount = EXCLUDED.amount,
                 currency_code = EXCLUDED.currency_code,
                 repayment_date = EXCLUDED.repayment_date,
                 wallet_id = EXCLUDED.wallet_id,
                 transaction_id = COALESCE(EXCLUDED.transaction_id, public.debt_repayments.transaction_id),
                 note_enc = EXCLUDED.note_enc,
                 note_iv_tag = EXCLUDED.note_iv_tag,
                 deleted_at = NULL`,
          [
            String(rep.id),
            debtId,
            auth.sub,
            toNumeric4(Number(rep.amount)),
            currencyCode,
            repDate,
            rep.walletId || null,
            rep.transactionId ? String(rep.transactionId) : null,
            repNoteEnc.enc,
            repNoteEnc.ivTag,
          ],
        );
      }

      if (validRepayments.length > 0) {
        const activeRows = await client.query<{ amount: string; deleted_at: any }>(
          `SELECT amount::text, deleted_at FROM public.debt_repayments
            WHERE owner_id = $1 AND debt_id = $2 AND deleted_at IS NULL`,
          [auth.sub, debtId],
        );
        const computed = computeDebtPaidFromRepayments(totalAmountNum, activeRows.rows);
        resolvedPaid = computed.paidAmount;
        resolvedStatus = computed.dbStatus;
        await client.query(
          `UPDATE public.debts SET paid_amount = $3, status = $4, updated_at = now()
            WHERE owner_id = $1 AND id = $2`,
          [auth.sub, debtId, toNumeric4(resolvedPaid), resolvedStatus],
        );
      }
    }
  }));
  notifyOwnChanged(auth.sub);
  return c.json({ ok: true, id: debtId });
});

domainRoutes.post('/debts/:id/repayments', async (c) => {
  const auth = c.get('auth')!;
  const debtId = c.req.param('id');
  const body = (await c.req.json().catch(() => null)) as {
    repaymentId?: string;
    amount: number;
    date?: string;
    walletId?: string;
    walletAmount?: number;
    note?: string;
    createTransaction?: boolean;
    transactionId?: string;
  } | null;
  if (!body || Number(body.amount) <= 0) return c.json({ error: 'INVALID_REPAYMENT' }, 400);

  const repId = body.repaymentId || `rep_${Date.now()}_${randomUUID().slice(0, 6)}`;
  const dateStr = String(body.date || new Date().toISOString().slice(0, 10)).slice(0, 10);

  const out = await withLedgerOwnerLock(resolveLedgerLockKey(auth.sub), () => withTenantTx({ userId: auth.sub, isolationLevel: 'SERIALIZABLE' }, async (client) => {
    const dRes = await client.query<{
      type: string;
      currency_code: string;
      total_amount: string;
      paid_amount: string;
    }>('SELECT type, currency_code, total_amount::text, paid_amount::text FROM public.debts WHERE owner_id = $1 AND id = $2 FOR UPDATE', [auth.sub, debtId]);
    const debt = dRes.rows[0];
    if (!debt) return { notFound: true as const };

    const dek = await getOrCreateOwnerDek(client, auth.sub);
    const noteEnc = encryptSensitiveText(dek, body.note || '');
    const txId = body.transactionId
      ? String(body.transactionId)
      : (body.createTransaction && body.walletId ? `tx_rep_${Date.now()}_${randomUUID().slice(0, 6)}` : null);

    await client.query(
      `INSERT INTO public.debt_repayments (id, debt_id, owner_id, amount, currency_code, repayment_date, wallet_id, transaction_id, note_enc, note_iv_tag, deleted_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,NULL)
       ON CONFLICT (owner_id, id) DO UPDATE
         SET amount = EXCLUDED.amount,
             repayment_date = EXCLUDED.repayment_date,
             wallet_id = EXCLUDED.wallet_id,
             transaction_id = COALESCE(EXCLUDED.transaction_id, public.debt_repayments.transaction_id),
             note_enc = EXCLUDED.note_enc,
             note_iv_tag = EXCLUDED.note_iv_tag,
             deleted_at = NULL`,
      [repId, debtId, auth.sub, toNumeric4(body.amount), debt.currency_code, dateStr, body.walletId || null, txId, noteEnc.enc, noteEnc.ivTag],
    );

    const activeRows = await client.query<{ amount: string; deleted_at: any }>(
      `SELECT amount::text, deleted_at FROM public.debt_repayments
        WHERE owner_id = $1 AND debt_id = $2 AND deleted_at IS NULL`,
      [auth.sub, debtId],
    );
    const computed = computeDebtPaidFromRepayments(Number(debt.total_amount), activeRows.rows);
    const nextPaid = computed.paidAmount;
    const nextStatus = computed.dbStatus;
    await client.query(
      `UPDATE public.debts SET paid_amount = $3, status = $4, version = version + 1, updated_at = now() WHERE owner_id = $1 AND id = $2`,
      [auth.sub, debtId, toNumeric4(nextPaid), nextStatus],
    );

    if (body.createTransaction && txId && body.walletId) {
      await postJournalEntryInTx(client, {
        id: txId,
        ownerId: auth.sub,
        actorId: auth.sub,
        entryDate: dateStr,
        type: debt.type === 'lent' ? 'income' : 'expense',
        entryType: 'debt_repayment',
        category: debt.type === 'lent' ? 'cat_debt_repayment' : 'cat_debt_payment',
        walletId: body.walletId,
        currencyCode: debt.currency_code,
        amount: body.walletAmount ?? body.amount,
        note: body.note || 'Debt repayment',
        debtId,
        debtRepaymentId: repId,
      });
    }

    return { ok: true as const, repId, transactionId: txId, paidAmount: nextPaid, status: computed.clientStatus };
  }));

  if ('notFound' in out) return c.json({ error: 'DEBT_NOT_FOUND' }, 404);
  notifyOwnChanged(auth.sub);
  return c.json(out, 201);
});

domainRoutes.delete('/debts/:id', async (c) => {
  const auth = c.get('auth')!;
  const debtId = c.req.param('id');
  await withTenantTx({ userId: auth.sub }, async (client) => {
    await client.query(
      `UPDATE public.debt_repayments SET deleted_at = now() WHERE owner_id = $1 AND debt_id = $2 AND deleted_at IS NULL`,
      [auth.sub, debtId],
    );
    await client.query(
      `UPDATE public.debts SET status = 'deleted', deleted_at = now(), updated_at = now() WHERE owner_id = $1 AND id = $2`,
      [auth.sub, debtId],
    );
  });
  notifyOwnChanged(auth.sub);
  return c.json({ ok: true });
});

// ----------------------------------------------------------------------------
// Savings Pots & Step-Up Protected Locked Withdrawals
// ----------------------------------------------------------------------------
domainRoutes.post('/savings-pots', async (c) => {
  const auth = c.get('auth')!;
  const body = (await c.req.json().catch(() => null)) as Record<string, any> | null;
  if (!body?.id || !body?.name) return c.json({ error: 'INVALID_POT' }, 400);

  await withTenantTx({ userId: auth.sub }, async (client) => {
    await client.query(
      `INSERT INTO public.savings_pots (
         id, owner_id, name, target_amount, currency_code, is_locked, lock_until, archived
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (owner_id, id) DO UPDATE
         SET name = EXCLUDED.name, target_amount = EXCLUDED.target_amount,
             is_locked = EXCLUDED.is_locked, lock_until = EXCLUDED.lock_until,
             archived = EXCLUDED.archived, status = CASE WHEN EXCLUDED.archived THEN 'archived' ELSE 'active' END,
             version = public.savings_pots.version + 1, updated_at = now()`,
      [
        String(body.id),
        auth.sub,
        String(body.name),
        toNumeric4(body.targetAmount || 1),
        String(body.currency || 'MMK').toUpperCase().slice(0, 3),
        Boolean(body.isLocked),
        body.lockUntil ? String(body.lockUntil).slice(0, 10) : null,
        Boolean(body.archived),
      ],
    );
  });
  notifyOwnChanged(auth.sub);
  return c.json({ ok: true, id: body.id });
});

domainRoutes.post('/savings-pots/:id/contributions', async (c) => {
  const auth = c.get('auth')!;
  const potId = c.req.param('id');
  const body = (await c.req.json().catch(() => null)) as {
    id?: string;
    amount: number;
    type: 'in' | 'out';
    date?: string;
    note?: string;
    walletId?: string;
    transactionId?: string;
  } | null;
  if (!body || Number(body.amount) <= 0 || !['in', 'out'].includes(body.type)) {
    return c.json({ error: 'INVALID_CONTRIBUTION' }, 400);
  }

  // Check Step-up lock before touching DB if withdrawing from locked savings pot!
  const potCheck = await withTenantTx({ userId: auth.sub }, async (client) => {
    const r = await client.query<{ is_locked: boolean; lock_until: Date | null }>(
      'SELECT is_locked, lock_until FROM public.savings_pots WHERE owner_id = $1 AND id = $2',
      [auth.sub, potId],
    );
    return r.rows[0] || null;
  });
  if (!potCheck) return c.json({ error: 'SAVINGS_POT_NOT_FOUND' }, 404);
  if (
    body.type === 'out' &&
    (potCheck.is_locked || (potCheck.lock_until && potCheck.lock_until.toISOString().slice(0, 10) > new Date().toISOString().slice(0, 10)))
  ) {
    const stepUp = await consumeStepUpToken(c, auth.sub);
    if (!stepUp.ok) return stepUp.response;
  }

  const contribId = body.id || `potentry_${Date.now()}_${randomUUID().slice(0, 6)}`;
  const dateStr = String(body.date || new Date().toISOString().slice(0, 10)).slice(0, 10);

  const out = await withLedgerOwnerLock(resolveLedgerLockKey(auth.sub), () => withTenantTx({ userId: auth.sub, isolationLevel: 'SERIALIZABLE' }, async (client) => {
    await client.query('SELECT id FROM public.savings_pots WHERE owner_id = $1 AND id = $2 FOR UPDATE', [auth.sub, potId]);
    if (body.type === 'out') {
      const balRes = await client.query<{ saved: string }>(
        `SELECT COALESCE(SUM(CASE WHEN direction='in' THEN amount ELSE -amount END), 0)::text AS saved
           FROM public.savings_contributions WHERE owner_id = $1 AND pot_id = $2`,
        [auth.sub, potId],
      );
      if (Number(balRes.rows[0]?.saved || 0) + 0.0001 < Number(body.amount)) {
        return { overdrawn: true as const };
      }
    }

    const dek = await getOrCreateOwnerDek(client, auth.sub);
    const noteEnc = encryptSensitiveText(dek, body.note || '');
    const txId = body.walletId ? (body.transactionId || `tx_pot_${Date.now()}_${randomUUID().slice(0, 6)}`) : null;

    await client.query(
      `INSERT INTO public.savings_contributions (
         id, pot_id, owner_id, amount, direction, contrib_date, note_enc, note_iv_tag, wallet_id, transaction_id
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [contribId, potId, auth.sub, toNumeric4(body.amount), body.type, dateStr, noteEnc.enc, noteEnc.ivTag, body.walletId || null, txId],
    );

    if (txId && body.walletId) {
      await postJournalEntryInTx(client, {
        id: txId,
        ownerId: auth.sub,
        actorId: auth.sub,
        entryDate: dateStr,
        type: body.type === 'in' ? 'expense' : 'income',
        entryType: 'savings_transfer',
        category: body.type === 'in' ? 'cat_expense_other' : 'cat_income_other',
        walletId: body.walletId,
        currencyCode: 'MMK',
        amount: body.amount,
        note: body.note || 'Savings pot transfer',
        savingsPotId: potId,
      });
    }
    return { overdrawn: false as const, id: contribId, transactionId: txId };
  }));

  if (out.overdrawn) return c.json({ error: 'INSUFFICIENT_SAVINGS_BALANCE' }, 400);
  notifyOwnChanged(auth.sub);
  return c.json(out, 201);
});

domainRoutes.delete('/savings-pots/:id', async (c) => {
  const auth = c.get('auth')!;
  await withTenantTx({ userId: auth.sub }, async (client) => {
    await client.query(
      `UPDATE public.savings_pots SET status = 'deleted', deleted_at = now(), updated_at = now() WHERE owner_id = $1 AND id = $2`,
      [auth.sub, c.req.param('id')],
    );
  });
  notifyOwnChanged(auth.sub);
  return c.json({ ok: true });
});

// ----------------------------------------------------------------------------
// Shops & Vehicles CRUD
// ----------------------------------------------------------------------------
domainRoutes.post('/shops', async (c) => {
  const auth = c.get('auth')!;
  const body = (await c.req.json().catch(() => null)) as Record<string, any> | null;
  if (!body?.id || !body?.name) return c.json({ error: 'INVALID_SHOP' }, 400);
  await withTenantTx({ userId: auth.sub }, async (client) => {
    const dek = await getOrCreateOwnerDek(client, auth.sub);
    const phoneEnc = encryptSensitiveText(dek, body.phone || '');
    const phonesEnc = encryptSensitiveText(dek, body.phones ? JSON.stringify(body.phones) : '');
    const addrEnc = encryptSensitiveText(dek, body.address || '');
    const addrsEnc = encryptSensitiveText(dek, body.addresses ? JSON.stringify(body.addresses) : '');
    const kpayEnc = encryptSensitiveText(dek, body.kpayNumber || '');
    const gNotesEnc = encryptSensitiveText(dek, body.generalNotes || '');

    await client.query(
      `INSERT INTO public.shops (
         id, owner_id, name, name_en, name_th, name_zh,
         phone_enc, phone_iv_tag, phones_enc, phones_iv_tag,
         address_enc, address_iv_tag, addresses_enc, addresses_iv_tag,
         kpay_enc, kpay_iv_tag, general_notes_enc, general_notes_iv_tag,
         state_region, township, city, ward, note, shop_category, custom_category, sub_category,
         latitude, longitude, items, last_edited_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$2)
       ON CONFLICT (owner_id, id) DO UPDATE
         SET name = EXCLUDED.name, name_en = EXCLUDED.name_en,
             phone_enc = EXCLUDED.phone_enc, phone_iv_tag = EXCLUDED.phone_iv_tag,
             phones_enc = EXCLUDED.phones_enc, phones_iv_tag = EXCLUDED.phones_iv_tag,
             address_enc = EXCLUDED.address_enc, address_iv_tag = EXCLUDED.address_iv_tag,
             addresses_enc = EXCLUDED.addresses_enc, addresses_iv_tag = EXCLUDED.addresses_iv_tag,
             kpay_enc = EXCLUDED.kpay_enc, kpay_iv_tag = EXCLUDED.kpay_iv_tag,
             general_notes_enc = EXCLUDED.general_notes_enc, general_notes_iv_tag = EXCLUDED.general_notes_iv_tag,
             city = EXCLUDED.city, state_region = EXCLUDED.state_region, township = EXCLUDED.township, ward = EXCLUDED.ward,
             note = EXCLUDED.note, shop_category = EXCLUDED.shop_category, custom_category = EXCLUDED.custom_category,
             sub_category = EXCLUDED.sub_category, latitude = EXCLUDED.latitude, longitude = EXCLUDED.longitude,
             items = EXCLUDED.items, status = 'active', deleted_at = NULL, version = public.shops.version + 1, updated_at = now()`,
      [
        String(body.id), auth.sub, String(body.name), body.nameEn || null, body.nameTh || null, body.nameZh || null,
        phoneEnc.enc, phoneEnc.ivTag, phonesEnc.enc, phonesEnc.ivTag,
        addrEnc.enc, addrEnc.ivTag, addrsEnc.enc, addrsEnc.ivTag,
        kpayEnc.enc, kpayEnc.ivTag, gNotesEnc.enc, gNotesEnc.ivTag,
        body.stateRegion || null, body.township || null, body.city || null, body.ward || null,
        body.note || null, body.shopCategory || null, body.customCategory || null, body.subCategory || null,
        body.latitude ?? null, body.longitude ?? null, JSON.stringify(Array.isArray(body.items) ? body.items : []),
      ],
    );
  });
  return c.json({ ok: true, id: body.id });
});

domainRoutes.delete('/shops/:id', async (c) => {
  const auth = c.get('auth')!;
  await withTenantTx({ userId: auth.sub }, async (client) => {
    await client.query(`UPDATE public.shops SET status = 'deleted', deleted_at = now(), updated_at = now() WHERE owner_id = $1 AND id = $2`, [auth.sub, c.req.param('id')]);
  });
  return c.json({ ok: true });
});

domainRoutes.post('/vehicles', async (c) => {
  const auth = c.get('auth')!;
  const body = (await c.req.json().catch(() => null)) as Record<string, any> | null;
  if (!body?.id || !body?.name) return c.json({ error: 'INVALID_VEHICLE' }, 400);
  await withTenantTx({ userId: auth.sub }, async (client) => {
    const dek = await getOrCreateOwnerDek(client, auth.sub);
    const notesEnc = encryptSensitiveText(dek, body.notes || '');
    const polEnc = encryptSensitiveText(dek, body.insurancePolicyNumber || '');
    await client.query(
      `INSERT INTO public.vehicles (
         id, owner_id, name, plate_number, type, fuel_type, current_odometer, odometer_unit,
         initial_odometer, tank_capacity, recommended_psi_front, recommended_psi_rear,
         wallet_id, color, notes_enc, notes_iv_tag, insurance_company, insurance_policy_enc,
         insurance_policy_iv_tag, insurance_expiry_date, is_active, last_edited_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$2)
       ON CONFLICT (owner_id, id) DO UPDATE
         SET name = EXCLUDED.name, plate_number = EXCLUDED.plate_number, type = EXCLUDED.type,
             fuel_type = EXCLUDED.fuel_type, current_odometer = EXCLUDED.current_odometer,
             odometer_unit = EXCLUDED.odometer_unit, tank_capacity = EXCLUDED.tank_capacity,
             recommended_psi_front = EXCLUDED.recommended_psi_front, recommended_psi_rear = EXCLUDED.recommended_psi_rear,
             wallet_id = EXCLUDED.wallet_id, color = EXCLUDED.color, notes_enc = EXCLUDED.notes_enc,
             notes_iv_tag = EXCLUDED.notes_iv_tag, insurance_company = EXCLUDED.insurance_company,
             insurance_policy_enc = EXCLUDED.insurance_policy_enc, insurance_policy_iv_tag = EXCLUDED.insurance_policy_iv_tag,
             insurance_expiry_date = EXCLUDED.insurance_expiry_date, is_active = EXCLUDED.is_active,
             status = 'active', deleted_at = NULL, version = public.vehicles.version + 1, updated_at = now()`,
      [
        String(body.id), auth.sub, String(body.name), String(body.plateNumber || ''),
        ['car', 'motorcycle', 'truck', 'van', 'other'].includes(body.type) ? body.type : 'car',
        String(body.fuelType || 'Octane 92'), Number(body.currentOdometer || 0),
        body.odometerUnit === 'mi' ? 'mi' : 'km',
        body.initialOdometer ?? body.currentOdometer ?? 0, body.tankCapacity ?? null,
        body.recommendedTirePressureFront ?? null, body.recommendedTirePressureRear ?? null,
        body.walletId || null, body.color || null, notesEnc.enc, notesEnc.ivTag,
        body.insuranceCompany || null, polEnc.enc, polEnc.ivTag,
        body.insuranceExpiryDate || null, body.isActive !== false,
      ],
    );
  });
  return c.json({ ok: true, id: body.id });
});

domainRoutes.delete('/vehicles/:id', async (c) => {
  const auth = c.get('auth')!;
  await withTenantTx({ userId: auth.sub }, async (client) => {
    await client.query(`UPDATE public.vehicles SET status = 'deleted', deleted_at = now(), updated_at = now() WHERE owner_id = $1 AND id = $2`, [auth.sub, c.req.param('id')]);
  });
  return c.json({ ok: true });
});

domainRoutes.post('/fuel-logs', async (c) => {
  const auth = c.get('auth')!;
  const body = (await c.req.json().catch(() => null)) as Record<string, any> | null;
  if (!body?.id || !body?.vehicleId) return c.json({ error: 'INVALID_FUEL_LOG' }, 400);
  await withTenantTx({ userId: auth.sub }, async (client) => {
    await client.query(
      `INSERT INTO public.fuel_logs (
         id, owner_id, vehicle_id, vehicle_name, log_date, odometer, liters, price_per_liter, total_cost,
         is_full_tank, fuel_type, gas_station, sync_to_expense, transaction_id, wallet_id, note,
         distance_since_last, fuel_efficiency, cost_per_distance, last_edited_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$2)
       ON CONFLICT (owner_id, id) DO UPDATE
         SET odometer = EXCLUDED.odometer, liters = EXCLUDED.liters, price_per_liter = EXCLUDED.price_per_liter,
             total_cost = EXCLUDED.total_cost, is_full_tank = EXCLUDED.is_full_tank, gas_station = EXCLUDED.gas_station,
             note = EXCLUDED.note, status = 'active', deleted_at = NULL, version = public.fuel_logs.version + 1, updated_at = now()`,
      [
        String(body.id), auth.sub, String(body.vehicleId), body.vehicleName || null,
        String(body.date || new Date().toISOString().slice(0, 10)).slice(0, 10),
        Number(body.odometer || 0), Number(body.liters || 0), Number(body.pricePerLiter || 0),
        toNumeric4(body.totalCost || 0), body.isFullTank !== false, String(body.fuelType || 'Octane 92'),
        body.gasStation || null, Boolean(body.syncToExpense), body.transactionId || null, body.walletId || null,
        body.note || null, body.distanceSinceLast ?? null, body.fuelEfficiency ?? null, body.costPerDistance ?? null,
      ],
    );
  });
  return c.json({ ok: true, id: body.id });
});

domainRoutes.delete('/fuel-logs/:id', async (c) => {
  const auth = c.get('auth')!;
  await withTenantTx({ userId: auth.sub }, async (client) => {
    await client.query(`UPDATE public.fuel_logs SET status = 'deleted', deleted_at = now(), updated_at = now() WHERE owner_id = $1 AND id = $2`, [auth.sub, c.req.param('id')]);
  });
  return c.json({ ok: true });
});

domainRoutes.post('/vehicle-maintenance', async (c) => {
  const auth = c.get('auth')!;
  const body = (await c.req.json().catch(() => null)) as Record<string, any> | null;
  if (!body?.id || !body?.vehicleId) return c.json({ error: 'INVALID_MAINT' }, 400);
  await withTenantTx({ userId: auth.sub }, async (client) => {
    await client.query(
      `INSERT INTO public.vehicle_maintenance (
         id, owner_id, vehicle_id, vehicle_name, log_date, odometer, service_type, title, cost, labor_cost,
         spare_part_brand, workshop_name, expected_lifespan_km, expected_lifespan_days,
         last_replaced_date, last_replaced_odometer, sync_to_expense, transaction_id, wallet_id, note, last_edited_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$2)
       ON CONFLICT (owner_id, id) DO UPDATE
         SET odometer = EXCLUDED.odometer, service_type = EXCLUDED.service_type, title = EXCLUDED.title,
             cost = EXCLUDED.cost, labor_cost = EXCLUDED.labor_cost, spare_part_brand = EXCLUDED.spare_part_brand,
             workshop_name = EXCLUDED.workshop_name, note = EXCLUDED.note,
             status = 'active', deleted_at = NULL, version = public.vehicle_maintenance.version + 1, updated_at = now()`,
      [
        String(body.id), auth.sub, String(body.vehicleId), body.vehicleName || null,
        String(body.date || new Date().toISOString().slice(0, 10)).slice(0, 10),
        Number(body.odometer || 0), String(body.serviceType || 'other'), String(body.title || 'Service'),
        toNumeric4(body.cost || 0), body.laborCost != null ? toNumeric4(body.laborCost) : null,
        body.sparePartBrand || null, body.workshopName || null, body.expectedLifespanKm ?? null, body.expectedLifespanDays ?? null,
        body.lastReplacedDate || null, body.lastReplacedOdometer ?? null,
        Boolean(body.syncToExpense), body.transactionId || null, body.walletId || null, body.note || null,
      ],
    );
  });
  return c.json({ ok: true, id: body.id });
});

domainRoutes.delete('/vehicle-maintenance/:id', async (c) => {
  const auth = c.get('auth')!;
  await withTenantTx({ userId: auth.sub }, async (client) => {
    await client.query(`UPDATE public.vehicle_maintenance SET status = 'deleted', deleted_at = now(), updated_at = now() WHERE owner_id = $1 AND id = $2`, [auth.sub, c.req.param('id')]);
  });
  return c.json({ ok: true });
});

domainRoutes.post('/tire-pressure-logs', async (c) => {
  const auth = c.get('auth')!;
  const body = (await c.req.json().catch(() => null)) as Record<string, any> | null;
  if (!body?.id || !body?.vehicleId) return c.json({ error: 'INVALID_TIRE_LOG' }, 400);
  await withTenantTx({ userId: auth.sub }, async (client) => {
    await client.query(
      `INSERT INTO public.tire_pressure_logs (
         id, owner_id, vehicle_id, vehicle_name, log_date, odometer,
         front_left_psi, front_right_psi, rear_left_psi, rear_right_psi, front_psi, rear_psi,
         tire_condition, service_place, cost, sync_to_expense, transaction_id, wallet_id, note, next_check_date, last_edited_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$2)
       ON CONFLICT (owner_id, id) DO UPDATE
         SET note = EXCLUDED.note, status = 'active', deleted_at = NULL, version = public.tire_pressure_logs.version + 1, updated_at = now()`,
      [
        String(body.id), auth.sub, String(body.vehicleId), body.vehicleName || null,
        String(body.date || new Date().toISOString().slice(0, 10)).slice(0, 10),
        body.odometer ?? null, body.frontLeftPsi ?? null, body.frontRightPsi ?? null,
        body.rearLeftPsi ?? null, body.rearRightPsi ?? null, body.frontPsi ?? null, body.rearPsi ?? null,
        body.tireCondition || null, body.servicePlace || null, body.cost != null ? toNumeric4(body.cost) : null,
        Boolean(body.syncToExpense), body.transactionId || null, body.walletId || null, body.note || null, body.nextCheckDate || null,
      ],
    );
  });
  return c.json({ ok: true, id: body.id });
});

domainRoutes.delete('/tire-pressure-logs/:id', async (c) => {
  const auth = c.get('auth')!;
  await withTenantTx({ userId: auth.sub }, async (client) => {
    await client.query(`UPDATE public.tire_pressure_logs SET status = 'deleted', deleted_at = now(), updated_at = now() WHERE owner_id = $1 AND id = $2`, [auth.sub, c.req.param('id')]);
  });
  return c.json({ ok: true });
});

// Clear All Account Data (Immutable Ledger Reverse + Soft-Delete Entities)
domainRoutes.post('/account/clear-data', async (c) => {
  const auth = c.get('auth')!;
  await withLedgerOwnerLock(resolveLedgerLockKey(auth.sub), () => withTenantTx({ userId: auth.sub, isolationLevel: 'SERIALIZABLE' }, async (client) => {
    const activeEntries = await client.query<{ id: string }>(
      'SELECT id FROM public.v_active_journal_entries WHERE owner_id = $1',
      [auth.sub],
    );
    for (const row of activeEntries.rows) {
      await reverseJournalEntryInTx(client, {
        ownerId: auth.sub,
        actorId: auth.sub,
        targetId: row.id,
        reason: 'account_reset',
      });
    }
    for (const tbl of ['debts', 'budgets', 'shops', 'fuel_logs', 'vehicle_maintenance', 'tire_pressure_logs', 'vehicles', 'savings_pots']) {
      await client.query(`UPDATE public.${tbl} SET status = 'deleted', deleted_at = now() WHERE owner_id = $1`, [auth.sub]);
    }
    // [v7.7.0 + v7.7.2 E-01] Clear Daily Notes text + root-doc custom lists/scalars
    await client.query(
      `UPDATE public.daily_notes
          SET status = 'deleted', text_enc = NULL, text_iv_tag = NULL, deleted_at = now(), updated_at_ms = $2
        WHERE owner_id = $1`,
      [auth.sub, Date.now()],
    );
    await client.query(
      `UPDATE public.accounts
          SET custom_units_json = '[]'::jsonb,
              custom_gas_stations_json = '[]'::jsonb,
              deleted_category_ids_json = '[]'::jsonb,
              deleted_budget_ids_json = '[]'::jsonb,
              daily_spending_limit = 0,
              monthly_savings_target = 0,
              savings_target_enabled = false,
              updated_at = now()
        WHERE id = $1`,
      [auth.sub],
    );
    await client.query(`UPDATE public.categories SET status = 'deleted', deleted_at = now() WHERE owner_id = $1 AND is_custom = true`, [auth.sub]);
    await client.query(`UPDATE public.wallets SET status = 'deleted', deleted_at = now() WHERE owner_id = $1 AND id <> 'cash'`, [auth.sub]);
    await client.query(`UPDATE public.wallets SET initial_balance = 0, cached_balance = 0, status = 'active' WHERE owner_id = $1 AND id = 'cash'`, [auth.sub]);
    await appendAuditLog(client, {
      actorId: auth.sub,
      actorEmail: auth.email,
      action: 'account_clear_all_data',
      targetId: auth.sub,
      result: 'success',
      detailSummary: `reversed=${activeEntries.rows.length}`,
      ip: extractClientIp(c),
    });
  }));
  return c.json({ ok: true });
});

// ----------------------------------------------------------------------------
// Daily Notes (v7.7.0 နေ့စဉ်မှတ်စု — Owner-Only DEK-Encrypted Diary)
// ----------------------------------------------------------------------------
domainRoutes.get('/journal', async (c) => {
  const auth = c.get('auth')!;
  const startDate = (c.req.query('startDate') || '').trim();
  const endDate = (c.req.query('endDate') || '').trim();

  const out = await withTenantTx({ userId: auth.sub }, async (client) => {
    const dek = await getOrCreateOwnerDek(client, auth.sub);
    const params: any[] = [auth.sub];
    let dateClause = '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(startDate) && /^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
      dateClause = ' AND entry_date >= $2::date AND entry_date <= $3::date';
      params.push(startDate, endDate);
    }
    const entriesRes = await client.query(
      `SELECT id, owner_id, entry_date, text_enc, text_iv_tag, revision, created_at_ms, updated_at_ms
         FROM public.daily_notes
        WHERE owner_id = $1 AND status = 'active'${dateClause}
        ORDER BY entry_date DESC, updated_at_ms DESC`,
      params,
    );
    const tombRes = await client.query<{ id: string }>(
      `SELECT id FROM public.daily_notes WHERE owner_id = $1 AND status = 'deleted'`,
      [auth.sub],
    );
    const entries = entriesRes.rows.map((r) => ({
      id: r.id,
      userId: r.owner_id,
      date: r.entry_date instanceof Date ? r.entry_date.toISOString().slice(0, 10) : String(r.entry_date).slice(0, 10),
      text: decryptSensitiveText(dek, r.text_enc, r.text_iv_tag),
      revision: Number(r.revision || 1),
      createdAt: Number(r.created_at_ms),
      updatedAt: Number(r.updated_at_ms),
    }));
    return { entries, tombstones: tombRes.rows.map((t) => t.id) };
  });

  return c.json(out);
});

domainRoutes.post('/journal/upsert', async (c) => {
  const auth = c.get('auth')!;
  const body = (await c.req.json().catch(() => null)) as Record<string, any> | null;
  const text = typeof body?.text === 'string' ? body.text.slice(0, 20000) : '';
  const id = String(body?.id || '').trim();
  const dateStr = String(body?.date || '').slice(0, 10);
  if (!id || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr) || !text.trim()) {
    return c.json({ error: 'INVALID_JOURNAL_ENTRY' }, 400);
  }
  const nowMs = Date.now();
  const createdAtMs = Number.isFinite(Number(body?.createdAt)) ? Number(body?.createdAt) : nowMs;
  const updatedAtMs = Number.isFinite(Number(body?.updatedAt)) ? Number(body?.updatedAt) : nowMs;
  const revision = Math.max(1, Number(body?.revision || 1));

  await withTenantTx({ userId: auth.sub }, async (client) => {
    const dek = await getOrCreateOwnerDek(client, auth.sub);
    const enc = encryptSensitiveText(dek, text);
    await client.query(
      `INSERT INTO public.daily_notes (
         id, owner_id, entry_date, text_enc, text_iv_tag, revision, status, created_at_ms, updated_at_ms
       ) VALUES ($1,$2,$3::date,$4,$5,$6,'active',$7,$8)
       ON CONFLICT (owner_id, id) DO UPDATE
         SET entry_date = EXCLUDED.entry_date,
             text_enc = EXCLUDED.text_enc,
             text_iv_tag = EXCLUDED.text_iv_tag,
             revision = GREATEST(public.daily_notes.revision, EXCLUDED.revision),
             status = 'active',
             deleted_at = NULL,
             updated_at_ms = GREATEST(public.daily_notes.updated_at_ms, EXCLUDED.updated_at_ms)`,
      [id, auth.sub, dateStr, enc.enc, enc.ivTag, revision, createdAtMs, updatedAtMs],
    );
  });
  return c.json({ ok: true, id });
});

domainRoutes.delete('/journal/:id', async (c) => {
  const auth = c.get('auth')!;
  const id = String(c.req.param('id') || '').trim();
  if (!id) return c.json({ error: 'INVALID_ID' }, 400);
  const nowMs = Date.now();
  await withTenantTx({ userId: auth.sub }, async (client) => {
    await client.query(
      `INSERT INTO public.daily_notes (
         id, owner_id, entry_date, text_enc, text_iv_tag, revision, status, created_at_ms, updated_at_ms, deleted_at
       ) VALUES ($1,$2,CURRENT_DATE,NULL,NULL,1,'deleted',$3,$3,now())
       ON CONFLICT (owner_id, id) DO UPDATE
         SET status = 'deleted',
             text_enc = NULL,
             text_iv_tag = NULL,
             deleted_at = now(),
             updated_at_ms = GREATEST(public.daily_notes.updated_at_ms, $3)`,
      [id, auth.sub, nowMs],
    );
  });
  return c.json({ ok: true, id });
});
