// [v7.6.64 repair] Bulk delete must not resurrect: each deletion
// applies to the CURRENT list. The pure next-state helper is
// tested by simulating the bulk loop (delete A, then B, from
// [A, B, C] over the threaded result); the hook/view wiring is
// asserted on the real sources (no test renderer in this repo —
// vitest node env — per the repo pattern). NO path comparisons
// in this file.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { nextTransactionsAfterDelete, removeDeletedIds } from '../transactionDelete';
import type { Transaction } from '../../types';

const tx = (id: string, pairId?: string): Transaction =>
  ({
    id,
    type: 'expense',
    amount: 1000,
    category: 'food',
    walletId: 'w1',
    date: '2026-11-20',
    createdAt: 0,
    ...(pairId ? { transferPairId: pairId } : {}),
  }) as Transaction;

const HOOK_SRC = readFileSync(
  new URL('../../hooks/useTransactionHandlers.ts', import.meta.url),
  'utf8',
);
const VIEW_SRC = readFileSync(
  new URL('../../components/TransactionsView.tsx', import.meta.url),
  'utf8',
);
const APP_SRC = readFileSync(new URL('../../App.tsx', import.meta.url), 'utf8');

describe('nextTransactionsAfterDelete', () => {
  it('deleting two ids from a 3-item state leaves exactly the third', () => {
    const start = [tx('A'), tx('B'), tx('C')];
    // The bulk loop threads the CURRENT list: each step's input is
    // the previous step's output. The old code recomputed from
    // `start` every time, so A resurrected.
    const afterFirst = nextTransactionsAfterDelete(start, 'A');
    expect(afterFirst.map((t) => t.id)).toEqual(['B', 'C']);
    const afterSecond = nextTransactionsAfterDelete(afterFirst, 'B');
    expect(afterSecond.map((t) => t.id)).toEqual(['C']);
    // And the stale-closure shape fails the same assertion: both
    // steps computed from `start` leave B behind.
    const staleSecond = nextTransactionsAfterDelete(start, 'B');
    expect(staleSecond.map((t) => t.id)).toEqual(['A', 'C']);
  });

  it('removes a paired transfer leg in the same step', () => {
    const start = [tx('out', 'in'), tx('in', 'out'), tx('C')];
    expect(nextTransactionsAfterDelete(start, 'out').map((t) => t.id)).toEqual(['C']);
  });

  it('leaves the list unchanged for an unknown id', () => {
    const start = [tx('A'), tx('B')];
    expect(nextTransactionsAfterDelete(start, 'zzz')).toEqual(start);
  });
});

describe('removeDeletedIds', () => {
  it('merges one batch into the latest list while preserving concurrent additions', () => {
    const latest = [tx('A'), tx('B'), tx('new')];
    expect(removeDeletedIds(latest, new Set(['A', 'B'])).map((item) => item.id)).toEqual(['new']);
  });

  it('does not remove records outside this batch even if another batch is deleting them', () => {
    const latest = [tx('A'), tx('B'), tx('C')];
    expect(removeDeletedIds(latest, new Set(['A'])).map((item) => item.id)).toEqual(['B', 'C']);
  });
});

describe('bulk delete wiring', () => {
  it('the hook threads the current lists through the bulk loop', () => {
    expect(HOOK_SRC).toContain('handleBulkDeleteTransactions');
    expect(HOOK_SRC).toContain('deleteOneTransaction(id, txs, fuels, maints, tires, { suppressToast: bulk })');
    expect(HOOK_SRC).toContain('txs = res.transactions;');
    expect(HOOK_SRC).toContain('nextTransactionsAfterDelete(txList, id)');
    expect(HOOK_SRC).toContain('scheduleDeleteBatch(ids, true)');
    expect(HOOK_SRC).toContain('showUndoToast(message, cancelDelete, 5800)');
    expect(HOOK_SRC).toContain('}, 6000);');
  });

  it('single delete keeps every side effect in the shared core', () => {
    expect(HOOK_SRC).toContain('markTxDeleted(id)');
    expect(HOOK_SRC).toContain('markTxDeleted(pairId)');
    expect(HOOK_SRC).toContain('markVehicleLogDeleted');
    expect(HOOK_SRC).toContain('deleteDocChecked');
    expect(HOOK_SRC).toContain('handleDeleteTransaction');
    expect(HOOK_SRC).toContain('safeSetItem(\'ngwe_transactions\'');
  });

  it('TransactionsView prefers the bulk handler, App passes it', () => {
    expect(VIEW_SRC).toContain('onBulkDeleteTransactions');
    expect(VIEW_SRC).toContain('await onBulkDeleteTransactions(ids);');
    expect(APP_SRC).toContain('handleBulkDeleteTransactions');
    expect(APP_SRC).toContain('onBulkDeleteTransactions={handleBulkDeleteTransactions}');
    // The only other handleDeleteTransaction consumer keeps the
    // single-delete prop (no bulk path, no closure dependence).
    expect(APP_SRC).toContain('onDeleteTransaction={handleDeleteTransaction}');
  });
});
