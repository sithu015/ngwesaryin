// [v7.6.64] Heading explanations behind an info icon (30 pairs).
//
// Source-text assertions (the repo pattern: components have no test
// renderer; layout behaviour is verified by renders). Source reads
// use `new URL` — NO path comparisons.
//
// Locked in here:
// - ONE shared implementation (HeadingInfo.tsx): useHeadingInfo()
//   per-heading open state + HeadingInfoButton, 44px tap target,
//   lucide Info, outline closed / filled open, light/dark tone.
// - Exactly 30 usages, one per verified pair, each with its own
//   hook (opening one never opens another); explanation strings
//   stay VERBATIM (same my+en ternaries) in their existing style,
//   gated on the heading's own open state.
// - Excluded pairs stay out: AdminPanel and modal title subtitles
//   are NOT converted; warnings, errors, field hints and
//   empty-state text are never gated on an info icon.
// - [v7.6.66] A 31st pair joined: the split heading in
//   SplitEditor.tsx (Notice A); the other two split-out sections
//   still carry no pair.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

function src(rel: string): string {
  return readFileSync(new URL(rel, import.meta.url), 'utf8');
}

const SHARED = src('../../components/HeadingInfo.tsx');

// file (relative to this test) -> expected button count.
// 20 files with one pair, DebtsView 3, DataManagementView 4,
// VehiclesView 4: 20 + 3 + 4 + 4 = 31.
const PAIRS: Record<string, number> = {
  '../../components/PlansTab.tsx': 1,
  '../../components/AccountModal.tsx': 1,
  '../../components/BudgetModal.tsx': 1,
  '../../components/CategoriesView.tsx': 1,
  '../../components/DailySpendingLimitCard.tsx': 1,
  '../../components/DataManagementView.tsx': 4,
  '../../components/DebtsView.tsx': 3,
  '../../components/EducationView.tsx': 1,
  '../../components/FeedbackView.tsx': 1,
  '../../components/ItemPriceAnalyticsView.tsx': 1,
  '../../components/ItemPriceHistoryModal.tsx': 1,
  '../../components/NotificationModal.tsx': 1,
  '../../components/SavingsPots.tsx': 1,
  '../../components/SmartCalendarCard.tsx': 1,
  '../../components/transaction-modal/SplitEditor.tsx': 1,
  '../../components/SpendingComparisonView.tsx': 1,
  '../../components/WalletModal.tsx': 1,
  '../../components/WalletsView.tsx': 1,
  '../../components/vehicles/AddFuelModal.tsx': 1,
  '../../components/vehicles/AddMaintenanceModal.tsx': 1,
  '../../components/vehicles/AddTirePressureModal.tsx': 1,
  '../../components/vehicles/AddVehicleModal.tsx': 1,
  '../../components/vehicles/VehiclesView.tsx': 4,
};

// Every hook variable, with the file that owns it: opening one
// heading must never open another, so each pair has its own state.
const HOOKS: Record<string, string[]> = {
  '../../components/PlansTab.tsx': ['plansInfo'],
  '../../components/AccountModal.tsx': ['accountSyncInfo'],
  '../../components/BudgetModal.tsx': ['budgetFormInfo'],
  '../../components/CategoriesView.tsx': ['categoryFormInfo'],
  '../../components/DailySpendingLimitCard.tsx': ['dailyLimitInfo'],
  '../../components/DataManagementView.tsx': ['dangerZoneInfo', 'backupInfo', 'csvImportInfo', 'premiumCodeInfo'],
  '../../components/DebtsView.tsx': ['debtsHeaderInfo', 'receivableInfo', 'payableInfo'],
  '../../components/EducationView.tsx': ['educationInfo'],
  '../../components/FeedbackView.tsx': ['feedbackInfo'],
  '../../components/ItemPriceAnalyticsView.tsx': ['priceCompareInfo'],
  '../../components/ItemPriceHistoryModal.tsx': ['priceHistoryInfo'],
  '../../components/NotificationModal.tsx': ['notificationsInfo'],
  '../../components/SavingsPots.tsx': ['savingsPotsInfo'],
  '../../components/SmartCalendarCard.tsx': ['smartCalendarInfo'],
  '../../components/transaction-modal/SplitEditor.tsx': ['splitInfo'],
  '../../components/SpendingComparisonView.tsx': ['comparisonInfo'],
  '../../components/WalletModal.tsx': ['walletFormInfo'],
  '../../components/WalletsView.tsx': ['exchangeRatesInfo'],
  '../../components/vehicles/AddFuelModal.tsx': ['fuelInfo'],
  '../../components/vehicles/AddMaintenanceModal.tsx': ['maintenanceInfo'],
  '../../components/vehicles/AddTirePressureModal.tsx': ['tirePressureInfo'],
  '../../components/vehicles/AddVehicleModal.tsx': ['addVehicleInfo'],
  '../../components/vehicles/VehiclesView.tsx': ['vehicleHeroInfo', 'mileageInfo', 'lifespanInfo', 'tireFeatureInfo'],
};

function countOccurrences(text: string, needle: string): number {
  return text.split(needle).length - 1;
}

describe('heading info icon — shared implementation (v7.6.64)', () => {
  it('one shared component owns the pattern', () => {
    expect(SHARED).toContain('export function useHeadingInfo');
    expect(SHARED).toContain('export function HeadingInfoButton');
    expect(SHARED).toContain("import { Info } from 'lucide-react'");
    // 44px tap target.
    expect(SHARED).toContain('w-11 h-11');
    // Outline closed / filled open: the open button carries a
    // filled disc background behind the outline icon.
    expect(SHARED).toContain('bg-white text-slate-900');
    expect(SHARED).toContain('bg-slate-900 text-white');
    expect(SHARED).toContain('aria-expanded={info.open}');
    // Light default / dark tone for dark or coloured headers.
    expect(SHARED).toContain("tone?: 'light' | 'dark'");
    expect(SHARED).toContain("tone = 'light'");
    // Per-heading state lives in the heading's own component:
    // no global/shared open state.
    expect(SHARED).not.toContain('createContext');
    expect(SHARED).not.toContain('let open');
  });

  it('no other file defines its own copy of the pattern', () => {
    for (const rel of Object.keys(PAIRS)) {
      const text = src(rel);
      expect(text).not.toContain('function useHeadingInfo');
      expect(text).not.toContain('function HeadingInfoButton');
    }
  });

  it('exactly 31 usages across the 23 converted files', () => {
    let total = 0;
    for (const [rel, expected] of Object.entries(PAIRS)) {
      const text = src(rel);
      const found = countOccurrences(text, '<HeadingInfoButton');
      expect(found, rel).toBe(expected);
      total += found;
    }
    expect(total).toBe(31);
  });

  it('every pair has its own hook, button and open-gate', () => {
    for (const [rel, hooks] of Object.entries(HOOKS)) {
      const text = src(rel);
      expect(countOccurrences(text, 'useHeadingInfo()'), rel).toBe(hooks.length);
      for (const hook of hooks) {
        expect(text, `${rel} ${hook}`).toContain(`const ${hook} = useHeadingInfo();`);
        expect(text, `${rel} ${hook}`).toContain(`<HeadingInfoButton info={${hook}}`);
        expect(text, `${rel} ${hook}`).toContain(`{${hook}.open && (`);
      }
    }
  });

  it('dark headers use the dark tone (9 pairs)', () => {
    const darkFiles = [
      '../../components/NotificationModal.tsx',
      '../../components/ItemPriceHistoryModal.tsx',
      '../../components/EducationView.tsx',
      '../../components/FeedbackView.tsx',
      '../../components/vehicles/AddVehicleModal.tsx',
      '../../components/vehicles/AddFuelModal.tsx',
      '../../components/vehicles/AddMaintenanceModal.tsx',
      '../../components/vehicles/AddTirePressureModal.tsx',
    ];
    let dark = 0;
    for (const rel of Object.keys(PAIRS)) {
      dark += countOccurrences(src(rel), 'tone="dark"');
    }
    expect(dark).toBe(9);
    for (const rel of darkFiles) {
      expect(src(rel), rel).toContain('tone="dark"');
    }
    // The VehiclesView hero (dark gradient) is the 9th dark pair.
    expect(countOccurrences(src('../../components/vehicles/VehiclesView.tsx'), 'tone="dark"')).toBe(1);
  });

  it('explanation strings stay verbatim (my+en ternaries, existing style)', () => {
    const verbatim: Array<[string, string]> = [
      ['../../components/NotificationModal.tsx', 'အကြွေး ရက်လွန်၊ ဘတ်ဂျက် လွန်နှင့် ယာဉ်ထိန်းသိမ်းမှု သတိပေးချက်များ'],
      ['../../components/NotificationModal.tsx', 'Debts, Budget Limits, and Maintenance Alerts'],
      ['../../components/ItemPriceHistoryModal.tsx', 'အရင်ဝယ်ခဲ့သည့် ရက်စွဲ၊ ဈေးနှုန်းများနှင့် ဈေးတက်/ကျ နှိုင်းယှဉ်ချက်များကို ကြည့်ရှုပါ'],
      ['../../components/SmartCalendarCard.tsx', 'ရက်စွဲအလိုက် ဝင်၊ ထွက်၊ ကျန် — ကျပ်ဂဏန်း အပြည့်အစုံ'],
      ['../../components/SmartCalendarCard.tsx', 'ရက်စွဲအလိုက် ဝင်၊ ထွက်၊ ကျန် — သိန်းဂဏန်းဖြင့် (×100,000)'],
      ['../../components/PlansTab.tsx', 'လူကြီးမင်း၏ လိုအပ်ချက်နှင့်ကိုက်ညီသော အစီအစဉ်ကို ရွေးချယ်အသုံးပြုနိုင်ပါသည်'],
      ['../../components/vehicles/AddVehicleModal.tsx', 'ဆီစားနှုန်းနှင့် ထိန်းသိမ်းမှု မှတ်တမ်းများအတွက်'],
      ['../../components/WalletsView.tsx', 'လက်ရှိ ခန့်မှန်း ပေါက်ဈေးများဖြစ်ပြီး Wallet တစ်ခုချင်းစီတွင် စိတ်ကြိုက် ပြင်ဆင်နိုင်ပါသည်'],
      ['../../components/DailySpendingLimitCard.tsx', 'တစ်ရက်လျှင် အများဆုံး သုံးစွဲလိုသည့် ပမာဏ (MMK)'],
      ['../../components/AccountModal.tsx', 'ဒေတာများ မပျောက်ပျက်စေရန် Cloud ပေါ်တွင် သိမ်းဆည်းပါ'],
      ['../../components/vehicles/VehiclesView.tsx', 'ဆီထည့်စာရင်း၊ ဆီစားနှုန်း (km/L)၊ ဆီဈေးနှုန်း အတက်အကျ'],
      ['../../components/EducationView.tsx', '၅၀/၃၀/၂၀ စည်းမျဉ်း'],
      ['../../components/FeedbackView.tsx', 'Ngwe Manager ကို အသုံးပြုသူများ၏ အကြံပြုချက်များ'],
      ['../../components/transaction-modal/SplitEditor.tsx', 'အမည်မထည့်ထားသော တန်းသည် စုစုပေါင်းငွေတွင် ပါဝင်ပြီး ကဏ္ဍခွဲရေးအဖြစ် သိမ်းဆည်းပါသည်။ သို့သော် ပစ္စည်းအမည် မပါသဖြင့် ဆိုင်မီနူးနှင့် ဈေးနှိုင်းယှဉ်တို့တွင် ပါဝင်မည် မဟုတ်ပါ။'],
      ['../../components/transaction-modal/SplitEditor.tsx', 'An unnamed row still counts in the record total and is saved as part of the split. But without an item name it will not appear on a shop menu or in price comparison.'],
    ];
    for (const [rel, fragment] of verbatim) {
      expect(src(rel), `${rel}: ${fragment.slice(0, 24)}`).toContain(fragment);
    }
    // Existing explanation styles are kept (classes unchanged).
    expect(src('../../components/NotificationModal.tsx')).toContain('text-emerald-100/90');
    expect(src('../../components/ItemPriceHistoryModal.tsx')).toContain('text-xs text-slate-300 mt-0.5');
    expect(src('../../components/SmartCalendarCard.tsx')).toContain('text-[11px] text-slate-500 font-medium');
  });

  it('excluded pairs stay out: AdminPanel and modal subtitles are NOT converted', () => {
    expect(src('../../components/AdminPanel.tsx')).not.toContain('HeadingInfo');
    expect(src('../../components/AdminPanel.tsx')).not.toContain('useHeadingInfo');
    // [v7.6.96] TransactionModal has exactly ONE heading pair:
    // the entry-form pot heading, using the shared implementation
    // like SplitEditor's. No other heading in the modal is converted.
    expect(src('../../components/TransactionModal.tsx')).toContain('const potTransferInfo = useHeadingInfo();');
    expect(src('../../components/TransactionModal.tsx')).toContain('<HeadingInfoButton info={potTransferInfo}');
    expect(src('../../components/TransactionModal.tsx').split('<HeadingInfoButton').length - 1).toBe(1);
    // [v7.6.65] The split-out sections carried no heading pair.
    // [v7.6.66] SplitEditor gained the split-heading pair (Notice A);
    // the other two split-out sections still carry none.
    expect(src('../../components/transaction-modal/CategoryPickerSection.tsx')).not.toContain('HeadingInfo');
    expect(src('../../components/transaction-modal/ShoppingItemsSection.tsx')).not.toContain('HeadingInfo');
  });

  it('heading text is unchanged beside every button', () => {
    // Spot checks: the heading ternary sits immediately beside the
    // button in the same row (button added, heading untouched).
    expect(src('../../components/PlansTab.tsx')).toContain('Guest / Free / Premium ဝန်ဆောင်မှု အဆင့်များ');
    expect(src('../../components/NotificationModal.tsx')).toContain('အသိပေးချက်များ');
    expect(src('../../components/SmartCalendarCard.tsx')).toContain("pick('စာရင်းပြက္ခဒိန်ချုပ်', 'Smart Calendar Summary', lang)");
    expect(src('../../components/vehicles/VehiclesView.tsx')).toContain("pick('ယာဉ်စီမံခန့်ခွဲမှု', 'Vehicle & Fleet Management', lang)");
    expect(src('../../components/EducationView.tsx')).toContain('ငွေကြေး၊ အကြွေးနှင့် ဘဝတက်လမ်း လမ်းညွှန်များ');
  });
});
