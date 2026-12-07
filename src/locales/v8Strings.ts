import type { Lang } from '../utils/i18n';
import { enMessages } from './en';
import { myMessages } from './my';
import { thMessages } from './packs/th';
import { zhMessages } from './packs/zh';

export interface LocalizedPair {
  my: string;
  en: string;
  th?: string;
  zh?: string;
}

function pairFrom(
  section: 'nav' | 'privacy' | 'quickEntry',
  key: string,
): LocalizedPair {
  return {
    my: (myMessages[section] as Record<string, string>)[key],
    en: (enMessages[section] as Record<string, string>)[key],
    th: (thMessages[section] as Record<string, string> | undefined)?.[key],
    zh: (zhMessages[section] as Record<string, string> | undefined)?.[key],
  };
}

export const V8_STRINGS = {
  nav: {
    dailyEssentials: pairFrom('nav', 'dailyEssentials'),
    extraModules: pairFrom('nav', 'extraModules'),
    badges: pairFrom('nav', 'badges'),
    help: pairFrom('nav', 'help'),
    tour: pairFrom('nav', 'tour'),
  },
  privacy: {
    hideAll: pairFrom('privacy', 'hideAll'),
    showAll: pairFrom('privacy', 'showAll'),
    shieldActive: pairFrom('privacy', 'shieldActive'),
  },
  quickEntry: {
    moreDetailsExpense: pairFrom('quickEntry', 'moreDetailsExpense'),
    moreDetailsIncome: pairFrom('quickEntry', 'moreDetailsIncome'),
  },
} as const satisfies Record<string, Record<string, LocalizedPair>>;

export function trV8(entry: LocalizedPair, lang: Lang): string {
  if (lang === 'my') return entry.my;
  if (lang === 'th' && entry.th) return entry.th;
  if (lang === 'zh' && entry.zh) return entry.zh;
  return entry.en;
}
