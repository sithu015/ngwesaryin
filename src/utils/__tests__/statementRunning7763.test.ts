// [v7.7.63] Optional PDF running-balance column (user order,
// default OFF). Same inclusion rules as the statement totals:
// caller-scoped wallets/filters, transfers and reconcile lines
// excluded, same converter. Opening = included records before the
// period start; closing = opening + period net. Toggle ON prints
// one chronological table; OFF is the previous grouped statement.
// Sources via new URL(..., import.meta.url): no path comparisons.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildStatementHtml } from '../statementShareFile';
import { buildStatementData } from '../statementData';
import type { Category, Transaction } from '../../types';

const CATS = [
  { id: 'cat_salary', name: 'လစာ', nameEn: 'Salary', type: 'income' } as Category,
  { id: 'cat_food', name: 'အစားအသောက်', nameEn: 'Food', type: 'expense' } as Category,
  { id: 'cat_reconcile', name: 'စာရင်းညှိချက်', nameEn: 'Reconcile', type: 'expense' } as Category,
];
const tx = (p: Partial<Transaction> & { id: string }): Transaction =>
  ({ type: 'expense', amount: 0, category: 'cat_food', walletId: 'w1', date: '2026-12-10', note: p.id, ...p }) as Transaction;
const build = (transactions: Transaction[], on = true, start: string | null = '2026-12-01', end: string | null = '2026-12-31', convertAmount = (_t: Transaction, a: number) => a) =>
  buildStatementData({ transactions, categories: CATS, convertAmount, start, end, lang: 'en', showRunningBalance: on });
const body = (d: ReturnType<typeof build>) => {
  const h = buildStatementHtml(d, 'en', 'Wallets', 'No filters applied');
  return h.slice(h.indexOf('<body>'));
};

// Opening 250,000 (Nov +300,000 -50,000), then 50,000 / -30,000 /
// 470,000 / 450,000; period net +200,000.
const SAMPLE = [
  tx({ id: 'dec2', amount: 80000, date: '2026-12-08' }),
  tx({ id: 'novIn', type: 'income', amount: 300000, category: 'cat_salary', date: '2026-11-05' }),
  tx({ id: 'novOut', amount: 50000, date: '2026-11-20' }),
  tx({ id: 'dec1', amount: 200000, date: '2026-12-03' }),
  tx({ id: 'dec3', type: 'income', amount: 500000, category: 'cat_salary', date: '2026-12-15' }),
  tx({ id: 'dec4', amount: 20000, date: '2026-12-20' }),
  tx({ id: 'jan', type: 'income', amount: 999999, category: 'cat_salary', date: '2027-01-05' }),
];

describe('running balance arithmetic (v7.7.63)', () => {
  it('opening, each running row chronologically, closing = opening + period net', () => {
    const d = build(SAMPLE);
    expect(d.running).toEqual({ opening: 250000, closing: 450000 });
    expect(d.balance).toBe(200000); // period net only, not closing
    expect(d.running!.opening + d.balance).toBe(d.running!.closing);
    expect(d.details.map((r) => [r.id, r.runningBalance])).toEqual([
      ['dec1', 50000], ['dec2', -30000], ['dec3', 470000], ['dec4', 450000],
    ]);
  });
  it('exact colour boundaries -1 / 0 / 100,000 / 100,001 on running cells', () => {
    const d = build([
      tx({ id: 'a', amount: 1, date: '2026-12-01' }),
      tx({ id: 'b', type: 'income', amount: 1, category: 'cat_salary', date: '2026-12-02' }),
      tx({ id: 'c', type: 'income', amount: 100000, category: 'cat_salary', date: '2026-12-03' }),
      tx({ id: 'e', type: 'income', amount: 1, category: 'cat_salary', date: '2026-12-04' }),
    ]);
    expect(d.details.map((r) => r.runningBalance)).toEqual([-1, 0, 100000, 100001]);
    const h = body(d);
    expect(h).toContain('stmt-balance-cell stmt-balance-negative">-1 MMK<');
    expect(h).toContain('stmt-balance-cell stmt-balance-low">0 MMK<');
    expect(h).toContain('stmt-balance-cell stmt-balance-low">100,000 MMK<');
    expect(h).toContain('stmt-balance-cell stmt-balance-high">100,001 MMK<');
  });
  it('no prior history = opening 0; empty period keeps opening = closing; all-time opening 0', () => {
    expect(build([tx({ id: 'x', amount: 5000 })]).running).toEqual({ opening: 0, closing: -5000 });
    const empty = build(SAMPLE, true, '2026-12-21', '2026-12-31');
    expect(empty.details).toHaveLength(0);
    expect(empty.running).toEqual({ opening: 450000, closing: 450000 });
    expect(body(empty)).toContain('Opening balance');
    expect(body(empty)).toContain('Closing balance');
    expect(build(SAMPLE, true, null, null).running!.opening).toBe(0);
  });
  it('transfers and reconcile never move it, single wallet or all wallets; split counts once whole', () => {
    const all = [
      ...SAMPLE,
      tx({ id: 'tfOut', amount: 100000, category: 'cat_transfer', isTransfer: true, date: '2026-12-05', walletId: 'w1' } as Partial<Transaction> & { id: string }),
      tx({ id: 'tfIn', type: 'income', amount: 100000, category: 'cat_transfer', isTransfer: true, date: '2026-12-05', walletId: 'w2' } as Partial<Transaction> & { id: string }),
      tx({ id: 'rec', amount: 77777, category: 'cat_reconcile', date: '2026-12-06' }),
      tx({ id: 'recPrior', type: 'income', amount: 55555, category: 'cat_reconcile', date: '2026-11-06' }),
      tx({ id: 'w2in', type: 'income', amount: 10000, category: 'cat_salary', date: '2026-12-22', walletId: 'w2' }),
    ];
    // All wallets: transfer pair adds nothing, reconcile nothing.
    expect(build(all).running).toEqual({ opening: 250000, closing: 460000 });
    // Single wallet (the caller scopes before buildStatementData,
    // exactly as AnalyticsView does): transfer-out leg excluded
    // the same way the totals exclude it, w2 income absent.
    expect(build(all.filter((t) => t.walletId === 'w1')).running).toEqual({ opening: 250000, closing: 450000 });
    const split = build([tx({ id: 'sp', amount: 30000, splits: [
      { categoryId: 'cat_food', amount: 10000 }, { categoryId: 'cat_food', amount: 20000 },
    ] } as Partial<Transaction> & { id: string })]);
    expect(split.details).toHaveLength(1);
    expect(split.running).toEqual({ opening: 0, closing: -30000 });
  });
  it('same currency converter for opening and rows; dateless bounded records excluded', () => {
    const d = build([
      tx({ id: 'p', type: 'income', amount: 100, category: 'cat_salary', date: '2026-11-01', walletId: 'w2' }),
      tx({ id: 'q', amount: 10, date: '2026-12-02', walletId: 'w2' }),
      tx({ id: 'nodate', type: 'income', amount: 999, category: 'cat_salary', date: '' }),
    ], true, '2026-12-01', '2026-12-31', (t, a) => (t.walletId === 'w2' ? a * 2000 : a));
    expect(d.running).toEqual({ opening: 200000, closing: 180000 });
  });
  it('toggle OFF: no running fields, no column, no extra rows, grouped tables back', () => {
    const d = build(SAMPLE, false);
    expect(d.running).toBeUndefined();
    expect(d.details.every((r) => r.runningBalance === undefined)).toBe(true);
    const h = body(d);
    expect(h).not.toContain('stmt-table-running');
    expect(h).not.toContain('Opening balance');
    expect(h).not.toContain('Closing balance');
    expect(h).not.toContain('Period net');
    expect(h).toContain('Income total');
    expect(h).toContain('Expense total');
  });
  it('toggle ON labels: donut is period net, table opening/closing, colours, date order', () => {
    const h = body(build(SAMPLE));
    expect(h).toContain('Period net');
    expect(h).toContain('stmt-table stmt-table-running');
    expect(h.indexOf('Opening balance')).toBeLessThan(h.indexOf('dec1'));
    expect(h.indexOf('dec1')).toBeLessThan(h.indexOf('dec2'));
    expect(h.indexOf('dec4')).toBeLessThan(h.indexOf('Closing balance'));
    expect(h).toContain('stmt-balance-cell stmt-balance-high">250,000 MMK<');
    expect(h).toContain('stmt-balance-cell stmt-balance-low">50,000 MMK<');
    expect(h).toContain('stmt-balance-cell stmt-balance-negative">-30,000 MMK<');
    expect(h).toContain('stmt-balance-cell stmt-balance-high">450,000 MMK<');
    expect(h).not.toContain('Income total');
  });
  it('wiring: default off, one switch in the Statement card, scoped+filtered list', () => {
    const src = readFileSync(new URL('../../components/AnalyticsView.tsx', import.meta.url), 'utf8');
    expect(src).toContain('useState(false)');
    expect(src).toContain('data-statement-running-balance="true"');
    expect(src).toContain('showRunningBalance: statementRunningBalance');
    expect(src).toContain('transactions: filteredForStatement');
    expect(src).toContain("pick('လက်ကျန် ကော်လံ ပြမည်', 'Show running balance', lang)");
  });
  it('running table CSS in app and shared file; version 7.7.63/472', () => {
    const css = readFileSync(new URL('../../index.css', import.meta.url), 'utf8');
    const file = buildStatementHtml(build(SAMPLE), 'en', 'W', 'No filters applied');
    for (const src of [css, file]) {
      expect(src).toContain('.stmt .stmt-table-running {');
      expect(src).toContain('overflow-wrap: anywhere;');
    }
    const v = JSON.parse(readFileSync(new URL('../../../public/version.json', import.meta.url), 'utf8'));
    expect(v.version).toBe('v7.8.9'); expect(v.buildNumber).toBe(518);
    expect(v.releasedAt).toBe('2026-12-21T08:30:00.000Z');
    expect(v.changesMy).toHaveLength(3); expect(v.changesEn).toHaveLength(3);
    expect(JSON.stringify([v.changesMy, v.changesEn]).toLowerCase()).not.toContain('admin');
  });
});
