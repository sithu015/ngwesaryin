import type { Debt, Transaction } from '../types';

/** Link legacy repayments that predate transactionId to the matching ledger row. */
export function linkLegacyDebtRepayments(
  debts: Debt[],
  transactions: Transaction[],
): { debts: Debt[]; changed: boolean } {
  let changed = false;
  const updatedDebts = debts.map((d) => {
    if (!d.repayments || d.repayments.length === 0) return d;
    const isReceivable = d.type === 'receivable';
    const expectedType = isReceivable ? 'income' : 'expense';
    const expectedCat = isReceivable ? 'cat_debt_repayment' : 'cat_debt_payment';
    let debtChanged = false;

    const updatedRepayments = d.repayments.map((r) => {
      if (r.transactionId) return r;
      const matched = transactions.find(
        (t) =>
          t.type === expectedType &&
          t.category === expectedCat &&
          t.amount === r.amount &&
          t.date === r.date &&
          t.walletId === r.walletId &&
          (t.note || '').includes(d.personName),
      );
      if (matched) {
        debtChanged = true;
        return { ...r, transactionId: matched.id };
      }
      return r;
    });

    if (debtChanged) {
      changed = true;
      return { ...d, repayments: updatedRepayments };
    }
    return d;
  });

  return { debts: updatedDebts, changed };
}
