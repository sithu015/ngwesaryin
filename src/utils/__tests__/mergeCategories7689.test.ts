// [v7.6.89] Category sub-category union merge (Bug 2): a stale
// cloud category doc must never erase a locally added
// sub-category. Pure-rule tests + source pins for the two merge
// sites, the picker gate clarity, and the version-history pins.
// Sources are read via new URL(..., import.meta.url) with CRLF
// normalisation: NO path comparisons, so no Windows separator
// risk. The dead handleCreateQuickSub is pinned UNRESURRECTED.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  isNewerCategoryDoc,
  mergeCategoriesById,
  unionSubCategories,
} from '../mergeById';
import type { Category, SubCategory } from '../../types';
import {
  CURRENT_APP_VERSION,
  CURRENT_BUILD_NUMBER,
  VERSION_HISTORY,
} from '../../data/versionHistory';

function sub(id: string, name: string): SubCategory {
  return { id, name, nameEn: name };
}

function cat(partial: Partial<Category> & { id: string }): Category {
  return {
    name: 'Other',
    nameEn: 'Other',
    type: 'expense',
    icon: 'tag',
    color: '#888',
    ...partial,
  } as Category;
}

const readSrc = (rel: string): string =>
  readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

describe('unionSubCategories', () => {
  it('keeps every local sub when the cloud list is stale and shorter', () => {
    const local = [sub('s1', 'General'), sub('s2', 'PROBE-NEW')];
    const cloud = [sub('s1', 'General')];
    expect(unionSubCategories(local, cloud, false)).toEqual(local);
  });

  it('adds cloud-only subs after the local ones, in order', () => {
    const local = [sub('s1', 'General')];
    const cloud = [sub('s1', 'General'), sub('s9', 'Cloud Only')];
    expect(unionSubCategories(local, cloud, false)).toEqual([
      sub('s1', 'General'),
      sub('s9', 'Cloud Only'),
    ]);
  });

  it('lets the newer doc win a shared sub id, keeps the older copy otherwise', () => {
    const local = [sub('s1', 'Old Name')];
    const cloud = [sub('s1', 'New Name')];
    expect(unionSubCategories(local, cloud, true)).toEqual([sub('s1', 'New Name')]);
    expect(unionSubCategories(local, cloud, false)).toEqual([sub('s1', 'Old Name')]);
  });

  it('returns undefined when both sides are empty, and copies when one side is empty', () => {
    expect(unionSubCategories(undefined, undefined, false)).toBeUndefined();
    expect(unionSubCategories([], [sub('s1', 'A')], false)).toEqual([sub('s1', 'A')]);
    expect(unionSubCategories([sub('s1', 'A')], [], false)).toEqual([sub('s1', 'A')]);
  });
});

describe('mergeCategoriesById', () => {
  it('SURVIVES: stale cloud doc (older stamp) never erases a local sub, and local scalars win', () => {
    const local = cat({
      id: 'cat_expense_other',
      name: 'Misc',
      subCategories: [sub('s1', 'General'), sub('s2', 'PROBE-NEW')],
      updatedAt: 2000,
      version: 5,
    });
    const staleCloud = cat({
      id: 'cat_expense_other',
      name: 'Misc Old',
      subCategories: [sub('s1', 'General')],
      updatedAt: 1000,
      version: 4,
    });
    const [merged] = mergeCategoriesById([local], [staleCloud]);
    expect(merged.subCategories!.map((s) => s.id)).toEqual(['s1', 's2']);
    expect(merged.name).toBe('Misc');
  });

  it('SURVIVES: fresh cloud doc wins scalars but the union still keeps the local sub', () => {
    const local = cat({
      id: 'cat_expense_other',
      name: 'Misc',
      subCategories: [sub('s1', 'General'), sub('s2', 'PROBE-NEW')],
      updatedAt: 1000,
      version: 4,
    });
    const freshCloud = cat({
      id: 'cat_expense_other',
      name: 'Misc Renamed',
      subCategories: [sub('s1', 'General'), sub('s3', 'Cloud Sub')],
      updatedAt: 3000,
      version: 6,
    });
    const [merged] = mergeCategoriesById([local], [freshCloud]);
    expect(merged.name).toBe('Misc Renamed');
    expect(merged.subCategories!.map((s) => s.id)).toEqual(['s1', 's2', 's3']);
  });

  it('keeps unstamped seed behaviour (incoming scalars win) with the union applied', () => {
    const local = cat({ id: 'c1', name: 'Local', subCategories: [sub('s1', 'A')] });
    const cloud = cat({ id: 'c1', name: 'Cloud', subCategories: [sub('s2', 'B')] });
    const [merged] = mergeCategoriesById([local], [cloud]);
    expect(merged.name).toBe('Cloud');
    expect(merged.subCategories!.map((s) => s.id)).toEqual(['s1', 's2']);
  });

  it('adds cloud-only categories and keeps local-only ones', () => {
    const merged = mergeCategoriesById(
      [cat({ id: 'c1' })],
      [cat({ id: 'c2' })],
    );
    expect(merged.map((c) => c.id)).toEqual(['c1', 'c2']);
  });

  it('isNewerCategoryDoc compares updatedAt, then version', () => {
    const base = cat({ id: 'c1', updatedAt: 100, version: 1 });
    expect(isNewerCategoryDoc(cat({ id: 'c1', updatedAt: 200, version: 1 }), base)).toBe(true);
    expect(isNewerCategoryDoc(cat({ id: 'c1', updatedAt: 100, version: 2 }), base)).toBe(true);
    expect(isNewerCategoryDoc(cat({ id: 'c1', updatedAt: 50, version: 9 }), base)).toBe(false);
    expect(isNewerCategoryDoc(base, base)).toBe(false);
  });
});

describe('merge wiring pins (v7.6.89)', () => {
  it('the categories listener merges by union, and other entities still use mergeById', () => {
    const src = readSrc('../../hooks/useCloudListeners.ts');
    expect(src).toContain('mergeCategoriesById(prunedPrev, cloudCats)');
    expect(src).not.toContain('mergeById(prunedPrev, cloudCats)');
    expect(src).toContain('mergeById(prunedPrev, filtered)');
  });

  it('the pull merge unions subCategories at both steps', () => {
    const src = readSrc('../../hooks/useSyncOperations.ts');
    expect(src).toContain('unionSubCategories');
    expect(src).not.toContain('subCategories: (c.subCategories && c.subCategories.length > 0) ? c.subCategories : existing?.subCategories');
  });

  it('the limits table meaning is untouched (guest/free cannot add custom categories)', () => {
    const src = readSrc('../../data/initialData.ts');
    const guestBlock = src.slice(0, src.indexOf('free: {'));
    const freeBlock = src.slice(src.indexOf('free: {'), src.indexOf('premium: {'));
    const premiumBlock = src.slice(src.indexOf('premium: {'));
    expect(guestBlock).toContain('hasCustomCategories: false');
    expect(freeBlock).toContain('hasCustomCategories: false');
    expect(premiumBlock).toContain('hasCustomCategories: true');
  });
});

describe('picker gate clarity pins (v7.6.89)', () => {
  it('non-Premium users see a locked add-sub row that opens the upsell modal', () => {
    const src = readSrc('../../components/CategoryPickerModal.tsx');
    expect(src).toContain('data-picker-locked-add-sub');
    expect(src).toContain("pick('ကဏ္ဍခွဲ ထည် (Premium)', 'Add sub (Premium)', lang)");
    expect(src).toContain("plan !== 'premium' && onAddSubCategory");
    expect(src).toContain('onOpenUpgrade()');
  });

  it('the Premium gate in the save handler is unchanged', () => {
    const src = readSrc('../../components/CategoryPickerModal.tsx');
    expect(src).toContain("if (plan !== 'premium') { onOpenUpgrade(); return; }");
  });

  it('handleCreateQuickSub stays dead code: exactly one occurrence, never resurrected', () => {
    const src = readSrc('../../components/TransactionModal.tsx');
    expect(src.split('handleCreateQuickSub').length - 1).toBe(1);
  });
});

describe('version history pins (v7.6.89)', () => {
  it('previous entry (v7.6.89) keeps its rewritten bullet changes at index 18', () => {
    const entry = VERSION_HISTORY[115];
    expect(entry.version).toBe('v7.6.89');
    expect(entry.buildNumber).toBe(403);
    expect(entry.releaseDate).toBe('2026-12-08');
    expect(entry.tag).toBe('feature');
    expect(entry.changesMy).toHaveLength(12);
    expect(entry.changesEn).toHaveLength(12);
    expect(entry.changesMy[0]).toContain('ဘာကြောင့် ဖြစ်ရတာလဲ');
    expect(entry.changesMy[1]).toContain('ဘယ်လို ပြင်ဆင်ထားပေးခဲ့လဲ');
    expect(entry.changesMy[2]).toContain('စမ်းသပ်စစ်ဆေးမှု ရလဒ်');
    expect(entry.changesEn[0]).toContain('Root cause');
    expect(entry.changesEn[1]).toContain('How it was fixed');
    expect(entry.changesEn[2]).toContain('Verification');
    expect(JSON.stringify(entry)).not.toContain('Admin');
    expect(entry.changesTh).toEqual([]);
    expect(entry.changesZh).toEqual([]);
  });
});
