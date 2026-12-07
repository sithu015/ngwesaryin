import React from 'react';
import { Activity, AlertTriangle } from 'lucide-react';
import { FinancialHealthResult } from '../utils/financialHealth';
import { JadeHealthIcon } from './icons/JadeReserveIcons';
import type { Lang } from '../utils/i18n';
import { pick, textOf } from '../utils/i18nText';

interface FinancialHealthCardProps {
  health: FinancialHealthResult;
  lang: Lang;
  onClick: () => void;
}

export const FinancialHealthCard: React.FC<FinancialHealthCardProps> = ({
  health,
  lang,
  onClick,
}) => {
  const { theme, tier, metrics } = health;

  // [v7.5.60 E-S68] A wallet balance alone (no income/expense/debt
  // records at all) scores a false "100% perfect" — show the no-data
  // state instead of a score the user never earned.
  const showNoData =
    tier !== 'no_data' &&
    metrics.totalIncome === 0 &&
    metrics.totalExpense === 0 &&
    metrics.totalPayableDebt === 0 &&
    metrics.totalReceivableDebt === 0;

  return (
    <div
      onClick={onClick}
      className={`group cursor-pointer p-4 sm:p-4.5 rounded-2xl transition-all duration-200 relative overflow-hidden select-none border active:scale-98 ${theme.cardBg} ${theme.cardBorder} ${theme.glowEffect}`}
      title={pick('ငွေကြေးကျန်းမာမှု အသေးစိတ်ကြည့်ရန် နှိပ်ပါ', 'Click to view Financial Health breakdown', lang)}
    >
      {/* Top row: Icon + Badge */}
      <div className="flex items-center justify-between mb-2.5">
        <div
          className={`w-10 h-10 rounded-xl flex items-center justify-center transition-transform group-hover:scale-105 shadow-2xs ${theme.iconBg}`}
        >
          <JadeHealthIcon tier={showNoData ? 'no_data' : tier} className="w-5 h-5" />
        </div>

        <span
          className={`text-[10px] font-extrabold px-2.5 py-1 rounded-full whitespace-nowrap tracking-wide border ${showNoData ? 'bg-slate-500 text-white border-slate-400' : `${theme.badgeBg} ${theme.badgeText}`}`}
        >
          {showNoData
            ? (pick('ဒေတာ မလုံလောက်သေးပါ', 'Not enough data yet', lang))
            : (textOf(health.badgeText, lang))}
        </span>
      </div>

      {/* Title and Status */}
      <div className="space-y-1">
        <div className="flex items-center gap-1.5">
          <Activity
            className={`w-3.5 h-3.5 shrink-0 ${
              theme.isDarkTheme ? 'text-rose-400' : 'text-slate-500'
            }`}
          />
          <h4 className={`font-bold text-xs sm:text-sm tracking-tight ${theme.titleColor}`}>
            {pick('ငွေကြေး ကျန်းမာမှု', 'Financial Health', lang)}
          </h4>
        </div>

        <div
          className={`text-xs font-black truncate ${
            theme.isDarkTheme ? 'text-rose-300' : theme.subtitleColor
          }`}
        >
          {showNoData
            ? (pick('ဒေတာ မလုံလောက်သေးပါ', 'Not enough data yet', lang))
            : (textOf(health.statusText, lang))}
        </div>

        {/* Mini progress / health bar */}
        <div className="w-full bg-black/10 dark:bg-white/15 h-1.5 rounded-full overflow-hidden mt-2">
          <div
            className={`h-full rounded-full transition-all duration-500 ${theme.progressFill}`}
            style={{
              width:
                // [v7.5.55 D6] No data yet: empty bar, not a fake score.
                // [v7.5.60 S17] Negative (deficit) is also an EMPTY bar:
                // a full bar reads as "good" and looks identical to the
                // best tier — only the colour differed.
                tier === 'no_data' || showNoData || tier === 'negative'
                  ? '0%'
                  : tier === 'super_surplus'
                  ? '100%'
                  : `${Math.max(10, Math.min(100, health.score))}%`,
            }}
          />
        </div>

        <div className="flex items-center justify-between text-[10px] font-bold pt-1 opacity-80">
          <span className={`inline-flex items-center gap-1 ${theme.isDarkTheme ? 'text-slate-300' : 'text-slate-500'}`}>
            {tier === 'negative' ? (
              <>
                <AlertTriangle className="w-3 h-3 text-rose-500 shrink-0" />
                <span>{pick('⚠️ အနှုတ် — ထွက်ငွေက ဝင်ငွေထက် များနေသည်', '⚠️ Deficit — spending exceeds income', lang).replace(/^⚠️\s*/u, '')}</span>
              </>
            ) : (
              textOf(health.colorName, lang)
            )}
          </span>
          <span className={theme.isDarkTheme ? 'text-rose-300 underline' : 'text-emerald-700 underline'}>
            {pick('အသေးစိတ် ❯', 'Details ❯', lang)}
          </span>
        </div>
      </div>
    </div>
  );
};
