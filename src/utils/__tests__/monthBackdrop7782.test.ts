// [v7.7.82, contract kept by v7.7.85] Whole-calendar month theme:
// the theme lives on the WHOLE calendar, never in every cell.
// Ordinary cells are completely clean, a real special day carries
// only a small mark, and the theme is automatic by displayed
// month. v7.7.85 replaced the colour gradient and the single
// corner mascot with real shading art and the luck-creature group
// (calendarArt7785.test.ts); everything pinned here still holds.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { MONTH_THEMES, monthFallbackCss, monthThemeForMonth0, specialDayFor } from '../monthThemes';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const cell = () => read('../../components/MonthThemeCell.tsx');
const smart = () => read('../../components/SmartCalendarCard.tsx');
const planner = () => read('../../components/PlannerCalendarView.tsx');

describe('whole-calendar theme, clean cells (v7.7.82 contract)', () => {
  it('ordinary cells render nothing; only a real special day gets a small mark', () => {
    const c = cell();
    expect(c).toContain("if (!special || special === 'christmas') return null;");
    expect(c).toContain('h-[21px] w-[21px]');
    expect(c).not.toContain('monthWashCss');
    expect(c).not.toContain('data-month-theme-cell');
    expect(c).not.toContain('data-month-accessory');
    for (let d = 1; d <= 31; d++) {
      expect(specialDayFor(`2027-07-${String(d).padStart(2, '0')}`)).toBeNull();
    }
  });

  it('exactly one backdrop and one vignette per calendar (v7.7.86 whole card + bottom row)', () => {
    for (const src of [smart(), planner()]) {
      expect(src.split('<MonthThemeBackdrop theme={monthTheme} />').length - 1).toBe(1);
      expect(src.split('<MonthThemeVignette theme={monthTheme}').length - 1).toBe(1);
      expect(src.indexOf('<MonthThemeBackdrop')).toBeLessThan(src.indexOf('grid-cols-7 gap-[3px]'));
      expect(src.indexOf('<MonthThemeVignette')).toBeGreaterThan(src.indexOf('grid-cols-7 gap-[3px]'));
      expect(src).not.toContain('gap-px bg-slate-200');
      expect(src).toContain('month-cal-cell');
      expect(src).toContain('month-cal-plain bg-white');
      expect(src).toContain('month-cal-selected');
    }
    expect(planner()).toContain('month-cal-muted');
    expect(smart()).toContain('month-cal-blank');
    const c = cell();
    expect(c).toContain('pointer-events-none absolute inset-0 flex flex-col overflow-hidden');
    expect(c).toContain('aria-hidden');
    expect(smart()).toContain('month-cal-green bg-emerald-50');
    expect(smart()).toContain('month-cal-red bg-rose-50');
    expect(smart()).toContain("bg-[#1E3A5F]");
  });

  it('theme is automatic by displayed month; twelve different months', () => {
    expect(smart()).toContain('monthThemeForMonth0(month)');
    expect(planner()).toContain('monthThemeForMonth0(cursor.month0)');
    expect(smart() + planner() + cell()).not.toContain('themePicker');
    expect([monthThemeForMonth0(11).key, monthThemeForMonth0(0).key, monthThemeForMonth0(3).key])
      .toEqual(['christmas', 'winter', 'thingyan']);
    expect(new Set(MONTH_THEMES.map((t) => monthFallbackCss(t))).size).toBe(12);
    expect(new Set(MONTH_THEMES.map((t) => t.key)).size).toBe(12);
  });

  it('special marks are by actual date, small, and Christmas is a small mark too', () => {
    expect(specialDayFor('2026-12-25')).toBe('christmas');
    expect(specialDayFor('2027-02-14')).toBe('valentine');
    expect(specialDayFor('2027-01-01')).toBe('new-year');
    expect(specialDayFor('2027-04-14')).toBe('thingyan');
    expect(specialDayFor('2027-10-15')).toBe('thadingyut');
    expect(specialDayFor('2027-11-13')).toBe('tazaungdaing');
    const a = read('../../components/ChristmasCellAccent.tsx');
    expect(a).toContain('h-[27px] w-[34px]');
    expect(a).toContain('data-christmas-cat="true"');
  });

  it('geometry, markers and snow untouched; no horizontal scroll', () => {
    const s = smart();
    expect(s.split('data-calendar-toggle-row').length - 1).toBe(1);
    expect(s.split('data-calendar-astro-row').length - 1).toBe(1);
    expect(s).toContain("const calendarCellSizeClass = 'min-h-[60px] @[400px]:min-h-[72px] @[560px]:min-h-[88px]';");
    for (const mark of ['data-calendar-holiday-bar', 'data-calendar-sabbath', 'data-calendar-yat-yaza',
      'data-planner-marker', 'data-calendar-market-pill', 'data-naga-arrow', 'data-calendar-myanmar-day']) {
      expect(s, mark).toContain(mark);
    }
    expect(planner()).toContain('min-h-[68px]');
    expect(planner()).toContain('sm:min-h-[88px]');
    expect(planner()).toContain('data-planner-calendar-holiday-bar');
    expect(planner()).toContain('data-planner-calendar-plan');
    expect(cell()).not.toContain('overflow-x');
    expect(cell()).not.toContain('snowCaps');
    // Static DOM images only: no canvas, no scroll measurement.
    for (const bad of ['<canvas', 'getBoundingClientRect', 'requestAnimationFrame', 'scrollY']) {
      expect(cell(), bad).not.toContain(bad);
    }
  });

  it('backslash paths read the same files (Windows)', () => {
    const p = '..\\..\\components\\MonthThemeCell.tsx'.replace(/\\/g, '/');
    expect(read(p)).toContain('data-month-backdrop');
    const q = '..\\..\\index.css'.replace(/\\/g, '/');
    expect(read(q)).toContain('.month-cal-plain');
  });

  it('version 7.7.86 / 495, releasedAt untouched, 3 bullets, no admin or server', () => {
    const v = JSON.parse(read('../../../public/version.json'));
    expect(v.version).toBe('v7.8.9');
    expect(v.buildNumber).toBe(518);
    expect(v.releasedAt).toBe('2026-12-21T08:30:00.000Z');
    expect(v.changesMy).toHaveLength(3);
    expect(v.changesEn).toHaveLength(3);
    expect(JSON.stringify(v).toLowerCase()).not.toContain('admin');
    expect(JSON.stringify(v).toLowerCase()).not.toContain('server');
    expect(read('../../../public/sw.js')).toContain("const APP_VERSION = 'v7.8.9';");
    expect(JSON.parse(read('../../../package.json')).version).toBe('7.8.9');
  });
});
