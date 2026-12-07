// [v7.6.67] Full month names (no invented abbreviations — the
// drop down, the picker sheet and the card title all read from
// this one source since v7.6.68; the lists themselves moved here
// from TransactionsView in that version). Lists are
// duplicated per the established pattern (see formatLocalizedDate
// in TransactionsView.tsx).
// [v7.6.68] Moved here from TransactionsView.tsx so the month
// picker sheet shares the one source of truth with the card.
// [v7.6.85] Thai/Chinese month + weekday names (filed dates-th-zh.json).
// Canonical th/zh short forms per Q11; the my/en variant sets are
// preserved (December short 'ဒီဇင်' vs 'ဒီဇ'; Saturday short 'နေ' vs
// 'စနေ') via the Alt helpers below — do NOT unify my/en.
import type { Lang } from './i18n';

export const MONTHS_MY_FULL = [
  'ဇန်နဝါရီ', 'ဖေဖော်ဝါရီ', 'မတ်', 'ဧပြီ', 'မေ', 'ဇွန်',
  'ဇူလိုင်', 'သြဂုတ်', 'စက်တင်ဘာ', 'အောက်တိုဘာ', 'နိုဝင်ဘာ', 'ဒီဇင်ဘာ',
];
export const MONTHS_EN_FULL = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
export const MONTHS_TH_FULL = [
  'มกราคม',
  'กุมภาพันธ์',
  'มีนาคม',
  'เมษายน',
  'พฤษภาคม',
  'มิถุนายน',
  'กรกฎาคม',
  'สิงหาคม',
  'กันยายน',
  'ตุลาคม',
  'พฤศจิกายน',
  'ธันวาคม',
];
export const MONTHS_ZH_FULL = [
  '一月',
  '二月',
  '三月',
  '四月',
  '五月',
  '六月',
  '七月',
  '八月',
  '九月',
  '十月',
  '十一月',
  '十二月',
];
export const MONTHS_SHORT_MY = [
  'ဇန်',
  'ဖေဖော်',
  'မတ်',
  'ဧပြီ',
  'မေ',
  'ဇွန်',
  'ဇူလိုင်',
  'သြဂုတ်',
  'စက်',
  'အောက်',
  'နို',
  'ဒီဇင်',
];
export const MONTHS_SHORT_EN = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];
export const MONTHS_SHORT_MY_ALT = [
  'ဇန်',
  'ဖေဖော်',
  'မတ်',
  'ဧပြီ',
  'မေ',
  'ဇွန်',
  'ဇူလိုင်',
  'သြဂုတ်',
  'စက်',
  'အောက်',
  'နို',
  'ဒီဇ',
];
export const MONTHS_SHORT_TH = [
  'ม.ค.',
  'ก.พ.',
  'มี.ค.',
  'เม.ย.',
  'พ.ค.',
  'มิ.ย.',
  'ก.ค.',
  'ส.ค.',
  'ก.ย.',
  'ต.ค.',
  'พ.ย.',
  'ธ.ค.',
];
export const MONTHS_SHORT_ZH = [
  '1月',
  '2月',
  '3月',
  '4月',
  '5月',
  '6月',
  '7月',
  '8月',
  '9月',
  '10月',
  '11月',
  '12月',
];
export const WEEKDAYS_MY = [
  'တနင်္ဂနွေ',
  'တနင်္လာ',
  'အင်္ဂါ',
  'ဗုဒ္ဓဟူး',
  'ကြာသပတေး',
  'သောကြာ',
  'စနေ',
];
export const WEEKDAYS_EN = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];
export const WEEKDAYS_TH_FULL = [
  'วันอาทิตย์',
  'วันจันทร์',
  'วันอังคาร',
  'วันพุธ',
  'วันพฤหัสบดี',
  'วันศุกร์',
  'วันเสาร์',
];
export const WEEKDAYS_ZH_FULL = [
  '星期日',
  '星期一',
  '星期二',
  '星期三',
  '星期四',
  '星期五',
  '星期六',
];
export const WEEKDAYS_SHORT_MY = [
  'နွေ',
  'လာ',
  'ဂါ',
  'ဟူး',
  'ကြာ',
  'သော',
  'နေ',
];
export const WEEKDAYS_SHORT_EN = [
  'Su',
  'Mo',
  'Tu',
  'We',
  'Th',
  'Fr',
  'Sa',
];
export const WEEKDAYS_SHORT_MY_ALT = [
  'နွေ',
  'လာ',
  'ဂါ',
  'ဟူး',
  'ကြာ',
  'သော',
  'စနေ',
];
export const WEEKDAYS_SHORT_TH = [
  'อา.',
  'จ.',
  'อ.',
  'พ.',
  'พฤ.',
  'ศ.',
  'ส.',
];
export const WEEKDAYS_SHORT_ZH = [
  '周日',
  '周一',
  '周二',
  '周三',
  '周四',
  '周五',
  '周六',
];
export const WEEKDAYS_1CHAR_ZH = [
  '日',
  '一',
  '二',
  '三',
  '四',
  '五',
  '六',
];
export const WEEKDAYS_MEDIUM_MY = [
  'တနင်္ဂနွေ',
  'တနင်္လာ',
  'အင်္ဂါ',
  'ဗုဒ္ဓဟူး',
  'ကြာသပတေး',
  'သောကြာ',
  'စနေ',
];
export const WEEKDAYS_MEDIUM_EN = [
  'Sun',
  'Mon',
  'Tue',
  'Wed',
  'Thu',
  'Fri',
  'Sat',
];
export const SCOPE_LABELS_MY: Record<string, string> = {
  this_month: 'ယခုလ',
  last_month: 'ပြီးခဲ့သောလ',
  this_week: 'ဒီအပတ်',
  today: 'ဒီနေ့',
  yesterday: 'မနေ့က',
  specific_date: 'သတ်မှတ်ရက်',
  custom_range: 'ရက်အပိုင်းအခြား',
};
export const SCOPE_LABELS_EN: Record<string, string> = {
  this_month: 'This Month',
  last_month: 'Last Month',
  this_week: 'This Week',
  today: 'Today',
  yesterday: 'Yesterday',
  specific_date: 'Specific Date',
  custom_range: 'Custom Range',
};
export const SCOPE_LABELS_TH: Record<string, string> = {
  this_month: 'เดือนนี้',
  last_month: 'เดือนที่แล้ว',
  this_week: 'สัปดาห์นี้',
  today: 'วันนี้',
  yesterday: 'เมื่อวาน',
  specific_date: 'วันที่ระบุ',
  custom_range: 'ช่วงวันที่กำหนดเอง',
};
export const SCOPE_LABELS_ZH: Record<string, string> = {
  this_month: '本月',
  last_month: '上个月',
  this_week: '本周',
  today: '今天',
  yesterday: '昨天',
  specific_date: '指定日期',
  custom_range: '自定义范围',
};

// [v7.6.85] Shared scope-label source (filed monthScopeLabels).
// The MonthPickerSheet quick ranges and monthDropdownLabel read the same
// dicts via this helper.
export function getScopeLabels(lang: Lang): Record<string, string> {
  if (lang === 'my') return SCOPE_LABELS_MY;
  if (lang === 'th') return SCOPE_LABELS_TH;
  if (lang === 'zh') return SCOPE_LABELS_ZH;
  return SCOPE_LABELS_EN;
}

const _monthMap: Partial<Record<Lang, string[]>> = {
  my: MONTHS_MY_FULL, en: MONTHS_EN_FULL, th: MONTHS_TH_FULL, zh: MONTHS_ZH_FULL,
};
export function getMonthNames(lang: Lang): string[] { return _monthMap[lang] ?? MONTHS_EN_FULL; }
const _monthShortMap: Partial<Record<Lang, string[]>> = {
  my: MONTHS_SHORT_MY, en: MONTHS_SHORT_EN, th: MONTHS_SHORT_TH, zh: MONTHS_SHORT_ZH,
};
export function getMonthShortNames(lang: Lang): string[] { return _monthShortMap[lang] ?? MONTHS_SHORT_EN; }
const _monthShortAltMap: Partial<Record<Lang, string[]>> = {
  my: MONTHS_SHORT_MY_ALT, en: MONTHS_SHORT_EN, th: MONTHS_SHORT_TH, zh: MONTHS_SHORT_ZH,
};
export function getMonthShortNamesAlt(lang: Lang): string[] { return _monthShortAltMap[lang] ?? MONTHS_SHORT_EN; }
const _weekdayMap: Partial<Record<Lang, string[]>> = {
  my: WEEKDAYS_MY, en: WEEKDAYS_EN, th: WEEKDAYS_TH_FULL, zh: WEEKDAYS_ZH_FULL,
};
export function getWeekdayNames(lang: Lang): string[] { return _weekdayMap[lang] ?? WEEKDAYS_EN; }
const _weekdayShortMap: Partial<Record<Lang, string[]>> = {
  my: WEEKDAYS_SHORT_MY, en: WEEKDAYS_SHORT_EN, th: WEEKDAYS_SHORT_TH, zh: WEEKDAYS_SHORT_ZH,
};
export function getWeekdayShortNames(lang: Lang): string[] { return _weekdayShortMap[lang] ?? WEEKDAYS_SHORT_EN; }
const _weekdayShortAltMap: Partial<Record<Lang, string[]>> = {
  my: WEEKDAYS_SHORT_MY_ALT, en: WEEKDAYS_SHORT_EN, th: WEEKDAYS_SHORT_TH, zh: WEEKDAYS_SHORT_ZH,
};
export function getWeekdayShortNamesAlt(lang: Lang): string[] { return _weekdayShortAltMap[lang] ?? WEEKDAYS_SHORT_EN; }
// [v7.6.85] SmartCalendarCard weekDays variant: my full weekdays,
// en 3-letter abbreviations (Sun/Mon/...). th/zh use the filed full sets.
const _weekdayMediumMap: Partial<Record<Lang, string[]>> = {
  my: WEEKDAYS_MEDIUM_MY, en: WEEKDAYS_MEDIUM_EN, th: WEEKDAYS_TH_FULL, zh: WEEKDAYS_ZH_FULL,
};
export function getWeekdayMediumNames(lang: Lang): string[] { return _weekdayMediumMap[lang] ?? WEEKDAYS_MEDIUM_EN; }

export const formatMonthPrefixLabel = (prefix: string, lang: Lang): string => {
  const parts = prefix.split('-');
  if (parts.length !== 2) return prefix;
  const year = parseInt(parts[0], 10);
  const monthIdx = parseInt(parts[1], 10) - 1;
  if (isNaN(year) || monthIdx < 0 || monthIdx > 11) return prefix;
  const month = getMonthNames(lang)[monthIdx];
  if (lang === 'zh') return `${year}年${month}`;
  return `${month} ${year}`;
};

