// [v7.7.42] Journal topics use the app's Colour (pictorial)
// pictures; calendar overlays are tap chips, not switches.
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { PICTORIAL_ICON_KEYS, pictorialIconUrl } from '../categoryPictures';
import {
  CALENDAR_OVERLAYS_KEY,
  parseCalendarOverlays,
} from '../calendarOverlays';

const read = (rel: string) =>
  readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const normPath = (p: string) => p.split('\\').join('/');
const JV = read('../../components/JournalView.tsx');
const ED = read('../../components/JournalEditorModal.tsx');
const DAY = read('../../components/DayJournalCard.tsx');
const CAL = read('../../components/SmartCalendarCard.tsx');
const SW = read('../../../public/sw.js');

const EXPECTED: Record<string, string> = {
  daily: 'notebook',
  work: 'computer',
  health: 'health',
  family: 'photo-frame',
  thoughts: 'oil-lamp',
  gratitude: 'charity',
  travel: 'airplane',
  money: 'coins',
};

describe('v7.7.42 colour topic pictures / calendar tap chips', () => {
  it('windows backslash paths normalize', () => {
    expect(normPath('D:\\repo\\src\\components\\SmartCalendarCard.tsx')).toContain(
      'components/SmartCalendarCard.tsx',
    );
    expect(normPath('D:\\repo\\public\\icons\\notebook.webp')).toBe(
      'D:/repo/public/icons/notebook.webp',
    );
  });

  it('8 topics, 8 different Colour pictures that really exist', () => {
    for (const [id, key] of Object.entries(EXPECTED)) {
      expect(JV).toContain(`  ${id}: '${key}',`);
      expect(PICTORIAL_ICON_KEYS as readonly string[]).toContain(key);
      expect(pictorialIconUrl(key)).toBe(`/icons/${key}.webp`);
      // The file itself ships in the repo and is SW-precached.
      expect(existsSync(new URL(`../../../public/icons/${key}.webp`, import.meta.url))).toBe(true);
      expect(SW).toContain(`'/icons/${key}.webp'`);
    }
    expect(new Set(Object.values(EXPECTED)).size).toBe(8);
  });

  it('no plan gate on topic pictures, image failure falls back', () => {
    // Fixed UI, never a category choice: no lock check anywhere
    // on the journal surfaces.
    for (const src of [JV, ED, DAY]) expect(src).not.toContain('isPictorialLocked(');
    // [v7.7.89] Shared PictorialImg: coloured line tile at once on
    // a failed/hanging load, quiet bounded retries behind it.
    expect(JV).toContain('<PictorialImg');
    expect(JV).toContain('fallback={');
    expect(JV).toContain('data-journal-topic-picture={id}');
    expect(JV).toContain('rounded-full object-cover');
    // Same picture in editor, list chip and day card.
    expect(ED).toContain('<JournalTopicIcon id={topic.id} className="h-10 w-10" />');
    expect(JV).toContain('<JournalTopicIcon id={section.id} className="h-6 w-6" />');
    expect(DAY).toContain('<JournalTopicIcon id={section.id} className="h-5 w-5" />');
    // Not the rejected line-icon tile in the editor any more.
    expect(ED).not.toContain('JOURNAL_TOPIC_COLORS[topic.id].tile');
    // Still a 4-column grid (8 topics = 2 rows), no h-scroll.
    expect(ED).toContain('grid grid-cols-4 gap-1');
    expect(ED).not.toContain('overflow-x-auto');
  });

  it('calendar: switches gone, label is the chip, on coloured / off white', () => {
    expect(CAL).not.toContain('role="switch"');
    expect(CAL).not.toContain('aria-checked={on}');
    expect(CAL).not.toContain("left-[14px]");
    expect(CAL).toContain('data-calendar-overlay-chip={key}');
    expect(CAL).toContain('aria-pressed={on}');
    expect(CAL).toContain("onClass: 'border-amber-300 bg-amber-100 text-amber-900'");
    expect(CAL).toContain("onClass: 'border-violet-300 bg-violet-100 text-violet-800'");
    expect(CAL).toContain("onClass: 'border-rose-300 bg-rose-100 text-rose-800'");
    // Compact revision: never saturated full-width overlay pills.
    expect(CAL).not.toContain("onClass: 'border-amber-500 bg-amber-500");
    expect(CAL).not.toContain("onClass: 'border-rose-600 bg-rose-600");
    expect(CAL).toContain("'border-slate-200 bg-white text-slate-500'");
    expect(CAL).toContain('min-h-9 flex items-center justify-center gap-1 rounded-full');
    expect(CAL).not.toContain('overflow-x-auto');
    // Each chip still gates its own overlay in the grid below.
    expect(CAL).toContain('overlays.market ? marketTownFor(slot.dateStr) : null');
    expect(CAL).toContain('overlays.myanmar ? myanmarDateForIso(slot.dateStr) : null');
    expect(CAL).toContain('overlays.holidays ? holidayOn(slot.dateStr) : null');
    expect(CAL).toContain('data-calendar-market-pill');
    expect(CAL).toContain('data-calendar-myanmar-day={slot.dateStr}');
    // [v7.7.73] Holiday is a red bar now, never a dot (user order).
    expect(CAL).toContain('data-calendar-holiday-bar={slot.dateStr}');
    expect(CAL).not.toContain('data-calendar-holiday-dot');
    // Week/month switching chip untouched on the same row.
    expect(CAL).toContain('data-calendar-view-toggle');
    expect(CAL.indexOf('data-calendar-toggle-row')).toBeLessThan(
      CAL.indexOf('data-calendar-view-toggle'),
    );
  });

  it('persistence keys and defaults unchanged (old prefs still apply)', () => {
    expect(CALENDAR_OVERLAYS_KEY).toBe('ngwe_calendar_overlays');
    expect(parseCalendarOverlays(null)).toEqual({ market: true, myanmar: true, holidays: true, sabbath: true, yatYaza: false, naga: false, planner: true });
    expect(parseCalendarOverlays('{"market":false,"myanmar":true,"holidays":false}')).toEqual({
      market: false, myanmar: true, holidays: false, sabbath: true, yatYaza: false, naga: false, planner: true,
    });
    expect(CAL).toContain('loadCalendarOverlays()');
    expect(CAL).toContain('saveCalendarOverlays(next)');
  });

  it('version 7.7.42/451, releasedAt untouched, 10 bullets, no admin', () => {
    const v = JSON.parse(read('../../../public/version.json'));
    expect(v.version).toBe('v7.8.9');
    expect(v.buildNumber).toBe(518);
    expect(v.releasedAt).toBe('2026-12-21T08:30:00.000Z');
    expect(v.changesMy).toHaveLength(3);
    expect(v.changesEn).toHaveLength(3);
    expect(JSON.stringify([v.changesMy, v.changesEn]).toLowerCase()).not.toContain('admin');
    expect(SW).toContain("const APP_VERSION = 'v7.8.9';");
  });
});
