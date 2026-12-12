import { useEffect, useState } from 'react';
import {
  bootstrapExchangeRates,
  getRateSnapshot,
  subscribeRates,
  type RateSnapshot,
} from '../lib/exchangeRates';

const STATUS_REFRESH_MS = 5 * 60 * 1000;

export function useExchangeRateSnapshot(): RateSnapshot {
  const [snapshot, setSnapshot] = useState<RateSnapshot>(getRateSnapshot());

  useEffect(() => {
    bootstrapExchangeRates();
    setSnapshot(getRateSnapshot());
    const unsubscribe = subscribeRates(setSnapshot);
    const timer = window.setInterval(() => setSnapshot(getRateSnapshot()), STATUS_REFRESH_MS);
    return () => {
      unsubscribe();
      window.clearInterval(timer);
    };
  }, []);

  return snapshot;
}
