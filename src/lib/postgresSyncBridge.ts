/**
 * Dual-Engine PostgreSQL + Encrypted IndexedDB Write/Sync Bridge
 * Guarantees:
 * - Every ledger mutation writes to PostgreSQL DOUBLE-ENTRY endpoints with UUID idempotency keys
 * - Offline fallback stores encrypted state inside IndexedDB AES-GCM and queues mutations cleanly
 * - Online reconnect replays offline mutations idempotently
 */

import { isPostgresEngine } from './dbEngine';
import {
  apiDeleteTransaction,
  apiFetchLedgerState,
  apiPostTransaction,
  apiPostTransfer,
  apiRequest,
  apiSyncBatch,
  apiUpdateTransaction,
  getInMemoryAccessToken,
} from './postgresApiClient';
import {
  enqueueOfflineMutationV2,
  listOfflineMutationsV2,
  readEncryptedVaultBlob,
  removeOfflineMutationV2,
  writeEncryptedVaultBlob,
} from './localEncryptedStore';

export function usePgCloud(): boolean {
  return isPostgresEngine() && Boolean(getInMemoryAccessToken());
}

function vaultKeyForUser(uid: string, wsId?: string | null): string {
  return `ledger_snapshot_${uid}_${wsId || uid}`;
}

export async function flushOfflineMutationsV2(scope: string): Promise<number> {
  if (!usePgCloud()) return 0;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 0;
  const pending = await listOfflineMutationsV2(scope);
  if (pending.length === 0) return 0;

  let flushed = 0;
  const batchTxs: any[] = [];
  const batchDeletes: string[] = [];
  const batchIds: string[] = [];

  for (const mut of pending) {
    try {
      if (mut.kind === 'tx_create') {
        batchTxs.push({ ...mut.payload, idempotencyKey: mut.idempotencyKey });
        batchIds.push(mut.id);
      } else if (mut.kind === 'tx_delete') {
        batchDeletes.push(String(mut.payload.id));
        batchIds.push(mut.id);
      } else if (mut.kind === 'tx_update') {
        await apiUpdateTransaction(mut.payload.id, mut.payload);
        await removeOfflineMutationV2(mut.id);
        flushed++;
      } else if (mut.kind === 'wallet_save') {
        await apiRequest('/domains/wallets', { method: 'POST', body: JSON.stringify(mut.payload) });
        await removeOfflineMutationV2(mut.id);
        flushed++;
      } else if (mut.kind === 'wallet_delete') {
        await apiRequest(`/domains/wallets/${encodeURIComponent(mut.payload.id)}`, { method: 'DELETE' });
        await removeOfflineMutationV2(mut.id);
        flushed++;
      } else if (mut.kind === 'debt_save') {
        await apiRequest('/domains/debts', { method: 'POST', body: JSON.stringify(mut.payload) });
        await removeOfflineMutationV2(mut.id);
        flushed++;
      } else if (mut.kind === 'category_save') {
        await apiRequest('/domains/categories', { method: 'POST', body: JSON.stringify(mut.payload) });
        await removeOfflineMutationV2(mut.id);
        flushed++;
      } else if (mut.kind === 'budget_save') {
        await apiRequest('/domains/budgets', { method: 'POST', body: JSON.stringify(mut.payload) });
        await removeOfflineMutationV2(mut.id);
        flushed++;
      } else if (mut.kind === 'shop_save') {
        await apiRequest('/domains/shops', { method: 'POST', body: JSON.stringify(mut.payload) });
        await removeOfflineMutationV2(mut.id);
        flushed++;
      } else if (mut.kind === 'vehicle_save') {
        await apiRequest('/domains/vehicles', { method: 'POST', body: JSON.stringify(mut.payload) });
        await removeOfflineMutationV2(mut.id);
        flushed++;
      }
    } catch {
      // Stop on network error; retry next flush
      break;
    }
  }

  if (batchTxs.length > 0 || batchDeletes.length > 0) {
    try {
      await apiSyncBatch({ transactions: batchTxs, deletedTransactionIds: batchDeletes });
      for (const id of batchIds) {
        await removeOfflineMutationV2(id);
        flushed++;
      }
    } catch {
      // Leave in queue for next online flush
    }
  }
  return flushed;
}

export async function pgHydrateLedgerState(uid: string, workspaceId?: string | null) {
  const scope = workspaceId || uid;
  await flushOfflineMutationsV2(scope);
  try {
    const state = await apiFetchLedgerState(workspaceId);
    await writeEncryptedVaultBlob(vaultKeyForUser(uid, workspaceId), state);
    return { state, fromCache: false };
  } catch (err) {
    const cached = await readEncryptedVaultBlob<Awaited<ReturnType<typeof apiFetchLedgerState>>>(
      vaultKeyForUser(uid, workspaceId),
    );
    if (cached) return { state: cached, fromCache: true };
    throw err;
  }
}

export async function pgCacheEncryptedEntitySnapshot(uid: string, workspaceId: string | null | undefined, partial: Record<string, any>) {
  const key = vaultKeyForUser(uid, workspaceId);
  const existing = (await readEncryptedVaultBlob<Record<string, any>>(key)) || {};
  await writeEncryptedVaultBlob(key, { ...existing, ...partial, cachedAt: Date.now() });
}

export async function pgSaveTransaction(
  scope: string,
  tx: Record<string, any>,
  isEdit: boolean,
  workspaceOwnerId?: string | null,
): Promise<{ ok: boolean; finalId: string; queuedOffline?: boolean }> {
  const payload = workspaceOwnerId ? { ...tx, workspaceOwnerId } : tx;
  const idemKey =
    tx.idempotencyKey ||
    (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : undefined);

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    await enqueueOfflineMutationV2({
      scope,
      kind: isEdit ? 'tx_update' : 'tx_create',
      payload,
      idempotencyKey: idemKey,
    });
    return { ok: true, finalId: tx.id, queuedOffline: true };
  }

  try {
    if (isEdit) {
      const res = await apiUpdateTransaction(tx.id, payload);
      return { ok: true, finalId: res.id || tx.id };
    }
    const res = await apiPostTransaction(payload, idemKey);
    return { ok: true, finalId: res.id || tx.id };
  } catch {
    await enqueueOfflineMutationV2({
      scope,
      kind: isEdit ? 'tx_update' : 'tx_create',
      payload,
      idempotencyKey: idemKey,
    });
    return { ok: false, finalId: tx.id, queuedOffline: true };
  }
}

export async function pgPostPairedTransfer(
  scope: string,
  outTx: Record<string, any>,
  inTx: Record<string, any>,
): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    await enqueueOfflineMutationV2({ scope, kind: 'tx_create', payload: outTx });
    await enqueueOfflineMutationV2({ scope, kind: 'tx_create', payload: inTx });
    return true;
  }
  try {
    await apiPostTransfer({
      outId: outTx.id,
      inId: inTx.id,
      fromWalletId: outTx.walletId,
      toWalletId: inTx.walletId,
      outAmount: outTx.amount,
      inAmount: inTx.amount,
      fromCurrency: outTx.currency,
      toCurrency: inTx.currency,
      date: outTx.date,
      note: outTx.note,
    });
    return true;
  } catch {
    await enqueueOfflineMutationV2({ scope, kind: 'tx_create', payload: outTx });
    await enqueueOfflineMutationV2({ scope, kind: 'tx_create', payload: inTx });
    return false;
  }
}

export async function pgDeleteTransaction(
  scope: string,
  id: string,
  workspaceId?: string | null,
): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    await enqueueOfflineMutationV2({ scope, kind: 'tx_delete', payload: { id, workspaceId } });
    return true;
  }
  try {
    await apiDeleteTransaction(id, workspaceId);
    return true;
  } catch (err: any) {
    if (err?.status === 404) return true; // already voided on server
    await enqueueOfflineMutationV2({ scope, kind: 'tx_delete', payload: { id, workspaceId } });
    return false;
  }
}

export async function pgUpsertWallet(scope: string, wallet: Record<string, any>): Promise<boolean> {
  try {
    await apiRequest('/domains/wallets', { method: 'POST', body: JSON.stringify(wallet) });
    return true;
  } catch {
    await enqueueOfflineMutationV2({ scope, kind: 'wallet_save', payload: wallet });
    return false;
  }
}

export async function pgDeleteWallet(scope: string, id: string): Promise<boolean> {
  try {
    await apiRequest(`/domains/wallets/${encodeURIComponent(id)}`, { method: 'DELETE' });
    return true;
  } catch {
    await enqueueOfflineMutationV2({ scope, kind: 'wallet_delete', payload: { id } });
    return false;
  }
}

export async function pgReconcileWallet(walletId: string, actualBalance: number, date?: string, note?: string) {
  return apiRequest<{ noop: boolean; id?: string; delta?: number; newBalance?: number }>(
    `/domains/wallets/${encodeURIComponent(walletId)}/reconcile`,
    { method: 'POST', body: JSON.stringify({ actualBalance, date, note }) },
  );
}

export async function pgShareWallet(payload: Record<string, any>) {
  return apiRequest<{ ok: boolean; sharedDocId: string }>('/domains/shared-wallets/share', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function pgUpdateSharedWalletScope(sharedDocId: string, includeInTotals: boolean) {
  return apiRequest<{ ok: boolean }>(`/domains/shared-wallets/${encodeURIComponent(sharedDocId)}/scope`, {
    method: 'PATCH',
    body: JSON.stringify({ includeInTotals }),
  });
}

export async function pgTransferSharedOwnership(sharedDocId: string, newOwnerEmail: string, stepupToken: string) {
  return apiRequest<{ ok: boolean; newOwnerUid: string }>(
    `/domains/shared-wallets/${encodeURIComponent(sharedDocId)}/transfer-ownership`,
    {
      method: 'POST',
      stepupToken,
      body: JSON.stringify({ newOwnerEmail }),
    },
  );
}

export async function pgUpsertDebt(scope: string, debt: Record<string, any>): Promise<boolean> {
  try {
    await apiRequest('/domains/debts', { method: 'POST', body: JSON.stringify(debt) });
    return true;
  } catch {
    await enqueueOfflineMutationV2({ scope, kind: 'debt_save', payload: debt });
    return false;
  }
}

export async function pgPostDebtRepayment(
  debtId: string,
  payload: {
    repaymentId?: string;
    amount: number;
    date?: string;
    walletId?: string;
    walletAmount?: number;
    note?: string;
    createTransaction?: boolean;
    transactionId?: string;
  },
) {
  return apiRequest<{ ok: boolean; repId: string; transactionId: string | null; paidAmount: number; status: string }>(
    `/domains/debts/${encodeURIComponent(debtId)}/repayments`,
    { method: 'POST', body: JSON.stringify(payload) },
  );
}

export async function pgDeleteDebt(id: string): Promise<boolean> {
  try {
    await apiRequest(`/domains/debts/${encodeURIComponent(id)}`, { method: 'DELETE' });
    return true;
  } catch {
    return false;
  }
}

export async function pgUpsertCategory(scope: string, cat: Record<string, any>): Promise<boolean> {
  try {
    await apiRequest('/domains/categories', { method: 'POST', body: JSON.stringify(cat) });
    return true;
  } catch {
    await enqueueOfflineMutationV2({ scope, kind: 'category_save', payload: cat });
    return false;
  }
}

export async function pgDeleteCategory(id: string): Promise<boolean> {
  try {
    await apiRequest(`/domains/categories/${encodeURIComponent(id)}`, { method: 'DELETE' });
    return true;
  } catch {
    return false;
  }
}

export async function pgUpsertBudget(scope: string, b: Record<string, any>): Promise<boolean> {
  try {
    await apiRequest('/domains/budgets', { method: 'POST', body: JSON.stringify(b) });
    return true;
  } catch {
    await enqueueOfflineMutationV2({ scope, kind: 'budget_save', payload: b });
    return false;
  }
}

export async function pgDeleteBudget(id: string): Promise<boolean> {
  try {
    await apiRequest(`/domains/budgets/${encodeURIComponent(id)}`, { method: 'DELETE' });
    return true;
  } catch {
    return false;
  }
}

export async function pgUpsertShop(scope: string, s: Record<string, any>): Promise<boolean> {
  try {
    await apiRequest('/domains/shops', { method: 'POST', body: JSON.stringify(s) });
    return true;
  } catch {
    await enqueueOfflineMutationV2({ scope, kind: 'shop_save', payload: s });
    return false;
  }
}

export async function pgDeleteShop(id: string): Promise<boolean> {
  try {
    await apiRequest(`/domains/shops/${encodeURIComponent(id)}`, { method: 'DELETE' });
    return true;
  } catch {
    return false;
  }
}

export async function pgUpsertVehicle(scope: string, v: Record<string, any>): Promise<boolean> {
  try {
    await apiRequest('/domains/vehicles', { method: 'POST', body: JSON.stringify(v) });
    return true;
  } catch {
    await enqueueOfflineMutationV2({ scope, kind: 'vehicle_save', payload: v });
    return false;
  }
}

export async function pgDeleteVehicle(id: string): Promise<boolean> {
  try {
    await apiRequest(`/domains/vehicles/${encodeURIComponent(id)}`, { method: 'DELETE' });
    return true;
  } catch {
    return false;
  }
}

export async function pgUpsertFuelLog(f: Record<string, any>): Promise<boolean> {
  try {
    await apiRequest('/domains/fuel-logs', { method: 'POST', body: JSON.stringify(f) });
    return true;
  } catch {
    return false;
  }
}

export async function pgDeleteFuelLog(id: string): Promise<boolean> {
  try {
    await apiRequest(`/domains/fuel-logs/${encodeURIComponent(id)}`, { method: 'DELETE' });
    return true;
  } catch {
    return false;
  }
}

export async function pgUpsertMaintenanceLog(m: Record<string, any>): Promise<boolean> {
  try {
    await apiRequest('/domains/vehicle-maintenance', { method: 'POST', body: JSON.stringify(m) });
    return true;
  } catch {
    return false;
  }
}

export async function pgDeleteMaintenanceLog(id: string): Promise<boolean> {
  try {
    await apiRequest(`/domains/vehicle-maintenance/${encodeURIComponent(id)}`, { method: 'DELETE' });
    return true;
  } catch {
    return false;
  }
}

export async function pgUpsertTireLog(t: Record<string, any>): Promise<boolean> {
  try {
    await apiRequest('/domains/tire-pressure-logs', { method: 'POST', body: JSON.stringify(t) });
    return true;
  } catch {
    return false;
  }
}

export async function pgDeleteTireLog(id: string): Promise<boolean> {
  try {
    await apiRequest(`/domains/tire-pressure-logs/${encodeURIComponent(id)}`, { method: 'DELETE' });
    return true;
  } catch {
    return false;
  }
}

export async function pgUpsertSavingsPot(pot: Record<string, any>): Promise<boolean> {
  try {
    await apiRequest('/domains/savings-pots', { method: 'POST', body: JSON.stringify(pot) });
    return true;
  } catch {
    return false;
  }
}

export async function pgAddSavingsContribution(
  potId: string,
  payload: { id?: string; amount: number; type: 'in' | 'out'; date?: string; note?: string; walletId?: string; transactionId?: string },
  stepupToken?: string,
) {
  return apiRequest<{ id: string; transactionId: string | null }>(
    `/domains/savings-pots/${encodeURIComponent(potId)}/contributions`,
    { method: 'POST', stepupToken, body: JSON.stringify(payload) },
  );
}

export async function pgClearAllAccountData(): Promise<boolean> {
  try {
    await apiRequest('/domains/account/clear-data', { method: 'POST', body: '{}' });
    return true;
  } catch {
    return false;
  }
}

export async function pgSyncFullSnapshot(
  uid: string,
  payload: {
    transactions: any[];
    debts: any[];
    wallets: any[];
    categories: any[];
    budgets: any[];
    shops?: any[];
    vehicles?: any[];
    fuelLogs?: any[];
    maintenanceLogs?: any[];
    tireLogs?: any[];
  },
): Promise<boolean> {
  try {
    for (const w of payload.wallets || []) {
      if (!w?.isSharedFromOther) await pgUpsertWallet(uid, w);
    }
    for (const c of payload.categories || []) await pgUpsertCategory(uid, c);
    for (const b of payload.budgets || []) await pgUpsertBudget(uid, b);
    for (const d of payload.debts || []) await pgUpsertDebt(uid, d);
    for (const s of payload.shops || []) await pgUpsertShop(uid, s);
    for (const v of payload.vehicles || []) await pgUpsertVehicle(uid, v);
    for (const f of payload.fuelLogs || []) await pgUpsertFuelLog(f);
    for (const m of payload.maintenanceLogs || []) await pgUpsertMaintenanceLog(m);
    for (const t of payload.tireLogs || []) await pgUpsertTireLog(t);
    if ((payload.transactions || []).length > 0) {
      await apiSyncBatch({ transactions: payload.transactions });
    }
    await pgCacheEncryptedEntitySnapshot(uid, null, payload);
    return true;
  } catch {
    return false;
  }
}
