import React, { useMemo } from 'react';
import { Award, Sparkles, Plus, ShieldCheck, CheckCircle2, Lock } from 'lucide-react';
import { JadeBadgeEmblem, JadeStreakFlame, JadeTrophyEmblem } from './icons/JadeReserveIcons';
import { BudgetConfig, Debt, Transaction, Wallet } from '../types';
import type { Lang } from '../utils/i18n';
import { pick } from '../utils/i18nText';
import { evaluateAchievements, type EvaluatedBadge } from '../features/achievements/badges';

interface BadgesViewProps {
  transactions: Transaction[];
  debts: Debt[];
  wallets: Wallet[];
  budgets: BudgetConfig[];
  isPinEnabled: boolean;
  isCloudSignedIn: boolean;
  lang: Lang;
  onQuickAdd: () => void;
  onSelectTab: (tab: string) => void;
  onOpenSecurity: () => void;
}

export const BadgesView: React.FC<BadgesViewProps> = ({
  transactions,
  debts,
  wallets,
  budgets,
  isPinEnabled,
  isCloudSignedIn,
  lang,
  onQuickAdd,
  onSelectTab,
  onOpenSecurity,
}) => {
  const report = useMemo(
    () =>
      evaluateAchievements({
        transactions,
        debts,
        wallets,
        budgets,
        isPinEnabled,
        isCloudSignedIn,
      }),
    [transactions, debts, wallets, budgets, isPinEnabled, isCloudSignedIn]
  );

  const unlockedPct = Math.round((report.unlockedCount / Math.max(1, report.totalCount)) * 100);

  const getCtaForBadge = (b: EvaluatedBadge): { label: string; action: () => void } | null => {
    if (b.unlocked) return null;
    switch (b.def.id) {
      case 'first_record':
      case 'ten_records':
      case 'fifty_records':
      case 'streak_3':
      case 'streak_7':
      case 'streak_30':
        return { label: pick('စာရင်းထည့်မည်', 'Add Record', lang), action: onQuickAdd };
      case 'wallet_pro':
        return { label: pick('ပိုက်ဆံအိတ် ဖွင့်မည်', 'Go to Wallets', lang), action: () => onSelectTab('wallets') };
      case 'budget_planner':
        return { label: pick('ဘတ်ဂျက် သတ်မှတ်မည်', 'Set Budget', lang), action: () => onSelectTab('budget') };
      case 'debt_cleared':
        return { label: pick('အကြွေး စစ်ဆေးမည်', 'Open Debts', lang), action: () => onSelectTab('debts') };
      case 'privacy_guardian':
        return { label: pick('လုံခြုံရေး ဖွင့်မည်', 'Enable Security', lang), action: onOpenSecurity };
      default:
        return null;
    }
  };

  return (
    <div className="space-y-4">
      {/* Header Banner */}
      <div className="bg-gradient-to-br from-[#081E19] via-[#0E342B] to-[#0B2620] rounded-3xl p-5 sm:p-6 text-white shadow-md border border-emerald-400/20">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-emerald-200 text-[11px] font-bold">
              <JadeTrophyEmblem className="w-3.5 h-3.5 text-amber-300" />
              <span>{pick('နေ့စဉ် ငွေကြေးအလေ့အထ ဆုတံဆိပ်များ', 'Daily Habit & Milestone Badges', lang)}</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">
              {lang === 'my'
                ? `ဆုတံဆိပ် ${report.unlockedCount} / ${report.totalCount} ခု ရရှိပြီး`
                : `${report.unlockedCount} of ${report.totalCount} Badges Earned`}
            </h1>
            <p className="text-xs text-slate-300 leading-relaxed max-w-xl">
              {pick(
                'တစ်နေ့ကို စက္ကန့်ပိုင်းလေး စာရင်းမှတ်ရုံဖြင့် ငွေကြေးစီမံခန့်ခွဲမှု အလေ့အထကောင်းများ ခိုင်မာလာပါမည်။',
                'A few seconds of daily logging builds lasting financial clarity and unlocks encouraging milestones.',
                lang
              )}
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="px-4 py-3 rounded-2xl bg-white/10 border border-white/15 backdrop-blur-xs text-center min-w-[100px]">
              <div className="flex items-center justify-center gap-1 text-amber-300 font-black text-2xl tabular-nums">
                <JadeStreakFlame className="w-5 h-5" />
                <span>{report.streak.currentStreak}</span>
              </div>
              <div className="text-[10px] font-bold text-slate-300 uppercase tracking-wider mt-0.5">
                {pick('လက်ရှိ ရက်ဆက်', 'Day Streak', lang)}
              </div>
            </div>

            <div className="px-4 py-3 rounded-2xl bg-white/10 border border-white/15 backdrop-blur-xs text-center min-w-[100px]">
              <div className="flex items-center justify-center gap-1 text-emerald-300 font-black text-2xl tabular-nums">
                <Sparkles className="w-5 h-5" />
                <span>{report.streak.bestStreak}</span>
              </div>
              <div className="text-[10px] font-bold text-slate-300 uppercase tracking-wider mt-0.5">
                {pick('အများဆုံး စံချိန်', 'Best Streak', lang)}
              </div>
            </div>
          </div>
        </div>

        {/* Overall Progress + Today Status */}
        <div className="mt-4 pt-4 border-t border-white/10 space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold">
            <span className="text-emerald-200 flex items-center gap-1.5">
              {report.streak.todayLogged ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  {pick('ယနေ့အတွက် စာရင်းမှတ်ပြီးပါပြီ — ဇွဲကောင်းပါတယ်!', 'Today logged — great consistency!', lang)}
                </>
              ) : (
                <>
                  <JadeStreakFlame className="w-4 h-4 shrink-0" />
                  {pick('ယနေ့ မှတ်တမ်း ၁ ခု ထည့်ပြီး Streak ဆက်ထိန်းပါ!', 'Add 1 quick record today to keep your streak growing!', lang)}
                </>
              )}
            </span>
            <span className="font-mono font-bold text-white">{unlockedPct}%</span>
          </div>
          <div className="h-2 rounded-full bg-white/15 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-amber-300 transition-all duration-500"
              style={{ width: `${unlockedPct}%` }}
            />
          </div>
        </div>
      </div>

      {/* Quick Action Bar */}
      {!report.streak.todayLogged && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="text-xs font-bold text-amber-900 flex items-center gap-2">
            <Award className="w-4 h-4 text-amber-600 shrink-0" />
            <span>{pick('ယနေ့အတွက် ၅ စက္ကန့် မှတ်တမ်းလေး ထည့်လိုက်ရအောင်?', 'Ready to log today’s first entry in 5 seconds?', lang)}</span>
          </div>
          <button
            type="button"
            onClick={onQuickAdd}
            className="min-h-10 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>{pick('မှတ်တမ်းသစ် ထည့်မည်', 'Quick Add Record', lang)}</span>
          </button>
        </div>
      )}

      {/* Badge Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {report.badges.map((badge) => {
          const cta = getCtaForBadge(badge);
          return (
            <div
              key={badge.def.id}
              className={`rounded-2xl border p-4 flex flex-col justify-between gap-3 transition-all ${
                badge.unlocked
                  ? 'bg-white border-emerald-200 shadow-xs'
                  : 'bg-slate-50/70 border-slate-200 opacity-90'
              }`}
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${
                        badge.unlocked
                          ? 'bg-[#EAF0EC] border border-emerald-200'
                          : 'bg-slate-200/70 grayscale'
                      }`}
                    >
                      <JadeBadgeEmblem badgeId={badge.def.id} unlocked={badge.unlocked} className="w-6 h-6" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="font-bold text-sm text-slate-900 truncate">
                        {lang === 'my' ? badge.def.titleMy : badge.def.titleEn}
                      </h3>
                      <span
                        className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full mt-0.5 ${
                          badge.unlocked
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {badge.unlocked ? (
                          <>
                            <CheckCircle2 className="w-3 h-3" />
                            <span>{pick('ရရှိပြီး', 'Unlocked', lang)}</span>
                          </>
                        ) : (
                          <>
                            <Lock className="w-3 h-3" />
                            <span>{badge.current} / {badge.target}</span>
                          </>
                        )}
                      </span>
                    </div>
                  </div>
                </div>

                <p className="text-xs text-slate-600 leading-relaxed">
                  {badge.unlocked
                    ? lang === 'my'
                      ? badge.def.descMy
                      : badge.def.descEn
                    : lang === 'my'
                      ? badge.def.tipMy
                      : badge.def.tipEn}
                </p>
              </div>

              <div className="space-y-2 pt-1">
                <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      badge.unlocked ? 'bg-emerald-500' : 'bg-amber-400'
                    }`}
                    style={{ width: `${badge.pct}%` }}
                  />
                </div>
                {cta && (
                  <button
                    type="button"
                    onClick={cta.action}
                    className="w-full py-1.5 px-3 rounded-xl bg-white hover:bg-emerald-50 border border-slate-200 hover:border-emerald-300 text-xs font-bold text-emerald-700 transition-colors cursor-pointer"
                  >
                    {cta.label}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Security Reassurance */}
      <div className="p-3.5 rounded-2xl bg-slate-100/80 border border-slate-200 text-xs text-slate-600 flex items-center gap-2">
        <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
        <span>
          {pick(
            'ဆုတံဆိပ်နှင့် ဇွဲကောင်းမှတ်တမ်းများသည် သင့်စက်နှင့် အကောင့်ထဲတွင် ကိုယ်ပိုင်အဖြစ် သိမ်းဆည်းထားပါသည်။',
            'Your streaks and badges are calculated privately from your own records.',
            lang
          )}
        </span>
      </div>
    </div>
  );
};
