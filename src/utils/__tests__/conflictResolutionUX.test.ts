import { describe, expect, it, beforeEach, vi } from 'vitest';

const store = vi.hoisted(() => {
  const m = new Map<string, string>();
  const ls = {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => {
      m.set(k, String(v));
    },
    removeItem: (k: string) => {
      m.delete(k);
    },
    clear: () => m.clear(),
    key: (idx: number) => Array.from(m.keys())[idx] ?? null,
    get length() {
      return m.size;
    },
  };
  (globalThis as any).localStorage = ls;
  (globalThis as any).window = globalThis;
  return m;
});

import { setStorageScope } from '../storage';
import {
  clearAllConflicts,
  detectConflicts,
  formatConflictValue,
  formatFriendlyTimestamp,
  getConflicts,
  getEntityTypeBadge,
  getFieldLabel,
  getFriendlyRecordTitle,
  getMeaningfulConflictDiffs,
} from '../conflictResolver';

beforeEach(() => {
  store.clear();
  setStorageScope('user_1');
  clearAllConflicts();
});

describe('End-User Friendly Conflict Resolution & False-Conflict Prevention', () => {
  it('never flags untouched default seed categories (nameTh/nameZh upgrades or v0/1970) as conflicts', () => {
    const localSeed: Record<string, any>[] = [
      {
        id: 'cat_charity',
        name: 'လှူဒါန်းခြင်း',
        nameEn: 'Charity & Donation',
        nameTh: 'การบริจาค / การกุศล',
        nameZh: '捐赠与慈善',
        type: 'expense',
        icon: 'Heart',
        color: '#EA580C',
        subCategories: [
          { id: 'sub_ch_1', name: 'အလှူဒါန', nameEn: 'Donations', nameTh: 'ทำบุญ', nameZh: '捐赠', icon: 'pic:charity' },
        ],
        // No updatedAt or version — factory default seed!
      },
    ];
    const cloudSaved: Record<string, any>[] = [
      {
        id: 'cat_charity',
        name: 'လှူဒါန်းခြင်း',
        nameEn: 'Charity & Donation',
        type: 'expense',
        icon: 'Heart',
        color: '#EA580C',
        version: 1,
        updatedAt: Date.parse('2026-12-02T02:13:48Z'),
        subCategories: [
          { id: 'sub_ch_1', name: 'အလှူဒါန', nameEn: 'Donations' },
        ],
      },
    ];

    const count = detectConflicts('categories', localSeed, cloudSaved, 'user_1');
    expect(count).toBe(0);
    expect(getConflicts()).toHaveLength(0);
  });

  it('skips conflicts when differences are strictly i18n/metadata fields even with timestamps', () => {
    const now = Date.now();
    const localCat: Record<string, any> = {
      id: 'cat_health',
      name: 'ကျန်းမာရေး',
      nameEn: 'Healthcare',
      nameTh: 'ยาและสุขภาพ',
      nameZh: '医药与健康',
      version: 1,
      updatedAt: now + 5000,
      subCategories: [{ id: 's1', name: 'ဆေးဝါး', nameEn: 'Medicine', nameTh: 'ยา' }],
    };
    const cloudCat: Record<string, any> = {
      id: 'cat_health',
      name: 'ကျန်းမာရေး',
      nameEn: 'Healthcare',
      version: 2,
      updatedAt: now,
      lastEditedBy: 'other_device',
      subCategories: [{ id: 's1', name: 'ဆေးဝါး', nameEn: 'Medicine' }],
    };

    expect(getMeaningfulConflictDiffs(localCat, cloudCat)).toEqual([]);
    expect(detectConflicts('categories', [localCat], [cloudCat], 'user_1')).toBe(0);
  });

  it('auto-purges stale false-positive cat_charity records already stored in localStorage', () => {
    localStorage.setItem(
      'ngwe_conflicts',
      JSON.stringify([
        {
          id: 'conf_old_1',
          entityType: 'categories',
          entityId: 'cat_charity',
          detectedAt: 1000,
          cloudVersion: 1,
          cloudUpdatedAt: 1796177628000,
          localVersion: 0,
          localUpdatedAt: 0,
          cloudSnapshot: { id: 'cat_charity', name: 'Charity' },
          localSnapshot: { id: 'cat_charity', name: 'Charity', nameTh: 'การบริจาค' },
          resolved: false,
        },
        {
          id: 'conf_old_2',
          entityType: 'categories',
          entityId: 'cat_charity',
          detectedAt: 1001,
          cloudVersion: 1,
          cloudUpdatedAt: 1796177628000,
          localVersion: 0,
          localUpdatedAt: 0,
          cloudSnapshot: { id: 'cat_charity', name: 'Charity' },
          localSnapshot: { id: 'cat_charity', name: 'Charity', nameZh: '慈善' },
          resolved: false,
        },
      ]),
    );

    expect(getConflicts()).toEqual([]);
    expect(localStorage.getItem('ngwe_conflicts')).toBeNull();
  });

  it('detects genuine multi-device concurrent edits and formats values human-readably without [object Object] or 1970', () => {
    const t0 = Date.parse('2026-12-07T08:00:00Z');
    const localTx = {
      id: 'tx_real_1',
      amount: 3500,
      currency: 'MMK',
      date: '2026-12-07',
      note: 'မနက်စာ (Device)',
      subCategories: [{ id: 's1', name: 'လက်ဖက်ရည်' }, { id: 's2', name: 'မုန့်' }],
      version: 1,
      updatedAt: t0 + 60_000,
      lastEditedBy: 'user_1',
    };
    const cloudTx = {
      id: 'tx_real_1',
      amount: 5000,
      currency: 'MMK',
      date: '2026-12-07',
      note: 'မနက်စာ (Phone 2)',
      subCategories: [{ id: 's1', name: 'ကော်ဖီ' }],
      version: 2,
      updatedAt: t0,
      lastEditedBy: 'device_2',
    };

    expect(detectConflicts('transactions', [localTx], [cloudTx], 'user_1')).toBe(1);
    const [conf] = getConflicts();
    expect(conf).toBeTruthy();

    // Verify human labels & zero [object Object] or 1/1/1970
    expect(getEntityTypeBadge(conf.entityType, 'my')).toBe('🧾 စာရင်းမှတ်တမ်း');
    expect(getFriendlyRecordTitle(conf, 'my')).toContain('5,000 MMK');
    expect(getFieldLabel('subCategories', 'my')).toBe('ကဏ္ဍခွဲများ');
    expect(getFieldLabel('amount', 'en')).toBe('Amount');

    const formattedSub = formatConflictValue(localTx.subCategories, 'my');
    expect(formattedSub).not.toContain('[object Object]');
    expect(formattedSub).toContain('လက်ဖက်ရည်');

    expect(formatFriendlyTimestamp(0, 'my')).not.toContain('1970');
    expect(formatFriendlyTimestamp(0, 'en')).toBe('Earlier');
  });
});
