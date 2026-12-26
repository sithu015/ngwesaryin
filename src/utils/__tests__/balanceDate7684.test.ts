// [v7.6.84] Balance-date feature: both balance-changing forms carry
// a date (default today LOCAL, backdating allowed, future dates
// blocked), and every balance change leaves a visible, dated
// cat_reconcile line that no total counts. Behaviour is proven by
// calling the REAL handlers with mocked Firestore/storage (the
// hook factory uses no React state), plus pure-function identities
// and source pins for the modal/view threading (the house pattern;
// no test renderer in this repo — vitest node env). Sources are
// read via new URL(..., import.meta.url): NO path comparisons, so
// no Windows separator risk.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { getLocalDateString, shiftLocalDate } from '../dateUtils';
import { calculateWalletLiveBalance } from '../walletBalance';
import {
  isReconcileTransaction,
} from '../financialHealth';
import { buildStatementData } from '../statementData';
import type { Category, PlanLimits, Transaction, Wallet } from '../../types';

const storeMocks = vi.hoisted(() => ({
  writes: new Map<string, string>(),
  safeSetDoc: vi.fn(),
  toasts: [] as string[],
}));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(() => ({})),
  doc: vi.fn(() => ({})),
  getDoc: vi.fn(),
  getDocs: vi.fn(),
  query: vi.fn(() => ({})),
  where: vi.fn(() => ({})),
  onSnapshot: vi.fn(() => () => {}),
  writeBatch: vi.fn(() => ({ set: vi.fn(), update: vi.fn(), delete: vi.fn(), commit: vi.fn() })),
  updateDoc: vi.fn(),
  FieldPath: vi.fn(),
}));
vi.mock('../../lib/firebase', () => ({
  db: {},
  auth: { currentUser: null },
  handleFirestoreError: vi.fn(),
  OperationType: {},
  cleanForFirestore: (x: unknown) => x,
  safeSetDoc: (...a: unknown[]) => storeMocks.safeSetDoc(...a),
  safeDeleteDoc: vi.fn(),
  safeUpdateDoc: vi.fn(),
  isQuotaExhausted: vi.fn(() => false),
}));
vi.mock('../../lib/sharedWalletService', () => ({
  syncSharedWalletToCloud: vi.fn(),
  deleteSharedWalletDoc: vi.fn(),
  deleteUserWalletFromCloud: vi.fn(),
  leaveSharedWallet: vi.fn(),
  saveSharedWalletTransaction: vi.fn(),
  getSharedWalletDocId: vi.fn(() => 'shared-doc-1'),
  recomputeSharedWalletBalance: vi.fn(),
}));
vi.mock('../../lib/sharedWalletRefs', () => ({
  writeSharedWalletRef: vi.fn(),
  deleteSharedWalletRef: vi.fn(),
  deleteRefsForWallet: vi.fn(),
  subscribeMyRefs: vi.fn(() => () => {}),
}));
vi.mock('../../utils/storage', () => ({
  safeGetItem: vi.fn(() => null),
  safeSetItem: (k: string, v: string) => {
    storeMocks.writes.set(k, v);
  },
  safeRemoveItem: vi.fn(),
}));
import { useWalletHandlers } from '../../hooks/useWalletHandlers';

const MODAL_SRC = readFileSync(
  new URL('../../components/ReconcileBalanceModal.tsx', import.meta.url),
  'utf8',
).replace(/\r\n/g, '\n');
const WALLET_MODAL_SRC = readFileSync(
  new URL('../../components/WalletModal.tsx', import.meta.url),
  'utf8',
).replace(/\r\n/g, '\n');
const HANDLER_SRC = readFileSync(
  new URL('../../hooks/useWalletHandlers.ts', import.meta.url),
  'utf8',
).replace(/\r\n/g, '\n');
const VIEW_SRC = readFileSync(
  new URL('../../components/WalletsView.tsx', import.meta.url),
  'utf8',
).replace(/\r\n/g, '\n');
const VERSION_JSON = JSON.parse(
  readFileSync(new URL('../../../public/version.json', import.meta.url), 'utf8').replace(/\r\n/g, '\n'),
);
const PKG = JSON.parse(
  readFileSync(new URL('../../../package.json', import.meta.url), 'utf8').replace(/\r\n/g, '\n'),
);
const SW_SRC = readFileSync(
  new URL('../../../public/sw.js', import.meta.url),
  'utf8',
).replace(/\r\n/g, '\n');
const RECONCILE_SLICE = HANDLER_SRC.slice(
  HANDLER_SRC.indexOf('const handleReconcileBalance'),
  HANDLER_SRC.indexOf('// [v7.5.56] Ownership transfer'),
);
const UPDATE_SLICE = HANDLER_SRC.slice(
  HANDLER_SRC.indexOf('const handleUpdateWallet'),
  HANDLER_SRC.indexOf('const handleDeleteWallet'),
);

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

function wallet(over: Partial<Wallet> & { id: string }): Wallet {
  return {
    name: 'Cash',
    nameEn: 'Cash',
    balance: 100000,
    initialBalance: 100000,
    currency: 'MMK',
    exchangeRate: 1,
    version: 1,
    ...over,
  } as unknown as Wallet;
}

const LIMITS: PlanLimits = {
  maxTransactions: 15,
  maxDebts: 5,
  maxWallets: 2,
  maxBudgetCategories: 5,
  maxRecurringTransactions: 0,
  maxCollaborators: 10,
  maxVehicles: 1,
  hasBudgets: true,
  hasDebts: true,
  hasSavings: true,
  hasWalletSharing: true,
  hasExport: false,
  hasCustomCategories: true,
  hasAdvancedCharts: true,
};

interface HookHarness {
  handlers: ReturnType<typeof useWalletHandlers>;
  walletsSet: Wallet[][];
  txsSet: Transaction[][];
  toasts: string[];
  authOpened: boolean[];
  premiumOpened: boolean[];
}

function makeHook(over: {
  wallets?: Wallet[];
  computedWallets?: Wallet[];
  transactions?: Transaction[];
  limits?: PlanLimits;
  lang?: 'my' | 'en';
  user?: { uid: string; email?: string | null } | null;
}): HookHarness {
  const wallets = over.wallets ?? [wallet({ id: 'w1' })];
  const computedWallets = over.computedWallets ?? wallets.map((w) => ({ ...w }));
  const transactions = over.transactions ?? [];
  const walletsSet: Wallet[][] = [];
  const txsSet: Transaction[][] = [];
  const toasts: string[] = [];
  const authOpened: boolean[] = [];
  const premiumOpened: boolean[] = [];
  const handlers = useWalletHandlers({
    user: over.user === undefined ? { uid: 'u1', email: 'a@b.c' } : over.user,
    activeWorkspaceId: null,
    plan: 'free',
    limits: over.limits ?? LIMITS,
    lang: over.lang ?? 'my',
    showToast: (m: string) => {
      toasts.push(m);
    },
    setIsAuthModalOpen: (o: boolean) => {
      authOpened.push(o);
    },
    setIsPremiumModalOpen: (o: boolean) => {
      premiumOpened.push(o);
    },
    setShowPremiumTxLimitNotice: () => {},
    wallets,
    setWallets: ((next: Wallet[] | ((p: Wallet[]) => Wallet[])) => {
      walletsSet.push(typeof next === 'function' ? next(wallets) : next);
    }) as never,
    computedWallets,
    transactions,
    setTransactions: ((next: Transaction[] | ((p: Transaction[]) => Transaction[])) => {
      txsSet.push(typeof next === 'function' ? next(transactions) : next);
    }) as never,
    addCollaborator: async () => ({ success: true }),
    removeCollaborator: async () => true,
  });
  return { handlers, walletsSet, txsSet, toasts, authOpened, premiumOpened };
}

const CATS: Category[] = [
  { id: 'cat_salary', name: 'လစာ', nameEn: 'Salary', type: 'income' } as Category,
  { id: 'cat_food', name: 'အစားအသောက်', nameEn: 'Food', type: 'expense' } as Category,
  { id: 'cat_reconcile', name: 'စာရင်းညှိချက်', nameEn: 'Balance Adjustment', type: 'expense' } as Category,
];

beforeEach(() => {
  vi.clearAllMocks();
  storeMocks.writes.clear();
  storeMocks.safeSetDoc.mockResolvedValue(true);
});

describe('balance-date: reconcile handler uses the picked date (v7.6.84)', () => {
  it('writes the line with the picked backdate, totals unchanged', async () => {
    const h = makeHook({});
    const ok = await h.handlers.handleReconcileBalance('w1', 130000, undefined, '2026-11-15');
    expect(ok).toBe(true);
    expect(h.txsSet).toHaveLength(1);
    const line = h.txsSet[0][0];
    expect(line.date).toBe('2026-11-15');
    expect(line.category).toBe('cat_reconcile');
    expect(line.type).toBe('income');
    expect(line.amount).toBe(30000);
    expect(h.walletsSet).toHaveLength(1);
    const updated = h.walletsSet[0][0];
    expect(updated.initialBalance).toBe(130000);
    expect(updated.balance).toBe(130000);
    expect(calculateWalletLiveBalance(updated, h.txsSet[0])).toBe(130000);
  });

  it('defaults to the LOCAL today and never constructs the date in UTC', async () => {
    // The old construction (toISOString) is gone from the reconcile
    // handler; the line date comes from the normalized picked date.
    expect(RECONCILE_SLICE).not.toContain('new Date().toISOString().split');
    expect(RECONCILE_SLICE).toContain('date: lineDate');
    const h = makeHook({});
    const ok = await h.handlers.handleReconcileBalance('w1', 110000);
    expect(ok).toBe(true);
    expect(h.txsSet[0][0].date).toBe(getLocalDateString());
  });

  it('UTC-bug regression: a 00:30 local instant dates the line today-local', async () => {
    // 2026-12-04T18:00:00Z is 00:30 on 2026-12-05 in Myanmar
    // (UTC+6:30); toISOString would date it 2026-12-04.
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-04T18:00:00.000Z'));
      const localToday = getLocalDateString();
      const h = makeHook({});
      const ok = await h.handlers.handleReconcileBalance('w1', 105000);
      expect(ok).toBe(true);
      expect(h.txsSet[0][0].date).toBe(localToday);
      if (process.env.TZ === 'Asia/Yangon') {
        expect(localToday).toBe('2026-12-05');
        expect(h.txsSet[0][0].date).toBe('2026-12-05');
      }
      // createdAt is the save instant (discovery date, P4) even
      // when the line is dated in the past.
      expect(h.txsSet[0][0].createdAt).toBe(new Date('2026-12-04T18:00:00.000Z').getTime());
    } finally {
      vi.useRealTimers();
    }
  });

  it('getLocalDateString returns the local calendar date for an early-morning instant', () => {
    expect(getLocalDateString(new Date(2026, 11, 5, 0, 30))).toBe('2026-12-05');
    expect(getLocalDateString('2026-11-15')).toBe('2026-11-15');
    expect(getLocalDateString('not-a-date')).toBe(getLocalDateString());
  });

  it('rejects a future date: handler returns false and writes nothing', async () => {
    const tomorrow = shiftLocalDate(getLocalDateString(), 1);
    const h = makeHook({});
    const ok = await h.handlers.handleReconcileBalance('w1', 130000, undefined, tomorrow);
    expect(ok).toBe(false);
    expect(h.walletsSet).toHaveLength(0);
    expect(h.txsSet).toHaveLength(0);
    expect(storeMocks.writes.size).toBe(0);
    expect(h.toasts.some((t) => t.includes('အနာဂတ်'))).toBe(true);
    expect(h.toasts.some((t) => t.includes('အောင်မြင်စွာ ညှိပြီးပါပြီ'))).toBe(false);
  });

  it('zero difference writes nothing, even with a date supplied', async () => {
    const h = makeHook({});
    const ok = await h.handlers.handleReconcileBalance('w1', 100000, undefined, '2026-11-15');
    expect(ok).toBe(true);
    expect(h.walletsSet).toHaveLength(0);
    expect(h.txsSet).toHaveLength(0);
    expect(storeMocks.writes.size).toBe(0);
  });
});

describe('balance-date: wallet-edit handler writes one dated line (v7.6.84)', () => {
  it('surplus edit: one line, D11 note, initialBalance moved exactly once', () => {
    const base = wallet({ id: 'w1' });
    const h = makeHook({});
    const updated = { ...base, balance: 160000, initialBalance: 160000 };
    const ok = h.handlers.handleUpdateWallet(updated, {
      adjustmentDate: '2026-11-20',
      prevBalance: 100000,
    });
    expect(ok).toBe(true);
    expect(h.txsSet).toHaveLength(1);
    const line = h.txsSet[0][0];
    expect(line.id.startsWith('reconcile_')).toBe(true);
    expect(line.type).toBe('income');
    expect(line.amount).toBe(60000);
    expect(line.category).toBe('cat_reconcile');
    expect(line.date).toBe('2026-11-20');
    expect(line.note).toBe('[စာရင်းညှိ] ပိုငွေညှိချက် (အိတ်ပြင်ခြင်း · Cash)');
    expect(line.walletId).toBe('w1');
    // [v7.6.96] The wallet-edit reconcile line now stamps the
    // direction sub-category (surplus here) for the Records pill.
    expect(line.subCategoryId).toBe('sub_rec_surplus');
    expect(line.splits).toBeUndefined();
    expect(line.items).toBeUndefined();
    expect(line.shopName).toBeUndefined();
    expect(h.walletsSet).toHaveLength(1);
    expect(h.walletsSet[0][0].initialBalance).toBe(160000);
    expect(h.walletsSet[0][0].balance).toBe(160000);
    expect(calculateWalletLiveBalance(h.walletsSet[0][0], h.txsSet[0])).toBe(160000);
  });

  it('deficit edit: expense line with the deficit note', () => {
    const base = wallet({ id: 'w1' });
    const h = makeHook({});
    const ok = h.handlers.handleUpdateWallet(
      { ...base, balance: 70000, initialBalance: 70000 },
      { adjustmentDate: '2026-11-20', prevBalance: 100000 },
    );
    expect(ok).toBe(true);
    const line = h.txsSet[0][0];
    expect(line.type).toBe('expense');
    expect(line.amount).toBe(30000);
    expect(line.note).toBe('[စာရင်းညှိ] လိုငွေညှိချက် (အိတ်ပြင်ခြင်း · Cash)');
    expect(line.subCategoryId).toBe('sub_rec_deficit');
  });

  it('English note uses nameEn, following the reconcile lang rule', () => {
    const base = wallet({ id: 'w1', name: 'ငွေ', nameEn: 'Cash EN' });
    const h = makeHook({ wallets: [base], computedWallets: [{ ...base }], lang: 'en' });
    const ok = h.handlers.handleUpdateWallet(
      { ...base, balance: 120000, initialBalance: 120000 },
      { adjustmentDate: '2026-11-20', prevBalance: 100000 },
    );
    expect(ok).toBe(true);
    expect(h.txsSet[0][0].note).toBe('[စာရင်းညှိ] ပိုငွေညှိချက် (အိတ်ပြင်ခြင်း · Cash EN)');
  });

  it('rename-only and same-value edits write no line and run no gate', () => {
    const base = wallet({ id: 'w1' });
    const h = makeHook({});
    const ok = h.handlers.handleUpdateWallet(
      { ...base, name: 'Cash 2' },
      { adjustmentDate: '2026-11-20', prevBalance: 100000 },
    );
    expect(ok).toBe(true);
    expect(h.txsSet).toHaveLength(0);
    expect(storeMocks.writes.has('ngwe_transactions')).toBe(false);
    expect(h.walletsSet).toHaveLength(1);
    expect(h.walletsSet[0][0].name).toBe('Cash 2');
  });

  it('no opts (toggle/other callers) follows the exact old path: no line', () => {
    const base = wallet({ id: 'w1' });
    const h = makeHook({});
    const ok = h.handlers.handleUpdateWallet({ ...base, includeInTotals: false });
    expect(ok).toBe(true);
    expect(h.txsSet).toHaveLength(0);
    expect(storeMocks.writes.has('ngwe_transactions')).toBe(false);
  });

  it('at-limit: a balance-changing edit is blocked with no write; rename passes', () => {
    const seeded = tx({
      id: 'seed-1',
      type: 'expense',
      amount: 1000,
      category: 'cat_food',
      date: getLocalDateString(),
      createdAt: 1,
    });
    const limits: PlanLimits = { ...LIMITS, maxTransactions: 1 };
    const h = makeHook({ transactions: [seeded], limits });
    const base = wallet({ id: 'w1' });
    const blocked = h.handlers.handleUpdateWallet(
      { ...base, balance: 150000, initialBalance: 150000 },
      { adjustmentDate: getLocalDateString(), prevBalance: 100000 },
    );
    expect(blocked).toBe(false);
    expect(h.walletsSet).toHaveLength(0);
    expect(h.txsSet).toHaveLength(0);
    expect(storeMocks.writes.size).toBe(0);
    const h2 = makeHook({ transactions: [seeded], limits });
    const renamed = h2.handlers.handleUpdateWallet({ ...base, name: 'Cash 2' });
    expect(renamed).toBe(true);
    expect(h2.walletsSet).toHaveLength(1);
  });

  it('commits both storages before the setters, wallet remote doc first', () => {
    expect(UPDATE_SLICE).toContain('checkRollingLimitForAutoTx(1, storedWallet)');
    const walletsIdx = UPDATE_SLICE.indexOf("safeSetItem('ngwe_wallets'");
    const txIdx = UPDATE_SLICE.indexOf("safeSetItem('ngwe_transactions'");
    const setWIdx = UPDATE_SLICE.indexOf('setWallets(nextWallets)');
    const setTIdx = UPDATE_SLICE.indexOf('setTransactions(nextTransactions)');
    expect(walletsIdx).toBeGreaterThan(-1);
    expect(txIdx).toBeGreaterThan(walletsIdx);
    expect(setWIdx).toBeGreaterThan(txIdx);
    expect(setTIdx).toBeGreaterThan(setWIdx);
    expect(UPDATE_SLICE).not.toContain('writeBatch(');
    const walletDocIdx = UPDATE_SLICE.indexOf("'wallets', updatedWallet.id");
    const txDocIdx = UPDATE_SLICE.indexOf("'transactions', newTx.id");
    expect(walletDocIdx).toBeGreaterThan(-1);
    expect(txDocIdx).toBeGreaterThan(walletDocIdx);
    expect(UPDATE_SLICE).toContain('syncSharedWalletToCloud(updatedWallet, user)');
    expect(UPDATE_SLICE).toContain("category: 'cat_reconcile'");
    expect(UPDATE_SLICE).toContain('reconcile_${Date.now()}_${Math.random().toString(36).substring(2, 6)}');
  });

  it('falls back to the stored wallet balance when prevBalance is absent', () => {
    const base = wallet({ id: 'w1' });
    const h = makeHook({});
    const ok = h.handlers.handleUpdateWallet(
      { ...base, balance: 140000, initialBalance: 140000 },
      { adjustmentDate: '2026-11-20' },
    );
    expect(ok).toBe(true);
    expect(h.txsSet[0][0].amount).toBe(40000);
  });
});

describe('balance-date: modal + view threading (v7.6.84)', () => {
  it('reconcile modal: date state defaults to local today, 4-arg submit, future blocked', () => {
    expect(MODAL_SRC).toContain("import { getLocalDateString } from '../utils/dateUtils';");
    expect(MODAL_SRC).toContain('getLocalDateString()');
    expect(MODAL_SRC).toContain('ညှိတဲ့ရက်စွဲ');
    expect(MODAL_SRC).toContain('Adjustment date');
    expect(MODAL_SRC).toContain('type="date"');
    expect(MODAL_SRC).not.toContain('max=');
    expect(MODAL_SRC).toContain(
      'onReconcile: (\n    walletId: string,\n    actualBalance: number,\n    note?: string,\n    date?: string\n  ) => void;',
    );
    expect(MODAL_SRC).toContain(
      'onReconcile(selectedWalletId, actualBalance, note.trim() || undefined, pickedDate);',
    );
    expect(MODAL_SRC).toContain(
      'အနာဂတ် ရက်စွဲနဲ့ စာရင်းညှိလို့ မရပါ — ဒီနေ့ ဒါမှမဟုတ် အတိတ်ရက်စွဲ ရွေးပါ',
    );
    expect(MODAL_SRC).toContain(
      'A future date cannot be used for a balance adjustment — pick today or a past date.',
    );
    expect(MODAL_SRC).not.toContain('recordTransaction');
  });

  it('reconcile handler signature takes the optional date and guards the future', () => {
    expect(RECONCILE_SLICE).toContain(
      'const handleReconcileBalance = async (\n    walletId: string,\n    actualBalance: number,\n    note?: string,\n    date?: string\n  ): Promise<boolean> => {',
    );
    expect(RECONCILE_SLICE).toContain('const lineDate = getLocalDateString(date ?? new Date());');
    expect(RECONCILE_SLICE).toContain('if (lineDate > getLocalDateString())');
    expect(RECONCILE_SLICE).toContain('အနာဂတ် ရက်စွဲနဲ့ စာရင်းညှိလို့ မရပါ');
    expect(RECONCILE_SLICE).toContain('A future date cannot be used for a balance adjustment');
  });

  it('wallet modal: edit-only date row under the balance input, always shown on edit', () => {
    expect(WALLET_MODAL_SRC).toContain("import { getLocalDateString } from '../utils/dateUtils';");
    expect(WALLET_MODAL_SRC).toContain('လက်ကျန်ပြောင်းတဲ့ ရက်စွဲ');
    expect(WALLET_MODAL_SRC).toContain('Balance change date');
    expect(WALLET_MODAL_SRC.match(/type="date"/g)?.length).toBe(1);
    expect(WALLET_MODAL_SRC).toContain('{walletToEdit && (');
    expect(WALLET_MODAL_SRC).toContain(
      'အနာဂတ် ရက်စွဲနဲ့ လက်ကျန်ပြင်လို့ မရပါ — ဒီနေ့ ဒါမှမဟုတ် အတိတ်ရက်စွဲ ရွေးပါ',
    );
    expect(WALLET_MODAL_SRC).toContain(
      'A future date cannot be used for a balance change — pick today or a past date.',
    );
    // S-50 stays FIRST and CREATE-ONLY: shared guard -> name ->
    // S-50(create) -> date. The bare form must not exist: an edit
    // whose field holds the wallet's own negative balance saves.
    expect(WALLET_MODAL_SRC).toContain('!walletToEdit && parsedBalance < 0');
    expect(WALLET_MODAL_SRC).not.toContain('\n    if (parsedBalance < 0) {');
    const shared = WALLET_MODAL_SRC.indexOf('isSharedFromOther');
    const nameCheck = WALLET_MODAL_SRC.indexOf("if (!name.trim()) {");
    const s50 = WALLET_MODAL_SRC.indexOf('!walletToEdit && parsedBalance < 0');
    const dateCheck = WALLET_MODAL_SRC.indexOf('getLocalDateString(adjustmentDate)');
    expect(shared).toBeGreaterThan(-1);
    expect(nameCheck).toBeGreaterThan(shared);
    expect(s50).toBeGreaterThan(nameCheck);
    expect(dateCheck).toBeGreaterThan(s50);
    expect(WALLET_MODAL_SRC).toContain('လက်ကျန်ငွေ အနှုတ် မဖြစ်နိုင်ပါ');
  });

  it('wallet modal: edit save passes date + prevBalance; create passes neither; gate keeps it open', () => {
    expect(WALLET_MODAL_SRC).toContain(
      'onSaveWallet: (walletData: Omit<Wallet, \'id\'> | Wallet, opts?: { adjustmentDate?: string; prevBalance?: number }) => boolean | void;',
    );
    expect(WALLET_MODAL_SRC).toContain(
      'onSaveWallet(updated, { adjustmentDate: lineDate, prevBalance: prevBal })',
    );
    expect(WALLET_MODAL_SRC).toContain('onSaveWallet(newWalletData);');
    expect(WALLET_MODAL_SRC).toContain('if (saved === false) return;');
    expect(WALLET_MODAL_SRC).toContain('const prevBal = walletToEdit.balance ?? 0;');
  });

  it('WalletsView threads opts and the boolean through; App wiring is unchanged', () => {
    expect(VIEW_SRC).toContain(
      'onUpdateWallet?: (wallet: Wallet, opts?: { adjustmentDate?: string; prevBalance?: number }) => boolean | void;',
    );
    expect(VIEW_SRC).toContain(
      'const handleSaveWallet = (walletData: Omit<Wallet, \'id\'> | Wallet, opts?: { adjustmentDate?: string; prevBalance?: number }) => {',
    );
    expect(VIEW_SRC).toContain('return onUpdateWallet(walletData as Wallet, opts);');
    const appSrc = readFileSync(new URL('../../App.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    expect(appSrc).toContain('onUpdateWallet={handleUpdateWallet}');
    expect(appSrc).toContain('onReconcile={handleReconcileBalance}');
  });

  it('update handler signature takes opts and returns a boolean', () => {
    expect(UPDATE_SLICE).toContain(
      'const handleUpdateWallet = (updatedWallet: Wallet, opts?: { adjustmentDate?: string; prevBalance?: number }): boolean => {',
    );
    expect(UPDATE_SLICE).toContain('const prevBal = opts?.prevBalance ??');
    expect(UPDATE_SLICE).toContain('const delta = updatedWallet.balance - prevBal;');
    expect(UPDATE_SLICE).toContain('getLocalDateString(opts.adjustmentDate)');
  });
});

describe('balance-date: a backdated line changes NO total (v7.6.84)', () => {
  it('the predicate is date-blind: any date, same exclusion', () => {
    for (const d of ['2020-01-01', '2026-11-15', '2026-12-05', '2099-12-31']) {
      expect(isReconcileTransaction(tx({ id: d, category: 'cat_reconcile', date: d }))).toBe(true);
      expect(isReconcileTransaction(tx({ id: d, category: 'cat_food', date: d }))).toBe(false);
    }
  });

  it('live balance and statement totals are identical with/without the backdated line', () => {
    const w = wallet({ id: 'w1', initialBalance: 130000, balance: 160000 });
    const ordinary = [
      tx({ id: 'in', type: 'income', amount: 50000, category: 'cat_salary' }),
      tx({ id: 'ex', type: 'expense', amount: 20000, category: 'cat_food' }),
    ];
    const backdated = tx({
      id: 'rec',
      type: 'income',
      amount: 30000,
      category: 'cat_reconcile',
      date: '2026-11-15',
    });
    expect(calculateWalletLiveBalance(w, ordinary)).toBe(
      calculateWalletLiveBalance(w, [...ordinary, backdated]),
    );
    const stmt = (txs: Transaction[]) =>
      buildStatementData({
        transactions: txs,
        categories: CATS,
        convertAmount: (_t, amt) => amt,
        start: null,
        end: null,
        lang: 'en',
      });
    const a = stmt(ordinary);
    const b = stmt([...ordinary, backdated]);
    expect(b.income).toBe(a.income);
    expect(b.expense).toBe(a.expense);
    expect(b.balance).toBe(a.balance);
    expect(b.details.filter((r) => r.isReconcile)).toHaveLength(1);
    const healthSums = (txs: Transaction[]) => ({
      income: txs
        .filter((t) => t.type === 'income' && !isReconcileTransaction(t))
        .reduce((s, t) => s + t.amount, 0),
      expense: txs
        .filter((t) => t.type === 'expense' && !isReconcileTransaction(t))
        .reduce((s, t) => s + t.amount, 0),
    });
    const ha = healthSums(ordinary);
    const hb = healthSums([...ordinary, backdated]);
    expect(hb).toEqual(ha); // health feature removed v7.7.38; sums still identical
  });

  it('statement placement follows the line date, not today', () => {
    const line = tx({
      id: 'rec-nov',
      type: 'income',
      amount: 30000,
      category: 'cat_reconcile',
      date: '2026-11-15',
    });
    const build = (start: string, end: string) =>
      buildStatementData({
        transactions: [line],
        categories: CATS,
        convertAmount: (_t, amt) => amt,
        start,
        end,
        lang: 'en',
      });
    expect(build('2026-11-01', '2026-11-30').details.map((r) => r.id)).toEqual(['rec-nov']);
    expect(build('2026-12-01', '2026-12-31').details).toHaveLength(0);
    expect(build('2026-12-01', '2026-12-31').income).toBe(0);
  });
});

describe('balance-date: version pins (v7.6.84)', () => {
  it('package, version.json, sw.js stamp and history agree: 7.6.84 / build 398', async () => {
    const { VERSION_HISTORY, CURRENT_APP_VERSION, CURRENT_BUILD_NUMBER } = await import(
      '../../data/versionHistory'
    );
    expect(PKG.version).toBe('7.8.8');
    expect(CURRENT_APP_VERSION).toBe("v7.8.8");
    expect(CURRENT_BUILD_NUMBER).toBe(517);
    expect(VERSION_JSON.version).toBe("v7.8.8");
    expect(VERSION_JSON.buildNumber).toBe(517);
    expect(SW_SRC).toContain("const APP_VERSION = 'v7.8.8';");
    const top = VERSION_HISTORY[0];
    expect(top.version).toBe("v7.8.8");
    expect(top.buildNumber).toBe(517);
    expect(top.changesMy).toEqual(VERSION_JSON.changesMy);
    expect(top.changesEn).toEqual(VERSION_JSON.changesEn);
  });
});
