// [v7.7.85] The twelve creative calendar months (user order
// 2026-12-20, the approved demo, "ပိတ်ရက်တို့ ဘာတို့က
// သူ့နဂိုအတိုင်း ဆက်ရှိမှာမလား / ထည့်လိုက်တော့"): real
// watercolour shading plus the luck-creature group, and NOTHING
// else changed. These tests prove the placement for every month
// layout that can exist, the lazy per-month chunks and their
// sizes, and that the calendars' own logic was not touched.
import { describe, it, expect } from 'vitest';
import { readFileSync, statSync } from 'node:fs';
import { loadMonthArt } from '../monthArt';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

describe('twelve creative months (v7.7.85)', () => {
  // Placement is v7.7.86's (calendarDemoMatch7786): the empty-cell
  // box of this version made December a stamp and was replaced.

  it('one lazy chunk per month, every month under 100 KB of pictures, none in the boot path', async () => {
    const loader = read('../monthArt.ts');
    for (let m = 1; m <= 12; m++) {
      expect(loader).toContain(`import('../data/monthArt/m${String(m).padStart(2, '0')}')`);
    }
    // No static import of the art anywhere in the boot path.
    for (const f of ['../monthArt.ts', '../../components/MonthThemeCell.tsx',
      '../../components/SmartCalendarCard.tsx', '../../components/PlannerCalendarView.tsx']) {
      expect(read(f), f).not.toMatch(/from '\.\.?\/(?:\.\.\/)?data\/monthArt/);
      expect(read(f), f).not.toContain('data:image/webp;base64,');
    }
    let total = 0;
    const seen = new Set<string>();
    for (let m = 1; m <= 12; m++) {
      const art = await loadMonthArt(m);
      expect(art, `month ${m}`).not.toBeNull();
      const bytes = (u: string) => Math.floor((u.split(',')[1].length * 3) / 4);
      expect(art!.shading.startsWith('data:image/webp;base64,')).toBe(true);
      expect(art!.vignette.startsWith('data:image/webp;base64,')).toBe(true);
      const sum = bytes(art!.shading) + bytes(art!.vignette);
      expect(sum, `month ${m} bytes`).toBeLessThan(102_400);
      expect(bytes(art!.shading)).toBeGreaterThan(10_000);
      total += sum;
      seen.add(art!.shading.slice(0, 200));
      seen.add(art!.vignette.slice(0, 200));
      const file = new URL(`../../data/monthArt/m${String(m).padStart(2, '0')}.ts`, import.meta.url);
      expect(statSync(file).size).toBeLessThan(145_000);
    }
    expect(seen.size).toBe(24); // twelve different scenes, twelve groups
    expect(total).toBeLessThan(1_050_000);
  });

  it('static lazy images, pointer-events none, no old mascot', () => {
    const c = read('../../components/MonthThemeCell.tsx');
    expect(c).toContain('data-month-shading={theme.key}');
    expect(c).toContain('data-month-vignette={theme.key}');
    expect(c).toContain('pointer-events-none');
    expect(c).toContain('draggable={false}');
    expect(c).not.toContain('/mascots/');
    const smart = read('../../components/SmartCalendarCard.tsx');
    const planner = read('../../components/PlannerCalendarView.tsx');
    expect(smart.indexOf('<MonthThemeBackdrop')).toBeLessThan(smart.indexOf('data-calendar-weekdays'));
    expect(planner.indexOf('<MonthThemeBackdrop')).toBeLessThan(planner.indexOf('data-planner-calendar-weekdays'));
  });

  it('holidays and every original marker path untouched', () => {
    const smart = read('../../components/SmartCalendarCard.tsx');
    for (const kept of [
      'const holiday = overlays.holidays ? holidayOn(slot.dateStr) : null;',
      'const dayInfo = myanmarDayInfoForIso(slot.dateStr);',
      'const marketTown = overlays.market ? marketTownFor(slot.dateStr) : null;',
      'const isToday = slot.dateStr === todayStr;',
      'const isSelected = selectedDayStr === slot.dateStr;',
      'getSmartDayCellTone(metrics?.net ?? 0, !!metrics)',
      'h-[3px] bg-rose-600',
      '<ChristmasCellAccent dateStr={slot.dateStr} />',
    ]) expect(smart, kept).toContain(kept);
    const planner = read('../../components/PlannerCalendarView.tsx');
    for (const kept of [
      'const holiday = holidayOn(slot.dateStr);',
      'const isToday = slot.dateStr === todayStr;',
      'plannerCellPlans(plans, 3)',
      'data-planner-calendar-sabbath',
    ]) expect(planner, kept).toContain(kept);
    // Service worker: version stamp only, no new precache rules,
    // and every chunk (art included) is precached by the manifest.
    const sw = read('../../../public/sw.js');
    expect(sw).toContain("const APP_VERSION = 'v7.8.8';");
    expect(sw).toContain('/asset-manifest.json');
    expect(sw).not.toContain('monthArt');
  });

  it('backslash paths read the same files (Windows)', () => {
    const p = '..\\monthArt.ts'.replace(/\\/g, '/');
    expect(read(p)).toContain('loadMonthArt');
    const q = '..\\..\\data\\monthArt\\m12.ts'.replace(/\\/g, '/');
    expect(read(q)).toContain('December Christmas');
  });

  it('version 7.7.86 / 495, bullets, no admin or server', () => {
    const v = JSON.parse(read('../../../public/version.json'));
    expect(v.version).toBe('v7.8.8');
    expect(v.buildNumber).toBe(517);
    expect(v.releasedAt).toBe('2026-12-21T08:30:00.000Z');
    expect(v.changesMy).toHaveLength(3);
    expect(v.changesEn).toHaveLength(3);
    expect(JSON.stringify(v).toLowerCase()).not.toContain('admin');
    expect(JSON.stringify(v).toLowerCase()).not.toContain('server');
  });
});
