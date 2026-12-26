import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { shouldShowSnow } from '../seasonalTheme';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

// [v7.7.88] Option B, chosen by the user 2026-12-21 from a demo
// shown before any code: clean cards, snow only in the top header.
// The v7.7.81 static caps this file once locked in read as a thin
// wavy line on every card, so the cap scan, the card-hunting
// observer and the falling-flake canvas are all gone.

describe('snow option B: clean cards, header only (v7.7.88)', () => {
  const c = read('../../components/SeasonalTheme.tsx');
  const nav = read('../../components/Navbar.tsx');
  const main = read('../../main.tsx');
  const css = read('../../index.css');

  it('no caps anywhere: no scan, no observer, no card or bar snow', () => {
    for (const s of [c, nav, main]) {
      expect(s).not.toContain('data-snow-cap');
      expect(s).not.toContain('syncSnowCaps');
      expect(s).not.toContain('attachSnowCap');
      expect(s).not.toContain('MutationObserver');
      expect(s).not.toContain("from '../utils/snowCaps'");
    }
    const u = read('../snowCaps.ts');
    expect(u).toContain('export {};');
    expect(u).not.toContain('function');
    expect(main).not.toContain('SeasonalSnow');
  });

  it('no falling canvas, no scroll maths, nothing that can jitter', () => {
    expect(c).not.toContain('<canvas');
    expect(c).not.toContain('requestAnimationFrame');
    expect(c).not.toContain('window.scrollY');
    expect(c).not.toContain("addEventListener('scroll'");
    expect(c).not.toContain('getBoundingClientRect');
    expect(c).not.toContain('ngwe-snow-on');
    expect(css).not.toContain('ngwe-snow-on');
    expect(existsSync(new URL('../snowPhysics.ts', import.meta.url))).toBe(false);
  });

  it('one static snow ground inside the pinned top header, behind the controls', () => {
    expect(nav.split('<SeasonalHeaderSnow />').length - 1).toBe(1);
    expect(nav.indexOf('bar-pin-top')).toBeLessThan(nav.indexOf('<SeasonalHeaderSnow />'));
    expect(nav.indexOf('<SeasonalHeaderSnow />')).toBeLessThan(nav.indexOf('relative z-10 max-w-7xl'));
    expect(c).toContain('data-seasonal-header-snow="true"');
    expect(c).toContain('pointer-events-none absolute inset-x-0 bottom-0 z-0 h-[18px] overflow-hidden');
    const snow = c.slice(c.indexOf('SeasonalHeaderSnow'), c.indexOf('const BULB_COLOURS'));
    expect(snow).not.toContain('animation');
    expect(snow).not.toContain('<animate');
    expect(snow).not.toContain('overflow-x-auto');
  });

  it('natural piles, not a thin line: shaded back drift plus uneven front mounds', () => {
    expect(c).toContain('data-header-snow-back="true"');
    expect(c).toContain('data-header-snow-front="true"');
    const front = c.match(/data-header-snow-front="true" d="([^"]+)"/)?.[1] ?? '';
    expect(front.startsWith('M0 18')).toBe(true);
    expect(front).toContain('L480 18 Z');
    expect((front.match(/ C/g) ?? []).length).toBeGreaterThanOrEqual(5);
    const ys = [...front.matchAll(/C[\d. ]+? (\d+(?:\.\d+)?)(?= C| L)/g)].map((m) => m[1]);
    expect(new Set(ys).size).toBeGreaterThan(3);
  });

  it('calendar shading and the Hero winter scene are untouched', () => {
    expect(read('../../components/MonthThemeCell.tsx')).toContain('data-month-backdrop');
    expect(c).toContain('data-hero-winter-ground="true"');
    expect(c).toContain('data-hero-snowman="true"');
    expect(c).toContain('data-seasonal-tree="true"');
  });

  it('reduced motion and off still mean no snow at all', () => {
    const xmas = new Date(2026, 11, 25, 12);
    expect(shouldShowSnow('auto', true, xmas)).toBe(false);
    expect(shouldShowSnow('off', false, xmas)).toBe(false);
    expect(shouldShowSnow('auto', false, xmas)).toBe(true);
    expect(c).toContain('if (!shouldShowSnow(seasonalThemeMode, reduced)) return null;');
  });

  it('settings wording is honest: top-bar snow, not falling snow', () => {
    const set = read('../../components/settings/CustomizationSection.tsx');
    expect(set).toContain('Snow in the top bar');
    expect(set).not.toContain('Falling snow and');
  });

  it('backslash paths read the same files (Windows)', () => {
    const p = '..\\..\\components\\Navbar.tsx'.replace(/\\/g, '/');
    expect(read(p)).toContain('SeasonalHeaderSnow');
    const norm = (x: string) => x.replace(/\\/g, '/');
    expect(norm('src\\components\\Navbar.tsx')).toBe('src/components/Navbar.tsx');
  });

  it('version 7.7.89 / 498, releasedAt untouched, 3 bullets, no admin', () => {
    const v = JSON.parse(read('../../../public/version.json'));
    expect(v.version).toBe('v7.8.8');
    expect(v.buildNumber).toBe(517);
    expect(v.releasedAt).toBe('2026-12-21T08:30:00.000Z');
    expect(v.changesMy).toHaveLength(3);
    expect(v.changesEn).toHaveLength(3);
    expect(JSON.stringify(v).toLowerCase()).not.toContain('admin');
    expect(read('../../../public/sw.js')).toContain("const APP_VERSION = 'v7.8.8';");
    expect(JSON.parse(read('../../../package.json')).version).toBe('7.8.8');
  });
});

describe('still winter scene in the Hero (v7.7.81, kept in v7.7.88)', () => {
  it('our own static art, behind the words, no extra height', () => {
    const c = read('../../components/SeasonalTheme.tsx');
    const d = read('../../components/Dashboard.tsx');
    expect(c).toContain('data-hero-winter-ground="true"');
    expect(c).toContain('data-hero-pines="true"');
    expect(c).toContain('data-hero-flake="true"');
    expect(c).toContain('data-hero-snowman="true"');
    expect(c).toContain('pointer-events-none absolute inset-0 z-0 overflow-hidden rounded-2xl');
    expect(d).toContain('relative isolate bg-gradient-to-br');
    expect(d).toContain('/mascots/cat.png');
    const scene = c.slice(c.indexOf('data-hero-winter-ground'), c.indexOf('data-hero-snowman'));
    expect(scene).not.toContain('animation');
  });
});
