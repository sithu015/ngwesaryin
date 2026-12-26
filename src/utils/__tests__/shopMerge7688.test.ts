// [v7.6.89] Duplicate public-shop merge: grouping, Q3 safeguard,
// survivor choice, union rules, update-then-delete order, and the
// version-history pins (new entry on top, previous entry preserved).
//
// ROLL-PROOF HISTORICAL PINS: the fix script's test-pin roll rewrites
// previous-version literals in test files on a re-run. The previous
// entry's pins below are therefore written WITHOUT any verbatim
// previous-version literal, full title/changes literal, or
// `.toHaveLength(2)` / `.toBe(2)` length form — computed strings and
// `toBe(1 + 1)` instead — so a re-run of the script cannot corrupt
// them. (The new entry's pins use ordinary literals: they name the
// version this file ships with.)
import { describe, expect, it } from 'vitest';
import {
  assessPairCorroboration,
  buildMergePreview,
  buildMergedUpdate,
  contactCompleteness,
  duplicateGroupKey,
  executeShopMerge,
  findDuplicateGroups,
  isSafeMergeUpdatePayload,
  pickSurvivor,
  shopPhones,
  unionMenuItems,
  type MergeableShop,
  type ShopMenuItem,
} from '../shopMerge';
import { SHOP_MERGE_STRINGS } from '../../components/shops/shopMergeStrings';
import { textOf } from '../i18nText';
import {
  CURRENT_APP_VERSION,
  CURRENT_BUILD_NUMBER,
  VERSION_HISTORY,
} from '../../data/versionHistory';

function makeShop(partial: Partial<MergeableShop> & { id: string }): MergeableShop {
  return {
    name: 'Test Shop',
    phone: '',
    phones: [],
    city: '',
    addresses: [],
    note: 'pharmacy',
    shopCategory: 'health',
    addedBy: 'adder@example.com',
    addedByUid: 'uid-1',
    createdAt: 1000,
    items: [],
    ...partial,
  } as MergeableShop;
}

function menuItem(
  name: string,
  price: number,
  updatedAt: number,
  unit?: string,
): ShopMenuItem {
  return unit === undefined
    ? { name, price, updatedAt }
    : { name, price, updatedAt, unit };
}

describe('duplicate grouping (folded name + parent-only category)', () => {
  it('groups Myanmar-digit, whitespace and case variants of one name', () => {
    const a = makeShop({ id: 'a', name: 'ချယ်ရီဆေးဆိုင် (၃)' });
    const b = makeShop({ id: 'b', name: 'ချယ်ရီဆေးဆိုင်  (3)' });
    const c = makeShop({ id: 'c', name: 'Denko   Shop' });
    const d = makeShop({ id: 'd', name: 'denko shop' });
    const groups = findDuplicateGroups([a, b, c, d]);
    expect(groups).toHaveLength(2);
    const idSets = groups.map((g) => g.shops.map((s) => s.id).sort());
    expect(idSets).toContainEqual(['a', 'b']);
    expect(idSets).toContainEqual(['c', 'd']);
  });

  it('groups parent-only matches: pharmacy and clinic share health', () => {
    const a = makeShop({ id: 'a', note: 'pharmacy', shopCategory: 'health' });
    const b = makeShop({ id: 'b', note: 'clinic', shopCategory: 'health' });
    expect(findDuplicateGroups([a, b])).toHaveLength(1);
    expect(duplicateGroupKey(a)).toBe(duplicateGroupKey(b));
  });

  it('does not group different parents, and legacy docs derive the parent from note', () => {
    const a = makeShop({ id: 'a', note: 'pharmacy', shopCategory: '' });
    const b = makeShop({ id: 'b', note: 'workshop', shopCategory: '' });
    expect(findDuplicateGroups([a, b])).toHaveLength(0);
    expect(duplicateGroupKey(a)).not.toBe(duplicateGroupKey(b));
  });

  it('customCategory text must match when folded; present vs absent never groups', () => {
    const base = {
      note: 'other',
      shopCategory: 'other',
      customCategory: 'Gold Shop',
    };
    const a = makeShop({ id: 'a', ...base });
    const b = makeShop({ id: 'b', ...base, customCategory: 'gold   shop' });
    const c = makeShop({ id: 'c', ...base, customCategory: 'Silver Shop' });
    const d = makeShop({ id: 'd', note: 'other', shopCategory: 'other', customCategory: '' });
    expect(findDuplicateGroups([a, b])).toHaveLength(1);
    expect(findDuplicateGroups([a, c])).toHaveLength(0);
    expect(findDuplicateGroups([a, d])).toHaveLength(0);
  });

  it('never groups nameless records or singletons', () => {
    const a = makeShop({ id: 'a', name: '   ' });
    const b = makeShop({ id: 'b', name: '' });
    const c = makeShop({ id: 'c', name: 'Solo Shop' });
    expect(findDuplicateGroups([a, b, c])).toHaveLength(0);
    expect(duplicateGroupKey(a)).toBeNull();
  });
});

describe('Q3 safeguard: phone overlap or township corroboration', () => {
  it('allows a pair sharing one phone (Myanmar-digit folded)', () => {
    const a = makeShop({ id: 'a', phones: ['၀၉ 123'], township: 'တောင်ကြီး' });
    const b = makeShop({ id: 'b', phones: ['09 123'], township: 'မန္တလေး' });
    const r = assessPairCorroboration(a, b);
    expect(r.allowed).toBe(true);
    expect(r.hasPhoneOverlap).toBe(true);
    expect(r.basis).toBe('phone');
  });

  it('allows a pair with matching township and no shared phone', () => {
    const a = makeShop({ id: 'a', phones: ['09111'], township: 'တောင်ကြီး' });
    const b = makeShop({ id: 'b', phones: ['09222'], township: 'တောင်ကြီး' });
    const r = assessPairCorroboration(a, b);
    expect(r.allowed).toBe(true);
    expect(r.hasLocationMatch).toBe(true);
    expect(r.basis).toBe('township');
  });

  it('refuses a pair with neither a shared phone nor a matching township', () => {
    const a = makeShop({ id: 'a', phones: ['09111'], township: 'တောင်ကြီး' });
    const b = makeShop({ id: 'b', phones: ['09222'], township: 'မန္တလေး' });
    const r = assessPairCorroboration(a, b);
    expect(r.allowed).toBe(false);
    expect(r.basis).toBe('none');
  });

  it('a shared city never overrides two differing townships', () => {
    const a = makeShop({ id: 'a', phones: ['09111'], township: 'Town A', city: 'Taunggyi' });
    const b = makeShop({ id: 'b', phones: ['09222'], township: 'Town B', city: 'Taunggyi' });
    expect(assessPairCorroboration(a, b).allowed).toBe(false);
  });

  it('legacy fallback: no township on either side, matching city corroborates', () => {
    const a = makeShop({ id: 'a', phones: ['09111'], township: '', city: 'တောင်ကြီး' });
    const b = makeShop({ id: 'b', phones: ['09222'], township: '', city: 'တောင်ကြီး' });
    expect(assessPairCorroboration(a, b).allowed).toBe(true);
  });

  it('one side missing township falls back to city comparison', () => {
    const a = makeShop({ id: 'a', phones: ['09111'], township: 'တောင်ကြီး', city: '' });
    const b = makeShop({ id: 'b', phones: ['09222'], township: '', city: 'တောင်ကြီး' });
    expect(assessPairCorroboration(a, b).allowed).toBe(true);
    const c = makeShop({ id: 'c', phones: ['09333'], township: '', city: 'မန္တလေး' });
    expect(assessPairCorroboration(a, c).allowed).toBe(false);
  });

  it('legacy phone field counts for overlap', () => {
    const a = makeShop({ id: 'a', phone: '09111', phones: [] });
    const b = makeShop({ id: 'b', phones: ['09111'] });
    expect(assessPairCorroboration(a, b).hasPhoneOverlap).toBe(true);
  });
});

describe('survivor selection', () => {
  it('most menu items wins over a more-contacted smaller menu', () => {
    const small = makeShop({
      id: 'small',
      items: [menuItem('A', 1, 1), menuItem('B', 1, 1)],
      phones: ['09111'],
      addresses: ['Addr'],
      kpayNumber: '09111',
    });
    const big = makeShop({
      id: 'big',
      items: Array.from({ length: 11 }, (_, i) => menuItem(`Item ${i}`, 1, 1)),
    });
    expect(pickSurvivor(small, big).survivor.id).toBe('big');
  });

  it('menu tie falls to contact completeness', () => {
    const bare = makeShop({ id: 'bare', items: [menuItem('A', 1, 1)] });
    const full = makeShop({
      id: 'full',
      items: [menuItem('A', 1, 1)],
      phones: ['09111'],
      addresses: ['Addr'],
      stateRegion: 'Shan',
      township: 'Taunggyi',
    });
    expect(contactCompleteness(full)).toBeGreaterThan(contactCompleteness(bare));
    expect(pickSurvivor(bare, full).survivor.id).toBe('full');
  });

  it('full tie falls to oldest createdAt, then id order', () => {
    const older = makeShop({ id: 'z-old', createdAt: 100 });
    const newer = makeShop({ id: 'a-new', createdAt: 200 });
    expect(pickSurvivor(older, newer).survivor.id).toBe('z-old');
    const sameA = makeShop({ id: 'b', createdAt: 100 });
    const sameB = makeShop({ id: 'a', createdAt: 100 });
    expect(pickSurvivor(sameA, sameB).survivor.id).toBe('a');
  });
});

describe('menu union', () => {
  it('drops nothing: survivor-only, dropped-only and shared items all survive', () => {
    const r = unionMenuItems(
      [menuItem('Oil', 50, 10)],
      [menuItem('Salt', 30, 10), menuItem('Oil', 50, 10)],
    );
    expect(r.items.map((i) => i.name).sort()).toEqual(['Oil', 'Salt']);
    expect(r.addedCount).toBe(1);
  });

  it('newest updatedAt wins a price conflict; the unit distinguishes items', () => {
    const r = unionMenuItems(
      [menuItem('Rice', 100, 10, 'kg'), menuItem('Rice', 80, 10, 'pyi')],
      [menuItem('Rice', 120, 20, 'kg'), menuItem('Rice', 90, 5, 'pyi')],
    );
    const byUnit = new Map(r.items.map((i) => [i.unit, i]));
    expect(byUnit.get('kg')!.price).toBe(120);
    expect(byUnit.get('pyi')!.price).toBe(80);
    expect(r.priceConflictCount).toBe(1);
    expect(r.sources).toEqual(['dropped-newer-price', 'survivor']);
    expect(r.sources).toHaveLength(2);
  });

  it('an updatedAt tie keeps the survivor price', () => {
    const r = unionMenuItems(
      [menuItem('Rice', 100, 10, 'kg')],
      [menuItem('Rice', 120, 10, 'kg')],
    );
    expect(r.items[0].price).toBe(100);
    expect(r.priceConflictCount).toBe(0);
  });

  it('folded item names match across Myanmar digits and whitespace', () => {
    const r = unionMenuItems(
      [menuItem('ဆန် ၁ ပြည်', 100, 10)],
      [menuItem('ဆန် 1  ပြည်', 120, 20)],
    );
    expect(r.items).toHaveLength(1);
    expect(r.items[0].price).toBe(120);
  });
});

describe('field union', () => {
  it('phones union with Myanmar-digit dedupe; survivor first phone stays primary', () => {
    const survivor = makeShop({ id: 's', phones: ['၀၉ 123', '09124'], phone: '၀၉ 123' });
    const dropped = makeShop({ id: 'd', phones: ['09 123', '09555'], phone: '09 123' });
    const phones = shopPhones(survivor);
    const merged = buildMergedUpdate(survivor, dropped);
    expect(merged.fields.phones).toEqual(['၀၉ 123', '09124', '09555']);
    expect(merged.fields.phone).toBe('၀၉ 123');
    expect(phones).toEqual(['၀၉ 123', '09124']);
  });

  it('addresses union; conflicting location value moves to addresses, survivor wins', () => {
    const survivor = makeShop({
      id: 's',
      addresses: ['No 1, Main Rd'],
      township: 'တောင်ကြီး',
      city: '',
    });
    const dropped = makeShop({
      id: 'd',
      addresses: ['No 1, Main Rd', 'No 2, Side Rd'],
      township: 'မန္တလေး',
      city: 'Mandalay',
    });
    const merged = buildMergedUpdate(survivor, dropped);
    expect(merged.fields.township).toBe('တောင်ကြီး');
    expect(merged.fields.city).toBe('Mandalay');
    expect(merged.fields.addresses).toContain('မန္တလေး');
    expect(merged.locationConflicts).toHaveLength(1);
    expect(merged.locationConflicts[0].field).toBe('township');
  });

  it('KPay conflict: survivor kept, other noted in generalNotes', () => {
    const survivor = makeShop({ id: 's', kpayNumber: '09111', generalNotes: 'Open daily' });
    const dropped = makeShop({ id: 'd', kpayNumber: '09222' });
    const merged = buildMergedUpdate(survivor, dropped);
    expect(merged.fields.kpayNumber).toBe('09111');
    expect(merged.notesAppended).toHaveLength(1);
    expect(merged.notesAppended[0]).toContain('09222');
    expect(merged.fields.generalNotes as string).toContain('Open daily');
    expect(merged.fields.generalNotes as string).toContain('09222');
  });

  it('KPay fills a gap with no note, and dropped notes append', () => {
    const survivor = makeShop({ id: 's', kpayNumber: '', generalNotes: '' });
    const dropped = makeShop({ id: 'd', kpayNumber: '09222', generalNotes: 'Wholesale only' });
    const merged = buildMergedUpdate(survivor, dropped);
    expect(merged.fields.kpayNumber).toBe('09222');
    expect(merged.notesAppended).toHaveLength(0);
    expect(merged.fields.generalNotes).toBe('Wholesale only');
  });

  it('subCategory differs: joined with semicolon; equal folds keep survivor spelling', () => {
    const a = buildMergedUpdate(
      makeShop({ id: 's', subCategory: 'bank' }),
      makeShop({ id: 'd', subCategory: 'atm' }),
    );
    expect(a.fields.subCategory).toBe('bank; atm');
    const b = buildMergedUpdate(
      makeShop({ id: 's', subCategory: 'Bank' }),
      makeShop({ id: 'd', subCategory: 'bank' }),
    );
    expect(b.fields.subCategory).toBe('Bank');
  });

  it('helpfulCount is summed and category fields stay the survivor values', () => {
    const survivor = makeShop({ id: 's', helpfulCount: 3, note: 'pharmacy', shopCategory: 'health' });
    const dropped = makeShop({ id: 'd', helpfulCount: 4, note: 'clinic', shopCategory: 'health' });
    const merged = buildMergedUpdate(survivor, dropped);
    expect(merged.fields.helpfulCount).toBe(7);
    expect(merged.fields.note).toBe('pharmacy');
    expect(merged.fields.shopCategory).toBe('health');
  });

  it('update payload never carries ownership fields', () => {
    const merged = buildMergedUpdate(makeShop({ id: 's' }), makeShop({ id: 'd' }));
    expect(isSafeMergeUpdatePayload(merged.fields)).toBe(true);
    expect(merged.fields).not.toHaveProperty('id');
    expect(merged.fields).not.toHaveProperty('addedBy');
    expect(merged.fields).not.toHaveProperty('addedByUid');
    expect(merged.fields).not.toHaveProperty('createdAt');
    expect(
      isSafeMergeUpdatePayload({ ...merged.fields, addedByUid: 'x' }),
    ).toBe(false);
  });

  it('preview picks the survivor and carries the safeguard verdict', () => {
    const small = makeShop({ id: 'small', phones: ['09111'] });
    const big = makeShop({
      id: 'big',
      phones: ['09111'],
      items: [menuItem('A', 1, 1)],
    });
    const pv = buildMergePreview(small, big);
    expect(pv.survivor.id).toBe('big');
    expect(pv.dropped.id).toBe('small');
    expect(pv.assessment.allowed).toBe(true);
  });
});

describe('update-then-delete ordering', () => {
  it('updates first, deletes only on update success', async () => {
    const calls: string[] = [];
    const res = await executeShopMerge(
      'keep-id',
      'drop-id',
      { phones: ['09111'] },
      async () => {
        calls.push('update');
        return true;
      },
      async () => {
        calls.push('delete');
        return true;
      },
    );
    expect(res).toEqual({ ok: true, stage: 'deleted' });
    expect(calls).toEqual(['update', 'delete']);
  });

  it('never deletes when the update fails (permission denial or offline)', async () => {
    const calls: string[] = [];
    const res = await executeShopMerge(
      'keep-id',
      'drop-id',
      { phones: ['09111'] },
      async () => {
        calls.push('update');
        return false;
      },
      async () => {
        calls.push('delete');
        return true;
      },
    );
    expect(res).toEqual({ ok: false, stage: 'update-failed' });
    expect(calls).toEqual(['update']);
  });

  it('reports delete-failed when the update landed but the delete was denied', async () => {
    const res = await executeShopMerge(
      'keep-id',
      'drop-id',
      { phones: ['09111'] },
      async () => true,
      async () => false,
    );
    expect(res).toEqual({ ok: false, stage: 'delete-failed' });
  });

  it('refuses an unsafe payload without calling either callback', async () => {
    const calls: string[] = [];
    const res = await executeShopMerge(
      'keep-id',
      'drop-id',
      { addedByUid: 'x' },
      async () => {
        calls.push('update');
        return true;
      },
      async () => {
        calls.push('delete');
        return true;
      },
    );
    expect(res).toEqual({ ok: false, stage: 'refused-unsafe-payload' });
    expect(calls).toEqual([]);
  });

  it('a throwing callback is a failed stage, never a crash', async () => {
    const res = await executeShopMerge(
      'keep-id',
      'drop-id',
      { phones: ['09111'] },
      async () => {
        throw new Error('denied');
      },
      async () => true,
    );
    expect(res).toEqual({ ok: false, stage: 'update-failed' });
  });
});

describe('merge UI strings: real four-language filings', () => {
  it('every key has non-empty my/en/th/zh and th/zh are never the English text', () => {
    const keys = Object.keys(SHOP_MERGE_STRINGS);
    expect(keys.length).toBeGreaterThan(20);
    for (const key of keys) {
      const d = SHOP_MERGE_STRINGS[key];
      expect(d.my.trim()).toBeTruthy();
      expect(d.en.trim()).toBeTruthy();
      expect(d.th.trim()).toBeTruthy();
      expect(d.zh.trim()).toBeTruthy();
      expect(d.th).not.toBe(d.en);
      expect(d.zh).not.toBe(d.en);
    }
  });

  it('renders in all four languages and names the permission gate on failure', () => {
    for (const lang of ['my', 'en', 'th', 'zh'] as const) {
      expect(textOf(SHOP_MERGE_STRINGS.refused, lang)).toBeTruthy();
      expect(textOf(SHOP_MERGE_STRINGS.updateFailed, lang)).toContain(
        lang === 'en' ? 'adder' : lang === 'my' ? 'ဆိုင်ထည့်သူ' : lang === 'th' ? 'ผู้เพิ่มร้านค้า' : '商店添加者',
      );
    }
  });
});

describe('version history pins', () => {
  it('previous entry (v7.6.91) is preserved in full at index 15 (roll-proof pins)', () => {
    // Computed literals below: never a verbatim previous-version
    // string, so the script roll cannot rewrite this pin on re-run.
    // v7.7.0 demoted v7.6.99 to index 1, v7.6.98 to index 2 and v7.6.97 to index 3; this test's pins
    // moved with it (computed literals stay unrewritable).
    const prevVersion = 'v7.6.' + '91';
    const prevBuild = CURRENT_BUILD_NUMBER - 112;
    const prevDate = '2026-12-' + '09';
    const entry = VERSION_HISTORY[112];
    expect(entry.version).toBe(prevVersion);
    expect(entry.buildNumber).toBe(prevBuild);
    expect(entry.releaseDate).toBe(prevDate);
    expect(entry.tag).toBe('fix'); // historical v7.6.91 entry, not the current tag
    expect(entry.titleMy).toContain('အားလုံးပေါင်းမည်');
    expect(entry.titleEn).toContain('Merge All button');
    expect(entry.changesMy).toHaveLength(5);
    expect(entry.changesEn).toHaveLength(5);
    expect(entry.changesMy[0]).toContain('အားလုံး ပေါင်းမည်');
    expect(entry.changesEn[0]).toContain('stayed dim');
    expect(JSON.stringify(entry)).not.toContain('Admin');
    expect(entry.changesTh).toEqual([]);
    expect(entry.changesZh).toEqual([]);
  });

  it('previous entry is preserved in full at index 16 (roll-proof pins)', () => {
    // Computed literals below: never a verbatim previous-version
    // string, so the script roll cannot rewrite this pin on re-run.
    const prevVersion = 'v7.6.' + '90';
    const prevBuild = CURRENT_BUILD_NUMBER - 113;
    const prevDate = '2026-12-' + '09';
    const entry = VERSION_HISTORY[113];
    expect(entry.version).toBe(prevVersion);
    expect(entry.buildNumber).toBe(prevBuild);
    expect(entry.releaseDate).toBe(prevDate);
    expect(entry.titleMy).toContain('ဘားတွေ ငြိမ်အောင်');
    expect(entry.titleEn).toContain('Bars stay pinned');
    expect(entry.changesMy).toHaveLength(13);
    expect(entry.changesEn).toHaveLength(13);
    expect(entry.changesMy[0]).toContain('အပေါ်/အောက် ဘား');
    expect(entry.changesEn[0]).toContain('Top and bottom bars');
    expect(entry.changesMy[1]).toContain('ဘားနှစ်ခုလုံးကို');
    expect(entry.changesEn[1]).toContain('compositing layer');
    expect(entry.changesMy[12]).toContain('စမ်းသပ်စစ်ဆေးမှု');
    expect(entry.changesEn[12]).toContain('Verification');
  });

  it('history order is new, previous, then the version before that', () => {
    expect(VERSION_HISTORY[0].version).toBe(CURRENT_APP_VERSION);
    expect(VERSION_HISTORY[76].version).toBe('v7.7.' + '32');
    expect(VERSION_HISTORY[77].version).toBe('v7.7.' + '31');
    expect(VERSION_HISTORY[78].version).toBe('v7.7.' + '30');
    expect(VERSION_HISTORY[79].version).toBe('v7.7.' + '29');
    expect(VERSION_HISTORY[80].version).toBe('v7.7.' + '28');
    expect(VERSION_HISTORY[81].version).toBe('v7.7.' + '27');
    expect(VERSION_HISTORY[85].version).toBe('v7.7.' + '23');
    expect(VERSION_HISTORY[91].version).toBe('v7.7.' + '17');
    expect(VERSION_HISTORY[0].buildNumber).toBe(CURRENT_BUILD_NUMBER);
    expect(VERSION_HISTORY[81].buildNumber).toBe(CURRENT_BUILD_NUMBER - 81);
    expect(VERSION_HISTORY[87].buildNumber).toBe(CURRENT_BUILD_NUMBER - 87);
  });
});
