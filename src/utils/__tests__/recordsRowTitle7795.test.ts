// [v7.8.0] Records row title squeeze (user screenshot 2026-12-22):
// the category title and the sub-category chip share one flex-wrap
// line, but the title was flex-1 (flex-basis 0) + min-w-0 while the
// chip was shrink-0, so a long chip (စက်သုံးဆီ (ဓာတ်ဆီ/ဒီဇယ်)) stayed
// on the line and crushed the title (ယာဉ်စီမံခန့်ခွဲမှု) to a few px,
// stacking Burmese syllable-by-syllable vertically. The title is now
// basis-auto (natural width) so flex-wrap drops the chip below
// whenever title + chip do not fit side by side; the chip is capped
// at the column width and ellipsises with the full name in title.
// These pins FAIL on the v7.7.94 tree and PASS on the fixed tree.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  CURRENT_APP_VERSION,
  CURRENT_BUILD_NUMBER,
  VERSION_HISTORY,
} from '../../data/versionHistory';

const normPath = (p: string) => p.replace(/\\/g, '/');
const read = (rel: string) =>
  readFileSync(new URL(normPath(rel), import.meta.url), 'utf8').replace(/\r\n/g, '\n');

const TX = read('../../components/TransactionsView.tsx');
const SEARCH = read('../../components/GlobalSearchModal.tsx');
const DASH = read('../../components/Dashboard.tsx');
const RECCAL = read('../../components/RecordsCalendar.tsx');
const SMARTCAL = read('../../components/SmartCalendarCard.tsx');
const DETAIL = read('../../components/TransactionDetailModal.tsx');

/** The JSX block around the first occurrence of `marker`. */
function around(srcText: string, marker: string, before = 700, after = 900): string {
  const i = srcText.indexOf(marker);
  expect(i, `marker not found: ${marker}`).toBeGreaterThan(-1);
  return srcText.slice(Math.max(0, i - before), i + after);
}

describe('Records row Line 1 cannot squeeze the title (v7.8.0)', () => {
  const line1 = around(TX, 'getCategoryDisplayName(lineCatId, categories, lang)', 1400, 1100);

  it('title is basis-auto with normal wrapping, never basis-0 flex-1', () => {
    expect(line1).toContain(
      'className="font-bold text-sm sm:text-base text-slate-900 min-w-0 flex-[1_1_auto] break-words"',
    );
    // The exact pre-fix squeeze class must not come back on the title.
    expect(line1).not.toContain('text-slate-900 min-w-0 flex-1"');
    // Burmese titles must never break letter-by-letter.
    expect(line1).not.toContain('break-all');
  });

  it('the Line 1 container still wraps, so the chip can drop below', () => {
    expect(line1).toContain('className="flex items-center gap-2 min-w-0 flex-wrap"');
  });

  it('chip is capped at the column width, ellipsises, full name in title', () => {
    expect(line1).toContain('border-slate-200 shrink-0 max-w-full"');
    expect(line1).toContain('title={nameOf(subCat, lang)}');
    expect(line1).toContain('<span className="min-w-0 truncate">{nameOf(subCat, lang)}</span>');
  });

  it('Line 3 shop pill and note cannot overflow the column either', () => {
    const shop = around(TX, 'title={attribution.shopName}', 400, 500);
    expect(shop).toContain('border-emerald-300 shrink-0 max-w-full"');
    expect(shop).toContain('<span className="min-w-0 truncate">{attribution.shopName}</span>');
    expect(TX).toContain('<span className="text-slate-600 italic text-[11px] min-w-0 break-words">');
  });

  it('shared-adder chip, actions and amount lines are preserved', () => {
    expect(TX).toContain('<SharedAdderChip record={t} wallet={wallet} lang={lang} viewerUid={user?.uid} />');
    expect(TX).toContain('getTransactionSyncStatus(t, cloudTxIds)');
    expect(TX).toContain('onEditTransaction(t)');
  });
});

describe('global search row carries the same guard (v7.8.0)', () => {
  const row = around(SEARCH, 'nameOf(cat, lang) || t.category', 900, 1400);

  it('title is basis-auto, chips capped + ellipsised with full names', () => {
    expect(row).toContain(
      'className="font-semibold text-xs sm:text-sm text-slate-900 truncate min-w-0 flex-[1_1_auto]"',
    );
    expect(row).toContain('border-violet-200/80 max-w-full"');
    expect(row).toContain('bg-slate-100 text-slate-600 font-medium max-w-full"');
    expect(row).toContain('title={nameOf(subCat, lang)}');
    expect(row).toContain('<span className="min-w-0 truncate">{nameOf(subCat, lang)}</span>');
    expect(row).not.toContain('break-all');
  });

  it('shared-adder chip still rides the search row', () => {
    expect(SEARCH).toContain('<SharedAdderChip record={t} wallet={wallet} lang={lang} />');
  });
});

describe('surfaces that were already safe stay that way (v7.8.0)', () => {
  it('Dashboard day list: single-line truncate title, adder chip present', () => {
    expect(DASH).toContain('<span className="block truncate text-xs font-semibold text-slate-800">{title}</span>');
    expect(DASH).toContain('<SharedAdderChip record={transaction} wallet={wallet} lang={lang} />');
  });

  it('RecordsCalendar day list: truncate title in a min-w-0 flex-1 column', () => {
    expect(RECCAL).toContain('<div className="min-w-0 flex-1">');
    expect(RECCAL).toContain('<div className="text-[13px] font-bold text-slate-900 truncate">');
  });

  it('SmartCalendar day table: table-fixed, break-words title, adder chip', () => {
    expect(SMARTCAL).toContain('table-fixed');
    expect(SMARTCAL).toContain('<div className="font-bold text-slate-900 break-words leading-snug">');
    expect(SMARTCAL).toContain('<SharedAdderChip record={t} wallet={txWallet} lang={lang} />');
  });

  it('detail header: full-width break-words title, no chip beside it', () => {
    expect(DETAIL).toContain('<h3 className="font-bold text-slate-900 text-base break-words">');
  });
});

describe('version agreement (v7.8.0)', () => {
  it('package, version.json, sw.js and history agree: 7.8.0 / build 509', () => {
    const PKG = JSON.parse(read('../../../package.json'));
    const VJ = JSON.parse(read('../../../public/version.json'));
    const SW = read('../../../public/sw.js');
    expect(PKG.version).toBe('7.8.9');
    expect(CURRENT_APP_VERSION).toBe('v7.8.9');
    expect(CURRENT_BUILD_NUMBER).toBe(518);
    expect(VJ.version).toBe('v7.8.9');
    expect(VJ.buildNumber).toBe(518);
    // releasedAt untouched by this version (per-machine dynamic value).
    expect(VJ.releasedAt).toBe('2026-12-21T08:30:00.000Z');
    expect(SW).toContain("const APP_VERSION = 'v7.8.9';");
    expect(SW).toContain("const ICON_CACHE_NAME = 'ngwesaryin-icons-v1';");
    const top = VERSION_HISTORY[0];
    expect(top.version).toBe('v7.8.9');
    expect(top.buildNumber).toBe(518);
    expect(top.changesMy).toEqual(VJ.changesMy);
    expect(top.changesEn).toEqual(VJ.changesEn);
    expect(top.changesMy).toHaveLength(3);
    expect(top.changesEn).toHaveLength(3);
    const all = [...top.changesMy, ...top.changesEn].join(' ').toLowerCase();
    expect(all).not.toContain('admin');
    expect(all).not.toContain('server');
    // The demoted v7.7.94 entry is intact directly below.
    expect(VERSION_HISTORY[15].version).toBe('v7.7.94');
    expect(VERSION_HISTORY[15].buildNumber).toBe(503);
  });

  it('backslash paths read identically (Windows leg)', () => {
    expect(normPath('..\\..\\components\\TransactionsView.tsx')).toBe(
      '../../components/TransactionsView.tsx',
    );
    expect(read('..\\..\\components\\TransactionsView.tsx')).toContain('flex-[1_1_auto]');
  });
});
