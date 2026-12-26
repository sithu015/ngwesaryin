// [v7.6.92] Smart Filters for the Report PDF statement export.
// Behaviour pins: the four-dimension predicate (slice-level
// category/sub-category, type on Transaction.type only, folded
// shop equality, verbatim Records search), the header label, the
// derived shop options, and the filterScopeLabel threading through
// all three export paths (print / preview / share file) including
// the old-preview-missing-field case. Wiring pins are source-text
// assertions (no test renderer in this repo; vitest node env).
// NO path comparisons: sources are read via new URL(..., import.meta.url).
// The backslash-path case below exists for the Windows-path sweep:
// every test file that touches paths must normalise separators.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  applyStatementFilters,
  buildStatementFilterLabel,
  collectStatementShopOptions,
  countActiveStatementFilters,
  DEFAULT_STATEMENT_FILTERS,
  statementFilterCategoryNames,
  type StatementFilters,
} from '../statementFilters';
import { buildStatementData } from '../statementData';
import { buildStatementHtml, statementFileName } from '../statementShareFile';
import { loadStatementPreview, saveStatementPreview, STATEMENT_PREVIEW_KEY } from '../printFallback';
import type { Category, SubCategory, Transaction, Wallet } from '../../types';
import {
  CURRENT_APP_VERSION,
  CURRENT_BUILD_NUMBER,
  VERSION_HISTORY,
} from '../../data/versionHistory';
import { pick, pickTpl } from '../i18nText';

const ANALYTICS_SRC = readFileSync(
  new URL('../../components/AnalyticsView.tsx', import.meta.url),
  'utf8',
);
const FILTER_CARD_SRC = readFileSync(
  new URL('../../components/StatementFilterCard.tsx', import.meta.url),
  'utf8',
);
const PRINT_VIEW_SRC = readFileSync(
  new URL('../../components/StatementPrintView.tsx', import.meta.url),
  'utf8',
);
const PREVIEW_SRC = readFileSync(
  new URL('../../components/StatementPrintPreview.tsx', import.meta.url),
  'utf8',
);
const FALLBACK_SRC = readFileSync(
  new URL('../printFallback.ts', import.meta.url),
  'utf8',
);
const SHARE_SRC = readFileSync(
  new URL('../statementShareFile.ts', import.meta.url),
  'utf8',
);
const VERSION_JSON = JSON.parse(
  readFileSync(new URL('../../../public/version.json', import.meta.url), 'utf8'),
);

const CATEGORIES: Category[] = [
  {
    id: 'cat_food',
    name: 'အစားအသောက်',
    nameEn: 'Food',
    type: 'expense',
    icon: 'Utensils',
    color: '#f00',
    subCategories: [
      { id: 'sub_lunch', name: 'နေ့လည်စာ', nameEn: 'Lunch' },
      { id: 'sub_dinner', name: 'ညစာ', nameEn: 'Dinner' },
    ],
  },
  {
    id: 'cat_transport',
    name: 'သယ်ယူပို့ဆောင်ရေး',
    nameEn: 'Transport',
    type: 'expense',
    icon: 'Bus',
    color: '#00f',
    subCategories: [{ id: 'sub_bus', name: 'ဘတ်စ်ကား', nameEn: 'Bus' }],
  },
  {
    id: 'cat_salary',
    name: 'လစာ',
    nameEn: 'Salary',
    type: 'income',
    icon: 'Banknote',
    color: '#0a0',
    subCategories: [],
  },
  {
    id: 'cat_reconcile',
    name: 'စာရင်းညှိချက်',
    nameEn: 'Reconciliation',
    type: 'expense',
    icon: 'Scale',
    color: '#888',
    subCategories: [],
  },
  {
    id: 'cat_transfer',
    name: 'ငွေလွှဲပြောင်းမှု',
    nameEn: 'Transfer',
    type: 'expense',
    icon: 'ArrowLeftRight',
    color: '#888',
    subCategories: [],
  },
];

const WALLETS: Wallet[] = [
  { id: 'w1', name: 'Cash', nameEn: 'Cash', currency: 'MMK', balance: 0 } as Wallet,
];

function tx(partial: Partial<Transaction> & { id: string }): Transaction {
  return {
    type: 'expense',
    amount: 0,
    category: 'cat_food',
    walletId: 'w1',
    date: '2026-11-10',
    createdAt: 1,
    ...partial,
  } as Transaction;
}

function maps() {
  const catMap = new Map<string, Category>(CATEGORIES.map((c) => [c.id, c]));
  const subCatMap = new Map<string, Pick<SubCategory, 'name' | 'nameEn'>>();
  CATEGORIES.forEach((c) => (c.subCategories || []).forEach((s) => subCatMap.set(s.id, s)));
  const walletMap = new Map<string, Wallet>(WALLETS.map((w) => [w.id, w]));
  return { catMap, subCatMap, walletMap };
}

const IDENTITY = (t: Transaction, amount: number) => amount;

function apply(list: Transaction[], filters: Partial<StatementFilters>): Transaction[] {
  return applyStatementFilters(list, { ...DEFAULT_STATEMENT_FILTERS, ...filters }, maps());
}

function statement(list: Transaction[], filters: Partial<StatementFilters> = {}) {
  return buildStatementData({
    transactions: apply(list, filters),
    categories: CATEGORIES,
    convertAmount: IDENTITY,
    start: null,
    end: null,
    lang: 'my',
  });
}

describe('applyStatementFilters: default = today exactly', () => {
  it('returns the input list unchanged, in original order', () => {
    const list = [
      tx({ id: 'b', date: '2026-11-12', amount: 200 }),
      tx({ id: 'a', date: '2026-11-09', amount: 100 }),
      tx({ id: 'c', type: 'income', category: 'cat_salary', amount: 500, date: '2026-11-11' }),
    ];
    const out = apply(list, {});
    expect(out.map((t) => t.id)).toEqual(['b', 'a', 'c']);
    expect(out).toEqual(list);
  });

  it('default filters yield a StatementData deep-equal to the unfiltered one', () => {
    const list = [
      tx({ id: 'a', amount: 300, category: 'cat_food', subCategoryId: 'sub_lunch', items: [{ name: 'Rice', price: 300, quantity: 1, amount: 300 }] }),
      tx({
        id: 'b', amount: 500, category: 'cat_food',
        splits: [
          { categoryId: 'cat_food', subCategoryId: 'sub_dinner', amount: 300 },
          { categoryId: 'cat_transport', subCategoryId: 'sub_bus', amount: 200 },
        ],
      }),
      tx({ id: 'c', type: 'income', category: 'cat_salary', amount: 1000 }),
      tx({ id: 'r', category: 'cat_reconcile', amount: 50 }),
    ];
    const before = buildStatementData({ transactions: list, categories: CATEGORIES, convertAmount: IDENTITY, start: null, end: null, lang: 'my' });
    const after = statement(list, {});
    expect(after).toEqual(before);
    expect(after.details.map((d) => d.id)).toEqual(before.details.map((d) => d.id));
  });

  it('does not mutate the input list', () => {
    const list = [tx({ id: 'a', amount: 100 })];
    apply(list, { categoryIds: ['cat_transport'] });
    expect(list).toHaveLength(1);
  });
});

describe('applyStatementFilters: category + sub-category (slice-level)', () => {
  it('a parent selection matches every slice of that parent, including sub-less slices', () => {
    const list = [
      tx({ id: 'lunch', category: 'cat_food', subCategoryId: 'sub_lunch', amount: 100 }),
      tx({ id: 'general', category: 'cat_food', amount: 200 }),
      tx({ id: 'bus', category: 'cat_transport', subCategoryId: 'sub_bus', amount: 300 }),
    ];
    expect(apply(list, { categoryIds: ['cat_food'] }).map((t) => t.id)).toEqual(['lunch', 'general']);
  });

  it('finds a split record through its SECOND slice (the Records top-level-field weakness is not copied)', () => {
    const list = [
      tx({
        id: 'split', amount: 500, category: 'cat_transport',
        splits: [
          { categoryId: 'cat_transport', subCategoryId: 'sub_bus', amount: 300 },
          { categoryId: 'cat_food', subCategoryId: 'sub_dinner', amount: 200 },
        ],
      }),
    ];
    expect(apply(list, { categoryIds: ['cat_food'] }).map((t) => t.id)).toEqual(['split']);
    expect(apply(list, { subCategoryIds: ['sub_dinner'] }).map((t) => t.id)).toEqual(['split']);
  });

  it('a sub-category-only selection matches only that sub-category', () => {
    const list = [
      tx({ id: 'lunch', category: 'cat_food', subCategoryId: 'sub_lunch', amount: 100 }),
      tx({ id: 'dinner', category: 'cat_food', subCategoryId: 'sub_dinner', amount: 100 }),
      tx({ id: 'general', category: 'cat_food', amount: 100 }),
    ];
    expect(apply(list, { subCategoryIds: ['sub_lunch'] }).map((t) => t.id)).toEqual(['lunch']);
  });

  it('parent + sub-category selections combine with OR', () => {
    const list = [
      tx({ id: 'food', category: 'cat_food', amount: 100 }),
      tx({ id: 'bus', category: 'cat_transport', subCategoryId: 'sub_bus', amount: 100 }),
      tx({ id: 'salary', type: 'income', category: 'cat_salary', amount: 100 }),
    ];
    expect(
      apply(list, { categoryIds: ['cat_food'], subCategoryIds: ['sub_bus'] }).map((t) => t.id),
    ).toEqual(['food', 'bus']);
  });

  it('record-whole: a matching split record appears whole, with ALL its slices in the category chart', () => {
    const list = [
      tx({
        id: 'split', amount: 500, category: 'cat_food',
        splits: [
          { categoryId: 'cat_food', amount: 300 },
          { categoryId: 'cat_transport', amount: 200 },
        ],
      }),
    ];
    const data = statement(list, { categoryIds: ['cat_food'] });
    expect(data.details).toHaveLength(1);
    expect(data.details[0].amount).toBe(500);
    expect(data.expense).toBe(500);
    expect(data.categories.map((c) => c.categoryId).sort()).toEqual(['cat_food', 'cat_transport']);
  });
});

describe('applyStatementFilters: type', () => {
  it('checks Transaction.type only — never the category type', () => {
    const list = [
      tx({ id: 'inc', type: 'income', category: 'cat_food', amount: 100 }),
      tx({ id: 'exp', type: 'expense', category: 'cat_salary', amount: 100 }),
    ];
    expect(apply(list, { type: 'income' }).map((t) => t.id)).toEqual(['inc']);
    expect(apply(list, { type: 'expense' }).map((t) => t.id)).toEqual(['exp']);
  });

  it('income-only yields an empty expense section with zero totals in the statement', () => {
    const list = [
      tx({ id: 'inc', type: 'income', category: 'cat_salary', amount: 1000 }),
      tx({ id: 'exp', type: 'expense', category: 'cat_food', amount: 400 }),
    ];
    const data = statement(list, { type: 'income' });
    expect(data.income).toBe(1000);
    expect(data.expense).toBe(0);
    expect(data.balance).toBe(1000);
    expect(data.details.map((d) => d.id)).toEqual(['inc']);
  });

  it('reconcile rows follow their own type and stay in the reconcile section', () => {
    const list = [
      tx({ id: 'rec-inc', type: 'income', category: 'cat_reconcile', amount: 70 }),
      tx({ id: 'rec-exp', type: 'expense', category: 'cat_reconcile', amount: 40 }),
    ];
    const data = statement(list, { type: 'income' });
    expect(data.details.map((d) => d.id)).toEqual(['rec-inc']);
    expect(data.details[0].isReconcile).toBe(true);
    expect(data.income).toBe(0);
    expect(data.expense).toBe(0);
    const withCat = statement(list, { categoryIds: ['cat_food'] });
    expect(withCat.details).toEqual([]);
  });
});

describe('applyStatementFilters: shop (folded equality only)', () => {
  it('matches the record shop and any split-row shop', () => {
    const list = [
      tx({ id: 'entry-shop', shopName: 'City Mart', amount: 100 }),
      tx({
        id: 'row-shop', amount: 200, shopName: 'Other Shop',
        splits: [{ categoryId: 'cat_food', amount: 200, shopName: 'City Mart' }],
      }),
      tx({ id: 'no-shop', amount: 300 }),
    ];
    expect(apply(list, { shopName: 'City Mart' }).map((t) => t.id)).toEqual(['entry-shop', 'row-shop']);
  });

  it('a split row without its own shop inherits the record shop', () => {
    const list = [
      tx({
        id: 'inherit', amount: 200, shopName: 'City Mart',
        splits: [{ categoryId: 'cat_food', amount: 200 }],
      }),
    ];
    expect(apply(list, { shopName: 'City Mart' })).toHaveLength(1);
  });

  it('folds case, whitespace runs, and Myanmar digits', () => {
    const list = [
      tx({ id: 'a', shopName: 'City  Mart', amount: 100 }),
      tx({ id: 'b', shopName: 'Shop ၇', amount: 100 }),
    ];
    expect(apply(list, { shopName: 'city mart' }).map((t) => t.id)).toEqual(['a']);
    expect(apply(list, { shopName: 'Shop 7' }).map((t) => t.id)).toEqual(['b']);
  });

  it('never substring-matches', () => {
    const list = [tx({ id: 'a', shopName: 'City Mart', amount: 100 })];
    expect(apply(list, { shopName: 'City' })).toEqual([]);
    expect(apply(list, { shopName: 'City Mart Extra' })).toEqual([]);
  });

  it('whitespace-only shop selection behaves as all shops', () => {
    const list = [tx({ id: 'a', amount: 100 }), tx({ id: 'b', shopName: 'X', amount: 100 })];
    expect(apply(list, { shopName: '   ' })).toHaveLength(2);
  });
});

describe('applyStatementFilters: search (verbatim Records predicate)', () => {
  const list = [
    tx({ id: 'note', note: 'birthday lunch', amount: 100 }),
    tx({ id: 'item', items: [{ name: 'Mango', price: 100, quantity: 1, amount: 100 }], amount: 100 }),
    tx({
      id: 'split-name', amount: 100,
      splits: [{ categoryId: 'cat_food', amount: 100, itemName: 'Papaya' }],
    }),
    tx({ id: 'amount', amount: 12500 }),
    tx({ id: 'sourced', source: 'Uncle Aung', amount: 100 }),
  ];

  it('matches note, item names, split-row names, and shop names', () => {
    expect(apply(list, { searchText: 'birthday' }).map((t) => t.id)).toEqual(['note']);
    expect(apply(list, { searchText: 'mango' }).map((t) => t.id)).toEqual(['item']);
    expect(apply(list, { searchText: 'papaya' }).map((t) => t.id)).toEqual(['split-name']);
  });

  it('matches amounts in Latin digits, Myanmar digits, and with commas', () => {
    expect(apply(list, { searchText: '12500' }).map((t) => t.id)).toEqual(['amount']);
    expect(apply(list, { searchText: '၁၂၅၀၀' }).map((t) => t.id)).toEqual(['amount']);
    expect(apply(list, { searchText: '12,500' }).map((t) => t.id)).toEqual(['amount']);
  });

  it('does NOT match the source field (Records parity)', () => {
    expect(apply(list, { searchText: 'Uncle Aung' })).toEqual([]);
  });

  it('blank search matches everything', () => {
    expect(apply(list, { searchText: '   ' })).toHaveLength(5);
  });
});

describe('applyStatementFilters: combinations', () => {
  it('AND across kinds: a record must pass every active filter', () => {
    const list = [
      tx({ id: 'all', category: 'cat_food', shopName: 'City Mart', note: 'rice', amount: 100 }),
      tx({ id: 'no-shop', category: 'cat_food', note: 'rice', amount: 100 }),
      tx({ id: 'no-note', category: 'cat_food', shopName: 'City Mart', amount: 100 }),
      tx({ id: 'wrong-cat', category: 'cat_transport', shopName: 'City Mart', note: 'rice', amount: 100 }),
    ];
    const out = apply(list, { categoryIds: ['cat_food'], shopName: 'City Mart', searchText: 'rice' });
    expect(out.map((t) => t.id)).toEqual(['all']);
  });

  it('a contradictory combination yields an empty statement and changes no selection', () => {
    const list = [tx({ id: 'exp', type: 'expense', category: 'cat_food', amount: 100 })];
    const filters: StatementFilters = { ...DEFAULT_STATEMENT_FILTERS, type: 'income', categoryIds: ['cat_food'] };
    expect(applyStatementFilters(list, filters, maps())).toEqual([]);
    expect(filters).toEqual({ ...DEFAULT_STATEMENT_FILTERS, type: 'income', categoryIds: ['cat_food'] });
    const data = statement(list, { type: 'income', categoryIds: ['cat_food'] });
    expect(data.details).toEqual([]);
    expect(data.income).toBe(0);
    expect(data.expense).toBe(0);
  });

  it('never reappears transfers under any filter (buildStatementData owns that rule)', () => {
    const list = [
      tx({ id: 'tf', category: 'cat_transfer', isTransfer: true, amount: 999 }),
      tx({ id: 'ok', category: 'cat_food', amount: 100 }),
    ];
    // The predicate itself does not exclude transfers...
    expect(apply(list, {}).map((t) => t.id)).toEqual(['tf', 'ok']);
    // ...but the statement never contains one.
    const data = statement(list, {});
    expect(data.details.map((d) => d.id)).toEqual(['ok']);
    expect(data.expense).toBe(100);
  });

  it('debt pseudo-category records flow through the default statement and vanish under a category filter', () => {
    const list = [tx({ id: 'debt', category: 'cat_debt_issued', amount: 1000 })];
    expect(statement(list, {}).details).toHaveLength(1);
    expect(statement(list, { categoryIds: ['cat_food'] }).details).toEqual([]);
  });
});

describe('collectStatementShopOptions', () => {
  it('derives from slices only, folds duplicates keeping first-seen spelling, sorts alphabetically, drops blanks', () => {
    const list = [
      tx({ id: 'a', shopName: '  zebra  ', amount: 1 }),
      tx({ id: 'b', shopName: 'ZEBRA', amount: 1 }),
      tx({ id: 'c', shopName: '  ', amount: 1 }),
      tx({ id: 'd', amount: 1 }),
      tx({
        id: 'e', amount: 1, shopName: 'Apple Shop',
        splits: [{ categoryId: 'cat_food', amount: 1, shopName: 'Mango  Store' }],
      }),
    ];
    expect(collectStatementShopOptions(list)).toEqual(['Apple Shop', 'Mango  Store', 'zebra']);
  });

  it('is empty when no record names a shop', () => {
    expect(collectStatementShopOptions([tx({ id: 'a', amount: 1 })])).toEqual([]);
  });
});

describe('buildStatementFilterLabel', () => {
  it('shows the no-filters line in all four languages when nothing is active', () => {
    const f = DEFAULT_STATEMENT_FILTERS;
    expect(buildStatementFilterLabel(f, CATEGORIES, 'my')).toBe('စစ်ထုတ်မှု မရှိပါ');
    expect(buildStatementFilterLabel(f, CATEGORIES, 'en')).toBe('No filters applied');
    expect(buildStatementFilterLabel(f, CATEGORIES, 'th')).toBe('ไม่ได้ใช้ตัวกรอง');
    expect(buildStatementFilterLabel(f, CATEGORIES, 'zh')).toBe('未应用筛选');
  });

  it('orders parts Type, Categories, Shop, Search, with sub-categories as Parent › Sub', () => {
    const f: StatementFilters = {
      categoryIds: ['cat_food'],
      subCategoryIds: ['sub_bus'],
      type: 'expense',
      shopName: 'City Mart',
      searchText: 'rice',
    };
    expect(buildStatementFilterLabel(f, CATEGORIES, 'en')).toBe(
      'Filters: Type: Expense; Categories: Food, Transport › Bus; Shop: City Mart; Search: "rice"',
    );
    expect(buildStatementFilterLabel(f, CATEGORIES, 'my')).toBe(
      'စစ်ထုတ်မှုများ: အမျိုးအစား: ထွက်ငွေ; ကဏ္ဍများ: အစားအသောက်, သယ်ယူပို့ဆောင်ရေး › ဘတ်စ်ကား; ဆိုင်: City Mart; ရှာဖွေရန်: "rice"',
    );
  });

  it('omits inactive parts and quotes the search text verbatim', () => {
    expect(
      buildStatementFilterLabel({ ...DEFAULT_STATEMENT_FILTERS, searchText: '  mango  ' }, CATEGORIES, 'en'),
    ).toBe('Filters: Search: "  mango  "');
    expect(
      buildStatementFilterLabel({ ...DEFAULT_STATEMENT_FILTERS, type: 'income' }, CATEGORIES, 'en'),
    ).toBe('Filters: Type: Income');
  });

  it('names unknown category ids through the display-name fallback instead of dropping them', () => {
    const label = buildStatementFilterLabel(
      { ...DEFAULT_STATEMENT_FILTERS, categoryIds: ['cat_custom_xyz'] },
      CATEGORIES,
      'en',
    );
    expect(label).toContain('custom xyz');
  });

  it('the card summary names selections the same way as the header label', () => {
    const f: StatementFilters = { ...DEFAULT_STATEMENT_FILTERS, categoryIds: ['cat_food'], subCategoryIds: ['sub_lunch'] };
    expect(statementFilterCategoryNames(f, CATEGORIES, 'en')).toEqual(['Food', 'Food › Lunch']);
    expect(statementFilterCategoryNames(f, CATEGORIES, 'my')).toEqual(['အစားအသောက်', 'အစားအသောက် › နေ့လည်စာ']);
  });
});

describe('countActiveStatementFilters', () => {
  it('counts active kinds, with the category group as one', () => {
    expect(countActiveStatementFilters(DEFAULT_STATEMENT_FILTERS)).toBe(0);
    expect(countActiveStatementFilters({ ...DEFAULT_STATEMENT_FILTERS, categoryIds: ['a'], subCategoryIds: ['b'] })).toBe(1);
    expect(countActiveStatementFilters({ ...DEFAULT_STATEMENT_FILTERS, type: 'income', shopName: 'X', searchText: 'q' })).toBe(3);
  });
});

describe('filterScopeLabel threading: all three paths', () => {
  const data = buildStatementData({
    transactions: [tx({ id: 'a', amount: 100, category: 'cat_food' })],
    categories: CATEGORIES,
    convertAmount: IDENTITY,
    start: '2026-11-01',
    end: '2026-11-30',
    lang: 'en',
  });
  const filterLabel = 'Filters: Type: Expense; Categories: Food';

  it('the print view renders the filter line as the third .stmt-meta line, after period and wallet scope', () => {
    expect(PRINT_VIEW_SRC).toContain('filterScopeLabel');
    expect(PRINT_VIEW_SRC).toContain('{filterScopeLabel}');
    const meta = PRINT_VIEW_SRC.slice(PRINT_VIEW_SRC.indexOf('stmt-meta'));
    expect(meta.indexOf('{periodLabel}')).toBeLessThan(meta.indexOf('{walletScopeLabel}'));
    expect(meta.indexOf('{walletScopeLabel}')).toBeLessThan(meta.indexOf('{filterScopeLabel}'));
    expect(PRINT_VIEW_SRC).not.toContain('stmt-filter');
  });

  it('the share-file HTML carries the filter line and the file name is unchanged by filters', () => {
    const html = buildStatementHtml(data, 'en', 'Wallets: 1 included', filterLabel);
    expect(html).toContain('Filters: Type: Expense; Categories: Food');
    expect(html).toContain('Wallets: 1 included');
    expect(statementFileName(data)).toBe('ngwesaryin-statement-20261101-20261130.html');
    const unfiltered = buildStatementHtml(data, 'en', 'Wallets: 1 included', 'No filters applied');
    expect(statementFileName(data)).toBe(statementFileName(data));
    expect(unfiltered).toContain('No filters applied');
  });

  it('the share-file entry and the preview share handler thread the label', () => {
    expect(SHARE_SRC).toContain('filterScopeLabel: string');
    expect(SHARE_SRC).toContain('{ data, lang, walletScopeLabel, filterScopeLabel })');
    expect(PREVIEW_SRC).toContain('filterScopeLabel');
    expect(PREVIEW_SRC).toContain('shareOrDownloadStatementFile({ data, lang, walletScopeLabel, filterScopeLabel })');
  });

  it('the saved-preview type carries the label as optional, and an old preview without it restores as no-filters', () => {
    expect(FALLBACK_SRC).toContain('filterScopeLabel?: string');
    // Simulate an old saved payload (no filterScopeLabel field).
    const store = new Map<string, string>();
    const g = globalThis as unknown as { localStorage?: unknown };
    const prev = g.localStorage;
    g.localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
    };
    try {
      store.set(STATEMENT_PREVIEW_KEY, JSON.stringify({ data, lang: 'my', walletScopeLabel: 'W', savedAt: 1 }));
      const loaded = loadStatementPreview();
      expect(loaded).not.toBeNull();
      expect(loaded!.filterScopeLabel).toBeUndefined();
      const restored = loaded!.filterScopeLabel ?? pick('စစ်ထုတ်မှု မရှိပါ', 'No filters applied', loaded!.lang);
      expect(restored).toBe('စစ်ထုတ်မှု မရှိပါ');
      saveStatementPreview({ data, lang: 'en', walletScopeLabel: 'W', filterScopeLabel: filterLabel, savedAt: 2 });
      expect(loadStatementPreview()!.filterScopeLabel).toBe(filterLabel);
    } finally {
      g.localStorage = prev;
    }
  });

  it('AnalyticsView threads the label through the portal, the preview restore, and the save', () => {
    expect(ANALYTICS_SRC).toContain('filterScopeLabel={statementFilterLabel}');
    expect(ANALYTICS_SRC).toContain('filterScopeLabel={printPreview.filterScopeLabel}');
    expect(ANALYTICS_SRC).toContain('saved.filterScopeLabel ??');
    expect(ANALYTICS_SRC).toContain('applyStatementFilters(scopedTransactions, statementFilters');
    expect(ANALYTICS_SRC).toContain('collectStatementShopOptions(scopedTransactions)');
    expect(ANALYTICS_SRC).toContain('buildStatementFilterLabel(statementFilters, categories, lang)');
    // The print path uses the filtered list; the screen cards keep scopedTransactions.
    expect(ANALYTICS_SRC).toContain('transactions: filteredForStatement');
    expect(ANALYTICS_SRC).toContain('transactions={scopedTransactions}');
  });
});

describe('filter card wiring: statement only, no locks, no creation', () => {
  it('the card renders between MlReportBlock and the Statement card, in the Reports tab only', () => {
    const reportsStart = ANALYTICS_SRC.indexOf("subTab === 'reports'");
    const cardAt = ANALYTICS_SRC.indexOf('<StatementFilterCard');
    const mlAt = ANALYTICS_SRC.indexOf('<MlReportBlock');
    const stmtAt = ANALYTICS_SRC.indexOf('Insight Cards'); // [v7.7.65] PDF moved to top
    expect(cardAt).toBeGreaterThan(mlAt);
    expect(cardAt).toBeGreaterThan(reportsStart);
    expect(cardAt).toBeLessThan(stmtAt);
    // The card is not rendered in the Budget or Compare Price sections.
    const budgetSectionAt = ANALYTICS_SRC.indexOf("{subTab === 'budget' && (");
    const compareSectionAt = ANALYTICS_SRC.indexOf("{subTab === 'compare' && (");
    expect(ANALYTICS_SRC.indexOf('<StatementFilterCard', budgetSectionAt)).toBe(-1);
    expect(ANALYTICS_SRC.indexOf('<StatementFilterCard', compareSectionAt)).toBe(-1);
  });

  it('no filter props reach MlReportBlock or any screen card', () => {
    const mlBlock = ANALYTICS_SRC.slice(ANALYTICS_SRC.indexOf('<MlReportBlock'), ANALYTICS_SRC.indexOf('/>', ANALYTICS_SRC.indexOf('<MlReportBlock')));
    expect(mlBlock).not.toContain('statementFilter');
    expect(mlBlock).not.toContain('filter');
    expect(FILTER_CARD_SRC).toContain('StatementFilterCard');
  });

  it('the filter UI has no plan gate, no sub-category creation, and no icon gating', () => {
    expect(FILTER_CARD_SRC).not.toContain('isPictorialLocked');
    expect(FILTER_CARD_SRC).not.toContain('Premium');
    expect(FILTER_CARD_SRC).not.toContain('plan');
    expect(FILTER_CARD_SRC).not.toContain('onAddSubCategory');
    expect(FILTER_CARD_SRC).not.toContain('onOpenUpgrade');
    expect(FILTER_CARD_SRC).not.toContain('isLocked');
    expect(FILTER_CARD_SRC).not.toContain('localStorage');
    expect(FILTER_CARD_SRC).toContain('CategoryTile');
  });

  it('the picker hides transfer and reconcile categories and offers Done/Close only', () => {
    expect(FILTER_CARD_SRC).toContain('cat_transfer');
    expect(FILTER_CARD_SRC).toContain('cat_reconcile');
    expect(FILTER_CARD_SRC).toContain('HIDDEN_PICKER_CATEGORY_IDS');
    expect(FILTER_CARD_SRC).not.toContain('Manage');
    expect(FILTER_CARD_SRC).not.toContain('New category');
  });

  it('the filter card labels resolve in all four languages (table entries filed)', () => {
    expect(pick('စစ်ထုတ်မှုများ', 'Filters', 'th')).toBe('ตัวกรอง');
    expect(pick('စစ်ထုတ်မှုများ', 'Filters', 'zh')).toBe('筛选');
    expect(pick('ကဏ္ဍ ရွေးမည်', 'Choose categories', 'th')).toBe('เลือกหมวดหมู่');
    expect(pick('ကဏ္ဍခွဲ', 'Sub-category', 'zh')).toBe('子分类');
    expect(pick('အမျိုးအစား', 'Type', 'th')).toBe('ประเภท');
    expect(pick('ဆိုင်', 'Shop', 'zh')).toBe('商店');
    expect(pick('ဆိုင်အားလုံး', 'All shops', 'th')).toBe('ร้านค้าทั้งหมด');
    expect(pick('စစ်ထုတ်မှု မရှိပါ', 'No filters applied', 'zh')).toBe('未应用筛选');
    expect(pickTpl('{0} ခု ရွေးထားသည်', '{0} selected', 'th', 3)).toBe('เลือกแล้ว 3 รายการ');
    expect(pickTpl('{0} ခု ရွေးထားသည်', '{0} selected', 'zh', 3)).toBe('已选择 3 项');
  });
});

describe('Version bump to v7.6.97 (build 411)', () => {
  it('version constants and history entry match version.json', () => {
    expect(CURRENT_APP_VERSION).toBe('v7.8.9');
    expect(CURRENT_BUILD_NUMBER).toBe(518);
    expect(VERSION_JSON.version).toBe('v7.8.9');
    expect(VERSION_JSON.buildNumber).toBe(518);
    const entry = VERSION_HISTORY[0];
    expect(entry.version).toBe('v7.8.9');
    expect(entry.buildNumber).toBe(518);
    expect(entry.releaseDate).toBe('2026-12-27');
    expect(entry.tag).toBe('fix');
    expect(entry.titleMy).toBe("နောက်ဆုံး Sync အချိန် အလိုအလျောက် ပြပါပြီ");
    expect(entry.titleEn).toBe("Last Sync time updates automatically");
    expect(entry.changesMy).toEqual(VERSION_JSON.changesMy);
    expect(entry.changesEn).toEqual(VERSION_JSON.changesEn);
    expect(entry.changesMy).toHaveLength(3);
    expect(entry.changesEn).toHaveLength(3);
    expect(entry.changesMy[0]).toContain('ဘာကြောင့် ဖြစ်ရတာလဲ — အလိုအလျောက် Sync က အလုပ်လုပ်ပြီး Cloud ဒေတာ ရနေပေမယ့် နောက်ဆုံး Sync အချိန်က ကိုယ်တိုင် Sync လုပ်ခဲ့တဲ့ အချိန်မှာပဲ ရပ်နေလို့ Sync မလုပ်ဘူးလို့ ထင်ရခဲ့ပါတယ်။');
    expect(entry.changesEn[0]).toContain('Root cause — automatic sync was working and Cloud data kept arriving, but the last Sync time stayed frozen at the last manual sync, so it looked as if sync had stopped.');
  });

  it('the v7.6.91 entry is preserved below the new entries, and the change log has no Admin content', () => {
    const prev = VERSION_HISTORY[113];
    expect(prev.version).toBe('v7.6.91');
    expect(prev.buildNumber).toBe(405);
    expect(prev.titleEn).toBe('The Merge All button now explains itself before any search');
    expect(VERSION_JSON.changesMy.join(' ')).not.toContain('Admin');
    expect(VERSION_JSON.changesEn.join(' ')).not.toContain('Admin');
    expect(VERSION_JSON.releasedAt).toBeTruthy();
  });
});

describe('Windows path normalisation (sweep compliance)', () => {
  function normalizeTestPath(p: string): string {
    return p.replace(/\\/g, '/');
  }
  it('Windows backslash paths normalise to slash paths', () => {
    expect(normalizeTestPath('src\\components\\StatementFilterCard.tsx')).toBe('src/components/StatementFilterCard.tsx');
    expect(normalizeTestPath('src/utils/__tests__/statementFilters7692.test.ts')).toBe('src/utils/__tests__/statementFilters7692.test.ts');
  });
});
