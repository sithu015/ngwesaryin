// [v7.6.41] Wiring pins: per-row-shop form + queue + re-apply
// button, and the v7.6.41 version surfaces. Source-text assertions
// (the repo pattern: components have no test renderer; layout
// behaviour is verified by renders). Source reads use `new URL` —
// NO path comparisons.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  VERSION_HISTORY,
  CURRENT_APP_VERSION,
  CURRENT_BUILD_NUMBER,
} from '../../data/versionHistory';

const SRC = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const SPLIT_SRC = SRC('../../components/transaction-modal/SplitEditor.tsx');

const VERSION_JSON = JSON.parse(
  readFileSync(new URL('../../../public/version.json', import.meta.url), 'utf8'),
);

describe('per-row shop form wiring (v7.6.41 A)', () => {
  const src = SRC('../../components/TransactionModal.tsx');

  it('the split row renders a shop picker reusing the shop list', () => {
    // [v7.6.65] The split rows live in SplitEditor.tsx now.
    expect(SPLIT_SRC).toContain('shop-suggestions-split-');
    expect(SPLIT_SRC).toContain('shopSuggestionsFor(row.shopName)');
    expect(SPLIT_SRC).toContain("updateSplitRow(idx, { shopName: e.target.value })");
  });

  it('the save path builds one candidate per row shop', () => {
    expect(src).toContain('onShopMenuUpdateCandidates');
    expect(src).not.toContain('onShopMenuUpdateCandidate?.');
    expect(src).toContain('attributeItemsToShops(');
    expect(src).toContain('menuUpdateCandidates');
  });

  it('every distinct row shop gets the details check, not just the first name', () => {
    // [v7.6.73] Income saves skip the details check (no shop prompt
    // for income); non-income saves check every distinct row shop.
    expect(src).toContain('for (const s of (!isIncomeSave ? validSplits || [] : []))');
    expect(src).toContain('isShopNameNeedingDetails(rowShop, shops, publicShops');
  });

  it('the old single-candidate prop name is gone', () => {
    expect(src).not.toContain('onShopMenuUpdateCandidate?:');
    expect(src).not.toContain('menuUpdateCandidate)');
  });
});

describe('menu queue + details sequencing wiring (v7.6.41 A)', () => {
  const src = SRC('../../App.tsx');
  const hookSrc = SRC('../../hooks/useShopMenuPrompts.ts');

  it('candidates flow through one queue drained one prompt at a time', () => {
    expect(hookSrc).toContain('menuCandidateQueueRef');
    expect(hookSrc).toContain('const drainMenuQueue');
    expect(hookSrc).toContain('const openMenuPrompt');
    expect(hookSrc).toContain('handleShopMenuUpdateCandidates');
    expect(src).toContain('onShopMenuUpdateCandidates={handleShopMenuUpdateCandidates}');
  });

  it('the stash is a list and the retry iterates it', () => {
    expect(src).toContain('stashedMenuCandidatesRef');
    expect(hookSrc).toContain('stashedMenuCandidatesRef');
    expect(src).not.toContain('stashedMenuCandidateRef.current = null');
    expect(src).not.toContain('pendingShopDetailsNameRef');
    expect(hookSrc).toContain('for (const stashed of [...stashes])');
  });

  it('details names queue as a deduped list and flush one at a time', () => {
    expect(hookSrc).toContain('pendingDetailsNamesRef');
    expect(src).toContain('detailsPromptOpenRef');
    expect(src).toContain('flushPendingShopDetails');
  });

  it('prompt close handlers drain the queue instead of only flushing details', () => {
    expect(hookSrc).toContain('drainMenuQueue();');
  });

  it('the shared gate is untouched: guest + public shop is refused', () => {
    const util = SRC('../shopMenuUpdate.ts');
    expect(util).toContain('(!input.isPublic || input.isSignedIn)');
    expect(util).toContain('export function shouldOfferMenuUpdate');
    expect(util).toContain('export function buildMenuPromptRows');
    expect(util).toContain('export async function applyResolvedMenuUpdate');
  });
});

describe('Records per-row lines wiring (v7.6.41 A, display superseded v7.6.70)', () => {
  const src = SRC('../../components/TransactionsView.tsx');

  it('lines expand per split row, split badge on every line, whole-record facts first-line-only', () => {
    // [v7.6.70] One line per stored split row (stored order) replaces
    // the v7.6.41 one-line-per-shop-group rendering: rows differ in
    // shop AND category, and the Shopping List table no longer
    // carries the display. splitShopGroups stays intact for its
    // other readers; the list no longer uses it.
    expect(src).toContain('getSplitAttribution(t)');
    expect(src).toContain('storedRows[groupIdx]');
    expect(src).toContain('isSplitRecord');
    expect(src).toContain('isFirstLine');
    expect(src).toContain('<span className="min-w-0 truncate">{attribution.shopName}</span>'); // [v7.8.0] shop pill ellipsises instead of overflowing
    expect(src).not.toContain('splitShopGroups(t)');
    expect(src).not.toContain('isMultiShop');
  });

  it('search matches a shop carried by any split row', () => {
    // [v7.6.44] The split-row shop names moved into the shared
    // search index (transactionSearch.ts): the view filters through
    // the index matcher instead of a local rowShopNames variable.
    const util = SRC('../transactionSearch.ts');
    expect(util).toContain('rowShopNames');
    expect(util).toContain('getSplitAttribution(t)');
    expect(src).toContain('transactionSearchEntryMatches');
    expect(src).toContain('buildTransactionSearchIndex');
  });

  it('day subtotals stay transaction-level', () => {
    expect(src).toContain('group.transactions.length');
    expect(src).toContain('convertToMMK(t.amount, walletMap.get(t.walletId)');
  });
});

describe('detail modal per-row shop wiring (v7.6.41 A)', () => {
  it('split rows name a shop differing from the entry shop', () => {
    const src = SRC('../../components/TransactionDetailModal.tsx');
    expect(src).toContain('slice.shopName !== (tx.shopName');
    expect(src).toContain('🏪 {slice.shopName}');
  });
});

describe('menu re-apply button wiring (v7.6.41 B)', () => {
  it('ShopCard renders the button in both expanded views', () => {
    const src = SRC('../../components/shops/ShopCard.tsx');
    expect(src).toContain('onReapplyMenu');
    expect(src).toContain('မီနူး ပြန် Update');
    expect(src).toContain('Refresh Menu');
    expect(src).toContain('RefreshCw');
    expect(src).toContain('min-h-[44px]');
    expect(src).toContain('onReapplyMenu?.(shop, isPublic)');
    expect((src.match(/\{onReapplyMenu && renderMenuReapplyButton\(\)\}/g) || []).length).toBe(2);
  });

  it('ShopsView threads the handler to every ShopCard', () => {
    const src = SRC('../../components/ShopsView.tsx');
    expect(src).toContain('onReapplyShopMenu?:');
    expect((src.match(/onReapplyMenu=\{onReapplyShopMenu\}/g) || []).length).toBe(4);
  });

  it('App rebuilds the diff from the user transactions through the same queue', () => {
    const src = SRC('../../App.tsx');
    const hookSrc = SRC('../../hooks/useShopMenuPrompts.ts');
    expect(src).toContain('handleReapplyShopMenu');
    expect(src).toContain('onReapplyShopMenu={handleReapplyShopMenu}');
    expect(hookSrc).toContain('getAllItemSuggestions(transactions, categories)');
    expect(hookSrc).toContain('collectLatestItemsByShop(transactions, suggestions, vehicleMaintenance, fuelLogs)');
    expect(hookSrc).toContain('computeMenuDiff(');
    expect(hookSrc).toContain('shouldOfferMenuUpdate({');
  });
});

describe('Version bump to v7.6.42 (build 356)', () => {
  it('version surfaces agree on v7.6.42 / build 356', () => {
    expect(CURRENT_APP_VERSION).toBe("v7.8.8");
    expect(CURRENT_BUILD_NUMBER).toBe(517);
    expect(VERSION_JSON.version).toBe("v7.8.8");
    expect(VERSION_JSON.buildNumber).toBe(517);
    const entry = VERSION_HISTORY[0];
    expect(entry.version).toBe("v7.8.8");
    expect(entry.buildNumber).toBe(517);
    expect(entry.changesMy).toEqual(VERSION_JSON.changesMy);
    expect(entry.changesEn).toEqual(VERSION_JSON.changesEn);
  });

  it('the changelog covers the global menu refresh with zero Admin strings', () => {
    const entry = VERSION_HISTORY.find((e) => e.version === 'v7.6.44')!;
    expect(entry.changesMy.join(' ')).toContain('Menu အားလုံး');
    expect(entry.changesMy.join(' ')).toContain('ဆိုင်အလိုက်');
    expect(entry.changesMy.join(' ')).toContain('အတည်ပြုမှ');
    expect(entry.changesMy.join(' ')).toContain('တစ်ဆိုင်ချင်း');
    expect(entry.changesMy.join(' ')).toContain('အများပြင်');
    for (const e of VERSION_HISTORY) {
      expect(e.changesMy.join(' ')).not.toMatch(/Admin/i);
      expect(e.changesEn.join(' ')).not.toMatch(/Admin/i);
    }
  });

  it('releasedAt is present and untouched by the bump', () => {
    expect(typeof VERSION_JSON.releasedAt).toBe('string');
    expect(VERSION_JSON.releasedAt.length).toBeGreaterThan(0);
  });
});

