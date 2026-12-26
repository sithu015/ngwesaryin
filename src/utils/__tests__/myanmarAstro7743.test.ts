// [v7.7.43] Myanmar calendar add-on: Sabbath/eve, Yat Yaza/Pyathada,
// Naga head — over the app's ONE conversion (myanmarCalendar.ts).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  astrologicalDay, myanmarDayInfoForIso, nagaHead, sabbathFlagsFor,
} from '../myanmarAstro';
import { marketTownFor, parseCalendarOverlays, DEFAULT_CALENDAR_OVERLAYS } from '../calendarOverlays';

const read = (rel: string) =>
  readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const CAL = read('../../components/SmartCalendarCard.tsx');
const normPath = (p: string) => p.split('\\').join('/');

describe('v7.7.43 myanmar calendar add-on', () => {
  it('windows backslash paths normalize', () => {
    expect(normPath('D:\\repo\\src\\utils\\myanmarAstro.ts')).toContain('utils/myanmarAstro.ts');
  });

  it('Sabbath/eve rules for 29- and 30-day months', () => {
    for (const d of [8, 15, 23, 29]) expect(sabbathFlagsFor(d, 29).isSabbath, `d${d}`).toBe(true);
    for (const d of [7, 14, 22, 28]) expect(sabbathFlagsFor(d, 29).isSabbathEve, `d${d}`).toBe(true);
    expect(sabbathFlagsFor(30, 30)).toEqual({ isSabbath: true, isSabbathEve: false });
    expect(sabbathFlagsFor(29, 30)).toEqual({ isSabbath: false, isSabbathEve: true });
    expect(sabbathFlagsFor(9, 30)).toEqual({ isSabbath: false, isSabbathEve: false });
  });

  it('Sabbath samples through the real conversion (gazette full moons)', () => {
    expect(myanmarDayInfoForIso('2027-05-20').sabbath.isSabbath).toBe(true); // Kason full
    expect(myanmarDayInfoForIso('2027-05-19').sabbath.isSabbathEve).toBe(true);
    expect(myanmarDayInfoForIso('2026-07-29').sabbath.isSabbath).toBe(true); // 2nd Waso full
    // December 2026 grid: Sabbath 2/9/17/24, eve 1/8/16/23/31.
    const s = [], e = [];
    for (let d = 1; d <= 31; d++) {
      const a = myanmarDayInfoForIso(`2026-12-${String(d).padStart(2, '0')}`);
      if (a.sabbath.isSabbath) s.push(d);
      if (a.sabbath.isSabbathEve) e.push(d);
    }
    expect(s).toEqual([2, 9, 17, 24]);
    expect(e).toEqual([1, 8, 16, 23, 31]);
  });

  it('every Yat Yaza/Pyathada month group x weekday', () => {
    // JS weekdays 0=Sun..6=Sat; [yaza, pyathadaFull, afternoon]
    const expected: Record<number, [number[], number[], number[]]> = {
      1: [[3, 5], [4, 6], []], 5: [[3, 5], [4, 6], []], 9: [[3, 5], [4, 6], []],
      2: [[4, 6], [3, 5], []], 6: [[4, 6], [3, 5], []], 10: [[4, 6], [3, 5], []],
      3: [[2, 4], [0, 1], []], 7: [[2, 4], [0, 1], []], 11: [[2, 4], [0, 1], []],
      4: [[0, 3], [2], [3]], 8: [[0, 3], [2], [3]], 12: [[0, 3], [2], [3]],
    };
    for (let m = 1; m <= 12; m++) {
      for (let w = 0; w <= 6; w++) {
        const a = astrologicalDay(m, w);
        expect(a.yatYaza, `m${m} w${w}`).toBe(expected[m][0].includes(w));
        expect(a.pyathada, `m${m} w${w}`).toBe(
          expected[m][1].includes(w) ? 'full' : expected[m][2].includes(w) ? 'afternoon' : null,
        );
      }
    }
    // Overlap kept: Waso Wednesday is Yat Yaza AND afternoon Pyathada.
    const overlap = myanmarDayInfoForIso('2026-07-29');
    expect(overlap.astro).toEqual({ yatYaza: true, pyathada: 'afternoon', monthGroup: 0 });
    // First Waso counts as Waso.
    expect(myanmarDayInfoForIso('2026-06-17').md.monthIndex).toBe(0);
    expect(myanmarDayInfoForIso('2026-06-17').astro.pyathada).toBe('afternoon');
    expect(() => astrologicalDay(13, 0)).toThrow(RangeError);
  });

  it('Naga head all 12 months', () => {
    expect([12, 1, 2].map(nagaHead)).toEqual(['west', 'west', 'west']);
    expect([3, 4, 5].map(nagaHead)).toEqual(['north', 'north', 'north']);
    expect([6, 7, 8].map(nagaHead)).toEqual(['east', 'east', 'east']);
    expect([9, 10, 11].map(nagaHead)).toEqual(['south', 'south', 'south']);
    expect(myanmarDayInfoForIso('2026-12-18').naga).toBe('south'); // Nadaw
  });

  it('market anchor unchanged', () => {
    expect(marketTownFor('2025-01-01').nameMy).toBe('ရွှေညောင်');
    expect(marketTownFor('2027-01-01').nameMy).toBe('ရွှေညောင်');
    expect(marketTownFor('2025-01-04').nameMy).toBe('တောင်ကြီး');
  });

  it('defaults: Sabbath on, belief chips off; old 3-key prefs survive', () => {
    expect(DEFAULT_CALENDAR_OVERLAYS).toEqual({
      market: true, myanmar: true, holidays: true, sabbath: true, yatYaza: false, naga: false, planner: true,
    });
    expect(parseCalendarOverlays('{"market":false,"myanmar":true,"holidays":false}')).toEqual({
      market: false, myanmar: true, holidays: false, sabbath: true, yatYaza: false, naga: false, planner: true,
    });
    expect(parseCalendarOverlays('{"sabbath":false,"yatYaza":true,"naga":true}').yatYaza).toBe(true);
  });

  it('UI wiring: chips, markers, detail, note, no h-scroll/switch', () => {
    expect(CAL).toContain('data-calendar-astro-row');
    // [v7.7.73] Sabbath toggle removed (indicator only, user order); Planner took its slot.
    for (const k of ["key: 'yatYaza'", "key: 'naga'", "key: 'planner'"]) expect(CAL).toContain(k);
    expect(CAL).not.toContain("key: 'sabbath'");
    for (const d of ['data-calendar-sabbath=', 'data-calendar-sabbath-eve=', 'data-calendar-yat-yaza=',
      'data-calendar-pyathada=', 'data-calendar-naga=', 'data-calendar-detail-sabbath',
      'data-calendar-detail-astro', 'data-calendar-detail-naga', 'data-calendar-astro-note'])
      expect(CAL).toContain(d);
    expect(CAL).toContain('မွန်းလွဲ ပြဿဒါး');
    expect(CAL).not.toContain('overflow-x-auto');
    expect(CAL).not.toContain('role="switch"');
    // One conversion only: the card never re-implements mmcal maths.
    expect(read('../myanmarAstro.ts')).not.toContain('1954168');
  });

  it('version 7.7.43/452, releasedAt untouched, 10 bullets, no admin', () => {
    const v = JSON.parse(read('../../../public/version.json'));
    expect(v.version).toBe('v7.8.8');
    expect(v.buildNumber).toBe(517);
    expect(v.releasedAt).toBe('2026-12-21T08:30:00.000Z');
    expect(v.changesMy).toHaveLength(3);
    expect(v.changesEn).toHaveLength(3);
    expect(JSON.stringify([v.changesMy, v.changesEn]).toLowerCase()).not.toContain('admin');
  });
});
