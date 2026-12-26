// [v7.6.79] Split slices become Price Compare catalog items.
// Source-text pin tests (the repo pattern: vitest node env, no
// test renderer — the component has no test seam, and the spec
// forbids refactoring it to export internals) + runtime assertions
// on the pure helpers the new branch is built from. Runtime
// behaviour of the catalog itself is verified by renders (real
// components, seeded split-first / both / unnamed / trip-total
// records). Source reads use `new URL` — NO path comparisons.
// Cases: (a) named slices map like shopping items; (b) both items
// and splits -> slices only; (c) unnamed slices contribute
// nothing; (d) trip-total items unchanged; (e) exact-match menu
// lookup unchanged; (f) splits + record-level subCategoryId ->
// slices only, no phantom trip total.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { normalizeItemName } from '../itemIntelligence';
import { hasSplits, resolveSplitShopName } from '../transactionSplits';
import { getCheapestMenuPrice } from '../shopItemSearch';
import {
  VERSION_HISTORY,
  CURRENT_APP_VERSION,
  CURRENT_BUILD_NUMBER,
} from '../../data/versionHistory';
import type { PublicShop, Transaction, TransactionSplit } from '../../types';

const ANALYTICS_SRC = readFileSync(
  new URL('../../components/ItemPriceAnalyticsView.tsx', import.meta.url),
  'utf8',
);
const VERSION_JSON = JSON.parse(
  readFileSync(new URL('../../../public/version.json', import.meta.url), 'utf8'),
);

function count(src: string, needle: string): number {
  return src.split(needle).length - 1;
}

const SPLITS_GUARD = 'if (hasSplits(tx)) {';
const BRANCH1_GUARD = 'if (tx.items && tx.items.length > 0 && !hasSplits(tx)) {';
const BRANCH2_GUARD =
  'if (tx.subCategoryId && (!tx.items || tx.items.length === 0) && !hasSplits(tx)) {';
const BRANCH3_GUARD =
  '} else if ((!tx.items || tx.items.length === 0) && !hasSplits(tx) && tx.note && tx.note.trim().length >= 2) {';

function splitsRegion(): string {
  const start = ANALYTICS_SRC.indexOf(SPLITS_GUARD);
  const end = ANALYTICS_SRC.indexOf(BRANCH1_GUARD, start);
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  return ANALYTICS_SRC.slice(start, end);
}

describe('Price Compare split slices (v7.6.79) — splits branch wiring', () => {
  it('(a) the splits branch runs first, guarded by hasSplits, and mirrors the shopping-items mapping', () => {
    expect(ANALYTICS_SRC).toContain(
      "import { hasSplits, resolveSplitShopName } from '../utils/transactionSplits';",
    );
    expect(count(ANALYTICS_SRC, SPLITS_GUARD)).toBe(1);
    expect(ANALYTICS_SRC.indexOf(SPLITS_GUARD)).toBeLessThan(
      ANALYTICS_SRC.indexOf(BRANCH1_GUARD),
    );
    const region = splitsRegion();
    // Unnamed slices are skipped, with no fallback name of any kind.
    expect(region).toContain(
      'if (!slice.itemName || slice.itemName.trim().length === 0) return;',
    );
    expect(region).not.toContain('isTripTotal');
    expect(region).not.toContain('menuCheapest');
    expect(region).not.toContain('parseNoteAsItem');
    // Name / grouping: the normalizer's key + unit, exactly as branch 1.
    expect(region).toContain('const norm = normalizeItemName(slice.itemName);');
    expect(region).toContain("const mapKey = normalized + '|' + norm.unit;");
    // Price x quantity, D4 rule for old amount-only rows, as branch 1.
    expect(region).toContain(
      'const qty = slice.quantity && slice.quantity > 0 ? slice.quantity : 1;',
    );
    expect(region).toContain('slice.price && slice.price > 0');
    expect(region).toContain('Math.round(slice.amount / qty)');
    expect(region).toContain(
      'const unitPrice = Math.round(convertAmount(rawUnitPrice, tx.walletId));',
    );
    expect(region).toContain('if (unitPrice <= 0) return;');
    // Slice's own category/shop/note, falling back to the record.
    expect(region).toContain('const sliceCategoryId = slice.categoryId || tx.category;');
    expect(region).toContain('const sliceShopName = resolveSplitShopName(slice, tx.shopName);');
    expect(region).toContain(
      'const sliceNote = slice.note && slice.note.trim().length > 0 ? slice.note : tx.note;',
    );
    // Group creation is first-record-wins on the record category,
    // exactly as branch 1 — the slice category is record-level only.
    expect(region).toContain('categoryId: tx.category,');
    // Record shape mirrors branch 1, with an index-unique id so
    // duplicate names in one record stay separate rows.
    expect(region).toContain('id: `${tx.id}_split_${sliceIndex}`,');
    expect(region).toContain('categoryId: sliceCategoryId,');
    expect(region).toContain('note: sliceNote,');
    expect(region).toContain('shopName: sliceShopName,');
    expect(region).toContain('isShoppingList: true,');
    expect(region).toContain('unit: slice.unit,');
    expect(region).toContain(
      'totalAmount: slice.amount ? Math.round(convertAmount(slice.amount, tx.walletId)) : unitPrice * qty,',
    );
    // One push per branch: three old branches plus the splits branch.
    expect(count(ANALYTICS_SRC, '.records.push({')).toBe(4);
    // Two shopping-list pushes (items + slices) carry the badge.
    expect(count(ANALYTICS_SRC, 'isShoppingList: true,')).toBe(2);
  });

  it('(b) splits win: branches 1–3 all gain a no-splits guard', () => {
    expect(ANALYTICS_SRC).toContain(BRANCH1_GUARD);
    expect(ANALYTICS_SRC).toContain(BRANCH2_GUARD);
    expect(ANALYTICS_SRC).toContain(BRANCH3_GUARD);
    // hasSplits is consulted once per branch: the splits branch
    // itself plus the three guards.
    expect(count(ANALYTICS_SRC, 'hasSplits(tx)')).toBe(4);
  });

  it('(c) unnamed slices contribute nothing — no invented name, no note/category fallback', () => {
    const region = splitsRegion();
    // The skip is the ONLY unnamed handling in the branch: the
    // name is never derived from the note, the category, or a
    // literal, and an unnamed slice never reaches the group map.
    expect(region).not.toContain("itemName: ''");
    expect(region).not.toContain('Unnamed');
    expect(region).not.toContain('slice.note ||');
    expect(region).not.toContain('slice.categoryId || tx.category,');
    // The old attribution path is untouched: the matcher is still
    // called exactly once, in the shopping-items loop only.
    expect(
      count(ANALYTICS_SRC, 'const splitRow = findSplitRowForItem(item, tx.splits);'),
    ).toBe(1);
  });

  it('(d) trip-total items are unchanged: still two trip-total pushes, still no shop comparison', () => {
    expect(count(ANALYTICS_SRC, 'isTripTotal: true,')).toBe(2);
    expect(ANALYTICS_SRC).toContain(
      'menuCheapest: hasUnitPrices ? getCheapestMenuPrice(menuSource, item.name) : null,',
    );
    // The summary computation is untouched: the shop section is
    // still driven only by per-unit records and the exact-match
    // menu lookup — the splits branch adds no menu logic of its own.
    expect(splitsRegion()).not.toContain('getCheapestMenuPrice');
  });

  it('(f) a split-first record with a record-level subCategoryId emits slices only', () => {
    // The splits branch precedes the sub-category branch, and the
    // sub-category branch's guard excludes split records, so no
    // phantom trip-total record priced at the whole amount appears.
    expect(ANALYTICS_SRC.indexOf(SPLITS_GUARD)).toBeLessThan(
      ANALYTICS_SRC.indexOf(BRANCH2_GUARD),
    );
    expect(splitsRegion()).not.toContain('tx.subCategoryId');
    expect(splitsRegion()).not.toContain('isTripTotal');
  });
});

describe('Price Compare split slices (v7.6.79) — helpers the branch is built from', () => {
  function tx(overrides: Partial<Transaction>): Transaction {
    return {
      id: 't1',
      type: 'expense',
      amount: 8000,
      category: 'cat_food',
      walletId: 'cash',
      date: '2026-12-03',
      ...overrides,
    } as Transaction;
  }

  it('(a) hasSplits is true only for a non-empty splits array', () => {
    expect(hasSplits(tx({ splits: [{ categoryId: 'cat_food', amount: 1 }] }))).toBe(true);
    expect(hasSplits(tx({ splits: [] }))).toBe(false);
    expect(hasSplits(tx({}))).toBe(false);
  });

  it('(a) slice names normalize like item names, so quantity spellings group as one item', () => {
    expect(normalizeItemName('ကြက်ဥ').key).toBe('ကြက်ဥ');
    expect(normalizeItemName('ကြက်ဥ').display).toBe('ကြက်ဥ');
    expect(normalizeItemName('ဆန် ၁ပြည်').key).toBe('ဆန်');
    expect(normalizeItemName('ဆန် ၁ပြည်').unit).toBe('ပြည်');
  });

  it('(a) a slice shop wins over the record shop; a blank slice shop inherits the record shop', () => {
    const slice = { categoryId: 'cat_food', amount: 5000, shopName: 'Shop B' } as TransactionSplit;
    expect(resolveSplitShopName(slice, 'Shop A')).toBe('Shop B');
    const blank = { categoryId: 'cat_food', amount: 5000 } as TransactionSplit;
    expect(resolveSplitShopName(blank, 'Shop A')).toBe('Shop A');
    expect(resolveSplitShopName(blank, undefined)).toBeUndefined();
  });

  it('(e) menu lookup stays EXACT on the normalized key: a near name never matches', () => {
    // Only the fields getCheapestMenuPrice reads: id, name,
    // addedBy (public/private), and items[].name/price/unit.
    const shop = (
      id: string,
      name: string,
      items: { name: string; price: number; unit?: string }[],
    ): PublicShop =>
      ({
        id,
        name,
        phone: '',
        city: '',
        addedBy: 'other@example.com',
        addedByUid: 'u-other',
        createdAt: 0,
        items: items.map((i) => ({ ...i, updatedAt: 0 })),
      }) as unknown as PublicShop;
    const menus = [
      shop('pub-1', 'Aung Store', [{ name: 'ဆန်', price: 4700, unit: 'kg' }]),
      shop('pub-2', 'City Mart', [
        { name: 'ဆန်ချော', price: 4000 },
        { name: 'ဆီ', price: 12000 },
      ]),
    ];
    // 'ဆန်' must NOT match the cheaper near-name 'ဆန်ချော' (v7.5.87).
    const rice = getCheapestMenuPrice(menus, 'ဆန်');
    expect(rice?.price).toBe(4700);
    expect(rice?.shopName).toBe('Aung Store');
    // The near name matches only itself.
    const fineRice = getCheapestMenuPrice(menus, 'ဆန်ချော');
    expect(fineRice?.price).toBe(4000);
    expect(fineRice?.shopName).toBe('City Mart');
    // A quantity-suffixed spelling normalizes to the same key.
    const riceQty = getCheapestMenuPrice(menus, 'ဆန် ၁ပြည်');
    expect(riceQty?.price).toBe(4700);
    // No menu carries the item at all: no match, no invented price.
    expect(getCheapestMenuPrice(menus, 'နို့')).toBeNull();
  });

  it('version pins agree: v7.6.84 / build 398', () => {
    expect(CURRENT_APP_VERSION).toBe("v7.8.9");
    expect(CURRENT_BUILD_NUMBER).toBe(518);
    expect(VERSION_JSON.version).toBe("v7.8.9");
    expect(VERSION_JSON.buildNumber).toBe(518);
    expect(VERSION_HISTORY[0].version).toBe("v7.8.9");
  });
});
