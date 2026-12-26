// [v7.7.62] PDF statement balance colours (user order 2026-12-19),
// balance cells ONLY — income/expense amount colours unchanged:
//   balance < 0          pale red background + red text
//   0..100,000 inclusive yellow background + red text
//   balance > 100,000    pale green background + green text
// The statement has no running-balance/opening/closing rows: the
// donut centre and the legend balance cell are its only balance
// cells, and one StatementPrintView serves print, preview and the
// shared file, so buildStatementHtml proves all three surfaces.
// Sources via new URL(..., import.meta.url): no path comparisons.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildStatementHtml } from '../statementShareFile';
import { buildStatementData } from '../statementData';
import type { Category, Transaction } from '../../types';

const CSS = readFileSync(new URL('../../index.css', import.meta.url), 'utf8');
const CATS = [
  { id: 'cat_salary', name: 'လစာ', nameEn: 'Salary', type: 'income' } as Category,
  { id: 'cat_food', name: 'အစားအသောက်', nameEn: 'Food', type: 'expense' } as Category,
];
const tx = (p: Partial<Transaction> & { id: string }): Transaction =>
  ({ type: 'expense', amount: 0, category: 'cat_food', walletId: 'w1', date: '2026-12-10', ...p }) as Transaction;
// Exact balance via one income and/or one expense row.
const bodyFor = (balance: number) => {
  const transactions = balance >= 0
    ? [tx({ id: 'i', type: 'income', amount: balance + 50000, category: 'cat_salary' }), tx({ id: 'e', amount: 50000 })]
    : [tx({ id: 'i', type: 'income', amount: 50000, category: 'cat_salary' }), tx({ id: 'e', amount: 50000 - balance })];
  const h = buildStatementHtml(
    buildStatementData({ transactions, categories: CATS, convertAmount: (_t, a) => a, start: '2026-12-01', end: '2026-12-31', lang: 'my' }),
    'my', 'Wallets', 'No filters',
  );
  return h.slice(h.indexOf('<body>'));
};

describe('PDF balance three colours, exact boundaries (v7.7.62)', () => {
  it.each([
    [-250000, 'stmt-balance-negative', '-250,000 MMK'],
    [-1, 'stmt-balance-negative', '-1 MMK'],
    [0, 'stmt-balance-low', '0 MMK'],
    [100000, 'stmt-balance-low', '100,000 MMK'],
    [100001, 'stmt-balance-high', '100,001 MMK'],
    [500000, 'stmt-balance-high', '500,000 MMK'],
  ])('balance %i -> %s in donut centre, centre background and legend cell', (balance, cls, text) => {
    const h = bodyFor(balance as number);
    expect(h).toContain(`class="stmt-donut-bg ${cls}"`);
    expect(h).toContain(`class="stmt-donut-balance ${cls}">${text}<`);
    expect(h).toContain(`class="stmt-num stmt-balance-cell ${cls}">${text}<`);
    for (const other of ['stmt-balance-negative', 'stmt-balance-low', 'stmt-balance-high']) {
      if (other !== cls) expect(h).not.toContain(other);
    }
  });
  it('income/expense amount colours are unchanged', () => {
    const h = bodyFor(-1);
    expect(h).toContain('class="stmt-num stmt-income">+50,000 MMK<');
    expect(h).toContain('class="stmt-num stmt-expense">−50,001 MMK<');
  });
  it('readable print colours, SVG text via fill, app CSS and shared file alike', () => {
    const file = buildStatementHtml(
      buildStatementData({ transactions: [], categories: CATS, convertAmount: (_t, a) => a, start: null, end: null, lang: 'my' }),
      'my', 'Wallets', 'No filters',
    );
    for (const src of [CSS, file]) {
      expect(src).toContain('.stmt .stmt-balance-negative {\n  background: #fee2e2;\n  color: #be123c;\n  fill: #fee2e2;\n}');
      expect(src).toContain('.stmt .stmt-balance-low {\n  background: #fef08a;\n  color: #be123c;\n  fill: #fef08a;\n}');
      expect(src).toContain('.stmt .stmt-balance-high {\n  background: #dcfce7;\n  color: #047857;\n  fill: #dcfce7;\n}');
      expect(src).toContain('.stmt .stmt-donut-balance.stmt-balance-high {\n  fill: #047857;\n}');
      expect(src).toContain('print-color-adjust: exact;');
    }
  });
  it('version 7.7.62/471, releasedAt untouched, 3 bullets, no admin wording', () => {
    const v = JSON.parse(readFileSync(new URL('../../../public/version.json', import.meta.url), 'utf8'));
    expect(v.version).toBe('v7.8.9'); expect(v.buildNumber).toBe(518);
    expect(v.releasedAt).toBe('2026-12-21T08:30:00.000Z');
    expect(v.changesMy).toHaveLength(3); expect(v.changesEn).toHaveLength(3);
    expect(JSON.stringify([v.changesMy, v.changesEn]).toLowerCase()).not.toContain('admin');
  });
});
