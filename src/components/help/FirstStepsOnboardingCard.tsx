import React from 'react';
import { CheckCircle2, Circle, Compass, Plus, Sparkles, Wallet, X } from 'lucide-react';
import { usePreferences } from '../../context/PreferencesContext';
import type { Lang } from '../../utils/i18n';
import { pick, pickTpl } from '../../utils/i18nText';

interface FirstStepsOnboardingCardProps {
  lang: Lang;
  walletsCount: number;
  transactionsCount: number;
  onAddWallet: () => void;
  onAddFirstRecord: () => void;
}

/**
 * Progressive, hand-holding onboarding guide for genuinely new users
 * (< 3 logged transactions and not manually dismissed). Daily users
 * automatically graduate past this card so the Dashboard stays calm.
 */
export const FirstStepsOnboardingCard: React.FC<FirstStepsOnboardingCardProps> = ({
  lang,
  walletsCount,
  transactionsCount,
  onAddWallet,
  onAddFirstRecord,
}) => {
  const { hasSeenTutorial, openTutorial, isTipDismissed, dismissTip } = usePreferences();

  if (transactionsCount >= 3 || isTipDismissed('dashboard_onboarding')) {
    return null;
  }

  const walletReady = walletsCount >= 1;
  const firstRecordDone = transactionsCount >= 1;
  const tourDone = hasSeenTutorial || transactionsCount >= 3;
  const completedCount = Number(walletReady) + Number(firstRecordDone) + Number(tourDone);

  return (
    <div className="bg-emerald-50/90 border border-emerald-200 rounded-2xl p-3.5 space-y-2.5 shadow-2xs">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-2xs">
            <Compass className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-bold text-sm text-emerald-950">
                {pick('စတင်အသုံးပြုရန် အဆင့် ၃ ဆင့်', 'Getting Started in 3 Simple Steps', lang)}
              </h3>
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-white text-emerald-800 border border-emerald-200">
                {pickTpl('{0}/3 ပြီးစီး', '{0}/3 Done', lang, completedCount)}
              </span>
            </div>
            <p className="text-[11px] text-emerald-800/90 font-medium mt-0.5">
              {pick(
                'ပထမဦးဆုံးအကြိမ် လက်တွဲစတင်ရန်သာ ဖြစ်ပြီး စာရင်း ၃ ခု ပြည့်လျှင် အလိုအလျောက် ဖျောက်ပေးပါမည်။',
                'First-time starter guide — automatically hides once you log 3 entries.',
                lang
              )}
            </p>
          </div>
        </div>

        <button
          type="button"
          id="btn-dismiss-onboarding-card"
          onClick={() => dismissTip('dashboard_onboarding')}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold text-emerald-800/80 hover:text-emerald-950 hover:bg-emerald-100 transition-colors cursor-pointer shrink-0"
          aria-label={pick('ဤလမ်းညွှန်ကို ပိတ်မည်', 'Hide starter guide', lang)}
        >
          <span>{pick('ပိတ်မည်', 'Hide', lang)}</span>
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Interactive Checklist Steps */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-white border border-emerald-200/70">
          <div className="flex items-center gap-2 min-w-0">
            {walletReady ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <Circle className="w-4 h-4 text-slate-300 shrink-0" />
            )}
            <span className="text-xs font-semibold text-slate-800 truncate">
              {walletReady
                ? pick('၁။ ပိုက်ဆံအိတ် အသင့်ရှိပြီး (Cash / KPay ထပ်ထည့်နိုင်)', '1. Wallet ready (you can add Cash, KPay, or Bank)', lang)
                : pick('၁။ ပိုက်ဆံအိတ် တစ်ခု ထည့်ပါ', '1. Add your first wallet', lang)}
            </span>
          </div>
          <button
            type="button"
            onClick={onAddWallet}
            className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-[11px] font-bold flex items-center gap-1 shrink-0 cursor-pointer transition-colors"
          >
            <Wallet className="w-3 h-3" />
            <span>{pick('စစ်ဆေးမည်', 'Wallets', lang)}</span>
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-white border border-emerald-200/70">
          <div className="flex items-center gap-2 min-w-0">
            {firstRecordDone ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <Circle className="w-4 h-4 text-emerald-500 shrink-0" />
            )}
            <span className="text-xs font-semibold text-slate-800 truncate">
              {firstRecordDone
                ? pickTpl('၂။ ပထမဆုံး စာရင်း မှတ်ပြီး ({0}/3 ခု)', '2. First entry logged ({0}/3 toward steady habit)', lang, transactionsCount)
                : pick('၂။ ပထမဆုံး ဝင်ငွေ / ထွက်ငွေ မှတ်တမ်း ထည့်ပါ', '2. Log your first income or expense', lang)}
            </span>
          </div>
          <button
            type="button"
            onClick={onAddFirstRecord}
            className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold flex items-center gap-1 shrink-0 cursor-pointer transition-colors shadow-2xs"
          >
            <Plus className="w-3 h-3" />
            <span>{pick('စာရင်းထည့်မည်', 'Add Entry', lang)}</span>
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-white border border-emerald-200/70">
          <div className="flex items-center gap-2 min-w-0">
            {tourDone ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <Circle className="w-4 h-4 text-amber-500 shrink-0" />
            )}
            <span className="text-xs font-semibold text-slate-800 truncate">
              {pick('၃။ အခြေခံ ၄ ချက် လမ်းညွှန် (Tour) ကြည့်ရှုပါ', '3. Optional 4-step walkthrough tour', lang)}
            </span>
          </div>
          <button
            type="button"
            onClick={openTutorial}
            className="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 text-[11px] font-bold flex items-center gap-1 shrink-0 cursor-pointer transition-colors"
          >
            <Sparkles className="w-3 h-3 text-amber-600" />
            <span>{pick('Tour ကြည့်မည်', 'Quick Tour', lang)}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
