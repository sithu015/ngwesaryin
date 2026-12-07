import React from 'react';
import { X, Sparkles, Info, CheckCircle2, ChevronRight, Flame } from 'lucide-react';
import {
  FinancialHealthResult,
  FINANCIAL_HEALTH_TIERS,
} from '../utils/financialHealth';
import { JadeHealthIcon } from './icons/JadeReserveIcons';
import { formatMMK, formatLakhs } from '../utils/formatters';
import type { Lang } from '../utils/i18n';
import { pick, textOf } from '../utils/i18nText';

interface FinancialHealthModalProps {
  isOpen: boolean;
  onClose: () => void;
  health: FinancialHealthResult;
  lang: Lang;
  onNavigateToAnalytics?: () => void;
}

export const FinancialHealthModal: React.FC<FinancialHealthModalProps> = ({
  isOpen,
  onClose,
  health,
  lang,
  onNavigateToAnalytics,
}) => {
  if (!isOpen) return null;

  const { theme, metrics } = health;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto overflow-x-hidden">
      <div className="bg-white w-full max-w-xl rounded-3xl shadow-2xl border border-slate-200 overflow-hidden my-auto max-h-[92vh] flex flex-col">
        {/* Header with Dynamic Tier Gradient / Ambient Color */}
        <div
          className={`p-5 sm:p-6 transition-all border-b relative ${
            health.tier === 'no_data'
              ? 'bg-gradient-to-r from-slate-700 to-slate-800 text-white border-slate-600'
              : health.tier === 'negative'
              ? 'bg-gradient-to-r from-slate-950 via-slate-900 to-rose-950 text-white border-rose-900/60'
              : health.tier === 'super_surplus'
              ? 'bg-gradient-to-r from-[#081E19] via-[#0E342B] to-[#065F46] text-white border-emerald-700'
              : health.tier === 'perfect'
              ? 'bg-gradient-to-r from-emerald-800 to-teal-900 text-white border-emerald-700'
              : health.tier === 'good'
              ? 'bg-gradient-to-r from-lime-800 to-emerald-900 text-white border-lime-700'
              : health.tier === 'moderate'
              ? 'bg-gradient-to-r from-amber-800 to-yellow-900 text-white border-amber-700'
              : health.tier === 'caution'
              ? 'bg-gradient-to-r from-orange-800 to-amber-900 text-white border-orange-700'
              : 'bg-gradient-to-r from-rose-900 to-red-950 text-white border-rose-800'
          }`}
        >
          {/* Close button — [v7.5.60 S6] 44px touch target. */}
          <button
            onClick={onClose}
            className="absolute top-4 right-4 min-w-11 min-h-11 w-11 h-11 rounded-full bg-black/20 hover:bg-black/40 text-white/90 hover:text-white transition-all cursor-pointer flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>

          <div className="flex items-start gap-4">
            <div
              className={`w-14 h-14 rounded-2xl flex items-center justify-center shrink-0 shadow-md border ${
                health.tier === 'negative'
                  ? 'bg-rose-950 text-rose-300 border-rose-700 animate-pulse'
                  : 'bg-white/15 backdrop-blur-md text-white border-white/20'
              }`}
            >
              <JadeHealthIcon tier={health.tier} className="w-7 h-7" />
            </div>

            <div className="space-y-1 pr-6 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-white/20 backdrop-blur-md text-white border border-white/20">
                  {textOf(health.colorName, lang)}
                </span>
                <span className="text-xs font-bold text-white/80">
                  {pick('ငွေကြေးကျန်းမာမှု အဆင့်', 'Health Score Tier', lang)}
                </span>
              </div>
              <h2 className="text-xl sm:text-2xl font-black tracking-tight text-white flex items-center gap-2">
                <span>{textOf(health.statusText, lang)}</span>
              </h2>
              <p className="text-xs sm:text-sm text-white/80 leading-relaxed font-medium">
                {textOf(health.summary, lang)}
              </p>
            </div>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="p-5 sm:p-6 overflow-y-auto overflow-x-hidden space-y-6 text-slate-800">
          {/* Real-time Financial Metrics Grid — [v7.5.60 S5] lakh display
              with exact kyat in the title tooltip. */}
          <div className="space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
              <span>{pick('လက်ရှိ ငွေကြေးအခြေအနေ စာရင်းအင်းများ', 'Current Financial Standing', lang)}</span>
            </h3>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200 min-w-0">
                <span className="text-[11px] text-slate-500 font-semibold block mb-0.5">
                  {pick('စုစုပေါင်း ဝင်ငွေ', 'Total Income', lang)}
                </span>
                <span className="text-sm font-bold text-emerald-600 break-words" title={formatMMK(metrics.totalIncome)}>
                  {formatLakhs(metrics.totalIncome, lang)}
                </span>
              </div>

              <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200 min-w-0">
                <span className="text-[11px] text-slate-500 font-semibold block mb-0.5">
                  {pick('စုစုပေါင်း အသုံး', 'Total Expense', lang)}
                </span>
                <span className="text-sm font-bold text-rose-600 break-words" title={formatMMK(metrics.totalExpense)}>
                  {formatLakhs(metrics.totalExpense, lang)}
                </span>
              </div>

              <div className={`p-3 rounded-2xl border min-w-0 ${
                metrics.netSavings < 0
                  ? 'bg-rose-50 border-rose-200'
                  : 'bg-emerald-50 border-emerald-200'
              }`}>
                <span className="text-[11px] text-slate-600 font-semibold block mb-0.5">
                  {pick('ပိုလျှံ / အရှုံး', 'Net Savings', lang)}
                </span>
                <span className={`text-sm font-black break-words ${
                  metrics.netSavings < 0 ? 'text-rose-700' : 'text-emerald-700'
                }`} title={`${metrics.netSavings < 0 ? '-' : '+'}${formatMMK(Math.abs(metrics.netSavings))}`}>
                  {metrics.netSavings < 0 ? '-' : '+'}{formatLakhs(Math.abs(metrics.netSavings), lang)}
                </span>
              </div>

              <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200 min-w-0">
                <span className="text-[11px] text-slate-500 font-semibold block mb-0.5">
                  {pick('ပေးရန် အကြွေး', 'Payable Debt', lang)}
                </span>
                <span className={`text-sm font-bold break-words ${
                  metrics.totalPayableDebt > 0 ? 'text-amber-700' : 'text-slate-700'
                }`} title={formatMMK(metrics.totalPayableDebt)}>
                  {formatLakhs(metrics.totalPayableDebt, lang)}
                </span>
              </div>
            </div>
          </div>

          {/* Advice Box */}
          <div className="p-4 rounded-2xl bg-indigo-50/70 border border-indigo-100 flex items-start gap-3 text-xs leading-relaxed text-indigo-950">
            <Info className="w-5 h-5 text-indigo-600 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold block text-indigo-900 mb-0.5">
                {pick('💡 အကြံပြုချက် (Recommendation)', '💡 Recommendation', lang)}
              </span>
              <p className="text-indigo-800">
                {textOf(health.advice, lang)}
              </p>
            </div>
          </div>

          {/* Gamified 7-Color Tier Spectrum Guide (စိတ်လှုပ်ရှားဖွယ် အရောင် ၇ မျိုး သတ်မှတ်ချက်) */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                <Flame className="w-4 h-4 text-amber-500" />
                <span>
                  {pick('ငွေကြေးကျန်းမာမှု အရောင် ၇ မျိုး သတ်မှတ်ချက်', 'The 7-Color Health Tier Spectrum', lang)}
                </span>
              </h3>
              <span className="text-[10px] text-slate-500 font-bold bg-slate-100 px-2 py-0.5 rounded-full">
                {pick('တိုက်ရိုက်စစ်ဆေးမှု', 'Live Health Rules', lang)}
              </span>
            </div>

            <div className="space-y-2 border border-slate-200/80 rounded-2xl p-2.5 bg-slate-50/50">
              {FINANCIAL_HEALTH_TIERS.map((item) => {
                const isCurrent = health.tier === item.tier;

                return (
                  <div
                    key={item.tier}
                    className={`p-3 rounded-xl border transition-all flex items-start justify-between gap-3 ${
                      isCurrent
                        ? item.tier === 'negative'
                          ? 'bg-slate-950 text-white border-rose-500 shadow-md ring-2 ring-rose-500/50'
                          : item.tier === 'super_surplus'
                          ? 'bg-purple-100/90 border-purple-400 shadow-sm ring-2 ring-purple-400/40'
                          : 'bg-white border-indigo-500 shadow-sm ring-2 ring-indigo-500/30'
                        : 'bg-white/80 border-slate-200/60 hover:bg-white'
                    }`}
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span className="text-xl shrink-0 mt-0.5">{item.emoji}</span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap mb-0.5">
                          <span
                            className={`text-xs font-black ${
                              isCurrent && item.tier === 'negative'
                                ? 'text-rose-400'
                                : 'text-slate-900'
                            }`}
                          >
                            {textOf(item.rangeLabel, lang)}
                          </span>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${item.badgeClass}`}
                          >
                            {textOf(item.colorName, lang)}
                          </span>
                          {isCurrent && (
                            <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-indigo-600 text-white shadow-2xs flex items-center gap-1 animate-pulse">
                              <CheckCircle2 className="w-3 h-3" />
                              <span>{pick('လက်ရှိအဆင့်', 'Your Tier', lang)}</span>
                            </span>
                          )}
                        </div>
                        <p
                          className={`text-xs leading-relaxed font-medium ${
                            isCurrent && item.tier === 'negative'
                              ? 'text-slate-300'
                              : 'text-slate-600'
                          }`}
                        >
                          {textOf(item.description, lang)}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-3">
          {/* [v7.5.55 D17] Navigation buttons only render when a real target
              exists; previously "View Full Analytics" called setSubTab('reports')
              from the reports tab — a no-op. AnalyticsView now passes a
              handler that switches to the Budget tab. */}
          {onNavigateToAnalytics ? (
            <button
              onClick={() => {
                onClose();
                onNavigateToAnalytics?.();
              }}
              className="text-xs font-bold text-indigo-700 hover:text-indigo-900 transition-colors flex items-center gap-1 cursor-pointer min-w-0 text-left"
            >
              <span>{pick('ဘတ်ဂျက်နှင့် စာရင်းအင်းသို့ သွားမည်', 'View Budgets & Analytics', lang)}</span>
              <ChevronRight className="w-4 h-4 shrink-0" />
            </button>
          ) : (
            <span />
          )}

          <button
            onClick={onClose}
            className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-all active:scale-95 cursor-pointer shadow-xs shrink-0"
          >
            {pick('ပိတ်မည်', 'Close', lang)}
          </button>
        </div>
      </div>
    </div>
  );
};
