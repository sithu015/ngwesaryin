// [v7.7.57] Planner repeat / reminder / priority (user,
// 2026-12-18: "Repeat/reminder/priority ထည့်ပါ"). One compact
// trailing token on the plan's own marker line — no stored field,
// no schema or sync change; old plans byte-identical, older app
// versions still show the plan. Spawning is deterministic
// (source id + next date), reminders are in-app only. Tap-through
// with saved-data readback is proven by the gate harness; these
// pins hold the logic and wiring. NO path comparisons: sources
// read via new URL(..., import.meta.url), so Windows backslash
// paths cannot break them.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { CURRENT_APP_VERSION, CURRENT_BUILD_NUMBER, VERSION_HISTORY } from '../../data/versionHistory';
import {
  EMPTY_PLAN_META,
  buildNextPlanOccurrence,
  buildPlanText,
  convertPlanToJournalText,
  dueOpenPlanCount,
  duePlanReminders,
  groupPlans,
  isPlanEntry,
  isReservedJournalTag,
  journalDisplayText,
  journalTagsOf,
  nextPlanDate,
  parsePlan,
  parsePlanMeta,
  planIsDone,
  planSpawnId,
  sortPlansHighFirst,
  togglePlanDoneText,
  withPlanAnchor,
  type PlanMeta,
} from '../journalInsights';
import type { JournalEntry } from '../../types';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const e = (id: string, date: string, text: string, createdAt = 1): JournalEntry => ({
  id, userId: 'u1', date, text, createdAt, updatedAt: createdAt, revision: 1,
});
const meta = (m: Partial<PlanMeta>): PlanMeta => ({ ...EMPTY_PLAN_META, ...m });

describe('v7.7.57 planner repeat/reminder/priority', () => {
  it('marker round-trip: one compact trailing token, display strips it', () => {
    const text = buildPlanText('ဈေးသွားရန်', 'ဆန် ဆီ', false,
      meta({ priority: 'high', repeat: 'weekly', reminderTime: '09:00' }));
    expect(text).toBe('ဈေးသွားရန်\nဆန် ဆီ\n#plan #plan-x-ph-rw-t0900');
    const entry = e('p1', '2026-12-18', text);
    expect(isPlanEntry(entry)).toBe(true);
    expect(parsePlanMeta(entry)).toEqual(meta({ priority: 'high', repeat: 'weekly', reminderTime: '09:00' }));
    expect(parsePlan(entry)).toEqual({ title: 'ဈေးသွားရန်', note: 'ဆန် ဆီ', done: false });
    expect(journalDisplayText(entry)).toBe('ဈေးသွားရန်\nဆန် ဆီ');
    expect(journalTagsOf(entry)).toEqual([]);
    expect(isReservedJournalTag('plan-x-ph-rw')).toBe(true);
    // Done keeps the token; convert drops every marker.
    const done = { ...entry, text: togglePlanDoneText(text) };
    expect(planIsDone(done)).toBe(true);
    expect(parsePlanMeta(done).repeat).toBe('weekly');
    expect(convertPlanToJournalText(done.text)).toBe('ဈေးသွားရန်\nဆန် ဆီ');
    // Every option round-trips; bad time / unknown segments ignored.
    for (const p of ['high', 'medium', 'low'] as const) {
      expect(parsePlanMeta(e('x', '2026-12-18', buildPlanText('T', '', false, meta({ priority: p })))).priority).toBe(p);
    }
    for (const r of ['daily', 'weekly', 'monthly', 'yearly'] as const) {
      expect(parsePlanMeta(e('x', '2026-12-18', buildPlanText('T', '', false, meta({ repeat: r })))).repeat).toBe(r);
    }
    expect(parsePlanMeta(e('x', '2026-12-18', 'T\n#plan #plan-x-t9999-z9-ph'))).toEqual(meta({ priority: 'high' }));
    expect(buildPlanText('T', '', false, meta({ reminderTime: '25:00' }))).toBe('T\n#plan');
  });

  it('old plans byte-identical; an older version still shows a new plan', () => {
    expect(buildPlanText('Call bank', '', false)).toBe('Call bank\n#plan');
    expect(buildPlanText('Call bank', 'note', true, EMPTY_PLAN_META)).toBe('Call bank\nnote\n#plan #plan-done');
    const old = e('o1', '2026-12-18', 'Old plan\n#plan');
    expect(parsePlanMeta(old)).toEqual(EMPTY_PLAN_META);
    expect(parsePlan(old)).toEqual({ title: 'Old plan', note: '', done: false });
    // The PRE-7.7.57 reader, copied exactly: standalone #plan is
    // found, and its strip leaves only the short "-x-…" tail.
    const text = buildPlanText('ဈေး', '', false, meta({ priority: 'high', repeat: 'weekly', reminderTime: '09:00' }));
    expect(/(^|\s)#plan(\s|$)/iu.test(text)).toBe(true);
    const oldClean = text.replace(/#plan-done\b/giu, '').replace(/#plan\b/giu, '')
      .replace(/[ \t]{2,}/g, ' ').trim();
    expect(oldClean).toBe('ဈေး\n -x-ph-rw-t0900'); // old note shows only this short tail
  });

  it('priority sorts high first inside every group, existing order kept', () => {
    const plan = (id: string, date: string, m: Partial<PlanMeta>, at: number, done = false) =>
      e(id, date, buildPlanText(id, '', done, meta(m)), at);
    const g = groupPlans([
      plan('low', '2026-12-18', { priority: 'low' }, 1),
      plan('none', '2026-12-18', {}, 2),
      plan('highB', '2026-12-18', { priority: 'high' }, 4),
      plan('highA', '2026-12-18', { priority: 'high' }, 3),
      plan('med', '2026-12-18', { priority: 'medium' }, 5),
      plan('upLow', '2026-12-19', { priority: 'low' }, 1),
      plan('upHigh', '2026-12-25', { priority: 'high' }, 2),
      plan('oldNone', '2026-12-10', {}, 1),
      plan('oldHigh', '2026-12-12', { priority: 'high' }, 2),
    ], '2026-12-18');
    expect(g.today.map((x) => x.id)).toEqual(['highA', 'highB', 'med', 'none', 'low']);
    expect(g.upcoming.map((x) => x.id)).toEqual(['upHigh', 'upLow']);
    expect(g.overdue.map((x) => x.id)).toEqual(['oldHigh', 'oldNone']);
    // Day list helper is stable for equal priority.
    expect(sortPlansHighFirst(g.today).map((x) => x.id)).toEqual(g.today.map((x) => x.id));
  });

  it('repeat date math: month-end, anchor, leap years, year rollover', () => {
    expect(nextPlanDate('2026-12-18', 'daily')).toBe('2026-12-19');
    expect(nextPlanDate('2026-12-31', 'daily')).toBe('2027-01-01');
    expect(nextPlanDate('2026-12-18', 'weekly')).toBe('2026-12-25');
    expect(nextPlanDate('2024-02-28', 'daily')).toBe('2024-02-29');
    expect(nextPlanDate('2026-01-31', 'monthly', 31)).toBe('2026-02-28');
    expect(nextPlanDate('2026-02-28', 'monthly', 31)).toBe('2026-03-31');
    expect(nextPlanDate('2024-01-31', 'monthly', 31)).toBe('2024-02-29');
    expect(nextPlanDate('2026-12-15', 'monthly', 15)).toBe('2027-01-15');
    expect(nextPlanDate('2024-02-29', 'yearly', 29)).toBe('2025-02-28');
    expect(nextPlanDate('2027-02-28', 'yearly', 29)).toBe('2028-02-29');
    expect(nextPlanDate('2000-01-31', 'monthly', 31)).toBe('2000-02-29'); // 2000 leap
    expect(nextPlanDate('2100-01-31', 'monthly', 31)).toBe('2100-02-28'); // 2100 not
    // Anchor: new/moved anchors on the chosen day, unmoved keeps it.
    expect(withPlanAnchor(meta({ repeat: 'monthly' }), '2026-01-31', false).anchorDay).toBe(31);
    expect(withPlanAnchor(meta({ repeat: 'monthly', anchorDay: 31 }), '2026-02-28', true).anchorDay).toBe(31);
    expect(withPlanAnchor(meta({ repeat: 'monthly', anchorDay: 31 }), '2026-02-10', false).anchorDay).toBe(10);
    expect(withPlanAnchor(meta({ repeat: 'weekly', anchorDay: 31 }), '2026-01-31', true).anchorDay).toBeNull();
  });

  it('spawn is deterministic and independent; no repeat, no spawn', () => {
    const src = e('journal_abc-123', '2026-01-31',
      buildPlanText('ငှားရမ်းခ', 'လတိုင်း', false, meta({ priority: 'high', repeat: 'monthly', reminderTime: '09:00', anchorDay: 31 })), 777);
    const a = buildNextPlanOccurrence(src)!;
    const b = buildNextPlanOccurrence({ ...src, text: togglePlanDoneText(src.text) })!;
    // Tick / untick / re-tick / second device: the SAME entry.
    expect(a).toEqual(b);
    expect(a.date).toBe('2026-02-28');
    expect(a.id).toBe(planSpawnId('journal_abc-123', '2026-02-28'));
    expect(a.id).toMatch(/^journal_rp_[a-z0-9]+_20260228$/);
    expect(a.createdAt).toBe(777);
    const spawned = e(a.id, a.date, a.text, a.createdAt);
    expect(planIsDone(spawned)).toBe(false);
    expect(parsePlan(spawned)).toEqual({ title: 'ငှားရမ်းခ', note: 'လတိုင်း', done: false });
    expect(parsePlanMeta(spawned)).toEqual(meta({ priority: 'high', repeat: 'monthly', reminderTime: '09:00', anchorDay: 31 }));
    // The chain stays deterministic and the anchor comes back.
    expect(buildNextPlanOccurrence(spawned)!.date).toBe('2026-03-31');
    expect(buildNextPlanOccurrence(spawned)!.id).not.toBe(a.id);
    // Editing the spawned entry never changes what a re-tick names.
    expect(planSpawnId(src.id, a.date)).toBe(a.id);
    expect(buildNextPlanOccurrence(e('n', '2026-12-18', buildPlanText('Once', '', false)))).toBeNull();
    expect(buildNextPlanOccurrence(e('n', '2026-12-18', 'a note'))).toBeNull();
    // The create path refuses duplicates and resurrections.
    const hook = read('../../hooks/useJournal.ts');
    expect(hook).toContain('if (deletedIdsRef.current.has(fixed.id)) return null;');
    expect(hook).toContain('if (existing) return existing;');
  });

  it('reminder due logic and the dashboard badge count', () => {
    const plan = (id: string, date: string, m: Partial<PlanMeta>, done = false) =>
      e(id, date, buildPlanText(id, '', done, meta(m)));
    const all = [
      plan('overdue', '2026-12-17', { reminderTime: '23:00' }),
      plan('todayDue', '2026-12-18', { reminderTime: '09:00' }),
      plan('todayLater', '2026-12-18', { reminderTime: '18:00' }),
      plan('todayNoTime', '2026-12-18', {}),
      plan('future', '2026-12-19', { reminderTime: '00:00' }),
      plan('done', '2026-12-17', { reminderTime: '09:00' }, true),
      e('note', '2026-12-17', 'plain note'),
    ];
    expect(duePlanReminders(all, '2026-12-18', '09:00').map((x) => x.id)).toEqual(['overdue', 'todayDue']);
    expect(duePlanReminders(all, '2026-12-18', '08:59').map((x) => x.id)).toEqual(['overdue']);
    expect(dueOpenPlanCount(all, '2026-12-18')).toBe(4); // overdue + 3 today, done/future out
  });

  it('both surfaces share fields, chips and handlers; in-app reminder only', () => {
    const sheet = read('../../components/PlannerSheetModal.tsx');
    const view = read('../../components/JournalView.tsx');
    const card = read('../../components/DayJournalCard.tsx');
    const fields = read('../../components/PlanMetaFields.tsx');
    const app = read('../../App.tsx');
    for (const src of [sheet, view]) {
      expect(src).toContain('<PlanMetaFields');
      expect(src).toContain('<PlanMetaChips lang={lang} meta={parsePlanMeta(entry)} />');
      expect(src).toContain('meta: parsePlanMeta(entry)');
      expect(src).not.toContain('overflow-x-auto');
    }
    expect(sheet).toContain('prefix="planner-sheet"');
    expect(view).toContain('prefix="journal-plan"');
    // Dropdowns, optional, 44px, 16px, honest closed-app note.
    expect(fields).toContain("<option value=\"high\">");
    expect(fields).toContain("<option value=\"yearly\">");
    expect(fields).toContain('type="time"');
    expect(fields).toContain('min-h-11');
    expect(fields).toContain('text-base');
    expect(fields).not.toMatch(/\srequired[\s>]/);
    expect(fields).not.toContain('overflow-x');
    expect(fields).toContain('App ပိတ်ထားရင် အကြောင်းကြားချက် မလာပါ');
    expect(fields).toContain('a closed app sends no notification');
    for (const w of ['မြင့်', 'အလယ်', 'နိမ့်', 'နေ့တိုင်း', 'အပတ်တိုင်း', 'လတိုင်း', 'နှစ်တိုင်း', 'သတိပေးချိန်']) {
      expect(fields).toContain(w);
    }
    // Badge: real today, hidden while locked.
    expect(card).toContain('dueOpenPlanCount(entries, getLocalDateString(new Date()))');
    expect(card).toContain('{!locked && dueCount > 0 && (');
    expect(card).toContain('data-journal-card-plan-due={dueCount}');
    // Reminder: granted only, never prompts, no push infra, PIN/off safe.
    expect(app).toContain("if (getNotificationPermissionSafe() !== 'granted') return;");
    expect(app).toContain('if (!journalEnabled || journalLocked || isLocked) return;');
    expect(app).toContain('window.setInterval(check, 60 * 1000)');
    expect(app).toContain("safeSetItem('ngwe_plan_reminders_shown'");
    const effect = app.slice(app.indexOf('In-app plan reminders only'), app.indexOf('const handleConvertPlan'));
    expect(effect).not.toContain('requestPermission');
    expect(effect).not.toContain('pushManager');
    expect(effect).not.toContain('vapid');
    expect(app).toContain('const next = buildNextPlanOccurrence(entry);');
    // No new stored field.
    const types = read('../../types.ts');
    const iface = types.slice(types.indexOf('interface JournalEntry'), types.indexOf('interface JournalTombstone'));
    expect(iface).not.toContain('plan');
    expect(iface).not.toContain('repeat');
  });

  it('version 7.7.57/466, bullets MY+EN, no admin, releasedAt untouched', () => {
    expect(CURRENT_APP_VERSION).toBe('v7.8.8');
    expect(CURRENT_BUILD_NUMBER).toBe(517);
    const v = JSON.parse(read('../../../public/version.json'));
    expect(v.version).toBe('v7.8.8');
    expect(v.buildNumber).toBe(517);
    expect(v.releasedAt).toBe('2026-12-21T08:30:00.000Z');
    expect(v.changesMy).toHaveLength(3);
    expect(v.changesEn).toHaveLength(3);
    expect(VERSION_HISTORY[0].version).toBe('v7.8.8');
    expect(VERSION_HISTORY[0].changesMy).toEqual(v.changesMy);
    expect(VERSION_HISTORY[0].changesEn).toEqual(v.changesEn);
    expect(JSON.stringify(VERSION_HISTORY[0]).toLowerCase()).not.toContain('admin');
    expect(VERSION_HISTORY[51].version).toBe('v7.7.57');
    expect(VERSION_HISTORY[51].buildNumber).toBe(466);
    expect(JSON.parse(read('../../../package.json')).version).toBe('7.8.8');
    expect(read('../../../public/sw.js')).toContain("const APP_VERSION = 'v7.8.8';");
  });
});
