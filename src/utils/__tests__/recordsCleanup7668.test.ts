// [v7.6.68] Records cleanup: the month strip is dead (drop down +
// picker sheet), the slim bar below the card is gone (Filter
// button in the card, search first row of the sheet), the notice
// bar is deleted, and the card-header wallet button shows the
// wallet NAME when there is exactly one wallet in total.
// Two user corrections (2026-12-01 14:47) are pinned here:
// (1) the drop-down label shows EXACTLY ONE thing — All shows
// All, a picked month shows that month, never "All · December
// 2026"; (2) one wallet in total -> its name on the top button.
// Source-text assertions (no test renderer in this repo; vitest
// node env). [Windows-path rule] No filesystem-path string
// comparisons in this file: sources are read via
// new URL(..., import.meta.url).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { getMonthDropdownLabel } from '../../utils/monthDropdownLabel';
import { getWalletHeaderLabel } from '../../utils/walletHeaderLabel';
import type { Wallet } from '../../types';

// [v7.7.93] Minimal wallet for label tests (the helper now takes
// the scoped wallet list, not a count).
const wl = (name: string, nameEn: string): Wallet =>
  ({ id: name || 'x', name, nameEn, balance: 0, color: '', icon: '' }) as Wallet;
import {
  VERSION_HISTORY,
  CURRENT_APP_VERSION,
  CURRENT_BUILD_NUMBER,
} from '../../data/versionHistory';

const TX_SRC = readFileSync(
  new URL('../../components/TransactionsView.tsx', import.meta.url),
  'utf8',
);
const PICKER_SRC = readFileSync(
  new URL('../../components/MonthPickerSheet.tsx', import.meta.url),
  'utf8',
);
const DROPDOWN_SRC = readFileSync(
  new URL('../../utils/monthDropdownLabel.ts', import.meta.url),
  'utf8',
);
const WALLET_LABEL_SRC = readFileSync(
  new URL('../../utils/walletHeaderLabel.ts', import.meta.url),
  'utf8',
);
const VERSION_JSON = JSON.parse(
  readFileSync(new URL('../../../public/version.json', import.meta.url), 'utf8'),
);

describe('month drop-down label: exactly one thing (v7.6.68 correction 1)', () => {
  it('All scope shows All only, never the combined label', () => {
    expect(getMonthDropdownLabel('all', '2026-12', 'my')).toBe('အားလုံး');
    expect(getMonthDropdownLabel('all', '2026-12', 'en')).toBe('All');
    expect(getMonthDropdownLabel('all', '2026-10', 'my')).toBe('အားလုံး');
  });

  it('a picked month shows that month only', () => {
    expect(getMonthDropdownLabel('specific_month', '2026-12', 'my')).toBe('ဒီဇင်ဘာ 2026');
    expect(getMonthDropdownLabel('specific_month', '2026-12', 'en')).toBe('December 2026');
    expect(getMonthDropdownLabel('specific_month', '2026-10', 'my')).toBe('အောက်တိုဘာ 2026');
    expect(getMonthDropdownLabel('specific_month', '2026-10', 'en')).toBe('October 2026');
    expect(getMonthDropdownLabel('specific_month', '2026-02', 'my')).toBe('ဖေဖော်ဝါရီ 2026');
  });

  it('other scopes show their own option label, emoji stripped', () => {
    expect(getMonthDropdownLabel('this_month', '2026-12', 'my')).toBe('ယခုလ');
    expect(getMonthDropdownLabel('this_month', '2026-12', 'en')).toBe('This Month');
    expect(getMonthDropdownLabel('last_month', '2026-12', 'my')).toBe('ပြီးခဲ့သောလ');
    expect(getMonthDropdownLabel('last_month', '2026-12', 'en')).toBe('Last Month');
    expect(getMonthDropdownLabel('this_week', '2026-12', 'my')).toBe('ဒီအပတ်');
    expect(getMonthDropdownLabel('this_week', '2026-12', 'en')).toBe('This Week');
    expect(getMonthDropdownLabel('today', '2026-12', 'my')).toBe('ဒီနေ့');
    expect(getMonthDropdownLabel('today', '2026-12', 'en')).toBe('Today');
    expect(getMonthDropdownLabel('yesterday', '2026-12', 'my')).toBe('မနေ့က');
    expect(getMonthDropdownLabel('yesterday', '2026-12', 'en')).toBe('Yesterday');
    expect(getMonthDropdownLabel('specific_date', '2026-12', 'my')).toBe('သတ်မှတ်ရက်');
    expect(getMonthDropdownLabel('specific_date', '2026-12', 'en')).toBe('Specific Date');
    expect(getMonthDropdownLabel('custom_range', '2026-12', 'my')).toBe('ရက်အပိုင်းအခြား');
    expect(getMonthDropdownLabel('custom_range', '2026-12', 'en')).toBe('Custom Range');
  });

  it('an unknown scope falls back to the month label, never blank', () => {
    expect(getMonthDropdownLabel('bogus', '2026-12', 'my')).toBe('ဒီဇင်ဘာ 2026');
    expect(getMonthDropdownLabel('bogus', '2026-12', 'en')).toBe('December 2026');
  });

  it('the helper is the single label source used by the card', () => {
    expect(TX_SRC).toContain('getMonthDropdownLabel(timeFilter, selectedMonthPrefix, lang)');
    expect(TX_SRC).toContain('data-month-dropdown');
    expect(DROPDOWN_SRC).toContain("timeFilter === 'all'");
    expect(DROPDOWN_SRC).toContain("timeFilter === 'specific_month'");
  });
});

describe('wallet header label: name when one wallet in total (v7.6.68), one in scope (v7.7.93)', () => {
  it('exactly one wallet shows its name', () => {
    expect(getWalletHeaderLabel([wl('Cash', 'Cash')], [wl('Cash', 'Cash')], 'my')).toBe('Cash');
    expect(getWalletHeaderLabel([wl('အိမ်', 'Home')], [wl('အိမ်', 'Home')], 'my')).toBe('အိမ်');
    expect(getWalletHeaderLabel([wl('အိမ်', 'Home')], [wl('အိမ်', 'Home')], 'en')).toBe('Home');
  });

  it('an empty English name falls back to the Myanmar name', () => {
    expect(getWalletHeaderLabel([wl('Cash', '')], [wl('Cash', '')], 'en')).toBe('Cash');
  });

  it('an empty name falls back to the count display, never blank', () => {
    expect(getWalletHeaderLabel([wl('', '')], [wl('', '')], 'my')).toBe('ပိုက်ဆံအိတ် 1 ခု');
    expect(getWalletHeaderLabel([wl('', '')], [wl('', '')], 'en')).toBe('1 wallet');
  });

  it('more than one wallet: several in scope keep the count, one picked shows its NAME (v7.7.93 user order)', () => {
    const two = [wl('Cash', 'Cash'), wl('Bank', 'Bank')];
    expect(getWalletHeaderLabel(two, two, 'my')).toBe('ပိုက်ဆံအိတ် 2 ခု');
    expect(getWalletHeaderLabel(two, two, 'en')).toBe('2 wallets');
    // [v7.7.93] Supersedes the v7.6.68 count here: the user asked
    // for the wallet name instead of a bare count of one.
    expect(getWalletHeaderLabel(two, [two[1]], 'my')).toBe('Bank');
    expect(getWalletHeaderLabel(two, [two[1]], 'en')).toBe('Bank');
    expect(getWalletHeaderLabel([], [], 'my')).toBe('ပိုက်ဆံအိတ် 0 ခု');
    expect(getWalletHeaderLabel([], [], 'en')).toBe('0 wallets');
  });

  it('the card uses the helper over the total list and the scoped list', () => {
    expect(TX_SRC).toContain('getWalletHeaderLabel(wallets, balanceScopeWallets, lang)');
    expect(TX_SRC).toContain('{walletHeaderLabel}');
    expect(WALLET_LABEL_SRC).toContain('wallets.length === 1');
    expect(WALLET_LABEL_SRC).toContain('scopeWallets.length === 1');
    expect(WALLET_LABEL_SRC).toContain('ပိုက်ဆံအိတ် ${scopeCount} ခု');
  });
});

describe('the strip is gone: no pills, no scroller, no centring effect (v7.6.68)', () => {
  it('no strip markup, scroller or jump control remains in the view', () => {
    expect(TX_SRC).not.toContain('data-strip-pill');
    expect(TX_SRC).not.toContain('overflow-x-auto');
    expect(TX_SRC).not.toContain('monthStripRef');
    expect(TX_SRC).not.toContain('stripActivePill');
    expect(TX_SRC).not.toContain('scrollIntoView');
    expect(TX_SRC).not.toContain("{'>>'}");
  });

  it('the picker sheet carries the month range with All first', () => {
    expect(TX_SRC).toContain('MonthPickerSheet');
    expect(TX_SRC).toContain('stripMonths');
    expect(PICKER_SRC).toContain('လ ရွေးပါ');
    expect(PICKER_SRC).toContain('Choose month');
    expect(PICKER_SRC).toContain('လက်ရှိ');
    expect(PICKER_SRC).toContain('Current');
    expect(PICKER_SRC).toContain('min-h-12');
    expect(PICKER_SRC).toContain('data-month-picker-sheet');
    expect(PICKER_SRC).toContain('data-month-picker-row="all"');
    expect(PICKER_SRC).toContain('data-month-picker-row={prefix}');
    expect(PICKER_SRC).toContain("timeFilter === 'all'");
    expect(PICKER_SRC).toContain("timeFilter === 'specific_month'");
    expect(PICKER_SRC).toContain('formatMonthPrefixLabel(prefix, lang)');
    // Year dividers only when the range spans more than one year.
    expect(PICKER_SRC).toContain('new Set(months.map((m) => m.slice(0, 4)))');
    expect(PICKER_SRC).toContain('years.length > 1');
  });
});

describe('Filter button in the card, search first row of the sheet (v7.6.68)', () => {
  it('the Filter button lives in the card with the same handler and badge', () => {
    expect(TX_SRC).toContain('data-filter-button');
    expect(TX_SRC).toContain('aria-expanded={filtersExpanded}');
    expect(TX_SRC).toContain('{activeFilterCount}');
    // One filter button only — the slim-bar button is gone.
    expect(TX_SRC.split('data-filter-button').length - 1).toBe(1);
    // At 361px and below the funnel icon hides so the label stays on one line.
    // (Tailwind v4 compiles max-[361px]: to strictly BELOW 361px, so the
    // explicit max-width:361px media variant is used for the <=361px rule.)
    expect(TX_SRC).toContain('<Filter className="w-3.5 h-3.5 [@media(max-width:361px)]:hidden" />');
  });

  it('the search field moved in JSX to the top of the expanded panel', () => {
    const panelStart = TX_SRC.indexOf('{filtersExpanded && (');
    const searchIdx = TX_SRC.indexOf('id="tx-search-input"');
    const filterBtnIdx = TX_SRC.indexOf('data-filter-button');
    expect(panelStart).toBeGreaterThan(-1);
    expect(searchIdx).toBeGreaterThan(panelStart);
    expect(filterBtnIdx).toBeGreaterThan(-1);
    expect(filterBtnIdx).toBeLessThan(panelStart);
    expect(TX_SRC).not.toContain('Slim bar');
    expect(TX_SRC).toContain('data-filter-box');
  });
});

describe('notice bar deleted, header reset carries the meaning (v7.6.68)', () => {
  it('no notice gate, text or reset remains in the view', () => {
    expect(TX_SRC).not.toContain('shouldShowFilterNotice');
    expect(TX_SRC).not.toContain('Filter စစ်ထားသဖြင့်');
    expect(TX_SRC).not.toContain('Show All Records');
    expect(TX_SRC).not.toContain('မှတ်တမ်းအားလုံး ပြန်ဖွင့်မည်');
  });

  it('the header reset shows only beyond the time scope and clears everything', () => {
    expect(TX_SRC).toContain('activeFilterCount > (timeFilter === \'all\' ? 0 : 1)');
    expect(TX_SRC).toContain('data-header-reset');
    expect(TX_SRC).toContain('const handleResetAllFilters');
    // Exactly two call sites: the header ↺ and the sheet footer.
    expect(TX_SRC.split('onClick={handleResetAllFilters}').length - 1).toBe(2);
    const start = TX_SRC.indexOf('const handleResetAllFilters');
    const block = TX_SRC.slice(start, TX_SRC.indexOf('return (', start));
    expect(block).toContain("setDebouncedSearchTerm('')");
    expect(block).toContain("setTypeFilter('all')");
    expect(block).toContain("setTimeFilter('all')");
    expect(block).toContain('setSpecificDate(todayStr)');
    expect(block).toContain("setSelectedCategory('all')");
    // [v7.6.69] The wallet pick is global now: the reset clears it
    // through the global handler, which resets all four views.
    expect(block).toContain('onResetWalletSelection();');
    expect(block).toContain("setEffectiveDataScope('all')");
  });
});

// ---------- Version bump to v7.6.68 (build 382) ----------

describe('Version bump to v7.6.68 (build 382)', () => {
  it('version constants and history entry match version.json', () => {
    expect(CURRENT_APP_VERSION).toBe("v7.8.9");
    expect(CURRENT_BUILD_NUMBER).toBe(518);
    expect(VERSION_JSON.version).toBe("v7.8.9");
    expect(VERSION_JSON.buildNumber).toBe(518);
    const entry = VERSION_HISTORY[0];
    expect(entry.version).toBe("v7.8.9");
    expect(entry.buildNumber).toBe(518);
    expect(entry.releaseDate).toBe('2026-12-27');
    expect(entry.tag).toBe('fix');
    expect(entry.titleMy).toBe("နောက်ဆုံး Sync အချိန် အလိုအလျောက် ပြပါပြီ");
    expect(entry.titleEn).toBe("Last Sync time updates automatically");
    expect(entry.changesMy).toEqual(VERSION_JSON.changesMy);
    expect(entry.changesEn).toEqual(VERSION_JSON.changesEn);
    expect(entry.changesMy).toHaveLength(3);
    expect(entry.changesEn).toHaveLength(3);
  });

  it('change log has no Admin content and releasedAt is present-only', () => {
    expect(VERSION_JSON.changesMy.join(' ')).not.toContain('Admin');
    expect(VERSION_JSON.changesEn.join(' ')).not.toContain('Admin');
    expect(JSON.stringify(VERSION_HISTORY[0])).not.toContain('Admin');
    expect(typeof VERSION_JSON.releasedAt).toBe('string');
    expect(VERSION_JSON.releasedAt.length).toBeGreaterThan(0);
  });
});
