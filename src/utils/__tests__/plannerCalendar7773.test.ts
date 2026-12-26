// [v7.7.73] Planner calendar (Google Calendar style) + plans on
// the Smart Calendar. User orders 2026-12-20, all one version:
// month view in both Planner places with Calendar | List; plans
// visible in the Smart Calendar behind an on/off chip (default
// ON) in the EXISTING second toggle row (top stays two rows);
// ဥပုသ် indicator only, small under the grid like လပြည့်/လကွယ်;
// public holiday a red bar, never a dot; an original naga head
// picture facing its direction; ယနေ့ အစီအစဉ်များ between the
// selected-day records and the Journal card, only when plans
// exist and the chip is on.
// Windows: source reads normalise CRLF; path comparisons
// normalise separators first (backslash case below).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  plannerCellPlans,
  plannerCursorFor,
  plannerIsoDate,
  plannerMonthGrid,
  plansByDate,
  shiftPlannerMonth,
} from '../plannerCalendar';
import { parseCalendarOverlays, DEFAULT_CALENDAR_OVERLAYS, holidayOn } from '../calendarOverlays';
import { myanmarDayInfoForIso } from '../myanmarAstro';
import { buildPlanText } from '../journalInsights';
import type { JournalEntry } from '../../types';

const read = (rel: string) =>
  readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const CAL = read('../../components/SmartCalendarCard.tsx');
const PCAL = read('../../components/PlannerCalendarView.tsx');
const SHEET = read('../../components/PlannerSheetModal.tsx');
const JOURNAL = read('../../components/JournalView.tsx');
const DASH = read('../../components/Dashboard.tsx');
const NAGA = read('../../components/NagaHeadIcon.tsx');

const entry = (id: string, date: string, text: string, createdAt = 1): JournalEntry => ({
  id, userId: 'guest', date, text, createdAt, updatedAt: createdAt, revision: 1,
});
const plan = (id: string, date: string, title: string, meta?: Parameters<typeof buildPlanText>[3], done = false, createdAt = 1) =>
  entry(id, date, buildPlanText(title, '', done, meta), createdAt);

describe('planner month grid', () => {
  it('whole Sunday-start weeks with muted adjacent days (Dec 2026)', () => {
    const grid = plannerMonthGrid(2026, 11);
    expect(grid.length % 7).toBe(0);
    // 1 Dec 2026 is a Tuesday: the grid opens Sun 29 Nov.
    expect(grid[0]).toEqual({ dateStr: '2026-11-29', dayNum: 29, inMonth: false });
    expect(grid[2]).toEqual({ dateStr: '2026-12-01', dayNum: 1, inMonth: true });
    expect(grid.filter((d) => d.inMonth)).toHaveLength(31);
    expect(grid[grid.length - 1].dateStr).toBe('2027-01-02');
    // Every cell a real, consecutive date.
    for (let i = 1; i < grid.length; i++) {
      const a = Date.parse(grid[i - 1].dateStr + 'T00:00:00Z');
      expect(Date.parse(grid[i].dateStr + 'T00:00:00Z') - a).toBe(86400000);
    }
  });
  it('February, leap years and year boundaries', () => {
    expect(plannerMonthGrid(2027, 1).filter((d) => d.inMonth)).toHaveLength(28);
    expect(plannerMonthGrid(2028, 1).filter((d) => d.inMonth)).toHaveLength(29);
    expect(plannerIsoDate(2026, 11, 32)).toBe('2027-01-01');
    expect(plannerIsoDate(2026, 0, 0)).toBe('2025-12-31');
    expect(shiftPlannerMonth({ year: 2026, month0: 11 }, 1)).toEqual({ year: 2027, month0: 0 });
    expect(shiftPlannerMonth({ year: 2026, month0: 0 }, -1)).toEqual({ year: 2025, month0: 11 });
    expect(plannerCursorFor('2026-12-25', '2026-12-20')).toEqual({ year: 2026, month0: 11 });
    expect(plannerCursorFor('', '2026-12-20')).toEqual({ year: 2026, month0: 11 });
  });
});

describe('plans by date', () => {
  const entries = [
    entry('n1', '2026-12-25', 'a note, not a plan'),
    plan('p-low', '2026-12-25', 'Low', { priority: 'low', repeat: null, reminderTime: null, anchorDay: null }, false, 2),
    plan('p-high', '2026-12-25', 'High', { priority: 'high', repeat: 'weekly', reminderTime: '09:00', anchorDay: null }, false, 3),
    plan('p-done', '2026-12-25', 'Done', null, true, 1),
    plan('p-other', '2026-12-26', 'Other day'),
  ];
  it('notes excluded; open high first, done last', () => {
    const map = plansByDate(entries);
    expect(map.get('2026-12-25')?.map((e) => e.id)).toEqual(['p-high', 'p-low', 'p-done']);
    expect(map.get('2026-12-26')?.map((e) => e.id)).toEqual(['p-other']);
    expect([...map.values()].flat().some((e) => e.id === 'n1')).toBe(false);
  });
  it('crowded cell: shown titles plus the +N remainder', () => {
    const many = Array.from({ length: 6 }, (_, i) => plan('p' + i, '2026-12-25', 'T' + i, null, false, i));
    expect(plannerCellPlans(many, 3).shown).toHaveLength(3);
    expect(plannerCellPlans(many, 3).more).toBe(3);
    expect(plannerCellPlans(many.slice(0, 2), 3).more).toBe(0);
  });
});

describe('Smart Calendar plans, toggle, two top rows', () => {
  it('planner overlay defaults ON; old prefs survive; off persists', () => {
    expect(DEFAULT_CALENDAR_OVERLAYS.planner).toBe(true);
    expect(parseCalendarOverlays('{"market":false}').planner).toBe(true);
    expect(parseCalendarOverlays('{"planner":false}').planner).toBe(false);
    // The stored sabbath key still parses (ignored, not broken).
    expect(parseCalendarOverlays('{"sabbath":false}').sabbath).toBe(false);
  });
  it('exactly two toggle rows; planner chip in the second; no Sabbath toggle', () => {
    expect(CAL.split('data-calendar-toggle-row').length - 1).toBe(1);
    expect(CAL.split('data-calendar-astro-row').length - 1).toBe(1);
    expect(CAL).not.toContain("key: 'sabbath'");
    const astro = CAL.slice(CAL.indexOf('data-calendar-astro-row'));
    expect(astro.indexOf("key: 'planner'")).toBeGreaterThan(0);
    expect(astro.indexOf("key: 'planner'")).toBeLessThan(astro.indexOf('</div>'));
  });
  it('plans counted apart from notes, marker + detail + PIN guard', () => {
    expect(CAL).toContain('journalCountByDate(journalEntries.filter((e) => !isPlanEntry(e)))');
    expect(CAL).toContain('data-planner-marker={slot.dateStr}');
    expect(CAL).toContain('data-calendar-detail-plans="true"');
    expect(CAL).toContain('data-calendar-detail-plans-locked="true"');
    expect(CAL).toContain('const showPlans = journalEnabled && overlays.planner;');
  });
  it('Sabbath indicator always, small legend under the grid', () => {
    expect(CAL).toContain('data-calendar-legend="true"');
    expect(CAL).toContain('data-calendar-legend-sabbath="true"');
    expect(CAL).not.toContain('overlays.sabbath &&');
    // Legend sits after the grid, before the day detail.
    expect(CAL.indexOf('data-calendar-legend="true"')).toBeGreaterThan(CAL.indexOf('Days Matrix'));
    // A real Sabbath exists in Dec 2026 (the dot is not decorative).
    const days = plannerMonthGrid(2026, 11).filter((d) => d.inMonth);
    expect(days.some((d) => myanmarDayInfoForIso(d.dateStr).sabbath.isSabbath)).toBe(true);
  });
  it('holiday is a red bar in both calendars, never a dot', () => {
    expect(holidayOn('2026-12-25')).not.toBeNull();
    expect(CAL).toContain('data-calendar-holiday-bar={slot.dateStr}');
    expect(CAL).toContain('absolute inset-x-0 top-0 h-[3px] bg-rose-600');
    expect(CAL).not.toContain('holiday-dot');
    expect(PCAL).toContain('data-planner-calendar-holiday-bar={slot.dateStr}');
    expect(PCAL).not.toContain('holiday-dot');
  });
  it('owner naga picture embedded, direction-aware, no external asset', () => {
    expect(NAGA).toContain('data-naga-head={direction}');
    for (const d of ['east', 'west', 'north', 'south']) expect(NAGA).toContain(d + ':');
    // The painting faces west as drawn: east mirrors, north/south turn.
    expect(NAGA).toContain("east: 'scaleX(-1)'");
    expect(NAGA).toContain("north: 'rotate(90deg)'");
    expect(NAGA).toContain("south: 'rotate(-90deg)'");
    expect(NAGA).toContain('data:image/webp;base64,');
    expect(NAGA).not.toContain('http://');
    expect(NAGA).not.toContain('https://');
    expect(NAGA).not.toContain('<svg');
    // [v7.7.74] Picture moved to the top chip; cells arrow only.
    expect(CAL).not.toContain('<NagaHeadIcon direction={dayInfo.naga}');
    expect(CAL).not.toContain('<NagaHeadIcon direction={panelInfo.naga}');
    expect(CAL).toContain("key === 'naga'");
    expect(CAL).toContain('data-naga-arrow={dayInfo.naga}');
  });
});

describe('Planner surfaces and the day plans section', () => {
  it('both surfaces share the calendar + Calendar|List, same handlers', () => {
    for (const src of [SHEET, JOURNAL]) {
      expect(src).toContain('<PlannerCalendarView');
      expect(src).toContain('<PlannerViewToggle');
      expect(src).toContain('onMonthChange=');
    }
    // No second data path: the calendar only selects a date.
    expect(PCAL).not.toContain('onCreatePlan');
    expect(PCAL).not.toContain('localStorage');
    expect(PCAL).not.toContain('overflow-x');
    expect(SHEET).toContain("view === 'calendar' || scope === 'day'");
    expect(JOURNAL).toContain("plannerView === 'list' && ([");
  });
  it('today section only with plans + chip on, date named honestly', () => {
    expect(DASH).toContain('data-day-plans={selectedDayStr}');
    expect(DASH).toContain('selectedDayPlans.length > 0 && (');
    expect(DASH).toContain('journalEnabled && plannerVisible && !journalLocked');
    expect(DASH).toContain('ယနေ့ အစီအစဉ်များ');
    expect(DASH).toContain('formatJournalDateLabel(selectedDayStr, lang)');
    // Between the selected-day records and the Journal card.
    expect(DASH.indexOf('data-day-records=')).toBeLessThan(DASH.indexOf('data-day-plans='));
    expect(DASH.indexOf('data-day-plans=')).toBeLessThan(DASH.indexOf('<DayJournalCard'));
    // A tap opens the existing edit popup.
    expect(DASH).toContain('setPlannerEditRequest({ id: entry.id');
    expect(SHEET).toContain('editEntryId');
  });
  it('Windows paths normalise separators before comparing', () => {
    const norm = (p: string) => p.replace(/\\/g, '/');
    expect(norm('D:\\app\\src\\components\\PlannerCalendarView.tsx').endsWith('components/PlannerCalendarView.tsx')).toBe(true);
    expect(norm('src\\utils\\plannerCalendar.ts')).toBe('src/utils/plannerCalendar.ts');
  });
  it('version v7.7.86 / build 495, 3 bullets, no restricted words', () => {
    const v = JSON.parse(read('../../../public/version.json'));
    expect(v.version).toBe('v7.8.9');
    expect(v.buildNumber).toBe(518);
    expect(v.changesMy).toHaveLength(3);
    expect(v.changesEn).toHaveLength(3);
    expect(JSON.stringify([v.changesMy, v.changesEn]).toLowerCase()).not.toContain('admin');
    expect(read('../../../public/sw.js')).toContain("const APP_VERSION = 'v7.8.9';");
  });
});
