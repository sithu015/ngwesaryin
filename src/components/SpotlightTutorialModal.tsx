import React, { useEffect, useState } from 'react';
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
    titleMy: 'နေ့စဉ်စာရင်း မြန်မြန်ဆန်ဆန် မှတ်ပါ',
    titleEn: 'Log Daily Entries Quickly',
    descMy:
      'မနက်စာ၊ ဈေးဖိုး၊ လစာ စသည်တို့ကို "+" ခလုတ် (သို့) Dashboard ရှိ ဝင်ငွေ/ထွက်ငွေ ခလုတ်နှိပ်ပြီး ပမာဏ၊ ကဏ္ဍ၊ ပိုက်ဆံအိတ် ရွေးရုံဖြင့် မှတ်သားနိုင်ပါသည်။',
    descEn:
      'Tap "+" or the Dashboard Income/Expense buttons, enter the amount, pick a category and wallet, and save. Itemized lists stay tucked away unless you expand "More details".',
    highlightMy: '💡 စာရင်းထည့်နေစဉ် ရှုပ်ထွေးမှုမရှိဘဲ မြန်ဆန်ရိုးရှင်းစေရန် ပြင်ဆင်ထားပါသည်။',
    highlightEn: '💡 Built for effortless everyday bookkeeping without visual clutter.',
  },
  {
    icon: Wallet,
    color: 'bg-indigo-600',
    badgeMy: 'အဆင့် ၂ / ၄',
    badgeEn: 'Step 2 of 4',
    titleMy: 'ငွေသား၊ KPay နှင့် ဘဏ်အိတ်များ ခွဲထိန်းပါ',
    titleEn: 'Separate Cash, Mobile Pay & Bank Wallets',
    descMy:
      'ပိုက်ဆံအိတ်တစ်ခုချင်းစီ၏ လက်ကျန်ကို သီးခြားစီ ကြည့်နိုင်သလို အိတ်တစ်ခုမှ တစ်ခုသို့ "ငွေလွှဲမည်" ဖြင့် ထွက်ငွေမရောဘဲ လွှဲနိုင်ပြီး အကြွေးစာရင်းကိုပါ မှတ်သားနိုင်ပါသည်။',
    descEn:
      'Track Cash, KBZPay, WavePay, and Bank balances separately, transfer funds without inflating spending, and log receivables/payables with due dates.',
    highlightMy: '🤝 Google/Email အကောင့်ဖြင့် ဝင်ထားပါက ရွေးချယ်ထားသော အိတ်များကို မိသားစု/အဖွဲ့နှင့် မျှဝေသုံးနိုင်သည်။',
    highlightEn: '🤝 Signed-in accounts can safely share selected wallets with family or partners.',
  },
  {
    icon: EyeOff,
    color: 'bg-slate-900',
    badgeMy: 'အဆင့် ၃ / ၄',
    badgeEn: 'Step 3 of 4',
    titleMy: 'Privacy Eye နှင့် 4-Digit PIN လုံခြုံရေး',
    titleEn: 'Privacy Eye & 4-Digit PIN Protection',
    descMy:
      'အများရှေ့တွင် ဖွင့်ကြည့်နေစဉ် အပေါ်ဘားရှိ 👁️ မျက်လုံးခလုတ်ကို နှိပ်ရုံဖြင့် ပမာဏအားလုံးကို •••• အဖြစ် ချက်ချင်း ဝှက်ထားနိုင်ပါသည်။',
    descEn:
      'Tap the Eye icon in the top bar anytime someone sits nearby to mask balances across Home, Records, Wallets, and Debts.',
    highlightMy:
      '🔒 Settings / Account တွင် 4-Digit PIN ဖွင့်ထားပါက App စဖွင့်ချိန်တွင် PIN တောင်းမည်ဖြစ်ပြီး App ပြောင်းထွက်ချိန်တွင် Screen Privacy Curtain ကာကွယ်ကာ ၂ မိနစ်ကျော်ကြာပါက အလိုအလျောက် Lock ချပေးပါသည်။',
    highlightEn:
      '🔒 Enabling PIN Lock secures app launch, places a privacy curtain when switching apps, and auto-locks after 2 minutes away (or tap Lock anytime).',
  },
  {
    icon: Award,
    color: 'bg-amber-500',
    badgeMy: 'အဆင့် ၄ / ၄',
    badgeEn: 'Step 4 of 4',
    titleMy: 'ပထမအကြိမ်ပြီးလျှင် နေ့စဉ်သုံးတွင် ရှင်းရှင်းနေမည်',
    titleEn: 'Helpful Today, Quiet Every Day After',
    descMy:
      'စာရင်း ၃ ခု မှတ်ပြီးသည်နှင့် ဤစတင်နည်းလမ်းညွှန်များ အလိုအလျောက် ငြိမ်သက်သွားပါမည်။ နောင်တွင် လိုအပ်မှသာ ? အကူအညီခလုတ်ကို နှိပ်၍ ကြည့်ရှုနိုင်ပါသည်။',
    descEn:
      'Once you get started, onboarding guides stay out of your way so daily logging stays fast and calm. Tap "?" anytime you want help for your current screen.',
    highlightMy: '🎉 ကဲ — ပထမဆုံး စာရင်းလေး စတင်မှတ်ကြည့်လိုက်ရအောင်!',
    highlightEn: '🎉 Ready! Let us log your first record or start exploring.',
  },
];

export const SpotlightTutorialModal: React.FC<SpotlightTutorialModalProps> = ({
  lang,
  onStartQuickRecord,
}) => {
  const { tutorialOpen, closeTutorial } = usePreferences();
  const [stepIdx, setStepIdx] = useState(0);

  const handleClose = () => {
    setStepIdx(0);
    closeTutorial(true);
  };

  useEffect(() => {
    if (!tutorialOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setStepIdx(0);
        closeTutorial(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [tutorialOpen, closeTutorial]);

  if (!tutorialOpen) return null;

  const current = STEPS[stepIdx];
  const Icon = current.icon;
  const isLast = stepIdx === STEPS.length - 1;

  return (
    <div
      className="fixed inset-0 z-[130] bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={pick('စတင်နည်း လမ်းညွှန်', 'Quick Tutorial', lang)}
      onClick={handleClose}
    >
      <m.div
        initial={{ opacity: 0, scale: 0.96, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.2 }}
        onClick={(e) => e.stopPropagation()}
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
            className="text-xs font-bold text-slate-500 hover:text-slate-800 px-2 py-1 rounded-lg cursor-pointer flex items-center gap-1"
          >
            <span>{pick('ကျော်သွားမည်', 'Skip', lang)}</span>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Animated Content */}
        <div className="px-6 py-4 min-h-[260px] flex flex-col justify-between">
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
