// [v7.7.74] User orders 2026-12-20, one version: the naga picture
// was in the wrong place (cells = arrow only, picture on the top
// နဂါးခေါင်း chip); Planner To Do + Sub To Do (subtasks with tick
// and progress, same plan entry, no schema change); the six Quick
// Access icons live coloured tiles.
// Windows: source reads normalise CRLF; path case below.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  buildNextPlanOccurrence, buildPlanText, convertPlanToJournalText, isPlanEntry,
  parsePlan, parsePlanMeta, parsePlanSubtasks, planSubtaskProgress, togglePlanSubtaskText,
} from '../journalInsights';
import { NAGA_LABEL } from '../myanmarAstro';
import type { JournalEntry } from '../../types';
import { VERSION_HISTORY } from '../../data/versionHistory';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const CAL = read('../../components/SmartCalendarCard.tsx');
const DASH = read('../../components/Dashboard.tsx');
const SHEET = read('../../components/PlannerSheetModal.tsx');
const JOURNAL = read('../../components/JournalView.tsx');
const SUBS = read('../../components/PlanSubtasks.tsx');
const APP = read('../../App.tsx');

const entry = (text: string, date = '2026-12-20'): JournalEntry => ({
  id: 'p1', userId: 'guest', date, text, createdAt: 1, updatedAt: 1, revision: 1,
});
const META = { priority: 'high' as const, repeat: 'weekly' as const, reminderTime: '09:00', anchorDay: null };
const FIVE = [
  { title: 'စာရင်း စစ်မည်', done: true }, { title: 'ဖုန်းဆက်မည်', done: true },
  { title: 'ဈေးဝယ်မည်', done: false }, { title: 'အစည်းအဝေး', done: false },
  { title: 'အစီရင်ခံစာ', done: false },
];

describe('naga picture on its chip, cells arrow only', () => {
  it('exactly one NagaHeadIcon render, inside the chip renderer', () => {
    expect(CAL.split('<NagaHeadIcon').length - 1).toBe(1);
    expect(CAL).toContain("key === 'naga' ? (");
    expect(CAL.indexOf('<NagaHeadIcon')).toBeLessThan(CAL.indexOf('data-calendar-toggle-row'));
    expect(CAL).toContain('data-naga-arrow={dayInfo.naga}');
    expect(CAL).toContain('{NAGA_LABEL[dayInfo.naga].arrow}');
    expect(CAL).toContain('{NAGA_LABEL.north.arrow}'); // legend
    expect(CAL).toContain('{NAGA_LABEL[panelInfo.naga].arrow}'); // detail
    // Top stays two rows: one toggle row, one astro row.
    expect(CAL.split('data-calendar-toggle-row').length - 1).toBe(1);
    expect(CAL.split('data-calendar-astro-row').length - 1).toBe(1);
  });
  it('computed arrows are the four clear directions', () => {
    expect([NAGA_LABEL.north.arrow, NAGA_LABEL.south.arrow, NAGA_LABEL.west.arrow, NAGA_LABEL.east.arrow])
      .toEqual(['↑', '↓', '←', '→']);
  });
});

describe('Sub To Do inside the same plan entry', () => {
  it('round-trips title, note, subtasks, meta and done', () => {
    const text = buildPlanText('ကျောင်း အလုပ်', 'မှတ်ချက်', false, META, FIVE);
    const e = entry(text);
    expect(isPlanEntry(e)).toBe(true);
    expect(parsePlan(e)).toEqual({ title: 'ကျောင်း အလုပ်', note: 'မှတ်ချက်', done: false });
    expect(parsePlanSubtasks(e)).toEqual(FIVE);
    expect(planSubtaskProgress(e)).toEqual({ done: 2, total: 5 });
    expect(parsePlanMeta(e).priority).toBe('high');
    expect(parsePlanMeta(e).repeat).toBe('weekly');
  });
  it('a plan without subtasks is byte-identical to before', () => {
    expect(buildPlanText('A', '', false)).toBe('A\n#plan');
    expect(buildPlanText('A', 'n', true, null, [])).toBe('A\nn\n#plan #plan-done');
    expect(buildPlanText('A', 'n', false, null, [{ title: '  ', done: false }])).toBe('A\nn\n#plan');
    expect(planSubtaskProgress(entry('A\n#plan'))).toEqual({ done: 0, total: 0 });
  });
  it('tick flips one line only; out of range is unchanged', () => {
    const text = buildPlanText('T', 'note', false, META, FIVE);
    const ticked = togglePlanSubtaskText(text, 2);
    expect(planSubtaskProgress(entry(ticked))).toEqual({ done: 3, total: 5 });
    expect(parsePlan(entry(ticked)).note).toBe('note');
    expect(ticked).toContain('#plan-x-');
    expect(togglePlanSubtaskText(ticked, 2)).toBe(text);
    expect(togglePlanSubtaskText(text, 99)).toBe(text);
    expect(togglePlanSubtaskText(text, -1)).toBe(text);
  });
  it('old checklist notes become subtasks; title never one; convert keeps lines', () => {
    const old = entry('ဈေးစာရင်း\n- [x] ဆန်\n* [ ] ဆီ\nမှတ်ချက်\n#plan');
    expect(parsePlanSubtasks(old)).toEqual([{ title: 'ဆန်', done: true }, { title: 'ဆီ', done: false }]);
    expect(parsePlan(old).note).toBe('မှတ်ချက်');
    expect(parsePlanSubtasks(entry('- [ ] ခေါင်းစဉ်\n#plan'))).toEqual([]);
    expect(convertPlanToJournalText(old.text)).toContain('- [x] ဆန်');
    // A pasted line break in one subtask folds to one line.
    const folded = buildPlanText('T', '', false, null, [{ title: 'a\nb', done: false }]);
    expect(parsePlanSubtasks(entry(folded))).toEqual([{ title: 'a b', done: false }]);
  });
  it('repeat carries subtasks unticked into the next occurrence', () => {
    const next = buildNextPlanOccurrence(entry(buildPlanText('T', '', false, META, FIVE)));
    expect(next).not.toBeNull();
    expect(parsePlanSubtasks(entry(next!.text))).toEqual(FIVE.map((s) => ({ ...s, done: false })));
  });
  it('both Planner surfaces share the editor, list and App handler', () => {
    for (const src of [SHEET, JOURNAL]) {
      expect(src).toContain('<PlanSubtaskFields');
      expect(src).toContain('<PlanSubtaskList');
      expect(src).toContain('subtasks: parsePlanSubtasks(entry)');
    }
    expect(APP).toContain('togglePlanSubtaskText(entry.text, index)');
    expect(SUBS).toContain('data-plan-subtask-add');
    expect(SUBS).toContain('data-plan-subtask-delete');
    expect(SUBS).not.toContain('overflow-x');
    expect(SUBS).not.toContain('localStorage');
    expect(DASH).toContain('<PlanSubtaskProgress entry={entry} />');
    expect(CAL).toContain('<PlanSubtaskProgress entry={entry} />');
  });
});

describe('Quick Access live coloured icons', () => {
  it('six slots, each its own vivid gradient, same 28px tile', () => {
    const row = DASH.slice(DASH.indexOf('data-quick-access-row'));
    const tiles = [...row.matchAll(/data-quick-icon="(\w+)" className="w-7 h-7 rounded-xl bg-gradient-to-br ([^"]+) text-white/g)];
    // 8 branches for 6 slots (budget/categories, compare/settings).
    expect(tiles.map((m) => m[1])).toEqual(
      ['reports', 'budget', 'categories', 'wallets', 'debts', 'transactions', 'compare', 'settings']);
    expect(new Set(tiles.map((m) => m[2])).size).toBe(8);
    expect(row.slice(0, row.indexOf('data-quick-icon="settings"'))).not.toContain('bg-violet-50 text-violet-700');
    expect(DASH).toContain('grid grid-cols-6 gap-1 pt-1');
    expect(DASH).toContain('min-h-[56px]');
  });
  it('Windows paths normalise separators; version 7.7.86 / 495', () => {
    const norm = (p: string) => p.replace(/\\/g, '/');
    expect(norm('D:\\app\\src\\components\\PlanSubtasks.tsx').endsWith('components/PlanSubtasks.tsx')).toBe(true);
    const v = JSON.parse(read('../../../public/version.json'));
    expect(v.version).toBe('v7.8.9');
    expect(v.buildNumber).toBe(518);
    expect(v.changesMy).toHaveLength(3);
    expect(JSON.stringify([v.changesMy, v.changesEn]).toLowerCase()).not.toContain('admin');
    // [v7.7.79] version.json now carries the cloud-confirm entry; the
    // v7.7.74 Sub To Do / Quick Access bullets live at history [5]
    // ([1] doll v7.7.78, [2] security v7.7.77, [3] data-safety v7.7.76,
    // [4] duplicate-shop v7.7.75).
    expect(VERSION_HISTORY[35].version).toBe('v7.7.74');
    expect(VERSION_HISTORY[35].buildNumber).toBe(483);
    expect(VERSION_HISTORY[35].changesEn[1]).toContain('Sub To Do');
    expect(VERSION_HISTORY[35].changesEn[1]).toContain('Quick Access');
  });
});
