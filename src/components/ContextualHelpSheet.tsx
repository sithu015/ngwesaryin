import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  HelpCircle,
  Search,
  Sparkles,
  BookOpen,
  Lightbulb,
  CheckCircle2,
  ShieldCheck,
} from 'lucide-react';
import { HelpTopicId, usePreferences } from '../context/PreferencesContext';
import type { Lang } from '../utils/i18n';
import { pick } from '../utils/i18nText';

interface HelpTopicContent {
  id: HelpTopicId;
  emoji: string;
  labelMy: string;
  labelEn: string;
  titleMy: string;
  titleEn: string;
  summaryMy: string;
  summaryEn: string;
  stepsMy: [string, string, string];
  stepsEn: [string, string, string];
  exampleMy: string;
  exampleEn: string;
  tipMy: string;
  tipEn: string;
}

const HELP_TOPICS: HelpTopicContent[] = [
  {
    id: 'overview',
    emoji: '🏠',
    labelMy: 'ပင်မ',
    labelEn: 'Overview',
    titleMy: 'ပင်မစာမျက်နှာ အသုံးပြုနည်း',
    titleEn: 'Using Your Home Overview',
    summaryMy: 'တစ်နေ့တာ ဝင်ငွေ၊ ထွက်ငွေနှင့် လက်ရှိငွေလက်ကျန်အားလုံးကို တစ်ချက်ကြည့်ရုံဖြင့် သိရှိနိုင်ပါသည်။',
    summaryEn: 'See your total balance, monthly cashflow, and upcoming reminders in one glance.',
    stepsMy: [
      'အပေါ်ဆုံးကတ်တွင် ပိုက်ဆံအိတ်အားလုံး၏ စုစုပေါင်းလက်ကျန်ကို ကြည့်ပါ။',
      'ဝင်ငွေ / ထွက်ငွေ / အကြွေး အမြန်ခလုတ် ၃ ခုဖြင့် စာရင်းသစ် ချက်ချင်းထည့်ပါ။',
      'လူမြင်မခံလိုပါက အပေါ်ဘားရှိ 👁️ မျက်လုံးခလုတ်ကို နှိပ်၍ ပမာဏအားလုံး ဝှက်ထားပါ။',
    ],
    stepsEn: [
      'Check total money across selected wallets at the top card.',
      'Use the 3 quick action buttons (Income, Expense, Debt) anytime.',
      'Tap the 👁️ eye icon in the top bar whenever someone is nearby.',
    ],
    exampleMy: 'ဥပမာ — မနက်စာဖိုး ၃,၀၀၀ ကျပ် သုံးလိုက်လျှင် "ထွက်ငွေ" ခလုတ်နှိပ်ပြီး ၅ စက္ကန့်အတွင်း မှတ်နိုင်သည်။',
    exampleEn: 'Example: Bought breakfast for 3,000 Ks? Tap Expense and log it in 5 seconds.',
    tipMy: '💡 နေ့စဉ် ညနေပိုင်း ၁ မိနစ်ခန့် စစ်ဆေးရုံဖြင့် လကုန်ငွေဘယ်ရောက်မှန်း မသိသည့်ပြဿနာ ကင်းဝေးမည်။',
    tipEn: '💡 A 1-minute evening check keeps month-end surprises away.',
  },
  {
    id: 'quick_entry',
    emoji: '⚡',
    labelMy: 'အမြန်စာရင်း',
    labelEn: 'Quick Add',
    titleMy: '၅ စက္ကန့်အတွင်း စာရင်းအသစ်ထည့်နည်း',
    titleEn: '5-Second Record Entry',
    summaryMy: 'နေ့စဉ်သုံးအတွက် ပမာဏ၊ ကဏ္ဍ၊ ပိုက်ဆံအိတ် ၃ ချက်သာ အမြန်ဖြည့်ပြီး သိမ်းနိုင်ပါသည်။',
    summaryEn: 'Only Amount, Category, and Wallet are needed for fast daily recording.',
    stepsMy: [
      'ထွက်ငွေ သို့မဟုတ် ဝင်ငွေ ရွေးပြီး ပမာဏ ရိုက်ထည့်ပါ (သို့) ဂဏန်းခလုတ် ဖွင့်သုံးပါ။',
      'သင့်တော်သော ကဏ္ဍ (ဥပမာ - စားသောက်စရိတ်) နှင့် ပိုက်ဆံအိတ်ကို ရွေးပါ။',
      'ပစ္စည်းတစ်ခုချင်းစီ (သို့) ဆိုင်အမည်ပါ ထည့်ချင်မှသာ "အသေးစိတ် ထပ်ဖြည့်ရန်" ကို ဖွင့်ပါ။',
    ],
    stepsEn: [
      'Pick Expense or Income and type the amount.',
      'Choose a category (such as Food) and which wallet you paid from.',
      'Expand "More details" only when you want itemized lists, shop names, or splits.',
    ],
    exampleMy: 'ဥပမာ — ကော်ဖီ ၂,၅၀၀ ကျပ် -> ပမာဏ 2500 -> စားသောက် -> KBZPay -> သိမ်းမည်။ ပြီးပါပြီ!',
    exampleEn: 'Example: Coffee 2,500 Ks -> Food -> KPay -> Save. Done!',
    tipMy: '💡 မှားထည့်မိလျှင် စာရင်းစာမျက်နှာတွင် ထိုစာကြောင်းကို နှိပ်ပြီး အချိန်မရွေး ပြန်ပြင်နိုင်ပါသည်။',
    tipEn: '💡 Made a mistake? Tap any record in Records anytime to edit or remove it.',
  },
  {
    id: 'records',
    emoji: '📒',
    labelMy: 'စာရင်း',
    labelEn: 'Records',
    titleMy: 'ဝင်ငွေ/ထွက်ငွေ စာရင်း ရှာဖွေကြည့်ရှုနည်း',
    titleEn: 'Browsing & Searching Records',
    summaryMy: 'နေ့စွဲအလိုက် စာရင်းများကို စုစည်းပြသပေးပြီး လ/ကဏ္ဍ/စကားလုံးဖြင့် အလွယ်တကူ ရှာနိုင်ပါသည်။',
    summaryEn: 'View records grouped cleanly by day and filter by month, category, or search.',
    stepsMy: [
      'အပေါ်ကတ်တွင် လ (Month) သို့မဟုတ် ကဏ္ဍကို နှိပ်၍ လိုချင်သောစာရင်းသာ စစ်ကြည့်ပါ။',
      'စာရင်းတစ်ခုကို နှိပ်ပြီး အသေးစိတ်ကြည့်ခြင်း၊ ပြင်ဆင်ခြင်း၊ ဖျက်ခြင်း ပြုလုပ်နိုင်သည်။',
      'Cloud Backup အခြေအနေ သိလိုပါက စာရင်းဘေးရှိ တိမ်တိုက်အိုင်ကွန်လေးကို နှိပ်ကြည့်ပါ။',
    ],
    stepsEn: [
      'Tap the Month dropdown or Category selector in the summary card to filter.',
      'Tap any transaction row to inspect full details, edit, or delete.',
      'Tap the small cloud icon on a record to confirm its Cloud backup status.',
    ],
    exampleMy: 'ဥပမာ — ပြီးခဲ့သည့်လက လျှပ်စစ်မီတာခ ဘယ်လောက်ကျလဲ သိချင်လျှင် လရွေးပြီး Search တွင် ရှာကြည့်ပါ။',
    exampleEn: 'Example: Filter to last month or search "Electricity" to check last month\'s bill.',
    tipMy: '💡 ဘယ်/ညာ အချိုးမညီဘဲ လစာနှင့် အသုံးစရိတ် စစ်ဆေးနိုင်ရန် လအစ/လအဆုံး လက်ကျန်ကိုပါ ဖော်ပြထားပါသည်။',
    tipEn: '💡 Opening, Closing, and Net cashflow appear together at the top of each month.',
  },
  {
    id: 'wallets',
    emoji: '👛',
    labelMy: 'ပိုက်ဆံအိတ်',
    labelEn: 'Wallets',
    titleMy: 'ပိုက်ဆံအိတ်များနှင့် ငွေလွှဲနည်း',
    titleEn: 'Managing Wallets & Transfers',
    summaryMy: 'ငွေသား၊ KBZPay၊ WavePay၊ ဘဏ်အကောင့်များကို သီးခြားစီ လက်ကျန်တိတိကျကျ ထိန်းနိုင်ပါသည်။',
    summaryEn: 'Track Cash, KBZPay, WavePay, and Bank accounts separately with accurate balances.',
    stepsMy: [
      'ပိုက်ဆံအိတ်သစ် ထည့်ရန် "+ အိတ်အသစ်" နှိပ်ပြီး လက်ရှိကျန်ငွေကို ထည့်ပေးပါ။',
      'ငွေသားမှ KBZPay သို့ ငွေသွင်းခြင်းကို "ငွေလွှဲမည်" ဖြင့် မှတ်ပါ (ထွက်ငွေ မဖြစ်စေရန်)။',
      'လက်တွေ့ရှိငွေနှင့် ကွာဟနေပါက "စာရင်းညှိမည်" ဖြင့် ချက်ချင်း ညှိယူနိုင်သည်။',
    ],
    stepsEn: [
      'Tap Add Wallet to track Cash, Mobile Money, or Bank accounts separately.',
      'Use Transfer when moving your own money between wallets (not counted as spending).',
      'Use Reconcile if your real-world cash/bank balance differs by a few kyats.',
    ],
    exampleMy: 'ဥပမာ — ဘဏ်မှ ငွေသား ၁ သိန်း ထုတ်လျှင် "ငွေလွှဲမည်" (Bank -> Cash 100,000) ဖြင့် မှတ်ပါ။',
    exampleEn: 'Example: Withdrawing 100,000 Ks from Bank to Cash is a Transfer, not an expense.',
    tipMy: '💡 မိသားစု/လုပ်ငန်းတူ သုံးလိုပါက အိတ်တစ်ခုချင်းစီကို "Share" ခလုတ်ဖြင့် မျှဝေသုံးစွဲနိုင်ပါသည်။',
    tipEn: '💡 Need family or partner bookkeeping? You can share specific wallets safely.',
  },
  {
    id: 'debts',
    emoji: '🤝',
    labelMy: 'အကြွေး',
    labelEn: 'Debts',
    titleMy: 'ရရန် / ပေးရန် အကြွေး မှတ်သားနည်း',
    titleEn: 'Tracking Receivables & Payables',
    summaryMy: 'သူများကို ချေးထားငွေ (ရရန်) နှင့် ကိုယ်ပေးရန်ရှိငွေ (ပေးရန်) များကို ရက်ချိန်းနှင့်တကွ မှတ်နိုင်သည်။',
    summaryEn: 'Never forget money lent out or bills owed, complete with partial repayments.',
    stepsMy: [
      'အကြွေးသစ် ထည့်ရာတွင် "ပြန်ရရန်" သို့မဟုတ် "ပေးရန်" မှန်ကန်စွာ ရွေးချယ်ပါ။',
      'အကြွေး တစ်စိတ်တစ်ပိုင်း ပြန်ဆပ်သည့်အခါ "ငွေဆပ်မှတ်တမ်း" နှိပ်ပြီး ပမာဏထည့်ပါ။',
      'အကြွေးအားလုံး ကြေသွားပါက "ကြေပြီ" ဟု သတ်မှတ်ပြီး မှတ်တမ်းသိမ်းထားပါ။',
    ],
    stepsEn: [
      'Choose Owed to You (Receivable) or You Owe (Payable) when adding a debt.',
      'Use Record Repayment whenever a partial payment is made or received.',
      'Mark a debt Settled once fully repaid to earn your Debt Closer badge.',
    ],
    exampleMy: 'ဥပမာ — သူငယ်ချင်းကို ၅၀,၀၀၀ ချေးပြီး ၂၀,၀၀၀ ပြန်ဆပ်လျှင် Repayment ၂၀,၀၀၀ ထည့်ရုံဖြင့် ကျန်ငွေ ၃၀,၀၀၀ အလိုအလျောက် ပြမည်။',
    exampleEn: 'Example: Lent 50,000 Ks and got 20,000 Ks back? Log a repayment and 30,000 Ks left updates automatically.',
    tipMy: '💡 သတ်မှတ်ရက် ကျော်လွန်ခါနီး အကြွေးများကို ပင်မစာမျက်နှာတွင် သတိပေးပေးပါမည်။',
    tipEn: '💡 Upcoming or overdue due dates appear right inside Dashboard reminders.',
  },
  {
    id: 'budget',
    emoji: '📊',
    labelMy: 'ဘတ်ဂျက်/အစီရင်ခံစာ',
    labelEn: 'Budget & Reports',
    titleMy: 'ဘတ်ဂျက်သတ်မှတ်ခြင်းနှင့် အစီရင်ခံစာ',
    titleEn: 'Budgets, Charts & Insights',
    summaryMy: 'တစ်လချင်း ဘယ်ကဏ္ဍမှာ ငွေအများဆုံးကုန်နေလဲ ဇယားများဖြင့် ရှင်းရှင်းလင်းလင်း မြင်နိုင်သည်။',
    summaryEn: 'Understand top spending categories and stay on track with monthly budgets.',
    stepsMy: [
      'ဘတ်ဂျက်တစ်ခု သတ်မှတ်ထားလျှင် ၈၀% ရောက်ချိန်တွင် အဝါရောင်နှင့် ၁၀၀% ကျော်လျှင် အနီရောင်ဘားဖြင့် သတိပြုနိုင်အောင် ပြပေးပါမည်။',
      'အစီရင်ခံစာ စာမျက်နှာတွင် ဝင်ငွေ/ထွက်ငွေ နှိုင်းယှဉ်ဇယားနှင့် PDF ထုတ်ယူမှု ရနိုင်သည်။',
      'Guest Mode တွင်လည်း ယခုလ အခြေခံ အကျဉ်းချုပ်ကို တိုက်ရိုက် ကြည့်နိုင်ပါသည်။',
    ],
    stepsEn: [
      'Set monthly limits per category — bars turn amber at 80% and red above 100% so you spot overspending quickly.',
      'View visual charts and export monthly PDF statements under Reports.',
      'Sign in free with Google or Email anytime to unlock full historical trends & multi-month charts.',
    ],
    exampleMy: 'ဥပမာ — စားသောက်စရိတ် ဘတ်ဂျက် ၃ သိန်း ထားပါက ၂.၄ သိန်း သုံးပြီးချိန်တွင် 80% ပြည့်ကြောင်း မြင်ရမည်။',
    exampleEn: 'Example: Set 300,000 Ks for Food — when you hit 240,000 Ks, the bar highlights 80% used.',
    tipMy: '💡 Savings Pots ဖြင့်လည်း စုငွေရည်မှန်းချက်များ သီးခြားစီ သတ်မှတ်စုဆောင်းနိုင်သည်။',
    tipEn: '💡 Use Savings Pots in Budgets to set goals like Emergency Fund or Travel.',
  },
  {
    id: 'badges',
    emoji: '🏆',
    labelMy: 'ဆုတံဆိပ်',
    labelEn: 'Badges',
    titleMy: 'နေ့စဉ် ဇွဲကောင်း ဆုတံဆိပ် စနစ်',
    titleEn: 'Daily Habit Streaks & Badges',
    summaryMy: 'ငွေစာရင်း နေ့စဉ်မှတ်သားခြင်း အလေ့အထ ကောင်းမွန်လာစေရန် ဆုတံဆိပ်များဖြင့် အားပေးထားပါသည်။',
    summaryEn: 'Build consistent financial habits and unlock encouraging milestone badges.',
    stepsMy: [
      'နေ့စဉ် အနည်းဆုံး စာရင်း ၁ ခု ထည့်ရုံဖြင့် Streak ရက်ဆက်တိုက် တိုးပွားပါမည်။',
      'ပထမခြေလှမ်း၊ ၃ ရက်ဆက်၊ ၇ ရက်ဆက်၊ ရက် ၃၀ စသဖြင့် ဆုတံဆိပ် ၁၀ မျိုး စုဆောင်းပါ။',
      'ရရှိပြီးသား ဆုတံဆိပ်များကို စာရင်းပြင်/ဖျက်ရုံဖြင့် ပြန်မပျောက်ပါ။',
    ],
    stepsEn: [
      'Log at least 1 entry a day to keep your friendly daily streak growing.',
      'Unlock 10 milestone badges across Starter, Habit, Mastery, and Security.',
      'Earned badges stay permanently unlocked as your encouragement wall.',
    ],
    exampleMy: 'ဥပမာ — ညဘက်မမေ့ဘဲ ထည့်ပေးရုံဖြင့် ၇ ရက်မြောက်နေ့တွင် "တစ်ပတ်ပြည့် ဇွဲရှင် ⭐" ဆုတံဆိပ် ရမည်။',
    exampleEn: 'Example: Log once daily for a week to unlock Weekly Star ⭐.',
    tipMy: '💡 တစ်ရက်တစ်ခါ စာရင်းထည့်မေ့သေးလျှင်တောင် ည ၁၂ နာရီမတိုင်ခင် ထည့်နိုင်သေးသည့်အတွက် စိတ်ဖိစီးစရာ မလိုပါ။',
    tipEn: '💡 Even if today isn\'t logged yet, yesterday\'s streak gives you until midnight to continue.',
  },
  {
    id: 'settings',
    emoji: '⚙️',
    labelMy: 'ဆက်တင်',
    labelEn: 'Settings',
    titleMy: 'ဆက်တင် ၄ မျိုး ခွဲခြားထားပုံ',
    titleEn: 'Organized 4-Tab Settings Hub',
    summaryMy: 'ဘာသာစကား၊ အသွင်အပြင် (Dark/Light)၊ စာရင်းပြသပုံနှင့် Backup/Sync များကို တစ်နေရာတည်းတွင် ရှာဖွေနိုင်ပါသည်။',
    summaryEn: 'Manage language, theme, default entry habits, spending limits, and backups in one structured hub.',
    stepsMy: [
      'အထွေထွေ (General): စက်ဘာသာစကား Auto/Manual ပြောင်းခြင်း၊ နေ့စဉ် သတိပေးချက်နှင့် PIN လုံခြုံရေး ချိန်ညှိနိုင်သည်။',
      'စိတ်ကြိုက် (Customize): Dark Mode၊ ငွေပမာဏ ဝှက်ထားမှု၊ Lucky Logo နှင့် Vehicles/Shops module ဖွင့်/ပိတ် လုပ်နိုင်သည်။',
      'ချိန်ညှိမှု (Config) & အဆင့်မြင့် (Advanced): သိန်း/ကျပ် ပြသပုံ၊ နေ့စဉ်သုံးစွဲမှု ကန့်သတ်ချက်၊ Backup Export/Import နှင့် Tour ပြန်ကြည့်ခြင်းတို့ ပါဝင်သည်။',
    ],
    stepsEn: [
      'General: Switch between device auto-detected or manual language, daily reminders, and PIN shortcuts.',
      'Customize: Set Dark/Light theme, start screen, quick-entry default type, Lucky Logo, and optional Vehicles/Shops modules.',
      'Config & Advanced: Choose Lakh/Kyat format, daily spending limit, Sync Health, Backups, or replay the starter tour.',
    ],
    exampleMy: 'ဥပမာ — Dark Mode ပြောင်းလိုပါက Settings -> စိတ်ကြိုက် (Customize) တွင် ချက်ချင်း ဖွင့်နိုင်ပါသည်။',
    exampleEn: 'Example: Toggle Dark Mode or enable/hide Shops & Vehicles under Settings -> Customize.',
    tipMy: '💡 စတင်နည်း Tour သို့မဟုတ် ပိတ်ထားသော Tip များကို ပြန်ကြည့်လိုပါက Settings -> အဆင့်မြင့် မှ ပြန်ဖော်နိုင်ပါသည်။',
    tipEn: '💡 You can replay the starter tour or restore hidden inline tips anytime in Settings -> Advanced.',
  },
  {
    id: 'security',
    emoji: '🔒',
    labelMy: 'လုံခြုံရေး',
    labelEn: 'Security',
    titleMy: 'လုံခြုံရေး၊ Privacy နှင့် Cloud Backup',
    titleEn: 'Security, Privacy & Cloud Backup',
    summaryMy: 'သင့်ငွေကြေးဒေတာများကို ဖုန်းထဲတွင် သိမ်းဆည်းပေးပြီး အကောင့်ဝင်ထားပါက Cloud နှင့် ချိတ်ဆက်ထိန်းသိမ်းပေးပါသည်။',
    summaryEn: 'Keep sensitive numbers hidden in public and back up signed-in data cleanly to the cloud.',
    stepsMy: [
      'အများရှေ့တွင် သုံးနေစဉ် အပေါ်ဘားရှိ 👁️ ခလုတ်နှိပ်၍ ပမာဏအားလုံးကို •••• အဖြစ် ဝှက်ထားပါ။',
      'Account သို့မဟုတ် Settings -> အထွေထွေ မှတဆင့် ဂဏန်း ၄ လုံး PIN Lock ဖွင့်ထားပါ (App စဖွင့်ချိန် PIN တောင်းမည်ဖြစ်ပြီး App ပြောင်းထွက်လျှင် ၂ မိနစ်ကျော်ပါက အလိုအလျောက် Lock ချပေးပါသည်)။',
      'Google သို့မဟုတ် Email အကောင့်ဖြင့် ဝင်ထားပါက အင်တာနက်ရှိချိန်တွင် Cloud သို့ Sync လုပ်ပေးသဖြင့် စက်ပြောင်းသုံးသည့်အခါ ပြန်လည်ရယူနိုင်ပါသည်။',
    ],
    stepsEn: [
      'Tap 👁️ Privacy Eye anytime to mask all amounts with ••••.',
      'Enable a 4-digit PIN Lock in Account or Settings -> General to require PIN on startup, apply a background privacy curtain, and auto-lock after 2 minutes away (or tap Lock immediately).',
      'Sign in with Google or Email so offline entries automatically sync to your Cloud backup once internet returns.',
    ],
    exampleMy: 'ဥပမာ — လူကြားထဲတွင် စာရင်းထည့်ပြီး ချက်ချင်း Lock ချလိုပါက အပေါ်ဘား/မီနူးရှိ 🔒 Lock ခလုတ်ကို တစ်ချက်နှိပ်ပါ။',
    exampleEn: 'Example: Tap the top-bar 🔒 Lock button anytime to lock the app immediately.',
    tipMy: '💡 အင်တာနက် မရှိချိန်တွင် စာရင်းမှတ်ခြင်းနှင့် ကြည့်ရှုခြင်းများ ပုံမှန်အလုပ်လုပ်ပြီး အွန်လိုင်းပြန်ဖြစ်မှ Cloud Sync ဆက်လက်လုပ်ဆောင်ပါမည်။',
    tipEn: '💡 Logging and viewing work offline; signed-in Cloud Sync and currency rates resume once back online.',
  },
  {
    id: 'vehicles',
    emoji: '🚗',
    labelMy: 'ယာဉ်',
    labelEn: 'Vehicles',
    titleMy: 'ယာဉ်စီမံခန့်ခွဲမှု (ရွေးချယ်သုံးနိုင်)',
    titleEn: 'Vehicle & Fuel Tracking (Optional)',
    summaryMy: 'ကား/ဆိုင်ကယ် ဆီဖိုး၊ ပြုပြင်စရိတ်နှင့် လေပေါင်ချိန်များကို သီးသန့်စစ်ဆေးလိုသူများအတွက် ဖြစ်သည်။',
    summaryEn: 'Optional tools to track fuel efficiency, repairs, and tire pressure reminders.',
    stepsMy: [
      'ဘေးဘား (Desktop) သို့မဟုတ် မီနူးမှ "ယာဉ်များ" ကို ဖွင့်၍ မိမိယာဉ်ထည့်ပါ။',
      'ဆီဖြည့်တိုင်း လီတာနှင့် မိုင်တာ (km) ထည့်ပါက ၁ လီတာနှုန်း တွက်ပေးမည်။',
      'မသုံးလိုပါက Extra Modules မှ ပိတ်ထားနိုင်သဖြင့် ပင်မမီနူး ရှင်းလင်းနေပါမည်။',
    ],
    stepsEn: [
      'Add your car or bike if you want fuel mileage and service logs.',
      'Log liters & odometer to see cost-per-km automatically.',
      'Keep Vehicles turned off in Extra Modules if you don\'t need it.',
    ],
    exampleMy: 'ဥပမာ — Octane 92 ၂၀ လီတာ ဖြည့်ပြီး ကီလိုမီတာ မှတ်ထားလျှင် ဆီစားနှုန်း ပြပေးမည်။',
    exampleEn: 'Example: Enter 20L + odometer to track L/100km.',
    tipMy: '💡 ယာဉ်မှတ်တမ်းဟောင်း ရှိပြီးသား အကောင့်များအတွက် ဤကဏ္ဍကို အလိုအလျောက် ဖွင့်ပေးထားပါသည်။',
    tipEn: '💡 Accounts with existing vehicle logs keep this module enabled automatically.',
  },
  {
    id: 'shops',
    emoji: '🏪',
    labelMy: 'ဆိုင်လိပ်စာ',
    labelEn: 'Shops',
    titleMy: 'ဆိုင်လိပ်စာနှင့် ဈေးနှုန်း နှိုင်းယှဉ်ခြင်း',
    titleEn: 'Shop Directory & Price History',
    summaryMy: 'ဝယ်ယူနေကျ ဆိုင်ဖုန်းနံပါတ်/လိပ်စာများနှင့် ပစ္စည်းဈေးနှုန်း အတက်အကျကို မှတ်တမ်းတင်နိုင်သည်။',
    summaryEn: 'Keep favorite shop contacts and compare item prices over time.',
    stepsMy: [
      'စာရင်းအသစ်ထည့်စဉ် "အသေးစိတ် ထပ်ဖြည့်ရန်" ထဲတွင် ဆိုင်အမည် ထည့်သိမ်းပါ။',
      'တူညီသောပစ္စည်းကို ထပ်ဝယ်သည့်အခါ ယခင်ဈေးထက် တက်/ကျ တာ ချက်ချင်းပြပေးမည်။',
      'မလိုအပ်ပါက Extra Modules ထဲတွင် ဆိုင်ကဏ္ဍကို ပိတ်ထားနိုင်သည်။',
    ],
    stepsEn: [
      'Add a shop name under "More details" when logging an itemized expense.',
      'Next time you buy the same item, NgweSarYin highlights if the price went up or down.',
      'Toggle Shops off in Extra Modules anytime to keep navigation minimal.',
    ],
    exampleMy: 'ဥပမာ — ဆန်တစ်အိတ် ဘယ်ဆိုင်မှာ ဈေးအသက်သာဆုံးလဲ Price Compare တွင် စစ်ကြည့်နိုင်သည်။',
    exampleEn: 'Example: Compare rice prices across shops in Price Compare.',
    tipMy: '💡 အသေးစိတ် ဖြည့်ရန်ကျန်သည့် ဆိုင်ရှိပါက အဝါရောင် နံပါတ်လေးဖြင့် သတိပေးပေးပါမည်။',
    tipEn: '💡 Amber badges gently remind you if a shop still needs a phone or address.',
  },
];

interface ContextualHelpSheetProps {
  lang: Lang;
  onOpenFullGuide?: () => void;
}

export const ContextualHelpSheet: React.FC<ContextualHelpSheetProps> = ({
  lang,
  onOpenFullGuide,
}) => {
  const { helpOpen, helpTopic, openHelp, closeHelp, openTutorial } = usePreferences();
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    if (!helpOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeHelp();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [helpOpen, closeHelp]);

  const activeTopic = useMemo(
    () => HELP_TOPICS.find((t) => t.id === helpTopic) || HELP_TOPICS[0],
    [helpTopic]
  );

  const filteredTopics = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return HELP_TOPICS;
    return HELP_TOPICS.filter((t) =>
      [t.labelMy, t.labelEn, t.titleMy, t.titleEn, t.summaryMy, t.summaryEn]
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }, [searchQuery]);

  if (!helpOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[120] bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-stretch sm:justify-end"
      onClick={closeHelp}
      role="dialog"
      aria-modal="true"
      aria-label={pick('အကူအညီ စာမျက်နှာ', 'Contextual Help', lang)}
    >
      <div
        className="w-full sm:w-[440px] max-h-[88dvh] sm:max-h-full bg-white rounded-t-3xl sm:rounded-none sm:rounded-l-3xl shadow-2xl border-t sm:border-l border-slate-200 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-100 bg-emerald-50/70 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <HelpCircle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-bold text-sm sm:text-base text-slate-900 truncate">
                {pick('လွယ်ကူ အကူအညီ (Quick Help)', 'Quick Help Center', lang)}
              </h2>
              <p className="text-[11px] text-emerald-800 truncate">
                {pick('ရိုးရှင်းတိုတောင်းသော လက်တွေ့လမ်းညွှန်', 'Clear & practical steps for everyday use', lang)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeHelp}
            className="w-9 h-9 rounded-full bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 flex items-center justify-center cursor-pointer shrink-0"
            aria-label={pick('ပိတ်မည်', 'Close', lang)}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search & Topic Pills */}
        <div className="px-4 pt-3 pb-2 border-b border-slate-100 space-y-2.5 shrink-0">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={pick('သိလိုရာ ရှာဖွေပါ (ဥပမာ - အကြွေး, ဘတ်ဂျက်)...', 'Search help topics...', lang)}
              className="w-full pl-9 pr-3 py-2 text-xs font-medium bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
            {filteredTopics.map((topic) => {
              const selected = topic.id === activeTopic.id;
              return (
                <button
                  key={topic.id}
                  type="button"
                  onClick={() => openHelp(topic.id)}
                  className={`px-2.5 py-1.5 rounded-full text-[11px] font-bold whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                    selected
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {topic.emoji} {lang === 'my' ? topic.labelMy : topic.labelEn}
                </button>
              );
            })}
          </div>
        </div>

        {/* Topic Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 text-[11px] font-bold">
              <span>{activeTopic.emoji}</span>
              <span>{lang === 'my' ? activeTopic.labelMy : activeTopic.labelEn}</span>
            </div>
            <h3 className="text-base sm:text-lg font-extrabold text-slate-900 leading-snug">
              {lang === 'my' ? activeTopic.titleMy : activeTopic.titleEn}
            </h3>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              {lang === 'my' ? activeTopic.summaryMy : activeTopic.summaryEn}
            </p>
          </div>

          {/* 3-Step Visual Card */}
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5">
            <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <span>{pick('အဆင့် ၃ ဆင့်ဖြင့် လွယ်ကူစွာ သုံးနည်း', '3 Simple Steps', lang)}</span>
            </div>
            {(lang === 'my' ? activeTopic.stepsMy : activeTopic.stepsEn).map((step, idx) => (
              <div key={idx} className="flex items-start gap-2.5 bg-white p-2.5 rounded-xl border border-slate-200/80">
                <span className="w-5 h-5 rounded-full bg-emerald-600 text-white text-[11px] font-black flex items-center justify-center shrink-0 mt-0.5">
                  {idx + 1}
                </span>
                <p className="text-xs text-slate-800 font-medium leading-relaxed">{step}</p>
              </div>
            ))}
          </div>

          {/* Everyday Example */}
          <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-3.5 text-xs text-indigo-950 leading-relaxed">
            <div className="font-bold text-indigo-800 mb-1 flex items-center gap-1.5">
              <Lightbulb className="w-4 h-4 text-indigo-600" />
              <span>{pick('လက်တွေ့ ဥပမာ', 'Practical Example', lang)}</span>
            </div>
            <p className="font-medium">{lang === 'my' ? activeTopic.exampleMy : activeTopic.exampleEn}</p>
          </div>

          {/* Gentle Tip */}
          <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs text-amber-950 leading-relaxed font-medium">
            {lang === 'my' ? activeTopic.tipMy : activeTopic.tipEn}
          </div>

          {/* Safety Reassurance */}
          <div className="flex items-center gap-2 text-[11px] text-slate-500 pt-1">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>
              {pick('သင့်ငွေစာရင်းများကို စက်ထဲတွင် သိမ်းဆည်းပေးပြီး အကောင့်ဝင်ထားပါက အင်တာနက်ရှိချိန်တွင် Cloud နှင့် ချိတ်ဆက်ထိန်းသိမ်းပေးပါသည်။', 'Records are saved on your device first and sync to your cloud account when signed in and online.', lang)}
            </span>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="p-4 border-t border-slate-100 bg-slate-50 grid grid-cols-1 sm:grid-cols-2 gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              closeHelp();
              openTutorial();
            }}
            className="min-h-10 px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            <Sparkles className="w-4 h-4 shrink-0" />
            <span>{pick('၁ မိနစ် Tour ကြည့်မည်', 'Replay Quick Tour', lang)}</span>
          </button>
          {onOpenFullGuide && (
            <button
              type="button"
              onClick={() => {
                closeHelp();
                onOpenFullGuide();
              }}
              className="min-h-10 px-3 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <BookOpen className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{pick('အသေးစိတ် လမ်းညွှန်စာအုပ်', 'Full Feature Guide', lang)}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
