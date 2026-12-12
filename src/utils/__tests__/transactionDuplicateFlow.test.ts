import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const DASHBOARD_SRC = read('../../components/Dashboard.tsx');
const DETAIL_SRC = read('../../components/TransactionDetailModal.tsx');
const MODAL_SRC = read('../../components/TransactionModal.tsx');
const APP_SRC = read('../../App.tsx');
const HANDLERS_SRC = read('../../hooks/useTransactionHandlers.ts');

describe('recent transaction duplicate flow', () => {
  it('shows five latest scoped transactions on Dashboard with one-tap duplicate actions', () => {
    expect(DASHBOARD_SRC).toContain('.slice(0, 5)');
    expect(DASHBOARD_SRC).toContain('onOpenTransaction?.(transaction)');
    expect(DASHBOARD_SRC).toContain('onDuplicateTransaction(transaction)');
  });

  it('offers duplicate in the read-only detail view only for eligible standalone records', () => {
    expect(DETAIL_SRC).toContain('canDuplicateTransaction(tx, !!fuelLog || !!maintenanceLog)');
    expect(DETAIL_SRC).toContain("pick('ထပ်မံမှတ်တမ်းတင်မည်', 'Duplicate', lang)");
  });

  it('opens a create form with today’s date and preserves create rather than edit behavior', () => {
    expect(MODAL_SRC).toContain('duplicateTransaction?: Transaction;');
    expect(MODAL_SRC).toContain('setDate(getLocalDateString());');
    expect(MODAL_SRC).toContain('const isEditing = Boolean(editTransaction);');
    expect(APP_SRC).toContain('duplicateTransaction={duplicatingTransaction || undefined}');
    expect(HANDLERS_SRC).toContain('setDuplicatingTransaction(duplicateTransaction || null)');
    expect(HANDLERS_SRC).toContain('setEditingTransaction(null)');
  });
});
