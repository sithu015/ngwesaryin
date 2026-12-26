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

export const CURRENT_APP_VERSION = 'v7.8.9';
export const CURRENT_BUILD_NUMBER = 518;

export const LATEST_VERSION_ENTRY: VersionItem = {
  version: 'v7.8.9',
  buildNumber: 518,
  releaseDate: '2026-12-27',
  releaseTime: '8:30 AM (MMT)',
  titleMy: "နောက်ဆုံး Sync အချိန် အလိုအလျောက် ပြပါပြီ",
  titleEn: "Last Sync time updates automatically",
  tag: 'fix',
  tagLabelMy: 'ပြင်ဆင်ချက်',
  tagLabelEn: 'Fix',
  descriptionMy: "အလိုအလျောက် Sync အောင်တိုင်း နောက်ဆုံး Sync အချိန်ကို အသစ်ပြပေးပါမည်။",
  descriptionEn: "The last Sync time now refreshes whenever automatic sync succeeds.",
  changesMy: [
      "ဘာကြောင့် ဖြစ်ရတာလဲ — အလိုအလျောက် Sync က အလုပ်လုပ်ပြီး Cloud ဒေတာ ရနေပေမယ့် နောက်ဆုံး Sync အချိန်က ကိုယ်တိုင် Sync လုပ်ခဲ့တဲ့ အချိန်မှာပဲ ရပ်နေလို့ Sync မလုပ်ဘူးလို့ ထင်ရခဲ့ပါတယ်။",
      "ဘယ်လို ပြင်ဆင်ထားပေးခဲ့လဲ — အလိုအလျောက် Sync အောင်ပြီး Cloud ဒေတာ အသစ်ရတိုင်း နောက်ဆုံး Sync အချိန်ကို အဲဒီအချိန်နဲ့ အသစ်ပြပေးပါမည်။ စက်ထဲ သိမ်းထားတဲ့ ဒေတာပဲ ပြနေချိန်၊ Cloud ဒေတာ မရသေးချိန်မှာတော့ အချိန်ကို မရွှေ့ပါ။",
      "စမ်းသပ်စစ်ဆေးမှု ရလဒ် — အလိုအလျောက် Sync အောင်ရင် အချိန်ရွှေ့တာ၊ သိမ်းထားတဲ့ဒေတာ/မအောင်ရင် မရွှေ့တာကို စမ်းသပ်ချက်အားလုံးနဲ့ build နဲ့အတူ စစ်ဆေးထားပါသည်။ ဖုန်းအစစ်မှာ ထပ်စစ်ဖို့ လိုပါသေးသည်။",
],
  changesEn: [
      "Root cause — automatic sync was working and Cloud data kept arriving, but the last Sync time stayed frozen at the last manual sync, so it looked as if sync had stopped.",
      "How it was fixed — whenever automatic sync succeeds and fresh Cloud data arrives, the last Sync time now moves to that moment. It never moves while only data saved on this device is shown, or while Cloud data could not be fetched yet.",
      "Verification — moving the time on a live automatic pull, and never moving it for saved-on-device or failed pulls, was checked alongside the full test suite and the build. A real-phone check is still needed.",
],
  changesTh: [],
  changesZh: [],
};
