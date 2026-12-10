export const ACCOUNT_DELETION_GRACE_DAYS = 90;
export const ACCOUNT_DELETION_GRACE_MS = ACCOUNT_DELETION_GRACE_DAYS * 24 * 60 * 60 * 1000;

export const DELETED_USER_LABEL = {
  my: 'ဖျက်သိမ်းထားသော အသုံးပြုသူ',
  en: 'Deleted User',
} as const;

export interface DeletionSchedule {
  deletionRequestedAt: string;
  deletionScheduledFor: string;
  deletionScheduledMs: number;
}

export function computeDeletionSchedule(nowMs: number = Date.now()): DeletionSchedule {
  const scheduledMs = nowMs + ACCOUNT_DELETION_GRACE_MS;
  return {
    deletionRequestedAt: new Date(nowMs).toISOString(),
    deletionScheduledFor: new Date(scheduledMs).toISOString(),
    deletionScheduledMs: scheduledMs,
  };
}

export function getDeletionHoldRemainingDays(
  scheduledForIso?: string | null,
  nowMs: number = Date.now(),
): number {
  if (!scheduledForIso) return ACCOUNT_DELETION_GRACE_DAYS;
  const target = Date.parse(scheduledForIso);
  if (Number.isNaN(target)) return ACCOUNT_DELETION_GRACE_DAYS;
  const diff = target - nowMs;
  if (diff <= 0) return 0;
  return Math.ceil(diff / (24 * 60 * 60 * 1000));
}

export function isDeletionHoldExpired(
  scheduledForIso?: string | null,
  nowMs: number = Date.now(),
): boolean {
  if (!scheduledForIso) return false;
  const target = Date.parse(scheduledForIso);
  if (Number.isNaN(target)) return false;
  return nowMs >= target;
}

export interface WalletOwnershipInspectionInput {
  id: string;
  name?: string;
  nameEn?: string;
  isShared?: boolean;
  sharedWith?: unknown[];
  sharedDocId?: string;
  hasCloudSharedDoc?: boolean;
}

export function classifyOwnedSharedWallets(
  wallets: WalletOwnershipInspectionInput[],
  currentUserEmail?: string | null,
): {
  activeMemberWallets: string[];
  soloSharedWallets: Array<{ id: string; name: string }>;
} {
  const selfLower = (currentUserEmail || '').trim().toLowerCase();
  const activeMemberWallets: string[] = [];
  const soloSharedWallets: Array<{ id: string; name: string }> = [];

  for (const w of wallets) {
    const label = w.name || w.nameEn || w.id;
    const rawMembers = Array.isArray(w.sharedWith) ? w.sharedWith : [];
    const otherMembers = rawMembers.filter((m): m is string => {
      if (typeof m !== 'string') return false;
      const clean = m.trim().toLowerCase();
      return clean.includes('@') && clean !== selfLower;
    });

    if (otherMembers.length > 0) {
      activeMemberWallets.push(label);
    } else if (w.isShared || w.sharedDocId || w.hasCloudSharedDoc) {
      soloSharedWallets.push({ id: w.id, name: label });
    }
  }

  return { activeMemberWallets, soloSharedWallets };
}

export const ACCOUNT_DELETION_POLICY = {
  my: {
    title: 'အကောင့်ဖျက်သိမ်းခြင်းဆိုင်ရာ မူဝါဒ (Account Deletion Policy)',
    intro:
      'NgweSarYin (https://dev.ngwesaryin.cc.cd) အသုံးပြုသူများသည် မိမိတို့၏ အကောင့်နှင့် ကိုယ်ပိုင်ငွေစာရင်း အချက်အလက်များကို အချိန်မရွေး ဖျက်သိမ်းပိုင်ခွင့် ရှိပါသည်။ တစ်ဦးချင်းသာမက အဖွဲ့လိုက် မျှဝေသုံးစွဲထားသော ငွေစာရင်းများ မပျက်စီးစေရန် အောက်ပါအဆင့်များအတိုင်း ဆောင်ရွက်ရပါမည်။',
    sections: [
      {
        heading: '၁။ မျှဝေထားသော စာရင်းများအတွက် စီမံခန့်ခွဲခွင့် လွှဲပြောင်းခြင်း (Pre-Deletion Requirement)',
        bullets: [
          'အဖွဲ့လိုက် စာရင်းပိုင်ရှင် (Shared Ledger Owner): သင်သည် အခြားအဖွဲ့ဝင်များနှင့် မျှဝေသုံးစွဲနေသော စာရင်းတစ်ခုခု၏ ပိုင်ရှင် (Owner) ဖြစ်ပါက အကောင့်ဖျက်သိမ်းခြင်း မပြုလုပ်မီ သက်ဆိုင်ရာ စာရင်း၏ စီမံခန့်ခွဲခွင့် (Ownership / Admin Rights) ကို အခြားအဖွဲ့ဝင်တစ်ဦးထံသို့ ဦးစွာ လွှဲပြောင်းပေးရမည်။ (အဖွဲ့ဝင် အခြားသူမရှိသည့် တစ်ဦးတည်း Shared Ledger ဖြစ်ပါက စာရင်းတစ်ခုလုံးကို တစ်ပါတည်း ဖျက်သိမ်းရန် အတည်ပြုနိုင်ပါသည်။)',
          'အဖွဲ့ဝင် (Member): သင်သည် အဖွဲ့ဝင်အဖြစ်သာ ပါဝင်ထားသူဖြစ်ပါက မျှဝေထားသော စာရင်းများမှ ထွက်ခွာပြီး အကောင့်ဖျက်သိမ်းနိုင်ပါသည်။ သင်ထည့်သွင်းခဲ့သော ငွေစာရင်းမှတ်တမ်းများသည် အဖွဲ့၏ စာရင်းထဲတွင် မပျက်စီးဘဲ ဆက်လက်ကျန်ရှိနေမည် ဖြစ်ပါသည်။',
          'ဒေတာ Export ထုတ်ယူခြင်း: အကောင့်မဖျက်မီ CSV, Excel, PDF သို့မဟုတ် JSON ဖြင့် စာရင်းများကို Export ကူးယူသိမ်းဆည်းထားရန် အကြံပြုအပ်ပါသည်။',
        ],
      },
      {
        heading: '၂။ ၃ လ (ရက်ပေါင်း ၉၀) စောင့်ဆိုင်းကာလ (90-Day Grace Period)',
        bullets: [
          'အကောင့်ဖျက်သိမ်းရန် အတည်ပြုပြီးသည်နှင့် သင်၏အကောင့်ကို ယာယီပိတ်သိမ်း (Deactivate / Suspended) လိုက်မည်ဖြစ်ပြီး စနစ်အတွင်း အခြားသူများ မြင်တွေ့ရတော့မည် မဟုတ်ပါ။',
          'ငွေစာရင်းနှင့် စာရင်းစစ်ဆိုင်ရာ လုံခြုံရေးအရ အတည်ပြုသည့်နေ့မှစ၍ ၃ လ (ရက်ပေါင်း ၉၀) အထိ ဒေတာများကို စနစ်အတွင်း ခေတ္တထိန်းသိမ်းထားမည် ဖြစ်ပါသည်။',
          'ထို ၃ လအတွင်း အကောင့်ပြန်လည်ရယူလိုပါက ပြန်လည်ဝင်ရောက် (Login) ၍ ဖျက်သိမ်းမှုကို ပယ်ဖျက်နိုင်ပါသည်။ ရက်ပေါင်း ၉၀ ပြည့်မြောက်ပြီးပါက အကောင့်နှင့် ဒေတာအားလုံးကို စနစ်မှ အပြီးတိုင် ဖျက်သိမ်းသွားမည်ဖြစ်ပြီး ပြန်လည်ရယူနိုင်တော့မည် မဟုတ်ပါ။',
        ],
      },
      {
        heading: '၃။ ဖျက်သိမ်းမည့် အချက်အလက်များနှင့် ချန်လှပ်ထားမည့် အချက်အလက်များ',
        bullets: [
          'အပြီးတိုင် ဖျက်သိမ်းမည့် ဒေတာများ: သင်၏ ကိုယ်ရေးအချက်အလက်များ (အမည်၊ အီးမေးလ်) နှင့် သင်တစ်ဦးတည်း သီးသန့်မှတ်တမ်းတင်ထားသော ကိုယ်ပိုင်ငွေစာရင်းများ (Personal Ledgers)၊ ဘတ်ဂျက်များ အားလုံး ရက်ပေါင်း ၉၀ ပြည့်ပြီးနောက် အပြီးတိုင် ပျက်ပြယ်သွားပါမည်။',
          'ဆက်လက်ထိန်းသိမ်းထားမည့် ဒေတာများ: အဖွဲ့လိုက် မျှဝေထားသော စာရင်းများအတွင်း သင်လုပ်ဆောင်ခဲ့သည့် ငွေစာရင်းမှတ်တမ်းများ (Audit Logs & Transactions) ကို အဖွဲ့၏ စာရင်းဇယား မှန်ကန်မှု မပျက်စီးစေရန် အမည်ဖျောက်၍ ("ဖျက်သိမ်းထားသော အသုံးပြုသူ / Deleted User" အဖြစ်) ဆက်လက်ထိန်းသိမ်းထားမည် ဖြစ်ပါသည်။',
        ],
      },
    ],
  },
  en: {
    title: 'Account Deletion Policy',
    intro:
      'At NgweSarYin (https://dev.ngwesaryin.cc.cd), users have full control over their personal accounts and financial records. To protect shared financial ledgers and prevent accidental data loss, account deletion follows a structured, multi-step process.',
    sections: [
      {
        heading: '1. Ownership Transfer for Shared Ledgers (Prerequisite)',
        bullets: [
          'Shared Ledger Owners: If you own or manage any shared ledgers with active members, you must manually transfer Ownership/Administrative rights to another member before the system allows you to proceed with account deletion. (If you are the sole member of a shared ledger, you may confirm permanent deletion of that workspace together with your account.)',
          'Shared Ledger Members: If you are a participant in a shared ledger, deleting your account will remove your access, while the financial entries you contributed will remain intact within the group ledger to preserve accounting integrity.',
          'Data Export: Before initiating deletion, we strongly recommend exporting your personal financial records in CSV, Excel, PDF, or JSON format.',
        ],
      },
      {
        heading: '2. 3-Month (90-Day) Grace Period',
        bullets: [
          'Once you verify your identity and confirm account deletion, your account is immediately deactivated (suspended) and hidden from active workspaces.',
          'To safeguard against accidental deletion and accommodate quarterly accounting audits, your account and personal data are held in a secure, inactive state for 3 months (90 days).',
          'You may cancel the deletion request and restore your account at any time during this 90-day period by logging back in. After 90 days, your account and personal records are permanently purged and cannot be recovered.',
        ],
      },
      {
        heading: '3. Data Deletion vs. Retention',
        bullets: [
          'Permanently Deleted Data: Your profile details (name, email) and all private, individual financial records (Personal Ledgers), budgets, and settings are permanently erased after the 90-day grace period.',
          'Retained Shared Records: Transaction entries and audit logs contributed to shared group ledgers are retained for the remaining members, with your personal profile anonymized (displayed as "Deleted User").',
        ],
      },
    ],
  },
} as const;
