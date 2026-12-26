// [v7.6.72] The global wallet pick persists across reloads (user
// report 2026-12-02 14:48: the pick kept reverting to All wallets).
// Two coupled causes: (A) the pick triple in App was plain useState
// with no storage, so every reload reset it; (B) the Records scope
// effect called onResetWalletSelection() on mount too, which would
// wipe a restored pick the moment (A) was fixed. The fix persists
// the id list + explicit flag, prunes ids that no longer exist, and
// guards the scope effect to genuine changes only.
// Source-text assertions (no test renderer in this repo; vitest
// node env). NO path comparisons: sources are read via
// new URL(..., import.meta.url).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  pruneStaleWalletIds,
} from '../../utils/walletSelectionLabel';
import {
  VERSION_HISTORY,
  CURRENT_APP_VERSION,
  CURRENT_BUILD_NUMBER,
} from '../../data/versionHistory';

const read = (rel: string) =>
  readFileSync(new URL(rel, import.meta.url), 'utf8');
const APP_SRC = read('../../App.tsx');
const TX_VIEW_SRC = read('../../components/TransactionsView.tsx');

describe('pruneStaleWalletIds (v7.6.72)', () => {
  it('keeps valid ids in first-seen order', () => {
    expect(pruneStaleWalletIds(['b', 'a'], ['a', 'b', 'c'])).toEqual(['b', 'a']);
  });

  it('drops ids that match no current wallet', () => {
    expect(pruneStaleWalletIds(['a', 'gone', 'b'], ['a', 'b'])).toEqual(['a', 'b']);
  });

  it('returns the same reference when nothing drops', () => {
    const ids = ['a', 'b'];
    expect(pruneStaleWalletIds(ids, ['a', 'b', 'c'])).toBe(ids);
  });

  it('empties when every id is stale (helper level; the App effect never calls it with an empty wallet list)', () => {
    expect(pruneStaleWalletIds(['x', 'y'], [])).toEqual([]);
    expect(pruneStaleWalletIds(['x'], ['a'])).toEqual([]);
  });

  it('an empty pick stays empty', () => {
    expect(pruneStaleWalletIds([], ['a'])).toEqual([]);
  });

  it('matches by strict id equality only', () => {
    expect(pruneStaleWalletIds(['Cash'], ['cash'])).toEqual([]);
  });
});

describe('the global pick is persisted (v7.6.72)', () => {
  it('the id list and explicit flag use usePersistedState with the fixed keys', () => {
    // Multi-line call form in App.tsx: generic + paren on the
    // declaration line, the storage key on the next line.
    expect(APP_SRC).toContain('usePersistedState<string[]>(');
    expect(APP_SRC).toContain("'ngwe_global_wallet_ids',");
    expect(APP_SRC).toContain('usePersistedState<boolean>(');
    expect(APP_SRC).toContain("'ngwe_global_wallet_explicit',");
  });

  it('the legacy single id stays plain useState and only ever holds all', () => {
    expect(APP_SRC).toContain(
      "const [globalWalletId, setGlobalWalletId] = useState<string>('all');",
    );
    expect(APP_SRC).not.toContain("'ngwe_global_wallet_id'");
  });

  it('the four handlers keep their exact semantics through the persisted setters', () => {
    // [v7.7.38] Handlers commit the whole pick triple (ids +
    // explicit + updatedAt) through commitGlobalWalletPick so the
    // cloud write always carries the complete pick.
    expect(APP_SRC).toContain('const commitGlobalWalletPick = useCallback(');
    expect(APP_SRC).toContain('commitGlobalWalletPick(ids, globalWalletPickRef.current.explicit);');
    expect(APP_SRC).toContain('commitGlobalWalletPick(globalWalletPickRef.current.ids, true);');
    expect(APP_SRC).toContain('commitGlobalWalletPick([], false);');
    expect(APP_SRC).toContain('commitGlobalWalletPick([walletId], true);');
    expect(APP_SRC).toContain(
      'const globalSingleWalletId = getSingleSelectedWalletId(globalWalletIds, globalWalletId) ?? undefined;',
    );
  });

  it('the prune effect never wipes on an empty wallet list and resets the flag when emptied', () => {
    expect(APP_SRC).toContain('if (computedWallets.length === 0) return;');
    expect(APP_SRC).toContain('pruneStaleWalletIds(');
    expect(APP_SRC).toContain('if (kept.length === 0) setHasExplicitGlobalWalletSelection(false);');
  });
});

describe('the scope effect resets only on a genuine change (v7.6.72)', () => {
  it('guards the mount run with a previous-scope ref', () => {
    expect(TX_VIEW_SRC).toContain('prevDataScopeRef');
    expect(TX_VIEW_SRC).toContain('if (prevDataScopeRef.current !== effectiveDataScope) {');
    expect(TX_VIEW_SRC).toContain('prevDataScopeRef.current = effectiveDataScope;');
  });

  it('no longer calls the reset unconditionally on mount', () => {
    expect(TX_VIEW_SRC).not.toContain(
      'React.useEffect(() => {\n    onResetWalletSelection();\n  }, [effectiveDataScope]);',
    );
  });

  it('keeps the effect dependency on the scope value', () => {
    expect(TX_VIEW_SRC).toContain('}, [effectiveDataScope]);');
  });

  it('user-initiated resets still call the reset path', () => {
    expect(TX_VIEW_SRC).toContain('onResetWalletSelection();');
  });
});

describe('version history for v7.6.72', () => {
  // [v7.7.0] The wallet-persistence entry is now at [28]. Constants roll; the entry
  // lookup moves with each release; the entry's own pins are unchanged.
  it('is the current version with the wallet-persistence entry', () => {
    expect(CURRENT_APP_VERSION).toBe("v7.8.8");
    expect(CURRENT_BUILD_NUMBER).toBe(517);
    const entry = VERSION_HISTORY[131];
    expect(entry.version).toBe('v7.6.72');
    expect(entry.buildNumber).toBe(386);
    expect(entry.changesMy.join(' ')).toContain('ပိုက်ဆံအိတ်');
    expect(entry.changesEn.join(' ')).toContain('wallet');
  });

  it('carries no Admin items in the public entry', () => {
    const entry = VERSION_HISTORY[0];
    const text = [
      entry.titleMy,
      entry.titleEn,
      entry.descriptionMy,
      entry.descriptionEn,
      ...entry.changesMy,
      ...entry.changesEn,
    ].join(' ');
    expect(text).not.toContain('Admin');
    expect(text).not.toContain('admin');
  });

  it('covers all seven changes, including the card search button, the reconcile-health exclusion, and the iPhone print fix', () => {
    // [v7.7.0] The 72 entry moved to [28]; its seven changes are unchanged.
    const entry = VERSION_HISTORY[131];
    expect(entry.changesMy).toHaveLength(7);
    expect(entry.changesEn).toHaveLength(7);
    expect(entry.changesMy[4]).toContain('ရှာရန်');
    expect(entry.changesEn[4]).toContain('Search button');
    expect(entry.changesMy[5]).toContain('စာရင်းညှိချက်');
    expect(entry.changesEn[5]).toContain('reconcile');
    expect(entry.changesMy[6]).toContain('iPhone');
    expect(entry.changesEn[6]).toContain('file');
  });
});

describe('filter sheet items 2, 3, 4 + card search button (v7.6.72)', () => {
  it('item 2: the wallet picker lives in the card dropdown, not the sheet', () => {
    // Exactly one selector usage (the card dropdown); the sheet row is gone.
    expect(TX_VIEW_SRC.split('<MultiWalletSelector').length - 1).toBe(1);
    expect(TX_VIEW_SRC).toContain('hideTrigger');
    expect(TX_VIEW_SRC).toContain('open={walletDropdownOpen}');
    expect(TX_VIEW_SRC).toContain('onOpenChange={setWalletDropdownOpen}');
    expect(TX_VIEW_SRC).toContain("title={`${walletHeaderLabel} — ${pick('ပိုက်ဆံအိတ် ရွေးချယ်ရန်', 'Choose wallets', lang)}`}");
    // Mutual exclusion: opening the sheet closes the dropdown and vice versa.
    expect(TX_VIEW_SRC).toContain('if (next) setWalletDropdownOpen(false);');
    expect(TX_VIEW_SRC).toContain('if (next) setFiltersExpandedPersist(false);');
  });

  it('item 3 STOPPED: type + scope chips stay on separate rows (one-row merge did not fit)', () => {
    // Measurement gate (harness, Pyidaungsu loaded): merged chips
    // need 346px in 311px at 361px MY, 312px even at 10px/px-1.5
    // compaction — no safe margin, so the merge is NOT shipped.
    // The two original rows below are unchanged from v7.6.71.
    expect(TX_VIEW_SRC).not.toContain('w-px self-stretch bg-slate-300');
    expect(TX_VIEW_SRC).toContain("handleTypeFilterChange('all')");
    expect(TX_VIEW_SRC).toContain("setEffectiveDataScope('all')");
    expect(TX_VIEW_SRC).toContain('ITEM 3 STOPPED');
  });

  it('item 4: month + category share the card row; the sheet month row is gone', () => {
    expect(TX_VIEW_SRC).toContain('data-month-dropdown');
    expect(TX_VIEW_SRC).toContain('id="tx-cat-filter"');
    // The category select sits in the card, after the month button.
    expect(TX_VIEW_SRC.indexOf('data-month-dropdown')).toBeLessThan(
      TX_VIEW_SRC.indexOf('id="tx-cat-filter"'),
    );
    // [v7.6.72 top-up] The time presets deleted with the sheet row
    // are RESTORED in the month picker (see timePresets7672): the
    // picker carries onSelectRange and the date pickers live in
    // the sheet for the two date presets only. No tx-time-filter
    // select ever comes back.
    expect(TX_VIEW_SRC).not.toContain('tx-time-filter');
    expect(TX_VIEW_SRC).toContain('onSelectRange={(filter) => { setTimeFilter(filter as TimeFilterType); setMonthPickerOpen(false); }}');
    expect(TX_VIEW_SRC).toContain("timeFilter === 'specific_date'");
    expect(TX_VIEW_SRC).toContain("timeFilter === 'custom_range'");
    expect(TX_VIEW_SRC).toContain('shiftSpecificDate');
  });

  it('item 1 final form: the search field keeps its own row at the top of the sheet (footer-row move reverted)', () => {
    // [v7.6.72 top-up] The one-row footer cannot show the full
    // placeholder at 361px in either language (measured 129px MY
    // / 146px EN of placeholder in a 49px viewport; even zero
    // padding cannot fit it), so the field is back on its own
    // row — the pre-72 position — with the 72 placeholder
    // wording, handler, and focus behaviour unchanged.
    expect(TX_VIEW_SRC).toContain('id="tx-search-input"');
    expect(TX_VIEW_SRC).toContain('SEARCH OWN ROW');
    expect(TX_VIEW_SRC).toContain("'ဒီ စာရင်းထဲမှ ရှာမည်'");
    expect(TX_VIEW_SRC).toContain("'Search within this list'");
    // The field keeps its exact handler/state: same debounced setter.
    expect(TX_VIEW_SRC).toContain('onDebouncedChange={setDebouncedSearchTerm}');
    // Own row: the input comes before the type chips in the sheet,
    // and the footer row no longer contains it.
    expect(TX_VIEW_SRC.indexOf('id="tx-search-input"')).toBeLessThan(
      TX_VIEW_SRC.indexOf("handleTypeFilterChange('all')"),
    );
    expect(TX_VIEW_SRC).not.toContain('Row 2: search + footer buttons on ONE row');
  });

  it('card search button: after Filter, opens the sheet and focuses the input', () => {
    expect(TX_VIEW_SRC.split('data-search-button').length - 1).toBe(1);
    expect(TX_VIEW_SRC.indexOf('data-filter-button')).toBeLessThan(
      TX_VIEW_SRC.indexOf('data-search-button'),
    );
    expect(TX_VIEW_SRC).toContain("{pick('ရှာဖွေရန်', 'Search', lang)}");
    expect(TX_VIEW_SRC).toContain('<Search className="w-3.5 h-3.5 [@media(max-width:361px)]:hidden" />');
    expect(TX_VIEW_SRC).toContain('focusSearchOnOpenRef');
    expect(TX_VIEW_SRC).toContain('inputRef={searchInputRef}');
    expect(TX_VIEW_SRC).toContain('if (!filtersExpanded || !focusSearchOnOpenRef.current) return;');
    // Focus only via this button: the Filter handler clears the flag,
    // and the flag starts false (no focus on mount).
    expect(TX_VIEW_SRC).toContain('const focusSearchOnOpenRef = React.useRef(false);');
    expect(TX_VIEW_SRC).toContain('focusSearchOnOpenRef.current = true;');
    // Filled/active treatment while a search term is set.
    expect(TX_VIEW_SRC).toContain('bg-white border-white text-slate-900');
  });
});
