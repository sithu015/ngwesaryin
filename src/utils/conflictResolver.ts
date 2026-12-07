/**
 * [v6.15.0] Conflict resolution engine — v7.0 S2/S3/S4.
 *
 * Purpose:
 *   Detect ONLY genuine concurrent multi-device conflicts where cloud overwrote
 *   a user-edited local record, ignoring untouched factory seeds, legacy zero-timestamp
 *   records, and app-supplied translation/internal metadata changes.
 */

import { safeGetItem, safeSetItem, safeRemoveItem } from './storage';
import { generateEntityId } from './identity';
import type { Lang } from './i18n';
import { textOf, pick } from './i18nText';

type LocalizedLabel = { my: string; en: string; th?: string; zh?: string };

const ENTITY_LABELS: Record<string, LocalizedLabel> = {
  transactions: { my: '🧾 စာရင်းမှတ်တမ်း', en: '🧾 Transaction', th: '🧾 รายการ', zh: '🧾 账目' },
  wallets: { my: '👛 ပိုက်ဆံအိတ်', en: '👛 Wallet', th: '👛 กระเป๋าเงิน', zh: '👛 钱包' },
  categories: { my: '🏷️ ကဏ္ဍ', en: '🏷️ Category', th: '🏷️ หมวดหมู่', zh: '🏷️ 分类' },
  debts: { my: '🤝 အကြွေး', en: '🤝 Debt', th: '🤝 หนี้สิน', zh: '🤝 债务' },
  budgets: { my: '🎯 ဘတ်ဂျက်', en: '🎯 Budget', th: '🎯 งบประมาณ', zh: '🎯 预算' },
  savingsTargets: { my: '🏺 စုဗူး / ပန်းတိုင်', en: '🏺 Savings Goal', th: '🏺 เป้าหมายการออม', zh: '🏺 储蓄目标' },
  shops: { my: '🏪 ဆိုင်', en: '🏪 Shop', th: '🏪 ร้านค้า', zh: '🏪 商店' },
  vehicles: { my: '🚗 ယာဉ်', en: '🚗 Vehicle', th: '🚗 ยานพาหนะ', zh: '🚗 车辆' },
  fuelLogs: { my: '⛽ ဆီဖြည့်မှတ်တမ်း', en: '⛽ Fuel Log', th: '⛽ บันทึกน้ำมัน', zh: '⛽ 加油记录' },
  vehicleMaintenance: { my: '🔧 ပြုပြင်ထိန်းသိမ်းမှု', en: '🔧 Maintenance', th: '🔧 การบำรุงรักษา', zh: '🔧 保养记录' },
  tirePressureLogs: { my: '🛞 တာယာလေပေါင်', en: '🛞 Tire Pressure', th: '🛞 ลมยาง', zh: '🛞 胎压记录' },
};

const FIELD_LABELS: Record<string, LocalizedLabel> = {
  amount: { my: 'ပမာဏ', en: 'Amount', th: 'จำนวนเงิน', zh: '金额' },
  date: { my: 'ရက်စွဲ', en: 'Date', th: 'วันที่', zh: '日期' },
  note: { my: 'မှတ်ချက်', en: 'Note', th: 'หมายเหตุ', zh: '备注' },
  category: { my: 'ကဏ္ဍ', en: 'Category', th: 'หมวดหมู่', zh: '分类' },
  categoryId: { my: 'ကဏ္ဍ', en: 'Category', th: 'หมวดหมู่', zh: '分类' },
  subCategoryId: { my: 'ကဏ္ဍခွဲ', en: 'Sub-category', th: 'หมวดหมู่ย่อย', zh: '子分类' },
  subCategories: { my: 'ကဏ္ဍခွဲများ', en: 'Sub-categories', th: 'หมวดหมู่ย่อย', zh: '子分类' },
  type: { my: 'အမျိုးအစား', en: 'Type', th: 'ประเภท', zh: '类型' },
  walletId: { my: 'ပိုက်ဆံအိတ်', en: 'Wallet', th: 'กระเป๋าเงิน', zh: '钱包' },
  name: { my: 'အမည်', en: 'Name', th: 'ชื่อ', zh: '名称' },
  nameEn: { my: 'အမည် (English)', en: 'Name (English)', th: 'ชื่อ (อังกฤษ)', zh: '名称（英文）' },
  personName: { my: 'လူအမည် / အဖွဲ့', en: 'Person / Contact', th: 'ชื่อบุคคล', zh: '联系人' },
  balance: { my: 'လက်ကျန်', en: 'Balance', th: 'ยอดคงเหลือ', zh: '余额' },
  initialBalance: { my: 'အစ လက်ကျန်', en: 'Opening balance', th: 'ยอดยกมา', zh: '期初余额' },
  title: { my: 'ခေါင်းစဉ်', en: 'Title', th: 'หัวข้อ', zh: '标题' },
  content: { my: 'အကြောင်းအရာ', en: 'Content', th: 'รายละเอียด', zh: '内容' },
  totalAmount: { my: 'စုစုပေါင်း', en: 'Total', th: 'รวมทั้งหมด', zh: '总金额' },
  paidAmount: { my: 'ပေးဆပ်ပြီး', en: 'Paid amount', th: 'จ่ายแล้ว', zh: '已还金额' },
  remainingAmount: { my: 'ကျန်ငွေ', en: 'Remaining', th: 'ยอดคงเหลือ', zh: '剩余金额' },
  dueDate: { my: 'ပေးရမည့်ရက်', en: 'Due date', th: 'วันครบกำหนด', zh: '到期日' },
  isSettled: { my: 'ဆပ်ပြီးအခြေအနေ', en: 'Settled', th: 'ปิดยอดแล้ว', zh: '已结清' },
  isPaid: { my: 'ပေးပြီး', en: 'Paid', th: 'ชำระแล้ว', zh: '已付' },
  currency: { my: 'ငွေကြေး', en: 'Currency', th: 'สกุลเงิน', zh: '货币' },
  exchangeRate: { my: 'ငွေလဲနှုန်း', en: 'Exchange rate', th: 'อัตราแลกเปลี่ยน', zh: '汇率' },
  includeInTotals: { my: 'စုစုပေါင်းတွင် ထည့်တွက်', en: 'Include in totals', th: 'รวมในยอดรวม', zh: '计入总额' },
  limit: { my: 'သတ်မှတ်ပမာဏ', en: 'Budget limit', th: 'วงเงินงบประมาณ', zh: '预算上限' },
  targetAmount: { my: 'ပန်းတိုင်ပမာဏ', en: 'Target amount', th: 'จำนวนเป้าหมาย', zh: '目标金额' },
  shopName: { my: 'ဆိုင်အမည်', en: 'Shop', th: 'ร้านค้า', zh: '商店' },
  phones: { my: 'ဖုန်းနံပါတ်များ', en: 'Phone numbers', th: 'เบอร์โทรศัพท์', zh: '电话号码' },
  addresses: { my: 'လိပ်စာများ', en: 'Addresses', th: 'ที่อยู่', zh: '地址' },
  items: { my: 'ပစ္စည်းစာရင်း', en: 'Items', th: 'รายการสินค้า', zh: '商品清单' },
  splits: { my: 'ခွဲဝေမှတ်တမ်း', en: 'Split items', th: 'รายการแยกหมวด', zh: '拆分明细' },
  repayments: { my: 'ဆပ်ငွေမှတ်တမ်း', en: 'Repayments', th: 'ประวัติการชำระ', zh: '还款记录' },
  icon: { my: 'အိုင်ကွန်', en: 'Icon', th: 'ไอคอน', zh: '图标' },
  color: { my: 'အရောင်', en: 'Color', th: 'สี', zh: '颜色' },
  odometer: { my: 'ကီလိုမီတာ', en: 'Odometer', th: 'เลขไมล์', zh: '里程数' },
  currentOdometer: { my: 'လက်ရှိ ကီလိုမီတာ', en: 'Current odometer', th: 'เลขไมล์ปัจจุบัน', zh: '当前里程' },
  liters: { my: 'လီတာ', en: 'Litres', th: 'ลิตร', zh: '升' },
  pricePerLiter: { my: 'တစ်လီတာ ဈေး', en: 'Price / litre', th: 'ราคาต่อลิตร', zh: '每升价格' },
  cost: { my: 'ကုန်ကျစရိတ်', en: 'Cost', th: 'ค่าใช้จ่าย', zh: '费用' },
  quantity: { my: 'အရေအတွက်', en: 'Quantity', th: 'จำนวน', zh: '数量' },
  unit: { my: 'ယူနစ်', en: 'Unit', th: 'หน่วย', zh: '单位' },
  unitPrice: { my: 'တစ်ခုဈေး', en: 'Unit price', th: 'ราคาต่อหน่วย', zh: '单价' },
};

export function getEntityTypeBadge(entityType: string, lang: Lang): string {
  const lbl = ENTITY_LABELS[entityType];
  return lbl ? textOf(lbl, lang) : entityType;
}

export function getFieldLabel(key: string, lang: Lang): string {
  const lbl = FIELD_LABELS[key];
  if (lbl) return textOf(lbl, lang);
  return key
    .replace(/([A-Z])/g, ' $1')
    .replace(/^./, (s) => s.toUpperCase())
    .trim();
}

function summarizeObjectItem(item: unknown, lang: Lang): string {
  if (item === null || item === undefined) return '';
  if (typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean') {
    return String(item);
  }
  if (typeof item !== 'object') return '';
  const o = item as Record<string, unknown>;
  const pickedName =
    lang === 'en'
      ? o.nameEn || o.name || o.title
      : lang === 'th'
      ? o.nameTh || o.nameEn || o.name
      : lang === 'zh'
      ? o.nameZh || o.nameEn || o.name
      : o.name || o.nameEn || o.title;

  if (typeof pickedName === 'string' && pickedName.trim()) {
    const amt = typeof o.amount === 'number' ? ` (${o.amount.toLocaleString('en-US')})` : '';
    const price = typeof o.price === 'number' ? ` (${o.price.toLocaleString('en-US')})` : '';
    return `${pickedName.trim()}${amt || price}`;
  }
  if (typeof o.category === 'string' && typeof o.amount === 'number') {
    return `${o.category}: ${o.amount.toLocaleString('en-US')}`;
  }
  if (typeof o.phone === 'string') return o.phone;
  if (typeof o.address === 'string') return o.address;
  if (typeof o.amount === 'number') return o.amount.toLocaleString('en-US');
  const keys = Object.keys(o).filter((k) => o[k] !== null && o[k] !== undefined && typeof o[k] !== 'object');
  if (keys.length > 0) {
    return keys
      .slice(0, 2)
      .map((k) => String(o[k]))
      .join(' · ');
  }
  return pick('အချက်အလက်', 'Entry', lang);
}

export function formatConflictValue(v: unknown, lang: Lang): string {
  if (v === null || v === undefined || v === '') {
    return pick('မရှိ', 'Empty', lang);
  }
  if (typeof v === 'number') return v.toLocaleString('en-US');
  if (typeof v === 'boolean') {
    return v ? pick('ဖွင့်ထား ✓', 'Yes ✓', lang) : pick('ပိတ်ထား ✕', 'No ✕', lang);
  }
  if (Array.isArray(v)) {
    if (v.length === 0) return pick('မရှိ', 'None', lang);
    const items = v.map((el) => summarizeObjectItem(el, lang)).filter(Boolean);
    if (items.length === 0) {
      return lang === 'my' ? `အကြောင်းအရာ ${v.length} ခု` : `${v.length} item(s)`;
    }
    const preview = items.slice(0, 3).join('၊ ');
    return items.length > 3 ? `${preview} (+${items.length - 3})` : preview;
  }
  if (typeof v === 'object') {
    return summarizeObjectItem(v, lang) || pick('အသေးစိတ်ရှိသည်', 'Has details', lang);
  }
  const s = String(v);
  if (s === 'income') return pick('ဝင်ငွေ', 'Income', lang);
  if (s === 'expense') return pick('ထွက်ငွေ', 'Expense', lang);
  if (s === 'payable') return pick('ပေးရန်အကြွေး', 'Payable', lang);
  if (s === 'receivable') return pick('ရရန်အကြွေး', 'Receivable', lang);
  return s.length > 72 ? s.slice(0, 72) + '…' : s;
}

export function formatFriendlyTimestamp(ts: unknown, lang: Lang): string {
  const ms = toEpochMs(ts);
  if (ms <= 0) {
    return pick('ယခင်မှတ်တမ်း', 'Earlier', lang);
  }
  try {
    return new Date(ms).toLocaleString(lang === 'my' ? 'en-US' : lang, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return pick('ယခင်မှတ်တမ်း', 'Earlier', lang);
  }
}

export function getFriendlyRecordTitle(c: ConflictRecord, lang: Lang): string {
  const cloud = (c.cloudSnapshot || {}) as Record<string, unknown>;
  const local = (c.localSnapshot || {}) as Record<string, unknown>;
  const snap = { ...local, ...cloud };

  const primaryName =
    lang === 'en'
      ? snap.nameEn || snap.name || snap.title || snap.personName || snap.shopName || snap.plateNumber
      : lang === 'th'
      ? snap.nameTh || snap.nameEn || snap.name || snap.title || snap.personName
      : lang === 'zh'
      ? snap.nameZh || snap.nameEn || snap.name || snap.title || snap.personName
      : snap.name || snap.nameEn || snap.title || snap.personName || snap.shopName || snap.plateNumber;

  if (typeof primaryName === 'string' && primaryName.trim()) {
    if (typeof snap.totalAmount === 'number') {
      return `${primaryName.trim()} · ${snap.totalAmount.toLocaleString('en-US')}`;
    }
    return primaryName.trim();
  }

  if (typeof snap.amount === 'number') {
    const cur = typeof snap.currency === 'string' ? ` ${snap.currency}` : '';
    const datePart = typeof snap.date === 'string' && snap.date ? ` · ${snap.date}` : '';
    const notePart = typeof snap.note === 'string' && snap.note.trim() ? ` · ${snap.note.trim().slice(0, 28)}` : '';
    return `${snap.amount.toLocaleString('en-US')}${cur}${datePart}${notePart}`;
  }

  if (typeof snap.note === 'string' && snap.note.trim()) {
    return snap.note.trim().slice(0, 40);
  }
  if (typeof snap.date === 'string' && snap.date.trim()) {
    return snap.date.trim();
  }

  return pick('မှတ်တမ်းတစ်ခု', 'Saved Record', lang);
}

export interface ConflictRecord {
  id: string;              // uuid
  entityType: string;      // 'transactions' | 'wallets' | 'debts' | ...
  entityId: string;
  detectedAt: number;      // timestamp
  // The version that was in cloud (won)
  cloudVersion: number;
  cloudUpdatedAt: number;
  cloudEditedBy?: string;
  // The version we had locally (discarded from state, kept for review)
  localVersion: number;
  localUpdatedAt: number;
  localEditedBy?: string;
  // Full snapshots so the UI can show meaningful diffs
  cloudSnapshot: any;
  localSnapshot: any;
  resolved: boolean;
}

export interface ConflictDiffRow {
  key: string;
  local: unknown;
  cloud: unknown;
}

const STORAGE_KEY = 'ngwe_conflicts';
const MAX_RECORDS = 100;

// System/internal/app-translation keys that must NEVER trigger user-facing conflict alarms.
export const CONFLICT_IGNORED_KEYS = new Set([
  'id', 'userId', 'ownerId', 'ownerUid', 'version', 'updatedAt', 'createdAt',
  'createdBy', 'createdByName', 'lastEditedBy', 'lastEditedAt', 'syncedAt',
  'deletedAt', 'deviceId', 'sharedWith', 'sharedWorkspaceId', 'idempotencyKey',
  'entryDate', 'collaboratorPermissions', 'nameTh', 'nameZh', 'isDefault',
  'sortOrder', 'order', 'reconcileDelta', 'isReconcile', 'migrationSource',
]);

export function toEpochMs(value: unknown): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 ? value : 0;
  }
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) && ms > 0 ? ms : 0;
  }
  if (typeof value === 'string' && value.trim()) {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }
  if (value && typeof value === 'object') {
    const obj = value as { seconds?: unknown; toMillis?: () => number };
    if (typeof obj.toMillis === 'function') {
      const ms = obj.toMillis();
      return Number.isFinite(ms) && ms > 0 ? ms : 0;
    }
    if (typeof obj.seconds === 'number' && Number.isFinite(obj.seconds) && obj.seconds > 0) {
      return Math.round(obj.seconds * 1000);
    }
  }
  return 0;
}

export function normalizeConflictFieldValue(val: unknown): unknown {
  if (val === null || val === undefined || val === '') return null;
  if (Array.isArray(val)) {
    if (val.length === 0) return null;
    return val.map((item) => {
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        const cleaned: Record<string, unknown> = {};
        const keys = Object.keys(item as Record<string, unknown>).sort();
        for (const k of keys) {
          if (k === 'nameTh' || k === 'nameZh' || k === 'icon' || k === 'sortOrder' || k === 'order') continue;
          const nv = normalizeConflictFieldValue((item as Record<string, unknown>)[k]);
          if (nv !== null) cleaned[k] = nv;
        }
        return cleaned;
      }
      return normalizeConflictFieldValue(item);
    });
  }
  if (val && typeof val === 'object') {
    const cleaned: Record<string, unknown> = {};
    for (const k of Object.keys(val as Record<string, unknown>).sort()) {
      if (CONFLICT_IGNORED_KEYS.has(k)) continue;
      const nv = normalizeConflictFieldValue((val as Record<string, unknown>)[k]);
      if (nv !== null) cleaned[k] = nv;
    }
    return Object.keys(cleaned).length === 0 ? null : cleaned;
  }
  return val;
}

export function getMeaningfulConflictDiffs(
  localSnapshot: Record<string, unknown> | null | undefined,
  cloudSnapshot: Record<string, unknown> | null | undefined,
): ConflictDiffRow[] {
  const local = (localSnapshot || {}) as Record<string, unknown>;
  const cloud = (cloudSnapshot || {}) as Record<string, unknown>;
  const keys = [...new Set([...Object.keys(local), ...Object.keys(cloud)])].filter(
    (k) => !CONFLICT_IGNORED_KEYS.has(k),
  );
  const diffs: ConflictDiffRow[] = [];
  for (const k of keys) {
    const normLocal = normalizeConflictFieldValue(local[k]);
    const normCloud = normalizeConflictFieldValue(cloud[k]);
    if (JSON.stringify(normLocal) !== JSON.stringify(normCloud)) {
      diffs.push({ key: k, local: local[k], cloud: cloud[k] });
    }
  }
  return diffs;
}

export function isGenuineConflictRecord(c: ConflictRecord | null | undefined): boolean {
  if (!c || typeof c.entityType !== 'string' || typeof c.entityId !== 'string') return false;
  const localTs = toEpochMs(c.localUpdatedAt);
  const localVer = Number(c.localVersion) || 0;
  // Unedited app seeds / legacy zero-timestamp items are never real local user edits
  if (localTs <= 0 && localVer <= 0) return false;
  if (localTs <= 0) return false;
  return getMeaningfulConflictDiffs(c.localSnapshot, c.cloudSnapshot).length > 0;
}

function readRawQueue(): ConflictRecord[] {
  try {
    const raw = safeGetItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function readQueue(): ConflictRecord[] {
  const raw = readRawQueue();
  if (raw.length === 0) return [];
  const seenUnresolved = new Set<string>();
  const cleaned: ConflictRecord[] = [];
  let changed = false;

  for (const item of raw) {
    if (!isGenuineConflictRecord(item)) {
      changed = true;
      continue;
    }
    if (!item.resolved) {
      const k = `${item.entityType}::${item.entityId}`;
      if (seenUnresolved.has(k)) {
        changed = true;
        continue;
      }
      seenUnresolved.add(k);
    }
    cleaned.push(item);
  }

  if (changed) {
    if (cleaned.length === 0) safeRemoveItem(STORAGE_KEY);
    else writeQueue(cleaned);
  }
  return cleaned;
}

function writeQueue(records: ConflictRecord[]): void {
  try {
    safeSetItem(STORAGE_KEY, JSON.stringify(records.slice(0, MAX_RECORDS)));
  } catch (e) {
    console.warn('[conflictResolver] write failed:', e);
  }
}

function uuid(): string {
  return generateEntityId('conf');
}

/**
 * Detect genuine conflicts between a cloud snapshot array and local user-edited state.
 * Skips unedited seeds, own-device echoes, older local versions, and translation-only diffs.
 */
export function detectConflicts<T extends { id?: string; version?: number; updatedAt?: unknown; lastEditedBy?: string }>(
  entityType: string,
  prevLocal: T[],
  cloudItems: T[],
  myUid: string | null | undefined,
): number {
  if (!Array.isArray(prevLocal) || !Array.isArray(cloudItems)) return 0;
  if (!prevLocal.length || !cloudItems.length) return 0;

  const localById = new Map<string, T>();
  for (const item of prevLocal) {
    if (item && typeof item.id === 'string') localById.set(item.id, item);
  }

  const existing = readQueue();
  const existingKeys = new Set(
    existing.filter((c) => !c.resolved).map((c) => c.entityType + '::' + c.entityId),
  );

  const detected: ConflictRecord[] = [];

  for (const cloud of cloudItems) {
    if (!cloud || typeof cloud.id !== 'string') continue;
    const local = localById.get(cloud.id);
    if (!local) continue;

    const cloudVer = Number(cloud.version) || 0;
    const localVer = Number(local.version) || 0;
    if (cloudVer <= localVer) continue;   // no conflict — cloud isn't newer

    const cloudEdit = cloud.lastEditedBy || '';
    if (myUid && cloudEdit === myUid) continue;   // our own echo

    const cloudTs = toEpochMs(cloud.updatedAt);
    const localTs = toEpochMs(local.updatedAt);
    // Untouched app seeds / legacy un-timestamped cache items should hydrate cleanly without nagging
    if (localTs <= 0) continue;
    if (cloudTs > 0 && localTs <= cloudTs) continue;

    // Require at least one genuine user-facing field difference (ignore translation/meta keys)
    if (
      getMeaningfulConflictDiffs(
        local as unknown as Record<string, unknown>,
        cloud as unknown as Record<string, unknown>,
      ).length === 0
    ) {
      continue;
    }

    const key = entityType + '::' + cloud.id;
    if (existingKeys.has(key)) continue;
    existingKeys.add(key);

    detected.push({
      id: uuid(),
      entityType,
      entityId: cloud.id,
      detectedAt: Date.now(),
      cloudVersion: cloudVer,
      cloudUpdatedAt: cloudTs,
      cloudEditedBy: cloudEdit || undefined,
      localVersion: localVer,
      localUpdatedAt: localTs,
      localEditedBy: local.lastEditedBy || undefined,
      cloudSnapshot: cloud,
      localSnapshot: local,
      resolved: false,
    });
  }

  if (detected.length === 0) return 0;

  writeQueue([...detected, ...existing].slice(0, MAX_RECORDS));

  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('ngwe:conflict-detected', { detail: { count: detected.length } }),
      );
    }
  } catch {}

  if (typeof console !== 'undefined') {
    console.log('[conflictResolver] detected ' + detected.length + ' conflict(s) in ' + entityType);
  }
  return detected.length;
}

export function getConflicts(): ConflictRecord[] {
  return readQueue();
}

export function markResolved(id: string): void {
  const next = readQueue().map((c) => (c.id === id ? { ...c, resolved: true } : c));
  writeQueue(next);
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('ngwe:conflict-updated'));
    }
  } catch {}
}

export function removeConflict(id: string): void {
  writeQueue(readQueue().filter((c) => c.id !== id));
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('ngwe:conflict-updated'));
    }
  } catch {}
}

export function clearAllConflicts(): void {
  safeRemoveItem(STORAGE_KEY);
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('ngwe:conflict-updated'));
    }
  } catch {}
}
