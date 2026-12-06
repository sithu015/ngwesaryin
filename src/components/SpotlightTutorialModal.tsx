import React, { useState } from 'react';
import { m, AnimatePresence } from 'motion/react';
import {
  Sparkles,
  PlusCircle,
  Wallet,
  EyeOff,
  Award,
  ChevronRight,
  ChevronLeft,
  X,
  CheckCircle2,
} from 'lucide-react';
import { usePreferences } from '../context/PreferencesContext';
import type { Lang } from '../utils/i18n';
import { pick } from '../utils/i18nText';

interface SpotlightTutorialModalProps {
  lang: Lang;
  onStartQuickRecord?: () => void;
}

const STEPS = [
  {
    icon: PlusCircle,
    color: 'bg-emerald-600',
    badgeMy: 'အဆင့် ၁ / ၄',
    badgeEn: 'Step 1 of 4',
    titleMy: '၅ စက္ကန့်ဖြင့် နေ့စဉ်စာရင်း မှတ်ပါ',
    titleEn: 'Log Expenses in 5 Seconds',
    descMy:
      'မနက်စာ၊ ဈေးဖိုး၊ လစာ စသည်တို့ကို "+ မှတ်တမ်းသစ်" နှိပ်ပြီး ပမာဏ + ကဏ္ဍ ရွေးရုံဖြင့် လျင်မြန်စွာ မှတ်သားနိုင်ပါသည်။',
    descEn:
      'Tap + New Record, type the amount, pick a category, and save. Optional shopping lists stay tucked neatly away unless you expand them.',
    highlightMy: '💡 နေ့စဉ်သုံးအတွက် ရှုပ်ထွေးမှုမရှိ၊ လွယ်ကူရိုးရှင်းအောင် ပြင်ဆင်ထားပါသည်။',
    highlightEn: '💡 Built for effortless everyday bookkeeping without visual clutter.',
  },
  {
    icon: Wallet,
    color: 'bg-indigo-600',
    badgeMy: 'အဆင့် ၂ / ၄',
    badgeEn: 'Step 2 of 4',
    titleMy: 'ငွေသား၊ KPay နှင့် ဘဏ်အိတ်များ ခွဲကြည့်ပါ',
    titleEn: 'Separate Cash, KBZPay & Bank Wallets',
    descMy:
      'ပိုက်ဆံအိတ်တစ်ခုချင်းစီ၏ လက်ကျန်ကို အချိန်မရွေး သိနိုင်သလို အိတ်တစ်ခုမှ တစ်ခုသို့ ငွေလွှဲခြင်းနှင့် အကြွေးစာရင်းကိုပါ တိကျစွာ ထိန်းသိမ်းနိုင်သည်။',
    descEn:
      'Know exactly how much you have in Cash vs mobile money vs bank accounts, plus gentle due-date reminders for debts.',
    highlightMy: '🤝 မိသားစု/လုပ်ဖော်ကိုင်ဖက်နှင့် မျှဝေသုံးလိုသော အိတ်များကိုလည်း လုံခြုံစွာ မျှဝေနိုင်သည်။',
    highlightEn: '🤝 Safely collaborate by sharing selected wallets with family or partners.',
  },
  {
    icon: EyeOff,
    color: 'bg-slate-900',
    badgeMy: 'အဆင့် ၃ / ၄',
    badgeEn: 'Step 3 of 4',
    titleMy: 'တစ်ချက်နှိပ် Privacy နှင့် PIN လုံခြုံရေး',
    titleEn: '1-Tap Privacy Eye & Screen Shield',
    descMy:
      'အများရှေ့တွင် ဖွင့်ကြည့်နေစဉ် အပေါ်ဘားရှိ 👁️ မျက်လုံးခလုတ်ကို တစ်ချက်နှိပ်ရုံဖြင့် ငွေပမာဏအားလုံးကို ချက်ချင်း ဝှက်ထားနိုင်ပါသည်။',
    descEn:
      'Tap the Eye button in the top bar anytime someone sits beside you to instantly mask every balance across Dashboard, Records, Wallets, and Debts.',
    highlightMy: '🔒 PIN Lock ဖွင့်ထားပါက App ပြောင်းလိုက်သည်နှင့် ဖန်သားပြင်ကိုပါ အလိုအလျောက် ကာကွယ်ပေးပါမည်။',
    highlightEn: '🔒 Enable PIN Lock to protect your numbers automatically when switching apps.',
  },
  {
    icon: Award,
    color: 'bg-amber-500',
    badgeMy: 'အဆင့် ၄ / ၄',
    badgeEn: 'Step 4 of 4',
    titleMy: 'ဆုတံဆိပ်များ ရယူပြီး "?" ဖြင့် အကူအညီ ယူပါ',
    titleEn: 'Earn Habit Badges & Instant "?" Help',
    descMy:
      'နေ့စဉ် စာရင်းမှတ်တိုင်း Streak ရက်များနှင့် ဆုတံဆိပ်များ ရရှိပါမည်။ မည်သည့်စာမျက်နှာတွင်မဆို ? ခလုတ်နှိပ်ပြီး လမ်းညွှန်အတိုကို ချက်ချင်း ဖတ်နိုင်ပါသည်။',
    descEn:
      'Build gentle daily logging streaks to unlock 10 milestone badges, and tap "?" anywhere for bite-sized help tailored to the screen you are on.',
    highlightMy: '🎉 ကဲ — ပထမဆုံး မှတ်တမ်းလေး စတင်လိုက်ကြရအောင်!',
    highlightEn: '🎉 Ready! Let us record your first entry and claim your starter badge.',
  },
];

export const SpotlightTutorialModal: React.FC<SpotlightTutorialModalProps> = ({
  lang,
  onStartQuickRecord,
}) => {
  const { tutorialOpen, closeTutorial } = usePreferences();
  const [stepIdx, setStepIdx] = useState(0);

  if (!tutorialOpen) return null;

  const current = STEPS[stepIdx];
  const Icon = current.icon;
  const isLast = stepIdx === STEPS.length - 1;

  const handleClose = () => {
    setStepIdx(0);
    closeTutorial(true);
  };

  return (
    <div
      className="fixed inset-0 z-[130] bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={pick('စတင်နည်း လမ်းညွှန်', 'Quick Tutorial', lang)}
    >
      <m.div
        initial={{ opacity: 0, scale: 0.96, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.2 }}
        className="w-full max-w-md bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden"
      >
        {/* Top Bar */}
        <div className="px-5 pt-4 pb-2 flex items-center justify-between">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] font-bold">
            <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
            <span>{lang === 'my' ? current.badgeMy : current.badgeEn}</span>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="text-xs font-bold text-slate-400 hover:text-slate-700 px-2 py-1 rounded-lg cursor-pointer flex items-center gap-1"
          >
            <span>{pick('ကျော်သွားမည်', 'Skip', lang)}</span>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Animated Content */}
        <div className="px-6 py-4 min-h-[250px] flex flex-col justify-between">
          <AnimatePresence mode="wait">
            <m.div
              key={stepIdx}
              initial={{ opacity: 0, x: 16 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -16 }}
              transition={{ duration: 0.18 }}
              className="space-y-4"
            >
              <div className="flex items-center gap-3.5">
                <div className={`w-12 h-12 rounded-2xl ${current.color} text-white flex items-center justify-center shadow-md shrink-0`}>
                  <Icon className="w-6 h-6" />
                </div>
                <h3 className="text-lg font-extrabold text-slate-900 leading-snug">
                  {lang === 'my' ? current.titleMy : current.titleEn}
                </h3>
              </div>

              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                {lang === 'my' ? current.descMy : current.descEn}
              </p>

              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 text-xs font-semibold text-slate-700 leading-relaxed">
                {lang === 'my' ? current.highlightMy : current.highlightEn}
              </div>
            </m.div>
          </AnimatePresence>

          {/* Progress Dots */}
          <div className="flex items-center justify-center gap-2 pt-5">
            {STEPS.map((_, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setStepIdx(idx)}
                aria-label={`Step ${idx + 1}`}
                className={`h-2 rounded-full transition-all cursor-pointer ${
                  idx === stepIdx ? 'w-7 bg-emerald-600' : 'w-2 bg-slate-200 hover:bg-slate-300'
                }`}
              />
            ))}
          </div>
        </div>

        {/* Footer Controls */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
            disabled={stepIdx === 0}
            className="min-h-10 px-3 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200/70 disabled:opacity-30 disabled:cursor-not-allowed flex items-center gap-1 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>{pick('နောက်သို့', 'Back', lang)}</span>
          </button>

          <div className="flex items-center gap-2">
            {isLast && onStartQuickRecord && (
              <button
                type="button"
                onClick={() => {
                  handleClose();
                  onStartQuickRecord();
                }}
                className="min-h-10 px-3.5 py-2 rounded-xl bg-white border border-emerald-300 text-emerald-800 hover:bg-emerald-50 text-xs font-bold cursor-pointer"
              >
                {pick('+ စာရင်း စမှတ်မည်', '+ Add 1st Record', lang)}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (isLast) {
                  handleClose();
                } else {
                  setStepIdx((i) => Math.min(STEPS.length - 1, i + 1));
                }
              }}
              className="min-h-10 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm cursor-pointer transition-colors"
            >
              {isLast ? (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{pick('စတင်သုံးမည်', 'Get Started', lang)}</span>
                </>
              ) : (
                <>
                  <span>{pick('ရှေ့ဆက်မည်', 'Next', lang)}</span>
                  <ChevronRight className="w-4 h-4" />
                </>
              )}
            </button>
          </div>
        </div>
      </m.div>
    </div>
  );
};
