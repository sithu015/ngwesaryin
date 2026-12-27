import { describe, expect, it } from 'vitest';
import { buildWalletMap, calculateWalletLiveBalance } from '../walletBalance';
import { computeMonthBalance } from '../monthBalance';
import { addAmounts, fromMinorUnits, sumAmounts, toMinorUnits } from '../moneyMinor';
import type { Transaction, Wallet } from '../../types';

function wallet(overrides: Partial<Wallet> = {}): Wallet {
  return {
    id: 'cash',
    name: 'Cash',
    nameEn: 'Cash',
    balance: 0,
    initialBalance: 0,
    color: '#000',
    icon: 'Wallet',
    currency: 'MMK',
    ...overrides,
  } as Wallet;
}

function tx(overrides: Partial<Transaction>): Transaction {
  return {
    id: 'tx',
    type: 'income',
    amount: 0,
    category: 'cat_salary',
    date: '2026-10-01',
    walletId: 'cash',
    createdAt: 0,
    ...overrides,
  } as Transaction;
}

describe('integer minor-unit money math', () => {
  it('shows the IEEE-754 drift that Number addition produces', () => {
    expect(0.1 + 0.2).not.toBe(0.3);
  });

  it('sums 0.1 and 0.2 to exactly 0.3 at the NUMERIC(19,4) scale', () => {
    expect(sumAmounts([0.1, 0.2])).toBe(0.3);
    expect(addAmounts(0.1, 0.2)).toBe(0.3);
    expect(toMinorUnits(0.1) + toMinorUnits(0.2)).toBe(3000);
    expect(fromMinorUnits(3000)).toBe(0.3);
  });

  it('wallet live balance of two fractional incomes is exactly 0.3', () => {
    const w = wallet({ initialBalance: 0 });
    const balance = calculateWalletLiveBalance(w, [
      tx({ id: 'a', amount: 0.1, type: 'income' }),
      tx({ id: 'b', amount: 0.2, type: 'income' }),
    ]);
    expect(balance).toBe(0.3);
    expect(balance).not.toBe(0.1 + 0.2);
  });

  it('month totals of fractional amounts stay exact', () => {
    const cash = wallet({ balance: 0.3, initialBalance: 0 });
    const wallets = [cash];
    const result = computeMonthBalance(
      [cash],
      wallets,
      buildWalletMap(wallets),
      [
        tx({ id: 'a', date: '2026-10-02', amount: 0.1, type: 'income' }),
        tx({ id: 'b', date: '2026-10-03', amount: 0.2, type: 'income' }),
      ],
      '2026-10',
    );
    expect(result.inflow).toBe(0.3);
    expect(result.net).toBe(0.3);
    expect(result.closing).toBe(0.3);
    expect(result.opening).toBe(0);
  });

  it('a past month still subtracts later-month fractional nets', () => {
    const cash = wallet({ balance: 0.3 });
    const wallets = [cash];
    const result = computeMonthBalance(
      [cash],
      wallets,
      buildWalletMap(wallets),
      [
        tx({ id: 'oct', date: '2026-10-02', amount: 0.1, type: 'income' }),
        tx({ id: 'nov', date: '2026-11-02', amount: 0.2, type: 'income' }),
      ],
      '2026-10',
    );
    expect(result.opening).toBe(0);
    expect(result.inflow).toBe(0.1);
    expect(result.closing).toBe(0.1);
  });

  it('reconcile lines do not change the month card', () => {
    const cash = wallet({ balance: 1000 });
    const wallets = [cash];
    const result = computeMonthBalance(
      [cash],
      wallets,
      buildWalletMap(wallets),
      [
        tx({ id: 'in', date: '2026-10-02', amount: 1000, type: 'income' }),
        tx({ id: 'rec', date: '2026-10-03', amount: 50, type: 'expense', category: 'cat_reconcile' }),
      ],
      '2026-10',
    );
    expect(result).toEqual({ opening: 0, inflow: 1000, outflow: 0, net: 1000, closing: 1000 });
  });
});
