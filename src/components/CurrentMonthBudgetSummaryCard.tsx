import React from 'react';
import { PieChart } from 'lucide-react';
import { Budget, Category, Transaction, UNBUDGETED_CATEGORY_ID, Wallet, getBudgetCategoryIds } from '../types';
import { formatMMK, formatLakhs } from '../utils/formatters';
import { CategoryTile } from './CategoryIcon';
import { buildWalletMap, isWalletMatch, isTransferTransaction, convertTxToMMK as sharedConvertTxToMMK } from '../utils/walletBalance';
import { isReconcileTransaction } from '../utils/financialHealth'; // [v7.6.73] Reconcile lines are visible but never counted: a reconcile line's slices no longer count as General spent, and a budget configured ON cat_reconcile reads zero forever (correct — corrections are not spend).
import { getSplitAttribution, splitAmountMatching } from '../utils/transactionSplits';
import { budgetPeriodWindow, carryOverAmount, normalizeBudgetPeriod } from '../utils/budgetCarryOver';
import { getLocalDateString } from '../utils/dateUtils';
import { getMonthlyBudgetPace } from '../utils/budgetPace';
import type { Lang } from '../utils/i18n';
import { nameOf, pick, pickTpl } from '../utils/i18nText';
import { getMonthNames } from '../utils/monthLabels';

interface CurrentMonthBudgetSummaryCardProps {
  budgets: Budget[];
  categories: Category[];
  transactions: Transaction[];
  wallets?: Wallet[];
  lang: Lang;
}

export const CurrentMonthBudgetSummaryCard: React.FC<CurrentMonthBudgetSummaryCardProps> = ({
  budgets,
  categories,
  transactions,
  wallets = [],
  lang,
}) => {
  // Determine current year and month (YYYY-MM)
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = String(now.getMonth() + 1).padStart(2, '0');
  const currentYearMonth = `${currentYear}-${currentMonth}`;
  const todayString = getLocalDateString();

  const catMap = new Map<string, Category>();
  categories.forEach((c) => catMap.set(c.id, c));
  const walletMap = React.useMemo(() => buildWalletMap(wallets), [wallets]);

  // [v7.5.55 D2/D19] Reuse the Budget detail view's math exactly, so the card
  // and the detail can never disagree again:
  //  - % budgets are % of THIS month's income (20% is NOT 20 MMK)
  //  - General pool = spending in categories with NO explicit budget
  //  - totals count BUDGETED spending only (not every expense category)
  //  - amounts converted to MMK, transfers excluded
  //  - [v7.5.74] per-budget math is UNSCOPED, like the detail view: a %
  //    budget's base is the income of ITS OWN wallet(s) and spent counts
  //    that wallet's spending in every scope — a Separate-wallet budget
  //    no longer gets a different limit/spent here than in the detail view
  //    (the old Included-scope monthlyIncome base is gone)
  //  - near-limit threshold >= 80; percent is null (shown as "—") when the
  //    limit is 0 and spending > 0, and is never capped at 150
  // [v7.6.64 repair] Period windows use the SAME helper and the
  // SAME anchor as BudgetAnalyticsView: monthly = the current
  // calendar month, yearly = the current year, weekly = the
  // Mon–Sun week containing the last day of the current month.
  // Each budget's window comes from its OWN period, so this card
  // and the detail view agree for weekly/yearly budgets too.
  // [v7.5.74] Unscoped window transactions, like the detail view's
  // windowFigures: per-budget math filters by the budget's own
  // wallet only — never by the Included/Separate scope.
  const windowTransactions = (startDate: string, endDate: string) =>
    transactions.filter((t) => t.date && t.date >= startDate && t.date <= endDate);

  const convertTxToMMK = React.useCallback((t: Transaction, amount: number = t.amount) =>
    sharedConvertTxToMMK(walletMap, wallets, t, amount), [walletMap, wallets]);

  // [v7.5.74] A multi-category budget covers every category in its
  // resolved list — all of them are excluded from the General pool.
  const explicitBudgetedCatIds = new Set(
    budgets.flatMap((b) => getBudgetCategoryIds(b)).filter((id) => id !== UNBUDGETED_CATEGORY_ID)
  );

  // [v7.6.64] Shared spent/limit figures for ONE period
  // window's transactions, so the current window and the previous
  // window use identical math (carry-over needs the previous
  // period's own limit and spend).
  const figuresForMonth = (txs: Transaction[], b: Budget) => {
    const isGeneral = b.categoryId === UNBUDGETED_CATEGORY_ID;
    const budgetCatIds = getBudgetCategoryIds(b);
    let spent = 0;
    txs
      // [v7.6.73] Reconcile lines are corrections: visible in lists, never counted in totals (Design A — absorb via initialBalance, line excluded here like transfers).
      // [v7.6.73] A NON-reconcile record carrying a cat_reconcile split slice stays countable, including its reconcile slice (tx-level exclusion only).
      .filter((t) => t.type === 'expense' && !isTransferTransaction(t) && !isReconcileTransaction(t))
      .forEach((t) => {
        const targetW = b.walletId && b.walletId !== 'all' ? walletMap.get(b.walletId) : undefined;
        const matchesWallet =
          !b.walletId || b.walletId === 'all' ||
          (targetW ? isWalletMatch(targetW, t.walletId) : t.walletId === b.walletId);
        if (!matchesWallet) return;
        getSplitAttribution(t).forEach((slice) => {
          const amtMMK = convertTxToMMK(t, slice.amount);
          if (isGeneral) {
            if (!explicitBudgetedCatIds.has(slice.categoryId)) spent += amtMMK;
          } else if (budgetCatIds.includes(slice.categoryId)) {
            spent += amtMMK;
          }
        });
      });
    const budgetBaseIncome = txs
      .filter((t) => {
        if (t.type !== 'income' || isTransferTransaction(t) || isReconcileTransaction(t)) return false; // [v7.6.73] Reconcile lines are visible but never counted.
        if (!b.walletId || b.walletId === 'all') return true;
        const targetW = walletMap.get(b.walletId);
        return targetW ? isWalletMatch(targetW, t.walletId) : t.walletId === b.walletId;
      })
      .reduce((sum, t) => sum + convertTxToMMK(t), 0);
    const limitMMK = b.calcType === 'percentage'
      ? Math.round((budgetBaseIncome * b.value) / 100)
      : b.value;
    return { spent, limitMMK, isGeneral, budgetCatIds };
  };

  // Per-budget limit/spent, identical to BudgetAnalyticsView.
  const budgetRows = budgets.map((b) => {
    const period = normalizeBudgetPeriod(b.period);
    const lastDayOfMonth = new Date(currentYear, now.getMonth() + 1, 0);
    const anchor =
      period === 'weekly'
        ? getLocalDateString(lastDayOfMonth)
        : `${currentYearMonth}-01`;
    const window = budgetPeriodWindow(period, anchor);
    const current = figuresForMonth(windowTransactions(window.start, window.end), b);
    const previous = figuresForMonth(windowTransactions(window.prevStart, window.prevEnd), b);
    // [v7.6.64] Carry-over: previous period's unused part only, never
    // a deduction for overspend (see utils/budgetCarryOver). The
    // previous window is the previous PERIOD (week/year/month per
    // the budget's own period), matching the detail view.
    const spent = current.spent;
    const limitMMK = current.limitMMK + carryOverAmount(previous.limitMMK, previous.spent, b.carryOver);
    const isGeneral = current.isGeneral;
    const budgetCatIds = current.budgetCatIds;
    const isMulti = !isGeneral && budgetCatIds.length > 1;
    // [v7.5.55 D10] limit 0 with spending > 0 is OVER budget (no income to
    // base the % on) — never green "Within Budget". [v7.5.74] percent is
    // null there — no % exists, so none is shown (never a fabricated 150%);
    // no 150 cap when limit > 0, so real 200% displays as 200%.
    const noIncomeBase = limitMMK === 0 && spent > 0;
    const percent: number | null = limitMMK > 0 ? Math.round((spent / limitMMK) * 100) : (spent > 0 ? null : 0);
    const isOver = spent > limitMMK;
    const isNear = limitMMK > 0 && percent !== null && percent >= 80 && !isOver;
    return { budget: b, isGeneral, budgetCatIds, isMulti, spent, limitMMK, percent, isOver, isNear, noIncomeBase };
  });

  // Total budget and total actual spending (budgeted categories only)
  const totalBudget = budgetRows.reduce((sum, r) => sum + r.limitMMK, 0);
  const totalActual = budgetRows.reduce((sum, r) => sum + r.spent, 0);
  const overallPercent: number | null = totalBudget > 0 ? Math.round((totalActual / totalBudget) * 100) : (totalActual > 0 ? null : 0);
  const overallNoIncomeBase = totalBudget === 0 && totalActual > 0;
  const overallIsOver = totalActual > totalBudget;

  // [v7.5.60 N7] Month name, not "2026-11" — every other card shows a
  // month name. Hardcoded Myanmar names (some phones lack 'my-MM').
  const monthsMy = ['ဇန်နဝါရီ', 'ဖေဖော်ဝါရီ', 'မတ်', 'ဧပြီ', 'မေ', 'ဇွန်', 'ဇူလိုင်', 'သြဂုတ်', 'စက်တင်ဘာ', 'အောက်တိုဘာ', 'နိုဝင်ဘာ', 'ဒီဇင်ဘာ'];
  const monthsEn = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const currentMonthLabel = pickTpl('{0} {1}', '{2} {1}', lang, getMonthNames(lang)[now.getMonth()], currentYear, monthsEn[now.getMonth()]);

  if (budgets.length === 0) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 font-bold text-xs text-slate-900">
            <PieChart className="w-4 h-4 text-indigo-600 shrink-0" />
            <span>{pick('ယခုလ ဘတ်ဂျက် နှင့် သုံးစွဲမှု', 'Current Month Budget vs Actual', lang)}</span>
          </div>
        </div>
        <div className="text-center py-6 text-slate-400 text-xs space-y-3">
          <p>{pick('ယခုလအတွက် သတ်မှတ်ထားသော ဘတ်ဂျက် မရှိသေးပါ။', 'No budget configured for this month.', lang)}</p>
          {/* [v7.5.60 S11] Point at the budget editor below (the Budget
              tab's own section) instead of leaving a dead end. */}
          <button
            type="button"
            onClick={() => document.getElementById('subtab-budgets')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
            className="min-h-11 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs cursor-pointer"
          >
            {pick('💰 ဘတ်ဂျက် သတ်မှတ်မည်', '💰 Set a Budget', lang)}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-xs space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 font-bold text-xs sm:text-sm text-slate-900">
          <div className="w-7 h-7 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
            <PieChart className="w-4 h-4" />
          </div>
          <div>
            <span>{pick('ယခုလ ဘတ်ဂျက် vs အမှန်တကယ်သုံးစွဲမှု', 'Monthly Budget vs Actual', lang)}</span>
            <div className="text-[10px] text-slate-400 font-normal">
              {currentMonthLabel} • {budgets.length} {pick('ခု သတ်မှတ်ထားသည်', 'categories budgeted', lang)}
            </div>
          </div>
        </div>

        <div className="text-right">
          <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${
            overallIsOver
              ? 'bg-rose-100 text-rose-800'
              : overallPercent !== null && overallPercent >= 80
              ? 'bg-amber-100 text-amber-900'
              : 'bg-emerald-100 text-emerald-800'
          }`}>
            {overallNoIncomeBase
              ? (pick('ဝင်ငွေမရှိ', 'No income base', lang))
              : `${overallPercent}% ${pick('သုံးပြီး', 'used', lang)}`}
          </span>
        </div>
      </div>

      {/* Overall Progress Bar */}
      <div className="space-y-1.5 bg-slate-50 p-3 rounded-xl border border-slate-100">
        <div className="flex items-center justify-between text-xs font-bold text-slate-700">
          <span>{pick('စုစုပေါင်း ဘတ်ဂျက် အသုံးပြုမှု', 'Total Budget Usage', lang)}</span>
          <span className="font-mono" title={`${formatMMK(totalActual)} / ${formatMMK(totalBudget)}`}>
            {formatLakhs(totalActual, lang)} / {formatLakhs(totalBudget, lang)}
          </span>
        </div>
        <div className="h-2.5 rounded-full bg-slate-200 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-500 ${
              overallIsOver
                ? 'bg-rose-600'
                : overallPercent !== null && overallPercent >= 80
                ? 'bg-amber-500'
                : 'bg-indigo-600'
            }`}
            style={{ width: `${overallPercent === null ? 100 : Math.min(100, overallPercent)}%` }}
          />
        </div>
      </div>

      {/* Per-Category Budget Progress Bars */}
      <div className="space-y-3 pt-1">
        {budgetRows.map(({ budget: b, isGeneral, budgetCatIds, isMulti, spent: actual, limitMMK: budgeted, percent, isOver, isNear, noIncomeBase }) => {
          const cat = isGeneral ? undefined : catMap.get(b.categoryId);
          const pace = normalizeBudgetPeriod(b.period) === 'monthly'
            ? getMonthlyBudgetPace(actual, budgeted, currentYearMonth, todayString)
            : null;
          // [v7.5.74] Multi-category budget: show the grouped category
          // names joined, so the row reads as one grouped budget.
          const displayName = isGeneral
            ? (pick('အထွေထွေ (အခြား အသုံးစရိတ်များ)', 'General & Others', lang))
            : isMulti
            ? budgetCatIds.map((id) => {
                const c = catMap.get(id);
                return (c ? (nameOf(c, lang) || id) : id);
              }).join(' + ')
            : ((cat ? (nameOf(cat, lang) || b.categoryId) : b.categoryId));

          return (
            <div key={b.categoryId} className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <CategoryTile
                    categoryId={cat?.id}
                    icon={cat?.icon}
                    color={cat?.color || '#6366F1'}
                    sizeClassName="w-6 h-6"
                    roundedClassName="rounded-lg"
                    iconClassName="w-3.5 h-3.5"
                    extraClassName="text-white text-xs shadow-2xs"
                  />
                  <span className="font-bold text-slate-900 break-words">
                    {displayName}
                  </span>
                  {noIncomeBase && (
                    <span className="text-[10px] font-bold text-rose-600 shrink-0 mr-1.5">
                      {pick('ဝင်ငွေမရှိ', 'No income', lang)}
                    </span>
                  )}
                </div>

                <div className="text-right font-mono text-[11px] shrink-0 font-medium" title={`${formatMMK(actual)} / ${formatMMK(budgeted)}`}>
                  <span className={isOver ? 'text-rose-600 font-bold' : 'text-slate-800'}>
                    {formatLakhs(actual, lang)}
                  </span>
                  <span className="text-slate-400"> / {formatLakhs(budgeted, lang)}</span>
                  <span className={`ml-1.5 font-bold ${isOver ? 'text-rose-600' : 'text-slate-500'}`}>
                    ({percent === null ? '—' : `${percent}%`})
                  </span>
                </div>
              </div>

              {/* Progress bar per category */}
              <div className="relative h-2 rounded-full bg-slate-100">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    percent === null || percent > 100
                      ? 'bg-rose-600'
                      : percent !== null && percent >= 80
                      ? 'bg-amber-500'
                      : 'bg-emerald-500'
                  }`}
                  style={{ width: `${percent === null ? 100 : Math.min(100, percent)}%` }}
                />
                {pace && (
                  <span
                    aria-label={pickTpl('ယနေ့အထိ မျှော်မှန်းအသုံးစရိတ် {0}%', 'Expected spending pace through today: {0}%', lang, Math.round(pace.expectedPercent))}
                    title={pickTpl('ယနေ့အထိ မျှော်မှန်းအသုံးစရိတ် {0}%', 'Expected by today: {0}%', lang, Math.round(pace.expectedPercent))}
                    className="absolute z-10 top-[-2px] h-3 w-0.5 -translate-x-1/2 rounded-full bg-slate-900 ring-1 ring-white"
                    style={{ left: `${pace.expectedPercent}%` }}
                  />
                )}
              </div>
              {pace && (
                <div className="flex flex-wrap items-center justify-between gap-x-2 text-[10px] leading-4">
                  <span className="text-slate-500">{pickTpl('ယနေ့အထိ မျှော်မှန်းအသုံးစရိတ် {0}%', 'Expected by today: {0}%', lang, Math.round(pace.expectedPercent))}</span>
                  <span className={pace.isAheadOfPace ? 'font-semibold text-amber-700' : 'font-medium text-emerald-700'}>
                    {pace.isAheadOfPace ? pick('အသုံးစရိတ်နှုန်း မြန်နေသည်', 'Spending ahead of pace', lang) : pick('အသုံးစရိတ် အရှိန်ထိန်းနိုင်သည်', 'On or below pace', lang)}
                  </span>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
