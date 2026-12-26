// [v7.7.56] FULL Planner functions in the popup (user,
// 2026-12-18: "လိုတာ အပြည့်အစုံထည့်လိုက်လေ"). Audit of the
// full Planner (JournalView panel): a plan is only date + title
// + optional note — no repeat/reminder/priority/amount/linked
// transaction/category/time/search exists there — with add,
// edit, tick/untick, move-to-journal, confirming delete, the
// overdue/today/upcoming/done groups, an open count and a
// privacy note. The popup now carries every one through the
// SAME App handlers and the same groupPlans; a dropdown (never
// horizontal scroll) switches this day / all plans. Tap-through
// with saved-data readback is proven by the gate harness; these
// pins hold the wiring. NO path comparisons: sources read via
// new URL(..., import.meta.url), so Windows backslash paths
// cannot break them.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { CURRENT_APP_VERSION, CURRENT_BUILD_NUMBER, VERSION_HISTORY } from '../../data/versionHistory';
import { groupPlans, buildPlanText } from '../journalInsights';
import type { JournalEntry } from '../../types';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const SHEET = read('../../components/PlannerSheetModal.tsx');
const VIEW = read('../../components/JournalView.tsx');
const CARD = read('../../components/DayJournalCard.tsx');
const DASH = read('../../components/Dashboard.tsx');
const APP = read('../../App.tsx');

describe('v7.7.56 full Planner functions in the popup', () => {
  it('convert and delete in the popup, same handlers and wording as the full Planner', () => {
    expect(SHEET).toContain('data-planner-sheet-convert={entry.id}');
    expect(SHEET).toContain('data-planner-sheet-delete={entry.id}');
    expect(SHEET).toContain('onClick={() => onConvertPlan?.(entry)}');
    expect(SHEET).toContain('onClick={() => onDeletePlan?.(entry)}');
    // Same aria wording both places.
    for (const w of ['မှတ်စုအဖြစ် ပြောင်းမည်', 'Move to journal', 'ဖျက်မည်', 'Delete plan']) {
      expect(VIEW).toContain(w);
      expect(SHEET).toContain(w);
    }
    // App hands convert to the Dashboard AND the Journal screen;
    // delete is the one confirming handler (plan wording inside).
    expect(APP.split('onConvertPlan={handleConvertPlan}').length - 1).toBe(2);
    expect(APP).toContain('နေ့က အစီအစဉ်ကို ဖျက်မလား? ပြန်ယူ၍ မရပါ။');
    expect(APP).toContain('if (!window.confirm(message)) return;');
    expect(DASH).toContain('onConvertPlan={onConvertPlan}');
    expect(CARD).toContain('onConvertPlan={onConvertPlan}');
    expect(CARD).toContain('onDeletePlan={onDelete}');
    // The sheet still writes nothing itself.
    expect(SHEET).not.toContain('localStorage');
    expect(SHEET).not.toContain('deleteEntry');
    expect(SHEET).not.toContain('updateEntry');
  });

  it('dropdown this day / all plans with the full Planner groups, counts, info; no h-scroll', () => {
    expect(SHEET).toContain('data-planner-sheet-scope="true"');
    expect(SHEET).toContain('<option value="day">');
    expect(SHEET).toContain('<option value="all">');
    expect(SHEET).toContain('groupPlans(entries, todayStr)');
    expect(VIEW).toContain('groupPlans(entries, todayStr)');
    for (const w of ['ကျော်လွန်နေသည်', 'ဒီနေ့', 'လာမည့်ရက်များ', 'ပြီးစီးပြီး', 'Overdue', 'Upcoming',
      'ကိုယ်တစ်ယောက်တည်းသာ မြင်ရပါသည်။ မှတ်စုနှင့်အတူ သိမ်းပြီး PIN ဖြင့်လည်း ကာကွယ်ထားပါသည်။',
      'အစီအစဉ် မရှိသေးပါ။ အပေါ်က ခလုတ်ဖြင့် ထည့်နိုင်ပါသည်။']) {
      expect(VIEW).toContain(w);
      expect(SHEET).toContain(w);
    }
    expect(SHEET).toContain('data-planner-sheet-group={key}');
    expect(SHEET).toContain('data-planner-sheet-open-count="true"');
    expect(SHEET).toContain('planGroups.overdue.length + planGroups.today.length');
    expect(SHEET).toContain('data-planner-sheet-info="true"');
    // Open count never leaks while locked; PIN gate still first.
    expect(SHEET).toContain('{!locked && openPlanCount > 0 && (');
    expect(SHEET.indexOf('{locked ? (')).toBeLessThan(SHEET.indexOf('data-planner-sheet-toolbar'));
    expect(SHEET).not.toContain('overflow-x-auto');
    expect(SHEET).not.toContain('overflow-x-scroll');
    // A plan saved for another day stays in sight.
    // [v7.7.73] Calendar jumps to the saved day; the list keeps the all-plans switch.
    expect(SHEET).toContain("else if (draft.date !== activeDate) setScope('all');");
    expect(SHEET).toContain("if (view === 'calendar') setActiveDate(draft.date);");
    // Date + sync on every row, like the full Planner.
    expect(SHEET).toContain('{formatJournalDateLabel(entry.date, lang)} · {syncLabel(entry)}');
  });

  it('the shared grouping really splits overdue/today/upcoming/done', () => {
    const e = (id: string, date: string, done = false): JournalEntry => ({
      id, date, text: buildPlanText(id, '', done), createdAt: 1, updatedAt: 1, revision: 1,
    } as JournalEntry);
    const g = groupPlans(
      [e('a', '2026-12-17'), e('b', '2026-12-18'), e('c', '2026-12-23'), e('d', '2026-12-18', true),
        { id: 'n', date: '2026-12-18', text: 'a note', createdAt: 1, updatedAt: 1, revision: 1 } as JournalEntry],
      '2026-12-18',
    );
    expect(g.overdue.map((x) => x.id)).toEqual(['a']);
    expect(g.today.map((x) => x.id)).toEqual(['b']);
    expect(g.upcoming.map((x) => x.id)).toEqual(['c']);
    expect(g.done.map((x) => x.id)).toEqual(['d']);
  });

  it('version 7.7.57/466, bullets MY+EN, no admin, releasedAt untouched', () => {
    expect(CURRENT_APP_VERSION).toBe('v7.8.9');
    expect(CURRENT_BUILD_NUMBER).toBe(518);
    const v = JSON.parse(read('../../../public/version.json'));
    expect(v.version).toBe('v7.8.9');
    expect(v.buildNumber).toBe(518);
    expect(v.releasedAt).toBe('2026-12-21T08:30:00.000Z');
    expect(v.changesMy).toHaveLength(3);
    expect(v.changesEn).toHaveLength(3);
    expect(VERSION_HISTORY[0].version).toBe('v7.8.9');
    expect(VERSION_HISTORY[0].changesMy).toEqual(v.changesMy);
    expect(VERSION_HISTORY[0].changesEn).toEqual(v.changesEn);
    expect(JSON.stringify(VERSION_HISTORY[0]).toLowerCase()).not.toContain('admin');
    expect(VERSION_HISTORY[53].version).toBe('v7.7.56');
    expect(VERSION_HISTORY[53].buildNumber).toBe(465);
    expect(JSON.parse(read('../../../package.json')).version).toBe('7.8.9');
    expect(read('../../../public/sw.js')).toContain("const APP_VERSION = 'v7.8.9';");
  });
});
