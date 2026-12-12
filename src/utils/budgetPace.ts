export interface MonthlyBudgetPace {
  expectedPercent: number;
  isAheadOfPace: boolean;
}

/** Return month-to-date budget pacing for the currently selected month. */
export function getMonthlyBudgetPace(
  spent: number,
  limit: number,
  selectedMonth: string,
  today: string,
): MonthlyBudgetPace | null {
  if (limit <= 0 || !Number.isFinite(spent) || !Number.isFinite(limit)) return null;
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(selectedMonth)) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today) || selectedMonth !== today.slice(0, 7)) return null;

  const [year, month, day] = today.split('-').map(Number);
  const totalDays = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day < 1 || day > totalDays) return null;

  const expectedPercent = (day / totalDays) * 100;
  return {
    expectedPercent,
    isAheadOfPace: (spent / limit) * 100 > expectedPercent,
  };
}
