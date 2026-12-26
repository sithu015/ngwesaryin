import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  MONTH_THEMES,
  monthThemeForDate,
  monthThemeForMonth0,
  specialDayFor,
  type Rgba,
} from '../monthThemes';
import { shouldShowSnow } from '../seasonalTheme';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

describe('every month its own theme (v7.7.80)', () => {
  it('twelve months, twelve different themes, in order', () => {
    expect(MONTH_THEMES).toHaveLength(12);
    expect(MONTH_THEMES.map((t) => t.key)).toEqual([
      'winter', 'valentine', 'summer', 'thingyan', 'mango', 'rain-start',
      'rain-heavy', 'rain-green', 'transition', 'thadingyut', 'tazaungdaing', 'christmas',
    ]);
    expect(new Set(MONTH_THEMES.map((t) => t.motif)).size).toBe(12);
    expect(new Set(MONTH_THEMES.map((t) => t.washA.join(','))).size).toBe(12);
    MONTH_THEMES.forEach((t, i) => {
      expect(t.month).toBe(i + 1);
      expect(monthThemeForMonth0(i)).toBe(t);
      expect(monthThemeForDate(`2027-${String(i + 1).padStart(2, '0')}-15`)).toBe(t);
    });
  });
  it('June rain is lighter than July rain, in motif and wash', () => {
    expect(MONTH_THEMES[5].motif).toBe('rain-light');
    expect(MONTH_THEMES[6].motif).toBe('rain-heavy');
    expect(MONTH_THEMES[5].washA[3]).toBeLessThan(MONTH_THEMES[6].washA[3]);
  });
  it('washes stay translucent and the words stay readable', () => {
    const lum = (r: number, g: number, b: number) => {
      const f = (c: number) => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const over = (c: Rgba, bg: [number, number, number]): [number, number, number] =>
      [0, 1, 2].map((i) => c[i] * c[3] + bg[i] * (1 - c[3])) as [number, number, number];
    const contrast = (a: [number, number, number], b: [number, number, number]) => {
      const [hi, lo] = [lum(...a), lum(...b)].sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05);
    };
    for (const t of MONTH_THEMES) {
      for (const c of [t.washA, t.washB]) {
        expect(c[3]).toBeLessThanOrEqual(0.13);
        // slate-800 date number on the wash over a white cell
        expect(contrast(over(c, [255, 255, 255]), [30, 41, 59])).toBeGreaterThan(9);
        // amber-200 on the wash over a navy net cell
        expect(contrast(over(c, [30, 58, 95]), [253, 230, 138])).toBeGreaterThan(5.5);
      }
      for (const c of [t.headA, t.headB]) {
        // slate-600 weekday name on the header wash over slate-100
        expect(contrast(over(c, [241, 245, 249]), [71, 85, 105])).toBeGreaterThan(4.2);
      }
    }
  });
  it('special days are real dates, never invented', () => {
    expect(specialDayFor('2027-02-14')).toBe('valentine');
    expect(specialDayFor('2026-12-25')).toBe('christmas');
    expect(specialDayFor('2027-01-01')).toBe('new-year');
    expect(specialDayFor('2027-02-13')).toBeNull();
    // Thingyan core from the official lists; bridge days stay plain.
    expect(specialDayFor('2026-04-13')).toBe('thingyan');
    expect(specialDayFor('2026-04-16')).toBe('thingyan');
    expect(specialDayFor('2026-04-17')).toBe('myanmar-new-year');
    expect(specialDayFor('2026-04-11')).toBeNull();
    expect(specialDayFor('2027-04-14')).toBe('thingyan');
    // The lantern and balloon sit on the real full moon of the year
    // on screen (2026 and 2027 differ), never on a bridge day.
    expect(specialDayFor('2026-10-26')).toBe('thadingyut');
    expect(specialDayFor('2027-10-15')).toBe('thadingyut');
    expect(specialDayFor('2026-10-25')).toBeNull();
    expect(specialDayFor('2026-11-24')).toBe('tazaungdaing');
    expect(specialDayFor('2027-11-13')).toBe('tazaungdaing');
    expect(specialDayFor('2026-11-23')).toBeNull();
  });
  it('both calendars wear it, under the words, geometry untouched', () => {
    const smart = read('../../components/SmartCalendarCard.tsx');
    const planner = read('../../components/PlannerCalendarView.tsx');
    const cell = read('../../components/MonthThemeCell.tsx');
    expect(smart).toContain('<MonthThemeCell dateStr={slot.dateStr} variant="smart" />');
    expect(planner).toContain('<MonthThemeCell dateStr={slot.dateStr} variant="planner" />');
    // Under every word, never a tap target.
    expect(cell).toContain('pointer-events-none absolute inset-0 flex flex-col overflow-hidden'); // v7.7.83 backdrop behind the grid
    expect(smart).toContain('relative isolate text-left');
    expect(planner).toContain('relative isolate flex min-h-[68px]');
    // The red holiday bar and the Christmas cat still paint over it,
    // and Christmas Day gets no second motif.
    expect(smart.indexOf('MonthThemeCell dateStr')).toBeLessThan(smart.indexOf('data-calendar-holiday-bar'));
    expect(cell).toContain("if (!special || special === 'christmas') return null;"); // v7.7.83 clean cells, small marks only
    // Two toggle rows and the cell sizes are exactly as before.
    expect(smart.split('data-calendar-toggle-row').length - 1).toBe(1);
    expect(smart.split('data-calendar-astro-row').length - 1).toBe(1);
    expect(planner).toContain('min-h-[68px]');
    expect(planner).toContain('sm:min-h-[88px]');
    expect(cell).not.toContain('overflow-x');
  });
  it('the Santa hat sits on the cat head, not beside it', () => {
    const a = read('../../components/ChristmasCellAccent.tsx');
    expect(a).toContain('left-[7px] top-[-1px]'); // v7.7.83 small mark
    expect(a).toContain('sm:left-[8px]');
    expect(a).toContain("transformOrigin: '46% 86%'");
    expect(a).not.toContain('left-[14px]');
    // Cat and snowman stay, as one small mark (v7.7.83).
    expect(a).toContain('data-christmas-cat="true"');
    expect(a).toContain('data-christmas-snowman="true"');
    expect(a).toContain('h-[25px] w-[25px]'); // v7.7.83 small mark, not cell art
  });
});

describe('calm snow: behind the content, piled on the edges (v7.7.80, caps rebuilt v7.7.81)', () => {
  it('reduced motion and the off setting still mean no snow at all', () => {
    const xmas = new Date(2026, 11, 25, 12);
    expect(shouldShowSnow('auto', true, xmas)).toBe(false);
    expect(shouldShowSnow('off', false, xmas)).toBe(false);
    expect(shouldShowSnow('auto', false, xmas)).toBe(true);
  });
  it('the tree stays; the flake canvas is gone (v7.7.88 B)', () => {
    const c = read('../../components/SeasonalTheme.tsx');
    expect(c).not.toContain('<canvas');
    expect(c).not.toContain('flakeCountForWidth');
    expect(c).toContain('data-seasonal-tree="true"');
    expect(c).not.toContain('M30 6 L40 22');
  });
  it('backslash paths read the same files (Windows)', () => {
    const p = '..\\..\\components\\MonthThemeCell.tsx'.replace(/\\/g, '/');
    expect(read(p)).toContain('data-month-backdrop');
    const q = '..\\..\\components\\SeasonalTheme.tsx'.replace(/\\/g, '/');
    expect(read(q)).toContain('data-seasonal-header-snow');
  });
  it('version 7.7.86 / 495, releasedAt untouched, 3 bullets, no admin', () => {
    const v = JSON.parse(read('../../../public/version.json'));
    expect(v.version).toBe('v7.8.8');
    expect(v.buildNumber).toBe(517);
    expect(v.releasedAt).toBe('2026-12-21T08:30:00.000Z');
    expect(v.changesMy).toHaveLength(3);
    expect(v.changesEn).toHaveLength(3);
    expect(JSON.stringify(v).toLowerCase()).not.toContain('admin');
    expect(read('../../../public/sw.js')).toContain("const APP_VERSION = 'v7.8.8';");
    expect(JSON.parse(read('../../../package.json')).version).toBe('7.8.8');
  });
});
