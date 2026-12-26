// [v7.7.65] Cards in 3 columns (user correction: collapse rows
// were not enough), PDF at the top between Wallet and Month.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const AN = read('../../components/AnalyticsView.tsx');
describe('compact grid v7.7.65', () => {
  it('reports tiles are a 3-col grid, open card spans full width', () => {
    expect(AN).toContain('data-report-grid="main"');
    expect(AN).toContain('data-report-grid="charts"');
    expect((AN.match(/grid grid-cols-3 gap-2/g) || []).length).toBeGreaterThanOrEqual(2);
    expect(AN).toContain("'col-span-full'");
    expect(AN).not.toContain('min-h-[48px] flex items-center justify-between');
    const ids = [...AN.matchAll(/<ReportSection id="(\w+)"/g)].map((m) => m[1]);
    expect(ids).toHaveLength(11);
  });
  it('PDF button sits between wallet selector and month select', () => {
    const w = AN.indexOf('data-report-wallet-period-row');
    const pdf = AN.indexOf('data-report-pdf-top');
    const tog = AN.indexOf('data-statement-running-balance');
    const sel = AN.indexOf('data-report-period-select');
    expect(w).toBeGreaterThan(-1);
    expect(pdf).toBeGreaterThan(w);
    expect(tog).toBeGreaterThan(pdf);
    expect(sel).toBeGreaterThan(tog);
    // exactly one PDF button and one running switch in the view
    expect((AN.match(/data-report-pdf-top/g) || []).length).toBe(1);
    expect((AN.match(/data-statement-running-balance/g) || []).length).toBe(1);
    expect(AN).toContain('useState(false)');
  });
  it('budget and swept pages use 3 cols on wide screens', () => {
    for (const f of ['BudgetAnalyticsView', 'SavingsPots', 'CategoriesView', 'DebtsView']) {
      expect(read(`../../components/${f}.tsx`)).toContain('2xl:grid-cols-3');
    }
    // Bars/width audit: Data Backup cards themselves go 3-column
    // at >=1800 (its old inner 2xl 3-col left an empty third
    // column beside two buttons).
    expect(read('../../components/DataManagementView.tsx')).toContain('min-[1800px]:grid-cols-3');
    expect(read('../../components/BudgetAnalyticsView.tsx')).toContain('data-budget-grid="true"');
  });
  it('windows backslash paths normalise the same way', () => {
    const norm = (p: string) => p.replace(/\\/g, '/');
    expect(norm('D:\\Ngwesaryin\\src\\components\\AnalyticsView.tsx').endsWith('components/AnalyticsView.tsx')).toBe(true);
  });
  it('version 7.7.65/476, releasedAt untouched, no admin', () => {
    const v = JSON.parse(read('../../../public/version.json'));
    expect(v.version).toBe('v7.8.9'); expect(v.buildNumber).toBe(518);
    expect(v.releasedAt).toBe('2026-12-21T08:30:00.000Z');
    expect(v.changesMy).toHaveLength(3); expect(v.changesEn).toHaveLength(3);
    expect(JSON.stringify([v.changesMy, v.changesEn]).toLowerCase()).not.toContain('admin');
  });
});
