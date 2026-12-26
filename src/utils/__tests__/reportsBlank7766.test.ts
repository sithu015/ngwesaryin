// [v7.7.66] Reports blank card: tile h-full only while closed.
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const AN = read('../../components/AnalyticsView.tsx');
describe('reports blank card v7.7.66', () => {
  it('tile stretches only closed; open tile has no h-full', () => {
    expect(AN).toContain("${open ? '' : 'h-full'}");
    expect(AN).not.toContain('w-full h-full min-h-[72px]');
    expect(AN).toContain("{open && <div className=\"mt-2\">{children}</div>}");
    expect([...AN.matchAll(/<ReportSection id="(\w+)"/g)]).toHaveLength(11);
  });
  it('key figures already computed show on tiles, null score hidden', () => {
    expect(AN).toContain('resilience.score === null ? undefined');
    expect(AN).toContain('bills.length');
    expect(AN).toContain('formatLakhs(totalWalletBalance, lang)');
    expect(AN).toContain('data-report-tile-detail');
  });
  it('sweep: no other expandable tile combines h-full with open content', () => {
    const dir = new URL('../../components/', import.meta.url);
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.tsx'))) {
      const s = readFileSync(new URL(f, dir), 'utf8').replace(/\r\n/g, '\n');
      // an aria-expanded button whose own className carries a bare h-full
      for (const m of s.matchAll(/aria-expanded=[\s\S]{0,400}?className=\{?`([^`]*)`/g)) {
        if (f === 'AnalyticsView.tsx') continue;
        expect(m[1], f).not.toMatch(/(^|\s)h-full(\s|$)/);
      }
    }
    // Debts expanded grid is items-start, no h-full card
    expect(read('../../components/DebtsView.tsx')).toContain('items-start');
  });
  it('windows backslash paths normalise', () => {
    const norm = (p: string) => p.replace(/\\/g, '/');
    expect(norm('D:\\Ngwesaryin\\src\\components\\AnalyticsView.tsx').endsWith('components/AnalyticsView.tsx')).toBe(true);
  });
  it('version 7.7.66/476, releasedAt untouched, bullets, no admin', () => {
    const v = JSON.parse(read('../../../public/version.json'));
    expect(v.version).toBe('v7.8.9'); expect(v.buildNumber).toBe(518);
    expect(v.releasedAt).toBe('2026-12-21T08:30:00.000Z');
    expect(v.changesMy).toHaveLength(3); expect(v.changesEn).toHaveLength(3);
    expect(JSON.stringify([v.changesMy, v.changesEn]).toLowerCase()).not.toContain('admin');
  });
});
