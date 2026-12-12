import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import type { RateSnapshot } from '../lib/exchangeRates';
import type { Lang } from '../utils/i18n';
import { getFxRateStatus, shouldWarnAboutFxRates } from '../utils/fxRateStatus';
import { pick } from '../utils/i18nText';

interface FxRateNoticeProps {
  wallets: Array<{ currency?: string; exchangeRate?: number }>;
  snapshot: RateSnapshot;
  lang: Lang;
  onRefresh?: () => void;
  refreshing?: boolean;
}

export const FxRateNotice: React.FC<FxRateNoticeProps> = ({
  wallets,
  snapshot,
  lang,
  onRefresh,
  refreshing = false,
}) => {
  if (!shouldWarnAboutFxRates(wallets, snapshot)) return null;
  const status = getFxRateStatus(snapshot);

  const message = status === 'default'
    ? pick(
        'Live ငွေလဲနှုန်း မရသေးပါ။ Wallet များတွင် သိမ်းထားသောနှုန်း (မရှိပါက အက်ပ်၏ ခန့်မှန်းနှုန်း) ကို သုံးနေသည်။ စုစုပေါင်းကို ပြန်စစ်ပါ။',
        "Live exchange rates are unavailable. Wallets use their saved rate, or the app's fallback rate if none is saved. Review converted totals.",
        lang,
      )
      : status === 'stale'
      ? pick(
          'Live ငွေလဲနှုန်း ဒေတာ ၂၄ နာရီကျော်နေပါသည်။ Wallet ၏ သိမ်းထားသောနှုန်းကို အလိုအလျောက် မပြောင်းပါ။ စုစုပေါင်းကို ပြန်စစ်ပါ။',
          'Live exchange rate data is over 24 hours old. Saved wallet rates are not refreshed automatically. Review converted totals.',
          lang,
        )
      : status === 'cached'
      ? pick(
          'Live rate မရသေးပါ။ Wallet များတွင် သိမ်းထားသောနှုန်း (မရှိပါက cache rate) ကို သုံးနေသည်။ စုစုပေါင်းကို ပြန်စစ်ပါ။',
          'Live rates are unavailable. Wallets use saved rates, or cached rates if none is saved. Review converted totals.',
          lang,
        )
      : pick(
        'အချို့ငွေကြေးအတွက် လက်ရှိနှုန်း မရှိပါ သို့မဟုတ် သိမ်းထားသောနှုန်း ကွာနေပါသည်။ စုစုပေါင်းကို ပြန်စစ်ဆေးပါ။',
        'A currency rate is missing or a wallet’s saved rate differs from the latest live rate. Review the converted totals.',
          lang,
        );

  const updated = snapshot.updatedAt > 0
    ? new Date(snapshot.updatedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
    : '';

  return (
    <div role="status" className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-amber-950">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
      <div className="min-w-0 flex-1 text-xs leading-relaxed">
        <span>{message}</span>
        {updated && <span className="ml-1 text-amber-800">{pick('နောက်ဆုံးပြင်ဆင်ချိန်', 'Last updated', lang)}: {updated}</span>}
      </div>
      {onRefresh && (
        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
        >
          <RefreshCw className={`h-3 w-3 ${refreshing ? 'animate-spin' : ''}`} />
          {pick('ပြန်စစ်မည်', 'Refresh', lang)}
        </button>
      )}
    </div>
  );
};
