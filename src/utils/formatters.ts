import { formatCurrency } from './currency';
import type { Lang } from './i18n';
import { nameOf, pick, textOf } from './i18nText';
import { getMonthNames } from './monthLabels';
import {
  formatSmartMyanmarAmount,
  getSmartNumeralStyle,
  getSmartUnitMode,
  resetSmartNumeralStyle,
  resetSmartUnitMode,
  setSmartNumeralStyle,
  setSmartUnitMode,
  SMART_NUMERAL_STYLE_KEY,
  SMART_UNIT_MODE_KEY,
  type SmartAmountFormatOptions,
  type SmartNumeralStyle,
  type SmartUnitMode,
  type SmartUnitSubStyle,
} from './myanmarAmount';

export {
  formatSmartMyanmarAmount,
  getSmartNumeralStyle,
  getSmartUnitMode,
  resetSmartNumeralStyle,
  resetSmartUnitMode,
  setSmartNumeralStyle,
  setSmartUnitMode,
  SMART_NUMERAL_STYLE_KEY,
  SMART_UNIT_MODE_KEY,
  type SmartAmountFormatOptions,
  type SmartNumeralStyle,
  type SmartUnitMode,
  type SmartUnitSubStyle,
};

export const formatMMK = (amount: number, useBurmeseNumerals = false): string => {
  const formattedNumber = Math.abs(amount).toLocaleString('en-US');
  
  if (useBurmeseNumerals) {
    const burmeseDigits = ['၀', '၁', '၂', '၃', '၄', '၅', '၆', '၇', '၈', '၉'];
    const myanmarNum = formattedNumber.replace(/[0-9]/g, (w) => burmeseDigits[+w]);
    return `${amount < 0 ? '-' : ''}${myanmarNum} ကျပ်`;
  }
  
  return `${amount < 0 ? '-' : ''}${formattedNumber} MMK`;
};

/**
 * Special compact Lakhs (သိန်း) formatting specifically for Table Views to save space.
 * Examples:
 * - 654,321 -> "6.54321" (or "၆.၅၄၃၂၁")
 * - 650,000 -> "6.5" (or "၆.၅")
 * - 7,500,000 -> "75" (or "၇၅")
 * - 750,000 -> "7.5" (or "၇.၅")
 */
// [v7.5.99] Amount-display mode: how stored MMK values render.
// 'lakh' (default, unchanged) cuts the number into lakhs
// ("15.07502 သိန်း"); 'kyat' shows the full kyat number
// ("1,507,502 ကျပ်"). Display-only: stored amounts, totals,
// budgets, limits and plan logic are untouched — every call site
// keeps calling formatLakhs with the same signature, and the mode
// only changes how that same value renders. The preference is
// local-only (localStorage, like ngwe_lang): never Firestore, so it
// works for guests too. It lives in a module variable so formatters
// stay pure functions of (amount, lang) called during render; App
// holds the same key in usePersistedState (which re-renders the
// tree) and calls setAmountDisplayMode synchronously before the
// state update, so the re-render already reads the new mode.
export type AmountDisplayMode = 'lakh' | 'kyat';

export const AMOUNT_DISPLAY_KEY = 'ngwe_amount_display';

const isValidAmountDisplayMode = (v: unknown): v is AmountDisplayMode =>
  v === 'lakh' || v === 'kyat';

const readStoredAmountDisplayMode = (): AmountDisplayMode => {
  try {
    if (typeof localStorage === 'undefined') return 'lakh';
    const raw = localStorage.getItem(AMOUNT_DISPLAY_KEY);
    if (!raw) return 'lakh';
    // Accept both the raw string ('kyat') and the JSON-quoted form
    // ('"kyat"') that usePersistedState writes.
    let parsed: unknown = raw;
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = raw;
    }
    return isValidAmountDisplayMode(parsed) ? parsed : 'lakh';
  } catch {
    return 'lakh';
  }
};

let __amountDisplayMode: AmountDisplayMode = readStoredAmountDisplayMode();

export const getAmountDisplayMode = (): AmountDisplayMode => __amountDisplayMode;

export const setAmountDisplayMode = (mode: AmountDisplayMode): void => {
  if (!isValidAmountDisplayMode(mode)) return;
  __amountDisplayMode = mode;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(AMOUNT_DISPLAY_KEY, mode);
    }
  } catch {
    // Storage unavailable (private mode) — the in-memory mode still
    // applies for this session.
  }
};

// Test helper: restores the default ('lakh') and clears the stored
// preference so formatter tests never leak mode into each other.
export const resetAmountDisplayMode = (): void => {
  __amountDisplayMode = 'lakh';
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(AMOUNT_DISPLAY_KEY);
    }
  } catch {
    // ignore
  }
};

/**
 * [v7.0.7] Compact Lakhs formatter — English numerals + " သိန်း" suffix.
 * Uses up to 5 decimals (drops trailing zeros). Precision: 1 MMK.
 * Examples: 1110500 → "11.105 သိန်း" | 650000 → "6.5 သိန်း" | 7500000 → "75 သိန်း"
 */
// [v7.5.99] The lakh form, verbatim from the old formatLakhs body.
// Kept as the explicit lakh-only route for any display that must
// stay in lakhs regardless of the user's mode (e.g. a non-MMK amount
// that was already converted to MMK is NOT such a case — only a
// display whose unit is lakhs by definition belongs here).
// [v7.6.85] Lakh form, 4-way unit + zh x10 scaling (spec 4.7). The
// unscaled value rounds to 5 places FIRST (existing behaviour), then
// scales x10 and re-rounds to 4 — the second rounding moves the
// display by at most 0.0001 万 (10 kyat). Zero / non-finite / sign
// conventions unchanged.
export const formatLakhAmount = (amount: number, lang: Lang = 'my'): string => {
  if (!Number.isFinite(amount)) return '—';
  const unit = lang === 'my' ? ' သိန်း' : lang === 'th' ? ' แสน' : lang === 'zh' ? ' 万' : ' L';
  if (amount === 0) return '0' + unit;
  const sign = amount < 0 ? '-' : '';
  const str = Number((Math.abs(amount) / 100000).toFixed(5)).toString();
  if (lang === 'zh') return sign + Number((Number(str) * 10).toFixed(4)).toString() + unit;
  return sign + str + unit;
};

// [v7.5.99] Full-kyat form: thousand-grouped whole kyats with the
// same sign-first / zero / non-finite conventions as the lakh form.
// Fractional amounts round to the NEAREST whole kyat, display-only —
// the stored value is never changed. Examples: 1507502 →
// "1,507,502 ကျပ်" | -5200 → "-5,200 ကျပ်" | 0 → "0 ကျပ်".
// [v7.6.85] Kyat form, 4-way unit, NO scaling in any language
// (kyat is kyat). Same shape as today: sign + grouped kyats + unit.
export const formatKyatAmount = (amount: number, lang: Lang = 'my'): string => {
  if (!Number.isFinite(amount)) return '—';
  const unit = lang === 'my' ? ' ကျပ်' : lang === 'th' ? ' จ๊าด' : lang === 'zh' ? ' 缅元' : ' MMK';
  if (amount === 0) return '0' + unit;
  const sign = amount < 0 ? '-' : '';
  const grouped = Math.round(Math.abs(amount)).toLocaleString('en-US');
  return sign + grouped + unit;
};

// [v7.5.99] Absolute grouped whole kyats, no suffix — the calendar
// cells' short form in kyat mode. Absolute and suffix-less by design:
// SmartCalendarCard's callers supply their own +/- sign, and the
// lakh branch is likewise a bare number. The tapped exact view
// already shows the suffixed formatMMK string in the same cells.
export const formatAbsoluteKyats = (amount: number): string => {
  if (!Number.isFinite(amount)) return '0';
  return Math.round(Math.abs(amount)).toLocaleString('en-US');
};

export const formatLakhs = (amount: number, lang: Lang = 'my'): string => {
  if (getAmountDisplayMode() === 'kyat') {
    return formatKyatAmount(amount, lang);
  }
  const smartMode = getSmartUnitMode();
  if (smartMode !== 'off') {
    return formatSmartMyanmarAmount(amount, {
      lang,
      subStyle: smartMode,
      numerals: getSmartNumeralStyle(),
    });
  }
  return formatLakhAmount(amount, lang);
};

// [v7.6.85] M22 long-form date (spec 4.6, filed patterns, Gregorian
// year in all four languages — Q4). my/en branches byte-identical.
export const formatDateDisplay = (dateString: string, lang: Lang = 'my'): string => {
  if (!dateString) return '';
  const parts = dateString.split('-');
  if (parts.length !== 3) return dateString;
  const [year, month, day] = parts;
  const mIdx = parseInt(month, 10) - 1;
  const dNum = parseInt(day, 10);
  if (lang === 'th') return `${dNum} ${getMonthNames('th')[mIdx]} ${year}`;
  if (lang === 'zh') return `${year}年${getMonthNames('zh')[mIdx]}${dNum}日`;
  if (lang === 'en') {
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${dNum} ${months[mIdx]} ${year}`;
  }
  return `${year} ခုနှစ်၊ ${parseInt(month)} လ၊ ${dNum} ရက်`;
};

// [v7.5.55 D23] Short DD/MM/YYYY date (the app-wide date format chosen in
// v7.5.54). Unlike formatDateDisplay this is NOT long-form — debt dates
// (due / start / repayment) render as e.g. 03/11/2026 in both languages.
export const formatShortDate = (dateString: string): string => {
  if (!dateString) return '';
  const parts = dateString.split('-');
  if (parts.length !== 3) return dateString;
  const [year, month, day] = parts;
  return `${day.padStart(2, '0')}/${month.padStart(2, '0')}/${year}`;
};

export const getCategoryDisplayName = (
  categoryId: string,
  categories: { id: string; name: string; nameEn?: string; nameTh?: string; nameZh?: string }[] = [],
  lang: Lang = 'my'
): string => {
  if (!categoryId) return pick('အထွေထွေ', 'General', lang);
  const found = categories.find((c) => c.id === categoryId);
  if (found) {
    return nameOf(found, lang);
  }
  const map: Record<string, { my: string; en: string; th?: string; zh?: string }> = {
    cat_food: { my: 'အစားအသောက်နှင့် ကုန်စုံ', en: 'Food & Groceries', th: 'อาหารและของชำ', zh: '餐饮与日用品' },
    cat_transport: { my: 'သယ်ယူပို့ဆောင်ရေးနှင့် လမ်းစရိတ်', en: 'Transportation & Travel', th: 'การเดินทางและค่าเดินทาง', zh: '交通与出行' },
    cat_vehicle: { my: '🚘 ယာဉ်စီမံခန့်ခွဲမှု', en: 'Vehicle Management', th: '🚘 การจัดการยานพาหนะ', zh: '🚘 车辆管理' },
    cat_utilities: { my: 'အိမ်စရိတ်နှင့် ဘေလ်များ', en: 'Bills & Utilities', th: 'ค่าใช้จ่ายในบ้านและบิลต่าง ๆ', zh: '家庭开支与账单' },
    cat_shopping: { my: 'ဈေးဝယ်ခြင်း / အဝတ်အထည်', en: 'Shopping', th: 'ช้อปปิ้ง', zh: '购物' },
    cat_health: { my: 'ကျန်းမာရေးနှင့် ဆေးဝါး', en: 'Health & Medical', th: 'ยาและสุขภาพ', zh: '医药与健康' },
    cat_charity: { my: 'လှူဒါန်းခြင်းနှင့် ကုသိုလ်', en: 'Charity & Donation', th: 'การบริจาค / การกุศล', zh: '捐赠与慈善' },
    cat_entertainment: { my: 'အပန်းဖြေခြင်းနှင့် ဖျော်ဖြေရေး', en: 'Entertainment', th: 'บันเทิง / พักผ่อน', zh: '娱乐 / 休闲' },
    cat_expense_other: { my: 'အခြား အသုံးစရိတ်များ', en: 'Other Expenses', th: 'ค่าใช้จ่ายอื่น ๆ', zh: '其他支出' },
    cat_salary: { my: 'လစာဝင်ငွေ', en: 'Salary', th: 'เงินเดือน', zh: '工资' },
    cat_business: { my: 'လုပ်ငန်းဝင်ငွေ', en: 'Business Income', th: 'รายได้จากธุรกิจ', zh: '企业收入' },
    cat_freelance: { my: 'ဖရီးလန့် / အခကြေးငွေ', en: 'Freelance', th: 'งานฟรีแลนซ์', zh: '自由职业' },
    cat_bonus: { my: 'ဆုကြေး / ဘောနပ်စ်', en: 'Bonus', th: 'โบนัส', zh: '奖金' },
    cat_investment: { my: 'ရင်းနှီးမြှုပ်နှံမှု အမြတ်', en: 'Investment', th: 'การลงทุน', zh: '投资' },
    cat_income_other: { my: 'အခြား ဝင်ငွေများ', en: 'Other Income', th: 'รายรับอื่น ๆ', zh: '其他收入' },
    cat_transfer: { my: 'ငွေလွှဲပြောင်းမှု', en: 'Transfer', th: 'การโอนเงิน', zh: '转账' },
    cat_debt_issued: { my: 'ချေးငွေ ထုတ်ပေးခြင်း', en: 'Debt Issued', th: 'ปล่อยเงินกู้', zh: '发放贷款' },
    cat_debt_received: { my: 'ချေးငွေ ရယူခြင်း', en: 'Debt Received', th: 'รับเงินกู้', zh: '收到借款' },
    cat_debt_repayment: { my: 'ကြွေးယူသူမှ ပြန်ဆပ်ခြင်း', en: 'Borrower Repays', th: 'ผู้กู้ชำระคืน', zh: '借款人还款' },
    cat_debt_payment: { my: 'ကြွေးရှင်ထံ ပြန်ဆပ်ခြင်း', en: 'Repay to Lender', th: 'ชำระคืนให้ผู้ให้กู้', zh: '向贷款人还款' },
    cat_reconcile: { my: 'စာရင်းညှိချက်', en: 'Reconciliation', th: 'การปรับยอด', zh: '对账调整' },
  };
  if (map[categoryId]) return textOf(map[categoryId], lang);
  return categoryId.replace(/^cat_/, '').replace(/_/g, ' ');
};

export const isOverdue = (dueDate?: string): boolean => {
  if (!dueDate) return false;
  // [v7.5.55] Local date, not UTC: toISOString() is UTC, so a debt due
  // yesterday was not flagged overdue until 06:30 local (UTC+6:30).
  const now = new Date();
  const todayStr =
    now.getFullYear() + '-' +
    String(now.getMonth() + 1).padStart(2, '0') + '-' +
    String(now.getDate()).padStart(2, '0');
  return dueDate < todayStr;
};

export const exportToCSV = (
  transactions: any[],
  categoriesMap: Record<string, string>,
  walletsMap: Record<string, string>,
  subCategoriesMap: Record<string, string> = {}
) => {
  const headers = [
    'Date (ရက်စွဲ)',
    'Type (အမျိုးအစား)',
    'Category (ခေါင်းစဉ်)',
    'Sub-Category (ကဏ္ဍခွဲ)',
    'Wallet (ပိုက်ဆံအိတ်)',
    'Amount (ပမာဏ MMK)',
    'Note (မှတ်ချက်)',
  ];

  const rows = transactions.map((t) => [
    t.date,
    t.type === 'income' ? 'ဝင်ငွေ (Income)' : 'ထွက်ငွေ (Expense)',
    categoriesMap[t.category] || t.category,
    (t.subCategoryId && subCategoriesMap[t.subCategoryId]) || '-',
    walletsMap[t.walletId] || t.walletId,
    t.amount,
    `"${(t.note || '').replace(/"/g, '""')}"`,
  ]);

  const csvContent =
    'data:text/csv;charset=utf-8,\uFEFF' +
    [headers.join(','), ...rows.map((e) => e.join(','))].join('\n');
  const encodedUri = encodeURI(csvContent);
  const link = document.createElement('a');
  link.setAttribute('href', encodedUri);
  link.setAttribute(
    'download',
    `ngwe-sar-yin-transactions-${new Date().toISOString().split('T')[0]}.csv`
  );
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
};
