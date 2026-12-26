// [v7.7.52] Desktop card order (user, 2026-12-18: "Desktop မှာဆို
// ဒီ ၂ ခု က စာရိုက်ပြီး အမြန်ထည့်မည်ရဲ့ အောက်မှာ ဖြစ်ရမယ်"):
// the selected-day records + Day Journal sit under the typed Quick
// Add card on Desktop only, same column. One single-mounted
// MovableCard re-parents into the under-quick-add SlotTarget; below
// Desktop it stays inline under the calendar, so the phone stack is
// unchanged. Geometry is proven by the gate harness (bounding
// boxes at 390/768/1024/1280/1920); these pins hold the wiring.
// NO path comparisons: sources read via new URL(..., import.meta.url),
// so Windows backslash paths cannot break them.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { CURRENT_APP_VERSION, CURRENT_BUILD_NUMBER, VERSION_HISTORY } from '../../data/versionHistory';
import { DESKTOP_MIN_PX, rightRailCardsForTab } from '../../lib/layoutBand';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const DASH = read('../../components/Dashboard.tsx');
const SLOTS = read('../../components/layout/LayoutSlots.tsx');
const RAIL = read('../../components/layout/RightRail.tsx');
const count = (s: string, sub: string) => s.split(sub).length - 1;

describe('v7.7.52 desktop records + journal under Quick Add', () => {
  it('calendar alone in the rail; records + journal in under-quick-add', () => {
    const railAt = DASH.indexOf("slot={isDesktopUp ? 'rail-calendar' : null}");
    const railEnd = DASH.indexOf('</MovableCard>', railAt);
    const underAt = DASH.indexOf("slot={isDesktopUp ? 'under-quick-add' : null}");
    const underEnd = DASH.indexOf('</MovableCard>', underAt);
    expect(railAt).toBeGreaterThan(-1);
    expect(underAt).toBeGreaterThan(railEnd);
    const calAt = DASH.indexOf('<SmartCalendarCard');
    const recordsAt = DASH.indexOf('data-day-records={selectedDayStr}');
    const discoverAt = DASH.indexOf('data-journal-discover');
    const journalAt = DASH.indexOf('<DayJournalCard');
    expect(calAt).toBeGreaterThan(railAt);
    expect(calAt).toBeLessThan(railEnd);
    // Neither card rides in the calendar rail any more.
    expect(recordsAt).toBeGreaterThan(railEnd);
    expect(journalAt).toBeGreaterThan(railEnd);
    // Both (and the journal-off discover card) travel together,
    // records first, journal below.
    expect(recordsAt).toBeGreaterThan(underAt);
    expect(discoverAt).toBeGreaterThan(recordsAt);
    expect(journalAt).toBeGreaterThan(recordsAt);
    expect(journalAt).toBeLessThan(underEnd);
  });

  it('the slot target sits directly after Quick Add, same column', () => {
    const quickAt = DASH.indexOf('<QuickAddCard');
    const slotAt = DASH.indexOf('<SlotTarget name="under-quick-add" />');
    expect(quickAt).toBeGreaterThan(-1);
    expect(slotAt).toBeGreaterThan(quickAt);
    // Nothing renders between Quick Add and the slot: the only text
    // in between is the closing of the Quick Add conditional and a
    // comment (debt reminders come after the slot).
    const between = DASH.slice(DASH.indexOf('/>', quickAt) + 2, slotAt);
    expect(between).not.toContain('<div');
    expect(between).not.toContain('<section');
    expect(DASH.indexOf('DEBT REMINDERS')).toBeGreaterThan(slotAt);
    // Quick Add and the slot share the col-span-5 / space-y-2.5
    // column that also holds the inline (phone) card group.
    const columnAt = DASH.indexOf('min-[1800px]:col-span-5 space-y-2.5 min-w-0');
    expect(columnAt).toBeGreaterThan(-1);
    expect(columnAt).toBeLessThan(DASH.indexOf("slot={isDesktopUp ? 'rail-calendar' : null}"));
    expect(quickAt).toBeGreaterThan(columnAt);
  });

  it('single mount, no duplication, desktop breakpoint only', () => {
    expect(count(DASH, '<SmartCalendarCard')).toBe(1);
    expect(count(DASH, '<DayJournalCard')).toBe(1);
    expect(count(DASH, '<QuickAddCard')).toBe(1);
    expect(count(DASH, 'data-day-records={selectedDayStr}')).toBe(1);
    expect(count(DASH, '<SlotTarget name="under-quick-add" />')).toBe(1);
    expect(count(DASH, "slot={isDesktopUp ? 'under-quick-add' : null}")).toBe(1);
    // Same >=1024px desktop decision as the rail; null below it
    // keeps the cards inline (phone <768 and tablet unchanged).
    expect(DESKTOP_MIN_PX).toBe(1024);
    expect(DASH).toContain('const isDesktopUp = useIsDesktopUp();');
    // MovableCard re-parents one persistent portal host (state and
    // the shared selected day survive); an empty slot is hidden.
    expect(SLOTS).toContain('createPortal(children, host)');
    expect(SLOTS).toContain('target.appendChild(host)');
    expect(SLOTS).toContain('[&:empty]:hidden');
    // The right rail is untouched: calendar slot only.
    expect(rightRailCardsForTab('dashboard')).toEqual(['slot:rail-calendar']);
    expect(RAIL).not.toContain('under-quick-add');
  });

  it('shared selected day and card logic are untouched', () => {
    expect(DASH).toContain('selectedDayStr={selectedDayStr}');
    expect(DASH).toContain('onSelectedDayChange={setSelectedDayStr}');
    expect(DASH).toContain('date={selectedDayStr}');
    expect(DASH).toContain('t.date === selectedDayStr');
    expect(DASH).toContain('onCreate={onQuickAddTransaction}');
    expect(DASH).toContain('{journalEnabled && (');
    expect(DASH).not.toContain('overflow-x-auto');
    expect(DASH).not.toContain('overflow-x-scroll');
  });

  it('version 7.7.53/462, bullets MY+EN, no admin, releasedAt untouched', () => {
    expect(CURRENT_APP_VERSION).toBe('v7.8.9');
    expect(CURRENT_BUILD_NUMBER).toBe(518);
    const v = JSON.parse(read('../../../public/version.json'));
    expect(v.version).toBe('v7.8.9');
    expect(v.buildNumber).toBe(518);
    expect(v.releasedAt).toBe('2026-12-21T08:30:00.000Z');
    expect(v.changesMy).toHaveLength(3);
    expect(v.changesEn).toHaveLength(3);
    expect(VERSION_HISTORY[0].version).toBe('v7.8.9');
    expect(VERSION_HISTORY[0].buildNumber).toBe(518);
    expect(VERSION_HISTORY[0].changesMy).toEqual(v.changesMy);
    expect(VERSION_HISTORY[0].changesEn).toEqual(v.changesEn);
    expect(JSON.stringify(VERSION_HISTORY[0]).toLowerCase()).not.toContain('admin');
    expect(JSON.parse(read('../../../package.json')).version).toBe('7.8.9');
    expect(read('../../../public/sw.js')).toContain("const APP_VERSION = 'v7.8.9';");
  });
});
