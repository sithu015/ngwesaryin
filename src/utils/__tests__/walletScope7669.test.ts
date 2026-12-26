// [v7.6.69] ONE global wallet pick (user order 2026-12-02 07:44,
// reversing the 2026-11-23 independence decision and the v7.6.67
// "edit keeps own wallet" rule): App holds the pick; Dashboard,
// Records, Debts and Analytics all read from it and write to it.
// The edit form opens on the PICKED wallet (saving moves the
// record); with no pick an edit keeps the record's own wallet.
// Analytics gains the same MultiWalletSelector Records uses, and
// the pick scopes its totals and the PDF statement. Debt,
// repayment, transfer and the three vehicle forms follow the pick.
// BudgetModal and SavingsPots are deliberately excluded (see the
// last describe). SpendingComparisonView was excluded in v7.6.69
// too; [v7.6.75 4-F6] reverses that exclusion — the comparison now
// follows the global pick (see the amended test below).
// Source-text assertions (no test renderer in this repo; vitest
// node env). NO path comparisons: sources are read via
// new URL(..., import.meta.url).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  getPickedWallets,
  getSingleSelectedWalletId,
} from '../../utils/walletSelectionLabel';
import {
  VERSION_HISTORY,
  CURRENT_APP_VERSION,
  CURRENT_BUILD_NUMBER,
} from '../../data/versionHistory';

const read = (rel: string) =>
  readFileSync(new URL(rel, import.meta.url), 'utf8');
const APP_SRC = read('../../App.tsx');
const DASH_SRC = read('../../components/Dashboard.tsx');
const TX_VIEW_SRC = read('../../components/TransactionsView.tsx');
const DEBTS_SRC = read('../../components/DebtsView.tsx');
const ANALYTICS_SRC = read('../../components/AnalyticsView.tsx');
const BUDGET_ANALYTICS_SRC = read('../../components/BudgetAnalyticsView.tsx');
const MODAL_SRC = read('../../components/TransactionModal.tsx');
const DEBT_MODAL_SRC = read('../../components/DebtModal.tsx');
const REPAY_MODAL_SRC = read('../../components/RepaymentModal.tsx');
const WALLETS_SRC = read('../../components/WalletsView.tsx');
const VEHICLES_SRC = read('../../components/vehicles/VehiclesView.tsx');
const FUEL_SRC = read('../../components/vehicles/AddFuelModal.tsx');
const MAINT_SRC = read('../../components/vehicles/AddMaintenanceModal.tsx');
const TIRE_SRC = read('../../components/vehicles/AddTirePressureModal.tsx');
const HOOK_SRC = read('../../hooks/useTransactionHandlers.ts');
const BUDGET_MODAL_SRC = read('../../components/BudgetModal.tsx');
const POTS_SRC = read('../../components/SavingsPots.tsx');
const COMPARE_SRC = read('../../components/SpendingComparisonView.tsx');
const SW_SRC = read('../../../public/sw.js');
const VERSION_JSON = JSON.parse(read('../../../public/version.json'));

const W = (id: string) => ({ id, name: id } as never);

describe('getPickedWallets helper (v7.6.69)', () => {
  it('a proper subset narrows to those wallets', () => {
    const picked = getPickedWallets([W('a'), W('b'), W('c')], ['a', 'c'], 'all');
    expect(picked?.map((w) => w.id)).toEqual(['a', 'c']);
  });

  it('the legacy single state narrows to that one wallet', () => {
    const picked = getPickedWallets([W('a'), W('b')], [], 'b');
    expect(picked?.map((w) => w.id)).toEqual(['b']);
  });

  it('untouched default and explicit-All report null (caller keeps its own scope)', () => {
    expect(getPickedWallets([W('a'), W('b')], [], 'all')).toBeNull();
    expect(getPickedWallets([W('a'), W('b')], ['a', 'b'], 'all')).toBeNull();
  });

  it('agrees with getSingleSelectedWalletId on exactly-one picks', () => {
    expect(getSingleSelectedWalletId(['a'], 'all')).toBe('a');
    expect(getPickedWallets([W('a'), W('b')], ['a'], 'all')?.map((w) => w.id)).toEqual(['a']);
  });
});

describe('App holds the ONE global pick (v7.6.69)', () => {
  it('the global triple + handlers replace the two separate scope states', () => {
    expect(APP_SRC).toContain(
      "const [globalWalletId, setGlobalWalletId] = useState<string>('all');",
    );
    // [v7.6.72] Persisted (was plain useState — the pick reset to
    // All on every reload). Multi-line call form: generic + paren
    // on the declaration line, the storage key on the next line.
    expect(APP_SRC).toContain('usePersistedState<string[]>(');
    expect(APP_SRC).toContain("'ngwe_global_wallet_ids',");
    expect(APP_SRC).toContain('usePersistedState<boolean>(');
    expect(APP_SRC).toContain("'ngwe_global_wallet_explicit',");
    expect(APP_SRC).toContain('const handleGlobalWalletIdsChange = useCallback((ids: string[]) => {');
    expect(APP_SRC).toContain('const handleGlobalWalletExplicit = useCallback(() => {');
    expect(APP_SRC).toContain('const handleGlobalWalletReset = useCallback(() => {');
    expect(APP_SRC).toContain('const handleGlobalWalletSingleChange = useCallback((walletId: string | null) => {');
    expect(APP_SRC).toContain(
      'const globalSingleWalletId = getSingleSelectedWalletId(globalWalletIds, globalWalletId) ?? undefined;',
    );
    expect(APP_SRC).not.toContain('recordsSingleWalletId');
    expect(APP_SRC).not.toContain('dashboardSingleWalletId');
    expect(APP_SRC).not.toContain('onSingleWalletChange');
  });

  it('the floating + menu uses the global pick (v7.7.31: Dashboard top buttons removed)', () => {
    expect(APP_SRC).toContain("handleOpenAddTx('expense', globalSingleWalletId)");
    expect(APP_SRC).toContain(
      "onAddIncome={() => handleOpenAddTx('income', globalSingleWalletId)}",
    );
  });

  it('the edit path sets the modal initial wallet from the global pick', () => {
    expect(HOOK_SRC).toContain('globalSingleWalletId?: string;');
    expect(HOOK_SRC).toContain('setTxModalInitialWalletId(globalSingleWalletId);');
  });
});

describe('all four views read and write the global pick (v7.6.69)', () => {
  it('Dashboard receives the triple and writes through the global handlers', () => {
    expect(APP_SRC).toContain('selectedWalletId={globalWalletId}');
    expect(APP_SRC).toContain('selectedWalletIds={globalWalletIds}');
    expect(APP_SRC).toContain('hasExplicitWalletSelection={hasExplicitGlobalWalletSelection}');
    expect(APP_SRC).toContain('onChangeSelectedWalletIds={handleGlobalWalletIdsChange}');
    expect(APP_SRC).toContain('onExplicitSelection={handleGlobalWalletExplicit}');
    expect(DASH_SRC).toContain('onChangeSelectedWalletIds={(ids) => { onChangeSelectedWalletIds(ids); }}');
    expect(DASH_SRC).toContain('onExplicitSelection={onExplicitSelection}');
    expect(DASH_SRC).not.toContain('useState<string[]>');
    expect(DASH_SRC).not.toContain('onSingleWalletChange');
  });

  it('Records receives the triple and writes through the global handlers', () => {
    expect(TX_VIEW_SRC).toContain('selectedWallet: string;');
    expect(TX_VIEW_SRC).toContain('selectedWalletIds: string[];');
    expect(TX_VIEW_SRC).toContain('onChangeSelectedWalletIds: (ids: string[]) => void;');
    expect(TX_VIEW_SRC).toContain('onResetWalletSelection: () => void;');
    expect(TX_VIEW_SRC).toContain('onChangeSelectedWalletIds={(ids) => { onChangeSelectedWalletIds(ids); }}');
    expect(TX_VIEW_SRC).toContain('onExplicitSelection={onExplicitSelection}');
    expect(TX_VIEW_SRC).toContain('onResetWalletSelection()');
    expect(TX_VIEW_SRC).not.toContain('onSingleWalletChange');
    expect(TX_VIEW_SRC).not.toContain('singleWalletIdForEntry');
  });

  it('Debts receives the triple and picks through the single-change handler', () => {
    expect(DEBTS_SRC).toContain('selectedWalletIds: string[];');
    expect(DEBTS_SRC).toContain('selectedWallet: string;');
    expect(DEBTS_SRC).toContain('onPickSingleWallet: (walletId: string | null) => void;');
    expect(DEBTS_SRC).toContain(
      'const selectedWalletFilter = getSingleSelectedWalletId(selectedWalletIds, selectedWallet) ?? \'all\';',
    );
    expect(DEBTS_SRC).toContain('getPickedWallets(wallets, selectedWalletIds, selectedWallet)');
    expect(DEBTS_SRC).toContain('onPickSingleWallet(null)');
    expect(APP_SRC).toContain('onPickSingleWallet={handleGlobalWalletSingleChange}');
    expect(DEBTS_SRC).not.toContain('selectedWalletFilter, setSelectedWalletFilter');
  });

  it('Analytics receives the triple and writes through the global handlers', () => {
    expect(ANALYTICS_SRC).toContain('hasExplicitWalletSelection: boolean;');
    expect(ANALYTICS_SRC).toContain('onChangeSelectedWalletIds: (ids: string[]) => void;');
    expect(ANALYTICS_SRC).toContain('onExplicitSelection?: () => void;');
    expect(APP_SRC).toContain('selectedWalletIds={globalWalletIds}');
    expect(APP_SRC).toContain('selectedWallet={globalWalletId}');
    expect(ANALYTICS_SRC).not.toContain('onSingleWalletChange');
  });
});

describe('Analytics picker scopes content and the PDF statement (v7.6.69)', () => {
  it('the same MultiWalletSelector Records uses opens the Reports sub-tab', () => {
    expect(ANALYTICS_SRC).toContain(
      "import { MultiWalletSelector } from './MultiWalletSelector';",
    );
    const reportsIdx = ANALYTICS_SRC.indexOf("{subTab === 'reports' && (");
    const selectorIdx = ANALYTICS_SRC.indexOf('<MultiWalletSelector');
    expect(reportsIdx).toBeGreaterThan(-1);
    expect(selectorIdx).toBeGreaterThan(reportsIdx);
    expect(ANALYTICS_SRC.slice(reportsIdx, selectorIdx)).not.toContain('<MlReportBlock');
    expect(ANALYTICS_SRC).toContain('onChangeSelectedWalletIds={onChangeSelectedWalletIds}');
    expect(ANALYTICS_SRC).toContain('onExplicitSelection={onExplicitSelection}');
  });

  it('scoped wallets follow the pick and feed the scoped transactions', () => {
    expect(ANALYTICS_SRC).toContain('const defaultScopedWallets = useMemo(');
    expect(ANALYTICS_SRC).toContain('const scopedWallets = useMemo(() => {');
    expect(ANALYTICS_SRC).toContain('const scopedTransactions = useMemo(');
    expect(ANALYTICS_SRC).toContain('getMatchingWalletIds(scopedWallets)');
  });

  it('the statement scope label follows the pick in the print handler and the portal', () => {
    expect(ANALYTICS_SRC).toContain('const statementScopeLabel = useMemo(() => {');
    expect(ANALYTICS_SRC).toContain('const scopeLabel = statementScopeLabel;');
    expect(ANALYTICS_SRC).toContain('walletScopeLabel={statementScopeLabel}');
  });

  it('BudgetAnalyticsView receives the pick for its summary cards', () => {
    expect(ANALYTICS_SRC).toContain('selectedWalletIds={selectedWalletIds}');
    expect(ANALYTICS_SRC).toContain('selectedWallet={selectedWallet}');
    expect(BUDGET_ANALYTICS_SRC).toContain('selectedWalletIds?: string[];');
    expect(BUDGET_ANALYTICS_SRC).toContain('selectedWallet?: string;');
    expect(BUDGET_ANALYTICS_SRC).toContain('const pickedWalletIds = React.useMemo(() => {');
    expect(BUDGET_ANALYTICS_SRC).toContain('if (pickedWalletIds) return pickedWalletIds.has(t.walletId);');
  });

  // [v7.6.75 4-F6] REVERSES the v7.6.69 exclusion: per-budget
  // numbers stay unscoped, but the comparison view now follows
  // the global pick (the local selector only narrows within it).
  it('per-budget numbers stay unscoped and the comparison view follows the global pick', () => {
    expect(BUDGET_ANALYTICS_SRC).toContain('const monthTransactionsAll = React.useMemo(() => {');
    expect(BUDGET_ANALYTICS_SRC).toContain(
      'return transactions.filter((t) => t.date.startsWith(selectedMonth));',
    );
    expect(BUDGET_ANALYTICS_SRC).toContain('globalWalletIds={pickedWalletIds ? [...pickedWalletIds] : null}');
    expect(COMPARE_SRC).toContain("const [walletFilter, setWalletFilter] = useState<string>('all');");
    expect(COMPARE_SRC).toContain('globalWalletIds?: string[] | null;');
    expect(COMPARE_SRC).toContain('buildSpendingComparisonWalletFilter(');
    expect(COMPARE_SRC).not.toContain('initialWalletId');
  });
});

describe('TransactionModal edit override (v7.6.69)', () => {
  it('a valid initial wallet wins the initializer over the record wallet', () => {
    expect(MODAL_SRC).toContain(
      'if (initialWalletId && wallets.some((w) => w.id === initialWalletId)) return initialWalletId;',
    );
    const pickIdx = MODAL_SRC.indexOf(
      'if (initialWalletId && wallets.some((w) => w.id === initialWalletId)) return initialWalletId;',
    );
    const editIdx = MODAL_SRC.indexOf('if (editTransaction?.walletId) return editTransaction.walletId;');
    expect(pickIdx).toBeGreaterThan(-1);
    expect(editIdx).toBeGreaterThan(pickIdx);
  });

  it('the edit branch opens on the pick and guards a transfer destination collision', () => {
    expect(MODAL_SRC).toContain('const overrideWalletId =');
    expect(MODAL_SRC).toContain(
      'setWalletId(overrideWalletId || editTransaction.walletId || wallets[0]?.id || \'cash\');',
    );
    expect(MODAL_SRC).toContain(
      'if (overrideWalletId && editTransaction.transferToWalletId === overrideWalletId) {',
    );
    expect(MODAL_SRC).toContain('setTransferToWalletId(editTransaction.walletId);');
    expect(MODAL_SRC).toContain(
      'if (isTransferTx && (!transferToWalletId || transferToWalletId === walletId)) {',
    );
  });

  it('vehicle branches keep the vehicle wallet only when no pick exists', () => {
    expect(MODAL_SRC).toContain(
      'const hasInitialWalletPick = !!(initialWalletId && wallets.some((w) => w.id === initialWalletId));',
    );
    expect(
      MODAL_SRC.split('if (!hasInitialWalletPick && activeVehicles[0].walletId').length - 1,
    ).toBe(3);
  });
});

describe('Debt, repayment, transfer and vehicle forms follow the pick (v7.6.69)', () => {
  it('DebtModal opens on the pick for new debts and edits', () => {
    expect(DEBT_MODAL_SRC).toContain('initialWalletId?: string;');
    expect(DEBT_MODAL_SRC).toContain('setWalletId(pickedWalletId || wallets[0]?.id || \'cash\');');
    expect(APP_SRC).toContain('initialWalletId={globalSingleWalletId}');
  });

  it('RepaymentModal opens on the pick for new repayments and edits', () => {
    expect(REPAY_MODAL_SRC).toContain('initialWalletId?: string;');
    expect(REPAY_MODAL_SRC).toContain(
      'setWalletId(pickedWalletId || editingRepayment.walletId || wallets[0]?.id || \'cash\');',
    );
    expect(REPAY_MODAL_SRC).toContain(
      'setWalletId(pickedWalletId || debt.walletId || wallets[0]?.id || \'cash\');',
    );
  });

  it('transfer from-wallet: tapped wallet, then the pick, then the first wallet; to stays different', () => {
    expect(WALLETS_SRC).toContain('defaultTransferFromWalletId?: string;');
    expect(WALLETS_SRC).toContain('const pickedFrom =');
    expect(WALLETS_SRC).toContain(
      'const validFrom = fromId && wallets.some((w) => w.id === fromId) ? fromId : pickedFrom || wallets[0]?.id || \'\';',
    );
    expect(WALLETS_SRC).toContain('const otherWallets = wallets.filter((w) => w.id !== validFrom);');
    expect(WALLETS_SRC).toContain('.filter((w) => w.id !== transferFrom)');
    expect(WALLETS_SRC).toContain('if (transferFrom === transferTo) {');
    expect(APP_SRC).toContain('defaultTransferFromWalletId={globalSingleWalletId}');
  });

  it('VehiclesView passes the pick to all three vehicle forms', () => {
    expect(VEHICLES_SRC).toContain('initialWalletId?: string;');
    expect(VEHICLES_SRC.split('initialWalletId={initialWalletId}').length - 1).toBe(3);
    expect(APP_SRC).toContain('initialWalletId={globalSingleWalletId}');
  });

  it('each vehicle form opens on the pick for new entries and edits', () => {
    for (const src of [FUEL_SRC, MAINT_SRC, TIRE_SRC]) {
      expect(src).toContain('initialWalletId?: string;');
      expect(src).toContain('initialWalletId && wallets.some((w) => w.id === initialWalletId)');
      expect(src).toContain('initialWalletId]);');
    }
    expect(FUEL_SRC).toContain('setWalletId(pickedWalletId || editingLog.walletId);');
    expect(MAINT_SRC).toContain('setWalletId(pickedWalletId || editingMaintenance.walletId);');
    expect(TIRE_SRC).toContain("setWalletId(pickedWalletId || editingLog.walletId || '');");
  });
});

describe('deliberately excluded forms (v7.6.69)', () => {
  it('BudgetModal keeps its own scope field (a budget scope is config, not a pick)', () => {
    expect(BUDGET_MODAL_SRC).not.toContain('initialWalletId');
  });

  it('SavingsPots keeps its tracking-only empty wallet (no wallet movement)', () => {
    expect(POTS_SRC).not.toContain('initialWalletId');
  });
});

// ---------- Version bump to v7.6.69 (build 383) ----------

describe('Version bump to v7.6.69 (build 383)', () => {
  it('version constants and history entry match version.json', () => {
    expect(CURRENT_APP_VERSION).toBe("v7.8.9");
    expect(CURRENT_BUILD_NUMBER).toBe(518);
    expect(VERSION_JSON.version).toBe("v7.8.9");
    expect(VERSION_JSON.buildNumber).toBe(518);
    const entry = VERSION_HISTORY[0];
    expect(entry.version).toBe("v7.8.9");
    expect(entry.buildNumber).toBe(518);
    expect(entry.releaseDate).toBe('2026-12-27');
    expect(entry.tag).toBe('fix');
    expect(entry.titleMy).toBe("နောက်ဆုံး Sync အချိန် အလိုအလျောက် ပြပါပြီ");
    expect(entry.titleEn).toBe("Last Sync time updates automatically");
    expect(entry.changesMy).toEqual(VERSION_JSON.changesMy);
    expect(entry.changesEn).toEqual(VERSION_JSON.changesEn);
    expect(entry.changesMy).toHaveLength(3);
    expect(entry.changesEn).toHaveLength(3);
  });

  it('change log has no Admin content and releasedAt is present-only', () => {
    expect(VERSION_JSON.changesMy.join(' ')).not.toContain('Admin');
    expect(VERSION_JSON.changesEn.join(' ')).not.toContain('Admin');
    expect(JSON.stringify(VERSION_HISTORY[0])).not.toContain('Admin');
    expect(typeof VERSION_JSON.releasedAt).toBe('string');
    expect(VERSION_JSON.releasedAt.length).toBeGreaterThan(0);
  });

  it('the service-worker stamp moved to v7.6.69', () => {
    expect(SW_SRC).toContain("const APP_VERSION = 'v7.8.9';");
  });
});
