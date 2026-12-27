import type { Transaction, Wallet } from '../types';
import { convertToMMK } from './currency';
import { isReconcileTransaction } from './financialHealth';
import { fromMinorUnits, toMinorUnits } from './moneyMinor';
import { convertTxToMMK, isTransferTransaction, isWalletMatch } from './walletBalance';

export interface MonthBalance {
  opening: number;
  inflow: number;
  outflow: number;
  net: number;
  closing: number;
}

/**
 * Month card figures for the Records view.
 *
 * A wallet's stored balance is today's balance, so a past month's
 * opening subtracts both that month's net and every later month's
 * net. Transfers and reconcile lines are excluded, matching
 * calculateWalletLiveBalance. Sums use integer minor units so a
 * sequence of decimal amounts cannot drift.
 */
export function computeMonthBalance(
  scopeWallets: Wallet[],
  wallets: Wallet[],
  walletMap: Map<string, Wallet>,
  transactions: Transaction[],
  balanceMonthPrefix: string,
): MonthBalance {
  let openingMinor = 0;
  let inflowMinor = 0;
  let outflowMinor = 0;

  for (const w of scopeWallets) {
    let wIn = 0;
    let wOut = 0;
    let laterIn = 0;
    let laterOut = 0;
    for (const t of transactions) {
      if (!t.date) continue;
      if (!isWalletMatch(w, t.walletId)) continue;
      if (isTransferTransaction(t)) continue;
      if (isReconcileTransaction(t)) continue;
      const amt = toMinorUnits(convertTxToMMK(walletMap, wallets, t));
      if (t.date.slice(0, 7) > balanceMonthPrefix) {
        if (t.type === 'income') laterIn += amt;
        else if (t.type === 'expense') laterOut += amt;
      } else if (t.date.startsWith(balanceMonthPrefix)) {
        if (t.type === 'income') wIn += amt;
        else if (t.type === 'expense') wOut += amt;
      }
    }
    const scopedNet = wIn - wOut;
    const laterNet = laterIn - laterOut;
    const balanceMinor = toMinorUnits(convertToMMK(Number(w.balance) || 0, w.currency, w.exchangeRate));
    openingMinor += balanceMinor - (scopedNet + laterNet);
    inflowMinor += wIn;
    outflowMinor += wOut;
  }

  const netMinor = inflowMinor - outflowMinor;
  return {
    opening: fromMinorUnits(openingMinor),
    inflow: fromMinorUnits(inflowMinor),
    outflow: fromMinorUnits(outflowMinor),
    net: fromMinorUnits(netMinor),
    closing: fromMinorUnits(openingMinor + netMinor),
  };
}
