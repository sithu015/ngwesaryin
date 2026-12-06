import { describe, it, expect, beforeEach } from 'vitest';
import type { BudgetConfig, Debt, Transaction, Wallet } from '../../../types';

const store = new Map<string, string>();
const mockLocalStorage = {
  get length() {
    return store.size;
  },
  key(index: number) {
    return Array.from(store.keys())[index] ?? null;
  },
  getItem(k: string) {
    return store.has(k) ? store.get(k)! : null;
  },
  setItem(k: string, v: string) {
    store.set(k, String(v));
  },
  removeItem(k: string) {
    store.delete(k);
  },
  clear() {
    store.clear();
  },
};

(globalThis as any).localStorage = mockLocalStorage;
(globalThis as any).window = {
  localStorage: mockLocalStorage,
  location: { href: 'http://localhost/' },
  dispatchEvent: () => true,
};

const { setStorageScope } = await import('../../../utils/storage');
const { computeDailyStreak, evaluateAchievements } = await import('../badges');

const tx = (date: string, overrides: Partial<Transaction> = {}): Transaction => ({
  id: `tx_${date}_${Math.random().toString(36).slice(2, 7)}`,
  type: 'expense',
  amount: 5000,
  category: 'cat_food',
  walletId: 'cash',
  date,
  createdAt: Date.now(),
  ...overrides,
});

const wallet = (id: string): Wallet => ({
  id,
  name: id,
  nameEn: id,
  balance: 100000,
  initialBalance: 100000,
  color: '#10b981',
  icon: 'wallet',
  includeInTotals: true,
});

describe('Habit Streak & Milestone Badges (v8.0 Phase 3)', () => {
  beforeEach(() => {
    store.clear();
    setStorageScope('test_user');
  });

  it('computes non-punitive daily streaks across today and yesterday', () => {
    const txs = [tx('2026-12-06'), tx('2026-12-05'), tx('2026-12-04'), tx('2026-12-01')];
    const streakToday = computeDailyStreak(txs, '2026-12-06');
    expect(streakToday.currentStreak).toBe(3);
    expect(streakToday.bestStreak).toBe(3);
    expect(streakToday.todayLogged).toBe(true);
    expect(streakToday.totalActiveDays).toBe(4);

    // If user opens early on 2026-12-07 before logging today, yesterday's 3-day streak still stands
    const streakNextMorning = computeDailyStreak(txs, '2026-12-07');
    expect(streakNextMorning.currentStreak).toBe(3);
    expect(streakNextMorning.todayLogged).toBe(false);
  });

  it('excludes reconcile adjustments from streak day counts', () => {
    const txs = [tx('2026-12-06', { category: 'cat_reconcile' })];
    const streak = computeDailyStreak(txs, '2026-12-06');
    expect(streak.currentStreak).toBe(0);
    expect(streak.todayLogged).toBe(false);
  });

  it('unlocks starter, habit, budget, settled debt, and guardian badges accurately', () => {
    const txs = [tx('2026-12-06'), tx('2026-12-05'), tx('2026-12-04')];
    const wallets = [wallet('cash'), wallet('kpay')];
    const debts: Debt[] = [
      {
        id: 'd1',
        type: 'payable',
        personName: 'Aung',
        totalAmount: 10000,
        paidAmount: 10000,
        startDate: '2026-12-01',
        dueDate: '2026-12-10',
        status: 'settled',
        walletId: 'cash',
        repayments: [],
        createdAt: Date.now(),
      },
    ];
    const budgets: BudgetConfig[] = [{ id: 'b1', categoryId: 'cat_food', calcType: 'fixed', value: 200000, walletId: 'all' }];

    const report = evaluateAchievements(
      {
        transactions: txs,
        debts,
        wallets,
        budgets,
        isPinEnabled: true,
        todayStr: '2026-12-06',
      },
      { persistNewUnlocks: true }
    );

    const unlockedIds = report.badges.filter((b) => b.unlocked).map((b) => b.def.id);
    expect(unlockedIds).toEqual(
      expect.arrayContaining([
        'first_record',
        'wallet_pro',
        'streak_3',
        'budget_planner',
        'debt_cleared',
        'privacy_guardian',
      ])
    );
    expect(unlockedIds).not.toContain('ten_records');
    expect(unlockedIds).not.toContain('streak_7');
    expect(report.newlyUnlocked.length).toBe(6);

    // Sticky unlock guarantee: second call with empty newlyUnlocked list still keeps badges unlocked
    const repeat = evaluateAchievements(
      {
        transactions: [],
        debts: [],
        wallets: [],
        budgets: [],
        todayStr: '2026-12-06',
      },
      { persistNewUnlocks: false }
    );
    expect(repeat.unlockedCount).toBe(6);
    expect(repeat.newlyUnlocked.length).toBe(0);
  });
});
