import { BudgetConfig, Debt, Transaction, Wallet } from '../../types';
import { getLocalDateString, shiftLocalDate } from '../../utils/dateUtils';
import { isReconcileTransaction } from '../../utils/financialHealth';
import { safeGetItem, safeSetItem } from '../../utils/storage';

export type BadgeTier = 'starter' | 'habit' | 'mastery' | 'guardian';

export interface BadgeDefinition {
  id: string;
  emoji: string;
  tier: BadgeTier;
  titleMy: string;
  titleEn: string;
  descMy: string;
  descEn: string;
  tipMy: string;
  tipEn: string;
  progressLabel?: (ctx: AchievementInput) => { current: number; target: number };
  check: (ctx: AchievementInput, streak: StreakSummary) => boolean;
}

export interface AchievementInput {
  transactions: Transaction[];
  debts: Debt[];
  wallets: Wallet[];
  budgets: BudgetConfig[];
  isPinEnabled?: boolean;
  isCloudSignedIn?: boolean;
  todayStr?: string;
}

export interface StreakSummary {
  currentStreak: number;
  bestStreak: number;
  todayLogged: boolean;
  totalActiveDays: number;
}

export interface EvaluatedBadge {
  def: BadgeDefinition;
  unlocked: boolean;
  unlockedAt?: string;
  current: number;
  target: number;
  pct: number;
}

export interface AchievementsReport {
  streak: StreakSummary;
  badges: EvaluatedBadge[];
  unlockedCount: number;
  totalCount: number;
  newlyUnlocked: EvaluatedBadge[];
}

const BADGE_STORAGE_KEY = 'ngwe_unlocked_badges';

function loadUnlockedMap(): Record<string, string> {
  try {
    const raw = safeGetItem(BADGE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveUnlockedMap(map: Record<string, string>): void {
  try {
    safeSetItem(BADGE_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Non-blocking storage fallback
  }
}

export function computeDailyStreak(
  transactions: Transaction[],
  todayOverride?: string
): StreakSummary {
  const today = todayOverride || getLocalDateString();
  const dateSet = new Set<string>();

  for (const t of transactions) {
    if (isReconcileTransaction(t)) continue;
    const d = t.date ? t.date.slice(0, 10) : '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(d)) {
      dateSet.add(d);
    }
  }

  const todayLogged = dateSet.has(today);
  const yesterday = shiftLocalDate(today, -1);

  // Non-punitive current streak: starts from today if logged today,
  // or from yesterday so user still has until midnight tonight.
  let currentStreak = 0;
  let cursor = todayLogged ? today : dateSet.has(yesterday) ? yesterday : '';
  while (cursor && dateSet.has(cursor)) {
    currentStreak += 1;
    cursor = shiftLocalDate(cursor, -1);
  }

  // Compute all-time best streak
  const sortedDates = Array.from(dateSet).sort();
  let bestStreak = 0;
  let run = 0;
  let prev = '';
  for (const d of sortedDates) {
    if (prev && shiftLocalDate(prev, 1) === d) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > bestStreak) bestStreak = run;
    prev = d;
  }

  return {
    currentStreak,
    bestStreak: Math.max(bestStreak, currentStreak),
    todayLogged,
    totalActiveDays: dateSet.size,
  };
}

export const BADGE_DEFINITIONS: BadgeDefinition[] = [
  {
    id: 'first_record',
    emoji: '🌱',
    tier: 'starter',
    titleMy: 'ပထမခြေလှမ်း',
    titleEn: 'First Step',
    descMy: 'ပထမဆုံး ဝင်ငွေ/ထွက်ငွေ မှတ်တမ်း စတင်ထည့်နိုင်ပြီ',
    descEn: 'Recorded your very first income or expense entry',
    tipMy: 'ပင်မစာမျက်နှာရှိ + ခလုတ်ကို နှိပ်၍ ၅ စက္ကန့်အတွင်း မှတ်တမ်းတစ်ခု ထည့်ပါ',
    tipEn: 'Tap + to log your first record in 5 seconds',
    progressLabel: (ctx) => ({ current: Math.min(1, ctx.transactions.length), target: 1 }),
    check: (ctx) => ctx.transactions.length >= 1,
  },
  {
    id: 'wallet_pro',
    emoji: '👛',
    tier: 'starter',
    titleMy: 'ငွေအိတ် စနစ်တကျ',
    titleEn: 'Organized Wallets',
    descMy: 'ငွေသားနှင့် KBZPay/Wave/Bank စသည်ဖြင့် အိတ် ၂ ခုခွဲထားသူ',
    descEn: 'Separated money across 2 or more wallets',
    tipMy: 'ပိုက်ဆံအိတ် စာမျက်နှာတွင် ငွေသား၊ KPay/Wave စသဖြင့် အိတ်ခွဲထည့်ပါ',
    tipEn: 'Add another wallet (Cash, KPay, Bank) under Wallets',
    progressLabel: (ctx) => ({ current: Math.min(2, ctx.wallets.length), target: 2 }),
    check: (ctx) => ctx.wallets.length >= 2,
  },
  {
    id: 'ten_records',
    emoji: '📝',
    tier: 'starter',
    titleMy: 'စာရင်းမှတ်သားသူ',
    titleEn: 'Active Recorder',
    descMy: 'မှတ်တမ်း ၁၀ ခု ပြည့်မြောက်အောင် ရေးမှတ်နိုင်ပြီ',
    descEn: 'Reached 10 saved financial records',
    tipMy: 'နေ့စဉ် လက်ဖက်ရည်ဖိုး၊ ဈေးဖိုးမှအစ အသေးစိတ် မမေ့ဘဲ ထည့်သွင်းပါ',
    tipEn: 'Keep recording daily expenses until you reach 10 entries',
    progressLabel: (ctx) => ({ current: Math.min(10, ctx.transactions.length), target: 10 }),
    check: (ctx) => ctx.transactions.length >= 10,
  },
  {
    id: 'streak_3',
    emoji: '🔥',
    tier: 'habit',
    titleMy: '၃ ရက်ဆက် ဇွဲကောင်း',
    titleEn: '3-Day Habit',
    descMy: '၃ ရက်ဆက်တိုက် စာရင်းမပျက် မှတ်သားနိုင်ပြီ',
    descEn: 'Logged transactions for 3 consecutive days',
    tipMy: 'ညအိပ်ရာမဝင်ခင် တစ်နေ့တာ ကုန်ကျစရိတ်များ စစ်ဆေးမှတ်သားပါ',
    tipEn: 'Log at least one entry each day for 3 days straight',
    progressLabel: () => ({ current: 0, target: 3 }),
    check: (_ctx, streak) => streak.bestStreak >= 3,
  },
  {
    id: 'streak_7',
    emoji: '⭐',
    tier: 'habit',
    titleMy: 'တစ်ပတ်ပြည့် ဇွဲရှင်',
    titleEn: 'Weekly Star',
    descMy: '၇ ရက်ဆက်တိုက် နေ့စဉ်စာရင်း ထိန်းသိမ်းနိုင်သူ',
    descEn: 'Kept your daily money habit alive for 7 straight days',
    tipMy: '၇ ရက်ဆက်တိုက် နေ့စဉ် အနည်းဆုံး စာရင်း ၁ ခု မှတ်သားပါ',
    tipEn: 'Maintain a 7-day logging streak',
    progressLabel: () => ({ current: 0, target: 7 }),
    check: (_ctx, streak) => streak.bestStreak >= 7,
  },
  {
    id: 'budget_planner',
    emoji: '🎯',
    tier: 'habit',
    titleMy: 'စနစ်တကျ စီမံသူ',
    titleEn: 'Budget Planner',
    descMy: 'လစဉ်သုံးစွဲမှု ဘတ်ဂျက် ကန့်သတ်ချက် သတ်မှတ်ထားသူ',
    descEn: 'Configured a monthly spending budget',
    tipMy: 'ဘတ်ဂျက် စာမျက်နှာတွင် စားစရိတ်/အထွေထွေ ဘတ်ဂျက်တစ်ခု ထည့်ပါ',
    tipEn: 'Set at least one category budget in the Budget tab',
    progressLabel: (ctx) => ({ current: Math.min(1, ctx.budgets.length), target: 1 }),
    check: (ctx) => ctx.budgets.length >= 1,
  },
  {
    id: 'fifty_records',
    emoji: '💎',
    tier: 'mastery',
    titleMy: 'စာရင်းအင်း ကျွမ်းကျင်',
    titleEn: 'Fifty Club',
    descMy: 'မှတ်တမ်း ၅၀ ခုကျော် စနစ်တကျ ထိန်းသိမ်းထားနိုင်ပြီ',
    descEn: 'Logged 50 or more records cleanly',
    tipMy: 'မှတ်တမ်း ၅၀ ပြည့်အောင် နေ့စဉ် ဆက်လက်မှတ်သားပါ',
    tipEn: 'Save 50 total records',
    progressLabel: (ctx) => ({ current: Math.min(50, ctx.transactions.length), target: 50 }),
    check: (ctx) => ctx.transactions.length >= 50,
  },
  {
    id: 'debt_cleared',
    emoji: '🤝',
    tier: 'mastery',
    titleMy: 'အကြွေးရှင်းသူ',
    titleEn: 'Debt Closer',
    descMy: 'ရရန်/ပေးရန် အကြွေးတစ်ခုကို အပြီးသတ် ရှင်းလင်းနိုင်ပြီ',
    descEn: 'Marked a debt or loan completely settled',
    tipMy: 'အကြွေး စာမျက်နှာတွင် အကြွေးတစ်ခု ကြေအောင် ဆပ်ပြီးကြောင်း မှတ်သားပါ',
    tipEn: 'Settle an active receivable or payable in Debts',
    progressLabel: (ctx) => ({
      current: ctx.debts.some((d) => d.status === 'settled') ? 1 : 0,
      target: 1,
    }),
    check: (ctx) => ctx.debts.some((d) => d.status === 'settled'),
  },
  {
    id: 'streak_30',
    emoji: '👑',
    tier: 'mastery',
    titleMy: 'လပြည့် စံပြသူ',
    titleEn: '30-Day Champion',
    descMy: 'ရက် ၃၀ ဆက်တိုက် မပျက်မကွက် ငွေစာရင်း ထိန်းသိမ်းနိုင်သူ',
    descEn: 'Maintained a 30-day unbroken financial tracking streak',
    tipMy: 'တစ်လပြည့် နေ့စဉ် မှတ်သားခြင်းဖြင့် ရွှေသရဖူ ဆုတံဆိပ် ရယူပါ',
    tipEn: 'Reach a 30-day daily logging streak',
    progressLabel: () => ({ current: 0, target: 30 }),
    check: (_ctx, streak) => streak.bestStreak >= 30,
  },
  {
    id: 'privacy_guardian',
    emoji: '🛡️',
    tier: 'guardian',
    titleMy: 'လုံခြုံရေး ဂရုစိုက်သူ',
    titleEn: 'Security Guardian',
    descMy: 'App PIN Lock သို့မဟုတ် Cloud Backup ဖြင့် ဒေတာကို ကာကွယ်ထားသူ',
    descEn: 'Protected your records with PIN lock or Cloud backup',
    tipMy: 'Google/Email ဖြင့် Cloud Backup ချိတ်ဆက်ပါ သို့မဟုတ် PIN Lock ဖွင့်ပါ',
    tipEn: 'Enable PIN Lock or connect an account for Cloud Backup',
    progressLabel: (ctx) => ({
      current: ctx.isPinEnabled || ctx.isCloudSignedIn ? 1 : 0,
      target: 1,
    }),
    check: (ctx) => Boolean(ctx.isPinEnabled || ctx.isCloudSignedIn),
  },
];

export function evaluateAchievements(
  input: AchievementInput,
  options?: { persistNewUnlocks?: boolean }
): AchievementsReport {
  const streak = computeDailyStreak(input.transactions, input.todayStr);
  const storedMap = loadUnlockedMap();
  const nextMap = { ...storedMap };
  const newlyUnlocked: EvaluatedBadge[] = [];
  const nowIso = new Date().toISOString();

  const badges: EvaluatedBadge[] = BADGE_DEFINITIONS.map((def) => {
    let unlocked = def.check(input, streak);
    // Keep already earned badges sticky so later edits/deletes never revoke a milestone
    if (storedMap[def.id]) {
      unlocked = true;
    }

    let current = 0;
    let target = 1;
    if (def.id === 'streak_3') {
      target = 3;
      current = unlocked ? 3 : Math.min(3, streak.bestStreak);
    } else if (def.id === 'streak_7') {
      target = 7;
      current = unlocked ? 7 : Math.min(7, streak.bestStreak);
    } else if (def.id === 'streak_30') {
      target = 30;
      current = unlocked ? 30 : Math.min(30, streak.bestStreak);
    } else if (def.progressLabel) {
      const p = def.progressLabel(input);
      current = unlocked ? p.target : p.current;
      target = p.target;
    }

    const evaluated: EvaluatedBadge = {
      def,
      unlocked,
      unlockedAt: storedMap[def.id] || (unlocked ? nowIso : undefined),
      current,
      target,
      pct: target > 0 ? Math.min(100, Math.round((current / target) * 100)) : unlocked ? 100 : 0,
    };

    if (unlocked && !storedMap[def.id]) {
      nextMap[def.id] = nowIso;
      if (input.transactions.length > 0) {
        newlyUnlocked.push(evaluated);
      }
    }

    return evaluated;
  });

  if (options?.persistNewUnlocks && Object.keys(nextMap).length > Object.keys(storedMap).length) {
    saveUnlockedMap(nextMap);
  }

  const unlockedCount = badges.filter((b) => b.unlocked).length;

  return {
    streak,
    badges,
    unlockedCount,
    totalCount: badges.length,
    newlyUnlocked,
  };
}
