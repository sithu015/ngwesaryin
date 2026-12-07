import React, { useState, useEffect, useMemo } from 'react';
import { getAmountDisplayMode } from '../utils/formatters';
import {
  WalletCards,
  CreditCard,
  Coins,
  Building2,
  Smartphone,
  PiggyBank,
  DollarSign,
  Globe,
  Landmark,
  ShieldCheck,
  Check,
  X,
  TrendingUp,
  Calendar,
} from 'lucide-react';
import { Wallet, Category } from '../types';
import {
  SUPPORTED_CURRENCIES,
  getCurrencyInfo,
  formatCurrency,
  convertToMMK,
} from '../utils/currency';
import { parseMyanmarNumber } from '../utils/myanmarDigits';
import { getLocalDateString } from '../utils/dateUtils'; // [v7.6.84] Edit-only balance-change date: local calendar date, never UTC.
import { HeadingInfoButton, useHeadingInfo } from './HeadingInfo';
import { CategoryTile } from './CategoryIcon';
import {
  bootstrapExchangeRates,
  subscribeRates,
  getRateSnapshot,
  type RateSnapshot,
} from '../lib/exchangeRates';
import { t, type Lang } from '../utils/i18n';
import { nameOf, pick, pickTpl } from '../utils/i18nText';

interface WalletModalProps {
  isOpen: boolean;
  onClose: () => void;
  walletToEdit?: Wallet | null;
  onSaveWallet: (walletData: Omit<Wallet, 'id'> | Wallet, opts?: { adjustmentDate?: string; prevBalance?: number }) => boolean | void;
  lang: Lang;
  // [v7.6.31] All global categories, for the per-wallet visibility
  // checklist below. Optional: call sites that do not pass it get
  // no checklist (the save still writes hiddenCategoryIds: [] for
  // a new wallet via the state default).
  categories?: Category[];
}

const WALLET_COLORS = [
  '#10B981', // Emerald
  '#0284C7', // Sky Blue
  '#6366F1', // Indigo
  '#8B5CF6', // Purple
  '#F59E0B', // Amber
  '#EF4444', // Red
  '#EC4899', // Pink
  '#0D9488', // Teal
  '#475569', // Slate
];

const WALLET_ICONS = [
  { id: 'wallet', label: 'Wallet', icon: WalletCards },
  { id: 'bank', label: 'Bank', icon: Building2 },
  { id: 'card', label: 'Card', icon: CreditCard },
  { id: 'mobile', label: 'Mobile / Pay', icon: Smartphone },
  { id: 'cash', label: 'Cash / Coins', icon: Coins },
  { id: 'piggy', label: 'Savings', icon: PiggyBank },
  { id: 'dollar', label: 'Foreign Currency', icon: DollarSign },
  { id: 'globe', label: 'Global Account', icon: Globe },
  { id: 'landmark', label: 'Institution', icon: Landmark },
  { id: 'shield', label: 'Safe Storage', icon: ShieldCheck },
];

export const WalletModal: React.FC<WalletModalProps> = ({
  isOpen,
  onClose,
  walletToEdit,
  onSaveWallet,
  lang,
  categories = [],
}) => {
  const [name, setName] = useState('');
  // [v7.6.64] Heading explanation behind an info icon.
  const walletFormInfo = useHeadingInfo();
  const [nameEn, setNameEn] = useState('');
  const [balance, setBalance] = useState('');
  const [currency, setCurrency] = useState('MMK');
  const [exchangeRate, setExchangeRate] = useState<string>('1');
  const [color, setColor] = useState('#10B981');
  const [icon, setIcon] = useState('wallet');
  const [includeInTotals, setIncludeInTotals] = useState<boolean>(true);
  // [v7.6.31] Local checkbox state: category ids HIDDEN in this
  // wallet (the denylist). [] = every category shown. Initialized
  // from walletToEdit.hiddenCategoryIds on open / edit change in
  // the effect below; never read back from the wallet afterwards.
  const [hiddenCategoryIds, setHiddenCategoryIds] = useState<string[]>([]);
  // [v7.5.1] Live rate + manual override state.
  const [rateSnapshot, setRateSnapshot] = useState<RateSnapshot>(getRateSnapshot());
  const [overrideRate, setOverrideRate] = useState<boolean>(false);
  // [v7.5.55] Validation message (B18) + idempotent lakh multiply (D3):
  // the last multiplied result is remembered so a repeat tap on the same
  // value does not multiply again.
  const [formError, setFormError] = useState('');
  const [lastLakhResult, setLastLakhResult] = useState<string | null>(null);
  // [v7.5.55 D31] Message when the multiply button is refused because the
  // field already holds a kyat-scale value (see the guard below).
  const [lakhMsg, setLakhMsg] = useState('');
  // [v7.6.84] Balance-change date, edit-only: the date the visible
  // adjustment line carries when the balance changes. Always shown
  // on edit (never conditional on the balance differing); ignored
  // when the balance does not change; never rendered on create.
  // Defaults to today (LOCAL); reset on every open.
  const [adjustmentDate, setAdjustmentDate] = useState<string>(getLocalDateString());

  // Q1=A: Currency is locked when editing an existing wallet.
  const isCurrencyLocked = Boolean(walletToEdit);

  useEffect(() => {
    bootstrapExchangeRates();
    const unsub = subscribeRates((snap) => setRateSnapshot(snap));
    return () => { unsub(); };
  }, []);

  useEffect(() => {
    if (isOpen) {
      if (walletToEdit) {
        setName(walletToEdit.name || '');
        setNameEn(walletToEdit.nameEn || '');
        setBalance(String(walletToEdit.balance ?? 0));
        const curr = walletToEdit.currency || 'MMK';
        setCurrency(curr);
        const rate =
          walletToEdit.exchangeRate !== undefined
            ? walletToEdit.exchangeRate
            : getCurrencyInfo(curr).defaultRateToMMK;
        setExchangeRate(String(rate));
        setColor(walletToEdit.color || '#10B981');
        setIcon(walletToEdit.icon || 'wallet');
        setIncludeInTotals(walletToEdit.includeInTotals !== false);
        setHiddenCategoryIds([...(walletToEdit.hiddenCategoryIds || [])]);
        setFormError('');
        setLastLakhResult(null);
        setLakhMsg('');
        setAdjustmentDate(getLocalDateString());
      } else {
        setName('');
        setNameEn('');
        setBalance('0');
        setCurrency('MMK');
        setExchangeRate('1');
        setColor('#10B981');
        setIcon('wallet');
        setIncludeInTotals(true);
        setHiddenCategoryIds([]);
        setFormError('');
        setLastLakhResult(null);
        setLakhMsg('');
        setAdjustmentDate(getLocalDateString());
        setOverrideRate(false); // [v7.5.1] New wallet: default to live rate
      }
      // [v7.5.1] On edit: auto-detect if the stored rate differs from live.
      if (walletToEdit && walletToEdit.currency && walletToEdit.currency !== 'MMK') {
        const live = getCurrencyInfo(walletToEdit.currency).defaultRateToMMK;
        const stored = walletToEdit.exchangeRate || live;
        setOverrideRate(Math.abs(stored - live) > 0.01);
      } else {
        setOverrideRate(false);
      }
    }
  }, [isOpen, walletToEdit]);

  // [v7.6.31 fix] No early return before this point: the checklist
  // useMemo hooks below must run on EVERY render, closed or open —
  // returning null above them changes the hook count when the modal
  // opens and React throws error #310 (crash). The null return lives
  // just before the JSX return instead.
  const handleCurrencyChange = (newCurr: string) => {
    setCurrency(newCurr);
    const currInfo = getCurrencyInfo(newCurr);
    setExchangeRate(String(currInfo.defaultRateToMMK));
  };

  const parsedBalance = parseMyanmarNumber(balance) || 0;
  const parsedRate = parseFloat(exchangeRate) || 1;
  const convertedMMK = convertToMMK(parsedBalance, currency, parsedRate);
  const selectedCurrInfo = getCurrencyInfo(currency);

  // [v7.6.31] Checklist source: every global category except
  // cat_transfer (never hidden — the transfer form has no picker),
  // grouped expense-then-income in the passed-in order. A category
  // added later is checked by default: it is in no denylist until
  // the owner unchecks it here.
  const checklistCategories = useMemo(
    () => categories.filter((c) => c.id !== 'cat_transfer'),
    [categories],
  );
  const expenseChecklist = useMemo(
    () => checklistCategories.filter((c) => c.type === 'expense'),
    [checklistCategories],
  );
  const incomeChecklist = useMemo(
    () => checklistCategories.filter((c) => c.type === 'income'),
    [checklistCategories],
  );
  const hiddenCategoryIdSet = useMemo(() => new Set(hiddenCategoryIds), [hiddenCategoryIds]);
  const shownCategoryCount = checklistCategories.length - checklistCategories.filter((c) => hiddenCategoryIdSet.has(c.id)).length;
  const toggleCategoryHidden = (categoryId: string, hide: boolean) => {
    setHiddenCategoryIds((prev) =>
      hide ? [...new Set([...prev, categoryId])] : prev.filter((id) => id !== categoryId),
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    // [v7.5.56] Shared-wallet guard — a shared wallet can never be
    // renamed, re-balanced or flipped in/out of totals from this modal.
    // Owner fields live on the shared doc, the balance is
    // transaction-derived, and totals scope is per-viewer (card toggle).
    if (walletToEdit && (walletToEdit.isSharedFromOther || (walletToEdit.sharedWith && walletToEdit.sharedWith.length > 0))) {
      setFormError(pick('မျှဝေထားသော Wallet ကို ဤနေရာမှ အမည်/လက်ကျန်ငွေ/စုစုပေါင်း ပြင်ဆင်၍ မရပါ — မျှဝေမှု ဖြုတ်ပြီးမှ ပြင်ဆင်နိုင်ပါသည်', 'A shared wallet cannot be renamed, re-balanced or flipped in/out of totals here — unshare it first, then edit', lang));
      return;
    }
    // [v7.5.55] A whitespace-only name no longer returns silently.
    if (!name.trim()) {
      setFormError(pick('အကောင့် အမည် ထည့်ပေးပါ', 'Please enter a wallet name', lang));
      return;
    }
    // [v7.5.60 S-50] A negative balance is not allowed — it would drag
    // the Dashboard totals down and is never a deliberate opening
    // balance (a loan is tracked as a debt, not a negative wallet).
    if (parsedBalance < 0) {
      setFormError(pick('လက်ကျန်ငွေ အနှုတ် မဖြစ်နိုင်ပါ — ၀ သို့မဟုတ် အပေါင်း ပမာဏသာ ထည့်ပါ', 'Balance cannot be negative — please enter 0 or a positive amount', lang));
      return;
    }

    // [v7.6.84] Balance-change date validation, AFTER the S-50 check
    // (existing order preserved: shared guard -> name -> S-50 ->
    // date). A correction asserts a present/past fact, so a future
    // date is blocked with an inline form error and no save. The
    // date is validated only on edit; the create branch below never
    // uses it. Empty/invalid input normalizes to today through
    // getLocalDateString's own fallback.
    let lineDate: string | undefined;
    if (walletToEdit) {
      lineDate = getLocalDateString(adjustmentDate);
      if (lineDate > getLocalDateString()) {
        setFormError(
          lang === 'my'
            ? 'အနာဂတ် ရက်စွဲနဲ့ လက်ကျန်ပြင်လို့ မရပါ — ဒီနေ့ ဒါမှမဟုတ် အတိတ်ရက်စွဲ ရွေးပါ'
            : 'A future date cannot be used for a balance change — pick today or a past date.'
        );
        return;
      }
    }

    if (walletToEdit) {
      // Editing existing wallet
      // [v7.5.55] B19 — KEPT as-is deliberately: the live balance is
      // derived as initialBalance + transactions (see
      // utils/walletBalance calculateWalletLiveBalance), so a manual
      // balance correction MUST move initialBalance by the same delta or
      // syncWalletsWithTransactions recomputes the correction away. The
      // Wallet type has no separate correction field to store it in, so
      // keeping initialBalance unchanged is not cleanly possible here.
      const prevBal = walletToEdit.balance ?? 0;
      const prevInitial = typeof walletToEdit.initialBalance === 'number' ? walletToEdit.initialBalance : prevBal;
      const delta = parsedBalance - prevBal;
      const newInitial = prevInitial + delta;

      const updated: Wallet = {
        ...walletToEdit,
        name: name.trim(),
        nameEn: nameEn.trim() || name.trim(),
        balance: parsedBalance,
        initialBalance: newInitial,
        currency,
        exchangeRate: currency === 'MMK' ? 1 : parsedRate,
        color,
        icon,
        includeInTotals,
        // [v7.6.31] ALWAYS written, even when []: the wallet save
        // path uses merge:true, so omitting the field would
        // resurrect the previous denylist after the user cleared it.
        hiddenCategoryIds: [...hiddenCategoryIds],
      };
      // [v7.6.84] The handler needs the date and the previous balance
      // to write the dated adjustment line (delta != 0 only). When
      // the plan-limit gate blocks the save the handler returns
      // false and the modal stays open with the gate's message.
      const saved = onSaveWallet(updated, { adjustmentDate: lineDate, prevBalance: prevBal });
      if (saved === false) return;
    } else {
      // Adding new wallet
      const newWalletData: Omit<Wallet, 'id'> = {
        name: name.trim(),
        nameEn: nameEn.trim() || name.trim(),
        balance: parsedBalance,
        initialBalance: parsedBalance,
        currency,
        exchangeRate: currency === 'MMK' ? 1 : parsedRate,
        color,
        icon,
        isDefault: false,
        includeInTotals,
        // [v7.6.31] Explicit [] (nothing hidden) — see the edit
        // branch note: merge:true must never resurrect a stale list.
        hiddenCategoryIds: [...hiddenCategoryIds],
      };
      onSaveWallet(newWalletData);
    }
    onClose();
  };

  // [v7.6.31] Early return AFTER all hooks (see note above).
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 touch-none overscroll-none animate-fadeIn">
      <div className="bg-white w-full max-w-lg rounded-2xl sm:rounded-3xl shadow-2xl border border-slate-200 flex flex-col max-h-[90vh] sm:max-h-[88vh] my-auto overflow-hidden pointer-events-auto animate-scaleUp">
        {/* Sticky Header */}
        <div className="px-5 sm:px-6 py-3.5 sm:py-4 border-b border-slate-100 flex items-center justify-between bg-white shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-1">
              <h3 className="font-bold text-base sm:text-lg text-slate-900 min-w-0">
                {walletToEdit
                  ? pick('အကောင့် အချက်အလက် ပြင်ဆင်ခြင်း', 'Edit Wallet Information', lang)
                  : pick('အကောင့် / ပိုက်ဆံအိတ် အသစ်ထည့်သွင်းခြင်း', 'Add New Wallet / Account', lang)}
              </h3>
              {/* [v7.6.64] Heading explanation behind an info icon. */}
              <HeadingInfoButton info={walletFormInfo} lang={lang} />
            </div>
            {walletFormInfo.open && (
            <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5">
              {pick('အမည်၊ ငွေကြေးအမျိုးအစား၊ ငွေလဲနှုန်းနှင့် လက်ကျန်ငွေ သတ်မှတ်ပါ', 'Set name, currency, exchange rate, and balance', lang)}
            </p>
            )}
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700 flex items-center justify-center font-bold transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Form Body */}
        <form onSubmit={handleSubmit} className="p-4 sm:p-6 space-y-4 text-base sm:text-sm overflow-y-auto overflow-x-hidden flex-1 min-h-0 overscroll-contain touch-pan-y scroll-smooth [webkit-overflow-scrolling:touch]">
          {/* [v7.5.56] Shared-wallet guard notice — shown whenever this
              modal is opened on a shared wallet; saving is refused. */}
          {walletToEdit && (walletToEdit.isSharedFromOther || (walletToEdit.sharedWith && walletToEdit.sharedWith.length > 0)) && (
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-900 text-xs font-semibold leading-relaxed">
              {pick('⚠️ ဤ Wallet သည် မျှဝေထားသော Wallet ဖြစ်ပါသည် — အမည်၊ လက်ကျန်ငွေ၊ စုစုပေါင်းထဲ ရောမည်/မရောပါ တို့ကို ဤနေရာမှ ပြင်ဆင်၍ မရပါ။', '⚠️ This wallet is shared — its name, balance and totals setting cannot be changed here.', lang)}
            </div>
          )}
          {/* Wallet Name (MM & EN) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="min-w-0">
              <label className="block text-slate-700 font-bold mb-1">
                {pick('အကောင့် အမည် *:', 'Wallet Name *:', lang)}
              </label>
              <input
                type="text"
                required
                autoFocus
                placeholder={pick('ဥပမာ - KBZPay, CB Bank, Cash', 'e.g., KBZPay, Cash, USD', lang)}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500 focus:bg-white focus:outline-none font-medium text-slate-900"
              />
            </div>
            <div className="min-w-0">
              <label className="block text-slate-700 font-semibold mb-1">
                {pick('အင်္ဂလိပ် အမည် (ရွေးချယ်ရန်):', 'English Name (Optional):', lang)}
              </label>
              <input
                type="text"
                placeholder="e.g. KBZPay Main"
                value={nameEn}
                onChange={(e) => setNameEn(e.target.value)}
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500 focus:bg-white focus:outline-none font-medium text-slate-900"
              />
            </div>
          </div>

          {/* Currency Selection & Exchange Rate Row */}
          <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-200/80 space-y-3">
            <div>
              <label className="block text-slate-900 font-bold mb-1.5 flex items-center justify-between">
                <span className="min-w-0">{pick('ငွေကြေး အမျိုးအစား (Currency):', 'Wallet Currency:', lang)}</span>
                <span className="text-[11px] font-semibold text-emerald-700 shrink-0">
                  {selectedCurrInfo.flag} {selectedCurrInfo.code} ({selectedCurrInfo.symbol})
                </span>
              </label>
              <select
                value={currency}
                onChange={(e) => handleCurrencyChange(e.target.value)}
                disabled={isCurrencyLocked}
                className={`w-full p-2.5 bg-white border border-slate-200 rounded-xl font-medium text-slate-800 focus:ring-2 focus:ring-emerald-500 focus:outline-none ${
                  isCurrencyLocked ? 'opacity-60 cursor-not-allowed bg-slate-100' : 'cursor-pointer'
                }`}
              >
                {SUPPORTED_CURRENCIES.map((curr) => (
                  <option key={curr.code} value={curr.code}>
                    {curr.flag} {curr.code} - {nameOf(curr, lang)}
                  </option>
                ))}
              </select>
              {isCurrencyLocked && (
                <p className="text-[11px] text-amber-700 mt-1 flex items-start gap-1 font-medium">
                  <span>🔒</span>
                  <span>
                    {pick('ငွေကြေး အမျိုးအစားကို ဖန်တီးပြီးနောက် ပြောင်းလဲ၍ မရပါ။ Wallet အသစ် ဖန်တီးပြီး ပြောင်းရွှေ့နိုင်ပါသည်။', 'Currency is locked after creation. Create a new wallet to use a different currency.', lang)}
                  </span>
                </p>
              )}
            </div>

            {/* Exchange Rate Input if Currency != MMK */}
            {currency !== 'MMK' && (
              <div className="pt-2 border-t border-slate-200/80 space-y-3">
                {/* [v7.5.1] Live rate status banner */}
                <div className="p-2.5 rounded-xl bg-white border border-indigo-100 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <TrendingUp className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-bold text-slate-900">
                          1 {currency} = {selectedCurrInfo.defaultRateToMMK.toLocaleString()} Ks
                        </span>
                        {rateSnapshot.source === 'live' && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                            {pick('ပေါက်ဈေး လက်ရှိ', 'Live', lang)}
                          </span>
                        )}
                        {rateSnapshot.source === 'cache' && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-700">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                            {t('wallet.rateCached', lang)}
                          </span>
                        )}
                        {rateSnapshot.source === 'default' && (
                          <span className="text-[10px] font-bold text-slate-500">
                            {t('wallet.rateDefault', lang)}
                          </span>
                        )}
                      </div>
                      <p className="text-[10px] text-slate-500 mt-0.5">
                        {pick('Auto-fetch ဖြစ်သည် — စိတ်ကြိုက် ပြင်လိုပါက အောက်တွင် Override ဖွင့်ပါ', 'Auto-fetched. Enable Override below for a custom rate.', lang)}
                      </p>
                    </div>
                  </div>
                </div>

                {/* [v7.5.1] Override toggle */}
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={overrideRate}
                    onChange={(e) => {
                      const on = e.target.checked;
                      setOverrideRate(on);
                      if (!on) setExchangeRate(String(selectedCurrInfo.defaultRateToMMK));
                    }}
                    className="w-4 h-4 accent-indigo-600 cursor-pointer"
                  />
                  <span className="text-xs font-bold text-slate-800">
                    {pick('ငွေလဲနှုန်း ကိုယ်တိုင် သတ်မှတ်မည် (Override)', 'Override exchange rate manually', lang)}
                  </span>
                </label>

                {overrideRate && (
                  <div className="relative">
                    <input
                      type="number"
                      step="any"
                      required
                      value={exchangeRate}
                      onChange={(e) => setExchangeRate(e.target.value)}
                      placeholder={String(selectedCurrInfo.defaultRateToMMK)}
                      className="w-full p-2.5 bg-white border border-indigo-200 rounded-xl font-bold text-slate-800 pr-16 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
                      MMK
                    </span>
                  </div>
                )}

                <p className="text-[11px] text-slate-500">
                  {pickTpl('* ၁ {0} = {1} ကျပ်နှုန်းဖြင့် စုစုပေါင်း ပိုင်ဆိုင်မှုတွင် ထည့်သွင်းတွက်ချက်ပါမည်။', '* Total net assets are calculated at 1 {0} = {1} MMK.', lang, currency, parsedRate.toLocaleString())}
                </p>
              </div>
            )}
          </div>

          {/* Balance Input */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-slate-700 font-bold min-w-0">
                {pickTpl('လက်ကျန်ငွေ ({0}):', 'Balance ({0}):', lang, selectedCurrInfo.code)}
              </label>
              {currency !== 'MMK' && parsedBalance > 0 && (
                <span className="text-xs font-bold text-emerald-700 shrink-0">
                  ≈ {convertedMMK.toLocaleString()} MMK
                </span>
              )}
            </div>
            <div className="relative">
              <input
                type="text"
                inputMode="decimal"
                required
                placeholder="0"
                value={balance}
                onChange={(e) => { setBalance(e.target.value); setLakhMsg(''); }}
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-900 pr-16 focus:ring-2 focus:ring-emerald-500 focus:outline-none"
              />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
                {selectedCurrInfo.code}
              </span>
            </div>

            {/* Quick Presets & Lakhs Converter Helper */}
            <div className="flex items-center gap-1.5 flex-wrap pt-1.5">
              <button
                type="button"
                onClick={() => {
                  // [v7.5.55] Idempotent: a repeat tap on the same value
                  // must not multiply again.
                  if (lastLakhResult !== null && balance === lastLakhResult) return;
                  const num = parseMyanmarNumber(balance) || 0;
                  // [v7.5.55 D31] A value already at kyat scale (a preset
                  // like 100,000, or an edited wallet's stored balance)
                  // must not be multiplied — one tap would turn 2,500,000
                  // into 250,000,000,000. 100,000+ in this field is kyat.
                  if (num >= 100000) {
                    setLakhMsg(pick('ဒီပမာဏက ကျပ်နဲ့ ရိုက်ထားပြီးသား ဖြစ်ပါတယ် — သိန်းနဲ့ ထပ်မြှောက်စရာ မလိုပါဘူး', 'This amount is already in kyat — no need to multiply by 100,000', lang));
                    return;
                  }
                  setLakhMsg('');
                  const result = String(Math.round(num * 100000));
                  setBalance(result);
                  setLastLakhResult(result);
                }}
                className="px-2.5 py-1 text-xs font-bold bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 rounded-lg transition-all active:scale-95 cursor-pointer shadow-2xs"
                title={pick('ရိုက်ထည့်ထားသော ဂဏန်းအား ၁ သိန်း (x 100,000) ဖြင့် မြှောက်မည်', 'Multiply by 1 Lakh (x100,000)', lang)}
              >
                ✨ {pick('သိန်း (x100,000)', 'Lakhs (x100k)', lang)}
              </button>
              <button
                type="button"
                onClick={() => setBalance('0')}
                className="px-2 py-1 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg transition-all cursor-pointer"
              >
                {pick('၀ ကျပ်', '0 MMK', lang)}
              </button>
              <button
                type="button"
                onClick={() => setBalance('100000')}
                className="px-2 py-1 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg transition-all cursor-pointer"
              >
                {pick('၁ သိန်း', '1 Lakh', lang)}
              </button>
              <button
                type="button"
                onClick={() => setBalance('500000')}
                className="px-2 py-1 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg transition-all cursor-pointer"
              >
                {pick('၅ သိန်း', '5 Lakhs', lang)}
              </button>
              <button
                type="button"
                onClick={() => setBalance('1000000')}
                className="px-2 py-1 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg transition-all cursor-pointer"
              >
                {pick('၁၀ သိန်း', '10 Lakhs', lang)}
              </button>
              {parsedBalance > 0 && currency === 'MMK' && getAmountDisplayMode() === 'lakh' && (
                <span className="text-[11px] font-bold text-emerald-700 font-mono ml-auto">
                  ≈ {(parsedBalance / 100000).toLocaleString(undefined, { maximumFractionDigits: 4 })} {pick('သိန်း', 'Lakhs', lang)}
                </span>
              )}
            </div>
            {lakhMsg && (
              <p className="text-[11px] font-semibold text-amber-700 pt-1">{lakhMsg}</p>
            )}
          </div>

          {/* [v7.6.84] Balance-change date, edit-only, always visible
              on edit (D12). The date the adjustment line carries
              when the balance changes; ignored when it does not.
              Same icon + label + date-input shape as the entry
              form. No min/max: backdating is unbounded, future
              dates are blocked by validation, not by the picker. */}
          {walletToEdit && (
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-blue-50 flex items-center justify-center shrink-0">
                <Calendar className="w-4 h-4 text-blue-600" />
              </div>
              <div className="flex-1 min-w-0">
                <label className="block text-xs font-bold text-slate-700">
                  {lang === 'my' ? 'လက်ကျန်ပြောင်းတဲ့ ရက်စွဲ' : 'Balance change date'}
                </label>
                <input
                  type="date"
                  value={adjustmentDate}
                  onChange={(e) => setAdjustmentDate(e.target.value)}
                  className="w-full text-sm font-bold bg-transparent border-0 focus:outline-none mt-0.5"
                />
              </div>
            </div>
          )}

          {/* Color & Icon Picker */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
            {/* Color */}
            <div className="min-w-0">
              <label className="block text-slate-700 font-bold mb-1.5">
                {pick('အရောင် ရွေးချယ်ရန်:', 'Card Color:', lang)}
              </label>
              <div className="flex items-center gap-2 flex-wrap">
                {WALLET_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    className={`w-6 h-6 rounded-full transition-all cursor-pointer flex items-center justify-center ${
                      color === c ? 'ring-2 ring-slate-900 scale-110 shadow-xs' : 'hover:scale-105'
                    }`}
                    style={{ backgroundColor: c }}
                  >
                    {color === c && <Check className="w-3.5 h-3.5 text-white stroke-[3]" />}
                  </button>
                ))}
              </div>
            </div>

            {/* Icon */}
            <div className="min-w-0">
              <label className="block text-slate-700 font-bold mb-1.5">
                {pick('ပုံစံ သင်္ကေတ (Icon):', 'Account Icon:', lang)}
              </label>
              <div className="flex items-center gap-2 flex-wrap">
                {WALLET_ICONS.map((item) => {
                  const IconComp = item.icon;
                  const isSelected = icon === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setIcon(item.id)}
                      className={`p-1.5 rounded-xl border transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                      title={item.label}
                    >
                      <IconComp className="w-4 h-4" />
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Include in Totals Option (စုစုပေါင်းထဲ ရောပြမည် / မရောပါ) */}
          <div className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap font-bold text-slate-800 text-xs sm:text-sm">
                  <span>{pick('စုစုပေါင်း စာရင်းတွက်ချက်မှု:', 'Total Calculation Setting:', lang)}</span>
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded-full font-bold border ${
                      includeInTotals
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-amber-50 text-amber-800 border-amber-200'
                    }`}
                  >
                    {includeInTotals
                      ? pick('📊 စုစုပေါင်းထဲ ရောပြမည်', 'Included in Totals', lang)
                      : pick('🚫 စုစုပေါင်းထဲ မရောပါ (သီးသန့်)', 'Excluded (Keep Separate)', lang)}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                  {pick('ဖွင့်ထားပါက Dashboard စုစုပေါင်းလက်ကျန်၊ လစဥ်ဝင်ငွေ/ထွက်ငွေတို့တွင် ထည့်သွင်းတွက်ချက်မည်။ ပိတ်ထားပါက အခြားစာရင်းများနှင့် မရောဘဲ သီးသန့်အဖြစ်သာ ပြသမည်။', 'When enabled, this wallet balance and transactions are included in Dashboard totals. When disabled, it is tracked separately.', lang)}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => setIncludeInTotals(true)}
                className={`py-2 px-3 rounded-xl border text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  includeInTotals
                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <Check className={`w-3.5 h-3.5 shrink-0 ${includeInTotals ? 'opacity-100' : 'opacity-0'}`} />
                <span>{pick('ရောပြမည်', 'Include in Totals', lang)}</span>
              </button>
              <button
                type="button"
                onClick={() => setIncludeInTotals(false)}
                className={`py-2 px-3 rounded-xl border text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  !includeInTotals
                    ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <Check className={`w-3.5 h-3.5 shrink-0 ${!includeInTotals ? 'opacity-100' : 'opacity-0'}`} />
                <span>{pick('မရောပါ', 'Exclude / Separate', lang)}</span>
              </button>
            </div>
          </div>

          {/* [v7.6.31] Per-wallet category visibility (denylist).
              Uncheck a category to hide it from THIS wallet's
              entry picker only — the category still exists
              globally and in every other wallet. Sub-categories
              follow their parent. The list scrolls inside the
              modal so the section never overflows at 390px. */}
          {checklistCategories.length > 0 && (
            <div className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-bold text-slate-800 text-xs sm:text-sm">
                    {pick('ဒီ Wallet မှာ ပြမယ့် Category', 'Categories shown in this wallet', lang)}
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                    {pick('မလိုတဲ့ Category ကို ဖြုတ်ထားရင် ဒီ Wallet မှာ စာရင်းသွင်းတဲ့အခါ မပေါ်တော့ပါ။ ကဏ္ဍတွေက အမြဲရှိနေပါမယ်။ ကဏ္ဍခွဲ (Sub-category) တွေက မိခင် ကဏ္ဍအတိုင်း လိုက်ပါတယ်။', 'Uncheck a category to hide it when entering records for this wallet. Categories still exist globally. Sub-categories follow their parent category.', lang)}
                  </p>
                </div>
                <span className="text-[10px] px-2 py-0.5 rounded-full font-bold border bg-emerald-50 text-emerald-700 border-emerald-200 shrink-0 whitespace-nowrap">
                  {shownCategoryCount}/{checklistCategories.length}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setHiddenCategoryIds([])}
                  className="px-2.5 py-1 text-xs font-bold bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg transition-all cursor-pointer"
                >
                  {pick('အားလုံး ရွေးမည်', 'Select all', lang)}
                </button>
                <button
                  type="button"
                  onClick={() => setHiddenCategoryIds(checklistCategories.map((c) => c.id))}
                  className="px-2.5 py-1 text-xs font-bold bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg transition-all cursor-pointer"
                >
                  {pick('အားလုံး ဖြုတ်မည်', 'Clear all', lang)}
                </button>
              </div>

              <div className="max-h-64 overflow-y-auto overflow-x-hidden overscroll-contain rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
                {([
                  { label: pick('ထွက်ငွေ', 'Expense', lang), cats: expenseChecklist },
                  { label: pick('ဝင်ငွေ', 'Income', lang), cats: incomeChecklist },
                ] as const).map((group) => (
                  <div key={group.label}>
                    <div className="px-3 py-1.5 text-[11px] font-bold text-slate-500 bg-slate-50 sticky top-0">
                      {group.label}
                    </div>
                    {group.cats.map((cat) => {
                      const isHidden = hiddenCategoryIdSet.has(cat.id);
                      return (
                        <label
                          key={cat.id}
                          className="flex items-center gap-2.5 px-3 py-2 cursor-pointer hover:bg-slate-50 min-w-0"
                        >
                          <input
                            type="checkbox"
                            checked={!isHidden}
                            onChange={(e) => toggleCategoryHidden(cat.id, !e.target.checked)}
                            className="w-4 h-4 accent-emerald-600 cursor-pointer shrink-0"
                          />
                          <CategoryTile
                            categoryId={cat.id}
                            icon={cat.icon}
                            color={cat.color || '#94A3B8'}
                            sizeClassName="w-7 h-7"
                            roundedClassName="rounded-lg"
                            iconClassName="w-4 h-4"
                            extraClassName="text-white"
                          />
                          <span className="text-xs font-semibold text-slate-800 truncate min-w-0">
                            {nameOf(cat, lang)}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Live Preview Card */}
          <div className="p-3.5 rounded-2xl text-white shadow-sm flex items-center justify-between" style={{ backgroundColor: color }}>
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-white/20 backdrop-blur-xs flex items-center justify-center shrink-0">
                {(() => {
                  const IconItem = WALLET_ICONS.find((i) => i.id === icon) || WALLET_ICONS[0];
                  const Comp = IconItem.icon;
                  return <Comp className="w-5 h-5 text-white" />;
                })()}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] uppercase tracking-wider font-semibold opacity-80">
                    {selectedCurrInfo.flag} {selectedCurrInfo.code}
                  </span>
                  <span className="text-[9px] font-bold px-1.5 py-0.2 rounded-full bg-white/20 backdrop-blur-xs text-white">
                    {includeInTotals
                      ? pick('ရောပြမည်', 'Merged', lang)
                      : pick('မရောပါ', 'Separate', lang)}
                  </span>
                </div>
                <h4 className="font-bold text-base leading-tight mt-0.5 truncate">
                  {name || (pick('အကောင့် အမည်', 'Wallet Name', lang))}
                </h4>
              </div>
            </div>
            <div className="text-right shrink-0">
              <div className="text-base font-bold break-words">
                {formatCurrency(parsedBalance, currency)}
              </div>
              {currency !== 'MMK' && (
                <div className="text-[11px] opacity-80">
                  ≈ {convertedMMK.toLocaleString()} MMK
                </div>
              )}
            </div>
          </div>

          {formError && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs font-bold">{formError}</div>
          )}

          {/* Action Buttons */}
          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 text-sm">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-medium cursor-pointer transition-colors shrink-0 whitespace-nowrap"
            >
              {pick('မလုပ်တော့ပါ', 'Cancel', lang)}
            </button>
            <button
              type="submit"
              className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-xs active:scale-95 transition-all cursor-pointer shrink-0 whitespace-nowrap"
            >
              {walletToEdit
                ? pick('ပြင်ဆင်ချက် သိမ်းမည်', 'Save Changes', lang)
                : pick('အကောင့်ထည့်မည်', 'Create Wallet', lang)}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
