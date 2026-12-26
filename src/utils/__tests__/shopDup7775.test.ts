// [v7.7.75] Duplicate shop in autocomplete (user report
// 2026-12-20: 'ချယ်ရီဆေးဆိုင် (၁)' twice) + admin entry restored.
// Root causes pinned here: shopDatalistSuggestions deduped only
// the public list and only while typing (private-private and the
// blank-query path never deduped), identity ignored spacing /
// invisible characters / bracket spacing, and the publish-opt-in
// create used a raw trim+lowercase compare.
// Windows: source reads normalise CRLF; backslash path case below.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  dedupeShopsByName, isDuplicateShopName, shopDatalistSuggestions,
} from '../shopSave';
import { normalizeShopName, shopNameKey } from '../shopDetailsReminders';
import { buildMyShopsList, findShopByName } from '../myShops';
import { collectStatementShopOptions } from '../statementFilters';

const read = (rel: string) =>
  readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

const CHERRY = 'ချယ်ရီဆေးဆိုင် (၁)';
type S = { id: string; name: string; items?: { name: string }[]; phone?: string };
const shop = (id: string, name: string, extra: Partial<S> = {}): S => ({ id, name, ...extra });

describe('shop identity key', () => {
  it('one shop across digits, spacing, brackets and invisible characters', () => {
    for (const variant of [
      'ချယ်ရီဆေးဆိုင် (၁)',
      'ချယ်ရီဆေးဆိုင်(1)',
      'ချယ်ရီ ဆေးဆိုင် ( ၁ )',
      '  ချယ်ရီဆေးဆိုင်  (၁)  ',
      'ချယ်ရီ\u200Bဆေးဆိုင် (၁)', // ZWSP inside
      'ချယ်ရီဆေးဆိုင်\uFEFF (၁)',
      'ချယ်ရီဆေးဆိုင် （၁）', // fullwidth brackets
    ]) {
      expect(shopNameKey(variant), variant).toBe(shopNameKey(CHERRY));
    }
    expect(shopNameKey('Denko Shop')).toBe(shopNameKey('denko  shop'));
    // A different branch is a different shop.
    expect(shopNameKey('ချယ်ရီဆေးဆိုင် (၂)')).not.toBe(shopNameKey(CHERRY));
    expect(shopNameKey('')).toBe('');
  });
  it('display folding keeps tokens for search', () => {
    expect(normalizeShopName('  Denko   Shop ')).toBe('denko shop');
    expect(normalizeShopName(CHERRY)).toBe(normalizeShopName('ချယ်ရီဆေးဆိုင်(1)'));
  });
});

describe('dedupeShopsByName', () => {
  it('keeps the record with the menu, at the first position, deleting nothing', () => {
    const input = [
      shop('a', 'Alpha'),
      shop('stub', CHERRY),
      shop('menu', 'ချယ်ရီဆေးဆိုင်(1)', { items: [{ name: 'x' }, { name: 'y' }] }),
      shop('b', 'Beta'),
    ];
    const out = dedupeShopsByName(input);
    expect(out.map((s) => s.id)).toEqual(['a', 'menu', 'b']);
    expect(input).toHaveLength(4); // display only, inputs untouched
  });
  it('ties keep the earlier record; nameless never suggests', () => {
    expect(dedupeShopsByName([shop('1', CHERRY), shop('2', CHERRY), shop('3', '  ')]).map((s) => s.id))
      .toEqual(['1']);
  });
});

describe('shopDatalistSuggestions — the reported shapes', () => {
  const privDup = [shop('p1', CHERRY), shop('p2', CHERRY)];
  it('two PRIVATE records of one shop suggest once while typing', () => {
    const out = shopDatalistSuggestions(privDup, [], 'ချယ်ရီ');
    expect(out).toHaveLength(1);
    expect(shopDatalistSuggestions(privDup, [], CHERRY)).toHaveLength(1); // exact tier too
  });
  it('blank query dedupes private, public and across both', () => {
    const out = shopDatalistSuggestions(
      privDup,
      [shop('q1', 'ချယ်ရီဆေးဆိုင်(1)'), shop('q2', CHERRY), shop('q3', 'Golden')],
      '',
    );
    expect(out.map((s) => s.id)).toEqual(['p1', 'q3']);
  });
  it('public-public and spacing/ZWSP variants suggest once', () => {
    const out = shopDatalistSuggestions([], [
      shop('q1', CHERRY), shop('q2', 'ချယ်ရီ ဆေးဆိုင် (၁)'),
      shop('q3', 'ချယ်ရီ\u200Bဆေးဆိုင်(1)'), shop('q4', 'ချယ်ရီဆေးဆိုင် (၂)'),
    ], 'ချယ်ရီ');
    expect(out.map((s) => s.id)).toEqual(['q1', 'q4']); // branch 2 stays
  });
  it('distinct shops and the 5-cap behaviour are unchanged', () => {
    const priv = Array.from({ length: 7 }, (_, i) => shop(`p${i}`, `P${i}`));
    const pub = Array.from({ length: 7 }, (_, i) => shop(`q${i}`, `Q${i}`));
    expect(shopDatalistSuggestions(priv, pub, '  ').map((s) => s.name))
      .toEqual(['P0', 'P1', 'P2', 'P3', 'P4', 'Q0', 'Q1', 'Q2', 'Q3', 'Q4']);
  });
});

describe('creation prevention and the other picker surfaces', () => {
  it('duplicate rule blocks every variant, never the record itself', () => {
    const lists = [[shop('p1', CHERRY)], []];
    expect(isDuplicateShopName('ချယ်ရီ ဆေးဆိုင်(1)', lists)).toBe(true);
    expect(isDuplicateShopName('ချယ်ရီ\u200Bဆေးဆိုင် (၁)', lists)).toBe(true);
    expect(isDuplicateShopName('ချယ်ရီဆေးဆိုင် (၂)', lists)).toBe(false);
    expect(isDuplicateShopName(CHERRY, lists, 'p1')).toBe(false);
  });
  it('publish opt-in uses the duplicate rule, not raw lowercase', () => {
    const tm = read('../../components/TransactionModal.tsx');
    expect(tm).toContain('if (!isDuplicateShopName(cleanShopForAdd, [shops, publicShops])) {');
    expect(tm).not.toContain('cleanShopForAdd.toLowerCase()');
    // Entry field and every split row share the one helper.
    expect(tm).toContain('shopDatalistSuggestions(shops, publicShops, shopInput)');
    expect(tm).toContain('shopDatalistSuggestions(shops, publicShops, query)');
  });
  it('global search, private tab (guest too) and statement options dedupe', () => {
    expect(read('../../components/GlobalSearchModal.tsx'))
      .toContain('const uniqueShops = dedupeShopsByName(shops);');
    const priv = [shop('p1', CHERRY), shop('p2', 'ချယ်ရီဆေးဆိုင်(1)')] as never[];
    expect(buildMyShopsList(priv, [], null)).toHaveLength(1);
    expect(buildMyShopsList(priv, [], 'uid-1')).toHaveLength(1);
    expect(findShopByName(priv as never, 'ချယ်ရီ ဆေးဆိုင် (၁)')).toBeDefined();
    const tx = (id: string, shopName: string) => ({ id, shopName, amount: 1 }) as never;
    expect(collectStatementShopOptions([tx('1', CHERRY), tx('2', 'ချယ်ရီ ဆေးဆိုင်(1)')]))
      .toHaveLength(1);
  });
  it('no destructive data handling: dedupe is display-only', () => {
    const save = read('../shopSave.ts');
    const block = save.slice(save.indexOf('export function dedupeShopsByName'),
      save.indexOf('export function shopDatalistSuggestions'));
    expect(block).not.toMatch(/delete|Delete|safeSet|safeUpdate|localStorage/);
  });
});

describe('admin entry and version', () => {
  it('Windows paths normalise separators; version 7.7.86 / 495', () => {
    const norm = (p: string) => p.replace(/\\/g, '/');
    expect(norm('D:\\app\\src\\utils\\shopSave.ts').endsWith('utils/shopSave.ts')).toBe(true);
    const v = JSON.parse(read('../../../public/version.json'));
    expect(v.version).toBe('v7.8.8');
    expect(v.buildNumber).toBe(517);
    expect(v.changesMy).toHaveLength(3);
    expect(v.changesEn).toHaveLength(3);
    // Public changelog: shop fix only.
    expect(JSON.stringify([v.changesMy, v.changesEn]).toLowerCase()).not.toContain('admin');
    expect(read('../../../public/sw.js')).toContain("const APP_VERSION = 'v7.8.8';");
  });
});

import { buildMergedPrivateShop, isUnknownShopName, planShopCleanup } from '../shopCleanup';
import { validateShopRows } from '../../lib/shopImport';

describe('shop cleanup plan (preview, confirm, idempotent)', () => {
  const priv = [
    { id: 'p1', name: CHERRY, phone: '', items: [{ name: 'A', price: 1, updatedAt: 1 }] },
    { id: 'p2', name: 'ချယ်ရီ ဆေးဆိုင်(1)', phone: '09123', phones: ['09123'], township: 'တောင်ကြီး',
      items: [{ name: 'A', price: 9, updatedAt: 2 }, { name: 'B', price: 2, updatedAt: 1 }] },
    { id: 'p3', name: 'ချယ်ရီဆေးဆိုင် (၂)', phone: '', items: [] },
    { id: 'u1', name: 'Unknown 12', phone: '', items: [] },
    { id: 'u2', name: '', phone: '', items: [] },
  ] as never[];
  const pub = [{ id: 'q1', name: 'Unknown Shop' }, { id: 'q2', name: 'Golden' }] as never[];
  const txs = [
    { id: 't1', shopName: CHERRY },
    { id: 't2', shopName: 'ချယ်ရီ ဆေးဆိုင်(1)' },
    { id: 't3', shopName: 'Unknown 12' },
    { id: 't4', splits: [{ shopName: CHERRY }] },
  ] as never[];

  it('Unknown shapes, and the import refuses them at the root', () => {
    for (const n of ['', '  ', 'Unknown', 'Unknown 12', 'unknown (3)']) expect(isUnknownShopName(n)).toBe(true);
    expect(isUnknownShopName('Unknowns Cafe')).toBe(false);
    expect(isUnknownShopName(CHERRY)).toBe(false);
    const r = validateShopRows([{ name: 'Unknown 9' }, { name: 'Golden' }]);
    expect(r.valid).toHaveLength(1); expect(r.invalid).toHaveLength(1);
  });
  it('preview: one group, menu keeper, tx counts; public Unknown admin-only', () => {
    const admin = planShopCleanup(priv, pub, txs, { isAdmin: true });
    expect(admin.groups).toHaveLength(1);
    expect(admin.groups[0].keeper.id).toBe('p2'); // 2 menu lines + details
    expect(admin.groups[0].remove.map((s) => s.id)).toEqual(['p1']);
    expect(admin.groups[0].transactionCount).toBe(3); // t1 t2 t4, name-based
    expect(admin.privateUnknown.map((u) => u.shop.id)).toEqual(['u1', 'u2']);
    expect(admin.privateUnknown[0].transactionCount).toBe(1);
    expect(admin.publicUnknown.map((u) => u.shop.id)).toEqual(['q1']);
    expect(admin.total).toBe(4);
    expect(planShopCleanup(priv, pub, txs, { isAdmin: false }).publicUnknown).toEqual([]);
  });
  it('merged keeper unions menu/details; applying the plan is idempotent, tx untouched', () => {
    const plan = planShopCleanup(priv, pub, txs, { isAdmin: true });
    const merged = buildMergedPrivateShop(plan.groups[0]);
    expect(merged.items?.map((i) => i.name)).toEqual(['A', 'B']);
    expect(merged.phones).toEqual(['09123']);
    expect(merged.township).toBe('တောင်ကြီး');
    const after = [merged, (priv as { id: string }[]).find((s) => s.id === 'p3')] as never[];
    expect(planShopCleanup(after, [], txs, { isAdmin: true }).total).toBe(0);
    expect(txs).toHaveLength(4); // transactions never in the plan's writes
  });
  it('suggestions never offer Unknown; UI is preview+confirm+backup, merge tool mounted', () => {
    expect(shopDatalistSuggestions([shop('u', 'Unknown 12'), shop('g', 'Golden')], [], ''))
      .toEqual([expect.objectContaining({ id: 'g' })]);
    const card = read('../../components/shops/ShopCleanupCard.tsx');
    expect(card).toContain('data-shop-cleanup-preview');
    expect(card).toContain('data-shop-cleanup-cancel');
    expect(card).toContain('SHOP_CLEANUP_BACKUP_KEY');
    expect(card).toContain('buildMergedPrivateShop(group)');
    const panel = read('../../components/AdminPanel.tsx');
    expect(panel).toContain('<ShopDuplicateMerge lang={lang} />');
    expect(panel).toContain("activeTab === 'shops'");
  });
});

import { isChristmasDay } from '../../components/ChristmasCellAccent';
describe('Christmas cell', () => {
  it('Dec 25 only, both calendars, absolute and pointer-free', () => {
    expect(isChristmasDay('2026-12-25')).toBe(true);
    expect(isChristmasDay('2027-12-25')).toBe(true);
    for (const d of ['2026-12-24', '2026-12-26', '2026-01-25', '']) expect(isChristmasDay(d)).toBe(false);
    for (const f of ['../../components/SmartCalendarCard.tsx', '../../components/PlannerCalendarView.tsx']) {
      expect(read(f)).toContain('<ChristmasCellAccent dateStr={slot.dateStr} />');
    }
    const a = read('../../components/ChristmasCellAccent.tsx');
    expect(a).toContain('pointer-events-none absolute inset-0');
    expect(a).not.toContain('overflow-x');
  });
});

describe('hero cat, PDF doll, running-balance label', () => {
  it('all present, default off unchanged', () => {
    expect(read('../../components/Dashboard.tsx')).toContain('data-hero-cat="true"');
    expect(read('../../components/StatementPrintView.tsx')).toContain('data-statement-doll="true"');
    const a = read('../../components/AnalyticsView.tsx');
    expect(a).toContain('လက်ကျန် အစဉ်လိုက်');
    expect(a).toContain('useState(false)');
    expect(a).not.toContain("hidden min-[1400px]:inline text-[11px]");
  });
});
