export const FX_RATE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export type FxRateStatus = 'live' | 'cached' | 'default' | 'stale';

export interface FxRateSnapshotLike {
  source: 'live' | 'cache' | 'default';
  updatedAt: number;
  rates?: Record<string, number>;
}

export interface FxWalletLike {
  currency?: string;
  exchangeRate?: number;
}

export function getFxRateStatus(
  snapshot: FxRateSnapshotLike,
  nowMs: number = Date.now(),
): FxRateStatus {
  if (snapshot.source === 'default' || !Number.isFinite(snapshot.updatedAt) || snapshot.updatedAt <= 0) {
    return 'default';
  }
  if (nowMs - snapshot.updatedAt > FX_RATE_MAX_AGE_MS || nowMs < snapshot.updatedAt) {
    return 'stale';
  }
  return snapshot.source === 'live' ? 'live' : 'cached';
}

export function hasForeignCurrencyWallet(wallets: readonly FxWalletLike[]): boolean {
  return wallets.some((wallet) => (wallet.currency || 'MMK').toUpperCase() !== 'MMK');
}

export function shouldWarnAboutFxRates(
  wallets: readonly FxWalletLike[],
  snapshot: FxRateSnapshotLike,
  nowMs: number = Date.now(),
): boolean {
  if (!hasForeignCurrencyWallet(wallets)) return false;
  // Wallet rates are saved per wallet and are not automatically refreshed.
  // Without a fresh global reference, we cannot tell whether those saved
  // rates still reflect current values, so keep the review notice visible.
  if (getFxRateStatus(snapshot, nowMs) !== 'live') return true;

  // Alert when a currency is missing from the live payload, or an existing
  // wallet's saved conversion rate has drifted materially from the reference.
  return wallets.some((wallet) => {
    const currency = (wallet.currency || 'MMK').toUpperCase();
    if (currency === 'MMK') return false;
    const liveRate = Number(snapshot.rates?.[currency]);
    if (!Number.isFinite(liveRate) || liveRate <= 0) return true;
    const savedRate = Number(wallet.exchangeRate);
    if (!Number.isFinite(savedRate) || savedRate <= 0) return false;
    return Math.abs(savedRate - liveRate) / liveRate >= 0.01;
  });
}
