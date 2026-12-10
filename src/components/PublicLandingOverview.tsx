import React from 'react';
import {
  Wallet,
  TrendingUp,
  Handshake,
  Users,
  ShieldCheck,
  Cloud,
  Lock,
  ArrowRight,
  BookOpen,
  ExternalLink,
  CheckCircle2,
} from 'lucide-react';
import type { Lang } from '../utils/i18n';
import { pick } from '../utils/i18nText';

interface PublicLandingOverviewProps {
  lang: Lang;
  onContinueAsGuest?: () => void;
  onOpenPrivacy?: () => void;
  onOpenUserGuide?: () => void;
}

const FEATURES = [
  {
    icon: TrendingUp,
    accent: 'text-emerald-600 bg-emerald-50 border-emerald-100',
    titleMy: 'ဝင်ငွေ၊ ထွက်ငွေနှင့် အမြတ်အရှုံး မှတ်တမ်း',
    titleEn: 'Income, Expense & Cashflow Tracking',
    descMy: 'နေ့စဉ် ဝင်ငွေ/ထွက်ငွေများကို ကဏ္ဍအလိုက် မှတ်တမ်းတင်ပြီး လစဉ်/နှစ်စဉ် ခွဲခြမ်းစိတ်ဖြာမှု Charts များဖြင့် ကြည့်ရှုနိုင်ပါသည်။',
    descEn: 'Categorize daily income and expenses with interactive monthly analytics, recurring entries, and Myanmar currency formatting.',
  },
  {
    icon: Wallet,
    accent: 'text-sky-600 bg-sky-50 border-sky-100',
    titleMy: 'Wallet စီမံခန့်ခွဲမှုနှင့် ဘတ်ဂျက်',
    titleEn: 'Multi-Wallet, Budgets & Savings Goals',
    descMy: 'ငွေသား၊ ဘဏ်နှင့် Mobile Pay Wallet များအကြား ငွေလွှဲခြင်း၊ ဘတ်ဂျက်ကန့်သတ်ချက်နှင့် စုငွေပန်းတိုင်များ ထိန်းချုပ်နိုင်ပါသည်။',
    descEn: 'Manage cash, bank, and mobile wallets with balance reconciliation, category budgets, and savings pots.',
  },
  {
    icon: Handshake,
    accent: 'text-amber-600 bg-amber-50 border-amber-100',
    titleMy: 'အကြွေး (ပေးရန်/ရရန်) နှင့် ပြန်ဆပ်မှု',
    titleEn: 'Debt, Receivable & Repayment Ledger',
    descMy: 'ချေးငွေ၊ ရရန်ငွေနှင့် အရစ်ကျ ပြန်ဆပ်မှုများကို သတိပေးချက်များနှင့်တကွ တိကျစွာ ခြေရာခံနိုင်ပါသည်။',
    descEn: 'Track money owed or lent, partial repayments, due-date reminders, and clear counterparty summaries.',
  },
  {
    icon: Users,
    accent: 'text-indigo-600 bg-indigo-50 border-indigo-100',
    titleMy: 'မိသားစု/အဖွဲ့ Shared Ledgers',
    titleEn: 'Role-Based Shared Ledgers',
    descMy: 'မိသားစု သို့မဟုတ် လုပ်ငန်းငယ်များအတွက် Owner / Editor / Viewer အခွင့်အရေးများဖြင့် စာရင်းအုပ်စု မျှဝေအသုံးပြုနိုင်ပါသည်။',
    descEn: 'Collaborate on household, shop, or vehicle ledgers with granular owner, editor, and viewer permissions.',
  },
];

export const PublicLandingOverview: React.FC<PublicLandingOverviewProps> = ({
  lang,
  onContinueAsGuest,
  onOpenPrivacy,
  onOpenUserGuide,
}) => {
  return (
    <section
      aria-label="About NgweSarYin Application"
      className="space-y-5 text-slate-800"
    >
      {/* Hero Purpose Card (Always visible without login) */}
      <div className="bg-white rounded-3xl border border-slate-200/90 p-6 sm:p-7 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
            <span>NgweSarYin — Income, Expense &amp; Debt Manager</span>
          </span>
          <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 text-[11px] font-semibold">
            {pick('အကောင့်မလိုဘဲ Guest Mode ဖြင့် စမ်းသုံးနိုင်သည်', 'Free Offline Guest Mode Available', lang)}
          </span>
        </div>

        <div className="space-y-2.5">
          <h2 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight leading-snug">
            NgweSarYin (ငွေစာရင်း)
            <span className="block text-base sm:text-lg font-bold text-emerald-700 mt-1">
              {pick(
                'တစ်ဦးချင်းနှင့် အဖွဲ့လိုက် ဝင်ငွေ၊ ထွက်ငွေ၊ အကြွေးနှင့် ဘတ်ဂျက် စီမံခန့်ခွဲမှု စနစ်',
                'Personal & Shared Finance, Wallet, Budget, and Debt Bookkeeping Platform',
                lang,
              )}
            </span>
          </h2>

          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
            {pick(
              'NgweSarYin (ငွေစာရင်း) သည် တစ်ဦးချင်း၊ မိသားစုနှင့် အသေးစား လုပ်ငန်းများအတွက် နေ့စဉ် ဝင်ငွေ/ထွက်ငွေ မှတ်တမ်းတင်ခြင်း၊ Wallet လက်ကျန်စစ်ဆေးခြင်း၊ အကြွေး/ပြန်ဆပ်မှု ခြေရာခံခြင်းနှင့် လစဉ်ဘတ်ဂျက် စီမံခန့်ခွဲခြင်းတို့ကို လွယ်ကူစွာ ပြုလုပ်နိုင်ရန် ဖန်တီးထားသော ဘဏ္ဍာရေး စာရင်းကိုင် Web Application ဖြစ်ပါသည်။',
              'NgweSarYin is a personal and collaborative bookkeeping application built to help individuals, families, and small shops track daily income and expenses, reconcile cash and digital wallets, manage debts and repayments, monitor monthly budgets, and share ledgers securely across devices.',
              lang,
            )}
          </p>
        </div>

        {/* Public Quick Actions (No Login Required) */}
        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          {onContinueAsGuest && (
            <button
              type="button"
              onClick={onContinueAsGuest}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold transition-all cursor-pointer shadow-xs active:scale-98"
            >
              <span>{pick('Guest အဖြစ် ချက်ချင်းစမ်းသုံးမည်', 'Try Without Account (Guest Mode)', lang)}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}

          {onOpenUserGuide && (
            <button
              type="button"
              onClick={onOpenUserGuide}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200/80 text-slate-800 text-xs font-semibold transition-colors cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5 text-emerald-700" />
              <span>{pick('အသုံးပြုပုံ လမ်းညွှန်', 'User Guide & Features', lang)}</span>
            </button>
          )}

          <a
            href="#auth-panel"
            className="lg:hidden inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs font-bold"
          >
            <span>{pick('Sign In / Create Account ↓', 'Sign In / Create Account ↓', lang)}</span>
          </a>
        </div>
      </div>

      {/* Feature Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {FEATURES.map((feat) => {
          const Icon = feat.icon;
          return (
            <div
              key={feat.titleEn}
              className="bg-white rounded-2xl border border-slate-200/80 p-4 space-y-1.5 shadow-2xs"
            >
              <div className="flex items-center gap-2.5">
                <div className={`p-2 rounded-xl border shrink-0 ${feat.accent}`}>
                  <Icon className="w-4 h-4" />
                </div>
                <h3 className="text-xs sm:text-sm font-bold text-slate-900">
                  {lang === 'my' ? feat.titleMy : feat.titleEn}
                </h3>
              </div>
              <p className="text-[11px] sm:text-xs text-slate-600 leading-relaxed">
                {lang === 'my' ? feat.descMy : feat.descEn}
              </p>
            </div>
          );
        })}
      </div>

      {/* Google Sign-In Data Usage & Security Disclosure (OAuth Transparency) */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-5 space-y-3 shadow-2xs">
        <div className="flex items-center gap-2">
          <Cloud className="w-4 h-4 text-emerald-600 shrink-0" />
          <h3 className="text-xs sm:text-sm font-bold text-slate-900">
            {pick(
              'Google Sign-In နှင့် ဒေတာ လုံခြုံရေး အသုံးပြုမှု (Data Usage & Privacy)',
              'How NgweSarYin Uses Google Sign-In & Protects Your Data',
              lang,
            )}
          </h3>
        </div>

        <ul className="space-y-1.5 text-[11px] sm:text-xs text-slate-600">
          <li className="flex items-start gap-2">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
            <span>
              <strong>Google Sign-In (Optional):</strong>{' '}
              {pick(
                'သင် Cloud Sync အသုံးပြုရန် ရွေးချယ်မှသာ အခြေခံ Email နှင့် Profile Name ကို Account Identity အဖြစ် အသုံးပြုပါသည်။ Gmail, Google Drive, Calendar သို့မဟုတ် Contacts များကို လုံးဝ ဝင်ရောက်ကြည့်ရှုခြင်း မရှိပါ။',
                'Used strictly to verify your identity (basic email and profile) when you opt into cross-device cloud sync. NgweSarYin never accesses Gmail, Google Drive, Contacts, or Calendar.',
                lang,
              )}
            </span>
          </li>
          <li className="flex items-start gap-2">
            <Lock className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
            <span>
              <strong>Encryption &amp; Local Mode:</strong>{' '}
              {pick(
                'Guest Mode တွင် WebCrypto AES-256-GCM ဖြင့် စက်တွင်း၌သာ သိမ်းဆည်းပြီး Cloud Sync တွင် Firebase Security Rules နှင့် PostgreSQL Row-Level Security + AES-256-GCM တို့ဖြင့် သီးသန့်ကာကွယ်ထားပါသည်။',
                'Guest Mode stores encrypted data locally on-device (WebCrypto AES-256-GCM), while Cloud Sync enforces UID/tenant isolation across Firebase and PostgreSQL with 90-day recoverable account deletion.',
                lang,
              )}
            </span>
          </li>
        </ul>

        <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] font-semibold">
          <a
            href="/privacy"
            className="inline-flex items-center gap-1 text-emerald-700 hover:text-emerald-800 hover:underline"
          >
            <span>Privacy Policy (/privacy)</span>
            <ExternalLink className="w-3 h-3" />
          </a>
          <a
            href="/privacy#account-deletion-policy"
            className="text-slate-600 hover:text-emerald-700 hover:underline"
          >
            {pick('အကောင့်ဖျက်သိမ်းခြင်း မူဝါဒ (Account Deletion Policy)', 'Account Deletion Policy', lang)}
          </a>
          {onOpenPrivacy && (
            <button
              type="button"
              onClick={onOpenPrivacy}
              className="text-slate-600 hover:text-emerald-700 hover:underline cursor-pointer"
            >
              {pick('မူဝါဒအကျဉ်း ဖတ်ရန်', 'Quick Summary Modal', lang)}
            </button>
          )}
          <a
            href="https://t.me/ankhsam"
            target="_blank"
            rel="noopener noreferrer"
            className="text-slate-500 hover:text-emerald-700 hover:underline"
          >
            Support: @ankhsam
          </a>
        </div>
      </div>
    </section>
  );
};
