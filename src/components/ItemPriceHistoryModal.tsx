import React, { useState, useMemo } from 'react';
import { History, TrendingUp, TrendingDown, Minus, Search, Calendar, Tag, Info, X } from 'lucide-react';
import { Category, Transaction, Wallet as WalletType } from '../types';
import type { TransactionSplit } from '../types';
import { formatMMK } from '../utils/formatters';
import { displayMenuUnit } from '../utils/shopMenuUpdate';
import { resolveSplitShopName } from '../utils/transactionSplits';
import { normalizeItemName, parseNoteAsItem } from '../utils/itemIntelligence';
import { CategoryTile } from './CategoryIcon';
import { buildWalletMap } from '../utils/walletBalance';
import { HeadingInfoButton, useHeadingInfo } from './HeadingInfo';
import { t, type Lang } from '../utils/i18n';
import { nameOf, pick, pickTpl } from '../utils/i18nText';
import { useDialogFocus } from '../hooks/useDialogFocus';

interface PriceRecord {
  id: string;
  date: string;
  amount: number;
  quantity?: number;
  walletId: string;
  categoryId: string;
  subCategoryId?: string;
  note?: string;
  shopName?: string; // [v7.5.54] Shop where this purchase was made
  isShoppingItem?: boolean;
  // [v7.5.55 C9] True for sub-category / note records: amount is the
  // WHOLE TRIP total, not a per-unit price.
  isTripTotal?: boolean;
}

interface ItemPriceHistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  transactions: Transaction[];
  categories: Category[];
  wallets: WalletType[];
  lang: Lang;
}

/**
 * [v7.6.64 F-2] The stored split row that names one shopping item.
 * A split-saved row carries its own item name (`splits[].itemName`),
 * so an item whose normalized name matches that row belongs to the
 * ROW's category/sub-category/shop — the same stored breakdown the
 * live save used — not to the record's primary category/entry shop.
 * Disambiguation is IDENTICAL to Team A's F-1 direct match in
 * `attributeItemsToShops` (transactionSplits.ts): same normalized
 * name, then stored amount equal to the item's amount (kyat-rounded
 * at 2dp), then unit equality, then first row wins remaining ties
 * (strict `>` keeps the earliest row). Returns undefined when no
 * named row matches: old amount-only splits, unnamed rows and
 * parked shopping items keep the record-level fields verbatim.
 * Shared with ItemPriceAnalyticsView (the other Price Compare
 * reader) so both paths agree; the stored splits are read
 * directly — never a form-time helper, and no
 * attribution is ever invented for an unnamed row.
 */
export function findSplitRowForItem(
  item: { name: string; amount?: number; unit?: string },
  splits: TransactionSplit[] | undefined,
): TransactionSplit | undefined {
  const itemKey = normalizeItemName(item.name || '').key;
  if (!itemKey || !Array.isArray(splits) || splits.length === 0) return undefined;
  const toKyat = (n: number): number => Math.round(n * 100) / 100;
  const itemAmount = toKyat(item.amount || 0);
  const itemUnit = (item.unit || '').trim();
  let best: TransactionSplit | undefined;
  let bestScore = -1;
  for (const row of splits) {
    const rowName = (row.itemName || '').trim();
    if (!rowName || normalizeItemName(rowName).key !== itemKey) continue;
    const rowAmount =
      typeof row.amount === 'number' && Number.isFinite(row.amount) ? row.amount : 0;
    const amountMatch = toKyat(rowAmount) === itemAmount ? 2 : 0;
    const rowUnit = (row.unit || '').trim();
    const unitMatch = rowUnit && itemUnit && rowUnit === itemUnit ? 1 : 0;
    const score = amountMatch + unitMatch;
    if (score > bestScore) {
      bestScore = score;
      best = row;
    }
  }
  return best;
}

export const ItemPriceHistoryModal: React.FC<ItemPriceHistoryModalProps> = ({
  isOpen,
  onClose,
  transactions,
  categories,
  wallets,
  lang,
}) => {
  const dialogRef = React.useRef<HTMLDivElement>(null);
  useDialogFocus(isOpen, dialogRef, onClose);
  const [searchTerm, setSearchTerm] = useState('');
  // [v7.6.64] Heading explanation behind an info icon.
  const priceHistoryInfo = useHeadingInfo();
  const [selectedCatFilter, setSelectedCatFilter] = useState<string>('all');

  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const walletMap = useMemo(() => buildWalletMap(wallets), [wallets]);

  // Build a map of all subcategories with their parent category
  const subCategoryList = useMemo(() => {
    const list: { id: string; name: string; nameEn: string; categoryId: string }[] = [];
    categories.forEach((cat) => {
      if (cat.subCategories) {
        cat.subCategories.forEach((sub) => {
          list.push({
            id: sub.id,
            name: sub.name,
            nameEn: sub.nameEn,
            categoryId: cat.id,
          });
        });
      }
    });
    return list;
  }, [categories]);

  // Group all expense transactions and shopping items by item
  const itemHistories = useMemo(() => {
    const expenseTxs = transactions
      .filter((t) => t.type === 'expense')
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    // Map by key: subCategoryId, lowercased item name (from shopping lists), or note
    const grouped = new Map<
      string,
      {
        key: string;
        displayName: string;
        displayNameEn: string;
        categoryId: string;
        subCategoryId?: string;
        isShoppingItem?: boolean;
        records: PriceRecord[];
      }
    >();

    expenseTxs.forEach((tx) => {
      // 1. Process individual shopping list items if available
      if (tx.items && tx.items.length > 0) {
        tx.items.forEach((item) => {
          if (item.name && item.name.trim().length >= 1) {
            // [v7.5.53] Same normalizer as the comparison view, so
            // "ဆန် ၁ပြည်" and "ဆန်" share one history (split by unit).
            const norm = normalizeItemName(item.name);
            if (!norm.key) return;
            // [v7.5.55 C18] Same key as Analytics (normalized name + unit,
            // no source prefix) so one item bought two ways is one card.
            const key = `${norm.key}|${norm.unit}`;
            const unitPrice =
              item.price > 0
                ? item.price
                : item.quantity > 0 && item.amount
                ? item.amount / item.quantity
                : item.amount || 0;

            if (unitPrice > 0) {
              // [v7.6.64 F-2] Attribute this item to its stored split
              // row when one names it; otherwise the record-level
              // fields below stay exactly as today. Group creation
              // above is untouched (first-record-wins, as before).
              const splitRow = findSplitRowForItem(item, tx.splits);
              const recordCategoryId = splitRow ? splitRow.categoryId || tx.category : tx.category;
              const recordSubCategoryId = splitRow ? splitRow.subCategoryId : tx.subCategoryId;
              const recordShopName = splitRow ? resolveSplitShopName(splitRow, tx.shopName) : tx.shopName;
              if (!grouped.has(key)) {
                grouped.set(key, {
                  key,
                  displayName: norm.display + (norm.unit ? ' · ' + norm.unit : ''),
                  displayNameEn: norm.display + (norm.unit ? ' · ' + norm.unit : ''),
                  categoryId: tx.category,
                  subCategoryId: tx.subCategoryId,
                  isShoppingItem: true,
                  records: [],
                });
              }
              grouped.get(key)!.records.push({
                id: `${tx.id}_${item.id || item.name}`,
                date: tx.date,
                amount: unitPrice,
                quantity: item.quantity,
                walletId: tx.walletId,
                categoryId: recordCategoryId,
                subCategoryId: recordSubCategoryId,
                // [v7.6.01] Display-time note (built in this useMemo
                // from props, never saved): the item's own normalized
                // unit, not a hardcoded 'ခု'. A unit-less item still
                // reads 'ခု' — displayMenuUnit defaults to it.
                note: item.quantity && item.quantity > 1 ? `x${item.quantity} ${displayMenuUnit(item.unit)} (စုစုပေါင်း ${formatMMK(item.amount || unitPrice * item.quantity)})` : undefined,
                shopName: recordShopName,
                isShoppingItem: true,
              });
            }
          }
        });
      }

      // 2. Process subcategories for direct expenses (without shopping list items)
      // [v7.5.55 C19] Vehicle sub-categories are costs, not purchasable
      // items — excluded here exactly as in Compare Price.
      // [v7.5.55 C9] This record is a TRIP TOTAL, not a per-unit price.
      if ((!tx.items || tx.items.length === 0) && tx.subCategoryId && !tx.subCategoryId.startsWith('sub_veh_')) {
        const sub = subCategoryList.find((s) => s.id === tx.subCategoryId);
        if (sub) {
          // [v7.5.55 C18] Same key as Analytics: normalized sub-category
          // name + unit (no sub_ prefix).
          const norm = normalizeItemName(nameOf(sub, lang));
          if (!norm.key) return;
          const key = `${norm.key}|${norm.unit}`;
          if (!grouped.has(key)) {
            grouped.set(key, {
              key,
              displayName: norm.display + (norm.unit ? ' · ' + norm.unit : ''),
              displayNameEn: norm.display + (norm.unit ? ' · ' + norm.unit : ''),
              categoryId: sub.categoryId,
              subCategoryId: sub.id,
              records: [],
            });
          }
          grouped.get(key)!.records.push({
            id: tx.id,
            date: tx.date,
            amount: tx.amount,
            walletId: tx.walletId,
            categoryId: tx.category,
            subCategoryId: tx.subCategoryId,
            note: tx.note,
            shopName: tx.shopName,
            isTripTotal: true,
          });
        }
      } else if ((!tx.items || tx.items.length === 0) && tx.note && tx.note.trim().length >= 1) {
        // 3. Process note if no items and no subcategory
        // [v7.5.55 D20] Only an explicit item signal becomes an item —
        // free-text notes must not become phantom catalog items.
        const parsed = parseNoteAsItem(tx.note);
        if (!parsed) return;
        const norm = normalizeItemName(tx.note);
        if (!norm.key) return;
        // [v7.5.55 C18] Same key as Analytics (no note_ prefix).
        const key = `${norm.key}|${norm.unit}`;
        if (!grouped.has(key)) {
          grouped.set(key, {
            key,
            displayName: norm.display + (norm.unit ? ' · ' + norm.unit : ''),
            displayNameEn: norm.display + (norm.unit ? ' · ' + norm.unit : ''),
            categoryId: tx.category,
            records: [],
          });
        }
        grouped.get(key)!.records.push({
          id: tx.id,
          date: tx.date,
          amount: tx.amount,
          walletId: tx.walletId,
          categoryId: tx.category,
          note: tx.note,
          shopName: tx.shopName,
          isTripTotal: true,
        });
      }
    });

    // Only include items with at least 1 record
    const results = Array.from(grouped.values()).map((item) => {
      // Sort records chronological ascending for delta computation
      const sortedRecords = [...item.records].sort(
        (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
      );
      // [v7.5.55 C9] Price trend is computed from TRUE per-unit records
      // only. Trip totals are shown as totals and never trended as if
      // they were unit prices.
      const unitRecords = sortedRecords.filter((r) => !r.isTripTotal);
      const isTripTotalOnly = unitRecords.length === 0;
      const trendBase = isTripTotalOnly ? sortedRecords : unitRecords;
      const latest = trendBase[trendBase.length - 1];
      const previous = trendBase.length > 1 ? trendBase[trendBase.length - 2] : null;

      let priceChange = 0;
      let priceChangePercent = 0;
      let trend: 'up' | 'down' | 'same' | 'initial' = 'initial';

      // No unit-price trend exists for totals-only items.
      if (!isTripTotalOnly && previous) {
        priceChange = latest.amount - previous.amount;
        priceChangePercent = previous.amount > 0 ? (priceChange / previous.amount) * 100 : 0;
        if (priceChange > 0) trend = 'up';
        else if (priceChange < 0) trend = 'down';
        else trend = 'same';
      }

      return {
        ...item,
        latest,
        previous,
        priceChange,
        priceChangePercent,
        trend,
        isTripTotalOnly,
        totalPurchases: sortedRecords.length,
      };
    });

    // Sort by latest purchase date (newest first)
    return results.sort(
      (a, b) => new Date(b.latest.date).getTime() - new Date(a.latest.date).getTime()
    );
  }, [transactions, categories, subCategoryList]);

  // Filter items based on search and category
  const filteredItems = useMemo(() => {
    return itemHistories.filter((item) => {
      if (selectedCatFilter !== 'all' && item.categoryId !== selectedCatFilter) {
        return false;
      }
      if (searchTerm.trim()) {
        // [v7.5.55 C14f] Normalize the query (incl. Myanmar digits) the
        // same way item names are normalized.
        const q = normalizeItemName(searchTerm).key;
        const rawQ = searchTerm.toLowerCase();
        const matchName =
          (q && item.displayName.toLowerCase().includes(q)) ||
          (q && item.displayNameEn.toLowerCase().includes(q));
        const cat = catMap.get(item.categoryId);
        const matchCat =
          (cat?.name || '').toLowerCase().includes(rawQ) ||
          (cat?.nameEn || '').toLowerCase().includes(rawQ);
        return matchName || matchCat;
      }
      return true;
    });
  }, [itemHistories, searchTerm, selectedCatFilter, catMap]);

  if (!isOpen) return null;

  return (
    // [v7.6.64] Stop clicks inside this modal reaching the
    // TransactionModal backdrop (onClick={onClose}) that this modal
    // is rendered inside of — without this, ANY tap inside the
    // modal (including the HeadingInfo ⓘ) closed the whole entry
    // form. Same pattern as CategoryPickerModal's inner sheet.
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200" onClick={(event) => { event.stopPropagation(); if (event.target === event.currentTarget) onClose(); }}>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-label={pick('ပစ္စည်းများ၏ ယခင်ဝယ်ဈေးနှင့် ဈေးနှုန်းပြောင်းလဲမှု', 'Item Price History & Trends', lang)} className="bg-white rounded-3xl w-full max-w-3xl overflow-hidden shadow-2xl border border-slate-200/80 flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="p-5 sm:px-6 border-b border-slate-100 flex items-center justify-between bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-white/10 text-emerald-400 flex items-center justify-center border border-white/10 shrink-0">
              <History className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="font-bold text-base sm:text-lg text-white">
                  {pick('ပစ္စည်းများ၏ ယခင်ဝယ်ဈေးနှင့် ဈေးနှုန်းပြောင်းလဲမှု', 'Item Price History & Trends', lang)}
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-400/20 text-emerald-300 border border-emerald-400/30">
                  {pick('ဈေးနှုန်း စိစစ်ချက်', 'Price Tracker', lang)}
                </span>
                {/* [v7.6.64] Heading explanation behind an info icon. */}
                <HeadingInfoButton info={priceHistoryInfo} lang={lang} tone="dark" />
              </div>
              {priceHistoryInfo.open && (
              <p className="text-xs text-slate-300 mt-0.5">
                {pick('အရင်ဝယ်ခဲ့သည့် ရက်စွဲ၊ ဈေးနှုန်းများနှင့် ဈေးတက်/ကျ နှိုင်းယှဉ်ချက်များကို ကြည့်ရှုပါ', 'Compare past purchase dates, rates, and see if items are getting more or less expensive', lang)}
              </p>
              )}
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label={pick('ပိတ်မည်', 'Close price history', lang)}
            className="w-8 h-8 rounded-full text-slate-300 hover:text-white hover:bg-white/10 flex items-center justify-center font-bold transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Search & Category Filter bar */}
        <div className="p-4 sm:px-6 bg-slate-50/80 border-b border-slate-200/80 flex flex-col sm:flex-row items-center gap-3">
          <div className="relative flex-1 w-full">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              aria-label={pick('ပစ္စည်း ဈေးနှုန်း ရှာရန်', 'Search item prices', lang)}
              placeholder={
                pick('ပစ္စည်း သို့မဟုတ် ကဏ္ဍခွဲ အမည်ဖြင့် ရှာရန်...', 'Search by item name or category...', lang)
              }
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-4 py-2 bg-white border border-slate-200 rounded-xl text-xs sm:text-sm font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500 shadow-2xs"
            />
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <select
              value={selectedCatFilter}
              onChange={(e) => setSelectedCatFilter(e.target.value)}
              className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs sm:text-sm font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500 shadow-2xs w-full sm:w-auto"
            >
              <option value="all">
                {pick('ကဏ္ဍ အားလုံး', 'All Categories', lang)}
              </option>
              {categories
                .filter((c) => c.type === 'expense')
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {nameOf(c, lang)}
                  </option>
                ))}
            </select>
          </div>
        </div>

        {/* Content list */}
        <div className="p-4 sm:p-6 overflow-y-auto overflow-x-hidden flex-1 space-y-3 divide-y divide-slate-100">
          {filteredItems.length === 0 ? (
            <div className="py-12 text-center text-slate-400 space-y-2">
              <History className="w-10 h-10 mx-auto text-slate-300 opacity-60" />
              <p className="text-sm font-semibold text-slate-600">
                {pick('ပစ္စည်းဝယ်ယူမှု မှတ်တမ်း မတွေ့ပါ', 'No item purchase histories found.', lang)}
              </p>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                {pick('ငွေထွက်စာရင်း သွင်းသည့်အခါ ကဏ္ဍခွဲ (Sub-Category) သို့မဟုတ် မှတ်ချက် (Note) တွင် ပစ္စည်းအမည် ထည့်သွင်းထားပါက ဈေးနှုန်းပြောင်းလဲမှုများကို ဤနေရာတွင် စနစ်တကျ တွေ့မြင်ရမည်ဖြစ်ပါသည်။', 'Record expenses with Sub-Categories or item notes to automatically track price changes over time.', lang)}
              </p>
            </div>
          ) : (
            filteredItems.map((item) => {
              const cat = catMap.get(item.categoryId);
              const latestWallet = walletMap.get(item.latest.walletId);
              const prevWallet = item.previous ? walletMap.get(item.previous.walletId) : null;

              return (
                <div key={item.key} className="pt-3 first:pt-0 pb-1">
                  <div className="bg-white hover:bg-slate-50/60 p-4 rounded-2xl border border-slate-200/80 transition-all shadow-2xs space-y-3">
                    {/* Top Row: Item name, Category, Trend Badge */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <CategoryTile
                          categoryId={cat?.id}
                          icon={cat?.icon}
                          color={cat?.color || '#EF4444'}
                          sizeClassName="w-9 h-9"
                          roundedClassName="rounded-xl"
                          iconClassName="w-4 h-4"
                          extraClassName="text-white shadow-2xs"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-sm sm:text-base text-slate-900 truncate min-w-0">
                              {lang === 'my' ? item.displayName : item.displayNameEn}
                            </span>
                            <span className="text-[10px] px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 font-semibold border border-slate-200">
                              {(cat ? nameOf(cat, lang) : undefined)}
                            </span>
                            {item.isShoppingItem && (
                              <span className="text-[10px] px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 font-bold border border-amber-200">
                                🛒 {t('quickEntry.shoppingList', lang)}
                              </span>
                            )}
                          </div>
                          <span className="text-xs text-slate-400">
                            {pickTpl('ဝယ်ယူမှု စုစုပေါင်း: {0} ကြိမ်', '{0} purchase(s) recorded', lang, item.totalPurchases)}
                          </span>
                        </div>
                      </div>

                      {/* Trend Badge */}
                      <div className="shrink-0">
                        {/* [v7.5.55 C9] Totals-only items get a trip-total
                            pill, never a price trend. */}
                        {item.isTripTotalOnly ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold bg-amber-50 text-amber-800 border border-amber-200">
                            <span>{pick('စုစုပေါင်း', 'Trip Totals', lang)}</span>
                          </span>
                        ) : (
                          <>
                        {item.trend === 'up' && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200">
                            <TrendingUp className="w-3.5 h-3.5 text-rose-600" />
                            <span>
                              {pick('ဈေးတက် +', 'Price Up +', lang)}
                              {formatMMK(Math.abs(item.priceChange))} (
                              {Math.abs(Math.round(item.priceChangePercent))}%)
                            </span>
                          </span>
                        )}
                        {item.trend === 'down' && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <TrendingDown className="w-3.5 h-3.5 text-emerald-600" />
                            <span>
                              {pick('ဈေးကျ -', 'Price Down -', lang)}
                              {formatMMK(Math.abs(item.priceChange))} (
                              {Math.abs(Math.round(item.priceChangePercent))}%)
                            </span>
                          </span>
                        )}
                        {item.trend === 'same' && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold bg-slate-100 text-slate-700 border border-slate-200">
                            <Minus className="w-3.5 h-3.5 text-slate-500" />
                            <span>{pick('ဈေးနှုန်း တူညီ', 'Same Price', lang)}</span>
                          </span>
                        )}
                        {item.trend === 'initial' && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-slate-100 text-slate-600 border border-slate-200">
                            <span>{pick('ပထမအကြိမ်', 'First record', lang)}</span>
                          </span>
                        )}
                          </>
                        )}
                      </div>
                    </div>

                    {/* Middle Row: Comparison Cards */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                      {/* Latest Purchase */}
                      <div className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/90 text-xs space-y-1">
                        <div className="flex items-center justify-between text-slate-500">
                          <span className="font-semibold text-slate-700 flex items-center gap-1">
                            <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" />
                            {item.latest.isTripTotal
                              ? pick('နောက်ဆုံး စုစုပေါင်း:', 'Latest Trip Total:', lang)
                              : pick('နောက်ဆုံး ဝယ်ယူသည့်ဈေး:', 'Latest Purchase:', lang)}
                          </span>
                          <span className="font-mono text-slate-500 flex items-center gap-1 shrink-0">
                            <Calendar className="w-3 h-3" />
                            {item.latest.date}
                          </span>
                        </div>
                        <div className="flex items-center justify-between pt-0.5">
                          <span className="text-base font-bold text-slate-900 font-mono shrink-0">
                            {formatMMK(item.latest.amount)}
                          </span>
                          <span className="text-[11px] text-slate-500 min-w-0 truncate">
                            {(latestWallet ? nameOf(latestWallet, lang) : undefined)}
                          </span>
                        </div>
                        {item.latest.note && (
                          <p className="text-[11px] text-slate-400 truncate italic">
                            "{item.latest.note}"
                          </p>
                        )}
                        {item.latest.shopName && (
                          <p className="text-[11px] text-emerald-700 font-bold truncate">🛍️ {item.latest.shopName.trim()}</p>
                        )}
                      </div>

                      {/* Previous Purchase */}
                      {item.previous ? (
                        <div className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/90 text-xs space-y-1">
                          <div className="flex items-center justify-between text-slate-500">
                            <span className="font-semibold text-slate-600 flex items-center gap-1">
                              <span className="w-2 h-2 rounded-full bg-slate-400 inline-block" />
                              {item.previous.isTripTotal
                                ? pick('အရင်တစ်ကြိမ် စုစုပေါင်း:', 'Previous Trip Total:', lang)
                                : pick('အရင်တစ်ကြိမ် ဝယ်ဈေး:', 'Previous Purchase:', lang)}
                            </span>
                            <span className="font-mono text-slate-500 flex items-center gap-1 shrink-0">
                              <Calendar className="w-3 h-3" />
                              {item.previous.date}
                            </span>
                          </div>
                          <div className="flex items-center justify-between pt-0.5">
                            <span className="text-base font-bold text-slate-700 font-mono shrink-0">
                              {formatMMK(item.previous.amount)}
                            </span>
                            <span className="text-[11px] text-slate-500 min-w-0 truncate">
                              {(prevWallet ? nameOf(prevWallet, lang) : undefined)}
                            </span>
                          </div>
                          {item.previous.note && (
                            <p className="text-[11px] text-slate-400 truncate italic">
                              "{item.previous.note}"
                            </p>
                          )}
                          {item.previous.shopName && (
                            <p className="text-[11px] text-emerald-700 font-bold truncate">🛍️ {item.previous.shopName.trim()}</p>
                          )}
                        </div>
                      ) : (
                        <div className="p-3 rounded-xl bg-slate-50/50 border border-dashed border-slate-200 text-xs flex items-center justify-center text-slate-400">
                          <span>
                            {pick('အရင်တစ်ကြိမ် မှတ်တမ်း မရှိသေးပါ (၁ ကြိမ်သာ ဝယ်ဖူးပါသည်)', 'No earlier purchases found to compare', lang)}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="p-4 sm:px-6 border-t border-slate-100 bg-slate-50 flex items-center justify-between text-xs text-slate-500">
          <div className="flex items-center gap-1.5 min-w-0">
            <Info className="w-4 h-4 text-indigo-600 shrink-0" />
            <span className="truncate">
              {pick('တူညီသော ပစ္စည်းများကို အလိုအလျောက် တွက်ချက်စိစစ်ပေးထားခြင်းဖြစ်ပါသည်', 'Automatically grouped by sub-categories and item descriptions', lang)}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold transition-colors cursor-pointer shrink-0"
          >
            {pick('ပိတ်မည်', 'Close', lang)}
          </button>
        </div>
      </div>
    </div>
  );
};
