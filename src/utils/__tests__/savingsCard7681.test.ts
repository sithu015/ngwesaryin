// [v7.6.81] Analytics Savings ("စုငွေ") card: visibility gate + period
// scoping. The card renders ONLY when at least one non-archived Savings
// Pot exists, and its figure is the SELECTED period's net (the statement
// period), not all-time. The reconcile no-count rule (v7.6.73) is
// unchanged. Pure-helper tests + source pins here (the house pattern —
// components have no test renderer; layout behaviour is verified by
// renders). The storage backing for loadLocalSavingsPots is mocked with
// the repo-precedented vi.mock pattern (see debtRepaymentCurrency7675);
// the real safeGetItem read path is pinned at source below and proven
// against real localStorage by the render harness.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  hasOpenSavingsPot,
  loadLocalSavingsPots,
  sanitizeSavingsPots,
  type SavingsPot,
} from '../savingsPots';
import { statementPeriodBounds } from '../statementPeriod';
import { isReconcileTransaction } from '../financialHealth';
import {
  VERSION_HISTORY,
  CURRENT_APP_VERSION,
  CURRENT_BUILD_NUMBER,
} from '../../data/versionHistory';

const store = vi.hoisted(() => ({ values: {} as Record<string, string> }));
vi.mock('../storage', () => ({
  safeGetItem: (key: string): string | null => store.values[key] ?? null,
  safeSetItem: (key: string, value: string): void => {
    store.values[key] = value;
  },
  safeRemoveItem: (key: string): void => {
    delete store.values[key];
  },
  setStorageScope: (): void => {},
}));

const HELPER_SRC = readFileSync(
  new URL('../savingsPots.ts', import.meta.url),
  'utf8',
);
const ANALYTICS_SRC = readFileSync(
  new URL('../../components/AnalyticsView.tsx', import.meta.url),
  'utf8',
);
const STATEMENT_SRC = readFileSync(
  new URL('../statementData.ts', import.meta.url),
  'utf8',
);
const VERSION_JSON = JSON.parse(
  readFileSync(new URL('../../../public/version.json', import.meta.url), 'utf8'),
);

function mkPot(
  id: string,
  archived: boolean | undefined,
  contributions: SavingsPot['contributions'] = [],
): SavingsPot {
  return {
    id,
    name: `Pot ${id}`,
    targetAmount: 100000,
    createdAt: 1700000000000,
    ...(archived === undefined ? {} : { archived }),
    contributions,
  };
}

describe('hasOpenSavingsPot (v7.6.81)', () => {
  it('no pots → no open pot', () => {
    expect(hasOpenSavingsPot([])).toBe(false);
  });

  it('only archived pots → no open pot', () => {
    expect(
      hasOpenSavingsPot([mkPot('a', true), mkPot('b', true)]),
    ).toBe(false);
  });

  it('one active pot with no contributions → open (balance does not matter)', () => {
    expect(hasOpenSavingsPot([mkPot('a', undefined, [])])).toBe(true);
  });

  it('active + archived pots → open', () => {
    expect(
      hasOpenSavingsPot([mkPot('a', true), mkPot('b', undefined)]),
    ).toBe(true);
  });

  it('a completed but unarchived pot is still open', () => {
    const completed = mkPot('a', undefined, [
      { id: 'e1', amount: 120000, type: 'in', date: '2026-12-01' },
    ]);
    expect(hasOpenSavingsPot([completed])).toBe(true);
  });

  it('sanitised pots: archived:false is dropped (open), archived:true stays (closed)', () => {
    const cleaned = sanitizeSavingsPots([
      { id: 'a', name: 'A', targetAmount: 100, createdAt: 1, archived: false, contributions: [] },
      { id: 'b', name: 'B', targetAmount: 100, createdAt: 1, archived: true, contributions: [] },
      { id: '', name: 'Bad', targetAmount: 100, createdAt: 1, contributions: [] },
    ]);
    expect(cleaned.map((p) => p.id)).toEqual(['a', 'b']);
    expect(hasOpenSavingsPot(cleaned)).toBe(true);
    expect(hasOpenSavingsPot(cleaned.filter((p) => p.id === 'b'))).toBe(false);
  });
});

describe('loadLocalSavingsPots (v7.6.81)', () => {
  beforeEach(() => {
    store.values = {};
  });

  it('empty store → []', () => {
    expect(loadLocalSavingsPots()).toEqual([]);
  });

  it('reads the stored list through the sanitiser (malformed pots dropped, archived kept only when true)', () => {
    store.values['ngwe_savings_pots'] = JSON.stringify([
      { id: 'a', name: 'A', targetAmount: 100, createdAt: 1, contributions: [] },
      { id: 'b', name: 'B', targetAmount: 100, createdAt: 1, archived: true, contributions: [] },
      { id: '', name: 'Bad', targetAmount: 100, createdAt: 1, contributions: [] },
    ]);
    const pots = loadLocalSavingsPots();
    expect(pots.map((p) => p.id)).toEqual(['a', 'b']);
    expect(pots[1].archived).toBe(true);
    expect(pots[0].archived).toBeUndefined();
  });

  it('malformed JSON → [] (never throws)', () => {
    store.values['ngwe_savings_pots'] = '{not json';
    expect(loadLocalSavingsPots()).toEqual([]);
  });

  it('non-array JSON → []', () => {
    store.values['ngwe_savings_pots'] = '{"id":"a"}';
    expect(loadLocalSavingsPots()).toEqual([]);
  });
});

describe('statementPeriodBounds — the card’s period source (v7.6.81)', () => {
  const D = (y: number, m: number, d: number) => new Date(y, m - 1, d);
  const CUSTOM = { start: '2026-01-05', end: '2026-02-06' };

  it('thisMonth (default) is the current calendar month', () => {
    expect(statementPeriodBounds('thisMonth', D(2026, 12, 4), CUSTOM)).toEqual({
      start: '2026-12-01',
      end: '2026-12-31',
    });
  });

  it('lastMonth is the previous calendar month', () => {
    expect(statementPeriodBounds('lastMonth', D(2026, 12, 4), CUSTOM)).toEqual({
      start: '2026-11-01',
      end: '2026-11-30',
    });
  });

  it('all is unbounded', () => {
    expect(statementPeriodBounds('all', D(2026, 12, 4), CUSTOM)).toEqual({
      start: null,
      end: null,
    });
  });

  it('custom uses the caller’s dates verbatim', () => {
    expect(statementPeriodBounds('custom', D(2026, 12, 4), CUSTOM)).toEqual({
      start: '2026-01-05',
      end: '2026-02-06',
    });
  });

  it('year bounds differ from month bounds, so the figure moves with the period', () => {
    expect(statementPeriodBounds('year', D(2026, 12, 4), CUSTOM)).toEqual({
      start: '2026-01-01',
      end: '2026-12-31',
    });
  });
});

describe('period net from bounds (v7.6.81, bounds level)', () => {
  // Mirrors the card’s filters except the transfer exclusion, which is
  // pinned at source below: type + reconcile exclusion + date in bounds.
  // Out-of-period and reconcile records must not move the figure; the
  // component-level proof (period change moves the rendered figure) is
  // the render harness.
  type FixtureTx = { type: 'income' | 'expense'; amount: number; date: string; category: string };
  const txs: FixtureTx[] = [
    { type: 'income', amount: 500000, date: '2026-12-03', category: 'cat_income_other' },
    { type: 'expense', amount: 200000, date: '2026-12-10', category: 'cat_expense_other' },
    { type: 'income', amount: 1000000, date: '2026-11-15', category: 'cat_income_other' },
    { type: 'expense', amount: 100000, date: '2026-11-20', category: 'cat_expense_other' },
    { type: 'expense', amount: 50000, date: '2026-12-05', category: 'cat_reconcile' },
  ];
  const periodNet = (bounds: { start: string | null; end: string | null }) => {
    const inPeriod = (date: string) => {
      if (!date) return bounds.start === null && bounds.end === null;
      if (bounds.start !== null && date < bounds.start) return false;
      if (bounds.end !== null && date > bounds.end) return false;
      return true;
    };
    const income = txs
      .filter((t) => t.type === 'income' && !isReconcileTransaction(t) && inPeriod(t.date))
      .reduce((s, t) => s + t.amount, 0);
    const expense = txs
      .filter((t) => t.type === 'expense' && !isReconcileTransaction(t) && inPeriod(t.date))
      .reduce((s, t) => s + t.amount, 0);
    return income - expense;
  };

  it('thisMonth counts December only and excludes the reconcile line', () => {
    expect(periodNet({ start: '2026-12-01', end: '2026-12-31' })).toBe(300000);
  });

  it('lastMonth counts November only', () => {
    expect(periodNet({ start: '2026-11-01', end: '2026-11-30' })).toBe(900000);
  });

  it('all counts everything except the reconcile line', () => {
    expect(periodNet({ start: null, end: null })).toBe(1200000);
  });

  it('bounds are inclusive on both ends', () => {
    expect(periodNet({ start: '2026-12-03', end: '2026-12-03' })).toBe(500000);
  });
});

describe('AnalyticsView Savings card — source pins (v7.6.81)', () => {
  it('imports the gate helpers from the pots util (same stored list, no new storage)', () => {
    // [v7.6.95] getSavedAmount joins the same import: the resilience
    // buffer pillar reads saved pot amounts through the same util.
    expect(ANALYTICS_SRC).toContain(
      "import { getSavedAmount, hasOpenSavingsPot, loadLocalSavingsPots, SAVINGS_POTS_CHANGED_EVENT } from '../utils/savingsPots';", // [v7.6.101] + changed event
    );
    expect(ANALYTICS_SRC).not.toContain('localStorage');
    expect(ANALYTICS_SRC).not.toContain('ngwe_savings_pots');
  });

  it('the helper reads through safeGetItem + the sanitiser, with the open predicate', () => {
    expect(HELPER_SRC).toContain("import { safeGetItem } from './storage';");
    expect(HELPER_SRC).toContain('export function hasOpenSavingsPot(pots: SavingsPot[]): boolean {');
    expect(HELPER_SRC).toContain('return pots.some((p) => p.archived !== true);');
    expect(HELPER_SRC).toContain('export function loadLocalSavingsPots(): SavingsPot[] {');
    expect(HELPER_SRC).toContain('safeGetItem(SAVINGS_POTS_STORAGE_KEY)');
    expect(HELPER_SRC).toContain('sanitizeSavingsPots(JSON.parse(raw))');
  });

  it('the gate is a fresh read on every render, and only the Savings card is wrapped', () => {
    expect(ANALYTICS_SRC).toContain(
      'const showSavingsCard = hasOpenSavingsPot(loadLocalSavingsPots());',
    );
    expect(ANALYTICS_SRC.match(/\{showSavingsCard && \(/g)?.length).toBe(1);
    const gateIdx = ANALYTICS_SRC.indexOf('{showSavingsCard && (');
    const debtsIdx = ANALYTICS_SRC.indexOf("title={pick('အကြွေး', 'Debts', lang)}");
    expect(gateIdx).toBeGreaterThan(-1);
    expect(debtsIdx).toBeGreaterThan(gateIdx);
    const gated = ANALYTICS_SRC.slice(gateIdx, debtsIdx);
    expect(gated).toContain("title={pick('စုငွေ', 'Savings', lang)}");
    expect(gated).toContain('badge="Net"');
    const rest = ANALYTICS_SRC.slice(debtsIdx);
    expect(rest).toContain('badge="Debts"');
    expect(rest).toContain('badge="Total"');
    expect(rest).not.toContain('showSavingsCard');
  });

  it('the grid definition is unchanged (three columns, third cell stays empty with no open pot)', () => {
    expect(ANALYTICS_SRC.match(/grid grid-cols-3 gap-2\.5/g)?.length).toBe(1);
  });

  it('the card figure is the selected-period net, and the all-time variable is gone', () => {
    expect(ANALYTICS_SRC).toContain('subtitle={formatLakhs(periodNetSavings, lang)}');
    expect(ANALYTICS_SRC).toContain('subtitleTitle={formatMMK(periodNetSavings)}');
    expect(ANALYTICS_SRC).toContain('const periodNetSavings = periodIncome - periodExpense;');
    expect(ANALYTICS_SRC).not.toContain('const netSavings = totalIncome - totalExpense;');
    expect(ANALYTICS_SRC).not.toContain('formatLakhs(netSavings');
  });

  it('period sums read statementBounds with the statement predicate and the reconcile exclusion', () => {
    expect(ANALYTICS_SRC).toContain(
      'statementPeriodBounds(statementPeriod, now, { start: statementStart, end: statementEnd })',
    );
    expect(ANALYTICS_SRC).toContain('inStatementPeriod(t.date)');
    expect(ANALYTICS_SRC).toContain(
      'if (!date) return statementBounds.start === null && statementBounds.end === null;',
    );
    expect(ANALYTICS_SRC).toContain(
      'if (statementBounds.start !== null && date < statementBounds.start) return false;',
    );
    expect(ANALYTICS_SRC).toContain(
      'if (statementBounds.end !== null && date > statementBounds.end) return false;',
    );
    const periodBlock = ANALYTICS_SRC.slice(
      ANALYTICS_SRC.indexOf('const periodIncome'),
      ANALYTICS_SRC.indexOf('const periodNetSavings'),
    );
    expect(periodBlock).toContain('!isTransferTransaction(t)');
    expect(periodBlock).toContain('!isReconcileTransaction(t)');
    // The statement predicate itself is unchanged (parity reference).
    expect(STATEMENT_SRC).toContain(
      'if (!tx.date) return start === null && end === null;',
    );
    expect(STATEMENT_SRC).toContain('if (start !== null && tx.date < start) return false;');
    expect(STATEMENT_SRC).toContain('if (end !== null && tx.date > end) return false;');
  });

  it('all-time totals, Debts/Total cards and the statement are untouched (health removed v7.7.38)', () => {
    const totalsBlock = ANALYTICS_SRC.slice(
      ANALYTICS_SRC.indexOf('const totalIncome'),
      ANALYTICS_SRC.indexOf('// [v7.6.81] Savings card ONLY'),
    );
    expect(totalsBlock).not.toContain('inStatementPeriod');
    expect(totalsBlock).toContain('!isReconcileTransaction(t)');
    expect(ANALYTICS_SRC).not.toContain('calculateFinancialHealth');
    expect(ANALYTICS_SRC).toContain(
      "subtitle={scopedActiveDebts.length + ' ' + (pick('ခု', 'items', lang))}",
    );
    expect(ANALYTICS_SRC).toContain(
      "subtitle={scopedTransactions.filter((t) => !isTransferTransaction(t) && !isReconcileTransaction(t)).length + ' ' + (pick('ခု', 'entries', lang))}",
    );
    expect(ANALYTICS_SRC).toContain('buildStatementData({');
    expect(ANALYTICS_SRC).toContain('start: statementBounds.start,');
    expect(ANALYTICS_SRC).toContain('end: statementBounds.end,');
    expect(ANALYTICS_SRC).toContain(
      '<SavingsPots lang={lang} wallets={wallets} categories={categories} onCreatePotTransfer={onCreatePotTransfer} />',
    );
  });
});

describe('Version pins roll to v7.6.84 / build 398', () => {
  it('constants, version.json and the top history entry agree, with one honest change and no Admin strings', () => {
    expect(CURRENT_APP_VERSION).toBe("v7.8.9");
    expect(CURRENT_BUILD_NUMBER).toBe(518);
    expect(VERSION_JSON.version).toBe("v7.8.9");
    expect(VERSION_JSON.buildNumber).toBe(518);
    const top = VERSION_HISTORY[0];
    expect(top.version).toBe("v7.8.9");
    expect(top.buildNumber).toBe(518);
    expect(top.releaseDate).toBe('2026-12-27');
    expect(top.tag).toBe('fix');
    expect(top.titleMy).toBe("နောက်ဆုံး Sync အချိန် အလိုအလျောက် ပြပါပြီ");
    expect(top.titleEn).toBe("Last Sync time updates automatically");
    expect(top.changesMy).toEqual(VERSION_JSON.changesMy);
    expect(top.changesEn).toEqual(VERSION_JSON.changesEn);
    expect(top.changesMy).toHaveLength(3);
    expect(top.changesEn).toHaveLength(3);
    expect(top.changesMy.join(' ')).not.toContain('Admin');
    expect(top.changesEn.join(' ')).not.toContain('Admin');
    expect(top.changesMy[0]).toBe("ဘာကြောင့် ဖြစ်ရတာလဲ — အလိုအလျောက် Sync က အလုပ်လုပ်ပြီး Cloud ဒေတာ ရနေပေမယ့် နောက်ဆုံး Sync အချိန်က ကိုယ်တိုင် Sync လုပ်ခဲ့တဲ့ အချိန်မှာပဲ ရပ်နေလို့ Sync မလုပ်ဘူးလို့ ထင်ရခဲ့ပါတယ်။");
    expect(top.changesEn[0]).toBe("Root cause — automatic sync was working and Cloud data kept arriving, but the last Sync time stayed frozen at the last manual sync, so it looked as if sync had stopped.");
  });
});
