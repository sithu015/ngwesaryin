import type { Lang } from '../utils/i18n';

export interface LocalizedPair {
  my: string;
  en: string;
  th?: string;
  zh?: string;
}

export const V8_STRINGS = {
  nav: {
    dailyEssentials: { my: 'နေ့စဉ်သုံး', en: 'Daily Essentials', th: 'ใช้งานประจำวัน', zh: '日常必备' },
    extraModules: { my: 'လုပ်ငန်းသုံး ကဏ္ဍများ', en: 'Extra Modules', th: 'โมดูลเพิ่มเติม', zh: '扩展模块' },
    badges: { my: 'ဆုတံဆိပ်များ', en: 'Badges', th: 'เหรียญรางวัล', zh: '习惯徽章' },
    help: { my: 'အကူအညီ', en: 'Help', th: 'ช่วยเหลือ', zh: '帮助' },
    tour: { my: 'လမ်းညွှန်', en: 'Tour', th: 'แนะนำใช้งาน', zh: '引导教程' },
  },
  privacy: {
    hideAll: { my: 'ငွေပမာဏ ဝှက်မည်', en: 'Hide all amounts', th: 'ซ่อนยอดเงินทั้งหมด', zh: '隐藏所有金额' },
    showAll: { my: 'ငွေပမာဏ ပြမည်', en: 'Show all amounts', th: 'แสดงยอดเงินทั้งหมด', zh: '显示所有金额' },
    shieldActive: {
      my: 'ငွေစာရင်း — လုံခြုံရေးကာကွယ်ထားသည်',
      en: 'NgweSarYin — Privacy Shield Active',
      th: 'NgweSarYin — เปิดใช้โล่ความเป็นส่วนตัวแล้ว',
      zh: 'NgweSarYin — 隐私保护已开启',
    },
  },
  quickEntry: {
    moreDetailsExpense: {
      my: 'အသေးစိတ် ထပ်ဖြည့်ရန် (ပစ္စည်းစာရင်း · ဆိုင် · ခွဲထည့်)',
      en: 'More details (Items · Shop · Split)',
      th: 'รายละเอียดเพิ่มเติม (รายการ · ร้านค้า · แบ่งหมวด)',
      zh: '更多详情（商品清单 · 商店 · 拆分）',
    },
    moreDetailsIncome: {
      my: 'ကဏ္ဍခွဲထည့်ရန် (ရွေးချယ်ခွင့်)',
      en: 'More details (Split income)',
      th: 'รายละเอียดเพิ่มเติม (แบ่งรายรับ)',
      zh: '更多详情（拆分收入）',
    },
  },
} as const satisfies Record<string, Record<string, LocalizedPair>>;

export function trV8(entry: LocalizedPair, lang: Lang): string {
  if (lang === 'my') return entry.my;
  if (lang === 'th' && entry.th) return entry.th;
  if (lang === 'zh' && entry.zh) return entry.zh;
  return entry.en;
}
