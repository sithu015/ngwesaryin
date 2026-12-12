import React, { useState } from 'react';
import { Sparkles, Lock, PieChart, TrendingDown, AlertTriangle, CheckCircle, Plus, ArrowRight, ShieldAlert, Edit2, Trash2, Percent, Banknote, Wallet as WalletIcon, Layers, ChevronDown, ChevronUp, Calendar, ArrowUpDown } from 'lucide-react';
import { BudgetConfig, Category, PlanType, Transaction, UNBUDGETED_CATEGORY_ID, Wallet, getBudgetCategoryIds } from '../types';
import { formatMMK, formatLakhs } from '../utils/formatters';
import { useAuth } from '../context/AuthContext';
import { CategoryTile } from './CategoryIcon';
import { BudgetModal } from './BudgetModal';
import { SpendingComparisonView } from './SpendingComparisonView';
import { FinancialHealthModal } from './FinancialHealthModal';
import { calculateFinancialHealth, isReconcileTransaction } from '../utils/financialHealth';
import { buildWalletMap, getMatchingWalletIds, isWalletMatch, isTransferTransaction, effectiveIncludeInTotals, convertTxToMMK as sharedConvertTxToMMK } from '../utils/walletBalance';
import { getPickedWallets } from '../utils/walletSelectionLabel';
import { getSplitAttribution, splitAmountMatching } from '../utils/transactionSplits';
import { budgetPeriodWindow, carryOverAmount, normalizeBudgetPeriod } from '../utils/budgetCarryOver';
import { getMonthlyBudgetPace } from '../utils/budgetPace';
import { getLocalDateString } from '../utils/dateUtils';
import type { Lang } from '../utils/i18n';
import { nameOf, pick, pickTpl, textOf } from '../utils/i18nText';
import { getMonthNames } from '../utils/monthLabels';

interface BudgetAnalyticsViewProps {
  transactions: Transaction[];
  categories: Category[];
  wallets: Wallet[];
  budgets: BudgetConfig[];
  plan: PlanType;
  lang: Lang;
  maxBudgetCategories: number;
  onAddBudget: (config: BudgetConfig) => void;
  onUpdateBudget: (config: BudgetConfig) => void;
  onDeleteBudget: (categoryId: string) => void;
  onOpenUpgradeModal: () => void;
  // [v7.6.69] The global wallet pick (App, via AnalyticsView):
  // the summary cards follow it. Optional: without it the scope
  // toggle alone governs, exactly as before.
  selectedWalletIds?: string[];
  selectedWallet?: string;
}

export const BudgetAnalyticsView: React.FC<BudgetAnalyticsViewProps> = ({
  transactions,
  categories,
  wallets,
  budgets,
  plan,
  lang,
  maxBudgetCategories,
  onAddBudget,
  onUpdateBudget,
  onDeleteBudget,
  onOpenUpgradeModal,
  selectedWalletIds = [],
  selectedWallet = 'all',
}) => {
  const [subTab, setSubTab] = useState<'budgets' | 'comparison'>('budgets');
  const [selectedMonth, setSelectedMonth] = useState<string>(() => {
    const today = new Date();
    const y = today.getFullYear();
    const m = String(today.getMonth() + 1).padStart(2, '0');
    return `${y}-${m}`;
  });
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingBudget, setEditingBudget] = useState<BudgetConfig | null>(null);
  const [expandedGeneral, setExpandedGeneral] = useState(true);
  const [isHealthModalOpen, setIsHealthModalOpen] = useState(false);
  // [v7.5.60 S-47] App-styled delete confirm (replaces window.confirm).
  const [confirmDeleteCategoryId, setConfirmDeleteCategoryId] = useState<string | null>(null);

  // [v7.5.68] Per-viewer shared-wallet scope overrides (Dashboard honours
  // them; Budget did not — see included/excludedWalletIds below).
  const { sharedWalletScopeOverrides } = useAuth();

  const includedWalletIds = React.useMemo(
    () => getMatchingWalletIds(wallets.filter((w) => effectiveIncludeInTotals(w, sharedWalletScopeOverrides))),
    [wallets, sharedWalletScopeOverrides]
  );
  const excludedWalletIds = React.useMemo(
    () => getMatchingWalletIds(wallets.filter((w) => !effectiveIncludeInTotals(w, sharedWalletScopeOverrides))),
    [wallets, sharedWalletScopeOverrides]
  );
  const hasExcludedWallets = excludedWalletIds.size > 0;
  const [walletScope, setWalletScope] = useState<'all' | 'included' | 'separate'>('included');

  // [v7.6.69] The global pick narrows the summary cards (an
  // intersection with the scope toggle below): a picked wallet
  // set counts only its wallets. No pick = the toggle alone.
  // The per-budget numbers (monthTransactionsAll, M-13) never
  // use this — a budget's own walletId governs those.
  const pickedWalletIds = React.useMemo(() => {
    const picked = getPickedWallets(wallets, selectedWalletIds, selectedWallet);
    return picked ? getMatchingWalletIds(picked) : null;
  }, [wallets, selectedWalletIds, selectedWallet]);

  // Month & wallet scope filters
  const monthTransactions = React.useMemo(() => {
    return transactions.filter((t) => {
      if (!t.date.startsWith(selectedMonth)) return false;
      if (pickedWalletIds && !pickedWalletIds.has(t.walletId)) return false;
      if (hasExcludedWallets) {
        if (walletScope === 'included') return includedWalletIds.has(t.walletId);
        if (walletScope === 'separate') return excludedWalletIds.has(t.walletId);
      }
      return true;
    });
  }, [transactions, selectedMonth, walletScope, hasExcludedWallets, includedWalletIds, excludedWalletIds, pickedWalletIds]);

  // [v7.5.60 M-13] Per-budget math NEVER uses the scope filter — a budget
  // linked to a Separate wallet showed spent 0 while scope was
  // 'Included'. Only the budget's own walletId filters here; the scope
  // toggle affects the summary cards (monthlyIncome/monthlyExpense)
  // above, never the per-budget numbers below.
  const monthTransactionsAll = React.useMemo(() => {
    return transactions.filter((t) => t.date.startsWith(selectedMonth));
  }, [transactions, selectedMonth]);

  const walletMap = React.useMemo(() => buildWalletMap(wallets), [wallets]);
  const catMap = React.useMemo(() => new Map<string, Category>(categories.map((c) => [c.id, c])), [categories]);

  const convertTxToMMK = React.useCallback(
    (t: Transaction, amount: number = t.amount) =>
      sharedConvertTxToMMK(walletMap, wallets, t, amount),
    [walletMap, wallets]
  );

  const monthlyIncome = monthTransactions
    .filter((t) => t.type === 'income' && !isTransferTransaction(t) && !isReconcileTransaction(t)) // [v7.6.73] Reconcile lines are visible but never counted.
    .reduce((sum, t) => sum + convertTxToMMK(t), 0);
  const monthlyExpense = monthTransactions
    .filter((t) => t.type === 'expense' && !isTransferTransaction(t) && !isReconcileTransaction(t)) // [v7.6.73] Reconcile lines are visible but never counted.
    .reduce((sum, t) => sum + convertTxToMMK(t), 0);

  // [v7.5.60] BudgetModal % preview must NOT use the scope toggle -
  // the saved % limit is computed from the budget's own wallet(s),
  // so the preview uses the same unscoped all-wallets month income.
  // (Approximation: the modal shows one income number, not the
  // per-wallet base - the saved limit math itself is wallet-based. [v7.5.74] The three income figures are labelled distinctly in the UI so they are not confused: the header card shows Included-wallets income, each budget card's footer shows that budget's own wallet income base, and the modal preview shows all-wallets income.)
  const monthlyIncomeAllWallets = monthTransactionsAll
    .filter((t) => t.type === 'income' && !isTransferTransaction(t) && !isReconcileTransaction(t)) // [v7.6.73] Reconcile lines are visible but never counted.
    .reduce((sum, t) => sum + convertTxToMMK(t), 0);

  // [v7.6.72] Health-only sums: reconcile adjustments are excluded from
  // the health inputs ONLY. monthlyIncome/monthlyExpense above stay
  // untouched — they feed the displayed summary cards and budget bases.
  const healthMonthlyIncome = monthTransactions
    .filter((t) => t.type === 'income' && !isTransferTransaction(t) && !isReconcileTransaction(t))
    .reduce((sum, t) => sum + convertTxToMMK(t), 0);
  const healthMonthlyExpense = monthTransactions
    .filter((t) => t.type === 'expense' && !isTransferTransaction(t) && !isReconcileTransaction(t))
    .reduce((sum, t) => sum + convertTxToMMK(t), 0);

  const healthResult = React.useMemo(() => {
    return calculateFinancialHealth(healthMonthlyIncome, healthMonthlyExpense);
  }, [healthMonthlyIncome, healthMonthlyExpense]);

  // [v7.5.74] Budgeted explicit category IDs (excluding UNBUDGETED_CATEGORY_ID)
  // — a multi-category budget covers every category in its resolved list,
  // so ALL of them are excluded from the General pool.
  const explicitBudgetedCatIds = new Set(
    budgets
      .flatMap((b) => getBudgetCategoryIds(b))
      .filter((id) => id !== UNBUDGETED_CATEGORY_ID)
  );

  // Unbudgeted expense categories
  const unbudgetedCategories = categories.filter(
    (c) => c.type === 'expense' && !explicitBudgetedCatIds.has(c.id)
  );

  // [v7.6.64] Per-window figures: spent + base limit for ONE
  // period window (date-range inclusive), split-aware, wallet-scoped
  // exactly like the old month-only math. The caller runs it for
  // the current window AND the previous window so carry-over can be
  // computed from the previous period's own limit and spend.
  const windowFigures = (
    b: BudgetConfig,
    startDate: string,
    endDate: string,
    budgetCatIds: string[],
    isGeneral: boolean,
    isMulti: boolean,
  ) => {
    let spent = 0;
    const breakdown: Record<string, number> = {};
    transactions
      .filter((t) => t.date && t.date >= startDate && t.date <= endDate)
      // [v7.6.73] Reconcile lines are visible but never counted: a
      // reconcile line's slices no longer count as General spent,
      // and a budget configured ON cat_reconcile reads zero forever
      // (correct — corrections are not spend; the category stays
      // selectable in BudgetModal).
      // [v7.6.73] A NON-reconcile record carrying a cat_reconcile split slice stays countable, including its reconcile slice (tx-level exclusion only).
      .filter((t) => t.type === 'expense' && !isTransferTransaction(t) && !isReconcileTransaction(t))
      .forEach((t) => {
        const targetW = b.walletId && b.walletId !== 'all' ? walletMap.get(b.walletId) : undefined;
        const matchesWallet =
          !b.walletId ||
          b.walletId === 'all' ||
          (targetW ? isWalletMatch(targetW, t.walletId) : t.walletId === b.walletId);
        if (!matchesWallet) return;

        // [v7.6.07] Split-aware: each slice counts under its own category.
        getSplitAttribution(t).forEach((slice) => {
          const amtMMK = convertTxToMMK(t, slice.amount);
          if (isGeneral) {
            if (!explicitBudgetedCatIds.has(slice.categoryId)) {
            spent += amtMMK;
            breakdown[slice.categoryId] = (breakdown[slice.categoryId] || 0) + amtMMK;
          }
          } else if (budgetCatIds.includes(slice.categoryId)) {
          spent += amtMMK;
          // [v7.5.74] Per-category breakdown for multi-category budgets,
          // shown in the card's expandable list (like the General pool).
          if (isMulti) {
            breakdown[slice.categoryId] = (breakdown[slice.categoryId] || 0) + amtMMK;
          }
        }
        });
      });

    // [v7.5.60 M-13] A % budget's income base is the income of ITS OWN
    // wallet(s) only (unscoped) — the scope toggle must not move a
    // budget's limit. walletId 'all'/unset = income across all wallets.
    const budgetBaseIncome = transactions
      .filter((t) => t.date && t.date >= startDate && t.date <= endDate)
      .filter((t) => {
        if (t.type !== 'income' || isTransferTransaction(t) || isReconcileTransaction(t)) return false; // [v7.6.73] Reconcile lines are visible but never counted.
        if (!b.walletId || b.walletId === 'all') return true;
        const targetW = walletMap.get(b.walletId);
        return targetW ? isWalletMatch(targetW, t.walletId) : t.walletId === b.walletId;
      })
      .reduce((sum, t) => sum + convertTxToMMK(t), 0);
    const baseLimitMMK =
      b.calcType === 'percentage'
        ? Math.round((budgetBaseIncome * b.value) / 100)
        : b.value;
    return { spent, baseLimitMMK, budgetBaseIncome, breakdown };
  };

  // Calculate spent and limit for each configured budget
  const budgetCalculations = budgets.map((b) => {
    const isGeneral = b.categoryId === UNBUDGETED_CATEGORY_ID;
    // [v7.5.74] Multi-category budget: spend sums across ALL included
    // categories (primary categoryId alone for legacy single budgets).
    const budgetCatIds = getBudgetCategoryIds(b);
    const isMulti = !isGeneral && budgetCatIds.length > 1;
    // [v7.6.64] The window comes from the budget's own period:
    // monthly = the selected month, yearly = the selected year,
    // weekly = the Mon-Sun week containing the selected month's
    // last day (the most recent week in view).
    const period = normalizeBudgetPeriod(b.period);
    const [selYear, selMonth] = selectedMonth.split('-').map(Number);
    const lastDayOfMonth = new Date(selYear, selMonth, 0);
    const anchor =
      period === 'weekly'
        ? getLocalDateString(lastDayOfMonth)
        : `${selectedMonth}-01`;
    const window = budgetPeriodWindow(period, anchor);
    const current = windowFigures(b, window.start, window.end, budgetCatIds, isGeneral, isMulti);
    const previous = windowFigures(b, window.prevStart, window.prevEnd, budgetCatIds, isGeneral, isMulti);
    // [v7.6.64] Carry-over: only the previous period's UNUSED part,
    // never a deduction for overspend (see utils/budgetCarryOver).
    const carriedFromPrevious = carryOverAmount(previous.baseLimitMMK, previous.spent, b.carryOver);
    const spent = current.spent;
    const breakdown = current.breakdown;
    const budgetBaseIncome = current.budgetBaseIncome;
    const limitMMK = current.baseLimitMMK + carriedFromPrevious;

    // [v7.5.55 D10] A % budget with zero income has limit 0: any spending is
    // OVER budget (there is no income to base it on) — never green
    // "Within Budget". [v7.5.74] percent is null when limit is 0 and spending > 0 — no % exists, so none is shown (never a fabricated 150%); no cap when limit > 0, so real 200% displays as 200%.
    const noIncomeBase = limitMMK === 0 && spent > 0;
    const percent: number | null = limitMMK > 0 ? Math.round((spent / limitMMK) * 100) : (spent > 0 ? null : 0);
    const isOver = spent > limitMMK;
    const isNear = limitMMK > 0 && percent !== null && percent >= 80 && !isOver;

    return {
      budget: b,
      isGeneral,
      budgetCatIds,
      isMulti,
      spent,
      limitMMK,
      budgetBaseIncome,
      percent,
      isOver,
      isNear,
      noIncomeBase,
      breakdown,
      carriedFromPrevious,
    };
  });

  const totalBudgetLimit = budgetCalculations.reduce(
    (sum, item) => sum + item.limitMMK,
    0
  );
  const totalBudgetSpent = budgetCalculations.reduce(
    (sum, item) => sum + item.spent,
    0
  );

  // [v7.5.60 N-17] % budgets summing past 100% of income means the caps
  // promise more than the month earns — warn, don't silently allow it.
  const totalPercentBudgets = budgets
    .filter((b) => b.calcType === 'percentage')
    .reduce((sum, b) => sum + (Number(b.value) || 0), 0);

  // Check if unbudgeted pool exists
  const hasGeneralBudget = budgets.some(
    (b) => b.categoryId === UNBUDGETED_CATEGORY_ID
  );

  // Unbudgeted total if no general budget is configured
  // [v7.5.55 D11] Convert to MMK and exclude transfers, like the per-budget
  // math above (was raw amounts, transfers included).
  const unbudgetedSpentWithoutGeneral = !hasGeneralBudget
    ? monthTransactionsAll
        .filter(
          // [v7.6.73] Reconcile lines are corrections: visible in lists, never counted in totals (Design A — absorb via initialBalance, line excluded here like transfers).
          (t) =>
            t.type === 'expense' && !isTransferTransaction(t) && !isReconcileTransaction(t) && getSplitAttribution(t).some((a) => !explicitBudgetedCatIds.has(a.categoryId))
        )
        .reduce((sum, t) => sum + convertTxToMMK(t, splitAmountMatching(t, (a) => !explicitBudgetedCatIds.has(a.categoryId))), 0)
    : 0;

  // [v7.5.55] maxBudgetCategories comes from DEFAULT_PLAN_LIMITS (free 5,
  // guest 0) via props — never hardcoded here.
  const isFreeAtLimit =
    (plan === 'free' || plan === 'guest') && budgets.length >= maxBudgetCategories;

  const handleOpenAdd = () => {
    if (isFreeAtLimit) {
      onOpenUpgradeModal();
      return;
    }
    setEditingBudget(null);
    setIsModalOpen(true);
  };

  const handleEdit = (b: BudgetConfig) => {
    setEditingBudget(b);
    setIsModalOpen(true);
  };

  const handleSaveModal = (config: BudgetConfig) => {
    if (editingBudget) {
      onUpdateBudget(config);
    } else {
      onAddBudget(config);
    }
  };

  // [v7.5.55] Hardcoded month names — 'my-MM' falls back to English on
  // phones whose browser does not ship the Myanmar locale.
  const formatMonthLabel = (m: string) => {
    const [year, month] = m.split('-');
    const monthIdx = parseInt(month, 10) - 1;
    const monthsMy = ['ဇန်နဝါရီ', 'ဖေဖော်ဝါရီ', 'မတ်', 'ဧပြီ', 'မေ', 'ဇွန်', 'ဇူလိုင်', 'သြဂုတ်', 'စက်တင်ဘာ', 'အောက်တိုဘာ', 'နိုဝင်ဘာ', 'ဒီဇင်ဘာ'];
    const monthsEn = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    return pickTpl('{0} {1}', '{2} {1}', lang, getMonthNames(lang)[monthIdx], year, monthsEn[monthIdx]);
  };

  return (
    <div className="space-y-3">
      {/* Top Segmented Sub-Tab Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white p-2 rounded-2xl border border-slate-200/90 shadow-2xs">
        <div className="flex items-center gap-1.5 p-1 bg-slate-100 rounded-xl w-full sm:w-auto">
          <button
            type="button"
            id="subtab-budgets"
            onClick={() => setSubTab('budgets')}
            className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-bold transition-all ${
              subTab === 'budgets'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <PieChart className="w-4 h-4 text-indigo-600" />
            <span>{pick('လစဉ် ဘတ်ဂျက် စီမံခန့်ခွဲမှု', 'Budget Limits & Tracking', lang)}</span>
          </button>
          <button
            type="button"
            id="subtab-comparison"
            onClick={() => setSubTab('comparison')}
            className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-bold transition-all ${
              subTab === 'comparison'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ArrowUpDown className="w-4 h-4 text-emerald-600" />
            <span>{pick('ကာလအလိုက် သုံးစွဲမှု', 'Spending Comparison', lang)}</span>
          </button>
        </div>

        <div className="text-right px-2 hidden md:block">
          <span className="text-xs text-slate-400 font-medium">
            {subTab === 'budgets'
              ? pick('ကဏ္ဍအလိုက် ကန့်သတ်ချက်များ', 'Active budget rules', lang)
              : pick('ကာလနှစ်ခုကြား ကွာခြားချက်များ', 'Delta analysis', lang)}
          </span>
        </div>
      </div>

      {subTab === 'comparison' ? (
        <SpendingComparisonView
          transactions={transactions}
          categories={categories}
          wallets={wallets}
          plan={plan}
          lang={lang}
          onOpenUpgradeModal={onOpenUpgradeModal}
          // [v7.6.75 4-F6] The global pick governs the comparison
          // scope (the local selector narrows within it). Per-budget
          // numbers are untouched — monthTransactionsAll above
          // never uses the pick.
          globalWalletIds={pickedWalletIds ? [...pickedWalletIds] : null}
        />
      ) : (
        <>
          {/* Header & Controls — compact single row [v7.6.33] */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 bg-white px-3 py-2.5 sm:px-3.5 rounded-2xl border border-slate-200 shadow-xs">
            <div className="flex items-center gap-2 flex-wrap min-w-0">
              <h1 className="text-lg sm:text-xl font-bold text-slate-900">
                {pick('လစဉ် ဘတ်ဂျက် စီမံခန့်ခွဲမှု', 'Monthly Budget Management', lang)}
              </h1>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 flex items-center gap-1">
                <PieChart className="w-3.5 h-3.5 text-indigo-600" />
                {pick('ဘတ်ဂျက် ထိန်းချုပ်စနစ်', 'Budget Control', lang)}
              </span>
            </div>

            {/* Month selector & Add budget button */}
            <div className="flex items-center gap-2.5 flex-wrap">
              {hasExcludedWallets && (
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl border border-slate-200/80 text-xs">
                  <button
                    type="button"
                    onClick={() => setWalletScope('included')}
                    className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                      walletScope === 'included'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'text-slate-600 hover:text-emerald-700'
                    }`}
                  >
                    📊 {pick('ရောထားသည်', 'Included', lang)}
                  </button>
                  <button
                    type="button"
                    onClick={() => setWalletScope('separate')}
                    className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                      walletScope === 'separate'
                        ? 'bg-slate-900 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    🚫 {pick('သီးသန့်', 'Separate', lang)}
                  </button>
                  <button
                    type="button"
                    onClick={() => setWalletScope('all')}
                    className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                      walletScope === 'all'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    🌟 {pick('အားလုံး', 'All', lang)}
                  </button>
                </div>
              )}

              <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl">
                <Calendar className="w-4 h-4 text-slate-500 ml-2" />
                <input
                  type="month"
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="bg-transparent text-xs sm:text-sm font-semibold text-slate-800 p-1 border-0 focus:ring-0 cursor-pointer"
                />
              </div>

              <button
                id="btn-add-budget-cat"
                onClick={handleOpenAdd}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all shadow-xs active:scale-95 ${
                  isFreeAtLimit
                    ? 'bg-amber-500 hover:bg-amber-600 text-white'
                    : 'bg-indigo-600 hover:bg-indigo-700 text-white'
                }`}
              >
                {isFreeAtLimit ? (
                  <>
                    <Lock className="w-4 h-4" />
                    <span>{pick('ကဏ္ဍတိုးရန် PRO သို့မြှင့်ပါ', 'Unlock More with PRO', lang)}</span>
                  </>
                ) : (
                  <>
                    <Plus className="w-4 h-4" />
                    <span>{pick('+ ဘတ်ဂျက်ကဏ္ဍ အသစ်ထည့်မည်', '+ Add Budget Category', lang)}</span>
                  </>
                )}
              </button>
            </div>
          </div>

      {/* Plan & Category Quota Indicator */}
      <div className="bg-slate-50 border border-slate-200 p-3.5 rounded-2xl flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2">
          <span className="font-bold text-slate-700">
            {pick('ဘတ်ဂျက်ကဏ္ဍ အသုံးပြုမှု:', 'Budget Categories Quota:', lang)}
          </span>
          <span className="font-black px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-900">
            {budgets.length} / {plan !== 'premium' ? `${maxBudgetCategories} (${plan === 'guest' ? 'Guest' : 'Free Plan'})` : '∞ (Premium)'}
          </span>
        </div>

        {plan !== 'premium' ? (
          <button
            onClick={onOpenUpgradeModal}
            className="text-amber-700 hover:text-amber-800 font-bold flex items-center gap-1 text-xs"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{pick('ကဏ္ဍ အကန့်အသတ်မရှိ သတ်မှတ်လိုပါက Premium', 'Upgrade for unlimited categories', lang)}</span>
            <ArrowRight className="w-3 h-3" />
          </button>
        ) : (
          <span className="text-emerald-700 font-semibold flex items-center gap-1">
            <CheckCircle className="w-3.5 h-3.5" />
            <span>{pick('Premium ဖြင့် အကန့်အသတ်မရှိ ကဏ္ဍများ သတ်မှတ်နိုင်သည်', 'Unlimited budget categories enabled', lang)}</span>
          </span>
        )}
      </div>

      {/* Financial Health Status Banner (with 7-tier gamified color scale) */}
      <div
        onClick={() => setIsHealthModalOpen(true)}
        className={`p-3.5 sm:p-4 rounded-2xl border transition-all cursor-pointer shadow-xs active:scale-98 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${healthResult.theme.cardBg} ${healthResult.theme.cardBorder} ${healthResult.theme.glowEffect}`}
        title={pick('ငွေကြေးကျန်းမာမှု အသေးစိတ်ကြည့်ရန် နှိပ်ပါ', 'Click to view Financial Health breakdown', lang)}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 shadow-xs text-xl ${healthResult.theme.iconBg}`}>
            {healthResult.emoji}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className={`text-xs sm:text-sm font-bold tracking-tight ${healthResult.theme.titleColor}`}>
                {pick('ယခုလ ငွေကြေးကျန်းမာမှု အဆင့်', 'Monthly Financial Health', lang)}
              </span>
              <span className={`text-[10px] font-black px-2.5 py-0.5 rounded-full border ${healthResult.theme.badgeBg} ${healthResult.theme.badgeText}`}>
                {textOf(healthResult.badgeText, lang)}
              </span>
            </div>
            <p className={`text-xs font-semibold truncate mt-0.5 ${healthResult.theme.subtitleColor}`}>
              {textOf(healthResult.statusText, lang)}
              {' • '}
              <span className="opacity-90">{textOf(healthResult.summary, lang)}</span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
          <span className={`text-xs font-bold underline ${healthResult.theme.isDarkTheme ? 'text-rose-300' : 'text-indigo-600'}`}>
            {pick('အရောင် ၇ မျိုး အသေးစိတ် ❯', '7 Tiers Details ❯', lang)}
          </span>
        </div>
      </div>

      {/* Monthly Financial Overview Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {/* Income Reference */}
        <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200 shadow-xs relative overflow-hidden">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 uppercase">
            <span>{pick('ယခုလ ဝင်ငွေ (ရောထားသော ပိုက်ဆံအိတ်များ)', 'Monthly Income (Included Wallets)', lang)}</span>
            <Percent className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="text-2xl font-bold text-emerald-700 mt-1" title={formatMMK(monthlyIncome)}>
            {formatLakhs(monthlyIncome, lang)}
          </div>
          <p className="text-[11px] text-slate-400 mt-1">
            {pick('ရောထားသော ပိုက်ဆံအိတ်များ၏ ဝင်ငွေသာ — သီးသန့်ပိုက်ဆံအိတ်နှင့် ချိတ်ထားသော % ဘတ်ဂျက်များသည် ထိုပိုက်ဆံအိတ်၏ ဝင်ငွေကို အခြေခံသည် (ဘတ်ဂျက်ကတ်တစ်ခုချင်းစီတွင် ဖော်ပြထားသည်)', 'Included-wallets income only — a % budget on a Separate wallet uses that wallet’s own income as its base (shown on each budget card)', lang)}
          </p>
        </div>

        {/* Total Budget Limit */}
        <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 uppercase">
            <span>{pick('စုစုပေါင်း ဘတ်ဂျက်', 'Total Budget Cap', lang)}</span>
            <PieChart className="w-4 h-4 text-indigo-500" />
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-1" title={formatMMK(totalBudgetLimit)}>
            {formatLakhs(totalBudgetLimit, lang)}
          </div>
        </div>

        {/* Total Actual Spent */}
        <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 uppercase">
            <span>{pick('ဘတ်ဂျက်အတွင်း သုံးစွဲပြီး', 'Budgeted Spent', lang)}</span>
            <TrendingDown className="w-4 h-4 text-rose-500" />
          </div>
          <div className="text-2xl font-bold text-rose-600 mt-1" title={formatMMK(totalBudgetSpent)}>
            {formatLakhs(totalBudgetSpent, lang)}
          </div>
          <p className="text-[11px] text-slate-400 mt-1">
            {totalBudgetLimit > 0
              ? `${Math.round((totalBudgetSpent / totalBudgetLimit) * 100)}% ${pick('သုံးစွဲပြီး', 'used', lang)}`
              : totalBudgetSpent > 0 ? `— ${pick('ဘတ်ဂျက်ကျော်လွန်', 'Over budget', lang)}` : '0%'}
          </p>
        </div>

        {/* Budget Balance */}
        <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 uppercase">
            <span>{pick('ဘတ်ဂျက် လက်ကျန်ငွေ', 'Budget Remaining', lang)}</span>
            {totalBudgetLimit - totalBudgetSpent >= 0 ? (
              <CheckCircle className="w-4 h-4 text-emerald-500" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-500" />
            )}
          </div>
          <div
            className={`text-2xl font-bold mt-1 ${
              totalBudgetLimit - totalBudgetSpent >= 0
                ? 'text-emerald-600'
                : 'text-rose-600'
            }`}
          >
            <span title={formatMMK(totalBudgetLimit - totalBudgetSpent)}>{formatLakhs(totalBudgetLimit - totalBudgetSpent, lang)}</span>
          </div>
          <p className="text-[11px] text-slate-400 mt-1">
            {totalBudgetLimit - totalBudgetSpent >= 0
              ? (pick('ငွေပိုမထွက်ဘဲ ပုံမှန်ရှိသည်', 'Safe cash flow', lang))
              : (pick('ဘတ်ဂျက် ကျော်လွန်နေသည်', 'Over budget overall', lang))}
          </p>
        </div>
      </div>

      {/* [v7.5.60 N-17] % budgets total over 100% of monthly income. */}
      {totalPercentBudgets > 100 && (
        <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 flex items-start gap-2.5 text-xs">
          <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <span className="font-bold text-amber-900">
              {pickTpl('ဘတ်ဂျက်စုစုပေါင်းက လစဉ်ဝင်ငွေထက် များနေပါသည် ({0}%)', 'Total budgets exceed monthly income ({0}%)', lang, totalPercentBudgets)}
            </span>
            <p className="text-[11px] text-amber-800/80 mt-0.5">
              {pick('ရာခိုင်နှုန်း (%) ဘတ်ဂျက်များ ပေါင်းလိုက်ရင် ၁၀၀% ကျော်နေပါသည် — ဘတ်ဂျက်တစ်ခုချင်းစီကို ပြန်စစ်ပြီး လျှော့ချပါ။', 'Your % budgets add up to more than 100% of income — review and lower one of them.', lang)}
            </p>
          </div>
        </div>
      )}

      {/* Unbudgeted categories warning banner if no general pool configured */}
      {!hasGeneralBudget && unbudgetedSpentWithoutGeneral > 0 && (
        <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold text-amber-900" title={formatMMK(unbudgetedSpentWithoutGeneral)}>
                {pickTpl('သီးသန့်ဘတ်ဂျက် မရှိသေးသော အခြားကဏ္ဍများတွင် သုံးစွဲငွေ: {0}', 'Spent in unbudgeted categories: {0}', lang, formatLakhs(unbudgetedSpentWithoutGeneral, lang))}
              </span>
              <p className="text-[11px] text-amber-800/80 mt-0.5">
                {pick('အခြားကဏ္ဍများ၏ အသုံးစရိတ်များကို စုစည်းထိန်းချုပ်ရန် "အထွေထွေ (General)" ဘတ်ဂျက် ထည့်သွင်းနိုင်ပါသည်', 'Add a "General / Others" budget to monitor and cap unbudgeted spending collectively.', lang)}
              </p>
            </div>
          </div>
          <button
            onClick={() => {
              if (isFreeAtLimit) {
                onOpenUpgradeModal();
                return;
              }
              setEditingBudget({
                id: UNBUDGETED_CATEGORY_ID,
                categoryId: UNBUDGETED_CATEGORY_ID,
                calcType: 'fixed',
                value: 150000,
                walletId: 'all',
              });
              setIsModalOpen(true);
            }}
            className="px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold shrink-0 shadow-2xs"
          >
            {pick('+ အထွေထွေ ဘတ်ဂျက်သတ်မှတ်မည်', '+ Add General Budget', lang)}
          </button>
        </div>
      )}

      {/* Budget Categories Grid */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base sm:text-lg font-bold text-slate-900">
            {pickTpl('{0} အတွက် ဘတ်ဂျက်ကဏ္ဍများ', 'Budget Categories for {0}', lang, formatMonthLabel(selectedMonth))}
          </h2>
        </div>

        {budgets.length === 0 ? (
          <div className="bg-white p-5 rounded-2xl border border-slate-200 text-center space-y-2">
            <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto">
              <PieChart className="w-6 h-6" />
            </div>
            <h3 className="font-bold text-slate-800 text-base">
              {pick('ဘတ်ဂျက်ကဏ္ဍများ မသတ်မှတ်ရသေးပါ', 'No budget categories configured', lang)}
            </h3>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              {pick('လစဉ် အသုံးစရိတ်ကို ထိန်းချုပ်ရန် အစားအသောက်၊ ခရီးစရိတ် သို့မဟုတ် အထွေထွေ ဘတ်ဂျက်တစ်ခု စတင်သတ်မှတ်ပါ', 'Set your first category budget with % of income or fixed amount to start tracking.', lang)}
            </p>
            <button
              onClick={handleOpenAdd}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-xs"
            >
              {pick('+ ဘတ်ဂျက် စတင်သတ်မှတ်မည်', '+ Create First Budget', lang)}
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {budgetCalculations.map(
              ({
                budget,
                isGeneral,
                budgetCatIds,
                isMulti,
                spent,
                limitMMK,
                budgetBaseIncome,
                carriedFromPrevious,
                percent,
                isOver,
                isNear,
                noIncomeBase,
                breakdown,
              }) => {
                const cat = !isGeneral ? catMap.get(budget.categoryId) : null;
                const wallet =
                  budget.walletId && budget.walletId !== 'all'
                    ? walletMap.get(budget.walletId)
                    : null;

                const remaining = Math.max(0, limitMMK - spent);
                const overAmount = Math.max(0, spent - limitMMK);
                const pace = normalizeBudgetPeriod(budget.period) === 'monthly'
                  ? getMonthlyBudgetPace(spent, limitMMK, selectedMonth, getLocalDateString())
                  : null;
                // [v7.6.64 repair] Period label: a weekly limit must
                // never read as monthly. Same words as BudgetModal
                // (လစဉ် / အပတ်စဉ် / နှစ်စဉ်, Monthly / Weekly / Yearly).
                const periodLabel =
                  normalizeBudgetPeriod(budget.period) === 'weekly'
                    ? (pick('အပတ်စဉ်', 'Weekly', lang))
                    : normalizeBudgetPeriod(budget.period) === 'yearly'
                    ? (pick('နှစ်စဉ်', 'Yearly', lang))
                    : (pick('လစဉ်', 'Monthly', lang));

                return (
                  <div
                    key={budget.categoryId}
                    className={`bg-white p-3.5 rounded-2xl border transition-all shadow-xs flex flex-col justify-between ${
                      isOver
                        ? 'border-rose-300 ring-1 ring-rose-200'
                        : isNear
                        ? 'border-amber-300 ring-1 ring-amber-100'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div>
                      {/* Top Row: Category Identity & Badges */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3">
                          {isGeneral ? (
                            <div className="w-10 h-10 rounded-xl bg-slate-800 text-white flex items-center justify-center shadow-xs shrink-0">
                              <Layers className="w-5 h-5" />
                            </div>
                          ) : (
                            <CategoryTile
                              categoryId={cat?.id}
                              icon={cat?.icon}
                              color={cat?.color || '#6366F1'}
                              sizeClassName="w-10 h-10"
                              roundedClassName="rounded-xl"
                              iconClassName="w-5 h-5"
                              extraClassName="text-white shadow-xs"
                            />
                          )}

                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <h3 className="font-bold text-sm sm:text-base text-slate-900">
                                {isGeneral
                                  ? (pick('အထွေထွေ (အခြား အသုံးစရိတ်များ)', 'General & Others', lang))
                                  : (cat ? nameOf(cat, lang) : undefined)}
                              </h3>
                              {isGeneral && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700">
                                  {pick('ဘတ်ဂျက်သီးသန့်မရှိသော ကဏ္ဍပေါင်းစုံ', 'Catch-all Pool', lang)}
                                </span>
                              )}
                              {isMulti && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-100">
                                  {pickTpl('ကဏ္ဍ {0} ခု ပေါင်းစပ်', 'Grouped ({0} categories)', lang, budgetCatIds.length)}
                                </span>
                              )}
                            </div>

                            {/* [v7.5.74] Multi-category budget: show every included category as a chip. */}
                            {isMulti && (
                              <div className="flex items-center gap-1 mt-1.5 flex-wrap">
                                {budgetCatIds.map((id) => {
                                  const c = catMap.get(id);
                                  return (
                                    <span
                                      key={id}
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-medium text-[11px]"
                                    >
                                      <span
                                        className="w-2 h-2 rounded-full shrink-0"
                                        style={{ backgroundColor: c?.color || '#94A3B8' }}
                                      />
                                      {(c ? (nameOf(c, lang) || id) : id)}
                                    </span>
                                  );
                                })}
                              </div>
                            )}

                            {/* Mode & Wallet badges */}
                            <div className="flex items-center gap-1.5 mt-1 flex-wrap text-[11px]">
                              {/* Period Badge */}
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 font-semibold border border-emerald-100">
                                <span>{periodLabel}</span>
                              </span>

                              {/* Calc Type Badge */}
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 font-semibold border border-indigo-100">
                                {budget.calcType === 'percentage' ? (
                                  <>
                                    <Percent className="w-3 h-3 text-indigo-500" />
                                    <span>
                                      {pickTpl('ဝင်ငွေ၏ {0}%', '{0}% of Income', lang, budget.value)}
                                    </span>
                                  </>
                                ) : (
                                  <>
                                    <Banknote className="w-3 h-3 text-indigo-500" />
                                    <span>{pick('သတ်မှတ်ငွေ', 'Fixed MMK', lang)}</span>
                                  </>
                                )}
                              </span>

                              {/* Wallet Badge */}
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-medium">
                                <WalletIcon className="w-3 h-3 text-slate-500" />
                                <span>
                                  {wallet
                                    ? (nameOf(wallet, lang))
                                    : (pick('ပိုက်ဆံအိတ်အားလုံး', 'All Wallets', lang))}
                                </span>
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Status Chip */}
                        <div>
                          {isOver ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800">
                              <ShieldAlert className="w-3.5 h-3.5" />
                              <span>
                                {noIncomeBase
                                  ? (pick('ဝင်ငွေမရှိသေးပါ', 'No income to base on', lang))
                                  : (pick('ဘတ်ဂျက်ကျော်လွန်', 'Over Budget', lang))}
                              </span>
                            </span>
                          ) : isNear ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              <span>{pick('၈၀% ရောက်ရှိ', 'Near Limit', lang)}</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                              <CheckCircle className="w-3.5 h-3.5" />
                              <span>{pick('ပုံမှန်အခြေအနေ', 'Within Budget', lang)}</span>
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Amounts Display */}
                      <div className="mt-3 grid grid-cols-2 gap-2 text-xs bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                        <div>
                          <span className="text-slate-400 block text-[11px]">
                            {pick('သုံးစွဲပြီးငွေ:', 'Actual Spent:', lang)}
                          </span>
                          <span className="font-bold text-slate-900 text-sm" title={formatMMK(spent)}>
                            {formatLakhs(spent, lang)}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400 block text-[11px]">
                            {pick('သတ်မှတ်ဘတ်ဂျက်:', 'Budget Limit:', lang)}
                          </span>
                          <span className="font-bold text-slate-900 text-sm" title={formatMMK(limitMMK)}>
                            {formatLakhs(limitMMK, lang)}
                          </span>
                        </div>
                      </div>
                      {/* [v7.6.64] Carried amount: shown only when
                          carry-over added something this period. */}
                      {carriedFromPrevious > 0 && (
                        <p className="mt-2 text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5">
                          {pickTpl('ပြီးခဲ့တဲ့ ကာလက ကျန်ငွေ {0} သယ်လာပါတယ်', 'Carried over {0} unused from the previous period', lang, formatLakhs(carriedFromPrevious, lang))}
                        </p>
                      )}

                      {/* Progress Bar */}
                      <div className="mt-3 space-y-1">
                        <div className="flex items-center justify-between text-xs text-slate-500">
                          <span className="font-semibold">{percent === null ? '—' : `${percent}% ${pick('သုံးစွဲပြီး', 'used', lang)}`}</span>
                          <span>
                            {isOver ? (
                              <span className="text-rose-600 font-bold" title={formatMMK(overAmount)}>
                                +{formatLakhs(overAmount, lang)} {pick('ပိုထွက်', 'over', lang)}
                              </span>
                            ) : (
                              <span className="text-emerald-700 font-medium" title={formatMMK(remaining)}>
                                {pick('ကျန်ငွေ:', 'Left:', lang)} {formatLakhs(remaining, lang)}
                              </span>
                            )}
                          </span>
                        </div>
                        <div className="relative h-2.5 rounded-full bg-slate-100">
                          <div
                            className={`h-full rounded-full transition-all duration-500 ${
                              isOver
                                ? 'bg-rose-500'
                                : isNear
                                ? 'bg-amber-500'
                                : 'bg-emerald-500'
                            }`}
                            style={{ width: `${percent === null ? 100 : Math.min(100, percent)}%` }}
                          />
                          {pace && (
                            <span
                              aria-label={pickTpl('လအတွင်း ယနေ့အထိ မျှော်မှန်းအသုံးစရိတ် {0}%', 'Expected spending pace through today: {0}%', lang, Math.round(pace.expectedPercent))}
                              title={pickTpl('ယနေ့အထိ မျှော်မှန်းအသုံးစရိတ် {0}%', 'Expected by today: {0}%', lang, Math.round(pace.expectedPercent))}
                              className="absolute z-10 top-[-2px] h-3.5 w-0.5 -translate-x-1/2 rounded-full bg-slate-900 ring-1 ring-white"
                              style={{ left: `${pace.expectedPercent}%` }}
                            />
                          )}
                        </div>
                        {pace && (
                          <div className="flex flex-wrap items-center justify-between gap-x-2 text-[10px] leading-4">
                            <span className="text-slate-500">
                              {pickTpl('ယနေ့အထိ မျှော်မှန်းအသုံးစရိတ် {0}%', 'Expected by today: {0}%', lang, Math.round(pace.expectedPercent))}
                            </span>
                            <span className={pace.isAheadOfPace ? 'font-semibold text-amber-700' : 'font-medium text-emerald-700'}>
                              {pace.isAheadOfPace
                                ? pick('အသုံးစရိတ်နှုန်း မြန်နေသည်', 'Spending ahead of pace', lang)
                                : pick('အသုံးစရိတ် အရှိန်ထိန်းနိုင်သည်', 'On or below pace', lang)}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Expandable breakdown for "General & Others" and multi-category budgets */}
                      {(isGeneral || isMulti) && Object.keys(breakdown).length > 0 && (
                        <div className="mt-3 pt-2.5 border-t border-slate-100">
                          <button
                            type="button"
                            onClick={() => setExpandedGeneral(!expandedGeneral)}
                            className="text-[11px] font-semibold text-slate-600 hover:text-slate-900 flex items-center justify-between w-full"
                          >
                            <span>
                              {pickTpl('ပါဝင်သော ကဏ္ဍများ ({0} ခု)', 'Contributing Categories ({0})', lang, Object.keys(breakdown).length)}
                            </span>
                            {expandedGeneral ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                          </button>

                          {expandedGeneral && (
                            <div className="mt-2 space-y-1.5 bg-slate-50 p-2 rounded-lg border border-slate-200/60 text-xs">
                              {Object.entries(breakdown).map(([catId, amt]) => {
                                const subCat = catMap.get(catId);
                                return (
                                  <div
                                    key={catId}
                                    className="flex items-center justify-between text-slate-700 py-0.5"
                                  >
                                    <div className="flex items-center gap-1.5">
                                      <span
                                        className="w-2 h-2 rounded-full"
                                        style={{
                                          backgroundColor:
                                            subCat?.color || '#94A3B8',
                                        }}
                                      />
                                      <span className="truncate max-w-[150px]">
                                        {(subCat ? (nameOf(subCat, lang) || catId) : catId)}
                                      </span>
                                    </div>
                                    <span className="font-semibold" title={formatMMK(Number(amt))}>
                                      {formatLakhs(Number(amt), lang)}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Card Actions Footer */}
                    <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between">
                      <div className="text-[11px] text-slate-400">
                        {budget.calcType === 'percentage' && (
                          <span>
                            {budgetBaseIncome > 0
                              ? (pickTpl('ဝင်ငွေ {0} ၏ {1}%', '{1}% of {0} income', lang, formatLakhs(budgetBaseIncome, lang), budget.value))
                              : (pick('ယခုလ ဝင်ငွေ မရှိသေးပါ', 'No income recorded yet', lang))}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => handleEdit(budget)}
                          className="px-2.5 py-2.5 rounded-lg text-xs font-semibold text-indigo-600 hover:bg-indigo-50 flex items-center gap-1 transition-colors cursor-pointer"
                        >
                          <Edit2 className="w-3 h-3" />
                          <span>{pick('ပြင်ဆင်မည်', 'Edit', lang)}</span>
                        </button>
                        <button
                          onClick={() => setConfirmDeleteCategoryId(budget.categoryId)}
                          className="min-w-9 min-h-9 p-2.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors flex items-center justify-center cursor-pointer"
                          title="Remove budget"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              }
            )}
          </div>
        )}
      </div>
      </>
      )}

      {/* [v7.5.60 S-47] App-styled delete confirm (replaces window.confirm). */}
      {confirmDeleteCategoryId && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-sm rounded-2xl shadow-2xl border border-slate-200 p-5 space-y-4">
            <h3 className="font-bold text-base text-slate-900">
              {pick('ဘတ်ဂျက်ကဏ္ဍ ပယ်ဖျက်မလား?', 'Remove this budget category?', lang)}
            </h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              {pickTpl('“{0}” ဘတ်ဂျက်ကို ပယ်ဖျက်ပါမည်။ ငွေစာရင်းမှတ်တမ်းများ မပျက်ပါ။', 'The “{1}” budget will be removed. Transactions are not affected.', lang, confirmDeleteCategoryId === UNBUDGETED_CATEGORY_ID ? 'အထွေထွေ' : (catMap.get(confirmDeleteCategoryId)?.name || confirmDeleteCategoryId), confirmDeleteCategoryId === UNBUDGETED_CATEGORY_ID ? 'General' : (catMap.get(confirmDeleteCategoryId)?.nameEn || confirmDeleteCategoryId))}
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteCategoryId(null)}
                className="px-4 py-2.5 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                {pick('မလုပ်တော့ပါ', 'Cancel', lang)}
              </button>
              <button
                type="button"
                onClick={() => { onDeleteBudget(confirmDeleteCategoryId); setConfirmDeleteCategoryId(null); }}
                className="px-4 py-2.5 rounded-xl text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 cursor-pointer"
              >
                {pick('ပယ်ဖျက်မည်', 'Remove', lang)}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Budget Modal for Adding & Editing */}
      <BudgetModal
        isOpen={isModalOpen}
        editingBudget={editingBudget}
        budgets={budgets}
        categories={categories}
        wallets={wallets}
        monthlyIncome={monthlyIncomeAllWallets}
        lang={lang}
        onClose={() => {
          setIsModalOpen(false);
          setEditingBudget(null);
        }}
        onSubmit={handleSaveModal}
      />

      {/* Gamified Financial Health Details Modal */}
      <FinancialHealthModal
        isOpen={isHealthModalOpen}
        onClose={() => setIsHealthModalOpen(false)}
        health={healthResult}
        lang={lang}
      />
    </div>
  );
};
