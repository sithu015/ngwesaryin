/**
 * Integer minor-unit arithmetic for ledger sums.
 *
 * JavaScript `Number` is IEEE-754. Adding decimal amounts such as
 * 0.1 + 0.2 does not stay exact, and wallet / month balances are
 * built from many such additions. Amounts are therefore converted
 * to integer ten-thousandths (the same scale as PostgreSQL
 * NUMERIC(19,4)) before they are added, then converted back only
 * for display. `Math.round` keeps the conversion stable for the
 * binary representation of each input amount.
 */

export const MONEY_MINOR_SCALE = 10_000;

export function toMinorUnits(amount: unknown): number {
  const n = Number(amount);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * MONEY_MINOR_SCALE);
}

export function fromMinorUnits(minor: number): number {
  return minor / MONEY_MINOR_SCALE;
}

/** Sum decimal amounts in minor units. The result is exact at the NUMERIC(19,4) scale. */
export function sumAmounts(amounts: unknown[]): number {
  let minor = 0;
  for (const amount of amounts) minor += toMinorUnits(amount);
  return fromMinorUnits(minor);
}

export function addAmounts(left: unknown, right: unknown): number {
  return fromMinorUnits(toMinorUnits(left) + toMinorUnits(right));
}

export function subtractAmounts(left: unknown, right: unknown): number {
  return fromMinorUnits(toMinorUnits(left) - toMinorUnits(right));
}
