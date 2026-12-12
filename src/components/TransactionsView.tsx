import React, { useState, useMemo, useEffect } from 'react';
import { Search, Filter, ArrowDownLeft, ArrowUpRight, Trash2, Edit2, Lock, History, ChevronLeft, ChevronRight, ChevronDown, Cloud, WifiOff, AlertTriangle, Clock, Package, ShoppingCart, Eye, EyeOff, RefreshCw } from 'lucide-react';
import { Category, FuelLog, PlanType, SubCategory, Transaction, VehicleMaintenance, Wallet, DataScope } from '../types';
import { formatMMK, formatLakhs, getCategoryDisplayName } from '../utils/formatters';
import { formatCurrency, convertToMMK } from '../utils/currency';
import { getLocalDateString } from '../utils/dateUtils';
import { DELETED_USER_LABEL } from '../data/accountDeletionPolicy';
import { safeSetItem } from '../utils/storage';
import { CategoryTile, CategoryIcon } from './CategoryIcon';
import { JadeEmptyStateArt } from './icons/JadeReserveIcons';
import { resolveSubCategoryIconValue } from '../utils/categoryPictures';
import { ItemPriceHistoryModal } from './ItemPriceHistoryModal';
import { MultiWalletSelector } from './MultiWalletSelector';
import { TransactionSyncDetailModal } from './TransactionSyncDetailModal';
import { TransactionDetailModal } from './TransactionDetailModal';
import { getTransactionSyncStatus } from '../utils/transactionSyncStatus';
import { useSearchSeed } from '../hooks/useSearchSeed';
import { syncQueue } from '../lib/syncQueue';
import { useAuth } from '../context/AuthContext';
import { usePreferences } from '../context/PreferencesContext';
import { getCollaboratorPermissions } from '../utils/permissions';
import { buildWalletMap, convertTxToMMK, getMatchingWalletIds, isWalletMatch, isTransferTransaction, isSharedWallet } from '../utils/walletBalance';
import { isReconcileTransaction } from '../utils/financialHealth'; // [v7.6.73] Reconcile lines stay visible in the list but never enter day/month totals.
import { displayMenuUnit } from '../utils/shopMenuUpdate';
// [v7.6.07] Split badge on collapsed rows.
import { getSplitAttribution, hasSplits, splitItemsExactlyCovered } from '../utils/transactionSplits';
// [v7.6.44] Records-search index (haystack + sort keys built once) and
// the shared debounced search input (typing re-renders only the input).
import {
  buildTransactionSearchIndex,
  compareTransactionSearchEntries,
  normalizeTransactionSearchQuery,
  transactionSearchEntryMatches,
} from '../utils/transactionSearch';
import { DebouncedSearchInput } from './DebouncedSearchInput';
// [v7.6.15] Fuel line on Records rows (fuel type / litres / station
// from the linked FuelLog).
import { findFuelLogForTransaction, findMaintenanceLogForTransaction, formatFuelRowLine } from '../utils/fuelRowLine';
// [v7.6.68] Month drop down + picker, drop-down label and
// wallet-header label helpers (the strip, the notice bar and the
// slim bar are gone — see the card below).
import { MonthPickerSheet } from './MonthPickerSheet';
import { getMonthNames, getWeekdayNames, formatMonthPrefixLabel } from '../utils/monthLabels';
import { getMonthDropdownLabel } from '../utils/monthDropdownLabel';
import { needsTimeFilterMigration, resolveInitialMonthPrefix, resolveInitialTimeFilter } from '../utils/recordsTimeDefaults';
import { getWalletHeaderLabel } from '../utils/walletHeaderLabel';
import { getCategoryTileColor } from '../utils/categoryTileColor';
import { balanceToneClass } from '../utils/balanceTone';
import type { Lang } from '../utils/i18n';
import { labelOf, nameOf, pick, pickTpl } from '../utils/i18nText';

export type TimeFilterType =
  | 'all'
  | 'today'
  | 'yesterday'
  | 'this_week'
  | 'this_month'
  | 'last_month'
  | 'specific_date'
  | 'custom_range'
  // [v7.6.67] Month scope: one page per month (see the card's
  // month drop down + picker). The prefix lives in selectedMonthPrefix.
  | 'specific_month';

interface TransactionsViewProps {
  transactions: Transaction[];
  categories: Category[];
  wallets: Wallet[];
  plan: PlanType;
  maxFreeTransactions: number;
  lang: Lang;
  dataScope?: DataScope;
  onSetDataScope?: (scope: DataScope) => void;
  onDeleteTransaction: (id: string) => void;
  // [v7.6.64 repair] Bulk delete against CURRENT state (threaded in
  // the hook). Optional: without it, bulk delete falls back to the
  // per-id loop.
  onBulkDeleteTransactions?: (ids: string[]) => Promise<void>;
  onEditTransaction: (tx: Transaction) => void;
  onOpenUpgradeModal: () => void;
  cloudTxIds?: Set<string>;
  // [v7.6.15] Fuel logs for the fuel line on Records rows: a row
  // reaches its linked FuelLog via FuelLog.transactionId (see
  // utils/fuelRowLine). Optional: without it no fuel line renders.
  fuelLogs?: FuelLog[];
  // [v7.6.45] Maintenance logs for the detail view's odometer row:
  // the parallel of fuelLogs. Optional: without it no maintenance
  // odometer renders.
  maintenanceLogs?: VehicleMaintenance[];
  // [v7.5.55] Full cloud refresh for the sync-detail modal (e.g. App's
  // manual sync). Optional: without it the modal retries via syncQueue.
  onRefreshSync?: () => void | Promise<void>;
  // [v7.6.45] Tab switch for the balance card's Reports button
  // (App passes setActiveTab; 'analytics' is the Reports tab id).
  // Optional: without it the button is not rendered.
  onSelectTab?: (tab: string) => void;
  // [v7.6.69] ONE global wallet pick held by App: Records reads
  // and writes the same triple every view uses. A pick here is
  // the pick everywhere. The reset callback clears the pick in
  // ALL views (the Records resets are global resets); the
  // reporting callback is gone.
  selectedWallet: string;
  selectedWalletIds: string[];
  onChangeSelectedWalletIds: (ids: string[]) => void;
  onExplicitSelection?: () => void;
  onResetWalletSelection: () => void;
}

const formatLocalizedDate = (dateStr: string, lang: Lang): string => {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  const year = parseInt(parts[0], 10);
  const monthIdx = parseInt(parts[1], 10) - 1;
  const day = parseInt(parts[2], 10);

  const d = new Date(year, monthIdx, day);
  if (isNaN(d.getTime())) return dateStr;

  const daysMy = ['တနင်္ဂနွေ', 'တနင်္လာ', 'အင်္ဂါ', 'ဗုဒ္ဓဟူး', 'ကြာသပတေး', 'သောကြာ', 'စနေ'];
  const daysEn = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const monthsMy = [
    'ဇန်နဝါရီ', 'ဖေဖော်ဝါရီ', 'မတ်', 'ဧပြီ', 'မေ', 'ဇွန်',
    'ဇူလိုင်', 'သြဂုတ်', 'စက်တင်ဘာ', 'အောက်တိုဘာ', 'နိုဝင်ဘာ', 'ဒီဇင်ဘာ'
  ];
  const monthsEn = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'
  ];

  const dayName = getWeekdayNames(lang)[d.getDay()];
  const monthName = lang === 'th' || lang === 'zh' ? getMonthNames(lang)[d.getMonth()] : lang === 'my' ? monthsMy[d.getMonth()] : monthsEn[d.getMonth()];

  return pickTpl('{0} ခုနှစ်၊ {1} {2} ရက် ({3})', '{2} {1} {0} ({3})', lang, year, monthName, day, dayName);
};

// [v7.6.45] Day-card header parts: big date numeral + weekday +
// month/year, from the same weekday/month names as
// formatLocalizedDate above (duplicated lists are the established
// pattern in this codebase — see TransactionDetailModal). Dateless
// or malformed dates fall back to a neutral header.
const splitDayCardParts = (
  dateStr: string,
  lang: Lang,
): { dayNum: string; weekday: string; monthYear: string } => {
  const parts = dateStr.split('-');
  if (parts.length !== 3) return { dayNum: '•', weekday: '', monthYear: dateStr };
  const year = parseInt(parts[0], 10);
  const monthIdx = parseInt(parts[1], 10) - 1;
  const day = parseInt(parts[2], 10);
  const d = new Date(year, monthIdx, day);
  if (isNaN(d.getTime())) return { dayNum: '•', weekday: '', monthYear: dateStr };
  const daysMy = ['တနင်္ဂနွေ', 'တနင်္လာ', 'အင်္ဂါ', 'ဗုဒ္ဓဟူး', 'ကြာသပတေး', 'သောကြာ', 'စနေ'];
  const daysEn = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const monthsMy = [
    'ဇန်နဝါရီ', 'ဖေဖော်ဝါရီ', 'မတ်', 'ဧပြီ', 'မေ', 'ဇွန်',
    'ဇူလိုင်', 'သြဂုတ်', 'စက်တင်ဘာ', 'အောက်တိုဘာ', 'နိုဝင်ဘာ', 'ဒီဇင်ဘာ',
  ];
  const monthsEn = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return {
    dayNum: String(day),
    weekday: getWeekdayNames(lang)[d.getDay()],
    monthYear:
      pickTpl('{0} {1}', '{2} {1}', lang, getMonthNames(lang)[monthIdx], year, monthsEn[monthIdx]),
  };
};

// [v7.6.68] Month names + formatMonthPrefixLabel moved to
// utils/monthLabels.ts so the picker sheet shares them.

export const TransactionsView: React.FC<TransactionsViewProps> = ({
  transactions,
  categories,
  wallets,
  plan,
  maxFreeTransactions,
  lang,
  dataScope = 'all',
  onSetDataScope,
  onDeleteTransaction,
  onBulkDeleteTransactions,
  onEditTransaction,
  onOpenUpgradeModal,
  cloudTxIds,
  fuelLogs = [],
  maintenanceLogs = [],
  onRefreshSync,
  onSelectTab,
  selectedWallet,
  selectedWalletIds,
  onChangeSelectedWalletIds,
  onExplicitSelection,
  onResetWalletSelection,
}) => {
  const { user, isSyncing } = useAuth();
  // [v7.6.52] Local spin state for the Records Manual Sync button
  // (covers the queue-retry part; isSyncing covers the parent sync).
  const [isCardSyncing, setIsCardSyncing] = useState(false);
  // [v7.5.56] Working All / ကိုယ်ပိုင် / မျှဝေထား filter (finding 25):
  // dataScope already existed but nothing in the UI ever set it. When the
  // parent supplies onSetDataScope the prop is authoritative; otherwise
  // this local state drives the same logic.
  const [localDataScope, setLocalDataScope] = useState<DataScope>('all');
  const effectiveDataScope: DataScope = onSetDataScope ? dataScope : localDataScope;
  const setEffectiveDataScope = (scope: DataScope) => {
    if (onSetDataScope) onSetDataScope(scope);
    else setLocalDataScope(scope);
  };
  const [isPriceHistoryOpen, setIsPriceHistoryOpen] = useState(false);
  // [v7.6.44] The search box is DebouncedSearchInput (below): it owns
  // the raw keystroke text and reports the query once per pause, so
  // typing re-renders ONLY the input — never this whole list view.
  // The parent keeps ONLY the debounced term (what the list filters
  // on). The 150ms pause is the delay v7.6.41 already used.
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState('');
  // [v7.5.55 E15] A global-search "View all" tap seeds this search box.
  useSearchSeed('transactions', setDebouncedSearchTerm);
  const [visibleDays, setVisibleDays] = useState(30);
  const [typeFilter, setTypeFilter] = useState<'all' | 'income' | 'expense'>('all');
  // [v7.5.60 S13] The time filter is saved on every change — read it
  // back on mount so the choice survives leaving the page (the old
  // code always started at 'all' even though it saved the value).
  // [v7.6.71] Default scope is the CURRENT month: no stored choice
  // (or the old 'all' default) opens at 'specific_month'; a
  // deliberate stored choice is respected exactly (see
  // recordsTimeDefaults.ts).
  const [timeFilter, setTimeFilterState] = useState<TimeFilterType>(() => {
    try {
      const saved = typeof localStorage !== 'undefined' ? localStorage.getItem('ngwe_tx_time_filter') : null;
      return resolveInitialTimeFilter(saved) as TimeFilterType;
    } catch { /* ignore */ }
    return 'specific_month';
  });

  const setTimeFilter = (filter: TimeFilterType) => {
    setTimeFilterState(filter);
    safeSetItem('ngwe_tx_time_filter', filter);
  };
  // [v7.6.67] Month scope: the YYYY-MM prefix the picker (or the
  // dynamic time-filter option) last picked. Persists like the time
  // filter so a scoped month survives leaving the page; a saved
  // prefix from the future is clamped to the current month.
  // [v7.6.71] A prefix saved under the old 'all' default is stale
  // context, not a choice — the default month is the current
  // month (resolveInitialMonthPrefix ignores it).
  const [selectedMonthPrefix, setSelectedMonthPrefix] = useState<string>(() => {
    try {
      const filterSaved = typeof localStorage !== 'undefined' ? localStorage.getItem('ngwe_tx_time_filter') : null;
      const saved = typeof localStorage !== 'undefined' ? localStorage.getItem('ngwe_tx_month_prefix') : null;
      const todayPrefix = getLocalDateString(new Date()).slice(0, 7);
      return resolveInitialMonthPrefix(filterSaved, saved, todayPrefix);
    } catch { /* ignore */ }
    return getLocalDateString(new Date()).slice(0, 7);
  });
  const setSelectedMonthPrefixPersist = (prefix: string) => {
    setSelectedMonthPrefix(prefix);
    safeSetItem('ngwe_tx_month_prefix', prefix);
  };
  // [v7.6.71] One-time migration to the current-month default: a
  // stored 'all' (or nothing, or garbage) is the OLD default, not
  // a deliberate pick — persist the new default + the current
  // prefix through the existing setters so the next open agrees
  // with this one. Deliberate choices are never touched; All stays
  // one tap away in the month picker.
  React.useEffect(() => {
    try {
      const saved = typeof localStorage !== 'undefined' ? localStorage.getItem('ngwe_tx_time_filter') : null;
      if (needsTimeFilterMigration(saved)) {
        setTimeFilter('specific_month');
        setSelectedMonthPrefixPersist(getLocalDateString(new Date()).slice(0, 7));
      }
    } catch { /* ignore */ }
  }, []);
  const [specificDate, setSpecificDate] = useState<string>(() => getLocalDateString());
  const [startDate, setStartDate] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() - 29);
    return getLocalDateString(d);
  });
  const [endDate, setEndDate] = useState<string>(() => getLocalDateString());
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [expandedShoppingTxIds, setExpandedShoppingTxIds] = useState<Record<string, boolean>>({});
  // [v7.6.11] View-first: tapping a row opens the read-only detail
  // view; the edit form opens only from the view's Edit button
  // (or the row's explicit pencil button, unchanged).
  const [viewingTx, setViewingTx] = useState<Transaction | null>(null);
  const [selectedTxForSyncModal, setSelectedTxForSyncModal] = useState<Transaction | null>(null);
  // [v7.6.45] Records-top balance card (Part D).
  // balanceHidden masks the card amounts.
  const { hideBalances: globalHideBalances, setHideBalances: setGlobalHideBalances } = usePreferences();
  const [balanceHidden, setBalanceHidden] = useState(false);
  useEffect(() => {
    setBalanceHidden(globalHideBalances);
  }, [globalHideBalances]);
  // [v7.5.55] Delete confirmation (inline dialog — this app has no shared
  // ConfirmModal component; native window.confirm is no longer used).
  const [txToDelete, setTxToDelete] = useState<Transaction | null>(null);
  // [v7.6.64] Bulk select + delete (design1): selection mode shows
  // a checkbox on rows the user may delete (no checkbox where the
  // wallet owner disabled deleting); the bar shows count + total
  // and deletion goes through the SAME single-delete path per
  // record (tombstones/sync markers exactly as single delete).
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [showBulkConfirm, setShowBulkConfirm] = useState(false);
  // [v7.5.73] Filter panel collapsed by default; the choice persists
  // in localStorage (same lazy-initializer pattern as ngwe_tx_time_filter).
  const [filtersExpanded, setFiltersExpanded] = useState<boolean>(() => {
    try {
      return typeof localStorage !== 'undefined' && localStorage.getItem('ngwe_tx_filters_expanded') === 'true';
    } catch { /* ignore */ }
    return false;
  });
  const setFiltersExpandedPersist = (expanded: boolean) => {
    setFiltersExpanded(expanded);
    safeSetItem('ngwe_tx_filters_expanded', expanded ? 'true' : 'false');
  };
  // [v7.6.72] Wallet dropdown open state (card header button): plain
  // useState, never persisted — the dropdown always starts closed.
  // Opening it closes the filter sheet and vice versa (the two
  // handlers below); the pick itself is the persisted global state.
  const [walletDropdownOpen, setWalletDropdownOpen] = useState(false);
  // [v7.6.72] Card search button: opens the sheet AND focuses the
  // search input (focus ONLY via that button — never via the Filter
  // button, never on mount). The flag is a ref so opening the sheet
  // needs no extra render; the effect below runs after the sheet
  // mounts and focuses the input through DebouncedSearchInput's
  // inputRef prop (the input's handler/state are untouched).
  const searchInputRef = React.useRef<HTMLInputElement | null>(null);
  const focusSearchOnOpenRef = React.useRef(false);
  React.useEffect(() => {
    if (!filtersExpanded || !focusSearchOnOpenRef.current) return;
    focusSearchOnOpenRef.current = false;
    const t = setTimeout(() => searchInputRef.current?.focus(), 0);
    return () => clearTimeout(t);
  }, [filtersExpanded]);
  // [v7.5.73] BADGE-COUNT RULE: count 1 for EACH of these non-default
  // states — typeFilter !== 'all'; effectiveDataScope !== 'all';
  // timeFilter !== 'all';
  // selectedCategory !== 'all'; selectedWallet !== 'all' OR
  // selectedWalletIds.length > 0 (counts as 1 combined, not 2);
  // debouncedSearchTerm.trim() !== ''. Maximum 6.
  // [v7.6.67] The summary-system term is gone with the summary strip
  // (the card above already shows opening / closing / net).
  const activeFilterCount = useMemo(() => (
    (typeFilter !== 'all' ? 1 : 0)
    + (effectiveDataScope !== 'all' ? 1 : 0)
    + (timeFilter !== 'all' ? 1 : 0)
    + (selectedCategory !== 'all' ? 1 : 0)
    + ((selectedWallet !== 'all' || selectedWalletIds.length > 0) ? 1 : 0)
    + (debouncedSearchTerm.trim() !== '' ? 1 : 0)
  ), [typeFilter, effectiveDataScope, timeFilter, selectedCategory, selectedWallet, selectedWalletIds, debouncedSearchTerm]);

  const hasSharedWallets = useMemo(() => {
    return wallets.some((w) => w.isSharedFromOther || (w.sharedWith && w.sharedWith.length > 0));
  }, [wallets]);

  // [v7.5.56] Shared-wallet helpers (findings 25/38).
  const getWalletOwnerName = (w: Wallet | undefined | null): string =>
    w?.ownerName || w?.ownerEmail || '';

  const sharedWallets = useMemo(
    () => wallets.filter((w) => w.isSharedFromOther || (w.sharedWith && w.sharedWith.length > 0)),
    [wallets]
  );
  const personalWallets = useMemo(
    () => wallets.filter((w) => !w.isSharedFromOther && (!w.sharedWith || w.sharedWith.length === 0)),
    [wallets]
  );

  const sharedWalletIds = useMemo(
    () =>
      getMatchingWalletIds(sharedWallets),
    [sharedWallets]
  );

  const personalWalletIds = useMemo(
    () =>
      getMatchingWalletIds(personalWallets),
    [personalWallets]
  );

  // Wallets visible in pills based on dataScope
  // [v7.5.56] Now actually used: the wallet selector below lists only
  // the wallets of the active scope, so a scope + wallet pick can never
  // combine into a stale-empty list (finding 25).
  const visibleWalletsInFilter = useMemo(() => {
    if (effectiveDataScope === 'personal') return personalWallets;
    if (effectiveDataScope === 'shared') return sharedWallets;
    return wallets;
  }, [wallets, effectiveDataScope, personalWallets, sharedWallets]);

  // Reset pagination when filters change (the debounced search term,
  // so typing does not reset it on every keystroke)
  React.useEffect(() => {
    setVisibleDays(30);
  }, [typeFilter, timeFilter, debouncedSearchTerm, selectedCategory, selectedWallet, selectedWalletIds, effectiveDataScope, selectedMonthPrefix]);

  // [v7.5.56] A scope change invalidates the wallet pick: a personal
  // wallet selected under "Shared" would otherwise show nothing.
  // [v7.6.69] The pick is global, so the reset clears it everywhere.
  // [v7.6.72] Mount guard: this effect runs on mount too, and wiping
  // the pick on every mount would undo the persisted pick (v7.6.72)
  // on every app start. Only a genuine scope CHANGE after mount
  // resets; the v7.5.56 intent is unchanged.
  const prevDataScopeRef = React.useRef(effectiveDataScope);
  React.useEffect(() => {
    if (prevDataScopeRef.current !== effectiveDataScope) {
      prevDataScopeRef.current = effectiveDataScope;
      onResetWalletSelection();
    }
  }, [effectiveDataScope]);

  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const walletMap = useMemo(() => buildWalletMap(wallets), [wallets]);

  // Sort categories by usage frequency in transaction list
  const sortedCategoriesForFilter = useMemo(() => {
    const countMap = new Map<string, number>();
    transactions.forEach((t) => {
      if (t.category) {
        countMap.set(t.category, (countMap.get(t.category) || 0) + 1);
      }
    });
    return [...categories].sort((a, b) => {
      const countA = countMap.get(a.id) || 0;
      const countB = countMap.get(b.id) || 0;
      if (countB !== countA) return countB - countA;
      return (nameOf(a, lang)).localeCompare(nameOf(b, lang));
    });
  }, [categories, transactions, lang]);

  const subCatMap = useMemo(() => {
    const map = new Map<string, SubCategory>();
    categories.forEach((c) => {
      (c.subCategories || []).forEach((s) => {
        map.set(s.id, s);
      });
    });
    return map;
  }, [categories]);

  // Date ranges
  const todayStr = useMemo(() => getLocalDateString(new Date()), []);
  const yesterdayStr = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return getLocalDateString(d);
  }, []);
  const currentMonthPrefix = useMemo(() => todayStr.slice(0, 7), [todayStr]);
  const lastMonthPrefix = useMemo(() => {
    const d = new Date();
    d.setMonth(d.getMonth() - 1);
    return getLocalDateString(d).slice(0, 7);
  }, []);

  // Compute 7 days ago
  const sevenDaysAgoStr = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() - 6);
    return getLocalDateString(d);
  }, []);

  // [v7.6.72] Restored (was deleted with the sheet row): prev/next
  // day shifting for the specific-date picker below. Verbatim
  // pre-72 body — specificDate state survived, only this helper
  // and its buttons were removed.
  const shiftSpecificDate = (offsetDays: number) => {
    const baseDate = specificDate || todayStr;
    const parts = baseDate.split('-').map(Number);
    if (parts.length === 3) {
      const d = new Date(parts[0], parts[1] - 1, parts[2]);
      d.setDate(d.getDate() + offsetDays);
      setSpecificDate(getLocalDateString(d));
    }
  };

  // [v7.6.44] Search index: per-record lower-cased fields + sort
  // keys, built once per data change (transactionSearch.ts). A
  // filter run over the index is includes() checks + a numeric sort
  // — no per-record lower-casing, joining, attribution, or
  // `new Date()` construction per run.
  const searchIndex = useMemo(
    () => buildTransactionSearchIndex(transactions, catMap, subCatMap, walletMap),
    [transactions, catMap, subCatMap, walletMap],
  );

  const filtered = useMemo(() => {
    const { query: searchQuery, queryNoComma: searchQueryNoComma } =
      normalizeTransactionSearchQuery(debouncedSearchTerm);
    const hasSearchQuery = debouncedSearchTerm.trim() !== '';
    return searchIndex
      .filter((searchEntry) => {
        const t = searchEntry.tx;
      // Data Scope (Combined vs Personal Only vs Shared Only)
      // [v7.5.56] Uses the precomputed wallet lists / id sets instead of
      // re-filtering `wallets` per transaction (finding 25).
      if (effectiveDataScope === 'personal') {
        if (!personalWalletIds.has(t.walletId) && !personalWallets.some((w) => isWalletMatch(w, t.walletId))) return false;
      }
      if (effectiveDataScope === 'shared') {
        if (!sharedWalletIds.has(t.walletId) && !sharedWallets.some((w) => isWalletMatch(w, t.walletId))) return false;
      }

      // Type
      if (typeFilter !== 'all' && t.type !== typeFilter) return false;

      // Category
      if (selectedCategory !== 'all' && t.category !== selectedCategory) return false;

      // Wallet Multi-Select / Single Filter
      if (selectedWalletIds.length > 0 && selectedWalletIds.length < wallets.length) {
        const matchesAnySelected = selectedWalletIds.some((wId) => {
          const targetW = walletMap.get(wId);
          return targetW ? isWalletMatch(targetW, t.walletId) : t.walletId === wId;
        });
        if (!matchesAnySelected) return false;
      } else if (selectedWallet !== 'all') {
        const targetW = walletMap.get(selectedWallet);
        if (targetW) {
          if (!isWalletMatch(targetW, t.walletId)) return false;
        } else if (t.walletId !== selectedWallet) {
          return false;
        }
      }

      // Time
      if (timeFilter === 'today' && t.date !== todayStr) return false;
      if (timeFilter === 'yesterday' && t.date !== yesterdayStr) return false;
      if (timeFilter === 'this_week' && (t.date < sevenDaysAgoStr || t.date > todayStr)) return false;
      if (timeFilter === 'this_month' && !t.date.startsWith(currentMonthPrefix)) return false;
      if (timeFilter === 'last_month' && !t.date.startsWith(lastMonthPrefix)) return false;
      // [v7.6.67] Month scope: the picker's picked month only. [v7.6.68] The
      // strip is gone; the month comes from the drop down / picker.
      if (timeFilter === 'specific_month' && !t.date.startsWith(selectedMonthPrefix)) return false;
      if (timeFilter === 'specific_date' && t.date !== specificDate) return false;
      if (timeFilter === 'custom_range') {
        if (startDate && t.date < startDate) return false;
        if (endDate && t.date > endDate) return false;
      }

      // Search — matches item names, shop names, wallet names and
      // amounts too (not just category/subcategory/note). The
      // per-record fields live in `searchIndex`; this run only does
      // the includes checks. Query normalisation (toLatinDigits so
      // typing ၁၀၀၀၀ matches 10000; comma-strip so "50,000" matches
      // 50000, like Global Search) is computed once per run above.
      if (hasSearchQuery && !transactionSearchEntryMatches(searchEntry, searchQuery, searchQueryNoComma)) {
        return false;
      }

      return true;
    })
      .sort(compareTransactionSearchEntries)
      .map((entry) => entry.tx);
  }, [searchIndex, effectiveDataScope, personalWalletIds, sharedWalletIds, personalWallets, sharedWallets, typeFilter, selectedCategory, selectedWallet, selectedWalletIds, wallets, walletMap, timeFilter, specificDate, startDate, endDate, debouncedSearchTerm, todayStr, yesterdayStr, sevenDaysAgoStr, currentMonthPrefix, lastMonthPrefix, selectedMonthPrefix]);

  // Filtered Totals (excluding internal transfers when viewing all wallets to match Dashboard, including when viewing specific wallet)
  const isSingleWalletFilter =
    selectedWallet !== 'all' ||
    (selectedWalletIds.length > 0 && selectedWalletIds.length < wallets.length);



  const selectedTxs = useMemo(
    () => transactions.filter((t) => selectedIds.has(t.id)),
    [transactions, selectedIds],
  );
  const selectedTotal = useMemo(() => {
    let total = 0;
    for (const t of selectedTxs) {
      const w = walletMap.get(t.walletId);
      const mmk = convertToMMK(t.amount, w?.currency, w?.exchangeRate);
      total += t.type === 'income' ? mmk : -mmk;
    }
    return total;
  }, [selectedTxs, walletMap]);
  const toggleSelectTx = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const exitSelectMode = () => {
    setSelectMode(false);
    setSelectedIds(new Set());
    setShowBulkConfirm(false);
  };
  const confirmBulkDelete = async () => {
    const ids = [...selectedIds];
    setShowBulkConfirm(false);
    if (onBulkDeleteTransactions) {
      await onBulkDeleteTransactions(ids);
    } else {
      for (const id of ids) {
        await onDeleteTransaction(id);
      }
    }
    exitSelectMode();
  };

  // Group filtered transactions by date with daily subtotals (Inflow, Outflow, Net)
  const groupedByDate = useMemo(() => {
    const map = new Map<
      string,
      {
        date: string;
        transactions: Transaction[];
        totalIncome: number;
        totalExpense: number;
        net: number;
      }
    >();

    // [v7.6.67] The list groups the filtered scope directly: the
    // day-tap filter left with the Records calendar.
    filtered.forEach((t) => {
      const dateKey = t.date || 'Unknown Date';
      if (!map.has(dateKey)) {
        map.set(dateKey, {
          date: dateKey,
          transactions: [],
          totalIncome: 0,
          totalExpense: 0,
          net: 0,
        });
      }
      const group = map.get(dateKey)!;
      group.transactions.push(t);
      const txMMK = convertToMMK(t.amount, walletMap.get(t.walletId)?.currency, walletMap.get(t.walletId)?.exchangeRate);
      // [v7.6.73] Reconcile lines stay in group.transactions
      // (the list below) but never enter the day totals.
      if (t.type === 'income') {
        if (!isReconcileTransaction(t) && (!isTransferTransaction(t) || isSingleWalletFilter)) {
          group.totalIncome += txMMK;
        }
      } else if (t.type === 'expense') {
        if (!isReconcileTransaction(t) && (!isTransferTransaction(t) || isSingleWalletFilter)) {
          group.totalExpense += txMMK;
        }
      }
    });

    const groups: {
      date: string;
      transactions: Transaction[];
      totalIncome: number;
      totalExpense: number;
      net: number;
    }[] = [];

    map.forEach((val) => {
      val.net = val.totalIncome - val.totalExpense;
      groups.push(val);
    });

    return groups;
  }, [filtered, walletMap, isSingleWalletFilter]);

  // [v7.6.45] Records balance card (Part D): this month's opening /
  // closing / net for the RECORDS wallet scope — the wallet pick
  // when one is made, otherwise the wallets of the active data
  // scope. The search text, category and time filters do NOT move
  // the balance (they filter the list, not the money), and the
  // Dashboard hero scope is never used here: the two filters stay
  // independent. Formula: opening is the current wallet balance
  // minus the month's net, closing is opening + inflow − outflow.
  // Conversion uses the Analytics converter (convertTxToMMK) so
  // multi-currency records match the Reports totals. Transfers are
  // excluded (they are not in/out).
  // [v7.6.67] The month scope DOES move the card: with a
  // specific_month scope the card shows that month (title carries
  // the month name); every other scope keeps the current month.
  const balanceScopeWallets = useMemo(() => {
    if (selectedWalletIds.length > 0 && selectedWalletIds.length < wallets.length) {
      return wallets.filter((w) => selectedWalletIds.includes(w.id));
    }
    if (selectedWallet !== 'all') {
      return wallets.filter((w) => isWalletMatch(w, selectedWallet));
    }
    return visibleWalletsInFilter;
  }, [wallets, selectedWalletIds, selectedWallet, visibleWalletsInFilter]);

  // [v7.6.67] Month range for the picker: every month from the
  // earliest record to the current month, ascending. Empty months
  // show an empty list, as in the Money Lover pattern. No
  // transactions yet: the current month alone. [v7.6.68] The strip
  // is gone; this range feeds the month picker sheet.
  const stripMonths = useMemo(() => {
    const months: string[] = [];
    let earliest: string | null = null;
    for (const t of transactions) {
      if (!t.date || t.date.length < 7) continue;
      const prefix = t.date.slice(0, 7);
      if (!earliest || prefix < earliest) earliest = prefix;
    }
    const start = earliest ?? currentMonthPrefix;
    let cursor = start;
    while (cursor <= currentMonthPrefix) {
      months.push(cursor);
      const year = parseInt(cursor.slice(0, 4), 10);
      const month = parseInt(cursor.slice(5, 7), 10);
      const next = month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, '0')}`;
      if (next === cursor) break;
      cursor = next;
    }
    return months;
  }, [transactions, currentMonthPrefix]);

  // [v7.6.67] The month the card figures follow: the picked month
  // under a specific_month scope, the current month otherwise.
  const balanceMonthPrefix = timeFilter === 'specific_month' ? selectedMonthPrefix : currentMonthPrefix;

  // [v7.6.67] Card title: the month name under a non-current picked
  // month, 'ဒီလ / This month' for the current month and every
  // other scope.
  const cardTitle =
    timeFilter === 'specific_month' && selectedMonthPrefix !== currentMonthPrefix
      ? (pickTpl('လက်ကျန် · {0}', 'Balance · {0}', lang, formatMonthPrefixLabel(selectedMonthPrefix, lang)))
      : (pick('လက်ကျန် · ဒီလ', 'Balance · This month', lang));

  const monthBalance = useMemo(() => {
    let opening = 0;
    let inflow = 0;
    let outflow = 0;
    for (const w of balanceScopeWallets) {
      let wIn = 0;
      let wOut = 0;
      let laterIn = 0;
      let laterOut = 0;
      for (const t of transactions) {
        if (!t.date) continue;
        if (!isWalletMatch(w, t.walletId)) continue;
        if (isTransferTransaction(t)) continue;
        // [v7.6.73] Reconcile lines are excluded here AND in
        // calculateWalletLiveBalance (S-02): opening = balance -
        // (scopedNet + laterNet) holds only because both agree.
        if (isReconcileTransaction(t)) continue;
        const amt = convertTxToMMK(walletMap, wallets, t);
        // [v7.6.67] The wallet's stored balance is today's balance,
        // so a past picked month's opening must subtract every LATER
        // month's net too — otherwise closing always equals today's
        // balance. Transactions dated before the scoped month enter
        // neither sum: they are already reflected in the starting
        // balance. Future-dated months count as later months.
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
      opening += convertToMMK(Number(w.balance) || 0, w.currency, w.exchangeRate) - (scopedNet + laterNet);
      inflow += wIn;
      outflow += wOut;
    }
    const net = inflow - outflow;
    return { opening, inflow, outflow, net, closing: opening + net };
  }, [balanceScopeWallets, transactions, balanceMonthPrefix, walletMap, wallets]);

  // [v7.5.55] Real sync refresh for the sync-detail modal: retry any
  // queued writes, then run the parent's full cloud refresh when provided.
  const handleRefreshSync = async () => {
    try {
      await syncQueue.processQueue();
    } catch (err) {
      console.warn('[TransactionsView] sync retry failed:', err);
    }
    try {
      await onRefreshSync?.();
    } catch (err) {
      console.warn('[TransactionsView] parent sync refresh failed:', err);
    }
  };

  // [v7.6.52] Records Manual Sync button: same behavior as the
  // Dashboard Hero sync button — spin + disabled while syncing,
  // signed-in only. Reuses handleRefreshSync (queue retry + the
  // parent's full cloud refresh), which previously only fed the
  // sync-detail modal.
  const handleCardSync = async () => {
    if (isCardSyncing) return;
    setIsCardSyncing(true);
    try {
      await handleRefreshSync();
    } finally {
      setIsCardSyncing(false);
    }
  };

  // [v7.5.60 S18] Type and category filters must never contradict each
  // other: picking a category adopts that category's type, and picking
  // a type clears a category of the other type — otherwise the list
  // goes silently empty with no explanation.
  const handleTypeFilterChange = (t: 'all' | 'income' | 'expense') => {
    setTypeFilter(t);
    if (t !== 'all' && selectedCategory !== 'all') {
      const cat = catMap.get(selectedCategory);
      if (cat && cat.type !== t) setSelectedCategory('all');
    }
  };
  const handleCategoryFilterChange = (v: string) => {
    setSelectedCategory(v);
    if (v !== 'all') {
      const cat = catMap.get(v);
      if (cat) setTypeFilter(cat.type);
    }
  };

  // [v7.6.68] One reset for the header ↺ and the sheet footer:
  // clears every filter term, exactly as the old notice-bar and
  // panel ↺ resets did. The month-picker open state is untouched.
  const handleResetAllFilters = () => {
    setDebouncedSearchTerm('');
    setTypeFilter('all');
    setTimeFilter('all');
    setSpecificDate(todayStr);
    setSelectedCategory('all');
    onResetWalletSelection();
    setEffectiveDataScope('all');
  };
  // [v7.6.68] The month picker sheet's open state.
  const [monthPickerOpen, setMonthPickerOpen] = useState(false);

  // [v7.5.55] The transaction limit window: both Guest and Free count
  // the calendar month (v7.5.68) — so the banner counts transactions
  // dated within the plan's window.
  const monthStartStr = useMemo(() => {
    const now = new Date();
    return getLocalDateString(new Date(now.getFullYear(), now.getMonth(), 1));
  }, []);
  const monthTxCount = useMemo(() => {
    // [v7.5.56] Limit-count rule (finding 34): a transaction counts
    // toward user U's limit iff tx.createdBy === U AND the wallet is U's
    // own OR a shared wallet U owns. A collaborator's transactions in a
    // shared wallet do NOT count toward the collaborator's limit.
    // Legacy transactions with no createdBy stamp are counted (assumed
    // own), preserving the v7.5.55 behaviour for pre-v7.5.56 data.
    const uid = user?.uid;
    return transactions.filter((t) => {
      if (!t.date || t.date < monthStartStr) return false;
      if (uid && t.createdBy && t.createdBy !== uid) return false;
      if (uid && t.createdBy === uid) {
        const w = walletMap.get(t.walletId) || wallets.find((wall) => isWalletMatch(wall, t.walletId));
        if (w && w.isSharedFromOther && w.ownerUid !== uid) return false;
      }
      return true;
    }).length;
  }, [transactions, monthStartStr, user?.uid, walletMap, wallets]);
  // [v7.5.68] Both Guest and Free count the calendar month.
  const isAtLimit =
    (plan === 'guest' || plan === 'free') && monthTxCount >= maxFreeTransactions;

  // [v7.6.68] Header reset: only when a CONTENT filter goes beyond
  // the time scope itself — a month/today-only scope has no reset
  // button (scope controls clear themselves); any additional
  // content filter shows it. Derived from the live timeFilter
  // state at render time, never a stored value.
  const showHeaderReset = activeFilterCount > (timeFilter === 'all' ? 0 : 1);
  // [v7.6.68] Drop-down label (exactly one thing — see
  // monthDropdownLabel.ts) and card-header wallet label (the
  // wallet name when there is only one wallet in total).
  const monthDropdownLabel = getMonthDropdownLabel(timeFilter, selectedMonthPrefix, lang);
  const walletHeaderLabel = getWalletHeaderLabel(wallets, balanceScopeWallets.length, lang);

  return (
    <div className="space-y-3 records-area-font">
      {/* [v7.6.42] space-y-3 — measured first-viewport waste, gaps only. */}
      {/* [v7.6.45] Records balance card (Part D) — Records tab ONLY,
          never the Dashboard hero. Compact navy: the title, wallet
          pill and eye share the top row (no dead space); the
          balance is 30px (text-3xl, the Hero's exact phone size)
          with a luminous glow; opening / closing / net sit on
          one compact row. [v7.6.67] The calendar left the card:
          the month drop down below the figure governs the page.
          [v7.6.68] The strip is gone; the drop down + picker sheet
          below the figure govern the page.
          Amounts use the lakh format with
          the exact kyat in the tooltip, like the rows below.
          [v7.6.58] Whole-card vivid treatment: saturated gradient
          ground, tinted chips behind the three sub-figures with
          bright tinted labels, a luminous glow on the big figure
          and the net, and a brighter title row. Tone semantics,
          numbers, labels, buttons and functions are unchanged.
          [v7.6.58 top-up] At 360px and below the chip labels and
          values WRAP instead of truncating: no ellipsis anywhere —
          the longest label fits at 9px and a long value drops its
          unit ('သိန်း' / 'L') to a second line.
          [v7.6.59] The big figure is the Hero's exact phone size
          (text-3xl, 30px, font-black — Dashboard.tsx:541) with
          the same glow and tone colour. Tone semantics, numbers,
          labels, buttons and functions are unchanged.
          [v7.6.60] FLAT like the Hero: the gradient ground, glow
          and tinted chips were never asked for — the user
          rejected them as a colour wash ('ရောင်ပြေး'). Removed:
          the ground is the flat #1E3A5F again, figures carry
          flat tone colours only, sub-figures are plain text with
          bright labels, buttons match the Hero's flat
          translucent style. The 30px figure, tone semantics,
          numbers, labels, buttons and functions are unchanged,
          and the 360px no-truncate behaviour is kept.
          [v7.6.62] RESEARCHED REDESIGN, SECOND STUDY: v7.6.61 was
          rejected on the phone ('အမဲကွက်ကြီး', 'စာတွေက ပျက်နေတယ်',
          'အရောင်တွေက သောက်တလွဲ ဖြစ်နေတယ်',
          'Font က စုတ်ပြတ်နေတယ်'). Root
          causes, proved from code and renders: the ground was a
          FLAT solid (#0F172A) so it read as a black patch; the
          custom variable webfont path (index.css @font-face,
          unicode-range subsets, font-synthesis:none, SW precache)
          put Myanmar shaping at the mercy of the phone's font
          delivery; the red-400/amber-300 shades were justified as
          a health-tier scale that answers a different question
          (financialHealth.ts:166), so the v7.6.57 -400 values are
          restored. The user then ordered ('ဖောင့်မလှ', 'အရောင်မလှ', 'လှအောင်ပြင်ပါ',
          'Website တွေအကုန်လိုက်လေ့လာပြီးမှ အရောင်အတွဲအစပ်လုပ်ပါ',
          'ခုဟာကြီးက ရွံစရာကြီး') — study
          all websites FIRST, then pair colours — and that a
          verbatim Hero copy was never ordered. Re-studied:
          FinPulse (devault.design) hero card #1F2A53 to #2B3566,
          never pure black; Midnight Banking (designmd.ai)
          gradient account cards, softened secondary text, tabular
          numerals; Crypto.com (uiskillbook.com) cool-blue hero
          gradients, 700-800 headlines, tabular figures; Fjord
          Bank (designlounge.live) near-black card, tabular
          amount; Kanonara + Material language support: Burmese
          is a Tall script needing generous leading. Treatment: a
          two-stop deep-indigo diagonal (indigo-950 to indigo-900
          — depth without gaudiness), self-hosted Padauk for the
          card text (full WOFF2 files, real 700 Bold face, no
          webfont CDN), a bold tabular figure with generous
          leading, the restored -400 tones, softened slate-300
          labels and emerald-300/rose-300 net. [v7.6.63] COLOURS
          UNCHANGED from v7.6.62 by order; only the typeface,
          the leading (1.7 — Burmese tall stacks no longer
          collide) and the eye/refresh button sizes changed.
          Tone meanings, numbers, labels, buttons and functions
          are unchanged.
          [v7.6.75 PENDING-C] SUPERSEDES the v7.6.62 position FOR
          THE FIGURE ONLY: the user answered 'ပြောင်းပါ' (2026-12-03)
          — the Records balance figure must match the Hero standard
          (30px, weight 900). The 700 cap was structural
          (Pyidaungsu/Padauk self-host 400/700 only, with
          font-synthesis:none), so the FIGURE alone now renders in
          the Hero's typeface stack (records-balance-figure in
          index.css) with font-black; the gradient ground, the
          balance-tone colour, the 30px size and the 1.7 leading
          are unchanged, and the REST of the Records area keeps
          Pyidaungsu. The v7.6.62 'verbatim Hero copy was never
          ordered' statement no longer governs the figure. */}
      <div className="balance-card-font rounded-3xl bg-gradient-to-br from-indigo-950 to-indigo-900 text-white px-3.5 py-3 max-[361px]:px-3 sm:px-4 shadow-[0_10px_28px_rgba(15,23,42,0.25)] space-y-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs font-bold leading-[1.7] text-white truncate">
            {cardTitle}
          </span>
          <div className="ml-auto flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              // [v7.6.72] Toggles the wallet dropdown below (the
              // selector's own trigger is hidden). The closure value
              // (NOT a functional update) is deliberate: the
              // selector's outside-click mousedown fires before this
              // click and already queued "closed", so the click's
              // own write must win with the pre-click value — a
              // functional flip would reopen it.
              onClick={() => {
                const next = !walletDropdownOpen;
                setWalletDropdownOpen(next);
                // [v7.6.72] Closing the sheet drops a pending
                // search-focus request with it.
                focusSearchOnOpenRef.current = false;
                if (next) setFiltersExpandedPersist(false);
              }}
              aria-expanded={walletDropdownOpen}
              className="inline-flex min-w-11 min-h-11 items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/20 text-xs font-bold text-white transition-colors cursor-pointer"
              title={pick('ပိုက်ဆံအိတ် ရွေးချယ်ရန်', 'Choose wallets', lang)}
            >
              {/* [v7.6.68] One wallet in total: its name shows;
                  more than one: the count display, as before. */}
              <span className="min-w-0 truncate">
                {walletHeaderLabel}
              </span>
              <ChevronDown className="w-3.5 h-3.5 opacity-80" />
            </button>
            <button
              type="button"
              onClick={() => {
                const next = !balanceHidden;
                setBalanceHidden(next);
                setGlobalHideBalances(next);
              }}
              className="min-w-11 min-h-11 p-2 rounded-lg bg-white/10 hover:bg-white/20 border border-white/20 text-white transition-colors cursor-pointer flex items-center justify-center shrink-0"
              aria-label={balanceHidden ? pick('လက်ကျန်ကို ပြမည်', 'Show balance', lang) : pick('လက်ကျန်ကို ဝှက်မည်', 'Hide balance', lang)}
              title={balanceHidden ? pick('လက်ကျန်ကို ပြမည်', 'Show balance', lang) : pick('လက်ကျန်ကို ဝှက်မည်', 'Hide balance', lang)}
            >
              {balanceHidden ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
            {/* [v7.6.68] Header reset: only when a content filter goes
                beyond the time scope itself (see showHeaderReset);
                one tap clears every filter term. */}
            {showHeaderReset && (
              <button
                type="button"
                onClick={handleResetAllFilters}
                data-header-reset
                className="min-w-11 min-h-11 p-2 rounded-lg bg-white/10 hover:bg-white/20 border border-white/20 text-white transition-colors cursor-pointer flex items-center justify-center shrink-0"
                aria-label={pick('Filter အားလုံး ပြန်ဖြတ်မည်', 'Reset all filters', lang)}
                title={pick('Filter အားလုံး ပြန်ဖြတ်မည်', 'Reset all filters', lang)}
              >
                <span className="text-lg leading-none font-bold">↺</span>
              </button>
            )}
            {user && (
              <button
                type="button"
                onClick={handleCardSync}
                disabled={isSyncing || isCardSyncing}
                className="min-w-11 min-h-11 p-2 rounded-lg bg-white/10 hover:bg-white/20 border border-white/20 text-white transition-colors cursor-pointer flex items-center justify-center shrink-0 disabled:opacity-50"
                title="Sync"
                aria-label={pick('Cloud နှင့် ထပ်မံချိတ်ဆက်မည်', 'Sync with Cloud', lang)}
              >
                <RefreshCw className={'w-4 h-4 ' + ((isSyncing || isCardSyncing) ? 'animate-spin' : '')} />
              </button>
            )}
            {/* [v7.6.72] Wallet dropdown: the card wallet button above
                owns the open state; the selector renders its popover
                only (hideTrigger, null while closed — zero in-flow
                size, no layout shift). The popover anchors below
                this header row and overlays the card body. */}
            <MultiWalletSelector
              wallets={visibleWalletsInFilter}
              selectedWalletIds={selectedWalletIds}
              onChangeSelectedWalletIds={(ids) => { onChangeSelectedWalletIds(ids); }}
              onExplicitSelection={onExplicitSelection}
              lang={lang}
              hideTrigger
              open={walletDropdownOpen}
              onOpenChange={setWalletDropdownOpen}
            />
          </div>
        </div>

        <div
          className={`text-3xl sm:text-4xl font-black tabular-nums leading-[1.7] records-balance-figure ${balanceToneClass(monthBalance.closing)}`}
          title={formatMMK(monthBalance.closing)}
        >
          {balanceHidden ? '••••' : formatLakhs(monthBalance.closing, lang)}
        </div>

        {/* [v7.6.68] Month drop down: the strip (pills + >> +
            scroll container) is gone — no horizontal scroll
            anywhere in the card. Tapping opens the picker sheet
            (MonthPickerSheet below); the label shows exactly one
            thing (see getMonthDropdownLabel).
            [v7.6.72] This row is shared with the category dropdown
            (moved from the filter sheet): same row count as
            before, no extra card row. Both controls keep their
            exact handlers; the month label contract is unchanged.
            [v7.6.72 top-up] Both default labels must stay fully
            visible at 361px too (measured: the category label
            clipped 3px MY / 7px EN at 361px with equal shares) —
            px-2.5/pr-7 chrome trims, gap-1.5, and a 1.05 share
            for the category side. No text sizing changes. */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setMonthPickerOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={monthPickerOpen}
            data-month-dropdown
            className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-2.5 py-2 text-left text-sm font-bold text-white transition-colors hover:bg-white/20 cursor-pointer"
          >
            <span className="min-w-0 flex-1 truncate">{monthDropdownLabel}</span>
            <ChevronDown className="w-4 h-4 shrink-0 opacity-80" />
          </button>
          <div className="relative min-w-0 flex-[1.05_1_0%]">
            <select
              id="tx-cat-filter"
              value={selectedCategory}
              onChange={(e) => handleCategoryFilterChange(e.target.value)}
              className="w-full appearance-none rounded-xl border border-white/20 bg-white/10 px-2.5 py-2 pr-7 text-left text-base font-bold text-white transition-colors hover:bg-white/20 focus:outline-none cursor-pointer truncate"
            >
              <option value="all">{pick('ကဏ္ဍ အားလုံး', 'All Categories', lang)}</option>
              {sortedCategoriesForFilter.map((c) => (
                <option key={c.id} value={c.id}>{c.type === 'income' ? '🟢' : '🔴'} {nameOf(c, lang)}</option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 shrink-0 opacity-80" />
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 max-[361px]:gap-1.5 text-[11px]">
          <div className="min-w-0">
            <div className="font-semibold leading-[1.7] max-[361px]:text-[9px] text-slate-300">{pick('လအစလက်ကျန်', 'Opening', lang)}</div>
            <div className={`font-bold leading-[1.7] tracking-tight max-[361px]:text-[10px] ${balanceToneClass(monthBalance.opening)}`} title={formatMMK(monthBalance.opening)}>
              {balanceHidden ? '••••' : formatLakhs(monthBalance.opening, lang)}
            </div>
          </div>
          <div className="min-w-0">
            <div className="font-semibold leading-[1.7] max-[361px]:text-[9px] text-slate-300">{pick('လအဆုံးလက်ကျန်', 'Closing', lang)}</div>
            <div className={`font-bold leading-[1.7] tracking-tight max-[361px]:text-[10px] ${balanceToneClass(monthBalance.closing)}`} title={formatMMK(monthBalance.closing)}>
              {balanceHidden ? '••••' : formatLakhs(monthBalance.closing, lang)}
            </div>
          </div>
          <div className="min-w-0">
            <div className="font-semibold leading-[1.7] max-[361px]:text-[9px] text-slate-300">{pick('အသားတင်', 'Net', lang)}</div>
            <div
              className={`font-bold leading-[1.7] tracking-tight max-[361px]:text-[10px] ${monthBalance.net >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}
              title={formatMMK(monthBalance.net)}
            >
              {balanceHidden ? '••••' : `${monthBalance.net >= 0 ? '+' : ''}${formatLakhs(monthBalance.net, lang)}`}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 pt-0.5">
          {onSelectTab && (
            <button
              type="button"
              onClick={() => onSelectTab('analytics')}
              className="px-1.5 py-2 rounded-lg bg-white/10 hover:bg-white/20 border border-white/20 text-xs font-bold text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {pick('အစီရင်ခံစာ', 'Reports', lang)}
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsPriceHistoryOpen(true)}
            className="inline-flex items-center gap-1 px-1.5 py-2 rounded-lg bg-white/10 hover:bg-white/20 border border-white/20 text-xs font-bold text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <History className="w-3.5 h-3.5" />
            {pick('ဈေးနှိုင်းယှဉ်', 'Price Compare', lang)}
          </button>
          {/* [v7.6.68] Filter button moved into the card (the slim
              bar below the card is gone). Same handler, same
              active-count badge. At 361px and below the decorative
              funnel icon hides so the label stays on one line. */}
          <button
            type="button"
            onClick={() => {
              const next = !filtersExpanded;
              // [v7.6.72] The Filter button never requests
              // search focus — only the card Search button does.
              focusSearchOnOpenRef.current = false;
              setFiltersExpandedPersist(next);
              // [v7.6.72] Opening the sheet closes the wallet dropdown
              // and vice versa (the card button does the mirror) —
              // the two popovers never stack.
              if (next) setWalletDropdownOpen(false);
            }}
            aria-expanded={filtersExpanded}
            data-filter-button
            className="relative inline-flex items-center gap-1 px-1.5 py-2 rounded-lg bg-white/10 hover:bg-white/20 border border-white/20 text-xs font-bold text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Filter className="w-3.5 h-3.5 [@media(max-width:361px)]:hidden" />
            <span>{pick('စစ်ထုတ်ရန်', 'Filter', lang)}</span>
            {activeFilterCount > 0 && (
              <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center border-2 border-white">{activeFilterCount}</span>
            )}
          </button>
          {/* [v7.6.72] Card search button (after Filter, filling the
              trailing space): opens the filter sheet AND focuses
              the search input so the user can type at once. Same
              translucent styling as its siblings; all four buttons
              use compact px-1.5 / gap-1 / nowrap sizing (measured:
              the 4th button wraps at 390px at the old px-3 sizing).
              When a search term is set it shows the filled
              (active) treatment so the applied search reads at a
              glance. The magnifier hides at <=361px exactly like
              the Filter funnel, so the label stays on one line. */}
          <button
            type="button"
            onClick={() => {
              focusSearchOnOpenRef.current = true;
              setWalletDropdownOpen(false);
              if (filtersExpanded) {
                // Sheet already open: focus the mounted input now.
                setTimeout(() => searchInputRef.current?.focus(), 0);
              } else {
                setFiltersExpandedPersist(true);
              }
            }}
            aria-expanded={filtersExpanded}
            data-search-button
            className={`relative inline-flex items-center gap-1 px-1.5 py-2 rounded-lg border text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${debouncedSearchTerm.trim() !== '' ? 'bg-white border-white text-slate-900' : 'bg-white/10 hover:bg-white/20 border-white/20 text-white'}`}
            title={pick('ဒီ စာရင်းထဲမှ ရှာမည်', 'Search within this list', lang)}
            aria-label={pick('ဒီ စာရင်းထဲမှ ရှာမည်', 'Search within this list', lang)}
          >
            <Search className="w-3.5 h-3.5 [@media(max-width:361px)]:hidden" />
            <span>{pick('ရှာရန်', 'Search', lang)}</span>
          </button>
        </div>
      </div>

      {/* [v7.6.68] Month picker sheet for the drop down above. */}
      <MonthPickerSheet
        open={monthPickerOpen}
        months={stripMonths}
        selectedMonthPrefix={selectedMonthPrefix}
        currentMonthPrefix={currentMonthPrefix}
        timeFilter={timeFilter}
        lang={lang}
        onSelectAll={() => { setTimeFilter('all'); setMonthPickerOpen(false); }}
        onSelectMonth={(prefix) => { setSelectedMonthPrefixPersist(prefix); setTimeFilter('specific_month'); setMonthPickerOpen(false); }}
        onSelectRange={(filter) => { setTimeFilter(filter as TimeFilterType); setMonthPickerOpen(false); }}
        onClose={() => setMonthPickerOpen(false)}
      />


      {/* Free tier limit banner warning if reached or close */}
      {isAtLimit && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs sm:text-sm text-amber-900 font-medium min-w-0">
            <Lock className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              {lang === 'my'
                ? plan === 'guest'
                  ? `Guest Mode ၏ ဒီလ အတွင်း ကန့်သတ်ချက် (${maxFreeTransactions} ခု) ပြည့်သွားပါပြီ။ ဆက်လက်မှတ်တမ်းတင်ရန် Premium သို့ အဆင့်မြှင့်ပါ။`
                  : `Free Plan ၏ ဒီလ အတွင်း ကန့်သတ်ချက် (${maxFreeTransactions} ခု) ပြည့်သွားပါပြီ။ နောက်လ ၁ ရက်နေ့မှာ ပြန်စလို့ ရပါမယ်။`
                : plan === 'guest'
                  ? `You reached the Guest Mode limit of ${maxFreeTransactions} transactions this month. Upgrade to Premium for unlimited records.`
                  : `You reached the Free Plan limit of ${maxFreeTransactions} transactions this month. You can add records again on the 1st of next month.`}
            </span>
          </div>
          <button
            onClick={onOpenUpgradeModal}
            className="px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-600 text-white hover:bg-amber-700 whitespace-nowrap"
          >
            {pick('အဆင့်မြှင့်မည်', 'Upgrade', lang)}
          </button>
        </div>
      )}

      {/* [v7.6.68] Filter panel — [v7.5.73] collapsible, collapsed
          by default. Nothing persistent below the card: the
          Filter button lives in the card above, and the search
          field is the panel's first row (the slim bar below the
          card is gone). Same controls in the same order. */}
      {filtersExpanded && (
      <div data-filter-box className="bg-white p-2 sm:p-3 rounded-2xl border border-slate-200 shadow-xs space-y-1.5 sm:space-y-2">
        <div className="space-y-1.5 sm:space-y-2">
          {/* [v7.6.72 top-up] SEARCH OWN ROW — revert of the
              footer-row move: the full placeholder ("ဒီ စာရင်းထဲမှ
              ရှာမည်" / "Search within this list", measured 129px /
              146px) cannot fit the one-row footer at 361px in
              either language (49px text viewport; even zero input
              padding leaves the row 8px short of the placeholder
              alone). The field is back on its own row at the top
              of the sheet — the pre-72 position — with the 72
              placeholder wording, handler, state, and focus
              behaviour unchanged. */}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            {/* [v7.6.44] Shared debounced input: typing re-renders
                only the input; the list filters on the debounced
                term (see the state comment above). */}
            <DebouncedSearchInput id="tx-search-input" inputRef={searchInputRef} type="text" placeholder={pick('ဒီ စာရင်းထဲမှ ရှာမည်', 'Search within this list', lang)} value={debouncedSearchTerm} onDebouncedChange={setDebouncedSearchTerm} className="w-full pl-8 pr-8 py-2 sm:py-2.5 text-base bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500" />
            {/* [v7.5.60 N2] Clear-search ✕, like Global Search / Categories. */}
            {debouncedSearchTerm && (
              <button type="button" onClick={() => setDebouncedSearchTerm('')} className="absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full hover:bg-slate-200 flex items-center justify-center text-slate-500 cursor-pointer" title={pick('ရှာဖွေမှု ရှင်းမည်', 'Clear search', lang)}>
                <span className="text-sm leading-none">✕</span>
              </button>
            )}
          </div>
          {/* [v7.6.72] ITEM 3 STOPPED (measurement gate): type + scope
              chips on ONE row do not fit at 361px with fully-visible
              labels (harness, Pyidaungsu loaded: 346px of chips in
              311px, even at 10px/px-1.5 compaction 312px). Per the
              order, the merge is NOT shipped: the two groups stay
              on their original separate rows below, with their
              original styling untouched. See the hold note for the
              variants measured and the options left open. */}
          <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg shrink-0 justify-center">
            <button type="button" onClick={() => handleTypeFilterChange('all')} className={`px-3 py-2 sm:py-2.5 text-xs font-semibold leading-relaxed rounded-md transition-colors cursor-pointer ${typeFilter === 'all' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}>{pick('အားလုံး', 'All', lang)}</button>
            <button type="button" onClick={() => handleTypeFilterChange('income')} className={`px-3 py-2 sm:py-2.5 text-xs font-semibold leading-relaxed rounded-md transition-colors flex items-center gap-1 cursor-pointer ${typeFilter === 'income' ? 'bg-emerald-600 text-white shadow-xs' : 'text-emerald-700 hover:bg-emerald-50'}`}><ArrowDownLeft className="w-3 h-3" />{pick('ဝင်', 'In', lang)}</button>
            <button type="button" onClick={() => handleTypeFilterChange('expense')} className={`px-3 py-2 sm:py-2.5 text-xs font-semibold leading-relaxed rounded-md transition-colors flex items-center gap-1 cursor-pointer ${typeFilter === 'expense' ? 'bg-rose-600 text-white shadow-xs' : 'text-rose-700 hover:bg-rose-50'}`}><ArrowUpRight className="w-3 h-3" />{pick('ထွက်', 'Out', lang)}</button>
          </div>
          {hasSharedWallets && (
            <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg shrink-0 justify-center" role="group" aria-label={pick('ပိုက်ဆံအိတ် အမျိုးအစား', 'Wallet scope', lang)}>
              <button type="button" onClick={() => setEffectiveDataScope('all')} className={`px-3 py-2.5 text-xs font-semibold leading-relaxed rounded-md transition-colors cursor-pointer ${effectiveDataScope === 'all' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}>{pick('အားလုံး', 'All', lang)}</button>
              <button type="button" onClick={() => setEffectiveDataScope('personal')} className={`px-3 py-2.5 text-xs font-semibold leading-relaxed rounded-md transition-colors cursor-pointer ${effectiveDataScope === 'personal' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}>👤 {pick('ကိုယ်ပိုင်', 'Personal', lang)}</button>
              <button type="button" onClick={() => setEffectiveDataScope('shared')} className={`px-3 py-2.5 text-xs font-semibold leading-relaxed rounded-md transition-colors cursor-pointer ${effectiveDataScope === 'shared' ? 'bg-amber-500 text-white shadow-xs' : 'text-amber-800 hover:bg-amber-50'}`}>🤝 {pick('မျှဝေထား', 'Shared', lang)}</button>
            </div>
          )}

          {/* [v7.6.72] Time-preset date pickers (restored): the
              specific-date / custom-range controls deleted with
              the old sheet row. They render ONLY in those two
              states, so the default sheet keeps its row count.
              [v7.5.55] B5: real date pickers — specific date
              (with prev/next day shifting) and custom range.
              Inner markup verbatim from pre-72. */}
          {timeFilter === 'specific_date' && (
            <div className="flex items-center gap-1 bg-slate-50 border border-slate-200 rounded-lg px-1 py-0.5 shrink-0">
              <button type="button" onClick={() => shiftSpecificDate(-1)} className="p-2 rounded-md text-slate-600 hover:bg-slate-200 cursor-pointer" title={pick('တစ်ရက် နောက်', 'Previous day', lang)}>
                <ChevronLeft className="w-4 h-4" />
              </button>
              <input type="date" value={specificDate} onChange={(e) => setSpecificDate(e.target.value)} className="bg-transparent text-base font-bold text-slate-700 focus:outline-none cursor-pointer" />
              <button type="button" onClick={() => shiftSpecificDate(1)} className="p-2 rounded-md text-slate-600 hover:bg-slate-200 cursor-pointer" title={pick('တစ်ရက် ရှေ့', 'Next day', lang)}>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
          {timeFilter === 'custom_range' && (
            <div className="flex items-center gap-1 bg-slate-50 border border-slate-200 rounded-lg px-1.5 py-0.5 shrink-0">
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="bg-transparent text-base font-bold text-slate-700 focus:outline-none cursor-pointer" />
              <span className="text-[11px] text-slate-400 font-bold">~</span>
              <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="bg-transparent text-base font-bold text-slate-700 focus:outline-none cursor-pointer" />
            </div>
          )}

          {/* [v7.6.72] Sheet footer: reset + bulk-select entry.
              The search field left this row (see the own-row
              revert above); the buttons keep their exact handlers
              and labels, and the spacer keeps the entry button
              right-aligned when no reset shows (pre-72 form). */}
          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-100">
            {(debouncedSearchTerm || typeFilter !== 'all' || timeFilter !== 'all' || selectedCategory !== 'all' || selectedWallet !== 'all' || selectedWalletIds.length > 0 || effectiveDataScope !== 'all') ? (
              <button type="button" onClick={handleResetAllFilters} className="inline-flex items-center gap-1 px-1.5 py-2 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100 text-xs font-bold cursor-pointer shrink-0 whitespace-nowrap">↺ {pick('ပြန်ဖြတ်မည်', 'Reset', lang)}</button>
            ) : (
              <span />
            )}
            <button
              type="button"
              onClick={() => { setSelectedIds(new Set()); setSelectMode(true); }}
              className="px-1.5 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 font-bold text-xs hover:bg-slate-50 cursor-pointer shrink-0 whitespace-nowrap"
            >
              {pick('☑ ရွေးပြီး ဖျက်မည်', '☑ Select & Delete', lang)}
            </button>
          </div>
        </div>
      </div>
      )}

      {/* [v7.6.68] The filter notice bar is deleted: the Filter
          badge + the header reset carry its meaning ("something
          is filtered, one tap clears it"). STATED LOSS: the
          "X of Y" count label. */}

      {/* [v7.6.64] Bulk-select selection bar (design1). [v7.6.68]
          The entry button moved to the filter sheet's footer, so
          the bar renders only while selection mode is on. */}
      {selectMode && (
        <div className="flex items-center gap-2 rounded-2xl bg-slate-900 text-white px-3.5 py-3">
          <span className="min-w-0 flex-1">
            <b>{selectedIds.size} {pick('ခု', 'selected', lang)}</b>{' '}
            {pick('ရွေးထားသည်', 'selected', lang)}
            <span className="block text-xs opacity-80" title={formatMMK(selectedTotal)}>
              {pick('စုစုပေါင်း', 'Total', lang)} {selectedTotal >= 0 ? '+' : ''}{formatLakhs(selectedTotal, lang)}
            </span>
          </span>
          <button
            type="button"
            onClick={exitSelectMode}
            className="px-3 py-2 rounded-xl bg-white text-slate-900 font-bold text-xs cursor-pointer shrink-0"
          >
            {pick('ပယ်ဖျက်မည်', 'Cancel', lang)}
          </button>
          <button
            type="button"
            disabled={selectedIds.size === 0}
            onClick={() => setShowBulkConfirm(true)}
            className="px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs cursor-pointer shrink-0 disabled:opacity-50"
          >
            {pick('ဖျက်မည်', 'Delete', lang)}
          </button>
        </div>
      )}

      {/* Transactions List — one card per day (Part D, v7.6.45). */}
      {filtered.length === 0 ? (
        <div className="bg-white/95 backdrop-blur-xl rounded-3xl border border-white/90 overflow-hidden shadow-[0_10px_28px_rgba(139,92,246,0.08),inset_1.5px_1.5px_3px_rgba(255,255,255,0.9)]">
          <div className="py-5 text-center text-slate-400 space-y-2 px-4">
            <JadeEmptyStateArt variant="records" className="w-20 h-20 mx-auto" />
            <p className="text-sm font-medium text-slate-600">
              {transactions.length > 0
                ? (pickTpl('ရွေးချယ်ထားသော Filter နှင့် ကိုက်ညီသည့် မှတ်တမ်း မရှိပါ (စုစုပေါင်း မှတ်တမ်း {0} ခု ရှိပါသည်)', 'No transactions match your current filters (Total {0} records exist)', lang, transactions.length))
                : (pick('စာရင်းမှတ်တမ်း မရှိသေးပါ', 'No transactions recorded yet.', lang))}
            </p>
            {transactions.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setDebouncedSearchTerm('');
                  setTypeFilter('all');
                  setTimeFilter('all');
                  setSelectedCategory('all');
                  onResetWalletSelection();
                  setEffectiveDataScope('all');
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-[#0B2620] bg-[#EAF0EC] hover:bg-emerald-100 border border-emerald-200 transition-colors cursor-pointer shadow-xs"
              >
                <span>{pick('🔍 Filter အားလုံးကို ဖြုတ်ပြီး အားလုံးကြည့်မည်', '🔍 Clear All Filters & Show All', lang)}</span>
              </button>
            )}
            {transactions.length === 0 && (
              <p className="text-xs text-slate-400">
                {pick('စာရင်းအသစ် ထည့်သွင်းရန် အောက်ခြေ Menu ရှိ "+" ခလုတ်ကို နှိပ်ပါ', 'Tap the "+" button in the bottom navigation to record your first entry.', lang)}
              </p>
            )}
          </div>
          </div>
        ) : (
          <div className="space-y-3">
            {groupedByDate.slice(0, visibleDays).map((group) => {
              const dayParts = splitDayCardParts(group.date, lang);
              // [v7.5.62] The wallet pill is only informative when a
              // day's rows use more than one wallet — when every row
              // uses the same wallet it just repeats the same name.
              const showWalletPill =
                new Set(group.transactions.map((t) => t.walletId)).size > 1;
              // [v7.5.63] Majority rule: the wallet most rows use that day is the
              // "default" — its rows show no wallet pill. Only rows using a minority
              // wallet get a pill (full text). If no single wallet is the majority
              // (tie), fall back to the old rule (show when the day mixes wallets,
              // or the wallet is shared).
              const walletCounts = new Map<string, number>();
              group.transactions.forEach((tx) => {
                walletCounts.set(tx.walletId, (walletCounts.get(tx.walletId) ?? 0) + 1);
              });
              const maxWalletCount = Math.max(0, ...walletCounts.values());
              const majorityWalletIds = [...walletCounts.entries()]
                .filter(([, count]) => count === maxWalletCount)
                .map(([id]) => id);
              const defaultWalletId = majorityWalletIds.length === 1 ? majorityWalletIds[0] : null;
              // [v7.6.46] Navy/purple-tinted border so the card stands
              // out from the white page background (white/90 border
              // blended in). Shadow and all inner rows unchanged.
              // [v7.6.55] Thicker, more saturated indigo border: the
              // 1px indigo-200 edge was not prominent enough.
              return (
                <div key={group.date} className="bg-white/95 backdrop-blur-xl rounded-3xl border-2 border-indigo-400 overflow-hidden shadow-[0_10px_28px_rgba(139,92,246,0.08),inset_1.5px_1.5px_3px_rgba(255,255,255,0.9)]">
                  {/* [v7.6.45] Day header: big numeral + month/year +
                      weekday on ONE line + day net + count chip (one card
                      per day). The old sticky header with in/out/net
                      badges is replaced; the rows below are
                      unchanged, and the day's in/out stay visible in
                      the summary bar above.
                      [v7.6.55] The weekday + month/year were two
                      stacked lines; they now share one non-wrapping
                      line ("စက်တင်ဘာ 2026 - ကြာသပတေး"), sized to fit
                      360px without clipping. */}
                  <div className="px-4 sm:px-5 pt-3 pb-2 flex items-center justify-between gap-3 border-b border-slate-100">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="text-[26px] leading-none font-extrabold text-slate-900 shrink-0">
                        {dayParts.dayNum}
                      </span>
                      <span className="min-w-0 truncate text-xs max-[361px]:text-[10px] font-bold text-slate-900 leading-[1.7]">
                        {dayParts.monthYear} - {dayParts.weekday}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`font-mono font-bold text-xs sm:text-sm ${group.net >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}
                        title={balanceHidden ? undefined : formatMMK(group.net)}
                      >
                        {balanceHidden ? '••••' : `${group.net >= 0 ? '+' : ''}${formatLakhs(group.net, lang)}`}
                      </span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-900">
                        {group.transactions.length} {pick('ခု', 'items', lang)}
                      </span>
                    </div>
                  </div>

                  {/* Transactions for this date */}
                  <div className="divide-y divide-slate-100">
                    {/* [v7.6.70] One line PER SPLIT ROW (stored order):
                        a split record's rows differ in shop AND
                        category, and the user combined them into one
                        record only to enter once — the display splits
                        row by row, never through the Shopping List
                        table. Rows sharing a shop still get separate
                        lines. Unsplit records render exactly one line,
                        as today. Day subtotals and the day count stay
                        transaction-level — nothing is double-counted.
                        Every line opens the same whole-record detail
                        view. splitShopGroups stays intact for its
                        other readers; the list no longer uses it. */}
                    {group.transactions.flatMap((t) => {
                      const rowAttributions = getSplitAttribution(t);
                      const storedRows = hasSplits(t) ? t.splits! : null;
                      const isSplitRecord = storedRows !== null;
                      // The whole-record table is redundant only when
                      // every item is already on a row-line (exact
                      // name + amount cover); otherwise it stays on
                      // line 1, labeled as the record total.
                      const itemsExactlyCovered = isSplitRecord && splitItemsExactlyCovered(t);
                      return rowAttributions.map((attribution, groupIdx) => {
                      const row = storedRows ? storedRows[groupIdx] : undefined;
                      const isFirstLine = groupIdx === 0;
                      // Each line shows ITS row's category (the
                      // primary for a single-line record — the same
                      // value as today); Line 2 shows THIS row's
                      // amount.
                      const lineCatId = attribution.categoryId || t.category;
                      const lineSubId = attribution.subCategoryId;
                      // [v7.6.70] The row's OWN stored item (never
                      // inferred): name plus the stored price × qty ×
                      // unit in the items-table format. No breakdown
                      // → the name alone.
                      const rowItemName = (row?.itemName || '').trim();
                      const rowPrice = row?.price;
                      const rowHasBreakdown = typeof rowPrice === 'number' && Number.isFinite(rowPrice) && rowPrice > 0;
                      const rowQuantityRaw = row?.quantity;
                      const rowQuantity = rowHasBreakdown ? (typeof rowQuantityRaw === 'number' && Number.isFinite(rowQuantityRaw) && rowQuantityRaw > 0 ? rowQuantityRaw : 1) : 0;
                      const rowUnit = (row?.unit || '').trim();
                      const cat = catMap.get(lineCatId);
                      const subCat = lineSubId ? subCatMap.get(lineSubId) : undefined;
                      const wallet = walletMap.get(t.walletId);
                      const isIncome = t.type === 'income';
                      // [v7.6.55] Vivid row accents: the sub-category pill
                      // is tinted with this row's category colour (the
                      // same curated colour the icon tile shows). Only
                      // 6-digit hex colours tint; anything else keeps
                      // the grey pill, and the slate text stays dark so
                      // the pill stays readable at a glance.
                      const tileColor = getCategoryTileColor(cat, isIncome);
                      const tileTintStyle = /^#[0-9a-fA-F]{6}$/.test(tileColor)
                        ? { backgroundColor: `${tileColor}1A`, borderColor: `${tileColor}66` }
                        : undefined;
                      // [v7.5.60 S3] Row amounts in lakhs like the summary
                      // bar (exact kyat in the tooltip); foreign-currency
                      // wallets keep their own currency format.
                      const amountMMK = convertToMMK(attribution.amount, wallet?.currency, wallet?.exchangeRate);
                      const isMMK = !wallet?.currency || wallet.currency === 'MMK';
                      // [v7.6.15] Fuel line: the linked FuelLog's type /
                      // litres / station, joined by transactionId only.
                      // Shown regardless of the note text — it is data,
                      // not a note, so no note comparison is made. A
                      // record with no linked log gets '' and renders
                      // exactly as before.
                      const linkedFuelLog = findFuelLogForTransaction(fuelLogs, t.id);
                      const fuelLine = formatFuelRowLine(linkedFuelLog);
                      // [v7.6.64] Bulk select: deletable only when
                      // the row's own delete permission allows it.
                      const rowPerms = getCollaboratorPermissions(wallet, user?.email, user?.uid);
                      const rowCanDelete = isIncome ? rowPerms.canDeleteIncome : rowPerms.canDeleteExpense;
                      // [v7.5.62] Line 3 only exists when it has content —
                      // an empty div still costs pt-0.5 + space-y-1 on
                      // every row. [v7.6.41] Note / items / fuel line /
                      // creator chip are whole-record facts: they render
                      // on the FIRST line only. [v7.6.70] Every split
                      // row-line carries Line 3 (its shop pill, its item
                      // name, its split badge), so any split record
                      // renders Line 3 on every line; unsplit records
                      // keep the first-line-only rule exactly as today.
                      const hasLine3Content =
                        (isFirstLine &&
                          (!!t.note ||
                            !!t.source ||
                            (t.items && t.items.length > 0) ||
                            hasSplits(t) ||
                            !!fuelLine ||
                            (isSharedWallet(wallet) &&
                              !!(t.createdByName || (t.createdBy && t.createdBy === user?.uid))))) ||
                        hasSplits(t);
                      // [v7.6.02] Collapsed unit_qty rows: the item name
                      // lives only in t.items[0].name while t.note is
                      // only the typed note, so the name was unreachable
                      // anywhere in the list. Show the first named item
                      // (plus a +N count, the v7.5.94 calendar
                      // convention) first in Line 3 — unitPrice rows
                      // only; shopping rows keep their buttons and
                      // direct rows already carry the name in the note.
                      // When the note merely repeats the single name
                      // (trim + case-insensitive), show it once: the
                      // quoted note span is suppressed.
                      const unitQtyItemNames = t.unitPrice
                        ? (t.items || [])
                            .map((it) => (it.name || '').trim())
                            .filter((n) => n.length > 0)
                        : [];
                      const unitQtyItemLabel =
                        unitQtyItemNames.length === 0
                          ? ''
                          : unitQtyItemNames.length === 1
                            ? unitQtyItemNames[0]
                            : `${unitQtyItemNames[0]} +${unitQtyItemNames.length - 1} မျိုး`;
                      const noteRepeatsItemName =
                        unitQtyItemNames.length === 1 &&
                        !!t.note &&
                        t.note.trim().toLowerCase() === unitQtyItemNames[0].toLowerCase();

                      return (
                        <div
                          key={`${t.id}::${groupIdx}`}
                          onClick={() => { if (selectMode) { if (rowCanDelete) toggleSelectTx(t.id); } else setViewingTx(t); }}
                          className="p-3 sm:p-3.5 sm:px-6 hover:bg-slate-50/80 transition-colors cursor-pointer"
                          title={pick('နှိပ်၍ ကြည့်မည်', 'Tap to view', lang)}
                        >
                          {/* [v7.5.95 T1] Header line only — the expanded
                              item table is a sibling below (full width),
                              NOT inside the flex-1 middle column, where
                              w-full only bought ~131px and names
                              wrapped per-syllable with price/amount
                              overlapping. */}
                          <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            {selectMode && rowCanDelete && (
                              <button
                                type="button"
                                role="checkbox"
                                aria-checked={selectedIds.has(t.id)}
                                aria-label={pick('ရွေးချယ်မည်', 'Select', lang)}
                                onClick={(e) => { e.stopPropagation(); toggleSelectTx(t.id); }}
                                className={`w-[22px] h-[22px] rounded-md border-2 flex items-center justify-center shrink-0 cursor-pointer ${selectedIds.has(t.id) ? 'bg-teal-700 border-teal-700 text-white' : 'border-slate-300 bg-white'}`}
                              >
                                {selectedIds.has(t.id) ? '✓' : ''}
                              </button>
                            )}
                            <CategoryTile
                              categoryId={cat?.id}
                              icon={cat?.icon}
                              color={tileColor}
                              sizeClassName="w-10 h-10 sm:w-11 sm:h-11"
                              roundedClassName="rounded-2xl"
                              iconClassName="w-5 h-5"
                              extraClassName="text-white shadow-[2px_3px_8px_rgba(0,0,0,0.12),inset_1px_1px_2px_rgba(255,255,255,0.6)]"
                            />

                            <div className="min-w-0 flex-1 space-y-1">
                              {/* Line 1: Category & Subcategory */}
                              {/* [v7.5.63] No truncation — the name wraps to
                                  a second line and the pill drops to its own
                                  line when it does not fit beside the name. */}
                              <div className="flex items-center gap-2 min-w-0 flex-wrap">
                                <span className="font-bold text-sm sm:text-base text-slate-900 min-w-0 flex-1">
                                  {getCategoryDisplayName(lineCatId, categories, lang)}
                                </span>
                                {subCat && (
                                  <span
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-800 text-[10.5px] font-semibold border border-slate-200 shrink-0"
                                    style={tileTintStyle}
                                  >
                                    {/* [v7.6.48] Sub-category's own resolved icon; no categoryId. */}
                                    <CategoryIcon name={resolveSubCategoryIconValue(subCat, cat)} className="w-3 h-3 shrink-0" />
                                    <span>{nameOf(subCat, lang)}</span>
                                  </span>
                                )}
                              </div>

                              {/* Line 2: Amount & Wallet */}
                              <div className="flex items-center gap-2 min-w-0 flex-wrap">
                                <span className={`font-mono font-extrabold text-[13px] sm:text-sm shrink-0 ${isIncome ? 'text-emerald-600' : 'text-rose-500'}`} title={balanceHidden ? undefined : formatMMK(amountMMK)}>
                                  {balanceHidden ? '••••' : (isIncome ? `+${isMMK ? formatLakhs(amountMMK, lang) : formatCurrency(attribution.amount, wallet?.currency)}` : `-${isMMK ? formatLakhs(amountMMK, lang) : formatCurrency(attribution.amount, wallet?.currency)}`)}
                                </span>
                                {!balanceHidden && wallet && wallet.currency && wallet.currency !== 'MMK' && (
                                  <span
                                    className="inline text-slate-400 text-[10px] font-mono shrink-0"
                                    title={formatMMK(amountMMK)}
                                  >
                                    ≈ {formatMMK(amountMMK)}
                                  </span>
                                )}
                                {/* [v7.5.56] Wallet pill (finding 25): shared
                                    wallets show "Shared" text + 🤝 + owner
                                    name, not just a different colour. An
                                    unresolvable wallet shows a neutral label,
                                    never the raw walletId.
                                    [v7.5.62] Shown only when it tells the
                                    rows apart (mixed wallets that day) or
                                    the wallet is shared (🤝 + owner info). */}
                                {(defaultWalletId === null
                                  ? (showWalletPill || isSharedWallet(wallet))
                                  : t.walletId !== defaultWalletId) && (
                                <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold border max-w-full flex-wrap ${
                                  isSharedWallet(wallet)
                                    ? 'bg-amber-100 text-amber-900 border-amber-400'
                                    : 'bg-indigo-100 text-indigo-900 border-indigo-300'
                                }`}>
                                  {wallet ? (
                                    <>
                                      {isSharedWallet(wallet) && <span>{pick('🤝 မျှဝေထား', '🤝 Shared', lang)}</span>}
                                      <span>{(nameOf(wallet, lang)) || wallet.name}</span>
                                      {isSharedWallet(wallet) && getWalletOwnerName(wallet) && (
                                        <span>({getWalletOwnerName(wallet)})</span>
                                      )}
                                    </>
                                  ) : (
                                    <span>{pick('ပိုက်ဆံအိတ်', 'Wallet', lang)}</span>
                                  )}
                                </span>
                                )}
                              </div>

                              {/* Line 3: Note / Shopping / Package */}
                              {hasLine3Content && (
                              <div className="flex items-center gap-2 min-w-0 flex-wrap text-xs text-slate-500 pt-0.5">
                                {/* [v7.6.70] Shop pill — on every split
                                    row-line: the shop THIS row was bought
                                    at (the row's effective shop). Unsplit
                                    records show no pill, exactly as
                                    today. */}
                                {isSplitRecord && attribution.shopName && (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-emerald-100 text-emerald-900 text-[10px] font-bold border border-emerald-300 shrink-0">
                                    🏪 {attribution.shopName}
                                  </span>
                                )}
                                {/* [v7.6.70] Row item, inline: the row's
                                    OWN stored name (never inferred) with
                                    its stored price × qty × unit in the
                                    items-table format. A row with no
                                    stored name shows nothing here. */}
                                {isSplitRecord && rowItemName && (
                                  <span className="text-slate-700 font-semibold text-[11px] min-w-0 break-words">
                                    {rowItemName}
                                    {rowHasBreakdown && (
                                      <span className="text-[11px] text-slate-500 font-mono whitespace-nowrap">
                                        {' '}({formatMMK(rowPrice ?? 0)} × {rowQuantity}{rowUnit ? ` ${displayMenuUnit(rowUnit)}` : ''})
                                      </span>
                                    )}
                                  </span>
                                )}
                                {/* [v7.5.56] Who added it (finding 38): the
                                    creator's name on rows in shared wallets.
                                    Own rows show "ကိုယ်တိုင်" when the stamp
                                    is missing but the creator is the viewer. */}
                                {isFirstLine && isSharedWallet(wallet) && (t.createdByName || (t.createdBy && t.createdBy === user?.uid)) && (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-900 text-[10px] font-bold border border-amber-300 shrink-0">
                                    👤 {t.createdBy && Array.isArray((wallet as any)?.deletedMemberUids) && (wallet as any).deletedMemberUids.includes(t.createdBy)
                                      ? DELETED_USER_LABEL[lang]
                                      : (t.createdByName || (pick('ကိုယ်တိုင်', 'You', lang)))}
                                  </span>
                                )}
                                {/* [v7.6.15] Fuel line (linked FuelLog only):
                                    fuel type · litres · station. First
                                    in Line 3, ahead of the item name /
                                    note, and shown even when the note is
                                    empty — fuel records otherwise showed
                                    nothing here at all. */}
                                {isFirstLine && fuelLine && (
                                  <span className="text-slate-700 font-semibold text-[11px] min-w-0 break-words">
                                    {fuelLine}
                                  </span>
                                )}
                                {isFirstLine && unitQtyItemLabel && (
                                  <span className="text-slate-700 font-semibold text-[11px] min-w-0 break-words">
                                    {unitQtyItemLabel}
                                  </span>
                                )}
                                {isFirstLine && t.note && !noteRepeatsItemName && (
                                  <span className="text-slate-600 italic text-[11px]">
                                    "{t.note}"
                                  </span>
                                )}
                                {isFirstLine && t.source && (
                                  <span className="text-slate-600 italic text-[11px]">
                                    · {t.source}
                                  </span>
                                )}

                                {/* [v7.6.07] Split badge: how many
                                    categories this one record is split
                                    across (primary category + amount stay
                                    in Lines 1–2, as today). [v7.6.70] On
                                    EVERY split row-line: a later line
                                    without it reads as a standalone
                                    record. */}
                                {hasSplits(t) && (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-violet-50 text-violet-900 border border-violet-300 shadow-2xs shrink-0">
                                    {pickTpl('{0} မျိုး ခွဲ', 'Split ×{0}', lang, t.splits!.length)}
                                  </span>
                                )}

                                {isFirstLine && t.items && t.items.length > 0 && (
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    {(!t.unitPrice) ? (
                                      <>
                                      <button
                                        type="button"
                                        onClick={(e) => { e.stopPropagation(); setIsPriceHistoryOpen(true); }}
                                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-indigo-50 text-indigo-900 border border-indigo-300 hover:bg-indigo-100 cursor-pointer shadow-2xs"
                                        title={pick('ဈေးနှိုင်းယှဉ်ကြည့်မည်', 'Compare prices', lang)}
                                      >
                                        <History className="w-3.5 h-3.5 text-indigo-700 shrink-0" />
                                        <span>{pick('ဈေးနှိုင်းယှဉ်', 'Compare', lang)}</span>
                                      </button>
                                      {/* [v7.6.70] No Shopping button when
                                          the table is suppressed: every
                                          item is already on a row-line.
                                          The Compare button above stays. */}
                                      {!(isSplitRecord && itemsExactlyCovered) && (
                                      <button
                                        type="button"
                                        onClick={(e) => { e.stopPropagation(); setExpandedShoppingTxIds((p) => ({ ...p, [t.id]: !p[t.id] })); }}
                                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-amber-50 text-amber-900 border border-amber-300 hover:bg-amber-100 cursor-pointer shadow-2xs"
                                      >
                                        <ShoppingCart className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                                        <span>{pick('စျေးဝယ်စာရင်း', 'Shopping', lang)}</span>
                                        <span className="text-[8px] opacity-60">{expandedShoppingTxIds[t.id] ? '▲' : '▼'}</span>
                                      </button>
                                      )}
                                      </>
                                    ) : (
                                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200 shadow-2xs">
                                        <Package className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                                        x {t.items[0]?.quantity || t.quantity || 1}{t.items[0]?.unit && t.items[0]?.unit.trim() ? ` ${displayMenuUnit(t.items[0]?.unit)}` : ''}
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>
                              )}

                            </div>
                          </div>

                          {/* Right Side Actions & Cloud Badge — first
                              line only: edit / delete / sync act on the
                              whole record, so later lines of a
                              multi-shop record carry no duplicate
                              buttons. Every line still opens the
                              whole-record detail view on tap. */}
                          {isFirstLine && (
                          <div className="flex items-center gap-1 sm:gap-2 shrink-0 ml-2">
                            {/* Per-Transaction Sync Status Badge & Error Tracker Trigger */}
                            {(() => {
                              const syncInfo = getTransactionSyncStatus(t, cloudTxIds);
                              return (
                                <button
                                  type="button"
                                  onClick={(e) => { e.stopPropagation(); setSelectedTxForSyncModal(t); }}
                                  className={`inline-flex items-center gap-1 px-1.5 sm:px-2 py-0.5 rounded-lg text-[10px] font-bold border transition-transform active:scale-95 cursor-pointer shadow-2xs ${syncInfo.badgeClass}`}
                                  title={labelOf(syncInfo, lang)}
                                >
                                  {syncInfo.state === 'synced' && <Cloud className="w-3 h-3 text-emerald-600 shrink-0" />}
                                  {syncInfo.state === 'pending' && <Clock className="w-3 h-3 text-amber-600 shrink-0" />}
                                  {syncInfo.state === 'failed' && <AlertTriangle className="w-3 h-3 text-rose-600 shrink-0 animate-bounce" />}
                                  {syncInfo.state === 'offline' && <WifiOff className="w-3 h-3 text-slate-500 shrink-0" />}
                                  {syncInfo.state !== 'synced' && (
                                  <span>
                                    {/* [v7.5.60 S11] Short label on phones too
                                        (was icon-only), in Myanmar when the
                                        app language is Myanmar.
                                        [v7.5.63] Synced rows are icon-only by
                                        design — the green cloud chip is the
                                        synced cue and "သိမ်း" repeated on
                                        every row. Other states keep the
                                        short label. */}
                                    {lang === 'my'
                                      ? (syncInfo.state === 'pending' ? 'စောင့်' : syncInfo.state === 'failed' ? 'အမှား' : 'အော့ဖ်လိုင်း')
                                      : (syncInfo.state === 'pending' ? 'Local' : syncInfo.state === 'failed' ? 'Error' : 'Offline')}
                                  </span>
                                  )}
                                </button>
                              );
                            })()}

                            {(() => {
                              const perms = getCollaboratorPermissions(wallet, user?.email, user?.uid);
                              const canEdit = isIncome ? perms.canEditIncome : perms.canEditExpense;
                              const canDelete = isIncome ? perms.canDeleteIncome : perms.canDeleteExpense;

                              return (
                                <div className="flex items-center gap-0.5">
                                  {canEdit ? (
                                    <button
                                      onClick={(e) => { e.stopPropagation(); onEditTransaction(t); }}
                                      className="p-2 sm:p-2.5 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors cursor-pointer"
                                      title={pick('မှတ်တမ်း ပြင်ဆင်မည်', 'Edit record', lang)}
                                    >
                                      <Edit2 className="w-4 h-4" />
                                    </button>
                                  ) : (
                                    <span
                                      className="p-2 sm:p-2.5 text-slate-200 cursor-not-allowed"
                                      title={pick('Wallet ပိုင်ရှင်မှ ပြင်ဆင်ခွင့် ပိတ်ထားပါသည်', 'Edit disabled', lang)}
                                    >
                                      <Lock className="w-3.5 h-3.5" />
                                    </span>
                                  )}

                                  {canDelete ? (
                                    <button
                                      onClick={(e) => { e.stopPropagation(); setTxToDelete(t); }}
                                      className="p-2 sm:p-2.5 text-rose-500 bg-rose-50 hover:text-rose-700 hover:bg-rose-100 rounded-lg transition-colors cursor-pointer"
                                      title={pick('မှတ်တမ်း ဖျက်မည်', 'Delete record', lang)}
                                    >
                                      <Trash2 className="w-4 h-4" />
                                    </button>
                                  ) : (
                                    <span
                                      className="p-2 sm:p-2.5 text-slate-200 cursor-not-allowed"
                                      title={pick('Wallet ပိုင်ရှင်မှ ဖျက်ပိုင်ခွင့် ပိတ်ထားပါသည်', 'Delete disabled', lang)}
                                    >
                                      <Lock className="w-3.5 h-3.5" />
                                    </span>
                                  )}
                                </div>
                              );
                            })()}
                          </div>
                          )}
                        </div>
                        {/* [v7.5.95 T1] Expanded table hoisted out of the
                            flex-1 middle column to full row width. Whole-
                            record items: shown under the first line only.
                            [v7.6.70] Suppressed for a split record whose
                            items are exactly covered by its row-lines;
                            when kept, its header says record total. */}
                        {isFirstLine && t.items && t.items.length > 0 && expandedShoppingTxIds[t.id] && !(isSplitRecord && itemsExactlyCovered) && (
                          <div className="mt-2.5 w-full p-2.5 bg-amber-50/70 rounded-xl border border-amber-200 text-xs space-y-1.5 animate-fadeIn">
                            <div className="text-[11px] font-bold text-amber-950 pb-1 border-b border-amber-200/80 flex items-center justify-between">
                              <span>🛒 {lang === 'my' ? (isSplitRecord ? 'ဝယ်ယူခဲ့သည့် ပစ္စည်းအသေးစိတ် (မှတ်တမ်းစုစုပေါင်း):' : 'ဝယ်ယူခဲ့သည့် ပစ္စည်းအသေးစိတ်:') : (isSplitRecord ? 'Itemized Purchases (record total):' : 'Itemized Purchases:')}</span>
                              <span className="font-mono text-amber-900">{t.items.length} items</span>
                            </div>
                            <div className="space-y-1">
                              {t.items.map((item, idx) => (
                                <div key={idx} className="flex flex-wrap items-center justify-between gap-2 font-medium text-slate-800">
                                  <span className="flex flex-1 flex-wrap items-center gap-1 min-w-0">
                                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0"></span>
                                    <span className="min-w-0 flex-1 break-words">{item.name}</span>
                                    {/* [v7.6.01] Unit beside price × quantity, normalized
                                        ('တစ်ခု' → 'ခု', 'တစ်ဗူး' → 'ဗူး'); no suffix
                                        when the stored unit is missing/blank.
                                        [v7.6.01 top-up] Row wraps: a long unit
                                        drops below the name instead of squeezing
                                        / overlapping it. */}
                                    <span className="text-[11px] text-slate-500 font-mono shrink-0 whitespace-nowrap">
                                      ({formatMMK(item.price)} × {item.quantity}{item.unit && item.unit.trim() ? ` ${displayMenuUnit(item.unit)}` : ''})
                                    </span>
                                  </span>
                                  <span className="font-bold font-mono text-slate-900 shrink-0 whitespace-nowrap">
                                    {formatMMK(item.amount)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                        </div>
                      );
                    });
                  })}
                  </div>
                </div>
              );
            })}
        </div>
        )}

      {/* Load More Button (when more days exist) */}
      {groupedByDate.length > visibleDays && (
        <div className="py-5 text-center bg-white/95 backdrop-blur-xl rounded-3xl border border-white/90 shadow-[0_10px_28px_rgba(139,92,246,0.08)]">
          <button
            type="button"
            onClick={() => setVisibleDays((d) => d + 30)}
            className="px-6 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-colors cursor-pointer active:scale-95"
          >
            {pick('📄 နောက်ထပ် ကြည့်မည် (+30 ရက်)', '📄 Load More (+30 days)', lang)}
          </button>
          <div className="text-[10px] text-slate-400 mt-2">
            {groupedByDate.length - visibleDays} {pick('ရက် ကျန်ရှိပါသည်', 'more days', lang)}
          </div>
        </div>
      )}

      {/* [v7.5.55] B17b: delete confirmation dialog (replaces window.confirm). */}
      {txToDelete && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4" onClick={() => setTxToDelete(null)}>
          <div className="bg-white w-full max-w-sm rounded-3xl shadow-2xl border border-slate-200 p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-bold text-base text-slate-900">
              {pick('ဤမှတ်တမ်းကို ဖျက်ရန် သေချာပါသလား?', 'Delete this transaction?', lang)}
            </h3>
            <p className="text-xs text-slate-500">
              {(() => {
                const w = walletMap.get(txToDelete.walletId);
                const mmk = convertToMMK(txToDelete.amount, w?.currency, w?.exchangeRate);
                const isMMK = !w?.currency || w.currency === 'MMK';
                return (
                  <span title={formatMMK(mmk)}>
                    {getCategoryDisplayName(txToDelete.category, categories, lang)} · {txToDelete.type === 'income' ? '+' : '-'}{isMMK ? formatLakhs(mmk, lang) : formatCurrency(txToDelete.amount, w?.currency)} · {formatLocalizedDate(txToDelete.date, lang)}
                  </span>
                );
              })()}
              {txToDelete.note ? ` · "${txToDelete.note}"` : ''}
            </p>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setTxToDelete(null)}
                className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold text-xs cursor-pointer"
              >
                {pick('မလုပ်တော့ပါ', 'Cancel', lang)}
              </button>
              <button
                type="button"
                onClick={() => { const id = txToDelete.id; setTxToDelete(null); onDeleteTransaction(id); }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs cursor-pointer"
              >
                {pick('ဖျက်မည်', 'Delete', lang)}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* [v7.6.64] Bulk-delete confirmation (design1). */}
      {showBulkConfirm && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4" onClick={() => setShowBulkConfirm(false)}>
          <div className="bg-white w-full max-w-sm rounded-3xl shadow-2xl border border-slate-200 p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-bold text-base text-slate-900">
              {pick('အတည်ပြုချက်', 'Confirm', lang)}
            </h3>
            <p className="text-xs text-slate-500 leading-relaxed" title={formatMMK(selectedTotal)}>
              {pickTpl('မှတ်တမ်း {0} ခု (စုစုပေါင်း {1}{2}) ကို ဖျက်ရန် သေချာပါသလား? အတည်ပြုပြီးနောက် ၆ စက္ကန့်အတွင်း Undo လုပ်နိုင်ပါသည်။', 'Delete {0} records (total {1}{2})? You can undo for 6 seconds after confirming.', lang, selectedIds.size, selectedTotal >= 0 ? '+' : '', formatLakhs(selectedTotal, lang))}
            </p>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowBulkConfirm(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 font-semibold text-xs cursor-pointer"
              >
                {pick('မလုပ်တော့ပါ', 'Cancel', lang)}
              </button>
              <button
                type="button"
                onClick={() => void confirmBulkDelete()}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs cursor-pointer"
              >
                {pick('ဖျက်မည်', 'Delete', lang)}
              </button>
            </div>
          </div>
        </div>
      )}


      {/* Item Price History and Comparison Modal */}
      <ItemPriceHistoryModal
        isOpen={isPriceHistoryOpen}
        onClose={() => setIsPriceHistoryOpen(false)}
        transactions={transactions}
        categories={categories}
        wallets={wallets}
        lang={lang}
      />

      {/* Per-Transaction Sync Detail & Error Tracker Modal */}
      <TransactionSyncDetailModal
        transaction={selectedTxForSyncModal}
        cloudTxIds={cloudTxIds}
        categories={categories}
        lang={lang}
        onClose={() => setSelectedTxForSyncModal(null)}
        onRefreshSync={handleRefreshSync}
      />

      {/* [v7.6.11] Read-only record view — tap a row to view; the
          Edit button inside the view opens the existing edit form.
          canEdit mirrors the row pencil's permission check; the
          edit handler's own gate still applies on Edit tap. */}
      <TransactionDetailModal
        transaction={viewingTx}
        categories={categories}
        wallets={wallets}
        lang={lang}
        fuelLog={viewingTx ? findFuelLogForTransaction(fuelLogs, viewingTx.id) : undefined}
        maintenanceLog={viewingTx ? findMaintenanceLogForTransaction(maintenanceLogs, viewingTx.id) : undefined}
        canEdit={(() => {
          if (!viewingTx) return true;
          const w = walletMap.get(viewingTx.walletId);
          const perms = getCollaboratorPermissions(w, user?.email, user?.uid);
          return viewingTx.type === 'income' ? perms.canEditIncome : perms.canEditExpense;
        })()}
        onClose={() => setViewingTx(null)}
        onEdit={(tx) => onEditTransaction(tx)}
      />
    </div>
  );
};
