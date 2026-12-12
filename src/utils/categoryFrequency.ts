// [v7.6.17] Frequency ordering for the entry-form category picker.
// The sort already existed in CategoryPickerModal but counted from
// the OPTIONAL allTransactions prop, which TransactionModal never
// passed — so every count was 0 and the list fell back to pure
// alphabetical order. These pure helpers hold the ordering rules
// (tested directly in categoryFrequency7617.test.ts); the picker
// wires them to its own state, and TransactionModal passes its
// transactions in.
//
// Counting rule (mirrors TransactionModal's filteredCats): a
// transaction counts toward the active type tab when its type
// matches the tab, OR when it belongs to the transfer category
// (cat_transfer is shown on both tabs, so it keeps its
// cross-type count). Zero-use categories / sub-categories are
// NEVER hidden — they stay at the bottom in alphabetical order.
// Ties break alphabetically by display name, byte-identical to
// the picker's previous tie-break.
import type {
  Category,
  SubCategory,
  Transaction,
  TransactionType,
} from '../types';
import type { Lang } from './i18n';
import { nameOf } from './i18nText';
import { getLocalDateString } from './dateUtils';



function displayName(
  item: { name: string; nameEn: string },
  lang: Lang,
): string {
  return nameOf(item, lang);
}

function countsForTab(t: Transaction, activeType: TransactionType): boolean {
  return t.type === activeType || t.category === 'cat_transfer';
}

function byScoreThenName(
  scoreA: number,
  scoreB: number,
  a: { name: string; nameEn: string },
  b: { name: string; nameEn: string },
  lang: Lang,
): number {
  if (scoreB !== scoreA) return scoreB - scoreA;
  return displayName(a, lang).localeCompare(displayName(b, lang));
}

/**
 * Recent usage gets more weight, while older history still contributes
 * enough to keep familiar categories discoverable. Date-only values are
 * compared in UTC so local timezone offsets cannot move a transaction
 * across a bucket boundary. Invalid dates are ignored.
 */
export function categoryFrecencyWeight(date: string, today = getLocalDateString()): number {
  const parseDate = (value: string): number | null => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const time = Date.parse(`${value}T00:00:00Z`);
    if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== value) return null;
    return time;
  };
  const transactionTime = parseDate(date);
  const todayTime = parseDate(today);
  if (transactionTime === null || todayTime === null) return 0;

  const ageDays = Math.max(0, Math.floor((todayTime - transactionTime) / 86_400_000));
  if (ageDays <= 7) return 4;
  if (ageDays <= 30) return 2;
  if (ageDays <= 90) return 1;
  return 0.3;
}

function scoreTransactions(
  transactions: Transaction[] | undefined,
  activeType: TransactionType,
  getKey: (transaction: Transaction) => string | undefined,
  today?: string,
): Map<string, number> {
  const scoreMap = new Map<string, number>();
  const referenceDate = today ?? getLocalDateString();
  transactions?.forEach((transaction) => {
    const key = getKey(transaction);
    if (!key || !countsForTab(transaction, activeType)) return;
    const weight = categoryFrecencyWeight(transaction.date, referenceDate);
    if (weight > 0) scoreMap.set(key, (scoreMap.get(key) || 0) + weight);
  });
  return scoreMap;
}

/** Categories with the strongest recent usage first (scoped to the active type tab). */
export function sortCategoriesByFrequency(
  categories: Category[],
  transactions: Transaction[] | undefined,
  activeType: TransactionType,
  lang: Lang,
  today?: string,
): Category[] {
  const scoreMap = scoreTransactions(transactions, activeType, (t) => t.category, today);
  return [...categories].sort((a, b) =>
    byScoreThenName(
      scoreMap.get(a.id) || 0,
      scoreMap.get(b.id) || 0,
      a,
      b,
      lang,
    ),
  );
}

/** Sub-categories with strongest recent usage first (same tab scoping). */
export function sortSubCategoriesByFrequency(
  subCategories: SubCategory[],
  transactions: Transaction[] | undefined,
  categoryId: string,
  activeType: TransactionType,
  lang: Lang,
  today?: string,
): SubCategory[] {
  const scoreMap = scoreTransactions(
    transactions?.filter((transaction) => transaction.category === categoryId),
    activeType,
    (transaction) => transaction.subCategoryId,
    today,
  );
  return [...subCategories].sort((a, b) =>
    byScoreThenName(
      scoreMap.get(a.id) || 0,
      scoreMap.get(b.id) || 0,
      a,
      b,
      lang,
    ),
  );
}
