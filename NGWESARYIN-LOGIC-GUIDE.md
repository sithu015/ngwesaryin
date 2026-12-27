# NgweSarYin — System Logic & Architecture Guide
**Version:** v7.7.5 (build 419)
**Purpose:** ဒီဖိုင်က App တစ်ခုလုံးရဲ့ အတွင်းပိုင်း Logic တွေ ဘယ်လို အလုပ်လုပ်နေလဲဆိုတာကို ရှင်းပြထားတာပါ။ ကုဒ်တွေ ပြင်တဲ့အခါ ဒီဖိုင်ကို အရင်ဖတ်ပါ။

**Primary engine:** PostgreSQL `/api/v2`။ Production, preview, staging နှင့် local host များသည် `VITE_DB_ENGINE=firestore` မထားပါက PostgreSQL ကို သုံးသည် (`src/lib/dbEngine.ts`)။
**Legacy engine:** Firestore။ `VITE_DB_ENGINE=firestore` မှသာ ရွေးသည်။ Firestore sync queue နှင့် security rules သည် legacy လမ်းကြောင်းအဖြစ် ကျန်ရှိသည်။

---

## 1. Data Models (အခြေခံ အချက်အလက်များ)
App ရဲ့ အခြေခံ အချက်အလက်တွေကို `src/types.ts` မှာ သတ်မှတ်ထားပါတယ်။
* **Transaction:** ဝင်ငွေ/ထွက်ငွေ မှတ်တမ်း။ `isTransfer`, `transferPairId` သုံးပြီး ငွေလွှဲမှုကို ချိတ်ဆက်ထားတယ်။
* **Wallet:** ပိုက်ဆံအိတ်။ `includeInTotals` (စုစုပေါင်းထဲ ရောမရော), `currency` (ငွေကြေး), `exchangeRate` (ငွေလဲနှုန်း), `sharedWith` (မျှဝေသူများ) ပါတယ်။
* **Vehicle:** ယာဉ်။ `currentOdometer` (လက်ရှိ မိုင်တာ) က အရေးကြီးဆုံးပါ။
* **FuelLog:** ဆီဖိုးမှတ်တမ်း။ `transactionId` နဲ့ ချိတ်ဆက်ထားတယ်။
* **VehicleMaintenance:** ပြုပြင်မှု/အပိုပစ္စည်း မှတ်တမ်း။ `license_renewal` ဆိုတဲ့ အထူး Type ပါတယ်။

---

## 2. Authentication & Cloud Sync (ချိတ်ဆက်မှု အခြေခံ)
### 2.0 Primary engine — PostgreSQL `/api/v2`
* Client သည် `functions/api/v2` proxy မှတစ်ဆင့် database API ကို ခေါ်သည်။ Production host များသည် `ngwe-prod-api` သို့၊ ကျန် host များသည် `ngwe-api` သို့ သွားသည်။
* API သည် `server/` ထဲက Hono app ဖြစ်သည်။ လမ်းကြောင်းများကို `/` နှင့် `/api/v2` နှစ်ခုလုံးတွင် တင်ထားသည်။
* Register / login သည် Ed25519 access token ပြန်ပေးသည်။ Ledger ဖတ်/ရေးတိုင်း `Authorization: Bearer` လိုသည်။ Token မရှိလျှင် `401 AUTH_REQUIRED` ပြန်သည်။
* စာရင်းငွေပမာဏကို PostgreSQL `NUMERIC(19,4)` ဖြင့် သိမ်းသည်။ `GET /api/v2/ledger/trial-balance` သည် server က ပုံစံချထားသော စာသား (`0.3000` ကဲ့သို့) ပြန်ပေးသည်။ JavaScript `Number` ဖြင့် ပြန်မပေါင်းရ။
* တစ်ဦး၏ token ဖြင့် အခြားအကောင့်၏ စာရင်းကို မဖတ်ရ၊ မရေးရ။ `workspaceOwnerId` ဖြင့် အခြားပိုင်ရှင်၏ wallet သို့ ရေးရန် ကြိုးစားလျှင် ခွင့်မရှိပါက ပယ်သည်။
* Schema ကို `server/sql/001` မှ `004` အထိ အစဉ်လိုက် အသုံးပြုသည်။

### 2.1 AuthContext (`src/context/AuthContext.tsx`)
* PostgreSQL လမ်းကြောင်းတွင် session ကို `/api/v2/auth` က ထိန်းသည်။
* **Legacy Firestore:** Login ဝင်တာနဲ့ User ရဲ့ Plan (Free/Premium) ကို Firestore ကနေ ဆွဲယူသည့် လမ်းကြောင်းသည် legacy ဖြစ်သည်။
* **Plan Check:** Premium သက်တမ်းကုန်ရင် `free` ပြောင်းတယ်။
* **syncDataToCloud / pullDataFromCloud:** Firestore legacy engine တွင်သာ Local နှင့် Firestore ကို ချိတ်သည်။

### 2.2 Real-time Listeners (`src/hooks/useCloudListeners.ts`) — legacy Firestore
* Firestore engine တွင် `onSnapshot` သုံးပြီး Collection များကို Real-time နားထောင်တယ်။
* `hasPendingWrites` စစ်ပြီး Cloud ရောက်ပြီးသား Data တွေကိုပဲ ယူတယ်။
* PostgreSQL primary engine တွင် ဤ listener များသည် အဓိက စာရင်းအရင်းအမြစ် မဟုတ်ပါ။

### 2.3 Sync Queue (`src/lib/syncQueue.ts`) — legacy Firestore offline queue
* Firestore legacy engine တွင် Network မကောင်းလို့ Write မဖြစ်ရင် queue ထဲ ခေတ္တသိမ်းထားပြီး နောက်မှ ပြန်ပို့တယ်။
* Offline ဖြစ်နေချိန် (`navigator.onLine === false`) တွင် queue ကို မလုပ်ဆောင်ပါ။
* တူညီသော id အတွက် delete ရှိနေလျှင် နောက်မှ upsert က ထို delete ကို အစားမထိုးရ (delete wins)။
* အကောင့် scope ပြောင်းလျှင် queue ကို ပြန်ဖတ်သည်။ လုပ်ဆောင်နေဆဲ ရလဒ်သည် scope အသစ်၏ queue ကို မဖျက်ရ။

---

## 3. Wallet & Transaction Logic (ပိုက်ဆံနှင့် စာရင်း)
### 3.1 Balance Calculation (`src/utils/walletBalance.ts`, `src/utils/monthBalance.ts`)
* `syncWalletsWithTransactions`: ပိုက်ဆံအိတ်လက်ကျန်ကို Transaction တွေကနေ အလိုအလျောက် တွက်တယ်။
* `calculateWalletLiveBalance` နှင့် Records လ၏ `computeMonthBalance` သည် ငွေပမာဏကို integer minor unit (NUMERIC နှင့် ကိုက်သော ၁၀၀၀၀ ပုံ) ဖြင့် ပေါင်းသည်။ `0.1 + 0.2` ကို JavaScript `Number` ဖြင့် ပေါင်းလျှင် `0.3` မဖြစ်သောကြောင့် ဖြစ်သည်။
* လအလိုက် လက်ကျန်တွင် ယနေ့လက်ကျန်မှ ထိုလ၏ net နှင့် နောက်လများ၏ net ကို နှုတ်သည်။ Transfer နှင့် reconcile စာရင်းများကို မထည့်ပါ။
* `isWalletMatch`: ပိုက်ဆံအိတ် ID တူမတူ စစ်တယ် (နာမည်တူရင် မှားနိုင်လို့ ID နဲ့ပဲ စစ်တယ်)။

### 3.2 Transaction Handling (`src/hooks/useTransactionHandlers.ts`)
* စာရင်းထည့်တဲ့အခါ ငွေလွှဲ (Transfer) ဖြစ်နေရင် Transaction ၂ ခု (အထွက်+အဝင်) ကို အလိုအလျောက် တွဲဖန်တီးတယ်။
* Vehicle နဲ့ ချိတ်ထားရင် (Fuel/Maintenance) အဲဒီမှတ်တမ်းတွေကိုပါ တစ်ပြိုင်နက် သိမ်းတယ်။

### 3.3 Multi-Currency (`src/utils/currency.ts` & `src/lib/exchangeRates.ts`)
* ငွေကြေး ၁၁ မျိုး ရှိတယ်။
* open.er-api.com ကနေ ပေါက်ဈေး (Live Rate) ကို ဆွဲတယ်။ မရရင် Default Rate ကို သုံးတယ်။
* `includeInTotals` က false ဖြစ်နေတဲ့ Wallet တွေကို Dashboard စုစုပေါင်းကနေ ဖယ်ထားတယ်။

---

## 4. Vehicle Management Logic (ကားနှင့် ဆီ) ⚠️ အရေးကြီးဆုံး
**သတိထားရမယ့် အချက် -** Vehicle Logic တွေက နေရာ ၂ ခုမှာ ရှိတယ်။ ပြင်တိုင်း ၂ ခုလုံး ပြင်ရမယ်။
1. **Standalone:** `AddFuelModal.tsx` နဲ့ `AddMaintenanceModal.tsx` (Vehicles Tab ကနေ ဝင်တာ)
2. **Embedded:** `TransactionModal.tsx` ထဲက `entryModel === 'fuel'` (သို့) `'vehicle_service'` (Main Form ကနေ ဝင်တာ)

### 4.1 Auto-Calculate (ဆီပမာဏ)
* ဆီဖိုး Form တွေမှာ `Liters` ကို ကိုယ်တိုင်ရိုက်လို့မရဘူး (Read-only)။
* `Total Cost` နဲ့ `Price per Liter` ရိုက်ထည့်လိုက်တာနဲ့ `Liters = Total Cost / Price` နဲ့ အလိုအလျောက် တွက်တယ်။

### 4.2 Odometer Validation
* မိုင်တာအသစ်က လက်ရှိကားမိုင်တာထက် ကြီးရမယ်။
* အရင်တစ်ခါ ထည့်ခဲ့တဲ့ မိုင်တာနဲ့ တူလို့မရဘူး (Double Entry ကာကွယ်ဖို့)။
* မကိုက်ရင် Alert ပေါ်ပြီး Save မဖြစ်ဘူး။

### 4.3 Price Comparison (ဈေးနှိုင်းယှဉ်မှု)
* `lastFuelLogForComparison` / `lastMaintLogForComparison` က နောက်ဆုံးထည့်ခဲ့တဲ့ မှတ်တမ်းကို ရှာတယ်။
* **Smart Sorting:** ရက်စွဲတူရင် `createdAt` (အချိန်) နဲ့ စစ်တယ်။ ဆီဆိုင်နဲ့ ဆီအမျိုးအစား တူတာကို ဦးစားပေးရှာတယ်။
* ဈေးတက်ရင် အနီ၊ ဈေးကျရင် အစိမ်း ပြတယ်။

### 4.4 Lifespan & Alerts (`src/utils/vehicleAnalytics.ts`)
* **License Renewal:** ရက်စွဲပဲ သုံးတယ်။ ကုန်ဆုံးရက် ၉၀/၃၀/၁၄/၇/၃/၀ ရက် အလိုမှာ Alert ပေးတယ်။
* **အပိုပစ္စည်းများ:** Km နဲ့ Day နှစ်မျိုးလုံး သုံးတယ်။ ၅၀%၊ ၇၅% နဲ့ ၁၀၀ km ကျန်ရင် Alert ပေးတယ်။

---

## 5. Debt & Budget Logic (အကြွေးနှင့် ဘတ်ဂျက်)
### 5.1 Debt (`src/hooks/useDebtHandlers.ts`)
* အကြွေးဆပ်တာနဲ့ Transaction တစ်ခု အလိုအလျောက် ဖန်တီးတယ်။
* အကြွေးဖျက်ရင် Transaction ပါ ဖျက်တယ်။

### 5.2 Budget (`src/components/AnalyticsView.tsx`)
* `fixed` (ပုံသေကျပ်) သို့မဟုတ် `percentage` (ဝင်ငွေ၏ %) နဲ့ တွက်တယ်။
* ၈၀% ရောက်ရင် သတိပေး၊ ၁၀၀% ကျော်ရင် အနီပြတယ်။

---

## 6. Language (i18n) & Admin Logic
### 6.1 i18n (`src/utils/i18n.ts`)
* ဘာသာစကား ၄ မျိုး (my/en/zh/th)။
* Default က မြန်မာ။ ပြန်မရှိရင် English ကို ပြတယ်။
* `ngwe_lang_picker_seen` flag နဲ့ ပထမဆုံးအကြိမ် ရွေးခိုင်းတယ်။

### 6.2 Admin Panel (`src/components/AdminPanel.tsx`)
* PostgreSQL လမ်းကြောင်းတွင် admin API ကို `/api/v2/admin` က ပေးသည်။
* **Legacy Firestore:** Real-time Data ကို `collectionGroup` နဲ့ ဆွဲသည့် လမ်းကြောင်းသည် legacy ဖြစ်သည်။
* User တွေရဲ့ Premium Expire ကို `getUserEffectivePlan` နဲ့ စစ်တယ်။ ကုန်ရင် Free ပြတယ်။

---

## 7. Critical Rules (မလုပ်ရမယ့်အရာများ)
* ❌ **JSON ကို Regex မသုံးရ** (JSON.parse ပဲ သုံးရမယ်)။
* ❌ **`endsWith()` နဲ့ Tail မရှာရ** (Regex သုံးရမယ်)။
* ❌ **Admin Internal ကိစ္စတွေမှာ Version မတင်ရ**။
* ❌ **UI ဖိုင်တွေကို String Replace နဲ့ မပြင်ရ** (အများဆုံး မှားတယ်။ ဖိုင်တစ်ခုလုံး Overwrite လုပ်တာ ပိုကောင်းတယ်)။
* ✅ **Vehicle Management ပြင်ရင် Standalone + Embedded (၂ ခုလုံး) ပြင်ရမယ်**။
* ✅ **အမြဲတမ်း FULL File ကို ဖတ်ပြီးမှ ပြင်ရမယ်**။