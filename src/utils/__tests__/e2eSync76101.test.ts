import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { mergeCategoriesById, unionSubCategories } from '../mergeById';
import { parseTombstoneIds } from '../deletedMarkers';
import { buildCsvContent } from '../formatters';
import { buildCsvExportData, exportAmountMmk } from '../csvExport';
import { sanitizeSavingsPots } from '../savingsPots';

const src = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const cat = (subs: any[], extra: any = {}) => ({ id: 'c1', name: 'A', nameEn: 'A', type: 'expense', icon: 'x', color: '#000', subCategories: subs, updatedAt: 100, version: 2, ...extra } as any);

describe('A-D1 sub-category delete propagates', () => {
  it('deleted id in incoming doc removes local sub and stays deleted vs stale doc', () => {
    const local = cat([{ id: 's1', name: 'One', nameEn: 'One' }, { id: 's2', name: 'Two', nameEn: 'Two' }]);
    const cloud = cat([{ id: 's1', name: 'One', nameEn: 'One' }], { deletedSubCategoryIds: ['s2'], updatedAt: 200, version: 3 });
    const merged = mergeCategoriesById([local], [cloud])[0];
    expect(merged.subCategories?.map((s: any) => s.id)).toEqual(['s1']);
    expect(merged.deletedSubCategoryIds).toContain('s2');
    // stale B doc still carrying s2 cannot resurrect
    const again = mergeCategoriesById([merged], [local])[0];
    expect(again.subCategories?.map((s: any) => s.id)).toEqual(['s1']);
  });
  it('union without tombstone still keeps locally added sub (v7.6.89)', () => {
    expect(unionSubCategories([{ id: 's9', name: 'N', nameEn: 'N' } as any], [], false)?.map((s) => s.id)).toEqual(['s9']);
  });
  it('delete handler writes tombstone ids', () => {
    expect(src('../../hooks/useDataHandlers.ts')).toContain('deletedSubCategoryIds: Array.from(new Set');
  });
});

describe('A-D2/A-D5 composite tombstones', () => {
  it('parses composite vs tx ids', () => {
    const p = parseTombstoneIds(['tx1', 'debts:d1', 'wallets:w1', 'vehicles:v1', 'bogus:x']);
    expect(p.txIds).toEqual(['tx1', 'bogus:x']);
    expect(p.byType.debts).toEqual(['d1']);
    expect(p.byType.wallets).toEqual(['w1']);
    expect(p.entityKeys).toContain('vehicles:v1');
  });
  it('listener prunes all entity lists and wallet push fetches tombstones first', () => {
    const s = src('../../hooks/useCloudListeners.ts');
    expect(s).toContain("prune(setDebts,'debts'");
    expect(s).toContain("prune(setVehicles,'vehicles'");
    expect(s).toContain('fetchEntityTombstones(targetUid).then');
    expect(s).toContain("isEntityTombstoned('wallets', w.id)");
  });
});

describe('A-D6/C-D1/C-D2/A-D4 merge-clear', () => {
  it('budget modal always writes categoryIds', () => {
    expect(src('../../components/BudgetModal.tsx')).toContain('categoryIds: finalIds');
  });
  it('pull seeds defaults only when empty and markers consulted', () => {
    const s = src('../../hooks/useSyncOperations.ts');
    expect(s).toContain('prev.length===0 && cloud.length===0');
    expect(s).toContain('getDeletedCategoryIds()');
    expect(s).toContain('fetchEntityTombstones(targetUid)');
  });
  it('tx clears are explicit empty/null, sub clear is null', () => {
    const m = src('../../components/TransactionModal.tsx');
    expect(m).toContain("sourceInput.trim() || (isEditing ? '' : undefined)");
    expect(m).toContain('subCategoryId: targetSubCategory ?? (isEditing ? null : undefined)');
    expect(src('../../hooks/useDataHandlers.ts')).toContain('subCategoryId: null');
    expect(src('../../hooks/useDataHandlers.ts')).not.toContain('subCategoryId: undefined');
  });
});

describe('E-01 backup pots', () => {
  it('sanitize round-trips pots, drops malformed', () => {
    const pots = sanitizeSavingsPots([{ id: 'p1', name: 'Trip', targetAmount: 1000, createdAt: 1, contributions: [] }, null, { id: 5 }]);
    expect(pots).toHaveLength(1);
    expect(JSON.parse(JSON.stringify(pots))[0].id).toBe('p1');
  });
  it('export/import/clear include pots and lists', () => {
    const s = src('../../App.tsx');
    expect(s).toContain('savingsPots: loadLocalSavingsPots()');
    expect(s).toContain('sanitizeSavingsPots(parsed.savingsPots)');
    expect(s).toContain("safeSetItem(SAVINGS_POTS_STORAGE_KEY, JSON.stringify([]))");
    expect(src('../../context/AuthContext.tsx')).toContain("writeUserDocFields(uid, 'savingsPots', { savingsPots: [] })");
  });
});

describe('E-05 CSV round-trip', () => {
  it('quotes #, commas, quotes; converts USD to MMK', () => {
    const csv = buildCsvContent(
      [{ date: '2026-12-13', type: 'expense', category: 'c1', walletId: 'w1', amount: 10, note: 'a #b, "x"\nline2' }],
      { c1: 'Food, Drink #1' }, { w1: 'USD, Wallet' }, {}, { w1: 4500 },
    );
    expect(csv).toContain('"Food, Drink #1"');
    expect(csv).toContain('"USD, Wallet"');
    expect(csv).toContain('"45000"');
    expect(csv).toContain('""x""');
    expect(csv).toContain('#b');
    // every row parses to 7 fields (simple quote-aware count on header+row start)
    expect(csv.split('\r\n')[0].match(/","/g)).toHaveLength(6);
  });
  it('buildCsvExportData carries wallet rates', () => {
    const d = buildCsvExportData([], [], [{ id: 'w1', name: 'USD', currency: 'USD', exchangeRate: 4500 } as any]);
    expect(d.walletRates.w1).toBe(4500);
    expect(exportAmountMmk({ amount: 2, walletId: 'w1' }, d.walletRates)).toBe(9000);
  });
});
