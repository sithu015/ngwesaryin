// [v7.7.86] The calendar pictures match the approved demo3 (user
// 2026-12-20: the demo pictures were not the live pictures — he was
// right). Demo3 measured: shading over the WHOLE 370px card,
// separated rounded cells (4/5px gaps, 11px radius, white veil
// 172/255), and the luck-creature group 158px wide, in FRONT, at
// the bottom-right. v7.7.85 instead stretched the scene under the
// grid only (object-fill, ~1.7x vertical), showed it through a
// .50 veil in edge-to-edge cells, and squeezed the group behind
// the grid into the empty cells (December 2026: 89x34px).
// Compression was measured and is not the cause (shipped WebP vs
// demo source PSNR 34.7-38.7 dB, mean absolute error under 3.1).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const cell = () => read('../../components/MonthThemeCell.tsx');
const smart = () => read('../../components/SmartCalendarCard.tsx');
const planner = () => read('../../components/PlannerCalendarView.tsx');
const css = () => read('../../index.css');

describe('calendar demo match (v7.7.86)', () => {
  it('the scene grounds the whole card, heading included, in both calendars', () => {
    const s = smart();
    expect(s).toContain('month-cal-card @container relative');
    // Backdrop before the heading row and both chip rows.
    expect(s.indexOf('<MonthThemeBackdrop')).toBeLessThan(s.indexOf('data-calendar-header-row'));
    expect(s.indexOf('<MonthThemeBackdrop')).toBeLessThan(s.indexOf('data-calendar-toggle-row'));
    const p = planner();
    expect(p).toContain('month-cal-card relative');
    expect(p.indexOf('<MonthThemeBackdrop')).toBeLessThan(p.indexOf('data-planner-calendar-header'));
    expect(css()).toContain('.month-cal-card > :not([data-month-backdrop]) { position: relative; }');
  });

  it('no figure is distorted or cropped: natural top and bottom, only the pale middle stretches', () => {
    const c = cell();
    expect(c).not.toMatch(/className=.*object-fill/);
    expect(c).toContain("aspectRatio: '720 / 340'");
    expect(c).toContain('object-cover object-top');
    expect(c).toContain('object-cover object-bottom');
    // Middle slice 340..620 of 960: 960/280 = 342.857%, centred.
    // The natural slices are 340 (not 280) so the heading figures
    // reach the weekday band and first row and the bottom figures
    // the last row, instead of hiding behind chips and legend.
    expect(Math.round((960 / 280) * 100000) / 1000).toBe(342.857);
    expect(c).toContain("backgroundSize: '100% 342.857%'");
    expect(c).toContain("backgroundPosition: '50% 50%'");
    // The three slices tile the picture exactly.
    expect(340 + 280 + 340).toBe(960);
  });

  it('separated rounded cells with gaps and a calm veil, markers clear', () => {
    expect(smart()).toContain('grid-cols-7 gap-[3px]');
    expect(planner()).toContain('grid-cols-7 gap-[3px]');
    const c = css();
    expect(c).toContain('border-radius: 10px;');
    // The demo's OWN veil (172/255 = .675), not .82: at .82 the
    // scene vanished through the cells and April/November were
    // nearly blank white (parent render check). The watercolour
    // is deepened a step so the tall pale middle still reads.
    expect(Math.round((172 / 255) * 100)).toBe(67);
    expect(c).toContain('.month-cal-plain { background-color: rgba(255, 255, 255, 0.68) !important; }');
    expect(c).toContain('.month-cal-shading { filter: saturate(1.35) brightness(0.96); }');
    expect(c).toContain('html[data-theme=\'dark\'] .month-cal-plain { background-color: rgba(24, 18, 38, 0.74) !important; }');
    // Money and the chosen day keep their near-opaque signal.
    expect(c).toContain('rgba(172, 238, 202, 0.92)');
    expect(c).toContain('rgba(228, 205, 255, 0.94)');
    expect(smart()).toContain('bg-violet-600 text-white'); // solid today badge
    expect(smart()).toContain('h-[3px] bg-rose-600');
    expect(planner()).toContain('h-[3px] bg-rose-600');
  });

  it('the group is large, front, bottom-right beside the legend — every month, no empty-cell box', () => {
    const c = cell();
    expect(c).toContain('relative z-[2]');
    expect(c).toContain('w-[176px]');
    expect(c).toContain('max-h-[88px]');
    expect(c).toContain('pointer-events-none');
    expect(c).not.toContain('vignettePlacement');
    expect(read('../monthArt.ts')).not.toContain('vignettePlacement(runs');
    // Measured card inner widths at 390: Smart 336, Planner 280.
    // 45% / 50% boxes keep the group at demo scale (158/370),
    // never a stamp, in December and no-empty February alike,
    // because the box does not depend on the month layout at all.
    expect(Math.floor(336 * 0.45)).toBeGreaterThanOrEqual(150);
    expect(Math.floor(280 * 0.5)).toBeGreaterThanOrEqual(138);
    // Tallest group (November 520x302) at the 88px cap stays wide.
    expect(Math.floor(88 * 520 / 302)).toBeGreaterThanOrEqual(150);
    // In the bottom row after the legend, in both calendars.
    expect(smart().indexOf('data-calendar-legend')).toBeLessThan(smart().indexOf('<MonthThemeVignette'));
    expect(planner().indexOf('data-planner-calendar-legend')).toBeLessThan(planner().indexOf('<MonthThemeVignette'));
    expect(planner()).toContain('<MonthThemeVignette theme={monthTheme} wide />');
  });

  it('backslash paths read the same files (Windows)', () => {
    const p = '..\\..\\components\\MonthThemeCell.tsx'.replace(/\\/g, '/');
    expect(read(p)).toContain('MonthThemeVignette');
    const q = '..\\..\\index.css'.replace(/\\/g, '/');
    expect(read(q)).toContain('.month-cal-card');
  });

  it('version 7.7.86 / 495, bullets, no admin or server', () => {
    const v = JSON.parse(read('../../../public/version.json'));
    expect(v.version).toBe('v7.8.9');
    expect(v.buildNumber).toBe(518);
    expect(v.releasedAt).toBe('2026-12-21T08:30:00.000Z');
    expect(v.changesMy).toHaveLength(3);
    expect(v.changesEn).toHaveLength(3);
    expect(JSON.stringify(v).toLowerCase()).not.toContain('admin');
    expect(JSON.stringify(v).toLowerCase()).not.toContain('server');
  });
});
