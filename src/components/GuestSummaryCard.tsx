import React, { useMemo } from 'react';
import { BarChart3, ArrowDownLeft, ArrowUpRight, ShieldCheck } from 'lucide-react';
import { Category, Transaction, Wallet } from '../types';
import type { Lang } from '../utils/i18n';
import { pick } from '../utils/i18nText';
import { formatLakhs, getCategoryDisplayName } from '../utils/formatters';
import { convertTxToMMK, buildWalletMap, isTransferTransaction } from '../utils/walletBalance';
import { getLocalDateString } from '../utils/dateUtils';
import { isReconcileTransaction } from '../utils/financialHealth';
import { usePreferences } from '../context/PreferencesContext';

interface GuestSummaryCardProps {
  transactions: Transaction[];
  wallets: Wallet[];
  categories: Category[];
  currentMonthStr?: string;
  lang: Lang;
  onOpenSignIn: () => void;
}

/**
 * Gives everyday Guest users immediate read-only visual clarity into
 * their local income, expenses, and top spending categories without
 * hitting a dead-end lock screen.
 */
export const GuestSummaryCard: React.FC<GuestSummaryCardProps> = ({
  transactions,
  wallets,
  categories,
  currentMonthStr,
  lang,
  onOpenSignIn,
}) => {
  const { hideBalances } = usePreferences();
  const activeMonth = currentMonthStr || getLocalDateString().slice(0, 7);

  const summary = useMemo(() => {
    const walletMap = buildWalletMap(wallets);
    let income = 0;
    let expense = 0;
    let txCount = 0;
    const byCategory: Record<string, number> = {};

    for (const t of transactions) {
      if (!t.date || !t.date.startsWith(activeMonth)) continue;
      if (isTransferTransaction(t) || isReconcileTransaction(t)) continue;
      const amtMMK = convertTxToMMK(walletMap, wallets, t);
      txCount += 1;
      if (t.type === 'income') {
        income += amtMMK;
      } else {
        expense += amtMMK;
        if (Array.isArray(t.splits) && t.splits.length > 0) {
          for (const s of t.splits) {
            const cat = s.categoryId || t.category || 'cat_other_expense';
            byCategory[cat] = (byCategory[cat] || 0) + (s.amount || 0);
          }
        } else {
          const cat = t.category || 'cat_other_expense';
          byCategory[cat] = (byCategory[cat] || 0) + amtMMK;
        }
      }
    }

    const topCategories = Object.entries(byCategory)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([catId, amount]) => ({
        catId,
        name: getCategoryDisplayName(catId, categories, lang),
        amount,
        pct: expense > 0 ? Math.min(100, Math.round((amount / expense) * 100)) : 0,
      }));

    return {
      income,
      expense,
      net: income - expense,
      txCount,
      topCategories,
    };
  }, [transactions, wallets, categories, activeMonth, lang]);

  return (
    <div className="bg-white rounded-3xl border border-slate-200 p-4 sm:p-6 shadow-xs space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center justify-center shrink-0">
            <BarChart3 className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">
              {pick('ယခုလ အခြေခံ အကျဉ်းချုပ်', 'This Month Basic Overview', lang)}
            </h2>
            <p className="text-xs text-slate-500">
              {lang === 'my'
                ? `စက်တွင်း မှတ်တမ်း ${summary.txCount} ခု မှ တွက်ချက်ထားသည် (ဖတ်ရန်သာ)`
                : `Calculated from ${summary.txCount} local records (Read-only preview)`}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenSignIn}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-bold transition-colors cursor-pointer self-start sm:self-auto"
        >
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
          <span>{pick('Cloud Backup ဖွင့်ရန်', 'Enable Cloud Backup', lang)}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <div className="p-3.5 rounded-2xl bg-emerald-50/70 border border-emerald-200/80">
          <div className="text-[11px] font-bold text-emerald-800 flex items-center gap-1">
            <ArrowDownLeft className="w-3.5 h-3.5" />
            <span>{pick('ယခုလ ဝင်ငွေ', 'Monthly Income', lang)}</span>
          </div>
          <div className="text-xl font-black text-emerald-700 mt-1 tabular-nums">
            {hideBalances ? '••••' : `+${formatLakhs(summary.income, lang)}`}
          </div>
        </div>

        <div className="p-3.5 rounded-2xl bg-rose-50/70 border border-rose-200/80">
          <div className="text-[11px] font-bold text-rose-800 flex items-center gap-1">
            <ArrowUpRight className="w-3.5 h-3.5" />
            <span>{pick('ယခုလ ထွက်ငွေ', 'Monthly Expense', lang)}</span>
          </div>
          <div className="text-xl font-black text-rose-700 mt-1 tabular-nums">
            {hideBalances ? '••••' : `-${formatLakhs(summary.expense, lang)}`}
          </div>
        </div>

        <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
          <div className="text-[11px] font-bold text-slate-600">
            {pick('လက်ကျန် / အသားတင်', 'Net Balance', lang)}
          </div>
          <div className={`text-xl font-black mt-1 tabular-nums ${summary.net >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
            {hideBalances ? '••••' : `${summary.net >= 0 ? '+' : ''}${formatLakhs(summary.net, lang)}`}
          </div>
        </div>
      </div>

      {summary.topCategories.length > 0 ? (
        <div className="space-y-2 pt-1">
          <div className="text-xs font-bold text-slate-700">
            {pick('အသုံးအများဆုံး ကဏ္ဍများ (ယခုလ)', 'Top Spending Categories (This Month)', lang)}
          </div>
          <div className="space-y-2">
            {summary.topCategories.map((c) => (
              <div key={c.catId} className="space-y-1">
                <div className="flex items-center justify-between text-xs gap-2">
                  <span className="font-semibold text-slate-800 truncate">{c.name}</span>
                  <span className="font-mono font-bold text-slate-700 shrink-0">
                    {hideBalances ? '••••' : formatLakhs(c.amount, lang)} ({c.pct}%)
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                    style={{ width: `${c.pct}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/70 text-center text-xs text-slate-500">
          {pick('ယခုလ ထွက်ငွေ မှတ်တမ်း ထည့်ပြီးသည်နှင့် ဤနေရာတွင် ခွဲခြမ်းစိတ်ဖြာချက်ကို မြင်တွေ့ရပါမည်။', 'Add an expense record this month to see your spending breakdown here.', lang)}
        </div>
      )}
    </div>
  );
};
