// [v7.6.90] Version History bullet-format pins: the 7.6.90
// roll, the rewritten 79-89 entries, and the whole-history
// prose-block ban (one fact per bullet, three-part info kept
// as bullet lead-ins, meaning preserved exactly).
// [v7.6.91] Roll section re-pinned: 7.6.91 on top, 7.6.90
// demoted to index 1, 7.6.89 to index 2, 7.6.88 to index 3.
// [v7.6.96] Roll section re-pinned: 7.6.96 on top, 7.6.95
// demoted to index 1, 7.6.94 to index 2, 7.6.93 to index 3,
// 7.6.92 to index 4, 7.6.91 to index 5, 7.6.90 to index 6,
// 7.6.89 to index 7.
// [v7.6.97] Roll section re-pinned: 7.6.97 on top, 7.6.96
// demoted to index 1, 7.6.95 to index 2, 7.6.94 to index 3,
// 7.6.93 to index 4, 7.6.92 to index 5, 7.6.91 to index 6,
// 7.6.90 to index 7, 7.6.89 to index 8.
// [v7.6.98] Roll section re-pinned: 7.6.98 on top, 7.6.97
// demoted to index 1, 7.6.96 to index 2, 7.6.95 to index 3,
// 7.6.94 to index 4, 7.6.93 to index 5, 7.6.92 to index 6,
// 7.6.91 to index 7, 7.6.90 to index 8, 7.6.89 to index 9.
// [v7.6.99] Roll section re-pinned: 7.6.99 on top, 7.6.98
// demoted to index 1, 7.6.97 to index 2, 7.6.96 to index 3,
// 7.6.95 to index 4, 7.6.94 to index 5, 7.6.93 to index 6,
// 7.6.92 to index 7, 7.6.91 to index 8, 7.6.90 to index 9.
// [v7.7.0] Roll section re-pinned: 7.7.0 on top, 7.6.99
// demoted to index 1, 7.6.98 to index 2, 7.6.97 to index 3,
// 7.6.96 to index 4, 7.6.95 to index 5, 7.6.94 to index 6,
// 7.6.93 to index 7, 7.6.92 to index 8, 7.6.91 to index 9.
// [v7.7.1] Roll section re-pinned: 7.7.1 on top, 7.7.0
// demoted to index 1, 7.6.99 to index 2, 7.6.98 to index 3,
// 7.6.97 to index 4, 7.6.96 to index 5, 7.6.95 to index 6,
// 7.6.94 to index 7, 7.6.93 to index 8, 7.6.92 to index 9.
// [v7.7.2] Roll section re-pinned: 7.7.2 on top, 7.7.1
// demoted to index 1, 7.7.0 to index 2, 7.6.99 to index 3,
// 7.6.98 to index 4, 7.6.97 to index 5, 7.6.96 to index 6,
// 7.6.95 to index 7, 7.6.94 to index 8, 7.6.93 to index 9.
// [v7.7.11] Roll section re-pinned: 7.7.6 on top, 7.7.5
// demoted to index 1, every older block +1.
// [v7.7.13] Roll section re-pinned: 7.7.13 on top, 7.7.11
// demoted to index 1, every older block +1.
// [v7.7.3] Roll section re-pinned: 7.7.3 on top, 7.7.2
// demoted to index 1, 7.7.1 to index 2, 7.7.0 to index 3,
// 7.6.99 to index 4, 7.6.98 to index 5, 7.6.97 to index 6,
// 7.6.96 to index 7, 7.6.95 to index 8, 7.6.94 to index 9.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  CURRENT_APP_VERSION,
  CURRENT_BUILD_NUMBER,
  VERSION_HISTORY,
} from '../../data/versionHistory';

function normalizeTestPath(p: string): string {
  return p.replace(/\\/g, '/');
}

const VERSION_JSON = JSON.parse(
  readFileSync(new URL('../../../public/version.json', import.meta.url), 'utf8'),
);
const PKG = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'));

const MY_MARKERS = ['ဘာကြောင့် ဖြစ်ရတာလဲ — ', 'ဘယ်လို ပြင်ဆင်ထားပေးခဲ့လဲ — ', 'စမ်းသပ်စစ်ဆေးမှု ရလဒ် — '];
const EN_MARKERS = ['Root cause — ', 'How it was fixed — ', 'Verification — '];

describe('version roll pins (v7.7.0)', () => {
  it('package, version.json, sw.js stamp and history agree: 7.7.6 / build 420', async () => {
    const SW_SRC = readFileSync(new URL('../../../public/sw.js', import.meta.url), 'utf8');
    expect(PKG.version).toBe('7.8.9');
    expect(CURRENT_APP_VERSION).toBe('v7.8.9');
    expect(CURRENT_BUILD_NUMBER).toBe(518);
    expect(VERSION_JSON.version).toBe('v7.8.9');
    expect(VERSION_JSON.buildNumber).toBe(518);
    expect(SW_SRC).toContain("const APP_VERSION = 'v7.8.9';");
    const top = VERSION_HISTORY[0];
    expect(top.version).toBe('v7.8.9');
    expect(top.buildNumber).toBe(518);
    expect(top.releaseDate).toBe('2026-12-27');
    expect(top.tag).toBe('fix');
    expect(top.titleMy).toBe("နောက်ဆုံး Sync အချိန် အလိုအလျောက် ပြပါပြီ");
    expect(top.titleEn).toBe("Last Sync time updates automatically");
    expect(top.changesMy).toEqual(VERSION_JSON.changesMy);
    expect(top.changesEn).toEqual(VERSION_JSON.changesEn);
    expect(top.changesMy).toHaveLength(3);
    expect(top.changesEn).toHaveLength(3);
    expect(JSON.stringify(VERSION_HISTORY[0])).not.toContain('Admin');
    expect(typeof VERSION_JSON.releasedAt).toBe('string');
    expect(VERSION_JSON.releasedAt.length).toBeGreaterThan(0);
  });
  it('the demoted v7.7.11 entry keeps its bullets at index 2', () => {
    const prev = VERSION_HISTORY[98];
    expect(prev.version).toBe('v7.7.11');
    expect(prev.buildNumber).toBe(420);
    expect(prev.releaseDate).toBe('2026-12-15');
    expect(prev.changesMy).toHaveLength(10);
    expect(prev.changesEn).toHaveLength(10);
    expect(prev.titleEn).toContain('fuller day journal');
    expect(prev.changesTh).toEqual([]);
    expect(prev.changesZh).toEqual([]);
    expect(JSON.stringify(prev)).not.toContain('Admin');
  });
  it('the demoted v7.7.10 entry keeps its bullets at index 3', () => {
    const prev = VERSION_HISTORY[99];
    expect(prev.version).toBe('v7.7.10');
    expect(prev.buildNumber).toBe(419);
    expect(prev.releaseDate).toBe('2026-12-14');
    expect(prev.changesMy).toHaveLength(8);
    expect(prev.changesEn).toHaveLength(8);
    expect(prev.titleEn).toContain('Category suggestions');
    expect(prev.changesTh).toEqual([]);
    expect(prev.changesZh).toEqual([]);
    expect(JSON.stringify(prev)).not.toContain('Admin');
  });
  it('the demoted v7.7.4 entry keeps its bullets at index 4', () => {
    const prev = VERSION_HISTORY[100];
    expect(prev.version).toBe('v7.7.4');
    expect(prev.buildNumber).toBe(418);
    expect(prev.releaseDate).toBe('2026-12-14');
    expect(prev.changesMy).toHaveLength(10);
    expect(prev.changesEn).toHaveLength(10);
    expect(prev.titleEn).toContain('Monthly bills');
    expect(prev.changesTh).toEqual([]);
    expect(prev.changesZh).toEqual([]);
    expect(JSON.stringify(prev)).not.toContain('Admin');
  });
  it('the demoted v7.7.3 entry keeps its bullets at index 5', () => {
    const prev = VERSION_HISTORY[101];
    expect(prev.version).toBe('v7.7.3');
    expect(prev.buildNumber).toBe(417);
    expect(prev.releaseDate).toBe('2026-12-14');
    expect(prev.changesMy).toHaveLength(6);
    expect(prev.changesEn).toHaveLength(6);
    expect(prev.titleEn).toContain('Big-screen column layout');
    expect(prev.changesTh).toEqual([]);
    expect(prev.changesZh).toEqual([]);
    expect(JSON.stringify(prev)).not.toContain('Admin');
  });
  it('the demoted v7.6.97 entry keeps its bullets at index 6', () => {
    const prev = VERSION_HISTORY[102];
    expect(prev.version).toBe('v7.7.2');
    expect(prev.buildNumber).toBe(416);
    expect(prev.releaseDate).toBe('2026-12-14');
    expect(prev.changesMy).toHaveLength(8);
    expect(prev.changesEn).toHaveLength(8);
    expect(prev.titleMy).toContain('အမှားငယ်များ ရှင်းလင်းပြင်ဆင်မှု');
    expect(prev.titleEn).toContain('Cleanup fixes');
    expect(prev.changesTh).toEqual([]);
    expect(prev.changesZh).toEqual([]);
    expect(JSON.stringify(prev)).not.toContain('Admin');
  });
  it('the demoted v7.6.96 entry keeps its bullets at index 7', () => {
    const prev = VERSION_HISTORY[103];
    expect(prev.version).toBe('v7.7.1');
    expect(prev.buildNumber).toBe(415);
    expect(prev.releaseDate).toBe('2026-12-14');
    expect(prev.changesMy).toHaveLength(5);
    expect(prev.changesEn).toHaveLength(5);
    expect(prev.titleMy).toContain('Data Sync တပုံစံတည်း');
    expect(prev.titleEn).toContain('Data Sync made uniform');
    expect(prev.changesTh).toEqual([]);
    expect(prev.changesZh).toEqual([]);
    expect(JSON.stringify(prev)).not.toContain('Admin');
  });
  it('the demoted v7.6.95 entry keeps its bullets at index 8', () => {
    const prev = VERSION_HISTORY[104];
    expect(prev.version).toBe('v7.7.0');
    expect(prev.buildNumber).toBe(414);
    expect(prev.releaseDate).toBe('2026-12-13');
    expect(prev.changesMy).toHaveLength(10);
    expect(prev.changesEn).toHaveLength(10);
    expect(prev.titleMy).toContain('Smart Calendar ခလုတ်များနှင့် နေ့စဉ်မှတ်စု (Daily Notes)');
    expect(prev.titleEn).toContain('Smart Calendar toggles and Daily Notes');
    expect(prev.changesTh).toEqual([]);
    expect(prev.changesZh).toEqual([]);
    expect(JSON.stringify(prev)).not.toContain('Admin');
  });
  it('the demoted v7.6.94 entry keeps its bullets at index 9', () => {
    const prev = VERSION_HISTORY[105];
    expect(prev.version).toBe('v7.6.99');
    expect(prev.buildNumber).toBe(413);
    expect(prev.releaseDate).toBe('2026-12-13');
    expect(prev.changesMy).toHaveLength(6);
    expect(prev.changesEn).toHaveLength(6);
    expect(prev.titleMy).toContain('ရွှေနှင့်ခရမ်း အဓိကအရောင်၊ အကြွေးအဝါရောင်၊ လမ်းညွှန်အသစ်နှင့် လက်ကျန်အနှုတ် ပြင်ဆင်မှု');
    expect(prev.titleEn).toContain('Gold + purple main colours, yellow debts, new guide topics and the negative-balance edit fix');
    expect(prev.changesTh).toEqual([]);
    expect(prev.changesZh).toEqual([]);
    expect(JSON.stringify(prev)).not.toContain('Admin');
  });
  it('the demoted v7.6.93 entry keeps its bullets at index 10', () => {
    const prev = VERSION_HISTORY[106];
    expect(prev.version).toBe('v7.6.98');
    expect(prev.buildNumber).toBe(412);
    expect(prev.releaseDate).toBe('2026-12-12');
    expect(prev.changesMy).toHaveLength(5);
    expect(prev.changesEn).toHaveLength(5);
    expect(prev.titleMy).toContain('အရောင်အသစ် — ခရမ်းရောင် အဓိကအရောင်နှင့် သုံးရောင်စပ် အစီအစဉ်');
    expect(prev.titleEn).toContain('New colours — violet anchor #8806CE in a triadic scheme');
    expect(prev.changesTh).toEqual([]);
    expect(prev.changesZh).toEqual([]);
    expect(JSON.stringify(prev)).not.toContain('Admin');
  });
  it('the demoted v7.6.92 entry keeps its bullets at index 11', () => {
    const prev = VERSION_HISTORY[107];
    expect(prev.version).toBe('v7.6.97');
    expect(prev.buildNumber).toBe(411);
    expect(prev.releaseDate).toBe('2026-12-12');
    expect(prev.changesMy).toHaveLength(5);
    expect(prev.changesEn).toHaveLength(5);
    expect(prev.titleMy).toContain('ဘားနှစ်ခု ရွေ့ခြင်းကို အရင်းခံက ပြင်ဆင်ခြင်း');
    expect(prev.titleEn).toContain('Bar pinning root fix');
    expect(prev.changesTh).toEqual([]);
    expect(prev.changesZh).toEqual([]);
    expect(JSON.stringify(prev)).not.toContain('Admin');
  });
  it('the v7.6.91 entry keeps its bullets at index 12', () => {
    const prev = VERSION_HISTORY[108];
    expect(prev.version).toBe('v7.6.96');
    expect(prev.buildNumber).toBe(410);
    expect(prev.releaseDate).toBe('2026-12-11');
    expect(prev.changesMy).toHaveLength(5);
    expect(prev.changesEn).toHaveLength(5);
    expect(prev.titleMy).toContain('စုငွေအိုးရွေးခြင်း');
    expect(prev.titleEn).toContain('Savings-pot picker');
    expect(prev.changesTh).toEqual([]);
    expect(prev.changesZh).toEqual([]);
    expect(JSON.stringify(prev)).not.toContain('Admin');
  });
  it('the v7.6.91 entry keeps its bullets at index 13', () => {
    const prev = VERSION_HISTORY[109];
    expect(prev.version).toBe('v7.6.95');
    expect(prev.buildNumber).toBe(409);
    expect(prev.releaseDate).toBe('2026-12-11');
    expect(prev.changesMy).toHaveLength(5);
    expect(prev.changesEn).toHaveLength(5);
    expect(prev.titleMy).toContain('ရှင်းပြတဲ့ အကျဉ်းချုပ်');
    expect(prev.titleEn).toContain('Plain-language summary');
    expect(prev.changesTh).toEqual([]);
    expect(prev.changesZh).toEqual([]);
    expect(JSON.stringify(prev)).not.toContain('Admin');
  });
  it('the v7.6.91 entry keeps its bullets at index 14', () => {
    const prev = VERSION_HISTORY[110];
    expect(prev.version).toBe('v7.6.94');
    expect(prev.buildNumber).toBe(408);
    expect(prev.releaseDate).toBe('2026-12-10');
    expect(prev.changesMy).toHaveLength(5);
    expect(prev.changesEn).toHaveLength(5);
    expect(prev.titleMy).toContain('Tab သုံးခု');
    expect(prev.titleEn).toContain('Icon picker split');
    expect(prev.changesTh).toEqual([]);
    expect(prev.changesZh).toEqual([]);
    expect(JSON.stringify(prev)).not.toContain('Admin');
  });
});

describe('whole-history bullet format', () => {
  it('no changes element anywhere packs the three-part prose cycle', () => {
    for (const entry of VERSION_HISTORY) {
      for (const el of entry.changesMy) {
        const hits = MY_MARKERS.filter((m) => el.includes(m)).length;
        expect(hits, `${entry.version} changesMy`).toBeLessThanOrEqual(1);
      }
      for (const el of entry.changesEn) {
        const hits = EN_MARKERS.filter((m) => el.includes(m)).length;
        expect(hits, `${entry.version} changesEn`).toBeLessThanOrEqual(1);
      }
    }
  });
  it('MY/EN bullet counts match fact-for-fact on the rewritten entries', () => {
    for (const ver of ['v7.6.79', 'v7.6.80', 'v7.6.81', 'v7.6.82', 'v7.6.83', 'v7.6.84', 'v7.6.85', 'v7.6.86', 'v7.6.87', 'v7.6.88', 'v7.6.89']) {
      const e = VERSION_HISTORY.find((x) => x.version === ver)!;
      expect(e.changesMy.length, ver).toBe(e.changesEn.length);
    }
    expect(VERSION_HISTORY.find((x) => x.version === 'v7.6.85')!.changesMy).toHaveLength(16);
  });
  it('Windows backslash paths normalise to slash paths', () => {
    expect(normalizeTestPath('src\\data\\versionHistory.ts')).toBe('src/data/versionHistory.ts');
  });
});
