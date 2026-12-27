import React from 'react';
import { KeyRound } from 'lucide-react';
import { HeadingInfoButton, useHeadingInfo } from './HeadingInfo';
import { DEFAULT_PLAN_LIMITS } from '../data/initialData';
import type { PlanType } from '../types';
import { t, type Lang } from '../utils/i18n';
import { pick, pickTpl } from '../utils/i18nText';

interface PlansTabProps {
  lang: Lang;
  plan: PlanType;
  onShowToast: (message: string) => void;
  onOpenSignIn: () => void;
  onOpenPremium: () => void;
}

export function PlansTab({ lang, plan, onShowToast, onOpenSignIn, onOpenPremium }: PlansTabProps) {
  const plansInfo = useHeadingInfo();
  const guestLimits = DEFAULT_PLAN_LIMITS.guest;
  const freeLimits = DEFAULT_PLAN_LIMITS.free;
  return (
<div className="max-w-5xl mx-auto py-6">
  <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 sm:p-8">
    <div className="text-center max-w-xl mx-auto mb-8">
      <div className="flex items-center justify-center gap-1">
        <h1 className="text-2xl sm:text-3xl font-black text-slate-900 min-w-0">
          {pick('Guest / Free / Premium ဝန်ဆောင်မှု အဆင့်များ', 'Guest vs Free vs Premium Membership Plans', lang)}
        </h1>
        {/* [v7.6.64] Heading explanation behind an info icon. */}
        <HeadingInfoButton info={plansInfo} lang={lang} />
      </div>
      {plansInfo.open && (
      <p className="text-xs sm:text-sm text-slate-500 mt-2">
        {pick('လူကြီးမင်း၏ လိုအပ်ချက်နှင့်ကိုက်ညီသော အစီအစဉ်ကို ရွေးချယ်အသုံးပြုနိုင်ပါသည်', 'Choose the plan that best fits your financial management needs', lang)}
      </p>
      )}
    </div>

    <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
      <div
        className={`p-5 rounded-2xl border-2 flex flex-col justify-between ${
          plan === 'guest' ? 'border-slate-700 bg-slate-50/80 shadow-xs' : 'border-slate-200 bg-white'
        }`}
      >
        <div>
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-base text-slate-900">Guest Mode</h3>
            {plan === 'guest' && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-800 text-white">
                {pick('လက်ရှိသုံးနေသည်', 'Current', lang)}
              </span>
            )}
          </div>
          <div className="text-xl font-black text-slate-900 mt-2">
            0 MMK <span className="text-xs font-normal text-slate-500">/ {lang === 'my' ? 'Account မလို' : 'No account needed'}</span>
          </div>

          <ul className="mt-4 space-y-2 text-xs text-slate-600">
            <li className="flex items-center gap-1.5 font-medium">✓ {pickTpl('တစ်လ အတွင်း မှတ်တမ်း {0} ခု', '{0} tx / calendar month', lang, guestLimits.maxTransactions)}</li>
            <li className="flex items-center gap-1.5 font-medium">✓ {pickTpl('Wallet {0} ခုသာ (Cash)', '{0} Wallet only', lang, guestLimits.maxWallets)}</li>
            <li className="flex items-center gap-1.5 text-rose-700 font-medium">✕ {pick('အကြွေး စာရင်း (မရပါ)', 'No Debt Tracking', lang)}</li>
            <li className="flex items-center gap-1.5 text-rose-700 font-medium">✕ {pick('စုငွေ ပန်းတိုင် (မရပါ)', 'No Savings Target', lang)}</li>
            <li className="flex items-center gap-1.5 text-rose-700 font-medium">✕ {pick('ဘတ်ဂျက် စီမံခြင်း (မရပါ)', 'No Budgeting', lang)}</li>
            <li className="flex items-center gap-1.5 text-slate-400">✕ {pick('Wallet မျှဝေခြင်း (မရပါ)', 'No Wallet Sharing', lang)}</li>
            <li className="flex items-center gap-1.5 text-slate-400">✕ {pick('Cloud Auto-Sync (မပါ)', 'No Cloud Sync', lang)}</li>
          </ul>
        </div>

        <button
          disabled={plan === 'guest'}
          onClick={() => {
            onShowToast(t('toast.guestMode', lang));
          }}
          className={`mt-6 w-full py-2 rounded-xl font-bold text-xs transition-colors ${
            plan === 'guest'
              ? 'bg-slate-200 text-slate-700 cursor-default'
              : 'border border-slate-300 text-slate-700 hover:bg-slate-100'
          }`}
        >
          {plan === 'guest' ? (pick('လက်ရှိသုံးနေသည်', 'Active Plan', lang)) : (pick('Guest အဆင့်', 'Guest Tier', lang))}
        </button>
      </div>

      <div
        className={`p-5 rounded-2xl border-2 flex flex-col justify-between ${
          plan === 'free' ? 'border-violet-600 bg-violet-50/20 shadow-xs ring-2 ring-violet-500/20' : 'border-slate-200 bg-white'
        }`}
      >
        <div>
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-base text-slate-900">Free Plan</h3>
            {plan === 'free' && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                {pick('လက်ရှိသုံးနေသည်', 'Current', lang)}
              </span>
            )}
          </div>
          <div className="text-xl font-black text-slate-900 mt-2">
            0 MMK <span className="text-xs font-normal text-slate-500">/ Google Sign-In</span>
          </div>

          <ul className="mt-4 space-y-2 text-xs text-slate-600">
            <li className="flex items-center gap-1.5 font-semibold text-emerald-800">✓ {pickTpl('တစ်လ အတွင်း မှတ်တမ်း {0} ခု', '{0} tx / calendar month', lang, freeLimits.maxTransactions)}</li>
            <li className="flex items-center gap-1.5 font-semibold text-emerald-800">✓ {pickTpl('အကြွေးစာရင်း {0} ခု', 'Up to {0} Debts', lang, freeLimits.maxDebts)}</li>
            <li className="flex items-center gap-1.5 font-semibold text-emerald-800">✓ {pickTpl('Wallet {0} ခု', '{0} Wallets', lang, freeLimits.maxWallets)}</li>
            <li className="flex items-center gap-1.5 font-semibold text-violet-700">✓ {pickTpl('Wallet မျှဝေခြင်း ({0} ယောက်)', 'Share Wallet ({0} members)', lang, freeLimits.maxCollaborators)}</li>
            <li className="flex items-center gap-1.5 font-semibold text-emerald-800">✓ {pick('စုငွေ ပန်းတိုင် ရရှိမည်', 'Savings Target', lang)}</li>
            <li className="flex items-center gap-1.5 font-semibold text-emerald-800">✓ {pickTpl('ဘတ်ဂျက် ကဏ္ဍ {0} ခု', '{0} Budget Categories', lang, freeLimits.maxBudgetCategories)}</li>
            <li className="flex items-center gap-1.5 font-semibold text-emerald-800">✓ {pickTpl('ယာဉ်စီမံခန့်ခွဲမှု (ယာဉ် {0} စီး)', 'Vehicle Tracking ({0} Vehicle)', lang, freeLimits.maxVehicles)}</li>
            <li className="flex items-center gap-1.5 text-slate-500">✕ {pick('Custom Categories (မပါ)', 'No Custom Categories', lang)}</li>
            <li className="flex items-center gap-1.5 text-slate-400">✕ {pick('Excel Export (မပါ)', 'No Excel Export', lang)}</li>
          </ul>
        </div>

        <button
          disabled={plan === 'free'}
          onClick={() => {
            if (plan === 'guest') {
              onOpenSignIn();
            } else {
              onShowToast(t('toast.freePlanActive', lang));
            }
          }}
          className={`mt-6 w-full py-2 rounded-xl font-bold text-xs transition-colors cursor-pointer ${
            plan === 'free'
              ? 'bg-slate-200 text-slate-700 cursor-default'
              : 'bg-violet-600 hover:bg-violet-700 text-white shadow-xs'
          }`}
        >
          {plan === 'free' ? (pick('လက်ရှိသုံးနေသည်', 'Active Plan', lang)) : (pick('Sign In ဖြင့် Free သုံးမည်', 'Sign In for Free', lang))}
        </button>
      </div>

      <div
        className={`p-5 rounded-2xl border-2 flex flex-col justify-between relative overflow-hidden ${
          plan === 'premium'
            ? 'border-amber-500 bg-amber-50/20 shadow-md ring-2 ring-amber-400/20'
            : 'border-amber-400 bg-gradient-to-b from-amber-50/30 to-white'
        }`}
      >
        <div>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1 font-bold text-base text-amber-950">
              <span>✨ Premium VIP</span>
            </div>
            {plan === 'premium' ? (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-700 text-white">
                {pick('လက်ရှိသုံးနေသည်', 'Active', lang)}
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-amber-200 text-amber-900 uppercase">
                PRO
              </span>
            )}
          </div>
          <div className="text-xl font-black text-slate-900 mt-2">
            2,000 MMK{' '}
            <span className="text-[11px] font-normal text-slate-500">
              / လ {lang === 'my' ? '(၂၀,၀၀၀/နှစ်)' : '(20k/yr)'}
            </span>
          </div>

          <ul className="mt-4 space-y-2 text-xs text-slate-700 font-medium">
            <li className="flex items-center gap-1.5 text-emerald-700 font-black">
              ✓ {lang === 'my' ? '100% Ad-Free (ကြော်ငြာမပါ)' : '100% Ad-Free'}
            </li>
            <li className="flex items-center gap-1.5 text-emerald-700 font-bold">✓ {lang === 'my' ? 'မှတ်တမ်း အကန့်အသတ်မဲ့' : 'Unlimited Transactions'}</li>
            <li className="flex items-center gap-1.5 text-emerald-700 font-bold">✓ {lang === 'my' ? 'အကြွေး + အရစ်ကျ အကန့်အသတ်မဲ့' : 'Unlimited Debts'}</li>
            <li className="flex items-center gap-1.5 text-emerald-700 font-bold">✓ {lang === 'my' ? 'Wallet အကန့်အသတ်မဲ့ + မျှဝေခြင်း' : 'Unlimited Wallets & Sharing'}</li>
            <li className="flex items-center gap-1.5 text-emerald-700 font-bold">✓ {lang === 'my' ? 'စုငွေ ပန်းတိုင် အပြည့်အဝ' : 'Full Savings Target'}</li>
            <li className="flex items-center gap-1.5 text-emerald-700 font-bold">✓ {lang === 'my' ? 'ဘတ်ဂျက် အကန့်အသတ်မဲ့' : 'Unlimited Budgets'}</li>
            <li className="flex items-center gap-1.5 text-emerald-700 font-bold">✓ {lang === 'my' ? 'ယာဉ်စီမံခန့်ခွဲမှု အကန့်အသတ်မဲ့' : 'Unlimited Vehicles & Fleet'}</li>
            <li className="flex items-center gap-1.5 text-emerald-700 font-bold">✓ {lang === 'my' ? 'Custom Categories စိတ်ကြိုက်' : 'Custom Categories'}</li>
            <li className="flex items-center gap-1.5 text-emerald-700 font-bold">✓ {lang === 'my' ? 'Excel / CSV ဒေတာ ထုတ်ယူခြင်း' : 'Excel / CSV Export'}</li>
          </ul>
        </div>

        <button
          onClick={() => {
            onOpenPremium();
          }}
          className="mt-6 w-full py-2 rounded-xl font-bold text-xs bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white shadow-xs active:scale-95 transition-all cursor-pointer"
        >
          {plan === 'premium' ? (lang === 'my' ? 'Premium အဆင့် ရရှိပြီး' : 'Premium Active') : (lang === 'my' ? '✨ Premium ရယူရန် နှိပ်ပါ' : '✨ Upgrade to Premium')}
        </button>
      </div>
    </div>

    <div className="mt-8 p-6 rounded-2xl bg-amber-50/60 border border-amber-200">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h3 className="font-bold text-sm text-amber-950 flex items-center gap-1.5">
            <KeyRound className="w-4 h-4 text-amber-600" />
            <span>{lang === 'my' ? 'Activation Code ထည့်သွင်းရန် / ရယူရန်' : 'Activation Code & Payment'}</span>
          </h3>
          <p className="text-xs text-amber-800 mt-1 leading-relaxed">
            {pick('Admin ထံမှ ရရှိသော Activation Code ဖြင့် Premium ဖွင့်ရန် (သို့မဟုတ်) KBZPay/WavePay ဖြင့် ဝယ်ယူရန်', 'Redeem your activation code or view payment instructions to purchase Premium', lang)}
          </p>
        </div>
        <button
          onClick={() => onOpenPremium()}
          className="px-5 py-2.5 bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs rounded-xl shadow-xs transition-all active:scale-95 shrink-0 flex items-center gap-1.5 cursor-pointer"
        >
          <KeyRound className="w-4 h-4" />
          <span>{pick('Code ထည့်မည် / အသေးစိတ်', 'Enter Code / Details', lang)}</span>
        </button>
      </div>
    </div>
  </div>
</div>

  );
}
