import { describe, expect, it } from 'vitest';
import type { Transaction } from '../../types';
import { canDuplicateTransaction } from '../transactionDuplicate';

const tx = (overrides: Partial<Transaction> = {}): Transaction => ({
  id: 'tx-duplicate',
  type: 'expense',
  amount: 1000,
  category: 'cat_food',
  walletId: 'cash',
  date: '2026-12-12',
  createdAt: 1,
  ...overrides,
});

describe('transaction duplication eligibility', () => {
  it('allows ordinary income and expense records', () => {
    expect(canDuplicateTransaction(tx())).toBe(true);
    expect(canDuplicateTransaction(tx({ type: 'income' }))).toBe(true);
  });

  it.each([
    { isTransfer: true },
    { transferType: 'transfer_out' as const },
    { transferPairId: 'paired' },
    { transferToWalletId: 'wallet-2' },
    { category: 'cat_transfer' },
    { subCategoryId: 'sub_tf_out' },
    { savingsPotId: 'pot-1' },
    { isFuelLog: true },
    { isMaintenanceLog: true },
    { category: 'cat_vehicle' },
    { subCategoryId: 'sub_veh_fuel' },
  ])('blocks linked/special record $category $subCategoryId', (override) => {
    expect(canDuplicateTransaction(tx(override))).toBe(false);
  });

  it('blocks records joined to a vehicle log even when legacy flags are missing', () => {
    expect(canDuplicateTransaction(tx(), true)).toBe(false);
  });
});
