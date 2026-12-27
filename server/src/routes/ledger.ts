import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import type { PoolClient } from 'pg';
import { getConfig } from '../config.js';
import {
  computeMerkleRoot,
  deriveBlindIndex,
  sha256Hex,
  signPayloadEd25519,
  toNumeric4,
  verifyPayloadEd25519,
} from '../crypto/envelope.js';
import {
  appendAuditLog,
  decryptSensitiveText,
  encryptSensitiveText,
  getOrCreateOwnerDek,
  getRedis,
  withTenantTx,
} from '../db.js';
import { consumeStepUpToken, extractClientIp, requireAuth, type AuthVariables } from '../middleware/auth.js';
import { normalizeDebtStatusForClient, normalizeDebtTypeForClient } from './debtMapping.js';
import { isTerminallyVoidedTransaction, normalizeWorkspaceOwnerId, resolveWalletScopeAndPermission, sharedWorkspaceOwnerId } from '../ledgerAccess.js';
import { rememberLedgerLockAlias, resolveLedgerLockKey, withLedgerOwnerLock } from '../ledgerLock.js';
import { isIdenticalUpsertPayload, isStaleUpsert } from '../upsertIdempotency.js';
import { idempotencyMiddleware } from '../idempotency.js';
import {
  computeWorkspaceStamp,
  memberSharedWorkspaceIds,
  ownerChannel,
  publishLedgerChanged,
  sharedChannel,
  stampEtag,
  stampMatches,
} from '../syncNotify.js';

export const ledgerRoutes = new Hono<{ Variables: Partial<AuthVariables> }>();

export function ledgerPostFailure(
  err: { message?: string } | null | undefined,
  nodeEnv = getConfig().nodeEnv,
): {
  error: 'LEDGER_POST_FAILED';
  message?: string;
} {
  if (nodeEnv === 'production') {
    return { error: 'LEDGER_POST_FAILED' };
  }
  return { error: 'LEDGER_POST_FAILED', message: err?.message };
}

// [v7.7.91] Queue-task idempotency (claim/replay/409) on the
// mutating ledger routes only — GET state/events and the public
// export/verify route stay outside it.
// [v7.7.93] '/transactions/*' alone matches BOTH the exact
// /transactions and /transactions/:id in Hono. Listing the exact
// pattern too ran idempotencyMiddleware twice on POST
// /transactions; the second run waited on the first run's own
// claim until CLAIM_WAIT_MS expired -> 409, no tx created.
for (const p of ['/transactions/*', '/transfers', '/sync']) {
  ledgerRoutes.use(p, requireAuth, idempotencyMiddleware);
}

export interface LedgerLineSpec {
  accountCode: string;
  walletId: string | null;
  currencyCode: string;
  debit: string;
  credit: string;
}

export function buildDoubleEntryLines(tx: {
  type: 'income' | 'expense';
  amount: number | string;
  category: string;
  walletId: string;
  currencyCode: string;
  isTransfer?: boolean;
  isReconcile?: boolean;
  splits?: Array<{ category: string; amount: number }>;
}): LedgerLineSpec[] {
  const amtNum = Number(tx.amount || 0);
  const amtStr = toNumeric4(amtNum);
  const curr = (tx.currencyCode || 'MMK').toUpperCase().slice(0, 3);
  const lines: LedgerLineSpec[] = [];

  if (tx.isTransfer) {
    if (tx.type === 'expense') {
      lines.push({ accountCode: 'CLEARING:TRANSFER', walletId: null, currencyCode: curr, debit: amtStr, credit: '0.0000' });
      lines.push({ accountCode: `ASSET:WALLET:${tx.walletId}`, walletId: tx.walletId, currencyCode: curr, debit: '0.0000', credit: amtStr });
    } else {
      lines.push({ accountCode: `ASSET:WALLET:${tx.walletId}`, walletId: tx.walletId, currencyCode: curr, debit: amtStr, credit: '0.0000' });
      lines.push({ accountCode: 'CLEARING:TRANSFER', walletId: null, currencyCode: curr, debit: '0.0000', credit: amtStr });
    }
    return lines;
  }

  if (tx.isReconcile || tx.category === 'cat_reconcile') {
    if (tx.type === 'income') {
      lines.push({ accountCode: `ASSET:WALLET:${tx.walletId}`, walletId: tx.walletId, currencyCode: curr, debit: amtStr, credit: '0.0000' });
      lines.push({ accountCode: 'EQUITY:RECONCILE', walletId: null, currencyCode: curr, debit: '0.0000', credit: amtStr });
    } else {
      lines.push({ accountCode: 'EQUITY:RECONCILE', walletId: null, currencyCode: curr, debit: amtStr, credit: '0.0000' });
      lines.push({ accountCode: `ASSET:WALLET:${tx.walletId}`, walletId: tx.walletId, currencyCode: curr, debit: '0.0000', credit: amtStr });
    }
    return lines;
  }

  const validSplits = Array.isArray(tx.splits)
    ? tx.splits.filter((s) => s && s.category && Number(s.amount) > 0)
    : [];

  if (validSplits.length > 0 && tx.type === 'expense') {
    let runningCents = 0;
    const totalCents = Math.round(amtNum * 10000);
    for (const sp of validSplits) {
      const spCents = Math.round(Number(sp.amount) * 10000);
      runningCents += spCents;
      lines.push({
        accountCode: `EXPENSE:${sp.category}`,
        walletId: null,
        currencyCode: curr,
        debit: (spCents / 10000).toFixed(4),
        credit: '0.0000',
      });
    }
    const remainderCents = totalCents - runningCents;
    if (remainderCents > 0) {
      lines.push({
        accountCode: `EXPENSE:${tx.category || 'cat_expense_other'}`,
        walletId: null,
        currencyCode: curr,
        debit: (remainderCents / 10000).toFixed(4),
        credit: '0.0000',
      });
    }
    // Balance credit equals total debits
    const debitSumCents = lines.reduce((acc, l) => acc + Math.round(Number(l.debit) * 10000), 0);
    lines.push({
      accountCode: `ASSET:WALLET:${tx.walletId}`,
      walletId: tx.walletId,
      currencyCode: curr,
      debit: '0.0000',
      credit: (debitSumCents / 10000).toFixed(4),
    });
    return lines;
  }

  if (tx.type === 'income') {
    lines.push({ accountCode: `ASSET:WALLET:${tx.walletId}`, walletId: tx.walletId, currencyCode: curr, debit: amtStr, credit: '0.0000' });
    lines.push({ accountCode: `INCOME:${tx.category || 'cat_income_other'}`, walletId: null, currencyCode: curr, debit: '0.0000', credit: amtStr });
  } else {
    lines.push({ accountCode: `EXPENSE:${tx.category || 'cat_expense_other'}`, walletId: null, currencyCode: curr, debit: amtStr, credit: '0.0000' });
    lines.push({ accountCode: `ASSET:WALLET:${tx.walletId}`, walletId: tx.walletId, currencyCode: curr, debit: '0.0000', credit: amtStr });
  }
  return lines;
}

export async function postJournalEntryInTx(
  client: PoolClient,
  params: {
    id: string;
    ownerId: string;
    actorId: string;
    // [v7.7.94] Original adder, when this entry replaces an older
    // one (edit/upsert): created_by/created_by_name must stay the
    // person who FIRST added the record, never the editor.
    createdById?: string | null;
    createdByName?: string | null;
    sharedWorkspaceId?: string | null;
    entryDate: string;
    type: 'income' | 'expense';
    entryType?: 'income' | 'expense' | 'transfer' | 'reconcile' | 'reversing' | 'adjusting' | 'debt_repayment' | 'savings_transfer';
    category: string;
    subCategoryId?: string | null;
    walletId: string;
    currencyCode: string;
    amount: number | string;
    quantity?: number | null;
    unit?: string | null;
    unitPrice?: number | null;
    splits?: any[];
    items?: any[];
    note?: string | null;
    shopName?: string | null;
    source?: string | null;
    receiptUrl?: string | null;
    transferPairId?: string | null;
    transferDirection?: 'out' | 'in' | null;
    debtId?: string | null;
    debtRepaymentId?: string | null;
    savingsPotId?: string | null;
    vehicleId?: string | null;
    fuelLogId?: string | null;
    maintenanceId?: string | null;
    tireLogId?: string | null;
    isTransfer?: boolean;
    isReconcile?: boolean;
    reconcileDelta?: number | null;
    reversesEntryId?: string | null;
    reversesEntryDate?: string | null;
    supersedesEntryId?: string | null;
    idempotencyKey?: string;
    version?: number;
    entryTimestampMs?: number;
    overrideLines?: LedgerLineSpec[];
  },
): Promise<{ id: string; entryDate: string }> {
  const cfg = getConfig();
  const entryDate = /^\d{4}-\d{2}-\d{2}$/.test(params.entryDate)
    ? params.entryDate
    : new Date().toISOString().slice(0, 10);

  await client.query('SAVEPOINT ledger_partition');
  try {
    await client.query('SELECT public.ensure_ledger_partition($1::date)', [entryDate]);
    await client.query('RELEASE SAVEPOINT ledger_partition');
  } catch {
    // Partition maintenance must not abort the user write. The insert
    // still fails later if no partition or default table can accept it.
    await client.query('ROLLBACK TO SAVEPOINT ledger_partition');
  }

  // Pessimistic Lock on target wallet (ensures concurrent safety & verifies wallet ownership)
  const wRes = await client.query<{ id: string; currency_code: string }>(
    'SELECT id, currency_code FROM public.wallets WHERE owner_id = $1 AND id = $2 FOR UPDATE',
    [params.ownerId, params.walletId],
  );
  const walletRow = wRes.rows[0];
  const currencyCode = (params.currencyCode || walletRow?.currency_code || 'MMK').toUpperCase().slice(0, 3);

  const dek = await getOrCreateOwnerDek(client, params.ownerId);
  // [v7.7.96] createdByName server fill: clients/API callers that omit
  // it stored NULL, so the adder chip never showed. Resolve the
  // original adder's display name from their account row.
  let resolvedCreatedByName = params.createdByName?.trim() ? params.createdByName.trim().slice(0, 120) : null;
  if (!resolvedCreatedByName) {
    try {
      const adderId = params.createdById || params.actorId;
      const acct = await client.query<{ display_name_enc: Buffer | null; display_name_iv_tag: Buffer | null }>(
        'SELECT display_name_enc, display_name_iv_tag FROM public.accounts WHERE id = $1',
        [adderId],
      );
      if (acct.rows[0]?.display_name_enc) {
        const adderDek = adderId === params.ownerId ? dek : await getOrCreateOwnerDek(client, adderId);
        const nm = decryptSensitiveText(adderDek, acct.rows[0].display_name_enc, acct.rows[0].display_name_iv_tag);
        if (nm?.trim()) resolvedCreatedByName = nm.trim().slice(0, 120);
      }
    } catch { /* name is display-only; never block the write */ }
  }
  const noteEnc = encryptSensitiveText(dek, params.note || '', Boolean(params.note?.trim()));
  const receiptEnc = encryptSensitiveText(dek, params.receiptUrl || '', false);
  const sourceEnc = encryptSensitiveText(dek, params.source || '', Boolean(params.source?.trim()));

  const idemUuid =
    params.idempotencyKey && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(params.idempotencyKey)
      ? params.idempotencyKey
      : randomUUID();

  const resolvedEntryType =
    params.entryType ||
    (params.isTransfer
      ? 'transfer'
      : params.isReconcile || params.category === 'cat_reconcile'
      ? 'reconcile'
      : params.debtId
      ? 'debt_repayment'
      : params.savingsPotId
      ? 'savings_transfer'
      : params.type);

  await client.query(
    `INSERT INTO public.journal_entries (
       id, entry_date, owner_id, shared_workspace_id, entry_type, legacy_type,
       category_id, sub_category_id, wallet_id, transfer_pair_id, transfer_direction,
       currency_code, amount, quantity, unit, unit_price, splits, items,
       note_enc, note_iv_tag, note_blind_idx, receipt_url_enc, receipt_url_iv_tag,
       shop_name, source_enc, source_iv_tag,
       debt_id, debt_repayment_id, savings_pot_id, vehicle_id, fuel_log_id, maintenance_id, tire_log_id,
       is_transfer, is_reconcile, reconcile_delta,
       reverses_entry_id, reverses_entry_date, supersedes_entry_id,
       idempotency_key, version, created_by, last_edited_by, entry_timestamp_ms, created_by_name
     ) VALUES (
       $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,
       $24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38,$39,$40,$41,$42,$43,$44,$45
     )`,
    [
      params.id,
      entryDate,
      params.ownerId,
      params.sharedWorkspaceId || null,
      resolvedEntryType,
      params.type,
      params.category || (params.type === 'income' ? 'cat_income_other' : 'cat_expense_other'),
      params.subCategoryId || null,
      params.walletId,
      params.transferPairId || null,
      params.transferDirection || null,
      currencyCode,
      toNumeric4(params.amount),
      params.quantity != null ? toNumeric4(params.quantity) : null,
      params.unit || null,
      params.unitPrice != null ? toNumeric4(params.unitPrice) : null,
      JSON.stringify(Array.isArray(params.splits) ? params.splits : []),
      JSON.stringify(Array.isArray(params.items) ? params.items : []),
      noteEnc.enc,
      noteEnc.ivTag,
      params.note?.trim() ? deriveBlindIndex(params.note, cfg.blindIndexPepper) : null,
      receiptEnc.enc,
      receiptEnc.ivTag,
      params.shopName?.trim() ? params.shopName.trim() : null,
      sourceEnc.enc,
      sourceEnc.ivTag,
      params.debtId || null,
      params.debtRepaymentId || null,
      params.savingsPotId || null,
      params.vehicleId || null,
      params.fuelLogId || null,
      params.maintenanceId || null,
      params.tireLogId || null,
      Boolean(params.isTransfer),
      Boolean(params.isReconcile),
      params.reconcileDelta != null ? toNumeric4(params.reconcileDelta) : null,
      params.reversesEntryId || null,
      params.reversesEntryDate || null,
      params.supersedesEntryId || null,
      idemUuid,
      params.version || 1,
      params.createdById || params.actorId,
      params.actorId,
      params.entryTimestampMs || Date.now(),
      resolvedCreatedByName,
    ],
  );

  const lines =
    params.overrideLines ||
    buildDoubleEntryLines({
      type: params.type,
      amount: params.amount,
      category: params.category,
      walletId: params.walletId,
      currencyCode,
      isTransfer: params.isTransfer,
      isReconcile: params.isReconcile,
      splits: params.splits,
    });

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    await client.query(
      `INSERT INTO public.ledger_lines (
         journal_entry_id, entry_date, owner_id, line_no, account_code, wallet_id, currency_code, debit, credit
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        params.id,
        entryDate,
        params.ownerId,
        i + 1,
        line.accountCode,
        line.walletId,
        line.currencyCode,
        line.debit,
        line.credit,
      ],
    );
  }

  return { id: params.id, entryDate };
}

export async function reverseJournalEntryInTx(
  client: PoolClient,
  params: {
    ownerId: string;
    actorId: string;
    targetId: string;
    reason: 'void' | 'edit_superseded' | 'account_reset' | 'reconcile_void';
    replacementEntryId?: string | null;
    replacementEntryDate?: string | null;
  },
): Promise<{ reversed: boolean; orig?: any }> {
  const origRes = await client.query(
    `SELECT * FROM public.v_active_journal_entries WHERE owner_id = $1 AND id = $2`,
    [params.ownerId, params.targetId],
  );
  const orig = origRes.rows[0];
  if (!orig) return { reversed: false };
  await client.query('SELECT id FROM public.wallets WHERE owner_id = $1 AND id = $2 FOR UPDATE', [params.ownerId, orig.wallet_id]);

  const origDateStr = orig.entry_date instanceof Date
    ? orig.entry_date.toISOString().slice(0, 10)
    : String(orig.entry_date).slice(0, 10);

  const linesRes = await client.query<{
    account_code: string;
    wallet_id: string | null;
    currency_code: string;
    debit: string;
    credit: string;
  }>(
    `SELECT account_code, wallet_id, currency_code, debit::text, credit::text
       FROM public.ledger_lines
      WHERE owner_id = $1 AND journal_entry_id = $2 AND entry_date = $3
      ORDER BY line_no ASC`,
    [params.ownerId, orig.id, origDateStr],
  );

  // Swap debit <-> credit symmetrically
  const swappedLines: LedgerLineSpec[] = linesRes.rows.map((l) => ({
    accountCode: l.account_code,
    walletId: l.wallet_id,
    currencyCode: l.currency_code,
    debit: l.credit,
    credit: l.debit,
  }));

  const revId = `rev_${orig.id}_${randomUUID().slice(0, 8)}`;
  await postJournalEntryInTx(client, {
    id: revId,
    ownerId: params.ownerId,
    actorId: params.actorId,
    sharedWorkspaceId: orig.shared_workspace_id,
    entryDate: origDateStr,
    type: orig.legacy_type === 'income' ? 'expense' : 'income',
    entryType: 'reversing',
    category: orig.category_id,
    subCategoryId: orig.sub_category_id,
    walletId: orig.wallet_id,
    currencyCode: orig.currency_code,
    amount: orig.amount,
    note: `Reversal of ${orig.id} (${params.reason})`,
    reversesEntryId: orig.id,
    reversesEntryDate: origDateStr,
    entryTimestampMs: Date.now(),
    overrideLines: swappedLines,
  });

  await client.query(
    `INSERT INTO public.journal_entry_voids (
       target_entry_id, target_entry_date, owner_id, reason,
       reversing_entry_id, reversing_entry_date,
       replacement_entry_id, replacement_entry_date, voided_by
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      orig.id,
      origDateStr,
      params.ownerId,
      params.reason,
      revId,
      origDateStr,
      params.replacementEntryId || null,
      params.replacementEntryDate || null,
      params.actorId,
    ],
  );

  // [v7.7.67] A delete-void (no replacement) also writes a
  // transactions tombstone under the client base id, so other
  // devices purge their local copy instead of keeping it pending
  // forever (209/210). Edit-superseded voids must NOT tombstone:
  // the replacement keeps the same base id active.
  if (params.reason === 'void' && !params.replacementEntryId) {
    await client.query(
      `INSERT INTO public.tombstones (id, owner_id, entity_type)
       VALUES ($1, $2, 'transactions')
       ON CONFLICT (owner_id, entity_type, id) DO NOTHING`,
      [String(orig.id).replace(/_v\d+$/, ''), params.ownerId],
    );
  }

  return { reversed: true, orig };
}

// [v7.7.64] resolveWalletScopeAndPermission lives in
// ../ledgerAccess.ts (identity normalisation + sharedWorkspaceId,
// unit-tested with a fake client).
function hydrateJournalRow(r: Record<string, any>, dek: Buffer) {
  const dateStr = r.entry_date instanceof Date ? r.entry_date.toISOString().slice(0, 10) : String(r.entry_date).slice(0, 10);
  const note = decryptSensitiveText(dek, r.note_enc, r.note_iv_tag);
  const receiptUrl = decryptSensitiveText(dek, r.receipt_url_enc, r.receipt_url_iv_tag);
  const source = decryptSensitiveText(dek, r.source_enc, r.source_iv_tag);
  return {
    // Client identity is the base id; _vN is server versioning only.
    id: String(r.id).replace(/_v\d+$/, ''),
    userId: r.owner_id,
    type: r.legacy_type,
    amount: Number(r.amount),
    currency: r.currency_code,
    quantity: r.quantity != null ? Number(r.quantity) : undefined,
    unit: r.unit || undefined,
    unitPrice: r.unit_price != null ? Number(r.unit_price) : undefined,
    category: r.category_id,
    subCategoryId: r.sub_category_id || undefined,
    splits: Array.isArray(r.splits) && r.splits.length > 0 ? r.splits : undefined,
    items: Array.isArray(r.items) && r.items.length > 0 ? r.items : undefined,
    walletId: r.shared_workspace_id ? r.shared_workspace_id : r.wallet_id,
    date: dateStr,
    note: note || '',
    shopName: r.shop_name || undefined,
    source: source || undefined,
    receiptUrl: receiptUrl || undefined,
    isTransfer: Boolean(r.is_transfer) || undefined,
    transferType: r.transfer_direction === 'out' ? 'transfer_out' : r.transfer_direction === 'in' ? 'transfer_in' : undefined,
    isFuelLog: Boolean(r.fuel_log_id) || undefined,
    isMaintenanceLog: Boolean(r.maintenance_id) || undefined,
    transferPairId: r.transfer_pair_id || undefined,
    transferDirection: r.transfer_direction || undefined,
    debtId: r.debt_id || undefined,
    debtRepaymentId: r.debt_repayment_id || undefined,
    savingsPotId: r.savings_pot_id || undefined,
    vehicleId: r.vehicle_id || undefined,
    fuelLogId: r.fuel_log_id || undefined,
    maintenanceId: r.maintenance_id || undefined,
    tireLogId: r.tire_log_id || undefined,
    sharedWorkspaceId: r.shared_workspace_id || undefined,
    createdAt: Number(r.entry_timestamp_ms || new Date(r.created_at).getTime()),
    updatedAt: Number(r.entry_timestamp_ms || new Date(r.created_at).getTime()),
    version: Number(r.version || 1),
    createdBy: r.created_by || undefined,
    createdByName: r.created_by_name || undefined,
    lastEditedBy: r.last_edited_by || r.created_by,
  };
}

// Hydrate complete workspace/account snapshot
ledgerRoutes.get('/state', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  const snapshot = await withTenantTx({ userId: auth.sub }, async (client) => {
    const ownDek = await getOrCreateOwnerDek(client, auth.sub);
    const dekCacheLocal = new Map<string, Buffer>([[auth.sub, ownDek]]);
    const getDek = async (oid: string) => {
      let d = dekCacheLocal.get(oid);
      if (!d) {
        d = await getOrCreateOwnerDek(client, oid);
        dekCacheLocal.set(oid, d);
      }
      return d;
    };

    const walletsRes = await client.query(
      `SELECT * FROM public.wallets WHERE owner_id = $1 AND status <> 'deleted' ORDER BY is_default DESC, created_at ASC`,
      [auth.sub],
    );
    const sharedWalletsRes = await client.query(
      `SELECT sw.*, w.cached_balance, w.initial_balance, w.include_in_totals, w.deleted_member_uids, w.hidden_category_ids,
              swm.permissions, swm.include_in_member_totals
         FROM public.shared_workspace_members swm
         JOIN public.shared_workspaces sw ON sw.id = swm.shared_workspace_id
         JOIN public.wallets w ON w.owner_id = sw.owner_id AND w.id = sw.wallet_id
        WHERE swm.member_account_id = $1 AND sw.status = 'active'`,
      [auth.sub],
    );

    const wallets = await Promise.all(
      walletsRes.rows.map(async (w) => {
        const d = await getDek(w.owner_id);
        return {
          id: w.id,
          name: w.name,
          nameEn: w.name_en || w.name,
          nameTh: w.name_th || undefined,
          nameZh: w.name_zh || undefined,
          balance: Number(w.cached_balance),
          initialBalance: Number(w.initial_balance),
          color: w.color || '#10b981',
          icon: w.icon || 'Wallet',
          currency: w.currency_code,
          exchangeRate: Number(w.exchange_rate),
          accountNumber: decryptSensitiveText(d, w.account_number_enc, w.account_number_iv_tag) || undefined,
          isDefault: Boolean(w.is_default),
          includeInTotals: Boolean(w.include_in_totals),
          hiddenCategoryIds: w.hidden_category_ids || [],
          ownerUid: w.owner_id,
          isSharedFromOther: false,
          sharedDocId: w.shared_workspace_id || undefined,
          version: Number(w.version || 1),
          updatedAt: new Date(w.updated_at).getTime(),
          lastEditedBy: w.last_edited_by || w.owner_id,
        };
      }),
    );

    for (const sw of sharedWalletsRes.rows) {
      if (sw.owner_id === auth.sub) continue;
      wallets.push({
        id: sw.id,
        originalId: sw.wallet_id,
        name: sw.name,
        nameEn: sw.name_en || sw.name,
        balance: Number(sw.cached_balance),
        initialBalance: Number(sw.initial_balance),
        color: sw.color || '#6366f1',
        icon: sw.icon || 'Users',
        currency: sw.currency_code,
        exchangeRate: Number(sw.exchange_rate),
        includeInTotals: sw.include_in_member_totals !== false,
        isDefault: false,
        isSharedFromOther: true,
        ownerUid: sw.owner_id,
        ownerName: sw.owner_name || '',
        sharedDocId: sw.id,
        collaboratorPermissions: { self: sw.permissions },
        deletedMemberUids: sw.deleted_member_uids || [],
        hiddenCategoryIds: sw.hidden_category_ids || [],
        version: Number(sw.version || 1),
        updatedAt: new Date(sw.updated_at).getTime(),
        lastEditedBy: sw.owner_id,
      } as any);
    }

    const sharedWsIds = sharedWalletsRes.rows.map((s) => s.id);
    const txRes = await client.query(
      `SELECT * FROM public.v_active_journal_entries
        WHERE owner_id = $1
           OR (shared_workspace_id IS NOT NULL AND shared_workspace_id = ANY($2::text[]))
        ORDER BY entry_date DESC, entry_timestamp_ms DESC`,
      [auth.sub, sharedWsIds],
    );
    const transactions = await Promise.all(
      txRes.rows.map(async (r) => hydrateJournalRow(r, await getDek(r.owner_id))),
    );

    const catRes = await client.query(
      `SELECT * FROM public.categories WHERE owner_id = $1 AND status = 'active' ORDER BY id ASC`,
      [auth.sub],
    );
    const categories = catRes.rows.map((cRow) => ({
      id: cRow.id,
      name: cRow.name,
      nameEn: cRow.name_en || cRow.name,
      nameTh: cRow.name_th || undefined,
      nameZh: cRow.name_zh || undefined,
      type: cRow.type,
      icon: cRow.icon,
      color: cRow.color,
      subCategories: cRow.sub_categories || [],
      isCustom: Boolean(cRow.is_custom),
      version: Number(cRow.version || 1),
      updatedAt: new Date(cRow.updated_at).getTime(),
    }));

    const budgetRes = await client.query(
      `SELECT * FROM public.budgets WHERE owner_id = $1 AND status = 'active'`,
      [auth.sub],
    );
    const budgets = budgetRes.rows.map((b) => ({
      id: b.id,
      categoryId: b.category_id,
      categoryIds: b.category_ids?.length ? b.category_ids : undefined,
      calcType: b.calc_type,
      value: Number(b.value),
      walletId: b.wallet_id,
      period: b.period,
      carryOver: Boolean(b.carry_over),
      version: Number(b.version || 1),
      updatedAt: new Date(b.updated_at).getTime(),
    }));

    const debtsRes = await client.query(
      `SELECT * FROM public.debts WHERE owner_id = $1 AND status <> 'deleted' ORDER BY start_date DESC`,
      [auth.sub],
    );
    const repRes = await client.query(
      `SELECT * FROM public.debt_repayments WHERE owner_id = $1 AND deleted_at IS NULL ORDER BY repayment_date ASC`,
      [auth.sub],
    );
    const repByDebt = new Map<string, any[]>();
    for (const r of repRes.rows) {
      const list = repByDebt.get(r.debt_id) || [];
      list.push({
        id: r.id,
        amount: Number(r.amount),
        date: r.repayment_date instanceof Date ? r.repayment_date.toISOString().slice(0, 10) : String(r.repayment_date).slice(0, 10),
        walletId: r.wallet_id || undefined,
        transactionId: r.transaction_id || undefined,
        note: decryptSensitiveText(ownDek, r.note_enc, r.note_iv_tag) || undefined,
        createdAt: r.created_at ? new Date(r.created_at).getTime() : undefined,
      });
      repByDebt.set(r.debt_id, list);
    }
    const debts = debtsRes.rows.map((d) => ({
      id: d.id,
      type: normalizeDebtTypeForClient(d.type),
      personName: decryptSensitiveText(ownDek, d.person_name_enc, d.person_name_iv_tag),
      phone: d.phone_enc ? decryptSensitiveText(ownDek, d.phone_enc, d.phone_iv_tag) || undefined : undefined,
      totalAmount: Number(d.total_amount),
      paidAmount: Number(d.paid_amount),
      currency: d.currency_code,
      startDate: d.start_date instanceof Date ? d.start_date.toISOString().slice(0, 10) : String(d.start_date).slice(0, 10),
      dueDate: d.due_date ? (d.due_date instanceof Date ? d.due_date.toISOString().slice(0, 10) : String(d.due_date).slice(0, 10)) : undefined,
      note: decryptSensitiveText(ownDek, d.note_enc, d.note_iv_tag) || undefined,
      status: normalizeDebtStatusForClient(d.status),
      walletId: d.wallet_id || undefined,
      sharedWalletId: d.shared_workspace_id || undefined,
      createdBy: d.created_by || undefined,
      createdByName: d.created_by_name || undefined,
      repayments: repByDebt.get(d.id) || [],
      createdAt: new Date(d.created_at).getTime(),
      updatedAt: new Date(d.updated_at).getTime(),
      version: Number(d.version || 1),
    }));

    const potsRes = await client.query(
      `SELECT * FROM public.savings_pots WHERE owner_id = $1 AND status <> 'deleted' ORDER BY created_at DESC`,
      [auth.sub],
    );
    const contribRes = await client.query(
      `SELECT * FROM public.savings_contributions WHERE owner_id = $1 ORDER BY contrib_date ASC, created_at ASC`,
      [auth.sub],
    );
    const contribByPot = new Map<string, any[]>();
    for (const cr of contribRes.rows) {
      const list = contribByPot.get(cr.pot_id) || [];
      list.push({
        id: cr.id,
        amount: Number(cr.amount),
        type: cr.direction,
        date: cr.contrib_date instanceof Date ? cr.contrib_date.toISOString().slice(0, 10) : String(cr.contrib_date).slice(0, 10),
        note: decryptSensitiveText(ownDek, cr.note_enc, cr.note_iv_tag) || undefined,
        walletId: cr.wallet_id || undefined,
        transactionId: cr.transaction_id || undefined,
      });
      contribByPot.set(cr.pot_id, list);
    }
    const savingsPots = potsRes.rows.map((p) => ({
      id: p.id,
      name: p.name,
      targetAmount: Number(p.target_amount),
      isLocked: Boolean(p.is_locked),
      lockUntil: p.lock_until ? (p.lock_until instanceof Date ? p.lock_until.toISOString().slice(0, 10) : String(p.lock_until).slice(0, 10)) : undefined,
      archived: Boolean(p.archived),
      createdAt: new Date(p.created_at).getTime(),
      contributions: contribByPot.get(p.id) || [],
    }));

    const shopsRes = await client.query(`SELECT * FROM public.shops WHERE owner_id = $1 AND status = 'active'`, [auth.sub]);
    const shops = shopsRes.rows.map((s) => {
      const phonesRaw = decryptSensitiveText(ownDek, s.phones_enc, s.phones_iv_tag);
      const addrsRaw = decryptSensitiveText(ownDek, s.addresses_enc, s.addresses_iv_tag);
      return {
        id: s.id,
        name: s.name,
        nameEn: s.name_en || undefined,
        phone: decryptSensitiveText(ownDek, s.phone_enc, s.phone_iv_tag),
        phones: phonesRaw ? JSON.parse(phonesRaw) : undefined,
        address: decryptSensitiveText(ownDek, s.address_enc, s.address_iv_tag) || undefined,
        addresses: addrsRaw ? JSON.parse(addrsRaw) : undefined,
        kpayNumber: decryptSensitiveText(ownDek, s.kpay_enc, s.kpay_iv_tag) || undefined,
        generalNotes: decryptSensitiveText(ownDek, s.general_notes_enc, s.general_notes_iv_tag) || undefined,
        stateRegion: s.state_region || undefined,
        township: s.township || undefined,
        city: s.city || undefined,
        ward: s.ward || undefined,
        note: s.note || undefined,
        shopCategory: s.shop_category || undefined,
        customCategory: s.custom_category || undefined,
        subCategory: s.sub_category || undefined,
        latitude: s.latitude != null ? Number(s.latitude) : undefined,
        longitude: s.longitude != null ? Number(s.longitude) : undefined,
        items: s.items || [],
        userId: s.owner_id,
        createdAt: new Date(s.created_at).getTime(),
        updatedAt: new Date(s.updated_at).getTime(),
        version: Number(s.version || 1),
      };
    });

    const vehRes = await client.query(`SELECT * FROM public.vehicles WHERE owner_id = $1 AND status = 'active'`, [auth.sub]);
    const vehicles = vehRes.rows.map((v) => ({
      id: v.id,
      name: v.name,
      plateNumber: v.plate_number,
      type: v.type,
      fuelType: v.fuel_type,
      currentOdometer: Number(v.current_odometer),
      odometerUnit: v.odometer_unit,
      initialOdometer: v.initial_odometer != null ? Number(v.initial_odometer) : undefined,
      tankCapacity: v.tank_capacity != null ? Number(v.tank_capacity) : undefined,
      recommendedTirePressureFront: v.recommended_psi_front != null ? Number(v.recommended_psi_front) : undefined,
      recommendedTirePressureRear: v.recommended_psi_rear != null ? Number(v.recommended_psi_rear) : undefined,
      walletId: v.wallet_id || undefined,
      color: v.color || undefined,
      notes: decryptSensitiveText(ownDek, v.notes_enc, v.notes_iv_tag) || undefined,
      insuranceCompany: v.insurance_company || undefined,
      insurancePolicyNumber: decryptSensitiveText(ownDek, v.insurance_policy_enc, v.insurance_policy_iv_tag) || undefined,
      insuranceExpiryDate: v.insurance_expiry_date ? (v.insurance_expiry_date instanceof Date ? v.insurance_expiry_date.toISOString().slice(0, 10) : String(v.insurance_expiry_date).slice(0, 10)) : undefined,
      isActive: Boolean(v.is_active),
      userId: v.owner_id,
      createdAt: new Date(v.created_at).getTime(),
      updatedAt: new Date(v.updated_at).getTime(),
      version: Number(v.version || 1),
    }));

    const fuelRes = await client.query(`SELECT * FROM public.fuel_logs WHERE owner_id = $1 AND status = 'active' ORDER BY log_date DESC`, [auth.sub]);
    const fuelLogs = fuelRes.rows.map((f) => ({
      id: f.id,
      vehicleId: f.vehicle_id,
      vehicleName: f.vehicle_name || undefined,
      date: f.log_date instanceof Date ? f.log_date.toISOString().slice(0, 10) : String(f.log_date).slice(0, 10),
      odometer: Number(f.odometer),
      liters: Number(f.liters),
      pricePerLiter: Number(f.price_per_liter),
      totalCost: Number(f.total_cost),
      isFullTank: Boolean(f.is_full_tank),
      fuelType: f.fuel_type,
      gasStation: f.gas_station || undefined,
      syncToExpense: Boolean(f.sync_to_expense),
      transactionId: f.transaction_id || undefined,
      walletId: f.wallet_id || '',
      note: f.note || undefined,
      distanceSinceLast: f.distance_since_last != null ? Number(f.distance_since_last) : undefined,
      fuelEfficiency: f.fuel_efficiency != null ? Number(f.fuel_efficiency) : undefined,
      costPerDistance: f.cost_per_distance != null ? Number(f.cost_per_distance) : undefined,
      userId: f.owner_id,
      createdAt: new Date(f.created_at).getTime(),
      updatedAt: new Date(f.updated_at).getTime(),
      version: Number(f.version || 1),
    }));

    const maintRes = await client.query(`SELECT * FROM public.vehicle_maintenance WHERE owner_id = $1 AND status = 'active' ORDER BY log_date DESC`, [auth.sub]);
    const vehicleMaintenance = maintRes.rows.map((m) => ({
      id: m.id,
      vehicleId: m.vehicle_id,
      vehicleName: m.vehicle_name || undefined,
      date: m.log_date instanceof Date ? m.log_date.toISOString().slice(0, 10) : String(m.log_date).slice(0, 10),
      odometer: Number(m.odometer),
      serviceType: m.service_type,
      title: m.title,
      cost: Number(m.cost),
      laborCost: m.labor_cost != null ? Number(m.labor_cost) : undefined,
      sparePartBrand: m.spare_part_brand || undefined,
      workshopName: m.workshop_name || undefined,
      expectedLifespanKm: m.expected_lifespan_km != null ? Number(m.expected_lifespan_km) : undefined,
      expectedLifespanDays: m.expected_lifespan_days != null ? Number(m.expected_lifespan_days) : undefined,
      lastReplacedDate: m.last_replaced_date ? (m.last_replaced_date instanceof Date ? m.last_replaced_date.toISOString().slice(0, 10) : String(m.last_replaced_date).slice(0, 10)) : undefined,
      lastReplacedOdometer: m.last_replaced_odometer != null ? Number(m.last_replaced_odometer) : undefined,
      syncToExpense: Boolean(m.sync_to_expense),
      transactionId: m.transaction_id || undefined,
      walletId: m.wallet_id || '',
      note: m.note || undefined,
      userId: m.owner_id,
      createdAt: new Date(m.created_at).getTime(),
      updatedAt: new Date(m.updated_at).getTime(),
      version: Number(m.version || 1),
    }));

    const tireRes = await client.query(`SELECT * FROM public.tire_pressure_logs WHERE owner_id = $1 AND status = 'active' ORDER BY log_date DESC`, [auth.sub]);
    const tirePressureLogs = tireRes.rows.map((tp) => ({
      id: tp.id,
      vehicleId: tp.vehicle_id,
      vehicleName: tp.vehicle_name || undefined,
      date: tp.log_date instanceof Date ? tp.log_date.toISOString().slice(0, 10) : String(tp.log_date).slice(0, 10),
      odometer: tp.odometer != null ? Number(tp.odometer) : undefined,
      frontLeftPsi: tp.front_left_psi != null ? Number(tp.front_left_psi) : undefined,
      frontRightPsi: tp.front_right_psi != null ? Number(tp.front_right_psi) : undefined,
      rearLeftPsi: tp.rear_left_psi != null ? Number(tp.rear_left_psi) : undefined,
      rearRightPsi: tp.rear_right_psi != null ? Number(tp.rear_right_psi) : undefined,
      frontPsi: tp.front_psi != null ? Number(tp.front_psi) : undefined,
      rearPsi: tp.rear_psi != null ? Number(tp.rear_psi) : undefined,
      tireCondition: tp.tire_condition || undefined,
      servicePlace: tp.service_place || undefined,
      cost: tp.cost != null ? Number(tp.cost) : undefined,
      syncToExpense: Boolean(tp.sync_to_expense),
      transactionId: tp.transaction_id || undefined,
      walletId: tp.wallet_id || undefined,
      note: tp.note || undefined,
      nextCheckDate: tp.next_check_date ? (tp.next_check_date instanceof Date ? tp.next_check_date.toISOString().slice(0, 10) : String(tp.next_check_date).slice(0, 10)) : undefined,
      userId: tp.owner_id,
      createdAt: new Date(tp.created_at).getTime(),
      updatedAt: new Date(tp.updated_at).getTime(),
      version: Number(tp.version || 1),
    }));

    const acctRes = await client.query(
      `SELECT daily_spending_limit, monthly_savings_target, savings_target_enabled,
              custom_units_json, custom_gas_stations_json,
              deleted_category_ids_json, deleted_budget_ids_json, shared_wallet_scope_json,
              journal_enabled, journal_enabled_updated_at,
              global_wallet_ids_json, global_wallet_explicit, global_wallet_updated_at
         FROM public.accounts WHERE id = $1`,
      [auth.sub],
    );
    const acctRow = acctRes.rows[0];
    const accountPrefs = acctRow
      ? {
          dailySpendingLimit: Number(acctRow.daily_spending_limit ?? 20000),
          savingsTargetDefault: Number(acctRow.monthly_savings_target ?? 0),
          savingsTargetEnabled: Boolean(acctRow.savings_target_enabled),
          customUnits: Array.isArray(acctRow.custom_units_json) ? acctRow.custom_units_json : [],
          customGasStations: Array.isArray(acctRow.custom_gas_stations_json) ? acctRow.custom_gas_stations_json : [],
          deletedCategoryIds: Array.isArray(acctRow.deleted_category_ids_json) ? acctRow.deleted_category_ids_json : [],
          deletedBudgetIds: Array.isArray(acctRow.deleted_budget_ids_json) ? acctRow.deleted_budget_ids_json : [],
          sharedWalletScopeOverrides:
            acctRow.shared_wallet_scope_json && typeof acctRow.shared_wallet_scope_json === 'object'
              ? acctRow.shared_wallet_scope_json
              : {},
          journalEnabled: Boolean(acctRow.journal_enabled),
          journalEnabledUpdatedAt: Number(acctRow.journal_enabled_updated_at ?? 0),
          globalWalletIds: Array.isArray(acctRow.global_wallet_ids_json) ? acctRow.global_wallet_ids_json : [],
          globalWalletExplicit: Boolean(acctRow.global_wallet_explicit),
          globalWalletUpdatedAt: Number(acctRow.global_wallet_updated_at ?? 0),
        }
      : undefined;

    const tombRes = await client.query(`SELECT id, entity_type FROM public.tombstones WHERE owner_id = $1`, [auth.sub]);
    // [v7.7.67] Explicit void confirmation for local-copy
    // reconciliation: ids the server has voided (own + shared
    // workspace owners), normalized to the client base id. The
    // client purges a local copy only when its id is in this list
    // AND absent from the active transactions above — absence
    // alone never deletes local data.
    const voidOwnerIds = [...new Set([auth.sub, ...sharedWalletsRes.rows.map((s) => s.owner_id)])];
    const voidRes = await client.query<{ target_entry_id: string }>(
      `SELECT DISTINCT target_entry_id FROM public.journal_entry_voids WHERE owner_id = ANY($1::text[])`,
      [voidOwnerIds],
    );
    const voidedTransactionIds = [
      ...new Set(voidRes.rows.map((r) => String(r.target_entry_id).replace(/_v\d+$/, ''))),
    ];
    const tbRes = await client.query(`SELECT * FROM public.v_trial_balance_by_wallet WHERE owner_id = $1`, [auth.sub]);

    return {
      wallets,
      transactions,
      categories,
      budgets,
      debts,
      savingsPots,
      shops,
      vehicles,
      fuelLogs,
      vehicleMaintenance,
      tirePressureLogs,
      tombstones: tombRes.rows,
      voidedTransactionIds,
      trialBalance: tbRes.rows,
      accountPrefs,
    };
  });

  return c.json(snapshot);
});

// [2026-12-19] Light change-check: cheap stamp compare so clients can poll
// every few seconds instead of pulling the full /state snapshot. Same auth
// and workspace scope as /state (own rows + shared-workspace membership).
//   GET /ledger/changes?since=<stamp>   -> { changed, stamp, serverTime }
//   If-None-Match: "ledger-<stamp>"    -> 304 when unchanged
ledgerRoutes.get('/changes', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  const stamp = await withTenantTx({ userId: auth.sub }, (client) =>
    computeWorkspaceStamp(client, auth.sub),
  );
  c.header('ETag', stampEtag(stamp));
  c.header('Cache-Control', 'no-store');
  if (stampMatches(stamp, c.req.query('since'), c.req.header('if-none-match'))) {
    return c.body(null, 304);
  }
  return c.json({ changed: true, stamp, serverTime: new Date().toISOString() });
});

// [2026-12-19] SSE change notification. Client connects with fetch
// streaming + Authorization header (EventSource cannot set headers).
// Events: `ready` {stamp}, `ledger-changed` {ownerId, sharedWorkspaceId,
// actorId, at}, heartbeat comment every 25s. On ledger-changed the client
// light-checks /ledger/changes and pulls /ledger/state only if changed.
// Scope: own owner channel + shared workspaces the user is a member of.
ledgerRoutes.get('/events', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  const { stamp, sharedIds } = await withTenantTx(
    { userId: auth.sub },
    async (client) => ({
      stamp: await computeWorkspaceStamp(client, auth.sub),
      sharedIds: await memberSharedWorkspaceIds(client, auth.sub),
    }),
  );
  const channels = [ownerChannel(auth.sub), ...sharedIds.map(sharedChannel)];
  const sub = getRedis().duplicate();
  const encoder = new TextEncoder();
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (text: string) => {
        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          // Client already gone; cancel() cleans up.
        }
      };
      sub.on('message', (_channel: string, message: string) => {
        send(`event: ledger-changed\ndata: ${message}\n\n`);
      });
      try {
        await sub.subscribe(...channels);
      } catch {
        send(`event: error\ndata: ${JSON.stringify({ error: 'SUBSCRIBE_FAILED' })}\n\n`);
      }
      // [v7.7.90] Ready AFTER subscribe: a mutation between the stamp
      // read and the subscription used to vanish (no event, stamp
      // already recorded client-side). Now it either publishes to
      // this socket or moves the stamp the client compares on ready.
      send(`event: ready\ndata: ${JSON.stringify({ stamp })}\n\n`);
      heartbeat = setInterval(() => send(': heartbeat\n\n'), 25_000);
    },
    async cancel() {
      if (heartbeat) clearInterval(heartbeat);
      try {
        await sub.unsubscribe(...channels);
      } catch {
        // already disconnected
      }
      sub.disconnect();
    },
  });
  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
});

async function resolveLatestActiveEntryId(
  client: PoolClient,
  ownerId: string,
  candidateId: string,
): Promise<any | null> {
  let currentId = candidateId;
  for (let hop = 0; hop < 20; hop++) {
    const active = await client.query(
      'SELECT * FROM public.v_active_journal_entries WHERE owner_id = $1 AND id = $2',
      [ownerId, currentId],
    );
    if (active.rows[0]) return active.rows[0];
    const voided = await client.query<{ replacement_entry_id: string | null }>(
      `SELECT replacement_entry_id FROM public.journal_entry_voids
        WHERE owner_id = $1 AND target_entry_id = $2
        ORDER BY voided_at DESC LIMIT 1`,
      [ownerId, currentId],
    );
    const nextId = voided.rows[0]?.replacement_entry_id;
    if (!nextId || nextId === currentId) return null;
    currentId = nextId;
  }
  return null;
}


// [2026-12-20] Edit-path wallet target resolution. The raw
// body.walletId must never be posted as-is: a shared-workspace
// member (or owner naming a shared workspace) could move an entry
// onto a foreign walletId, because the scope resolver's shared
// branch does not tie the requested wallet to the workspace.
// Resolve like the create path does — shared forms map to the
// workspace's raw wallet_id — and require a wallet row owned by
// the entry's owner for any CHANGED target; no row, no edit
// (abort before reversing anything). An unchanged walletId keeps
// the v7.7.71 orphan exception (wallet row since removed) so the
// entry can still be edited/deleted. Moving across a shared
// boundary additionally requires edit permission in the ORIGIN
// workspace, not only in the named/target one. Returns null when
// the target is not a wallet of this owner.
async function resolveEditTargetWallet(
  client: PoolClient,
  params: {
    actorId: string;
    ownerId: string;
    perm: 'canEditIncome' | 'canEditExpense';
    requestedWalletId: string | null | undefined;
    existingWalletId: string;
    existingSharedWorkspaceId: string | null;
    scopeSharedWorkspaceId: string | null;
    transactionId: string;
  },
): Promise<{ walletId: string; sharedWorkspaceId: string | null } | null> {
  const requested = (params.requestedWalletId || '').trim() || params.existingWalletId;
  let target: { walletId: string; sharedWorkspaceId: string | null } | null = null;
  if (requested === params.existingWalletId) {
    const row = await client.query<{ shared_workspace_id: string | null }>(
      'SELECT shared_workspace_id FROM public.wallets WHERE owner_id = $1 AND id = $2',
      [params.ownerId, requested],
    );
    target = {
      walletId: requested,
      sharedWorkspaceId: row.rows[0] ? row.rows[0].shared_workspace_id : params.existingSharedWorkspaceId,
    };
  } else {
    const row = await client.query<{ id: string; shared_workspace_id: string | null }>(
      'SELECT id, shared_workspace_id FROM public.wallets WHERE owner_id = $1 AND id = $2',
      [params.ownerId, requested],
    );
    if (row.rows[0]) {
      target = { walletId: row.rows[0].id, sharedWorkspaceId: row.rows[0].shared_workspace_id };
    } else if (params.scopeSharedWorkspaceId) {
      const sw = await client.query<{ wallet_id: string; owner_id: string }>(
        "SELECT wallet_id, owner_id FROM public.shared_workspaces WHERE id = $1 AND status = 'active'",
        [params.scopeSharedWorkspaceId],
      );
      const shared = sw.rows[0];
      const exactSharedForms = shared && shared.owner_id === params.ownerId
        ? new Set([
            params.scopeSharedWorkspaceId,
            `${params.ownerId}_wallet_${shared.wallet_id}`,
            `shared_${params.scopeSharedWorkspaceId}`,
            `shared_${params.ownerId}_${shared.wallet_id}`,
          ])
        : new Set<string>();
      if (shared && exactSharedForms.has(requested)) {
        const walletRow = await client.query<{ id: string }>(
          'SELECT id FROM public.wallets WHERE owner_id = $1 AND id = $2',
          [params.ownerId, shared.wallet_id],
        );
        if (walletRow.rows[0]) {
          target = { walletId: shared.wallet_id, sharedWorkspaceId: params.scopeSharedWorkspaceId };
        }
      }
    }
  }
  if (!target) return null;
  const crossesSharedBoundary = target.sharedWorkspaceId !== params.existingSharedWorkspaceId
    || (params.existingSharedWorkspaceId !== null
      && params.scopeSharedWorkspaceId !== params.existingSharedWorkspaceId);
  if (crossesSharedBoundary) {
    const originScope = await resolveWalletScopeAndPermission(
      client, params.actorId, params.ownerId, params.existingWalletId, params.perm,
      {
        sharedWorkspaceId: params.existingSharedWorkspaceId,
        transactionId: params.transactionId,
        existingWalletId: params.existingWalletId,
      },
    );
    if (!originScope.ok || originScope.ownerId !== params.ownerId) return null;
  }
  return target;
}

// Fire-and-forget SSE notification after a committed ledger mutation.
// Notifies the workspace owner channel, the shared-workspace channel, and
// the actor's own channel (their other devices) when they differ.
function notifyLedgerChanged(
  actorId: string,
  workspaceOwnerId?: string | null,
  sharedWorkspaceId?: string | null,
): void {
  const ownerId = (workspaceOwnerId || '').trim() || actorId;
  void publishLedgerChanged({ ownerId, sharedWorkspaceId, actorId });
  if (ownerId !== actorId) {
    void publishLedgerChanged({ ownerId: actorId, sharedWorkspaceId, actorId });
  }
}

// Create Double-Entry Transaction (Idempotent + SERIALIZABLE + Wallet Row Lock)
ledgerRoutes.post('/transactions', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  const body = (await c.req.json().catch(() => null)) as Record<string, any> | null;
  if (!body || !body.walletId || !body.type || body.amount == null) {
    return c.json({ error: 'INVALID_TRANSACTION_PAYLOAD' }, 400);
  }
  const idemKeyHeader = (c.req.header('idempotency-key') || c.req.header('x-idempotency-key') || body.idempotencyKey || randomUUID()).trim();
  const txId = String(body.id || `tx_${Date.now()}_${randomUUID().slice(0, 8)}`);

  const lockKey = resolveLedgerLockKey(auth.sub, body.workspaceOwnerId, body.sharedWorkspaceId);

  try {
    const res = await withLedgerOwnerLock(lockKey, () => withTenantTx({ userId: auth.sub, isolationLevel: 'SERIALIZABLE', serviceBypass: Boolean(body.workspaceOwnerId && body.workspaceOwnerId !== auth.sub) }, async (client) => {
      const perm = body.type === 'income' ? 'canAddIncome' : 'canAddExpense';
      const scope = await resolveWalletScopeAndPermission(client, auth.sub, body.workspaceOwnerId, body.walletId, perm, { sharedWorkspaceId: body.sharedWorkspaceId, transactionId: txId });
      if (!scope.ok) return { forbidden: scope.code };
      rememberLedgerLockAlias(body.workspaceOwnerId, scope.ownerId);

      const reqHash = sha256Hex(JSON.stringify(body));
      const existingIdem = await client.query<{ response_body: any; response_status: number; request_hash: string }>(
        `SELECT response_body, response_status, request_hash FROM public.idempotency_keys
          WHERE owner_id = $1 AND endpoint = 'POST /ledger/transactions' AND idempotency_key = $2`,
        [scope.ownerId, idemKeyHeader],
      );
      if (existingIdem.rows[0]?.response_body) {
        // [v7.7.91] Same key, different payload: never replay the
        // old result over a new write (middleware 409s first when
        // the actor is the owner; this covers workspace writes).
        if (existingIdem.rows[0].request_hash !== reqHash) {
          return { idempotencyConflict: true as const };
        }
        return { replayed: true, payload: existingIdem.rows[0].response_body };
      }

      if (await isTerminallyVoidedTransaction(client, scope.ownerId, txId)) {
        return { replayed: true, payload: { ok: true, id: txId, voided: true, duplicate: true } };
      }

      const rawWalletId = scope.sharedWorkspaceId
        ? (await client.query<{ wallet_id: string }>('SELECT wallet_id FROM public.shared_workspaces WHERE id = $1', [scope.sharedWorkspaceId])).rows[0]?.wallet_id || body.walletId
        : body.walletId;

      await postJournalEntryInTx(client, {
        id: txId,
        ownerId: scope.ownerId,
        actorId: auth.sub,
        createdByName: body.createdByName ? String(body.createdByName) : null,
        sharedWorkspaceId: scope.sharedWorkspaceId,
        entryDate: String(body.date || new Date().toISOString().slice(0, 10)),
        type: body.type === 'income' ? 'income' : 'expense',
        category: String(body.category || (body.type === 'income' ? 'cat_income_other' : 'cat_expense_other')),
        subCategoryId: body.subCategoryId || null,
        walletId: rawWalletId,
        currencyCode: body.currency || 'MMK',
        amount: body.amount,
        quantity: body.quantity,
        unit: body.unit,
        unitPrice: body.unitPrice,
        splits: body.splits,
        items: body.items,
        note: body.note,
        shopName: body.shopName,
        source: body.source,
        receiptUrl: body.receiptUrl,
        transferPairId: body.transferPairId,
        transferDirection: body.transferDirection,
        debtId: body.debtId,
        debtRepaymentId: body.debtRepaymentId,
        savingsPotId: body.savingsPotId,
        vehicleId: body.vehicleId,
        fuelLogId: body.fuelLogId,
        maintenanceId: body.maintenanceId,
        tireLogId: body.tireLogId,
        isTransfer: Boolean(body.isTransfer),
        isReconcile: Boolean(body.isReconcile || body.category === 'cat_reconcile'),
        reconcileDelta: body.reconcileDelta,
        idempotencyKey: idemKeyHeader,
        entryTimestampMs: Number(body.createdAt || Date.now()),
      });

      const responsePayload = { ok: true, id: txId, idempotencyKey: idemKeyHeader };
      await client.query(
        `INSERT INTO public.idempotency_keys (owner_id, idempotency_key, endpoint, request_hash, response_status, response_body, expires_at)
         VALUES ($1, $2, 'POST /ledger/transactions', $3, 201, $4, now() + interval '30 days')
         ON CONFLICT (owner_id, endpoint, idempotency_key) DO NOTHING`,
        [scope.ownerId, idemKeyHeader, reqHash, JSON.stringify(responsePayload)],
      );
      return { payload: responsePayload };
    }));

    if ('forbidden' in res) return c.json({ error: res.forbidden }, 403);
    if ('idempotencyConflict' in res) return c.json({ error: 'IDEMPOTENCY_KEY_REUSED' }, 409);
    notifyLedgerChanged(auth.sub, body.workspaceOwnerId, body.sharedWorkspaceId);
    return c.json(res.payload, 'replayed' in res ? 200 : 201);
  } catch (err: any) {
    if (err?.code === '23505') return c.json({ ok: true, duplicate: true, id: txId }, 200);
    return c.json(ledgerPostFailure(err), 400);
  }
});

// Atomic Paired Wallet Transfer (Debit CLEARING = Credit CLEARING across both wallets in one SERIALIZABLE ACID Tx)
ledgerRoutes.post('/transfers', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  const body = (await c.req.json().catch(() => null)) as Record<string, any> | null;
  if (!body?.fromWalletId || !body?.toWalletId || Number(body.outAmount) <= 0 || Number(body.inAmount || body.outAmount) <= 0) {
    return c.json({ error: 'INVALID_TRANSFER_PAYLOAD' }, 400);
  }
  const outId = String(body.outId || `tx_out_${Date.now()}_${randomUUID().slice(0, 6)}`);
  const inId = String(body.inId || `tx_in_${Date.now()}_${randomUUID().slice(0, 6)}`);
  const date = String(body.date || new Date().toISOString().slice(0, 10));

  const res = await withLedgerOwnerLock(resolveLedgerLockKey(auth.sub), () => withTenantTx({ userId: auth.sub, isolationLevel: 'SERIALIZABLE' }, async (client) => {
    // [2026-12-20] Both legs must be wallets the actor owns —
    // foreign/unknown walletIds created records before this check.
    for (const [wid, perm] of [[body.fromWalletId, 'canAddExpense'], [body.toWalletId, 'canAddIncome']] as const) {
      const scope = await resolveWalletScopeAndPermission(client, auth.sub, auth.sub, wid, perm);
      if (!scope.ok || scope.ownerId !== auth.sub) return { forbidden: 'WALLET_ACCESS_DENIED' as const };
    }
    // Lock in deterministic lexicographical wallet ID order to avoid deadlocks!
    const sortedWallets = [body.fromWalletId, body.toWalletId].sort();
    for (const wid of sortedWallets) {
      await client.query('SELECT id FROM public.wallets WHERE owner_id = $1 AND id = $2 FOR UPDATE', [auth.sub, wid]);
    }
    await postJournalEntryInTx(client, {
      id: outId,
      ownerId: auth.sub,
      actorId: auth.sub,
      entryDate: date,
      type: 'expense',
      entryType: 'transfer',
      category: 'cat_transfer',
      walletId: body.fromWalletId,
      currencyCode: body.fromCurrency || 'MMK',
      amount: body.outAmount,
      note: body.note || '',
      transferPairId: inId,
      transferDirection: 'out',
      isTransfer: true,
      idempotencyKey: body.outIdempotencyKey || randomUUID(),
    });
    await postJournalEntryInTx(client, {
      id: inId,
      ownerId: auth.sub,
      actorId: auth.sub,
      entryDate: date,
      type: 'income',
      entryType: 'transfer',
      category: 'cat_transfer',
      walletId: body.toWalletId,
      currencyCode: body.toCurrency || body.fromCurrency || 'MMK',
      amount: body.inAmount || body.outAmount,
      note: body.note || '',
      transferPairId: outId,
      transferDirection: 'in',
      isTransfer: true,
      idempotencyKey: body.inIdempotencyKey || randomUUID(),
    });
    return { ok: true, outId, inId };
  }));

  if ('forbidden' in res) return c.json({ error: res.forbidden }, 403);
  notifyLedgerChanged(auth.sub, body.workspaceOwnerId, body.sharedWorkspaceId);
  return c.json(res, 201);
});

// Append-Only Edit via Reversing Entry + Replacement Entry
ledgerRoutes.put('/transactions/:id', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  const targetId = c.req.param('id') || '';
  const body = (await c.req.json().catch(() => null)) as Record<string, any> | null;
  if (!body) return c.json({ error: 'INVALID_BODY' }, 400);

  const lockKey = resolveLedgerLockKey(auth.sub, body.workspaceOwnerId, body.sharedWorkspaceId);
  const out = await withLedgerOwnerLock(lockKey, () => withTenantTx({ userId: auth.sub, isolationLevel: 'SERIALIZABLE', serviceBypass: Boolean(body.workspaceOwnerId && body.workspaceOwnerId !== auth.sub) }, async (client) => {
    const ownerId = await normalizeWorkspaceOwnerId(client, auth.sub, body.workspaceOwnerId);
    rememberLedgerLockAlias(body.workspaceOwnerId, ownerId);
    const orig = await resolveLatestActiveEntryId(client, ownerId, targetId);
    if (!orig) return { notFound: true as const };

    const activeId = String(orig.id);
    // [2026-12-20] Permission BEFORE the version-conflict check:
    // the 409 payload carries the decrypted current entry
    // (note/source/receiptUrl), so a caller without edit
    // permission on this workspace must get 403 with no `current`,
    // never the owner's DEK-decrypted record.
    const perm = (body.type || orig.legacy_type) === 'income' ? 'canEditIncome' : 'canEditExpense';
    const scope = await resolveWalletScopeAndPermission(client, auth.sub, ownerId, body.walletId || orig.wallet_id, perm, { sharedWorkspaceId: body.sharedWorkspaceId || orig.shared_workspace_id, transactionId: targetId, existingWalletId: orig.wallet_id });
    if (!scope.ok) return { forbidden: scope.code };
    const targetWallet = await resolveEditTargetWallet(client, {
      actorId: auth.sub,
      ownerId,
      perm,
      requestedWalletId: body.walletId,
      existingWalletId: orig.wallet_id,
      existingSharedWorkspaceId: orig.shared_workspace_id,
      scopeSharedWorkspaceId: scope.sharedWorkspaceId,
      transactionId: targetId,
    });
    if (!targetWallet) return { forbidden: 'WALLET_ACCESS_DENIED' };

    if (body.expectedVersion != null && Number(orig.version) !== Number(body.expectedVersion)) {
      const dek = await getOrCreateOwnerDek(client, ownerId);
      return { conflict: true as const, current: hydrateJournalRow(orig, dek) };
    }

    const nextId = body.newId && body.newId !== activeId
      ? String(body.newId)
      : `${targetId.replace(/_v\d+$/, '')}_v${Number(orig.version || 1) + 1}`;
    const nextDate = body.date
      ? String(body.date).slice(0, 10)
      : orig.entry_date instanceof Date
      ? orig.entry_date.toISOString().slice(0, 10)
      : String(orig.entry_date).slice(0, 10);

    await reverseJournalEntryInTx(client, {
      ownerId,
      actorId: auth.sub,
      targetId: activeId,
      reason: 'edit_superseded',
      replacementEntryId: nextId,
      replacementEntryDate: nextDate,
    });

    await postJournalEntryInTx(client, {
      id: nextId,
      ownerId,
      actorId: auth.sub,
      createdById: orig.created_by || null,
      createdByName: orig.created_by_name || null,
      sharedWorkspaceId: targetWallet.sharedWorkspaceId,
      entryDate: nextDate,
      type: (body.type || orig.legacy_type) === 'income' ? 'income' : 'expense',
      category: body.category || orig.category_id,
      subCategoryId: body.subCategoryId !== undefined ? body.subCategoryId : orig.sub_category_id,
      walletId: targetWallet.walletId,
      currencyCode: body.currency || orig.currency_code,
      amount: body.amount != null ? body.amount : orig.amount,
      quantity: body.quantity !== undefined ? body.quantity : orig.quantity,
      unit: body.unit !== undefined ? body.unit : orig.unit,
      unitPrice: body.unitPrice !== undefined ? body.unitPrice : orig.unit_price,
      splits: body.splits !== undefined ? body.splits : orig.splits,
      items: body.items !== undefined ? body.items : orig.items,
      note: body.note,
      shopName: body.shopName !== undefined ? body.shopName : orig.shop_name,
      source: body.source,
      receiptUrl: body.receiptUrl,
      transferPairId: body.transferPairId !== undefined ? body.transferPairId : orig.transfer_pair_id,
      transferDirection: body.transferDirection !== undefined ? body.transferDirection : orig.transfer_direction,
      isTransfer: body.isTransfer !== undefined ? body.isTransfer : orig.is_transfer,
      supersedesEntryId: activeId,
      version: Number(orig.version || 1) + 1,
      entryTimestampMs: Date.now(),
    });

    return { ok: true as const, id: nextId, supersededId: activeId };
  }));

  if ('notFound' in out) return c.json({ error: 'TRANSACTION_NOT_FOUND' }, 404);
  if ('conflict' in out) return c.json({ error: 'VERSION_CONFLICT', current: out.current }, 409);
  if ('forbidden' in out) return c.json({ error: out.forbidden }, 403);
  notifyLedgerChanged(auth.sub, body.workspaceOwnerId, body.sharedWorkspaceId);
  return c.json(out);
});

// Upsert endpoint: creates new entry if absent, or executes append-only reverse+replace if active entry already exists
ledgerRoutes.post('/transactions/upsert', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  const body = (await c.req.json().catch(() => null)) as Record<string, any> | null;
  if (!body || !body.walletId || !body.type || body.amount == null) {
    return c.json({ error: 'INVALID_TRANSACTION_PAYLOAD' }, 400);
  }
  // [v7.7.20 DATA LOSS] A zero-amount upsert must never supersede
  // a record that carries money (stale/partial replay). Recover
  // from items/splits when they carry the total; otherwise refuse.
  if (!(Number(body.amount) > 0)) {
    const itemsTotal = Array.isArray(body.items)
      ? body.items.reduce((s: number, i: any) => s + (Number(i?.amount) > 0 ? Number(i.amount) : (Number(i?.price) || 0) * (Number(i?.quantity) || 0)), 0)
      : 0;
    const splitsTotal = Array.isArray(body.splits)
      ? body.splits.reduce((s: number, x: any) => s + Math.max(0, Number(x?.amount) || 0), 0)
      : 0;
    const recovered = itemsTotal > 0 ? itemsTotal : splitsTotal;
    if (recovered > 0) body.amount = recovered;
    else return c.json({ error: 'ZERO_AMOUNT_TRANSACTION_REFUSED' }, 400);
  }
  const candidateId = String(body.id || `tx_${Date.now()}_${randomUUID().slice(0, 8)}`);
  const workspaceOwnerId = (body.workspaceOwnerId || '').trim() || auth.sub;

  const lockKey = resolveLedgerLockKey(auth.sub, body.workspaceOwnerId, body.sharedWorkspaceId);

  let res: any;
  try {
  res = await withLedgerOwnerLock(lockKey, () => withTenantTx({ userId: auth.sub, isolationLevel: 'SERIALIZABLE', serviceBypass: workspaceOwnerId !== auth.sub }, async (client) => {
    // [v7.7.64] Normalise BEFORE the existing-entry lookup, or an
    // owner named by Firebase uid misses their own entry entirely.
    // A shared write may carry no ownerUid: the resolver then finds
    // the workspace by sharedWorkspaceId + membership, so the
    // existing entry is looked up under the resolved owner below.
    const normalizedOwner = await normalizeWorkspaceOwnerId(client, auth.sub, body.workspaceOwnerId);
    const workspaceOwnerId = normalizedOwner === auth.sub && body.sharedWorkspaceId
      ? (await sharedWorkspaceOwnerId(client, body.sharedWorkspaceId)) || normalizedOwner
      : normalizedOwner;
    rememberLedgerLockAlias(body.workspaceOwnerId, workspaceOwnerId);
    const existing = await resolveLatestActiveEntryId(client, workspaceOwnerId, candidateId);
    if (existing) {
      const perm = (body.type || existing.legacy_type) === 'income' ? 'canEditIncome' : 'canEditExpense';
      const scope = await resolveWalletScopeAndPermission(client, auth.sub, workspaceOwnerId, body.walletId || existing.wallet_id, perm, { sharedWorkspaceId: body.sharedWorkspaceId || existing.shared_workspace_id, transactionId: candidateId, existingWalletId: existing.wallet_id });
      if (!scope.ok) return { forbidden: scope.code };
      // [2026-12-20] Resolve/validate the target wallet before
      // touching the entry: raw body.walletId could move it onto
      // a foreign wallet (see resolveEditTargetWallet).
      const targetWallet = await resolveEditTargetWallet(client, {
        actorId: auth.sub,
        ownerId: workspaceOwnerId,
        perm,
        requestedWalletId: body.walletId,
        existingWalletId: existing.wallet_id,
        existingSharedWorkspaceId: existing.shared_workspace_id,
        scopeSharedWorkspaceId: scope.sharedWorkspaceId,
        transactionId: candidateId,
      });
      if (!targetWallet) return { forbidden: 'WALLET_ACCESS_DENIED' };

      // [2026-12-19] Idempotency guard: a queue replay of the exact
      // same payload must not reverse+replace into a new _vN version
      // (chain grows to the resolve hop limit, then duplicates).
      const dek = await getOrCreateOwnerDek(client, workspaceOwnerId);
      const identical = isIdenticalUpsertPayload(body, {
        ...existing,
        note: decryptSensitiveText(dek, existing.note_enc, existing.note_iv_tag),
        source: decryptSensitiveText(dek, existing.source_enc, existing.source_iv_tag),
        receiptUrl: decryptSensitiveText(dek, existing.receipt_url_enc, existing.receipt_url_iv_tag),
      });
      if (identical) return { ok: true, id: String(existing.id), duplicate: true, idempotent: true };
      if (isStaleUpsert(body, existing)) {
        return { ok: true, id: String(existing.id), duplicate: true, stale: true };
      }

      const activeId = String(existing.id);
      const nextId = `${candidateId.replace(/_v\d+$/, '')}_v${Number(existing.version || 1) + 1}`;
      const nextDate = body.date
        ? String(body.date).slice(0, 10)
        : existing.entry_date instanceof Date
        ? existing.entry_date.toISOString().slice(0, 10)
        : String(existing.entry_date).slice(0, 10);
      await reverseJournalEntryInTx(client, {
        ownerId: workspaceOwnerId,
        actorId: auth.sub,
        targetId: activeId,
        reason: 'edit_superseded',
        replacementEntryId: nextId,
        replacementEntryDate: nextDate,
      });
      await postJournalEntryInTx(client, {
        id: nextId,
        ownerId: workspaceOwnerId,
        actorId: auth.sub,
        createdById: existing.created_by || null,
        createdByName: existing.created_by_name || null,
        sharedWorkspaceId: targetWallet.sharedWorkspaceId,
        entryDate: nextDate,
        type: body.type === 'income' ? 'income' : 'expense',
        category: String(body.category || existing.category_id),
        subCategoryId: body.subCategoryId ?? existing.sub_category_id,
        walletId: targetWallet.walletId,
        currencyCode: body.currency || existing.currency_code,
        amount: body.amount,
        quantity: body.quantity,
        unit: body.unit,
        unitPrice: body.unitPrice,
        splits: body.splits,
        items: body.items,
        note: body.note,
        shopName: body.shopName,
        source: body.source,
        receiptUrl: body.receiptUrl,
        transferPairId: body.transferPairId ?? existing.transfer_pair_id,
        transferDirection: body.transferDirection ?? existing.transfer_direction,
        isTransfer: Boolean(body.isTransfer),
        supersedesEntryId: activeId,
        version: Number(existing.version || 1) + 1,
        entryTimestampMs: Number(body.updatedAt || Date.now()),
      });
      return { ok: true, id: nextId, supersededId: activeId };
    }

    const perm = body.type === 'income' ? 'canAddIncome' : 'canAddExpense';
    const scope = await resolveWalletScopeAndPermission(client, auth.sub, workspaceOwnerId, body.walletId, perm, { sharedWorkspaceId: body.sharedWorkspaceId, transactionId: candidateId });
    if (!scope.ok) return { forbidden: scope.code };
    rememberLedgerLockAlias(body.workspaceOwnerId, scope.ownerId);

    if (await isTerminallyVoidedTransaction(client, scope.ownerId, candidateId)) {
      return { ok: true, id: candidateId, voided: true, duplicate: true };
    }

    const rawWalletId = scope.sharedWorkspaceId
      ? (await client.query<{ wallet_id: string }>('SELECT wallet_id FROM public.shared_workspaces WHERE id = $1', [scope.sharedWorkspaceId])).rows[0]?.wallet_id || body.walletId
      : body.walletId;

    await postJournalEntryInTx(client, {
      id: candidateId,
      ownerId: scope.ownerId,
      actorId: auth.sub,
      createdByName: body.createdByName ? String(body.createdByName) : null,
      sharedWorkspaceId: scope.sharedWorkspaceId || body.sharedWorkspaceId || null,
      entryDate: String(body.date || new Date().toISOString().slice(0, 10)),
      type: body.type === 'income' ? 'income' : 'expense',
      category: String(body.category || (body.type === 'income' ? 'cat_income_other' : 'cat_expense_other')),
      subCategoryId: body.subCategoryId || null,
      walletId: rawWalletId,
      currencyCode: body.currency || 'MMK',
      amount: body.amount,
      quantity: body.quantity,
      unit: body.unit,
      unitPrice: body.unitPrice,
      splits: body.splits,
      items: body.items,
      note: body.note,
      shopName: body.shopName,
      source: body.source,
      receiptUrl: body.receiptUrl,
      transferPairId: body.transferPairId,
      transferDirection: body.transferDirection,
      debtId: body.debtId,
      savingsPotId: body.savingsPotId,
      vehicleId: body.vehicleId,
      fuelLogId: body.fuelLogId,
      maintenanceId: body.maintenanceId,
      tireLogId: body.tireLogId,
      isTransfer: Boolean(body.isTransfer),
      idempotencyKey: body.idempotencyKey || randomUUID(),
      entryTimestampMs: Number(body.createdAt || Date.now()),
    });
    return { ok: true, id: candidateId };
  }));
  } catch (err: any) {
    // [2026-12-19] Duplicate PK (owner_id, id, entry_date) means
    // this owner already has the entry — a parallel/replayed
    // flush. Idempotent ok so the client queue can clear instead
    // of retrying a 500 forever.
    if (err?.code === '23505') return c.json({ ok: true, duplicate: true, id: candidateId });
    throw err;
  }

  if ('forbidden' in res) return c.json({ error: res.forbidden }, 403);
  notifyLedgerChanged(auth.sub, workspaceOwnerId, body.sharedWorkspaceId);
  return c.json(res);
});

// Append-Only Delete via Reversing Entry (+ paired transfer leg atomically)
ledgerRoutes.delete('/transactions/:id', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  const targetId = c.req.param('id') || '';
  const workspaceOwnerId = (c.req.query('workspaceId') || '').trim() || auth.sub;

  const lockKey = resolveLedgerLockKey(auth.sub, c.req.query('workspaceId'), c.req.query('sharedWorkspaceId'));

  const out = await withLedgerOwnerLock(lockKey, () => withTenantTx({ userId: auth.sub, isolationLevel: 'SERIALIZABLE', serviceBypass: workspaceOwnerId !== auth.sub }, async (client) => {
    const workspaceOwnerId = await normalizeWorkspaceOwnerId(client, auth.sub, c.req.query('workspaceId'));
    rememberLedgerLockAlias(c.req.query('workspaceId'), workspaceOwnerId);
    const orig = await resolveLatestActiveEntryId(client, workspaceOwnerId, targetId);
    if (!orig) return { notFound: true as const };

    const activeId = String(orig.id);
    const perm = orig.legacy_type === 'income' ? 'canDeleteIncome' : 'canDeleteExpense';
    const scope = await resolveWalletScopeAndPermission(client, auth.sub, workspaceOwnerId, orig.wallet_id, perm, { sharedWorkspaceId: orig.shared_workspace_id, transactionId: targetId, existingWalletId: orig.wallet_id });
    if (!scope.ok) return { forbidden: scope.code };

    await reverseJournalEntryInTx(client, {
      ownerId: workspaceOwnerId,
      actorId: auth.sub,
      targetId: activeId,
      reason: 'void',
    });

    if (orig.transfer_pair_id) {
      const pairActive = await resolveLatestActiveEntryId(client, workspaceOwnerId, orig.transfer_pair_id);
      if (pairActive) {
        await reverseJournalEntryInTx(client, {
          ownerId: workspaceOwnerId,
          actorId: auth.sub,
          targetId: String(pairActive.id),
          reason: 'void',
        });
      }
    }
    return { ok: true as const, voidedId: activeId, voidedPairId: orig.transfer_pair_id || null };
  }));

  if ('notFound' in out) return c.json({ error: 'TRANSACTION_NOT_FOUND' }, 404);
  if ('forbidden' in out) return c.json({ error: out.forbidden }, 403);
  notifyLedgerChanged(auth.sub, workspaceOwnerId, c.req.query('sharedWorkspaceId'));
  return c.json(out);
});

// Offline-First Batch Idempotent Sync
ledgerRoutes.post('/sync', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  const body = (await c.req.json().catch(() => ({}))) as {
    transactions?: any[];
    deletedTransactionIds?: string[];
  };
  const results = { inserted: 0, skipped: 0, voided: 0 };

  await withLedgerOwnerLock(resolveLedgerLockKey(auth.sub), () => withTenantTx({ userId: auth.sub, isolationLevel: 'SERIALIZABLE' }, async (client) => {
    for (const tx of body.transactions || []) {
      if (!tx?.id || !tx?.walletId) continue;
      // [v7.7.20 DATA LOSS] Offline batch replay never inserts a
      // zero-amount record (see upsert guard above).
      if (!(Number(tx.amount) > 0)) {
        const itemsTotal = Array.isArray(tx.items)
          ? tx.items.reduce((s: number, i: any) => s + (Number(i?.amount) > 0 ? Number(i.amount) : (Number(i?.price) || 0) * (Number(i?.quantity) || 0)), 0)
          : 0;
        if (itemsTotal > 0) tx.amount = itemsTotal;
        else continue;
      }
      const exists = await client.query('SELECT id FROM public.journal_entries WHERE owner_id = $1 AND id = $2 LIMIT 1', [auth.sub, tx.id]);
      if (exists.rows.length > 0 || await isTerminallyVoidedTransaction(client, auth.sub, String(tx.id))) {
        results.skipped++;
        continue;
      }
      // [2026-12-20] Batch replay is own-scope only: a foreign or
      // unknown walletId must not create a record here either.
      const scope = await resolveWalletScopeAndPermission(client, auth.sub, auth.sub, String(tx.walletId), tx.type === 'income' ? 'canAddIncome' : 'canAddExpense', { transactionId: String(tx.id) });
      if (!scope.ok || scope.ownerId !== auth.sub) {
        results.skipped++;
        continue;
      }
      await postJournalEntryInTx(client, {
        id: String(tx.id),
        ownerId: auth.sub,
        actorId: auth.sub,
        createdByName: tx.createdByName ? String(tx.createdByName) : null,
        entryDate: String(tx.date || new Date().toISOString().slice(0, 10)),
        type: tx.type === 'income' ? 'income' : 'expense',
        category: String(tx.category || 'cat_expense_other'),
        subCategoryId: tx.subCategoryId || null,
        walletId: String(tx.walletId),
        currencyCode: tx.currency || 'MMK',
        amount: tx.amount ?? 0,
        quantity: tx.quantity,
        unit: tx.unit,
        unitPrice: tx.unitPrice,
        splits: tx.splits,
        items: tx.items,
        note: tx.note,
        receiptUrl: tx.receiptUrl,
        transferPairId: tx.transferPairId,
        transferDirection: tx.transferDirection,
        debtId: tx.debtId,
        savingsPotId: tx.savingsPotId,
        vehicleId: tx.vehicleId,
        fuelLogId: tx.fuelLogId,
        maintenanceId: tx.maintenanceId,
        tireLogId: tx.tireLogId,
        isTransfer: Boolean(tx.isTransfer),
        idempotencyKey: tx.idempotencyKey,
        entryTimestampMs: Number(tx.createdAt || Date.now()),
      });
      results.inserted++;
    }
    for (const delId of body.deletedTransactionIds || []) {
      const r = await reverseJournalEntryInTx(client, {
        ownerId: auth.sub,
        actorId: auth.sub,
        targetId: String(delId),
        reason: 'void',
      });
      if (r.reversed) results.voided++;
    }
  }));

  if (results.inserted > 0 || results.voided > 0) notifyLedgerChanged(auth.sub);
  return c.json({ ok: true, results });
});

// Trial Balance Proof endpoint (Double-entry Debit == Credit Check)
ledgerRoutes.get('/trial-balance', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  const data = await withTenantTx({ userId: auth.sub }, async (client) => {
    const wallets = await client.query('SELECT * FROM public.v_trial_balance_by_wallet WHERE owner_id = $1', [auth.sub]);
    const sums = await client.query<{ total_debits: string; total_credits: string; entry_count: string }>(
      `SELECT COALESCE(SUM(ll.debit), 0)::text AS total_debits,
              COALESCE(SUM(ll.credit), 0)::text AS total_credits,
              COUNT(DISTINCT ll.journal_entry_id)::text AS entry_count
         FROM public.ledger_lines ll
        WHERE ll.owner_id = $1`,
      [auth.sub],
    );
    const totalDebits = sums.rows[0]?.total_debits || '0.0000';
    const totalCredits = sums.rows[0]?.total_credits || '0.0000';
    return {
      balanced: totalDebits === totalCredits,
      totalDebits,
      totalCredits,
      entryCount: Number(sums.rows[0]?.entry_count || 0),
      wallets: wallets.rows,
    };
  });
  return c.json(data);
});

// Batch Merkle Root Anchoring + Ed25519 Signature
ledgerRoutes.post('/merkle/anchor', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  const cfg = getConfig();
  const batch = await withTenantTx({ userId: auth.sub }, async (client) => {
    const lastBatch = await client.query<{ last_entry_created_at: Date | null }>(
      `SELECT last_entry_created_at FROM public.merkle_batches WHERE owner_scope = $1 ORDER BY id DESC LIMIT 1`,
      [auth.sub],
    );
    const since = lastBatch.rows[0]?.last_entry_created_at || new Date(0);
    const entries = await client.query<{
      id: string;
      entry_date: Date;
      currency_code: string;
      amount: string;
      wallet_id: string;
      created_at: Date;
    }>(
      `SELECT id, entry_date, currency_code, amount::text, wallet_id, created_at
         FROM public.journal_entries
        WHERE owner_id = $1 AND created_at > $2
        ORDER BY created_at ASC, id ASC`,
      [auth.sub, since.toISOString()],
    );
    if (entries.rows.length === 0) {
      return { empty: true as const };
    }
    const leaves = entries.rows.map((e) =>
      sha256Hex(`${auth.sub}|${e.id}|${e.entry_date.toISOString().slice(0, 10)}|${e.wallet_id}|${e.currency_code}|${e.amount}|${e.created_at.toISOString()}`),
    );
    const merkleRoot = computeMerkleRoot(leaves);
    const todayStr = new Date().toISOString().slice(0, 10);
    const signPayload = `NGWESARYIN_MERKLE_V1|${auth.sub}|${todayStr}|${entries.rows.length}|${merkleRoot}`;
    const ed25519Signature = signPayloadEd25519(signPayload, cfg.ed25519PrivateKey);

    const ins = await client.query(
      `INSERT INTO public.merkle_batches (
         batch_date, owner_scope, entry_count, first_entry_created_at, last_entry_created_at,
         merkle_root, ed25519_signature, key_id, leaf_hashes
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id, batch_date, entry_count, merkle_root, ed25519_signature, key_id, created_at`,
      [
        todayStr,
        auth.sub,
        entries.rows.length,
        entries.rows[0].created_at.toISOString(),
        entries.rows[entries.rows.length - 1].created_at.toISOString(),
        merkleRoot,
        ed25519Signature,
        cfg.ed25519KeyId,
        JSON.stringify(leaves.slice(0, 500)),
      ],
    );
    return { empty: false as const, batch: ins.rows[0], publicKeyPem: cfg.ed25519PublicKeyPem };
  });
  return c.json(batch);
});

ledgerRoutes.get('/merkle-proofs', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  const cfg = getConfig();
  const rows = await withTenantTx({ userId: auth.sub }, async (client) => {
    const r = await client.query(
      `SELECT id, batch_date, owner_scope, entry_count, merkle_root, ed25519_signature, key_id, created_at
         FROM public.merkle_batches
        WHERE owner_scope = $1 OR owner_scope = 'global'
        ORDER BY id DESC LIMIT 30`,
      [auth.sub],
    );
    return r.rows;
  });
  return c.json({ batches: rows, publicKeyPem: cfg.ed25519PublicKeyPem });
});

// Ed25519 Asymmetric Signed Financial Statement / Export Verification Certificate (Step-Up Gated for Full Exports)
ledgerRoutes.post('/export/sign', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  const body = (await c.req.json().catch(() => null)) as {
    kind: 'full_json' | 'csv' | 'xlsx' | 'pdf_statement';
    sha256: string;
    recordCount?: number;
    periodLabel?: string;
    requireStepUp?: boolean;
  } | null;

  if (!body?.sha256 || !/^[a-f0-9]{64}$/i.test(body.sha256)) {
    return c.json({ error: 'INVALID_EXPORT_DIGEST' }, 400);
  }
  if (body.kind === 'full_json' || body.requireStepUp) {
    const stepUp = await consumeStepUpToken(c, auth.sub);
    if (!stepUp.ok) return stepUp.response;
  }

  const cfg = getConfig();
  const issuedAt = new Date().toISOString();
  const statementId = randomUUID();
  const payload = `NGWESARYIN_EXPORT_V1|${statementId}|${auth.sub}|${body.kind}|${body.sha256.toLowerCase()}|${body.recordCount || 0}|${issuedAt}`;
  const signature = signPayloadEd25519(payload, cfg.ed25519PrivateKey);

  await withTenantTx({ userId: auth.sub }, async (client) => {
    await appendAuditLog(client, {
      actorId: auth.sub,
      actorEmail: auth.email,
      action: 'export_signed',
      targetId: statementId,
      result: 'success',
      detailSummary: `kind=${body.kind}, count=${body.recordCount || 0}`,
      ip: extractClientIp(c),
    });
  });

  return c.json({
    statementId,
    issuedAt,
    keyId: cfg.ed25519KeyId,
    signature,
    payload,
    publicKeyPem: cfg.ed25519PublicKeyPem,
  });
});

ledgerRoutes.post('/export/verify', async (c) => {
  const body = (await c.req.json().catch(() => null)) as { payload?: string; signature?: string } | null;
  if (!body?.payload || !body?.signature) return c.json({ valid: false }, 400);
  const cfg = getConfig();
  const valid = verifyPayloadEd25519(body.payload, body.signature, cfg.ed25519PublicKey);
  return c.json({ valid, keyId: cfg.ed25519KeyId });
});
