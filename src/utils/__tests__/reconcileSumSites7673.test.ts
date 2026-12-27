// [v7.6.73] The 36 sum sites: every total excludes cat_reconcile
// lines while the lists keep them visible. Behaviour via the real
// exported helpers where they exist; source pins elsewhere (no
// test renderer in this repo; vitest node env). Fixture set: one
// surplus reconcile, one deficit reconcile, one ordinary income,
// one ordinary expense, one transfer, one non-reconcile record
// carrying a cat_reconcile split slice (stays countable — tx-level
// exclusion only). Count semantics: counts = record-existence,
// except statistic denominators (S-24), which exclude with the
// amounts. Sources are read via new URL(..., import.meta.url): NO
// path comparisons, so no Windows separator risk.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { computeMlCategoryTotals } from '../../components/MlReportBlock';
import { buildStatementData } from '../statementData';
import { getAnomalyAlerts } from '../anomalyAlerts';
import type { Category, Transaction, Wallet } from '../../types';
import { buildWalletMap } from '../walletBalance';
import { computeMonthBalance } from '../monthBalance';

function src(rel: string): string {
  return readFileSync(new URL(rel, import.meta.url), 'utf8');
}

function countOccurrences(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

function tx(over: Partial<Transaction> & { id: string }): Transaction {
  return {
    type: 'expense',
    amount: 0,
    category: 'cat_food',
    walletId: 'w1',
    date: '2026-12-01',
    createdAt: 1,
    ...over,
  } as Transaction;
}

function cat(over: Partial<Category> & { id: string }): Category {
  return { name: over.id, nameEn: over.id, type: 'expense', ...over } as Category;
}

const FIXTURE: Transaction[] = [
  tx({ id: 'ord-in', type: 'income', amount: 100000, category: 'cat_salary' }),
  tx({ id: 'ord-ex', type: 'expense', amount: 60000, category: 'cat_food' }),
  tx({ id: 'rec-surplus', type: 'income', amount: 50000, category: 'cat_reconcile' }),
  tx({ id: 'rec-deficit', type: 'expense', amount: 20000, category: 'cat_reconcile' }),
  tx({ id: 'transfer', type: 'expense', amount: 30000, category: 'cat_transfer', isTransfer: true, transferType: 'transfer_out', transferToWalletId: 'w2' }),
  tx({
    id: 'slice-carrier',
    type: 'expense',
    amount: 40000,
    category: 'cat_food',
    splits: [
      { categoryId: 'cat_food', amount: 25000 },
      { categoryId: 'cat_reconcile', amount: 15000 },
    ] as never,
  }),
];

describe('S-18 computeMlCategoryTotals (v7.6.73)', () => {
  it('excludes both reconcile lines but keeps the slice-carrying record countable', () => {
    const catMap = new Map<string, Category>([
      ['cat_salary', cat({ id: 'cat_salary', type: 'income' })],
      ['cat_food', cat({ id: 'cat_food' })],
      ['cat_reconcile', cat({ id: 'cat_reconcile' })],
    ]);
    const { income, expense } = computeMlCategoryTotals(FIXTURE, catMap, (t, amount) => amount ?? t.amount);
    expect(income).toEqual([['cat_salary', 100000]]);
    expect(expense).toEqual([
      ['cat_food', 85000],
      ['cat_reconcile', 15000],
    ]);
  });
});

describe('S-33 buildStatementData (v7.6.73)', () => {
  it('excludes both reconcile lines from income/expense but carries them flagged in details', () => {
    const data = buildStatementData({
      transactions: FIXTURE,
      categories: [cat({ id: 'cat_salary', type: 'income' }), cat({ id: 'cat_food' }), cat({ id: 'cat_reconcile' })],
      convertAmount: (_t, amt) => amt,
      start: null,
      end: null,
      lang: 'en',
    });
    expect(data.income).toBe(100000);
    expect(data.expense).toBe(100000);
    expect(data.balance).toBe(0);
    expect(data.details).toHaveLength(5);
    const recRows = data.details.filter((r) => r.isReconcile);
    expect(recRows.map((r) => r.id).sort()).toEqual(['rec-deficit', 'rec-surplus']);
    expect(data.details.filter((r) => !r.isReconcile)).toHaveLength(3);
    const catRec = data.categories.find((c) => c.categoryId === 'cat_reconcile');
    expect(catRec?.total).toBe(15000);
    const catFood = data.categories.find((c) => c.categoryId === 'cat_food');
    expect(catFood?.total).toBe(85000);
    const mainNet = data.details
      .filter((r) => !r.isReconcile)
      .reduce((s, r) => s + (r.type === 'income' ? r.amount : -r.amount), 0);
    expect(mainNet).toBe(data.balance);
    const recNet = recRows.reduce((s, r) => s + (r.type === 'income' ? r.amount : -r.amount), 0);
    expect(recNet).toBe(30000);
  });
});

describe('S-35 getAnomalyAlerts (v7.6.73)', () => {
  it('never raises an anomaly for a huge reconcile correction', () => {
    const alerts = getAnomalyAlerts(
      [tx({ id: 'rec', type: 'expense', amount: 9000000, category: 'cat_reconcile', date: '2026-12-01' })],
      '2026-12-02',
    );
    expect(alerts).toEqual([]);
  });

  it('still raises an anomaly for the same amount as an ordinary expense', () => {
    const alerts = getAnomalyAlerts(
      [tx({ id: 'ord', type: 'expense', amount: 9000000, category: 'cat_food', date: '2026-12-01' })],
      '2026-12-02',
    );
    expect(alerts.map((a) => a.categoryId)).toEqual(['cat_food']);
  });
});

describe('sum-site source pins (v7.6.73)', () => {
  it('Dashboard S-03/S-04 gate both totals; S-05 stays indirect', () => {
    const s = src('../../components/Dashboard.tsx');
    expect(countOccurrences(s, 'if (isReconcileTransaction(t)) return false;')).toBe(2);
    const totalWalletIdx = s.indexOf('const totalWalletBalance = scopedWallets.reduce(');
    const totalWalletSlice = s.slice(totalWalletIdx, totalWalletIdx + 200);
    expect(totalWalletSlice).not.toContain('isReconcileTransaction');
  });

  it('SmartCalendar S-06 keeps the count, S-07/S-07b agree', () => {
    const s = src('../../components/SmartCalendarCard.tsx');
    expect(s).toContain('const isRec = isReconcileTransaction(t);');
    expect(s).toContain('if (!isRec) {');
    expect(s).toContain('existing.count += 1;');
    expect(s).toContain('if (isReconcileTransaction(t)) return; // [v7.6.73] Visible but never counted; the list above keeps the line.');
    expect(s).toContain('if (isReconcileTransaction(t)) return; // [v7.6.73] Same exclusion as selectedDaySummary');
  });

  it('DailySpending S-08, TransactionsView S-09/S-10, RecordsCalendar S-11', () => {
    expect(src('../../components/DailySpendingLimitCard.tsx')).toContain(
      ".filter((t) => t.type === 'expense' && !isTransferTransaction(t) && !isReconcileTransaction(t) && t.date === todayStr)",
    );
    const tv = src('../../components/TransactionsView.tsx');
    expect(tv).toContain('if (!isReconcileTransaction(t) && (!isTransferTransaction(t) || isSingleWalletFilter)) {');
    const reconcileWallet = {
      id: 'cash',
      name: 'Cash',
      nameEn: 'Cash',
      balance: 1000,
      color: '#000',
      icon: 'Wallet',
      currency: 'MMK',
    } as Wallet;
    const month = computeMonthBalance(
      [reconcileWallet],
      [reconcileWallet],
      buildWalletMap([reconcileWallet]),
      [
        {
          id: 'in',
          type: 'income',
          amount: 1000,
          category: 'salary',
          date: '2026-10-02',
          walletId: 'cash',
        } as Transaction,
        {
          id: 'rec',
          type: 'expense',
          amount: 50,
          category: 'cat_reconcile',
          date: '2026-10-03',
          walletId: 'cash',
        } as Transaction,
      ],
      '2026-10',
    );
    expect(month.outflow).toBe(0);
    expect(month.closing).toBe(1000);
    expect(tv).toContain('!!t.source ||');
    expect(tv).toContain('· {t.source}');
    const rc = src('../../components/RecordsCalendar.tsx');
    expect(rc).toContain('if (isReconcileTransaction(t)) continue;');
    expect(rc).toContain('.filter((r) => !isReconcileTransaction(r.tx))');
  });

  it('AnalyticsView S-13/S-14/S-16/S-17 gate; health block untouched; S-26 call site verified', () => {
    const s = src('../../components/AnalyticsView.tsx');
    expect(countOccurrences(s, '!isReconcileTransaction(t)')).toBeGreaterThanOrEqual(6);
    expect(s).toContain('income={currentMonthIncome}');
    expect(s).toContain('expense={currentMonthExpense}');
    expect(src('../../components/MonthlySavingsTarget.tsx')).not.toContain('isReconcileTransaction');
  });

  it('FinancialSummary S-21, Donut S-22, Trend S-23, MonthlySummary S-24, MonthlyComparison S-25', () => {
    expect(src('../../components/FinancialSummaryTable.tsx')).toContain('!isTransferTransaction(t) && !isReconcileTransaction(t)');
    expect(src('../../components/CurrentMonthExpenseDonutChart.tsx')).toContain('if (isReconcileTransaction(t)) return false;');
    expect(countOccurrences(src('../../components/CategorySpendingTrendLineChart.tsx'), 'isReconcileTransaction(t)')).toBe(3);
    const ms = src('../../components/MonthlySummaryChart.tsx');
    expect(countOccurrences(ms, 'isReconcileTransaction(tx)')).toBe(2);
    expect(ms).toContain('denominators exclude them too');
    expect(src('../../components/MonthlyComparisonCard.tsx')).toContain('if (isReconcileTransaction(tx)) return true;');
    expect(src('../../components/MonthlyComparisonCard.tsx')).toContain('isExcluded: (tx) => {');
  });

  it('Budget S-27/S-28/S-29/S-30 gate spent and base filters', () => {
    const b = src('../../components/BudgetAnalyticsView.tsx');
    expect(countOccurrences(b, 'isReconcileTransaction(t)')).toBeGreaterThanOrEqual(6);
    expect(b).toContain('a budget configured ON cat_reconcile reads zero forever');
    const c = src('../../components/CurrentMonthBudgetSummaryCard.tsx');
    expect(countOccurrences(c, 'isReconcileTransaction(t)')).toBe(2);
  });

  it('App S-31 / NotificationModal S-32 change identically', () => {
    expect(src('../../App.tsx')).toContain("t.type === 'expense' && !isTransferTransaction(t) && !isReconcileTransaction(t) && t.date && t.date.startsWith(currentMonthStr)");
    expect(src('../../App.tsx')).toContain('!isTransferTransaction(t) && !isReconcileTransaction(t))');
    const n = src('../../components/NotificationModal.tsx');
    expect(countOccurrences(n, 'isReconcileTransaction(t)')).toBe(2);
  });

  it('SpendingComparison S-34 gates seven sites; tA/tB construction ungated', () => {
    const s = src('../../components/SpendingComparisonView.tsx');
    // [v7.6.75 4-F5] Six stat sites (v7.6.73) + the drill-down-row
    // gate in buildSpendingComparisonDrillDownRows: the rows must
    // agree with the stats, so they exclude reconcile lines at
    // row-build time. The period lists themselves (tA/tB) stay
    // ungated — list semantics unchanged.
    expect(countOccurrences(s, 'isReconcileTransaction(t)')).toBe(7);
    // The period lists are built as tA/tB (returned as txA/txB) from
    // date + wallet filters only — no reconcile term: drill-down
    // record lists keep list semantics.
    const constructIdx = s.indexOf('tA = transactions.filter((t) => {');
    expect(constructIdx).toBeGreaterThan(-1);
    const constructSlice = s.slice(constructIdx, s.indexOf('const stats = useMemo'));
    expect(constructSlice).not.toContain('isReconcileTransaction');
  });

  it('AdminPanel S-36 reconcile filter only, no transfer exclusion added', () => {
    const s = src('../../components/AdminPanel.tsx');
    expect(countOccurrences(s, "t.type === 'expense' && !isReconcileTransaction(t)")).toBe(2);
    expect(s).toContain('Reconcile filter ONLY: no transfer exclusion is added');
  });
});
