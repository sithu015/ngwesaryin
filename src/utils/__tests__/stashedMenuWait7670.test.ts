// [v7.6.70] A stashed menu candidate must be VISIBLE: when the
// shop-details prompt for its shop is dismissed, or the shop was
// already dismissed so no prompt will ever open, the user is told
// the menu update is waiting — otherwise a two-shop save reads as
// "only one shop updated". The queue, resolution order, gating and
// stash semantics are UNCHANGED; only the notice is new.
//
// Pure-helper tests + source-text wiring assertions (the repo
// pattern). Source reads use `new URL` — NO path comparisons.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { stashedMenuWaitNames } from '../shopMenuUpdate';
import {
  VERSION_HISTORY,
  CURRENT_APP_VERSION,
  CURRENT_BUILD_NUMBER,
} from '../../data/versionHistory';

const read = (rel: string) =>
  readFileSync(new URL(rel, import.meta.url), 'utf8');
const APP_SRC = read('../../App.tsx');
const HOOK_SRC = read('../../hooks/useShopMenuPrompts.ts');
const SW_SRC = read('../../../public/sw.js');
const VERSION_JSON = JSON.parse(read('../../../public/version.json'));

describe('stashedMenuWaitNames (v7.6.70)', () => {
  it('a dismissed details prompt names the stashed shop', () => {
    expect(
      stashedMenuWaitNames(['Mr. Chef'], new Set(), 'Mr. Chef'),
    ).toEqual(['Mr. Chef']);
  });

  it('a dismissed prompt for a shop with no stash names nothing', () => {
    expect(
      stashedMenuWaitNames(['ဇာမဏီ'], new Set(), 'Mr. Chef'),
    ).toEqual([]);
  });

  it('no stash names nothing, even when a prompt is dismissed', () => {
    expect(stashedMenuWaitNames([], new Set(), 'Mr. Chef')).toEqual([]);
  });

  it('details filled means no toast: no prompt name and nothing dismissed', () => {
    expect(stashedMenuWaitNames(['Mr. Chef'], new Set())).toEqual([]);
  });

  it('at stash time, an already-dismissed shop is named', () => {
    expect(
      stashedMenuWaitNames(['Mr. Chef'], new Set(['mr. chef'])),
    ).toEqual(['Mr. Chef']);
  });

  it('at stash time, two dismissed stashed shops are both named, in stash order', () => {
    expect(
      stashedMenuWaitNames(
        ['ဇာမဏီ', 'Mr. Chef'],
        new Set(['mr. chef', 'ဇာမဏီ']),
      ),
    ).toEqual(['ဇာမဏီ', 'Mr. Chef']);
  });

  it('at stash time, a shop that was never dismissed is not named', () => {
    expect(
      stashedMenuWaitNames(['ဇာမဏီ', 'Mr. Chef'], new Set(['mr. chef'])),
    ).toEqual(['Mr. Chef']);
  });

  it('folded-name matching: Myanmar digits fold the same way', () => {
    expect(
      stashedMenuWaitNames(['ဆိုင် ၇'], new Set(), 'ဆိုင် 7'),
    ).toEqual(['ဆိုင် 7']);
    expect(
      stashedMenuWaitNames(['ဆိုင် ၇'], new Set(['ဆိုင် 7'])),
    ).toEqual(['ဆိုင် ၇']);
  });

  it('blank and whitespace-padded names are ignored / trimmed', () => {
    expect(
      stashedMenuWaitNames(['  ', ' Mr. Chef '], new Set(), 'Mr. Chef'),
    ).toEqual(['Mr. Chef']);
  });
});

describe('stashed-candidate notice wiring (v7.6.70 source)', () => {
  it('App imports the pure helper', () => {
    expect(APP_SRC).toContain('stashedMenuWaitNames');
    expect(HOOK_SRC).toContain('stashedMenuWaitNames,');
  });

  it('the drain names an already-dismissed shop right after stashing', () => {
    const stashIdx = HOOK_SRC.indexOf('stashMenuCandidate(candidate);');
    expect(stashIdx).toBeGreaterThan(-1);
    const window = HOOK_SRC.slice(stashIdx, stashIdx + 600);
    expect(window).toContain('stashedMenuWaitNames(');
    expect(window).toContain('loadShopDetailDismissedKeys()');
    expect(window).toContain('showStashedMenuWaitToast(');
  });

  it('both details-prompt dismiss handlers name the wait for the dismissed name', () => {
    expect(HOOK_SRC.split('showStashedMenuWaitToast(').length + APP_SRC.split('showStashedMenuWaitToast(').length - 2).toBe(3);
    const laterIdx = APP_SRC.indexOf('onLater={(name) => {');
    const laterWindow = APP_SRC.slice(laterIdx, laterIdx + 800);
    expect(laterWindow).toContain('stashedMenuWaitNames(');
    expect(laterWindow).toContain('name,');
    const notNowIdx = APP_SRC.indexOf('onNotNow={(name) => {');
    const notNowWindow = APP_SRC.slice(notNowIdx, notNowIdx + 800);
    expect(notNowWindow).toContain('stashedMenuWaitNames(');
    expect(notNowWindow).toContain('name,');
  });

  it('the toast wording names the shop, in both languages', () => {
    expect(HOOK_SRC).toContain(
      'ဆိုင်ရဲ့ Menu Update က စောင့်နေပါတယ် — ဆိုင်အသေးစိတ် ဖြည့်ပြီးမှ Update လုပ်လို့ရပါမယ်။',
    );
    expect(HOOK_SRC).toContain(
      'Menu update for {0} is waiting — fill in the shop details to update it.',
    );
  });

  it('resolution, gating and stash semantics are untouched', () => {
    expect(HOOK_SRC).toContain('resolveMenuShop(candidate.shopName,');
    expect(HOOK_SRC).toContain('shouldOfferMenuUpdate({');
    expect(HOOK_SRC).toContain('const stashMenuCandidate = (candidate: StashedMenuCandidate) => {');
  });
});

// ---------- Version bump to v7.6.70 (build 384) ----------

describe('Version bump to v7.6.70 (build 384)', () => {
  it('version constants and history entry match version.json', () => {
    expect(CURRENT_APP_VERSION).toBe('v7.6.85');
    expect(CURRENT_BUILD_NUMBER).toBe(399);
    expect(VERSION_JSON.version).toBe('v7.6.85');
    expect(VERSION_JSON.buildNumber).toBe(399);
    const entry = VERSION_HISTORY[0];
    expect(entry.version).toBe('v7.6.85');
    expect(entry.buildNumber).toBe(399);
    expect(entry.releaseDate).toBe('2026-12-05');
    expect(entry.tag).toBe('feature');
    expect(entry.titleMy).toBe("အက်ပ်ကို ထိုင်း နှင့် တရုတ် ဘာသာစကားဖြင့် သုံးနိုင်ပါပြီ");
    expect(entry.titleEn).toBe("The app now works in Thai and Chinese");
    expect(entry.changesMy).toEqual(VERSION_JSON.changesMy);
    expect(entry.changesEn).toEqual(VERSION_JSON.changesEn);
    expect(entry.changesMy).toHaveLength(14);
    expect(entry.changesEn).toHaveLength(14);
  });

  it('change log has no Admin content and releasedAt is present-only', () => {
    expect(VERSION_JSON.changesMy.join(' ')).not.toContain('Admin');
    expect(VERSION_JSON.changesEn.join(' ')).not.toContain('Admin');
    expect(JSON.stringify(VERSION_HISTORY[0])).not.toContain('Admin');
    expect(typeof VERSION_JSON.releasedAt).toBe('string');
    expect(VERSION_JSON.releasedAt.length).toBeGreaterThan(0);
  });

  it('the service-worker stamp moved to v7.6.70', () => {
    expect(SW_SRC).toContain("const APP_VERSION = 'v7.6.85';");
  });
});
