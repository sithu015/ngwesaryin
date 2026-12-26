// [v7.7.55] Planner popup (user, 2026-12-18: "မှတ်စုက
// အဆင်ပြေသေးတယ် / Planner ကျတော့ ဟို Planner ကြီးထဲ
// ရောက်သွားရော / မှတ်စုလို Pop up နဲ့လည်း မဟုတ်ဘူး"). The
// Dashboard card's အစီအစဉ် tab opens a sheet in exactly the
// notes editor's style instead of navigating to the full Planner
// page. Selected-date plans, add/edit/tick through the SAME App
// handlers; full Planner, PIN gate and Journal OFF unchanged.
// Tap-through with saved-data readback is proven by the gate
// harness; these pins hold the wiring. NO path comparisons:
// sources read via new URL(..., import.meta.url), so Windows
// backslash paths cannot break them.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { CURRENT_APP_VERSION, CURRENT_BUILD_NUMBER, VERSION_HISTORY } from '../../data/versionHistory';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const CARD = read('../../components/DayJournalCard.tsx');
const SHEET = read('../../components/PlannerSheetModal.tsx');
const EDITOR = read('../../components/JournalEditorModal.tsx');
const DASH = read('../../components/Dashboard.tsx');
const VIEW = read('../../components/JournalView.tsx');
const APP = read('../../App.tsx');

describe('v7.7.55 Planner popup on the Dashboard day-journal card', () => {
  it('card အစီအစဉ် opens the sheet, never navigates', () => {
    expect(CARD).toContain('const [plannerOpen, setPlannerOpen] = useState(false);');
    expect(CARD).toContain('onClick={() => setPlannerOpen(true)}');
    expect(CARD).toContain('<PlannerSheetModal');
    expect(CARD).toContain('isOpen={plannerOpen}');
    expect(CARD).toContain('onClose={() => { setPlannerOpen(false); setPlannerEditId(null); }}');
    expect(CARD).toContain('date={date}');
    expect(CARD).toContain('locked={locked}');
    expect(CARD).not.toContain('onOpenJournal');
    expect(CARD).not.toContain('setActiveTab');
  });

  it('sheet is the notes editor shell, class for class', () => {
    const overlay = 'fixed inset-0 z-[120] flex items-stretch justify-center bg-slate-950/50 p-0 sm:items-center sm:p-4';
    const shell = 'flex h-full max-h-full w-full max-w-xl flex-col overflow-hidden bg-white shadow-2xl sm:h-auto sm:max-h-[92dvh] sm:rounded-3xl';
    const header = 'flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3';
    const scroll = 'min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3';
    for (const cls of [overlay, shell, header, scroll]) {
      expect(EDITOR).toContain(cls);
      expect(SHEET).toContain(cls);
    }
    expect(SHEET).toContain('useSheetViewport(isOpen)');
    expect(SHEET).toContain('role="dialog"');
    expect(SHEET).toContain('data-planner-sheet="true"');
    expect(SHEET).toContain('data-planner-sheet-close="true"');
    // Same close behaviour: X asks first when a draft is unsaved,
    // same wording as the notes editor.
    expect(SHEET).toContain('မသိမ်းရသေးသော စာများ ရှိပါသည်။ မသိမ်းဘဲ ပိတ်မလား?');
    expect(EDITOR).toContain('မသိမ်းရသေးသော စာများ ရှိပါသည်။ မသိမ်းဘဲ ပိတ်မလား?');
    expect(SHEET).not.toContain('overflow-x-auto');
    expect(SHEET).not.toContain('overflow-x-scroll');
    // 16px fields (iOS auto-zoom rule from the notes editor).
    expect(SHEET).not.toContain('text-sm font-semibold text-slate-800 outline-none');
    expect(SHEET.split('text-base font-semibold text-slate-800').length - 1).toBe(3);
  });

  it('selected-date plans with add / edit / tick, same data layer', () => {
    // [v7.7.73] The chosen calendar day drives the day plans.
    expect(SHEET).toContain('journalEntriesForDate(entries.filter(isPlanEntry), activeDate)');
    expect(SHEET).toContain('data-planner-sheet-add="true"');
    expect(SHEET).toContain('data-planner-sheet-form="true"');
    expect(SHEET).toContain('data-planner-sheet-save="true"');
    expect(SHEET).toContain('data-planner-sheet-tick={entry.id}');
    expect(SHEET).toContain('data-planner-sheet-edit={entry.id}');
    expect(SHEET).toContain('onCreatePlan?.(draft.date, draft.title.trim(), draft.note.trim(), draft.meta, draft.subtasks)');
    expect(SHEET).toContain('onUpdatePlan?.(cur, draft.date, draft.title.trim(), draft.note.trim(), draft.meta, draft.subtasks)');
    expect(SHEET).toContain('onTogglePlanDone?.(entry)');
    expect(SHEET).toContain('parsePlan(entry)');
    expect(SHEET).toContain('planIsDone(entry)');
    // No second data layer: the sheet writes nothing itself.
    expect(SHEET).not.toContain('localStorage');
    expect(SHEET).not.toContain('createEntry');
    expect(SHEET).not.toContain('updateEntry');
    // App hands the card the very handlers the full Planner gets.
    expect(APP.split('onCreatePlan={handleCreatePlan}').length - 1).toBe(2);
    expect(APP.split('onUpdatePlan={handleUpdatePlan}').length - 1).toBe(2);
    expect(DASH).toContain('onCreatePlan={onCreatePlan}');
    expect(DASH).toContain('onUpdatePlan={onUpdatePlan}');
    // Add defaults to the selected day; a fresh sheet each open.
    expect(SHEET).toContain('startDraft({ id: null, date: activeDate, title: \'\', note: \'\', meta: { ...EMPTY_PLAN_META }, subtasks: [] })');
    expect(SHEET).toContain('setDraft(null);');
    expect(SHEET).toContain('setActiveDate(date);');
  });

  it('PIN gate inside the sheet; full Planner and OFF unchanged', () => {
    const lockedAt = SHEET.indexOf('{locked ? (');
    expect(lockedAt).toBeGreaterThan(-1);
    expect(lockedAt).toBeLessThan(SHEET.indexOf('data-planner-sheet-add'));
    expect(SHEET).toContain('<JournalLockGate lang={lang} pinHash={pinHash} pinSalt={pinSalt}');
    // Full Planner still the Journal screen's own tab/panel.
    expect(VIEW).toContain('data-journal-planner-toggle="true"');
    expect(VIEW).toContain('data-journal-planner="true"');
    expect(VIEW).toContain('data-journal-plan-convert={entry.id}');
    // Card (and so the sheet) only exists while Daily Notes is on.
    expect(DASH).toContain('{journalEnabled && (');
    expect(DASH).toContain('data-journal-discover="true"');
  });

  it('version 7.7.57/464, bullets MY+EN, no admin, releasedAt untouched', () => {
    expect(CURRENT_APP_VERSION).toBe('v7.8.8');
    expect(CURRENT_BUILD_NUMBER).toBe(517);
    const v = JSON.parse(read('../../../public/version.json'));
    expect(v.version).toBe('v7.8.8');
    expect(v.buildNumber).toBe(517);
    expect(v.releasedAt).toBe('2026-12-21T08:30:00.000Z');
    expect(v.changesMy).toHaveLength(3);
    expect(v.changesEn).toHaveLength(3);
    expect(VERSION_HISTORY[0].version).toBe('v7.8.8');
    expect(VERSION_HISTORY[0].buildNumber).toBe(517);
    expect(VERSION_HISTORY[0].changesMy).toEqual(v.changesMy);
    expect(VERSION_HISTORY[0].changesEn).toEqual(v.changesEn);
    expect(JSON.stringify(VERSION_HISTORY[0]).toLowerCase()).not.toContain('admin');
    expect(VERSION_HISTORY[53].version).toBe('v7.7.55');
    expect(JSON.parse(read('../../../package.json')).version).toBe('7.8.8');
    expect(read('../../../public/sw.js')).toContain("const APP_VERSION = 'v7.8.8';");
  });
});
