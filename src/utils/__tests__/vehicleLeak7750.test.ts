// [v7.7.50] Vehicle Management alone (user, 2026-12-18): the
// custom "ကျောင်း ယာဉ် အသုံး" showed the whole vehicle form
// because the modal matched category NAMES. Exact IDs only now.
// NO path comparisons: sources read via new URL(..., import.meta.url).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  findVehicleManagementCategory,
  isTransferCategoryId,
  isVehicleManagementCategory,
} from '../specialCategories';
import { applyVehicleCategoryAlias, isVehicleDuplicateCategory } from '../categoryCleanUp';
import type { Category, Transaction } from '../../types';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const cat = (id: string, name: string, extra: Partial<Category> = {}): Category =>
  ({ id, name, nameEn: '', type: 'expense', icon: 'Car', color: '#000', subCategories: [], ...extra }) as Category;

describe('v7.7.50 vehicle form only for cat_vehicle', () => {
  it('the reported custom category and every name variant are normal', () => {
    for (const c of [
      cat('cat_custom_1', 'ကျောင်း ယာဉ် အသုံး'),
      cat('cat_custom_2', 'ယာဉ်'),
      cat('cat_custom_3', 'ကား အသုံး'),
      cat('cat_custom_4', 'ကျောင်း', { nameEn: 'Vehicle school' }),
      cat('cat_custom_5', 'ယာဉ်စီမံခန့်ခွဲမှု အတု', { nameEn: 'Vehicle Management copy' }),
      cat('cat_custom_6', 'မီးဖိုချောင်', { subCategories: [{ id: 'sub_custom_1', name: 'ဆီ' }] as Category['subCategories'] }),
      cat('cat_custom_7', 'စက်သုံးဆီ ဆီဖိုး', { nameEn: 'Fuel petrol transport' }),
      cat('cat_vehicle_management', 'ယာဉ်'),
      cat('cat_expense_car', 'ကား'),
      cat('cat_transport', 'ခရီးစရိတ်နှင့် လမ်းစရိတ်', { nameEn: 'Transportation & Travel' }),
      cat('cat_food', 'အစားအသောက်'),
    ]) expect(isVehicleManagementCategory(c), c.id).toBe(false);
    expect(isVehicleManagementCategory(null)).toBe(false);
    expect(isVehicleManagementCategory(undefined)).toBe(false);
    expect(isVehicleManagementCategory({ id: '' })).toBe(false);
  });

  it('cat_vehicle itself — renamed or not, with its own subs — is vehicle', () => {
    expect(isVehicleManagementCategory(cat('cat_vehicle', 'ယာဉ်စီမံခန့်ခွဲမှု'))).toBe(true);
    expect(isVehicleManagementCategory(cat('cat_vehicle', 'ကိုယ့်ကား'))).toBe(true);
  });

  it('fuel/service/tire saves can never be captured by a vehicle-named custom listed first', () => {
    const list = [cat('cat_custom_1', 'ကျောင်း ယာဉ် အသုံး'), cat('cat_custom_5', 'ယာဉ်စီမံခန့်ခွဲမှု'), cat('cat_vehicle', 'ယာဉ်စီမံခန့်ခွဲမှု')];
    expect(findVehicleManagementCategory(list)?.id).toBe('cat_vehicle');
    expect(findVehicleManagementCategory(list.slice(0, 2))).toBeUndefined();
  });

  it('transfer is exact-ID only', () => {
    expect(isTransferCategoryId('cat_transfer')).toBe(true);
    expect(isTransferCategoryId('cat_custom_9')).toBe(false); // "ငွေလွှဲ ဝန်ဆောင်ခ"
    expect(isTransferCategoryId('cat_transfer_fee')).toBe(false);
    expect(isTransferCategoryId(undefined)).toBe(false);
  });

  it('the v7.7.48 duplicate alias never touched the school category, and still works', () => {
    const school = cat('cat_custom_1', 'ကျောင်း ယာဉ် အသုံး');
    const dup = cat('cat_custom_2', 'ကား ပြင်/ထိန်းစရိတ်');
    const veh = cat('cat_vehicle', 'ယာဉ်စီမံခန့်ခွဲမှု');
    expect(isVehicleDuplicateCategory(school)).toBe(false);
    expect(isVehicleDuplicateCategory(dup)).toBe(true);
    const tx = (id: string, category: string, amount: number) =>
      ({ id, category, amount, type: 'expense', walletId: 'cash', date: '2026-12-18' }) as unknown as Transaction;
    const txs = [tx('a', 'cat_custom_1', 50000), tx('b', 'cat_custom_2', 120000), tx('c', 'cat_vehicle', 80000)];
    const out = applyVehicleCategoryAlias([school, dup, veh], txs, []);
    expect(out.categories.map((c) => c.id).sort()).toEqual(['cat_custom_1', 'cat_vehicle']);
    expect(out.transactions.find((t) => t.id === 'a')?.category).toBe('cat_custom_1');
    expect(out.transactions.find((t) => t.id === 'b')?.category).toBe('cat_vehicle');
    expect(out.transactions.reduce((n, t) => n + t.amount, 0)).toBe(250000);
    expect(out.transactions).toHaveLength(3);
  });

  it('no name-substring special-category detection remains in the form paths', () => {
    for (const rel of [
      '../../components/TransactionModal.tsx',
      '../../components/CategoryPickerModal.tsx',
      '../../hooks/useVehicleHandlers.ts',
      '../../hooks/useTransactionHandlers.ts',
    ]) {
      const s = read(rel);
      expect(s, rel).not.toContain("name.includes('ယာဉ်')");
      expect(s, rel).not.toContain("name.includes('ယာဉ်စီမံ')");
      expect(s, rel).not.toContain("includes('vehicle management')");
      expect(s, rel).not.toContain("name.includes('ငွေလွှဲ')");
      expect(s, rel).not.toContain("name.includes('ငွေလွဲ')");
      expect(s, rel).not.toContain('cat_vehicle_management');
    }
    const modal = read('../../components/TransactionModal.tsx');
    expect(modal).toContain('return isVehicleManagementCategory(explicitCatObj);');
    expect(modal).toContain('if (!isVehicleManagementCategory({ id: categoryId })) return;');
    expect(modal).not.toContain("id.includes('vehicle')");
    expect(modal).not.toContain("subCategoryId.includes('in')");
  });

  it('Desktop Hero + is centred against the whole Hero body, phone blocks unchanged', () => {
    const dash = read('../../components/Dashboard.tsx');
    const wrap = dash.indexOf('md:flex md:items-center md:justify-between md:gap-3');
    const safe = dash.indexOf('variant="hero"');
    const plus = dash.indexOf('dataAttr="data-desktop-hero-add"');
    expect(wrap).toBeGreaterThan(0);
    // The + comes AFTER the safe-to-spend row inside the centred
    // flex, so items-center centres it on the full body height.
    expect(safe).toBeGreaterThan(wrap);
    expect(plus).toBeGreaterThan(safe);
    expect(dash).toContain('<div className="min-w-0 flex-1">');
  });

  it('version pins', () => {
    const v = JSON.parse(read('../../../public/version.json'));
    expect(v.version).toBe('v7.8.8');
    expect(v.buildNumber).toBe(517);
    expect(v.changesMy).toHaveLength(3);
    expect(v.changesEn).toHaveLength(3);
    expect(JSON.stringify(v).toLowerCase()).not.toContain('admin');
  });
});
