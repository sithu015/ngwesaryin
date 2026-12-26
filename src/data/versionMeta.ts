export interface VersionItem {
  version: string;
  buildNumber: number;
  releaseDate: string;
  releaseTime: string;
  titleMy: string;
  titleEn: string;
  titleTh?: string;
  titleZh?: string;
  tag?: 'current' | 'major' | 'security' | 'fix' | 'feature';
  tagLabelMy: string;
  tagLabelEn: string;
  tagLabelTh?: string;
  tagLabelZh?: string;
  descriptionMy: string;
  descriptionEn: string;
  descriptionTh?: string;
  descriptionZh?: string;
  changesMy: string[];
  changesEn: string[];
  changesTh?: string[];
  changesZh?: string[];
}

export const CURRENT_APP_VERSION = 'v7.8.8';
export const CURRENT_BUILD_NUMBER = 517;

export const LATEST_VERSION_ENTRY: VersionItem = {
  version: 'v7.8.8',
  buildNumber: 517,
  releaseDate: '2026-12-26',
  releaseTime: '8:30 AM (MMT)',
  titleMy: "အလိုအလျောက် စစ်ဆေးနှိုးပေးပါပြီ",
  titleEn: "Automatic health prechecks added",
  tag: 'fix',
  tagLabelMy: 'ပြင်ဆင်ချက်',
  tagLabelEn: 'Fix',
  descriptionMy: "စနစ်ကျန်းမာရေးနဲ့ အရန်သိမ်းဆည်းမှုကို အမြဲစစ်ပြီး လိုရင် အလိုအလျောက် ပြန်နှိုးပေးပါမည်။",
  descriptionEn: "System health and safety copies are checked continuously, with automatic restart when needed.",
  changesMy: [
      "ဘာကြောင့် ဖြစ်ရတာလဲ — စနစ်က ရပ်မသွားဘဲ အဖြေမပြန်တော့ရင် အလိုအလျောက် ပြန်မနှိုးနိုင်လို့ မှတ်တမ်းတွေ စောင့်နေရနိုင်ပြီး အရန်သိမ်းဆည်းမှု ပျက်နေတာကိုလည်း သတိမထားမိနိုင်ခဲ့ပါတယ်။",
      "ဘယ်လို ပြင်ဆင်ထားပေးခဲ့လဲ — စနစ်ကျန်းမာရေးကို အမြဲစစ်ပြီး ဆက်တိုက် မအောင်ရင် အလိုအလျောက် ပြန်နှိုးပေးမည့် စစ်ဆေးမှုနဲ့ နေ့စဉ် အရန်သိမ်းဆည်းမှု အသစ်ရှိ/မရှိ စစ်ဆေးမှုကို ထည့်ထားပါသည်။ စက်ထဲ စောင့်နေတဲ့ မှတ်တမ်းတွေကတော့ အရင်အတိုင်း အလိုအလျောက် ပြန်ပို့ပါမည်။",
      "စမ်းသပ်စစ်ဆေးမှု ရလဒ် — စစ်ဆေးမှုတွေ၊ မှတ်တမ်း/မီနူး စောင့်ဆိုင်းစာရင်း စမ်းသပ်ချက်တွေ၊ စမ်းသပ်ချက်အားလုံးနဲ့ တည်ဆောက်မှုကို စစ်ဆေးထားပါသည်။ တပ်ဆင်ပြီးမှ အသက်ဝင်မှာဖြစ်ပြီး ဖုန်းအစစ်မှာ ထပ်စစ်ဖို့ လိုပါသေးသည်။",
],
  changesEn: [
      "Root cause — if the system stayed up but stopped answering, it would not restart itself, so records could wait with no automatic recovery, and a stale safety copy could go unnoticed.",
      "How it was fixed — added prechecks that watch system health and restart it after repeated failures, and verify a fresh daily safety copy exists. Records queued on this device still resend automatically as before.",
      "Verification — the prechecks, the record/menu queue tests, the full test suite and the build were checked. This takes effect once installed, and a real-phone check is still needed.",
],
  changesTh: [],
  changesZh: [],
};
