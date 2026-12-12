import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  FX_RATE_MAX_AGE_MS,
  getFxRateStatus,
  hasForeignCurrencyWallet,
  shouldWarnAboutFxRates,
} from '../fxRateStatus';

describe('foreign currency rate freshness warning', () => {
  const now = 1_800_000_000_000;

  it('distinguishes live, cached, default, and expired snapshots', () => {
    expect(getFxRateStatus({ source: 'live', updatedAt: now - 60_000 }, now)).toBe('live');
    expect(getFxRateStatus({ source: 'cache', updatedAt: now - 60_000 }, now)).toBe('cached');
    expect(getFxRateStatus({ source: 'default', updatedAt: 0 }, now)).toBe('default');
    expect(getFxRateStatus({ source: 'live', updatedAt: now - FX_RATE_MAX_AGE_MS - 1 }, now)).toBe('stale');
  });

  it('warns for foreign wallets without a live reference and checks saved rates against live data', () => {
    const foreignWallet = { currency: 'USD' };
    const mmkWallet = { currency: 'MMK' };
    const customRateWallet = { currency: 'THB', exchangeRate: 135 };
    const fallback = { source: 'default' as const, updatedAt: 0 };
    const live = { source: 'live' as const, updatedAt: now };

    expect(hasForeignCurrencyWallet([mmkWallet])).toBe(false);
    expect(hasForeignCurrencyWallet([customRateWallet])).toBe(true);
    expect(shouldWarnAboutFxRates([foreignWallet], fallback, now)).toBe(true);
    expect(shouldWarnAboutFxRates([customRateWallet], fallback, now)).toBe(true);
    expect(shouldWarnAboutFxRates([foreignWallet], { ...live, rates: { USD: 4500 } }, now)).toBe(false);
    expect(shouldWarnAboutFxRates(
      [{ currency: 'USD', exchangeRate: 4500 }],
      { ...live, rates: { USD: 4700 } },
      now,
    )).toBe(true);
    expect(shouldWarnAboutFxRates(
      [{ currency: 'ZZZ', exchangeRate: 500 }],
      { ...live, rates: { USD: 4500 } },
      now,
    )).toBe(true);
  });

  it('explains that saved per-wallet rates remain in use when global rates are unavailable', () => {
    const notice = readFileSync(new URL('../../components/FxRateNotice.tsx', import.meta.url), 'utf8');
    expect(notice).toContain('Wallets use their saved rate, or the app');
    expect(notice).toContain('Saved wallet rates are not refreshed automatically');
    expect(notice).toContain('Wallets use saved rates, or cached rates');
    expect(notice).not.toContain('Wallets without a saved rate use cached rates.');
  });
});
