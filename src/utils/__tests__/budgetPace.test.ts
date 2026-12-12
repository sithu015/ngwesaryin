import { describe, expect, it } from 'vitest';
import { getMonthlyBudgetPace } from '../budgetPace';

describe('monthly budget pace', () => {
  it('marks spending ahead of pace when 70% is spent on day 10 of a 30-day month', () => {
    const pace = getMonthlyBudgetPace(700, 1000, '2026-04', '2026-04-10');
    expect(pace?.expectedPercent).toBeCloseTo(10 / 30 * 100);
    expect(pace?.isAheadOfPace).toBe(true);
  });

  it('does not warn when spending is at or below elapsed-month pace', () => {
    expect(getMonthlyBudgetPace(100, 1000, '2026-04', '2026-04-10')?.isAheadOfPace).toBe(false);
    expect(getMonthlyBudgetPace(300, 1000, '2026-04', '2026-04-10')?.isAheadOfPace).toBe(false);
  });

  it('accounts for leap years and only applies to the current selected month', () => {
    const pace = getMonthlyBudgetPace(0, 1000, '2024-02', '2024-02-15');
    expect(pace?.expectedPercent).toBeCloseTo(15 / 29 * 100);
    expect(getMonthlyBudgetPace(0, 1000, '2026-03', '2026-04-10')).toBeNull();
  });

  it('omits pacing when the limit is zero or the dates are invalid', () => {
    expect(getMonthlyBudgetPace(100, 0, '2026-04', '2026-04-10')).toBeNull();
    expect(getMonthlyBudgetPace(100, 1000, '2026-13', '2026-04-10')).toBeNull();
    expect(getMonthlyBudgetPace(100, 1000, '2026-04', '2026-04-31')).toBeNull();
  });
});
