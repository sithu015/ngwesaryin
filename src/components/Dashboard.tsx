import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  ArrowDownLeft, ArrowUpRight, HandCoins, AlertCircle,
  Calendar, ChevronRight, ChevronDown, RefreshCw,
  Eye, EyeOff, HelpCircle, Users, Coins, AlertTriangle, X, Copy, Clock3,
} from 'lucide-react';
import {
  JadeNavIcon,
  JadeHealthIcon,
  JadeQuickBolt,
  JadeStreakFlame,
  JadeTrophyEmblem,
  JadeWalletIcon,
} from './icons/JadeReserveIcons';
import { BudgetConfig, Category, Debt, FuelLog, PlanType, Transaction, VehicleMaintenance, Wallet as WalletType } from '../types';
import { formatMMK, formatLakhs, formatShortDate, isOverdue, getAmountDisplayMode } from '../utils/formatters';
import { convertToMMK, formatCurrency, getCurrencyInfo } from '../utils/currency';
import { CategoryIcon } from './CategoryIcon';
import { MultiWalletSelector } from './MultiWalletSelector';
import { SmartCalendarCard } from './SmartCalendarCard';
import { Toast } from './Toast';
import { useAuth } from '../context/AuthContext';
import { usePreferences } from '../context/PreferencesContext';
import { computeDailyStreak } from '../features/achievements/badges';
import { buildWalletMap, isWalletMatch, isTransferTransaction, convertTxToMMK as sharedConvertTxToMMK, isSharedWallet } from '../utils/walletBalance';
import { calculateFinancialHealth, isReconcileTransaction, type FinancialHealthTier } from '../utils/financialHealth';
import { FinancialHealthModal } from './FinancialHealthModal';
import { TrialStrip } from './TrialStrip';
import { FirstStepsOnboardingCard } from './help/FirstStepsOnboardingCard';
import { t, type Lang } from '../utils/i18n';
import { nameOf, pick, pickTpl, textOf } from '../utils/i18nText';
import { getMonthNames, getWeekdayNames } from '../utils/monthLabels';
import { useExchangeRateSnapshot } from '../hooks/useExchangeRateSnapshot';
import { FxRateNotice } from './FxRateNotice';
import { canDuplicateTransaction } from '../utils/transactionDuplicate';

interface DashboardProps {
  transactions: Transaction[];
  debts: Debt[];
  wallets: WalletType[];
  categories: Category[];
  budgets?: BudgetConfig[];
  // [v7.6.20] Fuel logs for the Smart Calendar day detail (optional:
  // absent keeps the pre-7.6.20 detail lines).
  fuelLogs?: FuelLog[];
  maintenanceLogs?: VehicleMaintenance[];
  plan: PlanType;
  lang: Lang;
  onAddTransaction: (type: 'income' | 'expense') => void;
  onAddDebt: () => void;
  onSelectTab: (tab: string) => void;
  onOpenTransaction?: (transaction: Transaction) => void;
  onDuplicateTransaction?: (transaction: Transaction) => void;
  onOpenUpgrade: () => void;
  // [v7.6.69] ONE global wallet pick held by App: the Hero reads
  // and writes the same triple every view uses. A pick here is
  // the pick everywhere; the reporting callback is gone.
  selectedWalletId: string;
  selectedWalletIds: string[];
  hasExplicitWalletSelection: boolean;
  onChangeSelectedWalletIds: (ids: string[]) => void;
  onExplicitSelection?: () => void;
  onOpenAccountModal?: () => void;
  onClearAllData?: () => void;
  onExportJson?: () => void;
  onImportJson?: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onManualSync?: () => void;
  cloudTxIds?: Set<string>;
  // [v7.5.56] Per-viewer Separate choice for shared wallets, keyed by
  // shared wallet doc id (sharedDocId, else wallet id). Loaded/saved by
  // the owner of the user doc; when absent, the wallet's own
  // includeInTotals applies. Wired by the parent when available.
}

type TimeFilterOption = 'all' | 'this_month' | 'last_month' | 'this_week' | 'last_30' | 'this_year' | 'custom';

export const Dashboard: React.FC<DashboardProps> = ({
  transactions, debts, wallets, categories, plan,
  fuelLogs,
  maintenanceLogs = [],
  lang,
  onAddTransaction, onAddDebt, onSelectTab, onOpenUpgrade,
  onOpenTransaction, onDuplicateTransaction,
  selectedWalletId, selectedWalletIds, hasExplicitWalletSelection,
  onChangeSelectedWalletIds, onExplicitSelection,
}) => {
  const { user, isSyncing, syncDataToCloud, invitedWorkspaces, sharedWalletScopeOverrides: ctxScopeOverrides } = useAuth();
  const ratesSnapshot = useExchangeRateSnapshot();
  // [v7.5.56] Scope overrides come from AuthContext (loaded from the
  // viewer's own user doc by the context). Absent, the wallet's own
  // includeInTotals applies.
  const scopeOverrides = ctxScopeOverrides ?? {};

  const [timeFilter, setTimeFilter] = useState<TimeFilterOption>('this_month');
  // [v7.6.46] Hero hide-balance eye: LOCAL state, mirroring the
  // Records card's eye exactly — independent per tab, not shared,
  // not persisted. Toggles only this Hero card's amounts.
  const { hideBalances: globalHideBalances, setHideBalances: setGlobalHideBalances, openHelp, powerModules } = usePreferences();
  const [heroBalanceHidden, setHeroBalanceHidden] = useState(false);
  useEffect(() => {
    setHeroBalanceHidden(globalHideBalances);
  }, [globalHideBalances]);
  const dailyStreak = useMemo(() => computeDailyStreak(transactions), [transactions]);
  const [customRange, setCustomRange] = useState<{ from: string; to: string } | null>(null);
  const [isPeriodDropdownOpen, setIsPeriodDropdownOpen] = useState(false);
  const [tempFrom, setTempFrom] = useState('');
  const [tempTo, setTempTo] = useState('');
  const periodDropdownRef = useRef<HTMLDivElement>(null);
  // [v7.6.69] The wallet pick is the global triple from App (props
  // above), not local state. The explicit-selection flag still
  // tells the untouched default (included-only) apart from an
  // explicit Select All: [] is the untouched default, never a
  // selection — the flag is set only by an explicit user pick.

  // [v7.5.2] Currency-breakdown drill-down modal (Q4a=C)
  const [showCurrencyBreakdown, setShowCurrencyBreakdown] = useState<boolean>(false);
  const [isHealthModalOpen, setIsHealthModalOpen] = useState<boolean>(false);

  // [v7.5.60 S14] Inline toast for validation/sync errors (was native
  // alert() — a system dialog on phones). Rendered at the bottom.
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const handleSetTimeFilter = (f: TimeFilterOption) => {
    setTimeFilter(f);
    if (f !== 'custom') setCustomRange(null);
  };

  const openPeriodDropdown = () => {
    if (!isPeriodDropdownOpen) {
      setTempFrom(customRange?.from || '');
      setTempTo(customRange?.to || '');
    }
    setIsPeriodDropdownOpen((v) => !v);
  };

  const applyCustomRange = () => {
    if (!tempFrom || !tempTo) {
      setToastMessage(pick('ရက်စွဲ နှစ်ခုလုံး ဖြည့်ပါ', 'Please fill both dates', lang));
      return;
    }
    if (tempFrom > tempTo) {
      setToastMessage(pick('စတင်ရက် သည် ဆုံးရက် ထက် မကြီးရပါ', 'From cannot be after To', lang));
      return;
    }
    setCustomRange({ from: tempFrom, to: tempTo });
    setTimeFilter('custom');
    setIsPeriodDropdownOpen(false);
  };

  // [v7.5.68 R9] Escape closes the period dropdown (click-outside
  // and option-select already did; keyboard users had no way out).
  useEffect(() => {
    if (!isPeriodDropdownOpen) return;
    const h = (e: MouseEvent) => {
      if (periodDropdownRef.current && !periodDropdownRef.current.contains(e.target as Node)) {
        setIsPeriodDropdownOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsPeriodDropdownOpen(false);
    };
    document.addEventListener('mousedown', h);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', h);
      document.removeEventListener('keydown', onKey);
    };
  }, [isPeriodDropdownOpen]);

  const getTimeFilterLabel = (f: TimeFilterOption, r: { from: string; to: string } | null, l: Lang) => {
    switch (f) {
      case 'this_week': return l === 'my' ? 'ဒီအပတ်' : 'This Week';
      case 'last_30':   return l === 'my' ? '၃၀ ရက်' : 'Last 30';
      // [v7.5.66] 'last_month' (ယခင်လ) — was missing from the dropdown.
      case 'last_month': return l === 'my' ? 'ယခင်လ' : 'Last Month';
      case 'this_year': return l === 'my' ? 'ဒီနှစ်' : 'This Year';
      case 'custom': {
        if (!r) return pick('စိတ်ကြိုက်', 'Custom', l);
        // [v7.5.55] DD/MM, not MM-DD.
        const ddmm = (s: string) => s.slice(8, 10) + '/' + s.slice(5, 7);
        return ddmm(r.from) + ' – ' + ddmm(r.to);
      }
      case 'all':       return l === 'my' ? 'တစ်သက်တာ' : 'All Time';
      default:          return pick('ယခုလ', 'This Month', l);
    }
  };

  const dateBounds = useMemo(() => {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth();
    const d = now.getDate();
    const toStr = (dt: Date) => {
      const yy = dt.getFullYear();
      const mm = String(dt.getMonth() + 1).padStart(2, '0');
      const dd = String(dt.getDate()).padStart(2, '0');
      return yy + '-' + mm + '-' + dd;
    };
    switch (timeFilter) {
      case 'all': return null;
      case 'this_month': return { from: y + '-' + String(m + 1).padStart(2, '0') + '-01', to: toStr(now) };
      // [v7.5.66] Previous month, first day through last day. January
      // works: new Date(y, -1, 1) = Dec 1 of the prior year and
      // new Date(y, 0, 0) = Dec 31 of the prior year.
      case 'last_month': { const first = new Date(y, m - 1, 1); const last = new Date(y, m, 0); return { from: toStr(first), to: toStr(last) }; }
      case 'this_week': {
        const day = now.getDay();
        const diff = day === 0 ? 6 : day - 1;
        const monday = new Date(now);
        monday.setDate(d - diff);
        return { from: toStr(monday), to: toStr(now) };
      }
      case 'last_30': {
        const start = new Date(now);
        start.setDate(d - 29);
        return { from: toStr(start), to: toStr(now) };
      }
      case 'this_year': return { from: y + '-01-01', to: toStr(now) };
      case 'custom':    return customRange;
      default:          return null;
    }
  }, [timeFilter, customRange]);

  const getWalletOwnerName = useCallback((w: WalletType): string => {
    if (w.ownerName) return w.ownerName;
    if (w.ownerEmail) return w.ownerEmail;
    // Owner name may only be known via the invited-workspace list.
    const ws = (invitedWorkspaces || []).find((x) => x.uid === w.ownerUid);
    return ws?.displayName || ws?.email || '';
  }, [invitedWorkspaces]);
  // [v7.5.56] Effective include-in-totals for ONE wallet: for a shared
  // wallet the viewer's own override (keyed by shared doc id) wins when
  // set; otherwise the wallet's includeInTotals. Own wallets use
  // includeInTotals as before.
  const effectiveIncludeInTotals = useCallback((w: WalletType): boolean => {
    if (isSharedWallet(w)) {
      const key = w.sharedDocId || w.originalId || w.id;
      const ov = scopeOverrides?.[key] ?? scopeOverrides?.[w.id];
      if (typeof ov === 'boolean') return ov;
    }
    return w.includeInTotals !== false;
  }, [isSharedWallet, scopeOverrides]);

  const scopedWallets = useMemo(() => {
    // [v7.5.56] ONE effective scope (finding 15): an explicit "Select All"
    // selects ALL wallets (Separate included); a manual subset uses
    // exactly that subset. Only the untouched default is included-only.
    if (hasExplicitWalletSelection && wallets.length > 0 && selectedWalletIds.length === wallets.length) {
      return wallets;
    }
    if (selectedWalletIds.length > 0 && selectedWalletIds.length < wallets.length) {
      return wallets.filter((w) => selectedWalletIds.some((s) => isWalletMatch(w, s)));
    }
    if (selectedWalletId !== 'all') {
      const t = wallets.find((w) => isWalletMatch(w, selectedWalletId));
      return t ? [t] : wallets;
    }
    // [v7.5.55] Default scope is included-only: wallets with
    // includeInTotals === false ("Separate") are excluded from all Dashboard
    // aggregates (balance, income, expense, net). The old dataScope branches
    // (separate/included/personal/shared) were dead code — dataScope is
    // always 'all', nothing in the UI ever sets another scope.
    // [v7.5.56] Shared wallets honour the viewer's own override above.
    return wallets.filter((w) => effectiveIncludeInTotals(w));
  }, [wallets, selectedWalletId, selectedWalletIds, hasExplicitWalletSelection, effectiveIncludeInTotals]);

  const scopedTransactions = useMemo(() => {
    if (selectedWalletIds.length > 0 && selectedWalletIds.length < wallets.length) {
      return transactions.filter((t) => scopedWallets.some((w) => isWalletMatch(w, t.walletId)));
    }
    if (selectedWalletId !== 'all') {
      const t = wallets.find((w) => isWalletMatch(w, selectedWalletId));
      if (!t) return transactions;
      return transactions.filter((tx) => isWalletMatch(t, tx.walletId));
    }
    // [v7.5.55] No 'all' shortcut: filter by scopedWallets so income /
    // expense / net use the same wallet scope as the header count and the
    // balance (was: ALL transactions, including Separate wallets).
    return transactions.filter((t) => scopedWallets.some((w) => isWalletMatch(w, t.walletId)));
  }, [transactions, scopedWallets, selectedWalletId, selectedWalletIds, wallets]);

  const filteredTransactions = useMemo(() => {
    if (!dateBounds) return scopedTransactions;
    const { from, to } = dateBounds;
    return scopedTransactions.filter((t) => t.date && t.date >= from && t.date <= to);
  }, [scopedTransactions, dateBounds]);

  const catMap = useMemo(() => new Map<string, Category>(categories.map((c) => [c.id, c])), [categories]);
  const walletMap = useMemo(() => buildWalletMap(wallets), [wallets]);

  const convertTxToMMK = useCallback((t: Transaction) =>
    sharedConvertTxToMMK(walletMap, wallets, t), [walletMap, wallets]);

  const convertDebtToMMK = useCallback((d: Debt) => {
    let w = walletMap.get(d.walletId);
    if (!w) w = wallets.find((wall) => isWalletMatch(wall, d.walletId));
    const rem = Math.max(0, d.totalAmount - d.paidAmount);
    return convertToMMK(rem, w?.currency, w?.exchangeRate);
  }, [walletMap, wallets]);

  const isSingleWalletScoped =
    selectedWalletId !== 'all' ||
    (selectedWalletIds.length > 0 && selectedWalletIds.length < wallets.length);

  const totalIncome = useMemo(() => filteredTransactions.filter((t) => {
    if (t.type !== 'income') return false;
    if (isReconcileTransaction(t)) return false; // [v7.6.73] Reconcile lines are visible but never counted.
    if (isTransferTransaction(t)) return isSingleWalletScoped && (t.transferType === 'transfer_in' || t.walletId === selectedWalletId);
    return true;
  }).reduce((s, t) => s + convertTxToMMK(t), 0), [filteredTransactions, convertTxToMMK, isSingleWalletScoped, selectedWalletId]);

  const totalExpense = useMemo(() => filteredTransactions.filter((t) => {
    if (t.type !== 'expense') return false;
    if (isReconcileTransaction(t)) return false; // [v7.6.73] Reconcile lines are visible but never counted.
    if (isTransferTransaction(t)) return isSingleWalletScoped && (t.transferType === 'transfer_out' || t.walletId === selectedWalletId);
    return true;
  }).reduce((s, t) => s + convertTxToMMK(t), 0), [filteredTransactions, convertTxToMMK, isSingleWalletScoped, selectedWalletId]);

  const netSavings = totalIncome - totalExpense;

  const totalWalletBalance = scopedWallets.reduce(
    (s, w) => s + convertToMMK(w.balance, w.currency, w.exchangeRate), 0
  );

  // [v7.5.56] Hero shared/own split (finding 24): balance of the shared
  // wallets currently in scope, vs the rest. All three aggregates (header
  // count, balance, income/expense) already derive from scopedWallets.
  const sharedWalletsInScope = useMemo(
    () => scopedWallets.filter((w) => isSharedWallet(w)),
    [scopedWallets, isSharedWallet]
  );
  const sharedWalletBalance = useMemo(
    () => sharedWalletsInScope.reduce((s, w) => s + convertToMMK(w.balance, w.currency, w.exchangeRate), 0),
    [sharedWalletsInScope]
  );
  const ownWalletBalance = totalWalletBalance - sharedWalletBalance;

  // [v7.5.2] Group scoped wallets by currency.
  const currencyBreakdownData = useMemo(() => {
    const map: Record<string, { code: string; total: number; count: number; totalMMK: number; flag: string; symbol: string; sharedTotalMMK: number; sharedCount: number; sharedNames: string[] }> = {};
    scopedWallets.forEach((w) => {
      const code = (w.currency || 'MMK').toUpperCase();
      if (!map[code]) {
        const info = getCurrencyInfo(code);
        map[code] = { code, total: 0, count: 0, totalMMK: 0, flag: info.flag, symbol: info.symbol, sharedTotalMMK: 0, sharedCount: 0, sharedNames: [] };
      }
      const rowMMK = convertToMMK(w.balance, w.currency, w.exchangeRate);
      map[code].total += w.balance;
      map[code].count += 1;
      map[code].totalMMK += rowMMK;
      // [v7.5.56] Shared/own split per currency + 🤝 owner badges (findings 24/25).
      if (isSharedWallet(w)) {
        map[code].sharedTotalMMK += rowMMK;
        map[code].sharedCount += 1;
        const owner = getWalletOwnerName(w);
        map[code].sharedNames.push(`🤝 ${nameOf(w, lang)}${owner ? ` (${owner})` : ''}`);
      }
    });
    return Object.values(map).sort((a, b) => b.totalMMK - a.totalMMK);
  }, [scopedWallets, isSharedWallet, getWalletOwnerName, lang]);

  const activeDebts = debts.filter((d) => d.status === 'active');

  // [v7.5.60 S2] Debts follow the same wallet scope as the balance: a debt
  // tied to a Separate (out-of-scope) wallet must not move the health
  // badge or appear in the reminders. Debts with no wallet id are not
  // tied to any wallet, so they stay included.
  const scopedActiveDebts = useMemo(
    () => activeDebts.filter((d) => !d.walletId || scopedWallets.some((w) => isWalletMatch(w, d.walletId))),
    [activeDebts, scopedWallets]
  );

  // [v7.6.75] Hero financial-health badge follows the SELECTED
  // period: its income/expense inputs are totalIncome/totalExpense —
  // the same period-filtered (filteredTransactions) sums as the hero
  // in/out/net row beside it, with the same transfer + reconcile
  // exclusions — so the badge always explains the row it sits under.
  // The balance argument stays all-time (totalWalletBalance), per
  // the S1 comment above: only the flow inputs follow the period.
  // Reuses the Analytics health tiers — no new scoring;
  // calculateFinancialHealth is untouched.
  const heroHealth = useMemo(() => {
    const totalPayable = scopedActiveDebts
      .filter((d) => d.type === 'payable')
      .reduce((s, d) => s + convertDebtToMMK(d), 0);
    const totalReceivable = scopedActiveDebts
      .filter((d) => d.type === 'receivable')
      .reduce((s, d) => s + convertDebtToMMK(d), 0);
    return calculateFinancialHealth(totalIncome, totalExpense, totalPayable, totalReceivable, totalWalletBalance);
  }, [totalIncome, totalExpense, scopedActiveDebts, convertDebtToMMK, totalWalletBalance]);

  // [v7.5.57] Balance number color on the dark hero, by health tier.
  const heroHealthText: Record<FinancialHealthTier, string> = {
    super_surplus: 'text-[#6EE7B7]',
    perfect: 'text-[#34D399]',
    good: 'text-emerald-200',
    moderate: 'text-amber-300',
    caution: 'text-orange-300',
    critical: 'text-rose-400',
    negative: 'text-rose-400',
    no_data: 'text-white',
  };

  const urgentDebts = scopedActiveDebts
    .filter((d) => d.dueDate)
    .sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''))
    .slice(0, 3);

  const recentTransactions = useMemo(
    () => [...scopedTransactions]
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt || b.id.localeCompare(a.id))
      .slice(0, 5),
    [scopedTransactions],
  );

  // [v7.5.55] Hardcoded Myanmar/English names: some phone browsers lack the
  // Intl 'my-MM' locale and fall back to English.
  const daysMy = ['တနင်္ဂနွေ', 'တနင်္လာ', 'အင်္ဂါ', 'ဗုဒ္ဓဟူး', 'ကြာသပတေး', 'သောကြာ', 'စနေ'];
  const daysEn = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const monthsMy = ['ဇန်နဝါရီ', 'ဖေဖော်ဝါရီ', 'မတ်', 'ဧပြီ', 'မေ', 'ဇွန်', 'ဇူလိုင်', 'သြဂုတ်', 'စက်တင်ဘာ', 'အောက်တိုဘာ', 'နိုဝင်ဘာ', 'ဒီဇင်ဘာ'];
  const monthsEnShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const todayDate = new Date();
  const todayStr = pickTpl('{0}၊ {1} {2} ရက်', '{3}, {2} {4}', lang, getWeekdayNames(lang)[todayDate.getDay()], getMonthNames(lang)[todayDate.getMonth()], todayDate.getDate(), daysEn[todayDate.getDay()], monthsEnShort[todayDate.getMonth()]);

  // [v7.5.60 S1] The hero income/expense/net row is for the SELECTED
  // period while the balance is all-time — label the period on the row
  // itself so the two numbers are never confused.
  const periodLabel = timeFilter === 'this_month'
    ? (pickTpl('ယခုလ ({0})', 'This Month ({1})', lang, getMonthNames(lang)[todayDate.getMonth()], monthsEnShort[todayDate.getMonth()]))
    : getTimeFilterLabel(timeFilter, customRange, lang);

  // [v7.5.60 E-S68] A wallet balance alone (no income/expense/debt
  // records at all) scores a false "100% perfect" — show the no-data
  // state instead of a score the user never earned.
  const heroHasNoData =
    heroHealth.metrics.totalIncome === 0 &&
    heroHealth.metrics.totalExpense === 0 &&
    heroHealth.metrics.totalPayableDebt === 0 &&
    heroHealth.metrics.totalReceivableDebt === 0;

  // [v7.5.55] Pass the real plan (was hardcoded 'free') and surface a failed
  // sync instead of silently swallowing the false return.
  const handleManualSync = async () => {
    if (user && syncDataToCloud) {
      const ok = await syncDataToCloud(transactions, debts, wallets, categories, [], plan);
      if (!ok) {
        setToastMessage(pick('Cloud သို့ သိမ်းဆည်း၍ မရပါ။ ထပ်မံ ကြိုးစားပါ။', 'Could not sync to cloud. Please try again.', lang));
      }
    }
  };

  return (
    // [v7.5.75] Tighter vertical rhythm (space-y-2.5, was 3.5) so more
    // of Home is visible without scrolling; no content removed.
    // [v7.6.42] space-y-2 — measured first-viewport waste, gaps only.
    <div className="space-y-2">
      {/* [v7.5.98] Trial strip FIRST, before HEADER: the 3-month free
          Premium offer is visible the moment Home loads. Renders null
          for Premium / claimed / over-30-day accounts. */}
      <TrialStrip plan={plan} lang={lang} onOpenUpgrade={onOpenUpgrade} />
      {/* HEADER */}
      <div className="flex items-center justify-between gap-1.5">
        <div className="min-w-0 flex-1">
          <div className="text-sm font-bold tracking-tight text-slate-900 truncate">{todayStr}</div>
        </div>
        <div className="shrink-0 min-w-0 max-w-[42%] sm:max-w-none sm:w-auto sm:min-w-[180px]">
          <MultiWalletSelector
            wallets={wallets}
            selectedWalletIds={selectedWalletIds}
            onChangeSelectedWalletIds={(ids) => { onChangeSelectedWalletIds(ids); }}
            onExplicitSelection={onExplicitSelection}
            lang={lang}
            compact
          />
        </div>
      </div>

      <FxRateNotice wallets={scopedWallets} snapshot={ratesSnapshot} lang={lang} />

      {/* Desktop Adaptive 2-Column Workspace (1-column stack on Mobile/Portrait Tablet) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 lg:gap-5 items-start">
      <div className="lg:col-span-7 space-y-2.5 min-w-0">

      {/* Progressive first-time onboarding guide — automatically retires once
          user records 3+ entries or manually hides it, keeping daily UX calm. */}
      <FirstStepsOnboardingCard
        lang={lang}
        walletsCount={wallets.length}
        transactionsCount={transactions.length}
        onAddWallet={() => onSelectTab('wallets')}
        onAddFirstRecord={() => onAddTransaction('expense')}
      />

      {/* HERO — [v7.5.68 R1] amount/advice leading loosened so Burmese descenders clear the pill below. [v7.5.75] p-5→p-4 and tighter mt gaps; amount size, leading and all info unchanged. [v7.6.42] p-4→p-3.5, badge/period mt tightened; amount leading untouched. */}
      <div className="bg-gradient-to-br from-[#081E19] via-[#0E342B] to-[#0B2620] border border-emerald-400/20 rounded-2xl p-3.5 text-white shadow-md">
        <div className="flex items-center gap-1.5 sm:gap-2">
          <div className="text-[10px] sm:text-[11px] uppercase tracking-wider text-slate-300 font-bold min-w-0 truncate">
            {pick('စုစုပေါင်း လက်ကျန်', 'Total Balance', lang)}
          </div>
          <div className="ml-auto flex items-center gap-1 sm:gap-1.5 shrink-0">
            {/* [v7.6.50] Period + sync moved here from the header toolbar
                (the empty gap between the label and the eye), restyled
                to the dark Hero. [v7.5.55] The period-dropdown
                outside-click ref wraps ONLY the period control, so the
                period dropdown and the wallet popover never overlap.
                The popover aligns right so it never overflows the card
                on a phone. */}
            <div className="relative min-w-0" ref={periodDropdownRef}>
              <button
                type="button"
                onClick={openPeriodDropdown}
                className="px-2 sm:px-2.5 py-1.5 min-h-11 text-xs font-bold rounded-lg bg-white/10 hover:bg-white/20 border border-white/20 flex items-center gap-1 sm:gap-1.5 transition-colors cursor-pointer min-w-0"
              >
                <Calendar className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                <span className="text-white truncate max-w-[96px] sm:max-w-none">{getTimeFilterLabel(timeFilter, customRange, lang)}</span>
                <ChevronDown className="w-3 h-3 text-slate-400 shrink-0" />
              </button>
              {isPeriodDropdownOpen && (
                <div className="absolute top-full mt-1 right-0 z-40 bg-white border border-slate-200 rounded-2xl shadow-xl p-2 min-w-[230px]">
                  {(['this_month', 'last_month', 'all', 'this_week', 'last_30', 'this_year'] as const).map((f) => (
                    <button
                      key={f} type="button"
                      onClick={() => { handleSetTimeFilter(f); setIsPeriodDropdownOpen(false); }}
                      className={'w-full text-left px-3 py-2 text-xs font-medium rounded-xl transition-colors cursor-pointer ' +
                        (timeFilter === f ? 'bg-emerald-50 text-emerald-800 font-bold' : 'text-slate-700 hover:bg-slate-100')}
                    >{getTimeFilterLabel(f, null, lang)}</button>
                  ))}
                  <div className="border-t border-slate-100 my-1.5" />
                  <div className="px-2 pb-1">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                      {pick('စိတ်ကြိုက်', 'Custom', lang)}
                    </div>
                    <input type="date" value={tempFrom} onChange={(e) => setTempFrom(e.target.value)}
                      className="w-full mb-1.5 px-2 py-2 text-base border border-slate-200 rounded-lg focus:border-emerald-500 outline-none" />
                    <input type="date" value={tempTo} onChange={(e) => setTempTo(e.target.value)}
                      className="w-full mb-2 px-2 py-2 text-base border border-slate-200 rounded-lg focus:border-emerald-500 outline-none" />
                    <button type="button" onClick={applyCustomRange}
                      className="w-full py-1.5 bg-[#0B2620] hover:bg-[#0E342B] text-white text-xs font-bold rounded-lg cursor-pointer">
                      {pick('အသုံးပြုမည်', 'Apply', lang)}
                    </button>
                  </div>
                </div>
              )}
            </div>
            {user && (
              <button type="button" onClick={handleManualSync} disabled={isSyncing}
                className="min-w-11 min-h-11 p-2 rounded-lg bg-white/10 hover:bg-white/20 border border-white/20 text-white transition-colors cursor-pointer flex items-center justify-center shrink-0"
                title="Sync">
                <RefreshCw className={'w-3.5 h-3.5 ' + (isSyncing ? 'animate-spin' : '')} />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              const next = !heroBalanceHidden;
              setHeroBalanceHidden(!heroBalanceHidden);
              setGlobalHideBalances(next);
            }}
            className="min-h-[44px] min-w-[44px] p-2.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/20 text-white transition-colors cursor-pointer flex items-center justify-center shrink-0"
            aria-label={heroBalanceHidden ? pick('လက်ကျန်ကို ပြမည်', 'Show balance', lang) : pick('လက်ကျန်ကို ဝှက်မည်', 'Hide balance', lang)}
            title={heroBalanceHidden ? pick('လက်ကျန်ကို ပြမည်', 'Show balance', lang) : pick('လက်ကျန်ကို ဝှက်မည်', 'Hide balance', lang)}
          >
            {heroBalanceHidden ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        </div>
        <button
          type="button"
          onClick={() => { if (!heroBalanceHidden) setShowCurrencyBreakdown(true); }}
          className={`text-3xl sm:text-4xl font-black mt-1 tracking-tight leading-[1.4] flex items-center gap-2 hover:opacity-90 transition-opacity cursor-pointer group text-left ${heroHealthText[heroHealth.tier]}`}
          title={heroBalanceHidden ? (pick('ငွေကြေး အလိုက် ကြည့်ရန် နှိပ်ပါ', 'Tap for currency breakdown', lang)) : (pick('ငွေကြေး အလိုက် ကြည့်ရန် နှိပ်ပါ • ', 'Tap for currency breakdown • ', lang)) + formatMMK(totalWalletBalance)}
        >
          <span>{heroBalanceHidden ? '••••' : formatLakhs(totalWalletBalance, lang)}</span>
          <ChevronRight className="w-5 h-5 opacity-60 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all shrink-0" />
        </button>
        {/* [v7.5.57] Health badge + one-line advice; taps open the full health detail. */}
        <button
          type="button"
          onClick={() => setIsHealthModalOpen(true)}
          className="mt-1 flex flex-col items-start gap-1 text-left cursor-pointer group"
          title={pick('ငွေကြေးကျန်းမာမှု အသေးစိတ်ကြည့်ရန် နှိပ်ပါ', 'Tap to view financial health details', lang)}
        >
          <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold ${heroHasNoData ? 'bg-slate-600 text-white border border-slate-400/60' : heroHealth.theme.badgeBg}`}>
            <JadeHealthIcon
              tier={heroHasNoData ? 'no_data' : heroHealth.tier}
              className="w-3.5 h-3.5 shrink-0"
            />
            {heroHasNoData
              ? (pick('ဒေတာ မလုံလောက်သေးပါ', 'Not enough data yet', lang))
              : (<>{textOf(heroHealth.shortTitle, lang)}
                {heroHealth.scoreDisplay !== '—' ? ` • ${heroHealth.scoreDisplay}` : ''}</>)}
          </span>
          <span className="text-[11px] text-slate-300 font-medium leading-relaxed">
            {textOf(heroHealth.advice, lang)}
          </span>
        </button>
        {/* [v7.5.56] Hero shared split (finding 24). */}
        {sharedWalletsInScope.length > 0 && (
          <div className="text-[11px] text-emerald-200 mt-1 font-semibold flex items-center gap-1">
            <Users className="w-3 h-3 text-emerald-300 shrink-0" />
            <span>
              {pickTpl('🤝 မျှဝေထားသော အိတ် {0} ပါဝင်', '🤝 Includes {0} from shared wallets', lang, heroBalanceHidden ? '••••' : formatLakhs(sharedWalletBalance, lang)).replace(/^🤝\s*/u, '')}
            </span>
          </div>
        )}
        {currencyBreakdownData.length > 1 && (
          <div className="text-[10px] text-slate-300 mt-1 font-medium leading-relaxed flex items-center gap-1">
            <Coins className="w-3 h-3 text-amber-300 shrink-0" />
            <span>
              {pickTpl('👆 နှိပ်၍ ငွေကြေး {0} မျိုး ခွဲခြမ်းကြည့်ပါ', 'Tap to view {0} currency breakdown', lang, currencyBreakdownData.length).replace(/^👆\s*/u, '')}
            </span>
          </div>
        )}
        {/* [v7.5.60 S1] Period label for the income/expense/net row. */}
        <div className="text-[11px] font-semibold text-slate-400 mt-1.5">
          {periodLabel} · {pick('ဝင်ငွေ / ထွက်ငွေ', 'Income / Expense', lang)}
        </div>
        <div className="flex items-center gap-4 mt-1 text-xs flex-wrap">
          <span className="flex items-center gap-1 text-emerald-400 font-bold">
            <ArrowDownLeft className="w-3.5 h-3.5" /><span title={heroBalanceHidden ? undefined : formatMMK(totalIncome)}>{heroBalanceHidden ? '••••' : `+${formatLakhs(totalIncome, lang)}`}</span>
          </span>
          <span className="flex items-center gap-1 text-rose-400 font-bold">
            <ArrowUpRight className="w-3.5 h-3.5" /><span title={heroBalanceHidden ? undefined : formatMMK(totalExpense)}>{heroBalanceHidden ? '••••' : `-${formatLakhs(totalExpense, lang)}`}</span>
          </span>
          <span className={'font-bold ' + (netSavings >= 0 ? 'text-emerald-300' : 'text-rose-300')}>
            {pick('အသားတင်', 'Net', lang)}: <span title={heroBalanceHidden ? undefined : formatMMK(netSavings)}>{heroBalanceHidden ? '••••' : `${netSavings >= 0 ? '+' : ''}${formatLakhs(netSavings, lang)}`}</span>
          </span>
        </div>
      </div>

      {/* QUICK ACTIONS */}
      <div className="grid grid-cols-3 gap-2">
        <button type="button" onClick={() => onAddTransaction('income')}
          className="min-h-10 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 active:scale-95 transition cursor-pointer">
          <ArrowDownLeft className="w-4 h-4" />{pick('ဝင်ငွေ', 'Income', lang)}
        </button>
        <button type="button" onClick={() => onAddTransaction('expense')}
          className="min-h-10 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 active:scale-95 transition cursor-pointer">
          <ArrowUpRight className="w-4 h-4" />{pick('ထွက်ငွေ', 'Expense', lang)}
        </button>
        <button type="button" onClick={onAddDebt}
          className="min-h-10 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-bold text-xs flex items-center justify-center gap-1.5 active:scale-95 transition cursor-pointer">
          <HandCoins className="w-4 h-4" />{pick('အကြွေး', 'Debt', lang)}
        </button>
      </div>

      {/* Quick Access Grid — accounting-first shortcuts (no Pricing/Plans clutter) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-1.5 md:hidden">
        <div className="flex items-center justify-between mb-1 px-1">
          <h3 className="font-bold text-[12px] text-slate-900 flex items-center gap-1.5">
            <JadeQuickBolt className="w-4 h-4 text-emerald-600 shrink-0" />
            {pick('အမြန် ဝင်ရောက်ရန်', 'Quick Access', lang)}
          </h3>
        </div>

        <div className="grid grid-cols-3 sm:grid-cols-6 gap-1">
          {/* 1. Reports (Primary Deep Forest highlight) */}
          <button type="button" onClick={() => onSelectTab('reports')}
            className="flex flex-col items-center gap-1 px-1 py-1.5 rounded-xl bg-[#EAF0EC] hover:bg-emerald-100/80 border border-emerald-200/80 transition-all active:scale-95 cursor-pointer">
            <div className="w-7 h-7 rounded-full bg-[#0B2620] text-[#34D399] flex items-center justify-center shadow-xs">
              <JadeNavIcon name="reports" active className="w-3.5 h-3.5" />
            </div>
            <span className="text-[10px] font-bold text-[#0B2620] leading-relaxed text-center">
              {t('nav.reports', lang)}
            </span>
          </button>

          {/* 2. Budget when Shops holds the bottom bar slot, else Categories (avoid duplicating bottom-bar Budget) */}
          {powerModules.shops ? (
            <button type="button" onClick={() => onSelectTab('budget')}
              className="flex flex-col items-center gap-1 px-1 py-1.5 rounded-xl bg-slate-50/90 hover:bg-[#EAF0EC]/70 border border-slate-200/80 transition-all active:scale-95 cursor-pointer">
              <div className="w-7 h-7 rounded-full bg-[#EAF0EC] text-[#059669] flex items-center justify-center">
                <JadeNavIcon name="budget" className="w-3.5 h-3.5" />
              </div>
              <span className="text-[10px] font-bold text-slate-700 leading-relaxed text-center">
                {t('nav.budget', lang)}
              </span>
            </button>
          ) : (
            <button type="button" onClick={() => onSelectTab('categories')}
              className="flex flex-col items-center gap-1 px-1 py-1.5 rounded-xl bg-slate-50/90 hover:bg-[#EAF0EC]/70 border border-slate-200/80 transition-all active:scale-95 cursor-pointer">
              <div className="w-7 h-7 rounded-full bg-[#EAF0EC] text-[#059669] flex items-center justify-center">
                <JadeNavIcon name="categories" className="w-3.5 h-3.5" />
              </div>
              <span className="text-[10px] font-bold text-slate-700 leading-relaxed text-center">
                {t('nav.categories', lang)}
              </span>
            </button>
          )}

          {/* 3. Wallets */}
          <button type="button" onClick={() => onSelectTab('wallets')}
            className="flex flex-col items-center gap-1 px-1 py-1.5 rounded-xl bg-slate-50/90 hover:bg-[#EAF0EC]/70 border border-slate-200/80 transition-all active:scale-95 cursor-pointer">
            <div className="w-7 h-7 rounded-full bg-[#EAF0EC] text-[#059669] flex items-center justify-center">
              <JadeNavIcon name="wallets" className="w-3.5 h-3.5" />
            </div>
            <span className="text-[10px] font-bold text-slate-700 leading-relaxed text-center">
              {t('nav.wallets', lang)}
            </span>
          </button>

          {/* 4. Debts */}
          <button type="button" onClick={() => onSelectTab('debts')}
            className="flex flex-col items-center gap-1 px-1 py-1.5 rounded-xl bg-slate-50/90 hover:bg-[#EAF0EC]/70 border border-slate-200/80 transition-all active:scale-95 cursor-pointer">
            <div className="w-7 h-7 rounded-full bg-[#EAF0EC] text-[#059669] flex items-center justify-center">
              <JadeNavIcon name="debts" className="w-3.5 h-3.5" />
            </div>
            <span className="text-[10px] font-bold text-slate-700 leading-relaxed text-center">
              {t('nav.debts', lang)}
            </span>
          </button>

          {/* 5. Records */}
          <button type="button" onClick={() => onSelectTab('transactions')}
            className="flex flex-col items-center gap-1 px-1 py-1.5 rounded-xl bg-slate-50/90 hover:bg-[#EAF0EC]/70 border border-slate-200/80 transition-all active:scale-95 cursor-pointer">
            <div className="w-7 h-7 rounded-full bg-[#EAF0EC] text-[#059669] flex items-center justify-center">
              <JadeNavIcon name="transactions" className="w-3.5 h-3.5" />
            </div>
            <span className="text-[10px] font-bold text-slate-700 leading-relaxed text-center">
              {t('nav.records', lang)}
            </span>
          </button>

          {/* 6. Price Compare (when Shops enabled) or Settings */}
          {powerModules.shops ? (
            <button type="button" onClick={() => onSelectTab('compare')}
              className="flex flex-col items-center gap-1 px-1 py-1.5 rounded-xl bg-slate-50/90 hover:bg-[#EAF0EC]/70 border border-slate-200/80 transition-all active:scale-95 cursor-pointer">
              <div className="w-7 h-7 rounded-full bg-[#EAF0EC] text-[#059669] flex items-center justify-center">
                <JadeNavIcon name="compare" className="w-3.5 h-3.5" />
              </div>
              <span className="text-[10px] font-bold text-slate-700 leading-relaxed text-center">
                {t('nav.compare', lang)}
              </span>
            </button>
          ) : (
            <button type="button" onClick={() => onSelectTab('settings')}
              className="flex flex-col items-center gap-1 px-1 py-1.5 rounded-xl bg-slate-50/90 hover:bg-[#EAF0EC]/70 border border-slate-200/80 transition-all active:scale-95 cursor-pointer">
              <div className="w-7 h-7 rounded-full bg-[#EAF0EC] text-[#059669] flex items-center justify-center">
                <JadeNavIcon name="settings" className="w-3.5 h-3.5" />
              </div>
              <span className="text-[10px] font-bold text-slate-700 leading-relaxed text-center">
                {t('nav.settings', lang)}
              </span>
            </button>
          )}
        </div>
      </div>

      </div>
      <div className="lg:col-span-5 space-y-2.5 min-w-0">

      {/* RECENT TRANSACTIONS — short home list; full records stay one tap away. */}
      <section className="bg-white rounded-2xl border border-slate-200 p-3" aria-labelledby="dashboard-recent-transactions-title">
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <h3 id="dashboard-recent-transactions-title" className="font-bold text-sm text-slate-900 flex items-center gap-1.5">
            <Clock3 className="w-4 h-4 text-emerald-700" />
            {pick('နောက်ဆုံးမှတ်တမ်းများ', 'Recent transactions', lang)}
          </h3>
          <button type="button" onClick={() => onSelectTab('transactions')} className="text-xs font-semibold text-emerald-700 hover:underline cursor-pointer">
            {pick('အားလုံး', 'See all', lang)}
          </button>
        </div>
        {recentTransactions.length === 0 ? (
          <p className="py-3 text-center text-xs text-slate-500">
            {pick('မှတ်တမ်း မရှိသေးပါ', 'No transactions yet', lang)}
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {recentTransactions.map((transaction) => {
              const category = catMap.get(transaction.category);
              const subCategory = category?.subCategories?.find((sub) => sub.id === transaction.subCategoryId);
              const wallet = wallets.find((item) => isWalletMatch(item, transaction.walletId));
              const title = subCategory ? nameOf(subCategory, lang) : category ? nameOf(category, lang) : transaction.note || pick('မှတ်တမ်း', 'Transaction', lang);
              const currency = wallet?.currency || 'MMK';
              const amountLabel = currency === 'MMK' ? formatLakhs(transaction.amount, lang) : formatCurrency(transaction.amount, currency);
              const hasVehicleLink = !!maintenanceLogs.some((log) => log.transactionId === transaction.id) || !!fuelLogs?.some((log) => log.transactionId === transaction.id);
              const canDuplicate = canDuplicateTransaction(transaction, hasVehicleLink);
              return (
                <div key={transaction.id} className="flex items-center gap-1.5 py-2">
                  <button
                    type="button"
                    onClick={() => onOpenTransaction?.(transaction)}
                    className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-lg text-left hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                    aria-label={pickTpl('{0}၊ {1} ရက်စွဲ အသေးစိတ်ကြည့်ရန်', 'View {0}, dated {1}', lang, title, formatShortDate(transaction.date))}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <CategoryIcon name={category?.icon || 'Circle'} className="h-4 w-4 shrink-0 text-slate-500" />
                      <span className="min-w-0">
                        <span className="block truncate text-xs font-semibold text-slate-800">{title}</span>
                        <span className="block truncate text-[10px] text-slate-500">
                          {formatShortDate(transaction.date)}{wallet ? ` · ${nameOf(wallet, lang) || wallet.name}` : ''}
                        </span>
                      </span>
                    </span>
                    <span className={`shrink-0 text-xs font-bold tabular-nums ${transaction.type === 'income' ? 'text-emerald-700' : 'text-slate-800'}`}>
                      {transaction.type === 'income' ? '+' : '−'}{amountLabel}
                    </span>
                  </button>
                  {canDuplicate && onDuplicateTransaction && (
                    <button
                      type="button"
                      onClick={() => onDuplicateTransaction(transaction)}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-emerald-50 hover:text-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                      aria-label={pickTpl('{0} ကို ထပ်မံမှတ်တမ်းတင်ရန်', 'Duplicate {0}', lang, title)}
                      title={pick('ပုံစံတူကူးမည်', 'Duplicate', lang)}
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* SMART CALENDAR — [v7.5.55] scoped transactions/wallets so the
          calendar respects the same wallet scope as the rest of Dashboard. */}
      <SmartCalendarCard
        transactions={scopedTransactions}
        categories={categories}
        wallets={scopedWallets}
        lang={lang}
        fuelLogs={fuelLogs}
      />

      {/* DEBT REMINDERS — [v7.5.75] p-4→p-3, tighter header/row gaps; content unchanged. */}
      {urgentDebts.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-3">
          <div className="flex items-center justify-between mb-2">
            <h3 className="font-bold text-sm text-slate-900 flex items-center gap-1.5">
              <AlertCircle className="w-4 h-4 text-amber-600" />
              {pick('အကြွေး သတိပေးချက်', 'Debt Reminders', lang)}
            </h3>
            <button type="button" onClick={() => onSelectTab('debts')}
              className="text-xs font-semibold text-emerald-700 hover:underline cursor-pointer">
              {pick('အားလုံး', 'All', lang)}
            </button>
          </div>
          <div className="space-y-1.5">
            {urgentDebts.map((debt) => {
              const rem = debt.totalAmount - debt.paidAmount;
              const overdue = isOverdue(debt.dueDate);
              const isRec = debt.type === 'receivable';
              // [v7.5.55] Tappable row: opens the Debts tab. Due date is
              // DD/MM/YYYY via formatShortDate (was raw YYYY-MM-DD).
              return (
                <button key={debt.id} type="button" onClick={() => onSelectTab('debts')} className={'w-full flex items-center justify-between p-2 rounded-xl text-left cursor-pointer transition-colors ' + (overdue ? 'bg-rose-50 hover:bg-rose-100' : 'bg-slate-50 hover:bg-slate-100')}>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 truncate">{debt.personName}</div>
                    <div className="text-[10px] text-slate-500 truncate">
                      {isRec ? (pick('ရရန်', 'Owed to you', lang)) : (pick('ပေးရန်', 'You owe', lang))}
                      {debt.dueDate ? (
                        <>
                          {' · '}
                          {overdue && <AlertTriangle className="w-3 h-3 text-rose-600 inline -mt-0.5 mr-0.5" />}
                          {formatShortDate(debt.dueDate)}
                        </>
                      ) : ''}
                    </div>
                  </div>
                  <div className={'text-xs font-bold font-mono shrink-0 ' + (overdue ? 'text-rose-700' : 'text-slate-800')} title={heroBalanceHidden ? undefined : formatMMK(rem)}>
                    {heroBalanceHidden ? '••••' : formatLakhs(rem, lang)}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* HABIT STREAK & CONTEXTUAL HELP BAR */}
      <div className="rounded-2xl bg-gradient-to-r from-amber-50/75 via-[#EAF0EC]/75 to-white border border-amber-200/70 p-3 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onSelectTab('badges')}
          className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer group"
        >
          <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-700 border border-amber-300/60 flex items-center justify-center shrink-0">
            <JadeStreakFlame className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
              <span>
                {lang === 'my'
                  ? `${dailyStreak.currentStreak} ရက်ဆက်တိုက် ဇွဲကောင်း`
                  : `${dailyStreak.currentStreak}-Day Habit Streak`}
              </span>
              <JadeTrophyEmblem className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            </div>
            <div className="text-[11px] text-slate-600 truncate group-hover:text-emerald-700 transition-colors">
              {dailyStreak.todayLogged
                ? pick('ယနေ့ စာရင်းမှတ်ပြီး • ဆုတံဆိပ်များ ကြည့်ရန် နှိပ်ပါ', 'Logged today • Tap to view milestone badges', lang)
                : pick('ဆုတံဆိပ်များ ကြည့်ရှုရန် နှိပ်ပါ →', 'Tap to view habit badges & rewards →', lang)}
            </div>
          </div>
        </button>
        {transactions.length < 3 && (
          <button
            type="button"
            onClick={() => openHelp('overview')}
            className="px-2.5 py-2 rounded-xl bg-white hover:bg-emerald-50 border border-slate-200 hover:border-emerald-300 text-xs font-bold text-emerald-800 flex items-center gap-1 shrink-0 cursor-pointer transition-colors"
            title={pick('အသုံးပြုနည်း အကူအညီ', 'Quick help for this page', lang)}
          >
            <HelpCircle className="w-3.5 h-3.5 text-emerald-600" />
            <span>{pick('အကူအညီ', 'Help', lang)}</span>
          </button>
        )}
      </div>
      </div>
      </div>
      {/* [v7.5.2] Currency Breakdown Modal (drill-down) */}
      {showCurrencyBreakdown && (
        <div
          className="fixed inset-0 z-[150] bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowCurrencyBreakdown(false)}
        >
          <div
            className="bg-white rounded-3xl max-w-md w-full shadow-2xl border border-slate-200 p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl bg-[#EAF0EC] text-[#059669] flex items-center justify-center shrink-0">
                  <JadeWalletIcon iconKey="wallet" className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-base text-slate-900">
                    {pick('ငွေကြေး အလိုက် ခွဲခြမ်းချက်', 'Currency Breakdown', lang)}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {pickTpl('ပိုက်ဆံအိတ် {0} ခု · ငွေကြေး {1} မျိုး', '{0} wallets · {1} currencies', lang, scopedWallets.length, currencyBreakdownData.length)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowCurrencyBreakdown(false)}
                aria-label={pick('ပိတ်မည်', 'Close', lang)}
                className="w-11 h-11 min-w-11 min-h-11 rounded-full hover:bg-slate-100 text-slate-500 flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              {currencyBreakdownData.length === 0 ? (
                <div className="py-6 text-center text-sm text-slate-500">
                  {pick('ပိုက်ဆံအိတ် မရှိပါ', 'No wallets', lang)}
                </div>
              ) : (
                currencyBreakdownData.map((row) => (
                  <div
                    key={row.code}
                    className="p-3 rounded-2xl bg-slate-50 border border-slate-200/70 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="text-2xl shrink-0">{row.flag}</span>
                      <div className="min-w-0">
                        <div className="font-bold text-sm text-slate-900">{row.code}</div>
                        <div className="text-[10px] text-slate-500">
                          {row.count} {pick('အကောင့်', 'wallets', lang)}
                        </div>
                        {/* [v7.5.56] Shared wallets in this currency, with owner (findings 24/25). */}
                        {row.sharedNames.length > 0 && (
                          <div className="text-[10px] text-amber-800 font-semibold truncate" title={row.sharedNames.join(', ')}>
                            {row.sharedNames.join(', ')}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono font-bold text-sm text-slate-900">
                        {row.total.toLocaleString('en-US', { maximumFractionDigits: 2 })} {row.symbol}
                      </div>
                      {row.sharedTotalMMK !== 0 && (
                        <div className="text-[10px] text-amber-700 font-bold flex items-center justify-end gap-1" title={formatMMK(row.sharedTotalMMK)}>
                          <Users className="w-3 h-3 shrink-0" />
                          <span>{pickTpl('🤝 မျှဝေထား {0}', '🤝 Shared {0}', lang, formatLakhs(row.sharedTotalMMK, lang)).replace(/^🤝\s*/u, '')}</span>
                        </div>
                      )}
                      {row.code !== 'MMK' && (
                        <div className="text-[10px] text-emerald-700 font-bold" title={formatMMK(row.totalMMK)}>
                          ≈ {formatLakhs(row.totalMMK, lang)}
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>

            {currencyBreakdownData.length > 0 && (
              <div className="pt-3 border-t-2 border-dashed border-slate-200 space-y-1.5">
                {/* [v7.5.56] Shared/own split of the total (finding 24). */}
                {sharedWalletsInScope.length > 0 && (
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-700 flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                      <span>{pick('🤝 မျှဝေထား / 👤 ကိုယ်ပိုင်', '🤝 Shared / 👤 Own', lang).replace(/[🤝👤]\s*/gu, '')}</span>
                    </span>
                    <span className="font-mono font-bold text-slate-800" title={`${formatMMK(sharedWalletBalance)} / ${formatMMK(ownWalletBalance)}`}>
                      {formatLakhs(sharedWalletBalance, lang)} / {formatLakhs(ownWalletBalance, lang)}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700">
                    {getAmountDisplayMode() === 'kyat' ? pick('စုစုပေါင်း (ကျပ်ဖြင့်)', 'Total (kyat)', lang) : pick('စုစုပေါင်း (သိန်းဖြင့်)', 'Total (lakh)', lang)}
                  </span>
                  <span className="font-mono font-black text-base text-emerald-700" title={formatMMK(totalWalletBalance)}>
                    {formatLakhs(totalWalletBalance, lang)}
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* [v7.5.57] Financial health detail, opened from the hero badge. */}
      <FinancialHealthModal
        isOpen={isHealthModalOpen}
        onClose={() => setIsHealthModalOpen(false)}
        health={heroHealth}
        lang={lang}
        onNavigateToAnalytics={() => onSelectTab('budget')}
      />

      {/* [v7.5.60 S14] Inline toast (replaces native alert()). */}
      {toastMessage && (
        <Toast message={toastMessage} dismissLabel={pick('ပိတ်မည်', 'Dismiss', lang)} onClose={() => setToastMessage(null)} />
      )}

    </div>
  );
};
