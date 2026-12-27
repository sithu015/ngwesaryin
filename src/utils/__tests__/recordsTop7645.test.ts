// [v7.6.45] Parts D+E — Records-top balance card, day cards and
// the Records calendar. Wiring pins are source-text assertions
// (no test renderer in this repo; vitest node env). NO path
// comparisons: sources are read via new URL(..., import.meta.url).
// [v7.6.67] The in-card calendar, the day filter and the summary
// strip are gone; the month strip scopes card + list, Price
// Compare lives in the card, and the wallet button is 44px.
// Pins below were rewritten to the new wiring, preserving every
// assertion that is still true.
// Visual checks (first viewport, calendar open/closed, eye masked)
// are covered by the Playwright renders, not here.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  VERSION_HISTORY,
  CURRENT_APP_VERSION,
  CURRENT_BUILD_NUMBER,
} from '../../data/versionHistory';
import type { Transaction, Wallet } from '../../types';
import { buildWalletMap } from '../walletBalance';
import { computeMonthBalance } from '../monthBalance';

const VERSION_JSON = JSON.parse(
  readFileSync(new URL('../../../public/version.json', import.meta.url), 'utf8'),
);

const TX_SRC = readFileSync(
  new URL('../../components/TransactionsView.tsx', import.meta.url),
  'utf8',
);
const CAL_SRC = readFileSync(
  new URL('../../components/RecordsCalendar.tsx', import.meta.url),
  'utf8',
);
const DASH_SRC = readFileSync(
  new URL('../../components/Dashboard.tsx', import.meta.url),
  'utf8',
);
const APP_SRC = readFileSync(new URL('../../App.tsx', import.meta.url), 'utf8');

describe('Records balance card wiring (v7.6.45 Part D)', () => {
  it('the card shows this-month balance, opening, closing and net with the wallet pill and eye', () => {
    expect(TX_SRC).toContain('လက်ကျန် · ဒီလ');
    expect(TX_SRC).toContain('လအစလက်ကျန်');
    expect(TX_SRC).toContain('လအဆုံးလက်ကျန်');
    expect(TX_SRC).toContain('အသားတင်');
    expect(TX_SRC).toContain('getWalletHeaderLabel(wallets, balanceScopeWallets.length, lang)');
    expect(TX_SRC).toContain('{walletHeaderLabel}');
    // [v7.6.75 PENDING-C] Figure weight superseded by user order
    // ('ပြောင်းပါ'): font-black in the Hero's typeface stack
    // (records-balance-figure), size/tabular/leading unchanged.
    expect(TX_SRC).toContain('text-3xl sm:text-4xl font-black tabular-nums leading-[1.7] records-balance-figure');
    expect(TX_SRC).toContain('••••');
  });

  it('the balance uses the Analytics converter over the Records wallet scope', () => {
    const usd = {
      id: 'usd',
      name: 'USD',
      nameEn: 'USD',
      balance: 1,
      color: '#000',
      icon: 'Wallet',
      currency: 'USD',
      exchangeRate: 4500,
    } as Wallet;
    const month = computeMonthBalance(
      [usd],
      [usd],
      buildWalletMap([usd]),
      [
        {
          id: 'usd-in',
          type: 'income',
          amount: 1,
          category: 'salary',
          date: '2026-10-02',
          walletId: 'usd',
        } as Transaction,
      ],
      '2026-10',
    );
    expect(month.inflow).toBe(4500);
    expect(month.opening).toBe(0);
    expect(month.closing).toBe(4500);
    expect(TX_SRC).toContain('balanceScopeWallets');
    expect(TX_SRC).toContain('computeMonthBalance');
  });

  it('the eye masks only the card amounts and the Reports button needs onSelectTab', () => {
    expect(TX_SRC).toContain('balanceHidden');
    expect(TX_SRC).toContain("onSelectTab('analytics')");
    expect(APP_SRC).toContain('onSelectTab={setActiveTab}');
  });

  // [v7.6.67] The in-card calendar is gone: no toggle, no
  // expansion, no day state. The calendar lives on the Main Page
  // only; Records day scoping uses the time-filter select.
  it('the Records calendar is gone: no toggle, no expansion, no day state', () => {
    expect(TX_SRC).not.toContain('calendarOpen');
    expect(TX_SRC).not.toContain('RecordsCalendar');
    expect(TX_SRC).not.toContain('selectedDay');
    expect(TX_SRC).not.toContain('setSelectedDay');
  });

  it('the month drop down + picker scope the card and the list (v7.6.68)', () => {
    expect(TX_SRC).toContain("'specific_month'");
    expect(TX_SRC).toContain('selectedMonthPrefix');
    expect(TX_SRC).toContain('stripMonths');
    expect(TX_SRC).toContain('balanceMonthPrefix');
    expect(TX_SRC).toContain('cardTitle');
    expect(TX_SRC).toContain('formatMonthPrefixLabel');
    expect(TX_SRC).toContain("pickTpl('လက်ကျန် · {0}', 'Balance · {0}', lang, formatMonthPrefixLabel(selectedMonthPrefix, lang))");
    expect(TX_SRC).toContain('MonthPickerSheet');
    expect(TX_SRC).toContain('data-month-dropdown');
    expect(TX_SRC).toContain('getMonthDropdownLabel');
    // The strip is gone: no pills, no >> jump, no scroller, no
    // centring effect — the picker sheet carries the range.
    expect(TX_SRC).not.toContain('data-strip-pill');
    expect(TX_SRC).not.toContain('overflow-x-auto');
    expect(TX_SRC).not.toContain('monthStripRef');
    expect(TX_SRC).not.toContain('stripActivePill');
    expect(TX_SRC).not.toContain('scrollIntoView');
    expect(TX_SRC).not.toContain("{'>>'}");
  });

  it('the wallet button is 44px like the eye button (v7.6.67)', () => {
    expect(TX_SRC).toContain(
      'inline-flex min-w-11 min-h-11 items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/20',
    );
  });
});

describe('day cards (v7.6.45 Part D)', () => {
  it('each day is its own card with numeral, weekday, month/year, net and count', () => {
    expect(TX_SRC).toContain('splitDayCardParts(group.date, lang)');
    expect(TX_SRC).toContain('dayParts.dayNum');
    expect(TX_SRC).toContain('dayParts.weekday');
    expect(TX_SRC).toContain('dayParts.monthYear');
    expect(TX_SRC).toContain('text-[26px]');
  });

  it('the old sticky day header is gone', () => {
    expect(TX_SRC).not.toContain('Daily Date Header with Subtotals');
    expect(TX_SRC).not.toContain('sticky top-0 z-10');
  });

  // [v7.6.72 top-up] The time presets deleted with the sheet row
  // are RESTORED in the month picker (quick-range rows +
  // onSelectRange; date pickers in the sheet for the two date
  // presets) — see timePresets7672. The intent below is
  // unchanged: day scoping is by month, never by tapping a day.
  it('day scoping lives in the month picker (time filter), not in a calendar (v7.6.67)', () => {
    expect(TX_SRC).toContain("setTimeFilter('specific_month')");
    expect(TX_SRC).toContain('data-month-dropdown');
    expect(TX_SRC).not.toContain('tx-time-filter');
    expect(TX_SRC).toContain('onSelectRange=');
    expect(TX_SRC).toContain('formatMonthPrefixLabel(selectedMonthPrefix, lang)');
    expect(TX_SRC).toContain('groupedByDate');
    expect(TX_SRC).not.toContain('visibleFiltered');
    expect(TX_SRC).not.toContain('selectedDay');
  });
});

describe('Records calendar (v7.6.45 Part E)', () => {
  it('the mode defaults to in+out, persists, and offers net-only', () => {
    expect(CAL_SRC).toContain("localStorage.getItem(MODE_STORAGE_KEY)");
    expect(CAL_SRC).toContain("'ngwe_records_calendar_mode'");
    expect(CAL_SRC).toContain("return 'both'");
    expect(CAL_SRC).toContain('ဝင် + ထွက် နှစ်ခုလုံး');
    expect(CAL_SRC).toContain('အသားတင်သာ');
  });

  it('tapping a day selects it, tapping again clears it', () => {
    expect(CAL_SRC).toContain('onSelectDay(isSelected ? null : dateStr)');
  });

  it('the calendar file is kept but unrendered in Records; the Dashboard calendar is untouched', () => {
    expect(TX_SRC).not.toContain('<RecordsCalendar');
    expect(TX_SRC).not.toContain("from './RecordsCalendar'");
    expect(CAL_SRC).toContain("localStorage.getItem(MODE_STORAGE_KEY)");
    expect(DASH_SRC).toContain('<SmartCalendarCard');
  });
});

describe('Version pins roll to v7.6.68 / build 382', () => {
  it('constants, version.json and the top history entry agree, with no Admin strings', () => {
    expect(CURRENT_APP_VERSION).toBe("v7.7.5");
    expect(CURRENT_BUILD_NUMBER).toBe(419);
    expect(VERSION_JSON.version).toBe("v7.7.5");
    expect(VERSION_JSON.buildNumber).toBe(419);
    const top = VERSION_HISTORY[0];
    expect(top.version).toBe("v7.7.5");
    expect(top.buildNumber).toBe(419);
    expect(top.changesMy.join(' ')).not.toContain('Admin');
    expect(top.changesEn.join(' ')).not.toContain('Admin');
    expect(top.changesMy.length).toBe(8);
    expect(top.changesEn.length).toBe(8);
    expect(VERSION_JSON.changesMy).toEqual(top.changesMy);
    expect(VERSION_JSON.changesEn).toEqual(top.changesEn);
  });
});

