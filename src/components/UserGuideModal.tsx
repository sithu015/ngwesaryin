import React, { useEffect, useState } from 'react';
import { X, BookOpen, Search, Sparkles, CheckCircle2, Wallet, ArrowLeftRight, HandCoins, PieChart, Cloud, ShieldCheck, Lock, Smartphone, HelpCircle, Plus, RefreshCw, TrendingUp, FileSpreadsheet, Zap, Users, KeyRound, ShieldAlert, LogOut, UserPlus, Layers, Activity, Database, Crown, Tags, Car, Store, GraduationCap, MessageCircle, Settings } from 'lucide-react';
import { FortuneLogo, LogoStyle } from './FortuneLogo';
import { getOfficialAppUrl } from '../lib/appUrl';
import type { Lang } from '../utils/i18n';
import { pick, pickTpl } from '../utils/i18nText';

interface UserGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  lang: Lang;
  logoStyle?: LogoStyle;
  // [v7.5.60 G-N5] Optional — when provided, each topic that maps to
  // a real tab shows an "အခု သွားလုပ်မည် →" button to jump there.
  onNavigateTab?: (tab: string) => void;
}

export const UserGuideModal: React.FC<UserGuideModalProps> = ({
  isOpen,
  onClose,
  lang,
  logoStyle = 'pixiu',
  onNavigateTab,
}) => {
  const [activeTab, setActiveTab] = useState<string>('getting_started');
  const [searchQuery, setSearchQuery] = useState('');

  // [v7.5.60 G-N5] Which guide category jumps to which app tab.
  // Categories without a real destination (getting started, cloud /
  // PIN, data management, troubleshooting) get no button.
  // [v7.5.75] Budgets now has its own top-level tab ('budget').
  // [v7.5.77 GUIDE-REWRITE-7577] New guide categories jump to their tabs.
  const CATEGORY_TAB: Record<string, string> = {
    cashflow: 'transactions',
    debts: 'debts',
    wallets: 'wallets',
    shared_wallets: 'wallets',
    budgets: 'budget',
    plans: 'plans',
    settings: 'settings',
    categories: 'categories',
    vehicles: 'vehicles',
    shops: 'shops',
    education: 'education',
    feedback: 'feedback',
  };

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const categories = [
    {
      id: 'getting_started',
      icon: BookOpen,
      title: pick('စတင်အသုံးပြုပုံ', 'Getting Started', lang),
      desc: pick('Google Sign-In နှင့် Guest Mode သုံးစွဲပုံ', 'Google Auth & Guest Mode', lang),
    },
    {
      id: 'cashflow',
      icon: ArrowLeftRight,
      title: pick('ဝင်ငွေ/ထွက်ငွေ ရေးသွင်းခြင်း', 'Income & Expenses', lang),
      desc: pick('စာရင်းသစ် ထည့်ခြင်း၊ ပြင်ခြင်း၊ ဖျက်ခြင်း', 'Adding & managing cash flow', lang),
    },
    {
      id: 'debts',
      icon: HandCoins,
      title: pick('အကြွေးစာရင်း စီမံခန့်ခွဲမှု', 'Debt Management', lang),
      desc: pick('ရရန်/ပေးရန် အကြွေးနှင့် ဆပ်ငွေမှတ်တမ်း', 'Receivables, Payables & Repayments', lang),
    },
    {
      id: 'wallets',
      icon: Wallet,
      title: pick('ပိုက်ဆံအိတ်နှင့် ငွေလွှဲခြင်း', 'Wallets & Transfers', lang),
      desc: pick('KPay, WavePay, Cash သီးသန့်ခွဲခြင်း', 'Multi-wallets & internal transfers', lang),
    },
    {
      id: 'shared_wallets',
      icon: Users,
      title: pick('Shared Wallet & ခွင့်ပြုချက်များ', 'Shared Wallets & Permissions', lang),
      desc: pick('ပိုက်ဆံအိတ် မျှဝေခြင်းနှင့် လုပ်ပိုင်ခွင့် သတ်မှတ်ခြင်း', 'Sharing wallets & granular access control', lang),
    },
    {
      id: 'budgets',
      icon: PieChart,
      title: pick('ဘတ်ဂျက်၊ အစီရင်ခံစာ နှင့် ဈေးနှုန်း', 'Budget, Reports & Price Compare', lang),
      desc: pick('ဘတ်ဂျက် သတ်မှတ်ခြင်း၊ စာရင်းဇယားနှင့် ဈေးနှုန်း နှိုင်းယှဉ်ခြင်း', 'Budgets, monthly charts & price comparison', lang),
    },
    {
      id: 'plans',
      icon: Crown,
      title: pick('အစီအစဉ် & Premium', 'Plans & Premium', lang),
      desc: pick('Guest/Free ကန့်သတ်ချက်နှင့် Premium', 'Plan limits & Premium', lang),
    },
    {
      id: 'categories',
      icon: Tags,
      title: pick('ကဏ္ဍနှင့် ကဏ္ဍခွဲများ', 'Categories', lang),
      desc: pick('ကဏ္ဍ ထည့်ခြင်း၊ ပြင်ခြင်း၊ ဖျက်ခြင်း', 'Managing categories', lang),
    },
    {
      id: 'vehicles',
      icon: Car,
      title: pick('ယာဉ်စီမံခန့်ခွဲမှု', 'Vehicles', lang),
      desc: pick('ဆီစာရင်း၊ ထိန်းသိမ်းမှုနှင့် တာယာ', 'Fuel logs, maintenance & tyres', lang),
    },
    {
      id: 'shops',
      icon: Store,
      title: pick('ဆိုင်လိပ်စာ', 'Shops', lang),
      desc: pick('ဆိုင်များ ရှာဖွေခြင်းနှင့် သိမ်းခြင်း', 'Finding & saving shops', lang),
    },
    {
      id: 'education',
      icon: GraduationCap,
      title: pick('ပညာပေး', 'Learn', lang),
      desc: pick('ငွေကြေး ပညာပေး ဆောင်းပါးများ', 'Financial literacy articles', lang),
    },
    {
      id: 'feedback',
      icon: MessageCircle,
      title: pick('အကြံပြုချက်', 'Feedback', lang),
      desc: pick('အကြံပြုချက် ပေးပို့ခြင်းနှင့် အဆင့်သတ်မှတ်ခြင်း', 'Sending feedback & ratings', lang),
    },
    {
      id: 'settings',
      icon: Settings,
      title: pick('ဆက်တင်နှင့် စိတ်ကြိုက်ပြင်ဆင်မှု', 'Settings & Customization', lang),
      desc: pick('ဘာသာစကား၊ Theme၊ စာရင်းပြပုံနှင့် Backup', 'Language, Theme, Defaults & Backups', lang),
    },
    {
      id: 'cloud_security',
      icon: Cloud,
      title: pick('Cloud Sync & PIN Lock', 'Cloud Sync & Security', lang),
      desc: pick('အလိုအလျောက် သိမ်းခြင်းနှင့် PIN သော့', 'Auto sync, Excel export & PIN lock', lang),
    },
    {
      id: 'data_management',
      icon: Database,
      title: pick('ဒေတာ စီမံခန့်ခွဲမှု & သန့်ရှင်းရေး', 'Data Management & Reset', lang),
      desc: pick('စာရင်းဖျက်ခြင်း၊ Cloud စစ်ဆေးခြင်းနှင့် Backup သိမ်းဆည်းခြင်း', 'Cloud reconciliation, safe reset & backup restore', lang),
    },
    {
      id: 'troubleshooting',
      icon: ShieldAlert,
      title: pick('ချိတ်ဆက်မှု ပြဿနာများ ဖြေရှင်းနည်း', 'Troubleshooting & Network FAQs', lang),
      desc: pick('URL မှန်ကန်ရေးနှင့် Google Sign-in အမှားများ', 'App URL & sign-in connection issues', lang),
    },
  ];

  const guideTopics = [
    {
      categoryId: 'getting_started',
      title: pick('၁။ Google, Email, Passkey သို့မဟုတ် Guest Mode ရွေးချယ်ခြင်း', '1. Choosing Sign-In or Guest Mode', lang),
      icon: Sparkles,
      steps: lang === 'my' ? [
        'အက်ပလီကေးရှင်း စတင်ဖွင့်ချိန်တွင် Google, Email/Password, Passkey သို့မဟုတ် Guest Mode ကို ရွေးချယ်နိုင်ပါသည်။',
        'Google / Email / Passkey ဖြင့် ဝင်ထားပါက အင်တာနက်ရှိချိန်တွင် စာရင်းဒေတာများကို Cloud ပေါ်သို့ Sync လုပ်သိမ်းဆည်းပေးသဖြင့် စက်ပြောင်းသုံးသည့်အခါ ပြန်လည်ရယူနိုင်ပါသည်။',
        'Guest Mode: အကောင့်ဖွင့်ရန် မလိုဘဲ စက်ထဲ၌သာ အလွယ်တကူ စမ်းသုံးနိုင်ပါသည်။ Guest အဖြစ် သုံးထားသော စာရင်းများသည် စက်ထဲမှာသာ ရှိပြီး၊ နောက်မှ Google/Email အကောင့်ဖြင့် ဝင်လိုက်လျှင် အကောင့်အသစ်သို့ ပြောင်းသွားကာ Guest စာရင်းများ ထိုအကောင့်မှာ မပေါ်ပါ (Guest အဖြစ် ပြန်ဝင်လျှင် ပြန်မြင်ရပါမည်)။',
      ] : [
        'Choose between Google Sign-In, Email/Password, Passkey, or Guest Mode on launch.',
        'Signed-in Accounts: Entries save on-device immediately and sync to your cloud account when internet is available so you can restore on another device.',
        'Guest Mode: Try the app without an account — data stays on this device only, with limits (see the Plans & Premium section). Signing in later with Google/Email moves you to a new account; your guest records will not show there (sign out and continue as guest to see them again).',
      ],
    },
    {
      categoryId: 'getting_started',
      title: pick('၂။ ဖုန်း သို့မဟုတ် ကွန်ပျူတာထဲ App အဖြစ် ထည့်သွင်းခြင်း (PWA Install)', '2. Installing as App (PWA Installation)', lang),
      icon: Smartphone,
      steps: lang === 'my' ? [
        'Browser မလိုအပ်ဘဲ ဖုန်း HomeScreen သို့မဟုတ် Desktop တွင် သီးသန့် အက်ပလီကေးရှင်းအဖြစ် ထည့်သွင်း သုံးစွဲနိုင်ပါသည်။',
        'Mobile Sidebar အပေါ်ကတ်ဘေးရှိ "App သွင်းမည်" ခလုတ် (သို့မဟုတ် Settings -> အဆင့်မြင့် -> Install App) ကို နှိပ်ပါ။',
        'အင်တာနက် မရှိသည့် အချိန်များတွင်လည်း စာရင်းမှတ်ခြင်းနှင့် ကြည့်ရှုခြင်းများကို Offline သုံးနိုင်ပြီး Cloud Sync နှင့် ငွေလဲနှုန်း စသည့် ဝန်ဆောင်မှုများအတွက် အင်တာနက် လိုအပ်ပါသည်။',
      ] : [
        'Install NgweSarYin directly to your Phone or Computer home screen as a standalone PWA app.',
        'Tap "App သွင်းမည်" (Install) next to your account card in the Mobile Sidebar — or use Install App under Settings -> Advanced.',
        'Record logging and browsing work offline on cached data; Cloud Sync, sign-in, and currency rate updates require an internet connection.',
      ],
    },
    {
      categoryId: 'cashflow',
      title: pick('၁။ ဝင်ငွေ / ထွက်ငွေ စာရင်းသစ် ရေးသွင်းပုံ', '1. Recording Incomes & Expenses', lang),
      icon: Plus,
      steps: lang === 'my' ? [
        'အောက်ခြေ အလယ်က "+" ခလုတ်၊ Dashboard ပေါ်က "ဝင်ငွေ" / "ထွက်ငွေ" ခလုတ်၊ Desktop ဘေးဘားရှိ "+ မှတ်တမ်းသစ်" (သို့) စာရင်း စာမျက်နှာက "ထည့်မည်" ခလုတ်ကို နှိပ်ပါ။',
        'ဝင်ငွေ (Income) သို့မဟုတ် ထွက်ငွေ (Expense) အမျိုးအစားကို ရွေးပါ။',
        'ပမာဏ၊ အကြောင်းအရာ၊ ကဏ္ဍ (Category) နှင့် အသုံးပြုသည့် ပိုက်ဆံအိတ် (Wallet) တို့ကို ရွေးချယ်ပါ။',
        'လိုအပ်ပါက ရက်စွဲပြောင်းခြင်း၊ မှတ်စုရေးခြင်းနှင့် ကဏ္ဍခွဲများ (Subcategories) ကို ထည့်သွင်းနိုင်ပါသည်။',
      ] : [
        'Tap the green "+" button in the bottom bar, the "Income" / "Expense" buttons on Home, "+ New Record" in the Desktop rail, or "Add" on the Records page.',
        'Select Income or Expense transaction type.',
        'Enter amount, title, category, and target wallet.',
        'Optionally customize transaction date, subcategory, and detailed notes.',
      ],
    },
    {
      categoryId: 'cashflow',
      title: pick('၂။ စာရင်းများကို ရှာဖွေခြင်း၊ ပြင်ဆင်ခြင်းနှင့် ဖျက်ခြင်း', '2. Searching, Editing & Deleting Records', lang),
      icon: Search,
      steps: lang === 'my' ? [
        'အပေါ်ဘားရှိ "ရှာဖွေရန်" (⌘K) ခလုတ်ကို နှိပ်၍ အမည်၊ ပမာဏ၊ ရက်စွဲ သို့မဟုတ် မှတ်စုများဖြင့် စက္ကန့်ပိုင်းအတွင်း ရှာနိုင်ပါသည်။',
        'ဝင်ငွေ/ထွက်ငွေ စာရင်းဇယားတွင် သက်ဆိုင်ရာ စာရင်းကဒ်ပေါ်ရှိ ခဲတံပုံ (Edit) ခလုတ်ဖြင့် အချက်အလက်များကို ပြန်လည်ပြင်ဆင်နိုင်ပါသည်။',
        'အမှိုက်ပုံးပုံ (Delete) ခလုတ်ဖြင့် စာရင်းမှန်မှန် မှားမှား အလွယ်တကူ ဖျက်ပစ်နိုင်ပြီး ပိုက်ဆံအိတ် လက်ကျန်ငွေ အလိုအလျောက် ပြန်လည်ညှိပေးပါသည်။',
      ] : [
        'Use the top search bar (⌘K) to quickly query by keyword, category, note, or exact amount.',
        'Click the Edit (pencil) icon on any transaction card to modify details.',
        'Click Delete (trash) to remove transactions; wallet balances automatically recalculate.',
      ],
    },
    {
      categoryId: 'cashflow',
      title: pick('၃။ Shared Wallet အတွင်း သော့ခတ်ထားသော ခွင့်ပြုချက်များ (Permission Locks)', '3. Permission Locks in Shared Wallets', lang),
      icon: Lock,
      steps: lang === 'my' ? [
        'အခြားသူတစ်ဦး၏ Shared Wallet တွင် ပိုင်ရှင်မှ သင့်အတွက် ဝင်ငွေ သို့မဟုတ် ထွက်ငွေ ဆိုင်ရာ လုပ်ပိုင်ခွင့်များ ကန့်သတ်ထားပါက သော့ခတ် (Lock 🔒) သင်္ကေတဖြင့် ပေါ်နေမည်ဖြစ်ပါသည်။',
        'ခွင့်ပြုချက်မရှိသော လုပ်ဆောင်ချက်များ (ဥပမာ- ထွက်ငွေထည့်ခွင့်၊ ပြင်ဆင်ခွင့်၊ ဖျက်ခွင့်) ကို မတော်တဆ စာရင်းမမှားစေရန် စနစ်မှ အလိုအလျောက် ပိတ်ပင်ကာကွယ်ပေးထားပါသည်။',
        'လုပ်ပိုင်ခွင့်များ ပြောင်းလဲလိုပါက ထို Wallet ၏ မူရင်းပိုင်ရှင် (Owner) ထံ တောင်းဆိုနိုင်ပါသည်။',
      ] : [
        'If a wallet owner has restricted your permissions on a shared wallet, lock icons (🔒) and warnings will indicate unavailable actions.',
        'Actions without permission (such as adding, editing, or deleting expenses/incomes) are safely disabled by the system.',
        'To request permission adjustments, contact the owner of the shared wallet.',
      ],
    },
    {
      categoryId: 'debts',
      title: pick('၁။ ရရန်ရှိ / ပေးရန်ရှိ အကြွေးစာရင်း ရေးသွင်းပုံ', '1. Managing Receivables & Payables', lang),
      icon: HandCoins,
      steps: lang === 'my' ? [
        '"အကြွေးစာရင်း" Menu သို့ သွား၍ "ရရန်ရှိအကြွေး" (ငွေထုတ်ချေးထားခြင်း) သို့မဟုတ် "ပေးရန်ရှိအကြွေး" (ငွေချေးယူထားခြင်း) ထည့်သွင်းပါ။',
        'အကြွေးရှင်/အကြွေးယူသူ အမည်၊ ပမာဏ၊ တောင်းဆိုရမည့်/ဆပ်ရမည့် ရက်စွဲ (Due Date) နှင့် မှတ်စုတို့ကို သတ်မှတ်နိုင်သည်။',
        'ရက်လွန်နေသည့် အကြွေးများကို စနစ်မှ Red Alert သတိပေးချက်များဖြင့် ပေါ်လွင်စွာ ပြသပေးပါသည်။',
      ] : [
        'Navigate to the Debts tab and add "Receivable" (money owed to you) or "Payable" (money you owe).',
        'Set debtor/creditor name, amount, target due date, and an optional note.',
        'Overdue debts are highlighted with clear urgency badges.',
      ],
    },
    {
      categoryId: 'debts',
      title: pick('၂။ အကြွေး အပိုင်းလိုက် ဆပ်ခြင်း (Partial Repayment)', '2. Partial & Full Debt Repayments', lang),
      icon: CheckCircle2,
      steps: lang === 'my' ? [
        'အကြွေးကဒ်ပေါ်ရှိ "+ ငွေဆပ်မည်" (ရရန်ရှိအကြွေးဆိုလျှင် "+ ငွေပြန်လက်ခံမည်") ခလုတ်ကို နှိပ်ပါ။',
        'ပြန်ဆပ်သည့် ပမာဏနှင့် လက်ခံရရှိသည့်/ပေးချေသည့် ပိုက်ဆံအိတ် (Wallet) ကို ရွေးပါ။',
        'အကြွေးကျန် ပမာဏ အလိုအလျောက် လျော့နည်းသွားမည်ဖြစ်ပြီး ပိုက်ဆံအိတ်ထဲသို့ ငွေစာရင်း အလိုအလျောက် ဝင်/ထွက် သွားမည် ဖြစ်ပါသည်။',
      ] : [
        'Click "+ Make Payment" (or "+ Receive Payment" for a receivable) on any debt record.',
        'Enter partial or full repayment amount and select the destination wallet.',
        'Remaining balance updates automatically and generates a corresponding wallet transaction.',
      ],
    },
    {
      categoryId: 'wallets',
      title: pick('၁။ KBZPay, WavePay, Cash ပိုက်ဆံအိတ်များ ခွဲခြားခြင်း', '1. Managing Multiple Wallets & Accounts', lang),
      icon: Wallet,
      steps: lang === 'my' ? [
        '"ပိုက်ဆံအိတ်များ" Tab တွင် KBZPay, WavePay, AYA Bank, လက်ငင်းငွေစသဖြင့် မိမိ သုံးစွဲသော Account များကို စီမံနိုင်ပါသည်။',
        'ပိုက်ဆံအိတ် အသစ်များ ထပ်တိုးခြင်း၊ စတင်လက်ကျန်ငွေ (Initial Balance) သတ်မှတ်ခြင်းများကို ပြုလုပ်နိုင်သည်။',
        'ပိုက်ဆံအိတ် တစ်ခုချင်းစီ၏ ဝင်ငွေ၊ ထွက်ငွေနှင့် စုစုပေါင်း လက်ကျန်ငွေများကို သီးသန့် စစ်ဆေးနိုင်ပါသည်။',
      ] : [
        'Organize accounts across KBZPay, WavePay, Cash, Bank Accounts, and custom mobile wallets.',
        'Add new wallets and set initial opening balances.',
        'View separate transaction histories and real-time net balances per wallet.',
      ],
    },
    {
      categoryId: 'wallets',
      title: pick('၂။ ပိုက်ဆံအိတ် အချင်းချင်း ငွေလွှဲခြင်းနှင့် Balance Reconciliation', '2. Wallet Transfers & Balance Reconcile', lang),
      icon: RefreshCw,
      steps: lang === 'my' ? [
        'ပိုက်ဆံအိတ် အချင်းချင်း ငွေလွှဲပြောင်းပါက (ဥပမာ KBZPay မှ Cash ထုတ်ယူခြင်း) "ငွေလွှဲမည်" (Transfer) ကို သုံးပါ။',
        'အစစ်အမှန် ပိုက်ဆံအိတ်ထဲရှိ ငွေနှင့် အက်ပလီကေးရှင်း စာရင်း မကိုက်ညီပါက "Balance Reconcile" (ပြန်လည်ညှိနှိုင်းခြင်း) ကို နှိပ်၍ ငွေပမာဏ အမှန်ကို ပြန်ညှိနိုင်ပါသည်။',
      ] : [
        'Use "Transfer" between wallets (e.g. Cash withdrawal from KBZPay) without affecting overall income/expense totals.',
        'Use "Reconcile Balance" if real-world wallet funds differ from app logs to adjust balances seamlessly.',
      ],
    },
    {
      categoryId: 'wallets',
      title: pick('၃။ မိသားစု/မိတ်ဆွေများနှင့် အတူသုံးရန် Shared Wallet အဖြစ် ပြောင်းလဲခြင်း', '3. Transforming into Shared Wallets for Collaboration', lang),
      icon: Users,
      steps: lang === 'my' ? [
        'မိမိ ပိုင်ဆိုင်သော မည်သည့် ပိုက်ဆံအိတ်မဆို ကတ်ပေါ်ရှိ "UserPlus (+လူပုံ)" ခလုတ်ကို နှိပ်၍ အခြားသူ၏ Google Gmail ထည့်သွင်းကာ မျှဝေသုံးစွဲနိုင်ပါသည်။',
        'အသေးစိတ် လုပ်ဆောင်ပုံများနှင့် အခွင့်အရေး ကန့်သတ်ပုံများကို "Shared Wallet & ခွင့်ပြုချက်များ" ကဏ္ဍတွင် အပြည့်အစုံ ကြည့်ရှုနိုင်ပါသည်။',
      ] : [
        'Click the UserPlus (+Person) icon on any wallet card to invite partners via their Google Gmail address.',
        'See the dedicated "Shared Wallets & Permissions" tab for complete access control and deletion rules.',
      ],
    },
    {
      categoryId: 'wallets',
      title: pick('၄။ စုစုပေါင်းထဲ ရောပြမည် / မရောပါ (သီးသန့်) သတ်မှတ်ခြင်း', '4. Include in Net Totals vs Separate Isolated Wallets', lang),
      icon: Layers,
      steps: lang === 'my' ? [
        'Wallet တစ်ခုချင်းစီတွင် "စုစုပေါင်းထဲ ရောပြမည် (In Totals)" သို့မဟုတ် "စုစုပေါင်းထဲ မရောပါ (သီးသန့် - Separate)" ကို လွတ်လပ်စွာ သတ်မှတ်နိုင်ပါသည်။',
        'Wallet ကတ်ပေါ်ရှိ "📊 စုစုပေါင်းထဲ ရောမည်" သို့မဟုတ် "🚫 စုစုပေါင်းထဲ မရောပါ" Badge လေးကို တစ်ချက်နှိပ်ရုံဖြင့် အလွယ်တကူ ပြောင်းလဲနိုင်ပါသည်။',
        'သီးသန့်ခွဲထားသော Wallet များ၏ ငွေပမာဏကို ပင်မ Dashboard ရှိ စုစုပေါင်းထဲတွင် မရောနှောဘဲ သီးခြားခွဲထုတ် တွက်ချက်ပြသပေးပါသည်။',
        'ပိုက်ဆံအိတ်များ စာမျက်နှာထိပ်ရှိ "📊 စုစုပေါင်းထဲ ရောမည်" / "🚫 သီးသန့် မရောပါ" ခလုတ်များဖြင့် ရောထားသော အိတ်များ သို့မဟုတ် သီးသန့်အိတ်များကိုသာ ရွေးကြည့်နိုင်ပါသည်။',
      ] : [
        'Configure each wallet individually as "Include in Net Totals" or "Separate (Isolated from Net Balance)".',
        'Click directly on the "📊 In Totals" / "🚫 Separate" badge on any wallet card to quickly toggle its status.',
        'Balances of separate wallets are excluded from the main Dashboard Net Funds to avoid mixing private or specific budgets.',
        'Use the "📊 In Totals" / "🚫 Separate" filters at the top of the Wallets page to view only included or only separate wallets.',
      ],
    },
    {
      categoryId: 'shared_wallets',
      title: pick('၁။ Shared Wallet ဖန်တီးခြင်းနှင့် အဖွဲ့ဝင်များ ဖိတ်ခေါ်ခြင်း', '1. Creating Shared Wallets & Inviting Members', lang),
      icon: UserPlus,
      steps: lang === 'my' ? [
        'ပိုက်ဆံအိတ်များ (Wallets) စာမျက်နှာတွင် မိမိမျှဝေလိုသော Wallet ကတ်ပေါ်ရှိ "UserPlus (+လူပုံ)" ခလုတ်ကို နှိပ်ပါ။',
        'ဖိတ်ခေါ်လိုသော မိသားစုဝင်၊ မိတ်ဆွေ သို့မဟုတ် စီးပွားရေးလုပ်ဖော်ကိုင်ဖက်၏ Google အကောင့် Gmail လိပ်စာ (ဥပမာ- partner@gmail.com) ကို ရိုက်ထည့်၍ "ဖိတ်ခေါ်မည်" ကို နှိပ်ပါ။',
        'ဖိတ်ခေါ်ခံရသူသည် ၎င်း၏ Google အကောင့်ဖြင့် အက်ပ်အတွင်း Sign-In ဝင်ထားပါက ၎င်း၏ ပိုက်ဆံအိတ်စာရင်းတွင် ထို Shared Wallet ပေါ်လာမည်ဖြစ်ပါသည်။',
        'အွန်လိုင်း ချိတ်ဆက်ထားချိန်တွင် စာရင်းသွင်းမှုများနှင့် လက်ကျန်ငွေများသည် Cloud Sync စနစ်ဖြင့် အဖွဲ့ဝင်များထံ Update ဖြစ်ပေါ်ပါမည်။',
      ] : [
        'On the Wallets view, click the UserPlus (+Person) icon on any wallet card you wish to share.',
        'Enter the collaborator\'s Google Gmail address (e.g. partner@gmail.com) and click "Invite".',
        'When the collaborator signs into the app with that Google email, the shared wallet appears in their wallet list.',
        'Transactions and balance updates synchronize across signed-in devices via Google Cloud whenever online.',
      ],
    },
    {
      categoryId: 'shared_wallets',
      title: pick('၂။ အဖွဲ့ဝင်တစ်ဦးချင်းစီအလိုက် ခွင့်ပြုချက်များ သတ်မှတ်ခြင်း (Granular Permissions)', '2. Granular Permissions per Collaborator', lang),
      icon: KeyRound,
      steps: lang === 'my' ? [
        'Wallet ပိုင်ရှင် (Owner) သည် ဖိတ်ခေါ်ထားသော အီးမေးလ်တစ်ခုချင်းစီအတွက် လုပ်ပိုင်ခွင့် (၆) မျိုးကို စိတ်ကြိုက် On/Off သတ်မှတ်နိုင်ပါသည်:',
        '• ဝင်ငွေ (Income) ဆိုင်ရာ: အသစ်ထည့်ခွင့် (Add) ၊ ပြင်ဆင်ခွင့် (Edit) ၊ ဖျက်ခွင့် (Delete)',
        '• ထွက်ငွေ (Expense) ဆိုင်ရာ: အသစ်ထည့်ခွင့် (Add) ၊ ပြင်ဆင်ခွင့် (Edit) ၊ ဖျက်ခွင့် (Delete)',
        'လျင်မြန်စွာ ရွေးချယ်နိုင်ရန် "အပြည့်အဝခွင့်ပြု (Full Access)", "ထည့်ခွင့်သာ (Add Only)", "ဖတ်ရှုသာ (Read Only)" အသင့်သုံးခလုတ်များကိုလည်း အသုံးပြုနိုင်ပါသည်။',
        'ပိုင်ရှင်မှ ပိတ်ထားသော အခွင့်အရေးများအတွက် အဖွဲ့ဝင်၏ မျက်နှာပြင်တွင် သော့ခတ် (Lock 🔒) ပြထားပြီး ခွင့်ပြုချက်မရှိဘဲ စာရင်းသွင်းခြင်း/ပြင်ခြင်း/ဖျက်ခြင်းများကို စနစ်မှ တားမြစ်ထားပါသည်။',
      ] : [
        'The Wallet Owner can customize 6 distinct permissions independently for each collaborator:',
        '• Income permissions: Add, Edit, and Delete',
        '• Expense permissions: Add, Edit, and Delete',
        'Quick preset buttons are available: "Full Access", "Add Only", and "Read Only".',
        'Restricted actions display lock indicators (🔒) for collaborators, preventing unauthorized modifications.',
      ],
    },
    {
      categoryId: 'shared_wallets',
      title: pick('၃။ Shared Wallet ဖျက်ပိုင်ခွင့်နှင့် ထွက်ခွာခြင်း စည်းမျဉ်းများ (Deletion & Leaving Rules)', '3. Owner Deletion & Collaborator Leaving Rules', lang),
      icon: LogOut,
      steps: lang === 'my' ? [
        'မူရင်းပိုင်ရှင် (Owner) သာ ဖျက်ပိုင်ခွင့်ရှိခြင်း: ပိုင်ရှင်သာလျှင် မိမိ၏ Wallet ကတ်ပေါ်ရှိ အမှိုက်ပုံးပုံ (Delete Wallet) ခလုတ်ဖြင့် ထို Wallet အား အပြီးတိုင် ဖျက်ပိုင်ခွင့် ရှိပါသည်။',
        'ပိုင်ရှင်မှ ဖျက်လိုက်ပါက မျှဝေထားသော အဖွဲ့ဝင်အားလုံးထံမှလည်း ထို Wallet အလိုအလျောက် ပျက်သွားမည်ဖြစ်ပြီး၊ ထို Wallet တွင် ရှိခဲ့သော မှတ်တမ်းများကို ပိုင်ရှင်၏ အခြား Wallet သို့ လုံခြုံစွာ အလိုအလျောက် ပြောင်းရွှေ့ပေးပါသည်။',
        'ဖိတ်ခေါ်ခံရသူ (Collaborator) သည် Wallet ကို ဖျက်ခွင့်မရှိပါ: Share ခံထားရသူများအတွက် Wallet ဖျက်ခွင့် လုံးဝ မရှိစေရန် ပိတ်ပင်ထားပါသည်။',
        'Shared Wallet မှ ထွက်ခွာခြင်း (Leave Shared Wallet): ဖိတ်ခေါ်ခံရသူသည် ထို Wallet ကို မသုံးလိုတော့ပါက Wallet ကတ်ပေါ်ရှိ "Shared Wallet မှ ထွက်ခွာမည်" (အဝါရောင် LogOut သင်္ကေတ) ကို နှိပ်၍ မိမိအကောင့်ကို အဖွဲ့ဝင်စာရင်းမှ အလွယ်တကူ ဖယ်ရှားထွက်ခွာနိုင်ပါသည်။ ပိုင်ရှင်၏ မူရင်း Wallet မှာ မပျက်စီးဘဲ ဆက်လက်တည်ရှိနေမည်ဖြစ်ပါသည်။',
      ] : [
        'Only the Owner can delete the wallet: The owner has exclusive rights to delete the wallet via the Trash icon.',
        'When deleted by the owner, it is permanently removed for all collaborators as well, and remaining transactions are safely reassigned to the owner\'s other wallet.',
        'Collaborators CANNOT delete the wallet: Delete buttons are disabled and hidden for collaborators.',
        'Collaborators can Leave: Collaborators can click the amber "Leave Shared Wallet" (LogOut) icon to remove the wallet from their account only. The owner\'s original wallet remains intact.',
      ],
    },
    {
      categoryId: 'budgets',
      title: pick('၁။ လစဉ် ဘတ်ဂျက် ကန့်သတ်ချက်များ သတ်မှတ်ခြင်း', '1. Setting Monthly Category Budgets', lang),
      icon: PieChart,
      steps: lang === 'my' ? [
        '"ဘတ်ဂျက်" Tab တွင် ဘတ်ဂျက်အသစ် ဖန်တီး၍ ကဏ္ဍ တစ်ခုထက်ပို၍ ရွေးနိုင်သည် — ရွေးထားသော ကဏ္ဍအားလုံး၏ သုံးစွဲမှုကို ပေါင်း၍ ဘတ်ဂျက်တစ်ခုတည်းဖြင့် ထိန်းချုပ်ပါမည်။ ကဏ္ဍတစ်ခုသည် ဘတ်ဂျက်တစ်ခုတွင်သာ ပါဝင်နိုင်သည်။',
        'ဘတ်ဂျက်ကို ငွေပမာဏ အတိအကျ (သို့မဟုတ်) လဝင်ငွေ၏ ရာခိုင်နှုန်း အဖြစ် သတ်မှတ်နိုင်သည်။',
        'သုံးစွဲမှု ၈၀% ရောက်လျှင် "၈၀% ရောက်ရှိ" (Near Limit) သတိပေးချက် ပေါ်ပြီး၊ ၁၀၀% ကျော်လျှင် "ဘတ်ဂျက်ကျော်လွန်" (Over Budget) ဖြစ်သွားပါမည်။',
      ] : [
        'Open the "Budget" tab and create a budget — you can pick MORE than one category for a single budget; spending across all selected categories is controlled by that one budget. Each category can belong to only one budget.',
        'Set a budget as a fixed amount or as a percentage of monthly income.',
        'At 80% spent you will see a "Near Limit" warning; above 100% it becomes "Over Budget".',
      ],
    },
    {
      categoryId: 'budgets',
      title: pick('၂။ စုဆောင်းငွေ ပန်းတိုင်နှင့် စာရင်းဇယား သုံးသပ်ချက်များ', '2. Monthly Charts & Savings Target', lang),
      icon: TrendingUp,
      steps: lang === 'my' ? [
        'လစဉ် စုဆောင်းလိုသော ငွေပမာဏ (Monthly Savings Target) ကို သတ်မှတ်၍ ပြည့်မီမှု ရာခိုင်နှုန်းကို စောင့်ကြည့်နိုင်ပါသည်။',
        'လအလိုက် သုံးစွဲမှု နှိုင်းယှဉ်ချက် Bar Charts များနှင့် ကဏ္ဍအလိုက် ရာခိုင်နှုန်းခွဲခြားချက် ရောင်စုံ Pie Charts များကို "အစီရင်ခံစာ" (Reports) Tab တွင် ကြည့်ရှုနိုင်ပါသည်။',
      ] : [
        'Configure a monthly savings target amount and track progress percentages live on Dashboard.',
        'Explore monthly comparison charts and visual category breakdown pie charts in the "Reports" tab.',
      ],
    },
    {
      categoryId: 'budgets',
      title: pick('၃။ ငွေကြေးကျန်းမာမှု အဆင့် ၇ ဆင့် အရောင်စနစ် (Financial Health Index)', '3. 7-Tier Financial Health Score & Color Indicators', lang),
      icon: Activity,
      steps: lang === 'my' ? [
        'လစဉ် ဘတ်ဂျက် စာမျက်နှာတွင် မိမိ၏ ဝင်ငွေ၊ ထွက်ငွေနှင့် စုဆောင်းငွေ အချိုးအစားအပေါ် အခြေခံ၍ ငွေကြေးကျန်းမာမှု ရမှတ် (Score) ကို အဆင့် ၇ ဆင့်ဖြင့် အလိုအလျောက် သုံးသပ်ပြသပေးပါသည်။',
        '🌟 ခရမ်းရောင် (Purple Glow): စုဆောင်းငွေ ပန်းတိုင်ထက် အဆမတန် ကျော်လွန်အောင်မြင်နေချိန် (Super Surplus)',
        '🟢 အစိမ်းရောင် (Emerald): ၁၀၀% ပန်းတိုင်ပြည့်မီပြီး အလွန်ကောင်းမွန်သော အခြေအနေ (Optimal Health)',
        '🌿 စိမ်းဖျော့ရောင် (Light Green): ၈၀% – ၉၉% အခြေအနေတည်ငြိမ်ကောင်းမွန်ချိန် (Stable Health)',
        '🟡 အဝါရောင် (Amber/Yellow): ၆၀% – ၇၉% အသုံးစရိတ် သတိထားသင့်သော အခြေအနေ (Moderate)',
        '🟠 လိမ္မော်ရောင် (Orange): ၄၀% – ၅၉% သုံးစွဲမှု များပြားနေ၍ ချွေတာရန် လိုအပ်ချိန် (Warning Alert)',
        '🔴 အနီရောင် (Red): ၄၀% အောက် အသုံးစရိတ် အန္တရာယ်ရှိနေချိန် (Critical Alert)',
        '⬛🔴 အနက်နှင့် အနီရောင် (Dark Crimson/Black): အသုံးစရိတ်က ဝင်ငွေထက် ကျော်လွန်၍ အနှုတ်ပြနေချိန် (Severe Deficit Alert)',
        'ငွေကြေးကျန်းမာမှု ကတ် (Banner) ကို နှိပ်၍ အဆင့် ၇ ဆင့် ဇယားနှင့် ကျန်းမာရေးမြှင့်တင်ရန် အကြံပြုချက်များကို အပြည့်အစုံ ကြည့်ရှုနိုင်ပါသည်။ စာရင်း မရှိသေးလျှင် အဆင့်အစား မီးခိုးရောင် "ဒေတာ မရှိသေးပါ" အဖြစ် ပြသပါမည်။',
      ] : [
        'Budget & Analytics features an automated 7-tier financial health scoring algorithm based on your income, expense, and savings ratios.',
        '🌟 Purple Glow: Exceptional performance well beyond monthly savings target (Super Surplus).',
        '🟢 Emerald Green: 100% savings target achieved with prime health (Optimal Health).',
        '🌿 Light Green: 80% – 99% progress with resilient financial stability (Stable Health).',
        '🟡 Amber / Yellow: 60% – 79% performance, advisory check recommended (Moderate).',
        '🟠 Orange: 40% – 59% warning zone indicating elevated discretionary spending (Warning Alert).',
        '🔴 Red: Below 40% critical threshold requiring immediate budget cutbacks (Critical Alert).',
        '⬛🔴 Dark Crimson / Black: Spending exceeds income resulting in a cash deficit (Severe Deficit Alert).',
        'Tap the Financial Health banner/card to view the tier comparison chart and personalized financial tips. With no records yet it shows a grey "no data" state instead of a score.',
      ],
    },
    {
      categoryId: 'budgets',
      title: pick('၄။ ဈေးနှုန်း နှိုင်းယှဉ်ခြင်း (Compare Price)', '4. Compare Price', lang),
      icon: TrendingUp,
      steps: lang === 'my' ? [
        '"ဈေးနှုန်း နှိုင်းယှဉ်" (Compare Price) Tab တွင် ပစ္စည်းတစ်ခုချင်းစီ၏ ဈေးအနိမ့်ဆုံး ဆိုင်နှင့် ဈေးနှုန်း သမိုင်းကို ကြည့်နိုင်သည်။',
        'ပစ္စည်းအမည်ကို အမြဲ တစ်ပုံစံတည်း ရေးပါ — စာလုံးကွဲရင် ပစ္စည်းကွဲအဖြစ် မှတ်ပါတယ် (အရေအတွက်နဲ့ ယူနစ် ကွာတာတော့ စနစ်က သူ့အလိုလို ညှိပေးပါတယ်)။',
        'ဈေးနှုန်း နှိုင်းယှဉ်ခြင်းသည် Guest Mode တွင် သုံးလို့ မရပါ — Google/Email အကောင့်ဖြင့် ဝင်ရန် လိုအပ်ပါသည်။',
      ] : [
        'In the "Compare Price" tab, see the cheapest shop for each item and its price history.',
        'Always write an item name the same way — a different spelling is treated as a different item (quantities and units are normalized automatically).',
        'Compare Price is locked in Guest Mode — sign in with Google/Email to use it.',
      ],
    },
    {
      categoryId: 'plans',
      title: pick('၁။ အစီအစဉ် ကန့်သတ်ချက်များ (Guest / Free / Premium)', '1. Plan Limits (Guest / Free / Premium)', lang),
      icon: ShieldCheck,
      steps: lang === 'my' ? [
        'Guest: တစ်လ စာရင်း ၁၅ ခု အထိသာ ရေးသွင်းနိုင်သည်။ အကြွေးစာရင်း၊ ဘတ်ဂျက်၊ စုဆောင်းငွေ၊ Export တို့ကို သုံးလို့ မရပါ။ ပိုက်ဆံအိတ် ၁ ခုသာ ထားနိုင်သည်။',
        'Free (Google/Email အကောင့်ဖြင့် ဝင်ထားသူ): တစ်လ စာရင်း ၁၅၀ အထိ ရေးသွင်းနိုင်သည်။ အကြွေး ၅ ခု၊ ပိုက်ဆံအိတ် ၂ ခု၊ ဘတ်ဂျက် ကဏ္ဍ ၅ ခု အထိ ရသည်။ Export (Excel/JSON) မရပါ။',
        'စာရင်း ကန့်သတ်ချက်သည် ပြက္ခဒိန် တစ်လချင်း ဖြစ်ပြီး လ၏ ၁ ရက်နေ့တွင် ပြန်စပါသည်။',
        'Premium: ကန့်သတ်ချက် မရှိပါ — စာရင်းအကန့်အသတ်မရှိ၊ Export ရသည်၊ ကိုယ်ပိုင် ကဏ္ဍ ထည့်နိုင်သည်။',
      ] : [
        'Guest: up to 15 transactions per month. No debts, budgets, savings, or export. 1 wallet only.',
        'Free (signed in with Google/Email): up to 150 transactions per month, 5 debts, 2 wallets, 5 budget categories. No export (Excel/JSON).',
        'The transaction limit counts per calendar month and resets on the 1st.',
        'Premium: no limits — unlimited transactions, export, and custom categories.',
      ],
    },
    {
      categoryId: 'plans',
      title: pick('၂။ Premium ဝယ်ယူနည်း (ဈေးနှုန်းနှင့် Activation Code)', '2. Getting Premium (Prices & Activation Code)', lang),
      icon: Crown,
      steps: lang === 'my' ? [
        '"Premium ဈေးနှုန်း" (Plans) စာမျက်နှာတွင် Premium ဈေးနှုန်းများကို ကြည့်နိုင်သည် — ၁ လ ၂,၀၀၀ ကျပ်၊ ၁၂ လ ၂၀,၀၀၀ ကျပ်။',
        'အကောင့်ဖွင့်ပြီး ရက် ၃၀ အတွင်းဆိုလျှင် ၃ လ အခမဲ့ Premium Trial ကို ရယူနိုင်ပါသည်။',
        'KBZPay/WavePay ဖြင့် ငွေပေးချေပြီး Admin ထံမှ ရသော Activation Code ကို ထည့်သွင်းကာ Premium ဖွင့်နိုင်ပါသည်။',
      ] : [
        'See Premium prices on the "Plans" page — 2,000 MMK for 1 month, 20,000 MMK for 12 months.',
        'Within 30 days of creating your account you can claim a 3-month free Premium trial.',
        'Or pay with KBZPay/WavePay and enter the Activation Code you receive from Admin to unlock Premium.',
      ],
    },
    {
      categoryId: 'categories',
      title: pick('၁။ ကဏ္ဍနှင့် ကဏ္ဍခွဲများ စီမံခန့်ခွဲခြင်း', '1. Managing Categories & Subcategories', lang),
      icon: Tags,
      steps: lang === 'my' ? [
        'Sidebar ရှိ "ကဏ္ဍနှင့် ကဏ္ဍခွဲများ" တွင် ဝင်ငွေ/ထွက်ငွေ ကဏ္ဍများနှင့် ကဏ္ဍခွဲများကို ကြည့်ရှုနိုင်သည်။',
        'ကဏ္ဍအသစ် ထည့်ခြင်း၊ အမည်ပြောင်းခြင်း၊ ဖျက်ခြင်း တို့ကို ပြုလုပ်နိုင်သည် — ကိုယ်ပိုင် ကဏ္ဍ (Custom Category) အသစ် ထပ်တိုးခြင်းသည် Premium အတွက်သာ ဖြစ်ပါသည်။',
        'စာရင်း ရေးသွင်းချိန်တွင် ကဏ္ဍနှင့် ကဏ္ဍခွဲကို ရွေးချယ်ပေးရမည် — အစီရင်ခံစာနှင့် ဘတ်ဂျက်တို့သည် ကဏ္ဍအပေါ် အခြေခံ၍ တွက်ချက်ပါသည်။',
      ] : [
        'Open "Categories & Subcategories" in the Sidebar to see all income/expense categories and subcategories.',
        'Add, rename, or delete categories — adding your own custom categories is Premium-only.',
        'Pick a category and subcategory when recording a transaction — reports and budgets are calculated by category.',
      ],
    },
    {
      categoryId: 'vehicles',
      title: pick('၁။ ယာဉ်၊ ဆီစာရင်းနှင့် ထိန်းသိမ်းမှု', '1. Vehicles, Fuel Logs & Maintenance', lang),
      icon: Car,
      steps: lang === 'my' ? [
        'Sidebar ရှိ "ယာဉ်စီမံခန့်ခွဲမှု" တွင် မိမိ၏ ယာဉ် (ကား/ဆိုင်ကယ်) များကို ထည့်သွင်းနိုင်သည် — Guest/Free အကောင့်တွင် ၁ စီးသာ ရသည်။',
        '"ဆီဖြည့်မည်" ဖြင့် ဆီဖြည့်တိုင်း ရက်စွဲ၊ ဆီပမာဏ၊ ဈေးနှုန်းနှင့် ကီလိုမီတာ မှတ်နိုင်ပြီး ဆီစားနှုန်းနှင့် ဆီဈေး ပြောင်းလဲမှုကို ဂရပ်ဖြင့် ကြည့်နိုင်သည်။',
        'ထိန်းသိမ်းမှု မှတ်တမ်းများ (ဥပမာ အင်ဂျင်ဝိုင် လဲခြင်း) နှင့် တာယာ လေပေါင်ကိုလည်း မှတ်နိုင်သည်။',
      ] : [
        'Add your vehicles (car/motorbike) under "Vehicle Management" in the Sidebar — Guest/Free accounts get 1 vehicle.',
        'Log every fuel fill-up with date, amount, price, and odometer to track fuel consumption and price trends on a chart.',
        'Record maintenance (e.g. engine oil changes) and tyre pressure too.',
      ],
    },
    {
      categoryId: 'shops',
      title: pick('၁။ ဆိုင်လိပ်စာ ရှာဖွေခြင်းနှင့် သိမ်းဆည်းခြင်း', '1. Finding & Saving Shops', lang),
      icon: Store,
      steps: lang === 'my' ? [
        'အောက်ခြေ bar ရှိ "ဆိုင်လိပ်စာ" တွင် ဆိုင်အမည်၊ ဖုန်း၊ KPay၊ မြို့နယ် တို့ဖြင့် ဆိုင်များကို ရှာဖွေနိုင်သည်။',
        'မိမိ အသုံးပြုသော ဆိုင်ကို "+ ဆိုင်အသစ် ထည့်သွင်းမည်" ဖြင့် ကိုယ်ပိုင် ဆိုင်လိပ်စာအဖြစ် သိမ်းထားနိုင်သည် — ကိုယ်ပိုင်ဆိုင် သိမ်းဆည်းခြင်းသည် Premium အတွက်သာ ဖြစ်ပါသည်။',
        'ဆိုင်အချက်အလက် အသစ် ထည့်သွင်းပေးခြင်းဖြင့် အခြားသူများလည်း ထိုဆိုင်ကို ရှာတွေ့နိုင်ပါသည်။',
      ] : [
        'Find shops by name, phone, KPay, or township in "Shops & Addresses" in the bottom bar.',
        'Save a shop you use with "+ Add Shop" as your own shop contact — saving personal shops is Premium-only.',
        'You can also submit a new shop so other users can find it.',
      ],
    },
    {
      categoryId: 'education',
      title: pick('၁။ ပညာပေး ဆောင်းပါးများ ဖတ်ရှုခြင်း', '1. Reading Financial Literacy Articles', lang),
      icon: GraduationCap,
      steps: lang === 'my' ? [
        'Desktop ဘေးဘား (သို့) Mobile မီနူးမှ "ပညာပေး" ကို ဖွင့်လျှင် ငွေကြေး ပညာပေး ဆောင်းပါးများကို ဖတ်နိုင်သည်။',
        'ဆောင်းပါးများကို အမျိုးအစားအလိုက် ရွေးဖတ်နိုင်ပြီး၊ ရှာဖွေနိုင်ကာ၊ ကြိုက်သော ဆောင်းပါးကို Bookmark သိမ်းထားနိုင်သည်။',
        'ဆောင်းပါးတိုင်းတွင် အဓိက မှတ်သားဖွယ်ရာများ (Key Takeaways) ပါဝင်သည်။',
      ] : [
        'Open "Learn" from the Desktop navigation rail or Mobile menu to read financial literacy articles.',
        'Browse by category, search articles, and bookmark the ones you like.',
        'Every article ends with key takeaways.',
      ],
    },
    {
      categoryId: 'feedback',
      title: pick('၁။ အကြံပြုချက် ပေးပို့ခြင်း', '1. Sending Feedback', lang),
      icon: MessageCircle,
      steps: lang === 'my' ? [
        'Desktop ဘေးဘား (သို့) Mobile မီနူးမှ "အကြံပြုချက်" ကို ဖွင့်လျှင် အက်ပ်အပေါ် အကြံပြုချက် ပေးနိုင်သည်။',
        'ကြယ် (Star) ၁–၅ လုံးဖြင့် အဆင့်သတ်မှတ်ပြီး၊ အမျိုးအစားရွေးကာ၊ စာဖြင့် အကြံပြုချက် ရေးပို့နိုင်သည်။',
        'ပေးပို့ပြီးသော အကြံပြုချက်များနှင့် Admin ၏ အကြောင်းပြန်ချက်များကို ထိုစာမျက်နှာတွင် ပြန်ကြည့်နိုင်သည်။',
      ] : [
        'Open "Feedback" from the Desktop navigation rail or Mobile menu to share feedback about the app.',
        'Rate with 1–5 stars, pick a category, and write your feedback.',
        'You can review your submitted feedback and Admin replies on the same page.',
      ],
    },
    {
      categoryId: 'settings',
      title: pick('၁။ ဆက်တင် ၄ မျိုး ခွဲခြားစီမံခြင်း (Settings Hub)', '1. Organized 4-Tab Settings Hub', lang),
      icon: Settings,
      steps: lang === 'my' ? [
        'အထွေထွေ (General): စက်ဘာသာစကား Auto/Manual ပြောင်းခြင်း၊ နေ့စဉ် သတိပေးချက်နှင့် PIN လုံခြုံရေးများ ထားရှိပါသည်။',
        'စိတ်ကြိုက် (Customize): Light/Dark Mode၊ စတင်ဖွင့်မည့် စာမျက်နှာ၊ Quick Entry ပုံသေအမျိုးအစား၊ Lucky Logo နှင့် Vehicles/Shops module ဖွင့်/ပိတ်တို့ ပါဝင်သည်။',
        'ချိန်ညှိမှု (Configuration) & အဆင့်မြင့် (Advanced): သိန်း/ကျပ် ပြသပုံ (Lakh/Kyat)၊ နေ့စဉ်သုံးစွဲမှု ကန့်သတ်ချက်၊ Sync Health၊ Backup Export/Import နှင့် Tour ပြန်ကြည့်ခြင်းတို့ ပါဝင်သည်။',
      ] : [
        'General: Manage device auto-detected or manual language, daily reminders, and PIN shortcuts.',
        'Customize: Switch Light/Dark mode, choose default start screen & entry type, toggle Lucky Logo, and enable/hide Vehicles or Shops.',
        'Configuration & Advanced: Configure Lakh/Kyat display, daily spending limit, Sync Health, Backup Export/Import, and Replay Starter Tour.',
      ],
    },
    {
      categoryId: 'cloud_security',
      title: pick('၁။ Cloud Auto Sync နှင့် CSV / Excel / PDF Export', '1. Cloud Sync & Export Options', lang),
      icon: FileSpreadsheet,
      steps: lang === 'my' ? [
        'Google, Email သို့မဟုတ် Passkey ဖြင့် ဝင်ထားသူများ၏ စာရင်းများသည် အင်တာနက် ရှိချိန်တွင် Cloud ပေါ်သို့ အလိုအလျောက် Sync လုပ်သိမ်းဆည်းပေးပါသည်။',
        '"ဒေတာ စီမံခန့်ခွဲမှု" (Data Management / Settings -> Advanced) ထဲရှိ CSV / Excel Export (Excel / CSV ထုတ်ယူမည်) ခလုတ်ဖြင့် စာရင်းများကို CSV သို့မဟုတ် .xlsx Excel ဖိုင်အဖြစ် ထုတ်ယူနိုင်သည် — Premium အသုံးပြုသူများသာ ရပါသည်။',
        '"အစီရင်ခံစာ" (Reports) စာမျက်နှာတွင် လစဉ် စာရင်းရှင်းတမ်း PDF ထုတ်ယူနိုင်ပြီး "ဒေတာ စီမံခန့်ခွဲမှု" ထဲတွင် "JSON Backup သိမ်းမည်" (Premium အသုံးပြုသူများသာ) ပြုလုပ်နိုင်ပါသည်။',
      ] : [
        'Data saves locally first and auto-syncs in the background when signed in and connected to the internet.',
        'Export all transactions to CSV or real Excel (.xlsx) using "Export CSV" / "Export Excel (.xlsx)" inside Data Management (accessible via Settings -> Advanced or Sidebar) — Premium only.',
        'Monthly summary PDF statements can be generated in Reports, and full JSON Backup exports are inside Data Management (Premium only).',
      ],
    },
    {
      categoryId: 'cloud_security',
      title: pick('၂။ PIN Lock ခေတ်မီ ဂဏန်း ၄ လုံး လုံခြုံရေး သော့', '2. App Launch 4-Digit PIN Lock & Privacy Curtain', lang),
      icon: Lock,
      steps: lang === 'my' ? [
        'အက်ပလီကေးရှင်း စဖွင့်ချိန်တွင် သူတစ်ပါး မမြင်ရစေရန် ၄-လုံးပါ PIN Code သော့ ခတ်ထားနိုင်ပါသည်။',
        'အကောင့် (Account) စာမျက်နှာ သို့မဟုတ် Settings -> အထွေထွေ ထဲရှိ "လျှို့ဝှက်နံပါတ် ဖွင့်မည်" (App PIN Lock) တွင် အချိန်မရွေး ဖွင့်/ပိတ်/ပြောင်းလဲနိုင်ပါသည်။',
        'PIN Lock ဖွင့်ထားပါက App ပြောင်းထွက်ချိန်တွင် Privacy Curtain ဖုံးအုပ်ပေးပြီး ၂ မိနစ်ကျော်ကြာပါက အလိုအလျောက် Lock ချပေးပါသည် — ချက်ချင်း Lock ချလိုပါက အပေါ်ဘား သို့မဟုတ် Sidebar ရှိ သော့ပုံခလုတ် ("အက်ပ်ကို လော့ခ်ချမည်") ကို နှိပ်နိုင်ပါသည်။',
      ] : [
        'Protect app privacy with a 4-digit PIN lock on app startup.',
        'Enable, update, or disable the PIN in Account or Settings -> General under "App PIN Lock".',
        'With PIN enabled, switching away places a Privacy Curtain over the screen and locks automatically after 2 minutes away; tap the Lock icon in the top bar or Sidebar ("Lock App") to lock immediately.',
      ],
    },
    {
      categoryId: 'cloud_security',
      title: pick('၃။ VPN ဖွင့်ထားချိန် လိုင်းမငြိမ်ပါက အဆင်ပြေစွာ သုံးစွဲနည်း', '3. Using App Smoothly with VPN Active', lang),
      icon: ShieldCheck,
      steps: lang === 'my' ? [
        'ငွေစာရင်း အက်ပ်သည် Local-First Offline-First စနစ်ဖြင့် တည်ဆောက်ထားသဖြင့် VPN ဖွင့်ထားချိန် သို့မဟုတ် အင်တာနက် လိုင်းကျနေချိန်တွင်လည်း ဒေတာများ လုံးဝ မပျောက်ပျက်ပါ။',
        'VPN လိုင်းမငြိမ်ပါက စက်ထဲ၌ Instant Auto-Save စနစ်ဖြင့် ချက်ချင်း သိမ်းထားမည်ဖြစ်ပြီး VPN လိုင်းပြန်ကောင်းချိန်မှ Cloud သို့ နောက်ကွယ်မှ အလိုအလျောက် Sync ပြုလုပ်ပေးပါသည်။',
        'VPN ပိတ်/ဖွင့် ပြုလုပ်ပါက သို့မဟုတ် လိုင်းမငြိမ်ပါက Sidebar ထဲက "🔄 ကိုယ်တိုင် Cloud Sync ပြုလုပ်မည်" ကို နှိပ်၍ အချိန်မရွေး ပြန်လည် ချိတ်ဆက်နိုင်ပါသည်။',
      ] : [
        'NgweSarYin uses Local-First Offline architecture, ensuring zero data loss even if your VPN drops or fluctuates.',
        'When your VPN is slow, entries save instantly to local storage first, then sync to Cloud automatically when connected.',
        'If switching VPN servers, tap "🔄 Force Manual Cloud Sync" in the Sidebar anytime to refresh sync status.',
      ],
    },
    {
      categoryId: 'data_management',
      title: pick('၁။ Cloud Reconciliation စနစ် (ဖျက်ထားသော စာရင်းများ ပြန်မပေါ်လာစေခြင်း)', '1. Cloud Reconciliation & Permanent Deletion', lang),
      icon: RefreshCw,
      steps: lang === 'my' ? [
        'NgweSarYin ၏ Cloud Sync စနစ်သည် "Reconcile-and-Purge" နည်းပညာကို အသုံးပြုထားသဖြင့် ဖျက်ပစ်လိုက်သော စာရင်းများ၊ အကြွေးမှတ်တမ်းများနှင့် Wallet အဟောင်းများ Cloud မှ ပြန်လည် ပေါ်လာခြင်း မရှိစေရန် အလိုအလျောက် သန့်စင်ပေးပါသည်။',
        'ငွေစာရင်း သို့မဟုတ် အကြွေးစာရင်းတစ်ခုခုကို ဖျက်လိုက်သည့်အခါ သင့်ဖုန်း/စက်တွင်းမှ ချက်ချင်း ဖယ်ရှားပေးပြီး အွန်လိုင်းရှိချိန်တွင် Firestore Cloud မှပါ Sync ဖျက်သိမ်းပေးပါသည်။',
        'အခြား စက် သို့မဟုတ် Browser တစ်ခုခုမှ အကောင့်ပြန်ဖွင့်ချိန်တွင်လည်း Cloud နှင့် Sync ပြီးသားဖြစ်ပါက ဖျက်ပြီးသား စာရင်းဟောင်းများ ပြန်လည် မပေါ်လာစေရန် ထိန်းသိမ်းပေးပါသည်။',
      ] : [
        'NgweSarYin incorporates a "Reconcile-and-Purge" synchronization engine so deleted entries or old wallets stay deleted across sync.',
        'Whenever a transaction, debt, or wallet is deleted, it clears locally right away and deletes the corresponding Firestore document when online.',
        'Once synced, signing in on another device reflects the cleaned, reconciled dataset without old records reappearing.',
      ],
    },
    {
      categoryId: 'data_management',
      title: pick('၂။ ဒေတာအားလုံး ရှင်းလင်းဖျက်သိမ်းခြင်း (Danger Zone Reset)', '2. Complete Data Reset (Danger Zone)', lang),
      icon: Database,
      steps: lang === 'my' ? [
        'စမ်းသပ်ထားသော စာရင်းမှတ်တမ်းအားလုံးကို ရှင်းလင်းပြီး စာရင်းအသစ် စတင်လိုပါက Sidebar ရှိ "ဒေတာ စီမံခန့်ခွဲမှု" (Data Management) သို့ သွားပါ။',
        '"ဒေတာအားလုံး ဖျက်မည် (Clear All Data)" ခလုတ်ကို နှိပ်ပါက စက်တွင်းရှိ စာရင်းများအပြင် Google Cloud ပေါ်ရှိ Transactions, Debts, Custom Wallets, Budgets စာရင်းများကိုပါ အပြီးတိုင် သန့်ရှင်းပေးပါမည်။',
        'သန့်ရှင်းရေး ပြီးဆုံးပါက မူလ အခြေခံ "ငွေသား (Cash)" ပိုက်ဆံအိတ်တစ်ခုသာ ကျန်ရှိစေမည်ဖြစ်ပြီး လက်ကျန်ငွေ 0 ဖြင့် စိတ်သန့်သန့် အသစ်ပြန်လည် စတင်နိုင်ပါသည်။',
      ] : [
        'To reset your entire dataset and begin anew, navigate to "Data Management" in the sidebar.',
        'Clicking "Clear All Data" completely cleans both local device memory and remote Firestore cloud collections (transactions, debts, custom wallets, budgets).',
        'Leaves only a clean default "Cash" wallet with 0 balance for a pristine fresh start.',
      ],
    },
    {
      categoryId: 'data_management',
      title: pick('၃။ JSON Backup ဖိုင် ထုတ်ယူခြင်းနှင့် ပြန်လည်သွင်းခြင်း', '3. JSON Backup Export & Restore', lang),
      icon: FileSpreadsheet,
      steps: lang === 'my' ? [
        '"ဒေတာ စီမံခန့်ခွဲမှု" ကဏ္ဍတွင် "JSON Backup သိမ်းမည်" (Export Backup) ကို နှိပ်၍ မိမိ၏ စာရင်းဒေတာအားလုံးကို ဖိုင်အဖြစ် ကွန်ပျူတာ သို့မဟုတ် ဖုန်းထဲသို့ ဒေါင်းလုဒ်ဆွဲထားနိုင်ပါသည်။',
        'နောင်တစ်ချိန်တွင် ထိုဒေတာများကို ပြန်လည်အသုံးပြုလိုပါက "JSON Backup ထည့်မည်" (Import Backup) ကို နှိပ်ပြီး ယခင်သိမ်းထားသော .json ဖိုင်ကို ရွေးချယ်ပေးရုံဖြင့် စာရင်းအားလုံး ချက်ချင်း ပြန်လည်ရောက်ရှိလာမည် ဖြစ်ပါသည်။',
        'JSON Backup ထုတ်ယူခြင်းသည် Premium အသုံးပြုသူများအတွက်သာ ဖြစ်ပါသည် — Free/Guest အကောင့်ဖြင့် နှိပ်လျှင် "Export သည် Premium အဆင့်အတွက်သာ" ဟု ပြပါမည်။ (ဒေတာအားလုံး ဖျက်ခင် အလိုအလျောက် Backup ဆွဲပေးတာကတော့ အကောင့်တိုင်း ရပါသည်။)',
      ] : [
        'Click "Export Backup" in Data Management to download your complete financial records into a local JSON file.',
        'To restore on any device, click "Import Backup" and select your previously saved .json file to recover all records seamlessly.',
        'JSON Backup export is Premium-only — Free/Guest accounts will see an "Export is available on Premium only" message. (The automatic backup made right before a full data reset is not gated — every account gets it.)',
      ],
    },
    {
      categoryId: 'troubleshooting',
      title: pick('၁။ "ngwesaryin.ai.studio" DNS / Hostname Error ဖြစ်နေပါက', '1. "ngwesaryin.ai.studio" DNS / Hostname Error', lang),
      icon: ShieldAlert,
      steps: lang === 'my' ? [
        'ngwesaryin.ai.studio ဟူသော Domain မှာ အမှန်တကယ် မရှိသော အမည်ဖြစ်သဖြင့် Browser တွင် ရိုက်ထည့်ပါက DNS_PROBE_FINISHED_NXDOMAIN ဟု ပြသပါမည်။',
        `မှန်ကန်သော အက်ပ်လင့်ခ်မှာ ${getOfficialAppUrl()} သာ ဖြစ်ပါသည် — ဤ URL အပြည့်အစုံကိုသာ အသုံးပြုပါ။`,
        'အက်ပ်ကို သူငယ်ချင်း၊ မိသားစုထံ မျှဝေလိုပါက အပေါ်ရှိ "မျှဝေရန် (Share)" ခလုတ် သို့မဟုတ် Sidebar ရှိ "အက်ပ်လင့်ခ်နှင့် မျှဝေရန် လမ်းညွှန်" မှတစ်ဆင့် တိုက်ရိုက် Copy ကူး၍ ပေးပို့နိုင်ပါသည်။',
      ] : [
        '"ngwesaryin.ai.studio" is an invalid domain and will return DNS NXDOMAIN error.',
        `The only official app link is ${getOfficialAppUrl()} — always use that full URL.`,
        'Use the "Share App" button in the Navbar or Sidebar to copy the genuine web link directly.',
      ],
    },
    {
      categoryId: 'troubleshooting',
      title: pick('၂။ Google Sign-in Pop-up တွင် "Connection Refused" ဖြစ်နေပါက', '2. Google Sign-in "Connection Refused" Error', lang),
      icon: RefreshCw,
      steps: lang === 'my' ? [
        'မြန်မာနိုင်ငံရှိ အင်တာနက် အော်ပရေတာတချို့ (MPT, Atom, Ooredoo, Wi-Fi) သည် Google Firebase Auth Domain (firebaseapp.com) အား ချိတ်ဆက်ခွင့် ပိတ်ပင်ထားတတ်ပါသည်။',
        'ဖြေရှင်းနည်း ၁: Now VPN (သို့မဟုတ်) အဆင်ပြေရာ VPN တစ်ခုခုကို ဖွင့်ပြီးမှ "Google အကောင့်ဖြင့် ဝင်မည်" ကို ပြန်နှိပ်ပါ။',
        'ဖြေရှင်းနည်း ၂ (VPN မလိုသောနည်း): Login မျက်နှာပြင်တွင် "Email & Password" ကို ရွေးချယ်ပြီး မိမိ၏ Email ဖြင့် အကောင့်သစ်ဖွင့်ကာ ချက်ချင်း ဝင်ရောက် အသုံးပြုနိုင်ပါသည်။',
        'ဖြေရှင်းနည်း ၃: Browser Pop-up Blocker ပိတ်ထားကြောင်း စစ်ဆေးပါ (သို့) Passkey စနစ်ကို Account ထဲတွင် ချိတ်ဆက်ပြီး Pop-up မလိုဘဲ အမြန်ဝင်ရောက်နိုင်ပါသည်။',
      ] : [
        'Myanmar telecom networks frequently block Google auth/Firebase servers, resulting in ERR_CONNECTION_REFUSED.',
        'Solution 1: Turn on Now VPN or your preferred VPN before clicking Google Sign-In.',
        'Solution 2 (No VPN needed): Switch to "Email & Password" on the login screen to register or log in without VPN.',
        'Solution 3: Check that browser pop-ups are allowed, or register a Passkey inside Account for fast biometric sign-in later.',
      ],
    },
  ];

  const filteredTopics = guideTopics.filter((topic) => {
    const isCategoryMatch = topic.categoryId === activeTab;
    if (!searchQuery.trim()) return isCategoryMatch;

    const q = searchQuery.toLowerCase();
    const titleMatch = topic.title.toLowerCase().includes(q);
    const stepsMatch = topic.steps.some((s) => s.toLowerCase().includes(q));
    return titleMatch || stepsMatch;
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-900/60 backdrop-blur-sm animate-fade-in"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="relative w-full max-w-4xl max-h-[92vh] bg-white rounded-3xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Top Header */}
        <div className="p-5 sm:p-6 bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-white/10 flex items-center justify-center border border-white/20 shrink-0">
              <FortuneLogo size="sm" style={logoStyle} />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-xl font-extrabold flex items-center gap-2">
                <BookOpen className="w-5 h-5 text-emerald-400" />
                <span>
                  {pick('ငွေစာရင်း အသုံးပြုပုံ လမ်းညွှန်နှင့် Features များ', 'User Guide & App Features Walkthrough', lang)}
                </span>
              </h2>
              <p className="text-xs text-slate-300 font-normal mt-0.5">
                {pick('အက်ပလီကေးရှင်း၏ လုပ်ဆောင်ချက်များအား အပြည့်အဝ ထိရောက်စွာ အသုံးပြုနည်း', 'Learn how to manage your finances effectively with NgweSarYin', lang)}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-end sm:self-auto">
            {/* Quick Search Input inside Header */}
            <div className="relative w-48 sm:w-60">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={pick('လမ်းညွှန် ရှာရန်...', 'Search guide...', lang)}
                className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-white/10 text-white placeholder-slate-400 text-xs border border-white/20 focus:outline-none focus:ring-2 focus:ring-emerald-400"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <button
              onClick={onClose}
              className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-slate-200 hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Categories Bar - Responsive Grid (All categories visible without horizontal scroll) */}
        {!searchQuery && (
          <div className="p-3 sm:px-5 sm:py-3 bg-slate-50 border-b border-slate-200/80 shrink-0">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-1.5 sm:gap-2">
              {categories.map((cat) => {
                const IconComp = cat.icon;
                const isActive = activeTab === cat.id;
                return (
                  <button
                    key={cat.id}
                    onClick={() => setActiveTab(cat.id)}
                    className={`px-2.5 sm:px-3 py-2 rounded-xl sm:rounded-2xl text-[11px] sm:text-xs font-bold flex items-center justify-start gap-1.5 sm:gap-2 transition-all cursor-pointer active:scale-95 text-left ${
                      isActive
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200/80'
                    }`}
                  >
                    <IconComp className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-white' : 'text-emerald-600'}`} />
                    <span className="truncate min-w-0">{cat.title}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Main Content Area */}
        <div className="p-5 sm:p-6 overflow-y-auto overflow-x-hidden space-y-6 flex-1 text-slate-700">
          {searchQuery && (
            <div className="text-xs text-slate-500 font-semibold mb-2 flex items-center justify-between gap-2">
              <span className="min-w-0 truncate">
                {pickTpl('"{0}" အတွက် ရှာဖွေတွေ့ရှိချက်များ ({1})', 'Search results for "{0}" ({1})', lang, searchQuery, filteredTopics.length)}
              </span>
              <button
                onClick={() => setSearchQuery('')}
                className="text-emerald-700 hover:underline cursor-pointer shrink-0"
              >
                {pick('အားလုံး ပြန်ပြပါ', 'Clear search', lang)}
              </button>
            </div>
          )}

          {filteredTopics.length === 0 ? (
            <div className="text-center py-12 space-y-3">
              <HelpCircle className="w-12 h-12 text-slate-300 mx-auto" />
              <p className="text-sm font-semibold text-slate-600">
                {pick('ရှာဖွေမှုနှင့် ကိုက်ညီသော လမ်းညွှန် မတွေ့ရှိပါ။', 'No matching user guide topics found.', lang)}
              </p>
            </div>
          ) : (
            filteredTopics.map((topic, idx) => {
              const IconComp = topic.icon || HelpCircle;
              const goToTab = CATEGORY_TAB[topic.categoryId];
              return (
                <div
                  key={idx}
                  className="bg-slate-50/80 rounded-2xl p-5 border border-slate-200/80 hover:border-emerald-200 transition-colors space-y-3"
                >
                  <div className="flex items-center gap-2.5">
                    <div className="p-2 rounded-xl bg-emerald-100/80 text-emerald-800 shrink-0">
                      <IconComp className="w-4 h-4" />
                    </div>
                    <h3 className="font-bold text-slate-900 text-sm sm:text-base">
                      {topic.title}
                    </h3>
                  </div>

                  <ul className="space-y-2 pl-2 sm:pl-3">
                    {topic.steps.map((step, stepIdx) => (
                      <li key={stepIdx} className="flex items-start gap-2.5 text-xs sm:text-sm text-slate-600 leading-relaxed">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                        <span>{step}</span>
                      </li>
                    ))}
                  </ul>

                  {/* [v7.5.60 G-N5] Jump straight to the screen. */}
                  {goToTab && onNavigateTab && (
                    <button
                      type="button"
                      onClick={() => onNavigateTab(goToTab)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-all active:scale-95 cursor-pointer shadow-xs"
                    >
                      <span>{pick('အခု သွားလုပ်မည်', 'Go there now', lang)}</span>
                      <span aria-hidden>→</span>
                    </button>
                  )}
                </div>
              );
            })
          )}

          {/* Bottom Pro Tip Banner */}
          <div className="p-4 rounded-2xl bg-gradient-to-r from-emerald-50 via-teal-50 to-emerald-50 border border-emerald-200 flex items-start gap-3">
            <Zap className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h4 className="font-bold text-emerald-950 text-xs sm:text-sm">
                {pick('💡 အကြံပြုချက် (Pro Tip)', '💡 Pro Tip', lang)}
              </h4>
              <p className="text-xs text-slate-600 leading-relaxed">
                {pick('အက်ပလီကေးရှင်းအတွင်း မည်သည့် နေရာတွင်မဆို ⌘K / Ctrl+K (သို့မဟုတ် Search ခလုတ်) ကို နှိပ်၍ စာရင်းများအား ရှာဖွေနိုင်ပါသည်။ စက်ပြောင်းသုံးချိန် ဒေတာပြန်ရနိုင်ရန် Google, Email သို့မဟုတ် Passkey ဖြင့် Sign-In ဝင်ထားရန် အကြံပြုပါသည်။', 'Use ⌘K / Ctrl+K or the top Search button anywhere to find records quickly. Sign in with Google, Email, or Passkey so your records can sync to the cloud when online.', lang)}
              </p>
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between shrink-0">
          <div className="text-[11px] text-slate-500 font-medium hidden sm:block">
            {pick('ငွေစာရင်း - သင့်လက်ထဲမှ စိတ်ချရသော ဘဏ္ဍာရေး မန်နေဂျာ', 'NgweSarYin - Your Secure Personal Financial Manager', lang)}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs transition-all active:scale-95 cursor-pointer shadow-xs text-center"
          >
            {pick('နားလည်ပါပြီ', 'Got It', lang)}
          </button>
        </div>
      </div>
    </div>
  );
};
