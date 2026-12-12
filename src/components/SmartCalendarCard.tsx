import React, { useState, useMemo } from 'react';
import { ChevronLeft, ChevronRight, Users, Store, X } from 'lucide-react';
import { JadeCalendarEmblem } from './icons/JadeReserveIcons';
import { Transaction, Category, Wallet, FuelLog } from '../types';
import { formatMMK, getAmountDisplayMode, formatAbsoluteKyats, getCategoryDisplayName } from '../utils/formatters';
import {
  resolveCalendarDetailMainLabel,
  resolveCalendarDetailLine,
} from '../utils/calendarDetailLabels';
import {
  findFuelLogForTransaction,
  formatFuelRowLineWithRate,
} from '../utils/fuelRowLine';
import { isTransferTransaction, isWalletMatch, isSharedWallet } from '../utils/walletBalance';
import { isReconcileTransaction } from '../utils/financialHealth'; // [v7.6.73] Reconcile lines are visible but never counted in daily totals; the day still counts as having records.
import { getLocalDateString } from '../utils/dateUtils';
import { CategoryTile } from './CategoryIcon';
import { resolveSubCategoryIconValue } from '../utils/categoryPictures';
import { HeadingInfoButton, useHeadingInfo } from './HeadingInfo';
import type { Lang } from '../utils/i18n';
import { pick, pickTpl } from '../utils/i18nText';
import { getMonthNames, getWeekdayMediumNames, getWeekdayNames, getWeekdayShortNamesAlt } from '../utils/monthLabels';

interface SmartCalendarCardProps {
  transactions: Transaction[];
  categories?: Category[];
  wallets?: Wallet[];
  lang: Lang;
  // [v7.6.20] Fuel logs for the day-detail fuel line (with rate).
  // Optional: absent/empty keeps the pre-7.6.20 detail lines.
  fuelLogs?: FuelLog[];
}

// [v7.6.46] Smart Calendar cell tint by day net (MMK): a big positive
// day (net strictly over 100,000) gets the premium navy/gold
// treatment, a smaller positive day a light green tint, a negative
// day a light red tint, and a zero/empty day stays white. Net sign
// decides; net == 0 with transactions present is white too.
export const PREMIUM_NET_THRESHOLD_MMK = 100000;

// Calendar cells follow the card width, not the browser viewport. The Home
// dashboard's right column is narrow on desktop, even when the viewport is
// large, so viewport breakpoints made those cells needlessly tall.
const calendarCellSizeClass = 'min-h-[56px] @[500px]:min-h-[76px]';

export type SmartDayCellTone = 'navy' | 'green' | 'red' | 'plain';

export function getSmartDayCellTone(net: number, hasData: boolean): SmartDayCellTone {
  if (!hasData) return 'plain';
  if (net > PREMIUM_NET_THRESHOLD_MMK) return 'navy';
  if (net > 0) return 'green';
  if (net < 0) return 'red';
  return 'plain';
}

// [v6.1.7] Compact number format for tight calendar cells
// [v7.5.58] Capped at 4 decimals so the longest token stays short
// (e.g. "12.3456") and cannot overflow the tiny day cells.
// Converts to lakhs (÷ 100,000) with up to 4 decimals, strips trailing zeros
// Examples: 100000 → "1" | 50000 → "0.5" | 63000 → "0.63"
//           72300 → "0.723" | 72350 → "0.7235" | 85015 → "0.8502"
const formatShortLakhs = (amount: number): string => {
  if (!Number.isFinite(amount) || amount === 0) return '0';
  // [v7.5.99] Kyat mode: the full grouped kyat number, no
  // abbreviation and no digit truncation (absolute, no suffix —
  // fmtCell's callers supply their own +/- sign, as in lakh mode).
  if (getAmountDisplayMode() === 'kyat') return formatAbsoluteKyats(amount);
  const lakhs = Math.abs(amount) / 100000;
  return lakhs.toFixed(4).replace(/\.?0+$/, '');
};

export const SmartCalendarCard: React.FC<SmartCalendarCardProps> = ({
  transactions,
  categories = [],
  wallets = [],
  lang,
  fuelLogs = [],
}) => {
  const todayStr = getLocalDateString(new Date());
  const [viewDate, setViewDate] = useState(() => new Date());
  // [v7.6.64] Heading explanation behind an info icon.
  const smartCalendarInfo = useHeadingInfo();
  // Keep the monthly overview compact on first load. Users open a day's
  // detail panel by selecting a date; today remains highlighted in the grid.
  const [selectedDayStr, setSelectedDayStr] = useState<string | null>(null);

  // [v7.5.99 top-up] Kyat mode: day-cell/tile figures wrap instead of
  // truncating (full kyat numbers must stay legible); lakh mode keeps
  // the existing truncate rendering byte-identical.
  const isKyatMode = getAmountDisplayMode() === 'kyat';

  // [v7.6.55] No local wallet picker: the calendar follows the Hero
  // wallet scope via the `wallets` prop (the Dashboard scope, A5).
  // An empty scope (no wallets at all) shows everything, as the old
  // empty-selection default did.
  const matchesWalletFilter = (walletId: string | undefined): boolean => {
    if (wallets.length === 0) return true;
    if (!walletId) return false;
    return wallets.some((w) => isWalletMatch(w, walletId));
  };

  // [v7.5.56] Shared-wallet helpers (finding 25): 🤝 + owner name.
  const getWalletOwnerName = (w: Wallet | undefined | null): string =>
    w?.ownerName || w?.ownerEmail || '';
  const findWalletForTx = (walletId: string | undefined): Wallet | undefined =>
    walletId ? wallets.find((w) => isWalletMatch(w, walletId)) : undefined;

  const year = viewDate.getFullYear();
  const month = viewDate.getMonth(); // 0-indexed

  const monthKey = `${year}-${String(month + 1).padStart(2, '0')}`;

  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  const monthNameMy = [
    'ဇန်နဝါရီ', 'ဖေဖော်ဝါရီ', 'မတ်', 'ဧပြီ', 'မေ', 'ဇွန်',
    'ဇူလိုင်', 'သြဂုတ်', 'စက်တင်ဘာ', 'အောက်တိုဘာ', 'နိုဝင်ဘာ', 'ဒီဇင်ဘာ'
  ];
  const monthNameEn = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  const currentMonthTitle = pickTpl('{0} ခုနှစ်၊ {1}', '{2} {0}', lang, year, getMonthNames(lang)[month], monthNameEn[month]);

  // [v7.5.60 S19] Phones have no hover for the title tooltips: tapping
  // a lakh amount toggles it to the exact kyat value, and back.
  // fmtCell / formatShortLakhs return ABSOLUTE values (Math.abs) by
  // design — every caller supplies its own +/- sign. [v7.5.95 H1]
  // The Net render sites must use '-' for negatives, never ''.
  const [amountsExact, setAmountsExact] = useState(false);
  const toggleExactAmounts = () => setAmountsExact((v) => !v);
  const fmtCell = (amount: number): string =>
    amountsExact ? formatMMK(Math.abs(amount)) : formatShortLakhs(amount);

  const shiftMonth = (offset: number) => {
    const next = new Date(year, month + offset, 1);
    setViewDate(next);
    // [v7.5.60 S21] The selected day belongs to the old month — pick the
    // matching day in the new month (today if it is this month, else the 1st).
    if (selectedDayStr) {
      const nextKey = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`;
      if (selectedDayStr.slice(0, 7) !== nextKey) {
        const today = new Date();
        const isCurrentMonth =
          next.getFullYear() === today.getFullYear() && next.getMonth() === today.getMonth();
        setSelectedDayStr(isCurrentMonth ? getLocalDateString(today) : `${nextKey}-01`);
      }
    }
  };

  // Build calendar grid
  const calendarGrid = useMemo(() => {
    const firstDayOfMonth = new Date(year, month, 1);
    const lastDayOfMonth = new Date(year, month + 1, 0);

    let startDayOfWeek = firstDayOfMonth.getDay(); // 0 = Sunday
    const daysInMonth = lastDayOfMonth.getDate();

    const days = [];
    for (let i = 0; i < startDayOfWeek; i++) {
      days.push({ dayNum: null, dateStr: null });
    }

    for (let d = 1; d <= daysInMonth; d++) {
      const dayStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      days.push({ dayNum: d, dateStr: dayStr });
    }

    return days;
  }, [year, month]);

  // Aggregate daily totals map
  const dailyMap = useMemo(() => {
    const map = new Map<string, { income: number; expense: number; count: number; net: number; sharedIncome: number; sharedExpense: number }>();

    transactions.forEach((t) => {
      if (!t || !t.date || isTransferTransaction(t)) return;
      if (!t.date.startsWith(monthKey)) return;
      if (!matchesWalletFilter(t.walletId)) return;

      // [v7.6.73] A reconcile line is visible but never counted: its
      // amounts stay out of every daily total, while the day still
      // counts as having records (count increments below).
      const isRec = isReconcileTransaction(t);
      const existing = map.get(t.date) || { income: 0, expense: 0, count: 0, net: 0, sharedIncome: 0, sharedExpense: 0 };
      const amt = Number(t.amount) || 0;
      // [v7.5.56] Shared/own split for the month summary (finding 24).
      const shared = isSharedWallet(findWalletForTx(t.walletId));
      if (!isRec) {
        if (t.type === 'income') {
          existing.income += amt;
          if (shared) existing.sharedIncome += amt;
        } else if (t.type === 'expense') {
          existing.expense += amt;
          if (shared) existing.sharedExpense += amt;
        }
        existing.net = existing.income - existing.expense;
      }
      existing.count += 1;
      map.set(t.date, existing);
    });

    return map;
  }, [transactions, monthKey, wallets]);

  // [v7.5.56] Month shared totals, for the split line under the header.
  const monthSharedSummary = useMemo(() => {
    let income = 0;
    let expense = 0;
    dailyMap.forEach((d) => {
      income += d.sharedIncome;
      expense += d.sharedExpense;
    });
    return { income, expense, net: income - expense };
  }, [dailyMap]);

  // Selected day transactions
  const selectedDayTxs = useMemo(() => {
    if (!selectedDayStr) return [];
    return transactions.filter(
      (t) =>
        t &&
        t.date === selectedDayStr &&
        !isTransferTransaction(t) &&
        matchesWalletFilter(t.walletId)
    );
  }, [transactions, selectedDayStr, wallets]);

  // [v7.5.60 N5] Transfers are excluded from the totals above, but a day
  // with ONLY transfers is not an empty day — count them so the empty
  // state can say so instead of "မှတ်တမ်း မရှိပါ".
  const selectedDayTransferCount = useMemo(() => {
    if (!selectedDayStr) return 0;
    return transactions.filter(
      (t) =>
        t &&
        t.date === selectedDayStr &&
        isTransferTransaction(t) &&
        matchesWalletFilter(t.walletId)
    ).length;
  }, [transactions, selectedDayStr, wallets]);

  const selectedDaySummary = useMemo(() => {
    let income = 0;
    let expense = 0;
    selectedDayTxs.forEach((t) => {
      if (isReconcileTransaction(t)) return; // [v7.6.73] Visible but never counted; the list above keeps the line.
      const amt = Number(t.amount) || 0;
      if (t.type === 'income') income += amt;
      else if (t.type === 'expense') expense += amt;
    });
    return { income, expense, net: income - expense };
  }, [selectedDayTxs]);

  // [v7.5.56] Selected-day shared/own split (finding 24).
  const selectedDaySharedSummary = useMemo(() => {
    let income = 0;
    let expense = 0;
    selectedDayTxs.forEach((t) => {
      if (!isSharedWallet(findWalletForTx(t.walletId))) return;
      if (isReconcileTransaction(t)) return; // [v7.6.73] Same exclusion as selectedDaySummary: the two summaries must agree.
      const amt = Number(t.amount) || 0;
      if (t.type === 'income') income += amt;
      else if (t.type === 'expense') expense += amt;
    });
    return { income, expense, net: income - expense };
  }, [selectedDayTxs, wallets]);

  const weekDays = getWeekdayMediumNames(lang);

  // [v7.5.60 S18] Full names ("ကြာသပတေး") wrap to 2 lines in a ~49px
  // phone cell — one-syllable short names on small screens.
  const weekDaysShort = getWeekdayShortNamesAlt(lang);

  // [v7.5.55] Localized selected-day label with hardcoded Myanmar names
  // (some phone browsers lack the Intl 'my-MM' locale) — was raw ISO.
  const formatSelectedDay = (dateStr: string): string => {
    const parts = dateStr.split('-');
    if (parts.length !== 3) return dateStr;
    const y = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10) - 1;
    const d = parseInt(parts[2], 10);
    const dt = new Date(y, m, d);
    if (isNaN(dt.getTime())) return dateStr;
    if (lang === 'th') return `${getWeekdayNames('th')[dt.getDay()]}ที่ ${d} ${getMonthNames('th')[m]} ${y}`;
    if (lang === 'zh') return `${y}年${getMonthNames('zh')[m]}${d}日 ${getWeekdayNames('zh')[dt.getDay()]}`;
    if (lang === 'my') return `${weekDays[dt.getDay()]}၊ ${d} ${monthNameMy[m]} ${y} ခုနှစ်`;
    const daysEnFull = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    return `${daysEnFull[dt.getDay()]}, ${d} ${monthNameEn[m]} ${y}`;
  };

  return (
    // [v7.5.75] Tighter outer padding/gaps; day cells also scale with the
    // card width so the Home side column does not stretch the calendar.
    <div className="@container bg-white rounded-3xl border border-slate-200/90 shadow-xs p-3 sm:p-3.5 space-y-2.5">
      {/* Header & Month Navigator */}
      <div className="flex flex-col @[460px]:flex-row @[460px]:items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-[#EAF0EC] text-[#059669] flex items-center justify-center shrink-0 shadow-2xs">
            <JadeCalendarEmblem className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-1">
              <h3 className="font-bold text-xs sm:text-sm text-slate-900 min-w-0">
                {pick('စမတ်ပြက္ခဒိန် ဝင်/ထွက်/ကျန် (Smart Calendar Summary)', 'Smart Calendar Daily Summary', lang)}
              </h3>
              {/* [v7.6.64] Heading explanation behind an info icon. */}
              <HeadingInfoButton info={smartCalendarInfo} lang={lang} />
            </div>
            {smartCalendarInfo.open && (
            <p className="text-[11px] text-slate-500 font-medium">
              {isKyatMode
                ? (pick('ရက်စွဲအလိုက် ဝင်၊ ထွက်၊ ကျန် — ကျပ်ဂဏန်း အပြည့်အစုံ · ပမာဏကို နှိပ်ရင် ကျပ်အတိအကျ ကြည့်နိုင်ပါသည်', 'Daily In, Out, Net — full kyat numbers · tap an amount to see the exact kyat value', lang))
                : (pick('ရက်စွဲအလိုက် ဝင်၊ ထွက်၊ ကျန် — သိန်းဂဏန်းဖြင့် (×100,000) · ပမာဏကို နှိပ်ရင် ကျပ်အတိအကျ ကြည့်နိုင်ပါသည်', 'Daily In, Out, Net — in lakhs (×100,000) · tap an amount to see the exact kyat value', lang))}
            </p>
            )}
            {/* [v7.5.56] Month shared split (finding 24). */}
            {(monthSharedSummary.income > 0 || monthSharedSummary.expense > 0) && (
              <p className="text-[11px] text-amber-700 font-semibold flex items-center gap-1" title={`Shared in: ${formatMMK(monthSharedSummary.income)} · out: ${formatMMK(monthSharedSummary.expense)}`}>
                <Users className="w-3 h-3 shrink-0" />
                <span>
                  {pickTpl('🤝 ဒီလ မျှဝေထား — ဝင် +{0} · ထွက် -{1} · ကျန် {2}{3}', '🤝 Shared this month — in +{0} · out -{1} · net {2}{3}', lang, fmtCell(monthSharedSummary.income), fmtCell(monthSharedSummary.expense), monthSharedSummary.net < 0 ? '-' : '+', fmtCell(monthSharedSummary.net)).replace(/^🤝\s*/u, '')}
                </span>
              </p>
            )}
          </div>
        </div>

        {/* Month Switcher — [v7.5.68 R3] month pill is nowrap so it stays the same height as the ‹ › buttons. */}
        <div className="flex items-center gap-2 bg-slate-100 p-1 rounded-xl self-start sm:self-auto border border-slate-200/80">
          <button
            type="button"
            onClick={() => shiftMonth(-1)}
            className="min-w-11 min-h-11 p-1.5 rounded-lg bg-white hover:bg-slate-50 text-slate-700 shadow-2xs transition-all cursor-pointer flex items-center justify-center"
            aria-label={pick('ပြီးခဲ့သည့်လ', 'Previous month', lang)}
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="px-3 text-xs font-black text-slate-800 font-mono whitespace-nowrap shrink-0 leading-relaxed">
            {currentMonthTitle}
          </span>
          <button
            type="button"
            onClick={() => shiftMonth(1)}
            className="min-w-11 min-h-11 p-1.5 rounded-lg bg-white hover:bg-slate-50 text-slate-700 shadow-2xs transition-all cursor-pointer flex items-center justify-center"
            aria-label={pick('နောက်လ', 'Next month', lang)}
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>


      {/* Calendar Grid */}
      <div className="border border-slate-200 rounded-2xl overflow-hidden bg-slate-50/50">
        {/* Weekdays Header */}
        <div className="grid grid-cols-7 bg-slate-100 border-b border-slate-200 text-center text-[10px] sm:text-xs font-bold text-slate-600 py-1.5">
          {weekDays.map((w, idx) => (
            <div key={idx} className={idx === 0 || idx === 6 ? 'text-rose-600' : ''}>
              <span className="@[500px]:hidden">{weekDaysShort[idx]}</span>
              <span className="hidden @[500px]:inline">{w}</span>
            </div>
          ))}
        </div>

        {/* Days Matrix */}
        <div className="grid grid-cols-7 gap-px bg-slate-200">
          {calendarGrid.map((slot, idx) => {
            if (!slot.dayNum || !slot.dateStr) {
              return <div key={idx} className={`bg-white/60 ${calendarCellSizeClass} p-1 opacity-40`} />;
            }

            const metrics = dailyMap.get(slot.dateStr);
            const isSelected = selectedDayStr === slot.dateStr;
            const isToday = slot.dateStr === todayStr;
            // [v7.6.46] Cell tint by day net; the selected ring wins
            // over every tint (selected keeps its indigo wash), and
            // the old faint amber today wash is replaced by the net
            // tint — today stays identifiable via its numeral badge.
            const cellTone = getSmartDayCellTone(metrics?.net ?? 0, !!metrics);
            const isNavyCell = cellTone === 'navy' && !isSelected;
            const cellBg = isSelected
              ? 'bg-indigo-50/30'
              : isNavyCell
                ? 'bg-[#1E3A5F]'
                : cellTone === 'green'
                  ? 'bg-emerald-50'
                  : cellTone === 'red'
                    ? 'bg-rose-50'
                    : 'bg-white';

            return (
              <button
                key={idx}
                type="button"
                onClick={() => setSelectedDayStr(slot.dateStr)}
                aria-pressed={isSelected}
                aria-label={`${formatSelectedDay(slot.dateStr)}${metrics ? ` — ${lang === 'my' ? 'ဝင်ငွေ' : 'income'} ${formatMMK(metrics.income)}, ${lang === 'my' ? 'ထွက်ငွေ' : 'expense'} ${formatMMK(metrics.expense)}` : ''}`}
                className={`${cellBg} ${calendarCellSizeClass} p-1.5 sm:p-2 flex flex-col justify-between transition-all cursor-pointer hover:bg-indigo-50/40 relative text-left w-full ${
                  isSelected ? 'ring-2 ring-indigo-600 z-10' : ''
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold font-mono ${
                    isToday ? (isNavyCell ? 'bg-amber-300 text-slate-900' : 'bg-indigo-600 text-white') : isNavyCell ? 'text-amber-200' : 'text-slate-800'
                  }`}>
                    {slot.dayNum}
                  </span>
                  {metrics && metrics.count > 0 && (
                    <span className={`text-[9px] font-mono font-bold px-1 rounded ${isNavyCell ? 'bg-white/15 text-amber-200' : 'bg-slate-100 text-slate-600'}`}>
                      {metrics.count}
                    </span>
                  )}
                </div>

                {/* Day In / Out / Net Badges — tap an amount to toggle
                    lakh ↔ exact kyat (S19); the tap must not re-select
                    the day, so it stops propagation. */}
                {metrics ? (
                  <div className="space-y-0.5 text-[9px] font-mono">
                    {metrics.income > 0 && (
                      <div className={`${isNavyCell ? 'text-amber-200' : 'text-emerald-700'} font-bold ${isKyatMode ? 'break-all leading-tight' : 'truncate'}`} title={`In: +${formatMMK(metrics.income)}`}>
                        <span onClick={(e) => { e.stopPropagation(); toggleExactAmounts(); }} className="cursor-pointer">+{fmtCell(metrics.income)}</span>
                      </div>
                    )}
                    {metrics.expense > 0 && (
                      <div className={`${isNavyCell ? 'text-amber-200' : 'text-rose-600'} font-bold ${isKyatMode ? 'break-all leading-tight' : 'truncate'}`} title={`Out: -${formatMMK(metrics.expense)}`}>
                        <span onClick={(e) => { e.stopPropagation(); toggleExactAmounts(); }} className="cursor-pointer">-{fmtCell(metrics.expense)}</span>
                      </div>
                    )}
                    {/* [v7.5.55] Net row: the header promises ဝင်/ထွက်/ကျန်
                        but cells only showed income/expense. */}
                    {(metrics.income > 0 || metrics.expense > 0) && (
                      <div className={`${isNavyCell ? 'text-amber-300' : 'text-indigo-700'} font-bold ${isKyatMode ? 'break-all leading-tight' : 'truncate'}`} title={`Net: ${metrics.net >= 0 ? '+' : ''}${formatMMK(metrics.net)}`}>
                        <span onClick={(e) => { e.stopPropagation(); toggleExactAmounts(); }} className="cursor-pointer">{metrics.net >= 0 ? '+' : '-'}{fmtCell(metrics.net)}</span>
                      </div>
                    )}
                    {metrics.income === 0 && metrics.expense === 0 && (
                      <div className={`${isNavyCell ? 'text-amber-200/60' : 'text-slate-300'} text-[8px]`}>-</div>
                    )}
                  </div>
                ) : (
                  <div className="text-[9px] text-slate-300">-</div>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected Day Details Card with Clean Structured Table */}
      {selectedDayStr && (
        <div className="bg-gradient-to-br from-[#F3F6F4] via-white to-emerald-50/40 rounded-2xl p-3.5 border border-emerald-200/80 shadow-2xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-100 pb-2.5">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <span className="font-black text-xs sm:text-sm text-[#0B2620] font-mono bg-white px-2.5 py-1 rounded-xl border border-emerald-200 shadow-2xs inline-flex items-center gap-1.5 min-w-0 leading-snug">
                <JadeCalendarEmblem className="w-3.5 h-3.5 text-[#059669] shrink-0" />
                <span>{formatSelectedDay(selectedDayStr)}</span>
              </span>
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#EAF0EC] text-[#0E342B] shrink-0">
                {selectedDayTxs.length} {pick('မှတ်တမ်း', 'records', lang)}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setSelectedDayStr(null)}
              className="text-slate-500 hover:text-slate-700 text-xs font-bold px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 transition-colors cursor-pointer shrink-0 inline-flex items-center gap-1"
            >
              <X className="w-3.5 h-3.5 shrink-0" />
              <span>{pick('ပိတ်မည်', 'Close', lang)}</span>
            </button>
          </div>

          {/* Summary for selected day — tap an amount to toggle lakh ↔ exact kyat (S19) */}
          <div className="grid grid-cols-3 gap-2.5 text-xs font-mono font-bold">
            <div className="p-2.5 rounded-2xl bg-emerald-50 text-emerald-900 border border-emerald-200 text-center shadow-2xs">
              <div className="text-[10px] font-sans font-semibold text-emerald-700">{pick('ဝင်ငွေ', 'Income', lang)}</div>
              <button type="button" onClick={toggleExactAmounts} className={`inline-block max-w-full ${isKyatMode ? 'break-all leading-tight' : 'truncate'} text-xs sm:text-sm font-black cursor-pointer`} title={`+${formatMMK(selectedDaySummary.income)}`}>+{fmtCell(selectedDaySummary.income)}</button>
            </div>
            <div className="p-2.5 rounded-2xl bg-rose-50 text-rose-900 border border-rose-200 text-center shadow-2xs">
              <div className="text-[10px] font-sans font-semibold text-rose-700">{pick('ထွက်ငွေ', 'Expense', lang)}</div>
              <button type="button" onClick={toggleExactAmounts} className={`inline-block max-w-full ${isKyatMode ? 'break-all leading-tight' : 'truncate'} text-xs sm:text-sm font-black cursor-pointer`} title={`-${formatMMK(selectedDaySummary.expense)}`}>-{fmtCell(selectedDaySummary.expense)}</button>
            </div>
            <div className={`p-2.5 rounded-2xl border text-center shadow-2xs ${selectedDaySummary.net >= 0 ? 'bg-[#EAF0EC] text-[#0B2620] border-emerald-200' : 'bg-rose-50 text-rose-950 border-rose-200'}`}>
              <div className="text-[10px] font-sans font-semibold opacity-85">{pick('အသားတင်', 'Net', lang)}</div>
              <button type="button" onClick={toggleExactAmounts} className={`inline-block max-w-full ${isKyatMode ? 'break-all leading-tight' : 'truncate'} text-xs sm:text-sm font-black cursor-pointer`} title={`${selectedDaySummary.net >= 0 ? '+' : ''}${formatMMK(selectedDaySummary.net)}`}>{selectedDaySummary.net < 0 ? '-' : '+'}{fmtCell(selectedDaySummary.net)}</button>
            </div>
          </div>

          {/* [v7.5.56] Selected-day shared split (finding 24). */}
          {(selectedDaySharedSummary.income > 0 || selectedDaySharedSummary.expense > 0) && (
            <div className="text-[11px] text-amber-800 font-semibold bg-amber-50 border border-amber-200 rounded-xl px-2.5 py-1.5 flex items-center gap-1.5" title={`Shared in: ${formatMMK(selectedDaySharedSummary.income)} · out: ${formatMMK(selectedDaySharedSummary.expense)}`}>
              <Users className="w-3.5 h-3.5 shrink-0" />
              <span>
                {pickTpl('🤝 မျှဝေထား — ဝင် +{0} · ထွက် -{1} · ကျန် {2}{3}', '🤝 Shared — in +{0} · out -{1} · net {2}{3}', lang, fmtCell(selectedDaySharedSummary.income), fmtCell(selectedDaySharedSummary.expense), selectedDaySharedSummary.net < 0 ? '-' : '+', fmtCell(selectedDaySharedSummary.net)).replace(/^🤝\s*/u, '')}
              </span>
            </div>
          )}

          {/* Transactions Structured Table for Selected Day */}
          {selectedDayTxs.length === 0 ? (
            <div className="py-6 text-center text-slate-400 text-xs">
              {selectedDayTransferCount > 0
                ? (pickTpl('လွှဲပြောင်းမှု {0} ခု ရှိသည် (ဝင်ငွေ/ထွက်ငွေ အဖြစ် မရေတွက်ပါ)', '{0} transfer(s) on this day (not counted as income/expense)', lang, selectedDayTransferCount))
                : (pick('ဤနေ့တွင် မှတ်တမ်း မရှိပါ။', 'No transactions recorded on this date.', lang))}
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200/90 overflow-x-auto shadow-2xs">
              <table className="w-full table-fixed text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-100/80 border-b border-slate-200 text-slate-600 font-bold text-[11px]">
                    <th className="py-2.5 px-3">{pick('အမျိုးအစားခွဲ / အသေးစိတ်', 'Sub-category / Details', lang)}</th>
                    <th className="py-2.5 px-3 text-right w-24">{isKyatMode ? pick('ပမာဏ (ကျပ်)', 'Amount (kyat)', lang) : pick('ပမာဏ (သိန်း)', 'Amount (lakh)', lang)}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium">
                  {selectedDayTxs.map((t) => {
                    const isInc = t.type === 'income';
                    const cat = catMap.get(t.category);
                    const catName = getCategoryDisplayName(t.category, categories, lang);
                    // [v7.5.94] Main line = sub-category name when the txn
                    // has one, else the category name. Detail line = fuel
                    // line (with rate) when a fuel log is linked, else
                    // the detailed item line (qty/unit/price), else the
                    // note exactly as before. [v7.6.20] The shop shows
                    // on non-fuel rows only — the station already rides
                    // on the fuel line.
                    const detailMainLabel = resolveCalendarDetailMainLabel(t.subCategoryId, cat, catName, lang);
                    const linkedFuelLog = findFuelLogForTransaction(fuelLogs, t.id);
                    const fuelLine = formatFuelRowLineWithRate(linkedFuelLog);
                    const detailItemsLine = resolveCalendarDetailLine(fuelLine, t.items, lang);
                    const shopLine = !fuelLine && t.shopName && t.shopName.trim() ? t.shopName.trim() : null;
                    const catColor = cat?.color || (isInc ? '#10B981' : '#EF4444');
                    const catIcon = cat?.icon || 'Tag';
                    // [v7.6.48] When the row's main label is a sub-category
                    // name, the tile shows the sub-category's resolved
                    // icon instead of the parent tile.
                    const tileSub = t.subCategoryId ? cat?.subCategories?.find((s) => s.id === t.subCategoryId) : undefined;
                    // [v7.5.56] Shared badge on the row's wallet (finding 25).
                    const txWallet = findWalletForTx(t.walletId);
                    const txShared = isSharedWallet(txWallet);
                    const txOwner = getWalletOwnerName(txWallet);

                    return (
                      <tr key={t.id} className="hover:bg-slate-50 transition-colors">
                        <td className="py-3 px-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <CategoryTile
                              {...(tileSub
                                ? { icon: resolveSubCategoryIconValue(tileSub, cat) }
                                : { categoryId: cat?.id, icon: catIcon })}
                              color={catColor}
                              sizeClassName="w-7 h-7"
                              roundedClassName="rounded-xl"
                              iconClassName="w-3.5 h-3.5"
                              extraClassName="text-white shadow-2xs"
                            />
                            <div className="min-w-0">
                              {/* [v7.6.28] Both names must stay readable: the
                                  label wraps instead of truncating, so a
                                  long "category · sub-category" is fully
                                  shown and the amount column is untouched. */}
                              <div className="font-bold text-slate-900 break-words leading-snug">
                                {detailMainLabel}
                                {txShared && (
                                  <span className="ml-1.5 inline-flex items-center gap-0.5 text-[10px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded px-1 py-0.5 whitespace-nowrap" title={txOwner ? `${pick('ပိုင်ရှင်', 'Owner', lang)}: ${txOwner}` : undefined}>
                                    <Users className="w-2.5 h-2.5 shrink-0" />
                                    <span>{txOwner || (pick('မျှဝေထား', 'Shared', lang))}</span>
                                  </span>
                                )}
                              </div>
                              {detailItemsLine ? (
                                <div className="text-[11px] text-slate-500 break-words">{detailItemsLine}</div>
                              ) : t.note ? (
                                <div className="text-[11px] text-slate-500 truncate italic">"{t.note}"</div>
                              ) : null}
                              {shopLine ? (
                                <div className="text-[11px] text-slate-500 truncate flex items-center gap-1">
                                  <Store className="w-3 h-3 text-emerald-700 shrink-0" />
                                  <span className="truncate">{shopLine}</span>
                                </div>
                              ) : null}
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right shrink-0 whitespace-nowrap">
                          <button type="button" onClick={toggleExactAmounts}
                            className={`inline-block max-w-full truncate font-mono font-bold text-xs sm:text-sm cursor-pointer ${isInc ? 'text-emerald-700' : 'text-rose-600'}`}
                            title={isInc ? `+${formatMMK(t.amount)}` : `-${formatMMK(t.amount)}`}>
                            {isInc ? `+${fmtCell(t.amount)}` : `-${fmtCell(t.amount)}`}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
