// [v7.6.67 top-up] Past-month card figures: monthBalance must
// subtract every LATER month's net, not just the scoped month's.
// REGRESSION: the first v7.6.67 formula computed
//   opening = today's balance − scopedNet
// so closing ALWAYS equalled today's balance and a past month's
// opening was off by every later month's net (October showed
// opening 0.88 သိန်း instead of the true 1.00 သိန်း once December
// transactions existed). The fixed formula is
//   opening = today's balance − (scopedNet + laterNet)
//   closing = opening + scopedNet
// where laterNet sums the same wallet-matched, non-transfer
// transactions dated after the scoped month. Transactions dated
// BEFORE the scoped month enter neither sum (already reflected
// in the starting balance); the current month is unchanged
// (laterNet = 0 there).
//
// TransactionsView calls computeMonthBalance, so these assertions
// run the same function the Records card uses. Values that differ
// under the old formula (opening 70,000 / closing 100,000 for
// October) must stay rejected.
import { describe, it, expect } from 'vitest';
import { buildWalletMap } from '../walletBalance';
import { computeMonthBalance } from '../monthBalance';
import type { Transaction, Wallet } from '../../types';

const CASH: Wallet = {
  id: 'cash',
  name: 'ငွေသား (လက်ဝယ်)',
  nameEn: 'Cash',
  balance: 100000,
  color: '#16a34a',
  icon: 'wallet',
  currency: 'MMK',
};
const SSMT: Wallet = {
  id: 'ssmt',
  name: 'SSMT',
  nameEn: 'SSMT',
  balance: 50000,
  color: '#2563eb',
  icon: 'wallet',
  currency: 'MMK',
};

function tx(
  id: string,
  date: string,
  type: Transaction['type'],
  amount: number,
  walletId = 'cash',
  extra: Partial<Transaction> = {},
): Transaction {
  return {
    id,
    type,
    amount,
    category: 'misc',
    walletId,
    date,
    createdAt: 0,
    ...extra,
  };
}

// One wallet's true ledger: start 65,000 → Oct +30,000 → 95,000
// → Nov +10,000 → 105,000 → Dec −5,000 → 100,000 (today).
const TRANSACTIONS: Transaction[] = [
  tx('t-sep', '2026-09-10', 'expense', 30000), // before: neither sum
  tx('t-oct-in', '2026-10-05', 'income', 50000),
  tx('t-oct-out', '2026-10-20', 'expense', 20000),
  tx('t-oct-tf', '2026-10-10', 'income', 999999, 'cash', {
    isTransfer: true,
  }), // transfer: excluded
  tx('t-oct-other', '2026-10-15', 'expense', 777, 'ssmt'), // other wallet: excluded
  tx('t-nodate', '', 'income', 888888), // no date: excluded
  tx('t-nov-in', '2026-11-03', 'income', 10000),
  tx('t-dec-out', '2026-12-01', 'expense', 5000),
];

describe('monthBalance past-month opening/closing (v7.6.67 top-up)', () => {
  it('scoped October shows the true 1-Oct opening and 31-Oct closing', () => {
    const wallets = [CASH, SSMT];
    const result = computeMonthBalance(
      [CASH],
      wallets,
      buildWalletMap(wallets),
      TRANSACTIONS,
      '2026-10',
    );
    expect(result).toEqual({
      opening: 65000,
      inflow: 50000,
      outflow: 20000,
      net: 30000,
      closing: 95000,
    });
    // The old formula gave opening 70,000 / closing 100,000 here:
    // these values must differ from it.
    expect(result.opening).not.toBe(70000);
    expect(result.closing).not.toBe(100000);
  });

  it('scoped November chains from the October closing', () => {
    const wallets = [CASH, SSMT];
    const result = computeMonthBalance(
      [CASH],
      wallets,
      buildWalletMap(wallets),
      TRANSACTIONS,
      '2026-11',
    );
    expect(result).toEqual({
      opening: 95000,
      inflow: 10000,
      outflow: 0,
      net: 10000,
      closing: 105000,
    });
  });

  it('the current-month (December) case is unchanged by the fix', () => {
    const wallets = [CASH, SSMT];
    const result = computeMonthBalance(
      [CASH],
      wallets,
      buildWalletMap(wallets),
      TRANSACTIONS,
      '2026-12',
    );
    // No later months: laterNet = 0, so this equals the old
    // formula's result exactly.
    expect(result).toEqual({
      opening: 105000,
      inflow: 0,
      outflow: 5000,
      net: -5000,
      closing: 100000,
    });
  });

  it('a scoped month after the latest transaction shows the current balance', () => {
    const wallets = [CASH, SSMT];
    const result = computeMonthBalance(
      [CASH],
      wallets,
      buildWalletMap(wallets),
      TRANSACTIONS,
      '2027-01',
    );
    expect(result).toEqual({
      opening: 100000,
      inflow: 0,
      outflow: 0,
      net: 0,
      closing: 100000,
    });
  });
});
