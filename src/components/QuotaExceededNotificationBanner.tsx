import React, { useState, useEffect } from 'react';
import { AlertTriangle, RotateCcw, CheckCircle2, RefreshCw, Layers } from 'lucide-react';
import { syncQueue } from '../lib/syncQueue';
import { resetFirestoreConnection, isQuotaExhausted } from '../lib/firebase';
import type { Lang } from '../utils/i18n';
import { pick, pickTpl } from '../utils/i18nText';

interface QuotaExceededNotificationBannerProps {
  lang: Lang;
  onOpenSyncStatus?: () => void;
}

export const QuotaExceededNotificationBanner: React.FC<QuotaExceededNotificationBannerProps> = ({
  lang,
  onOpenSyncStatus,
}) => {
  const [hasQuotaError, setHasQuotaError] = useState(false);
  const [isRetrying, setIsRetrying] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  // [v7.5.60 N-20] Quota-exhausted and offline are different problems —
  // say which one it is instead of one vague "connection" message.
  // NOTE: no clock time is promised here: the exhausted flag
  // (lib/firebase.ts isQuotaExhausted) resets at Pacific midnight, not
  // UTC midnight, so a "06:30" claim would be wrong.
  const [isOffline, setIsOffline] = useState(
    () => typeof navigator !== 'undefined' && !navigator.onLine
  );

  useEffect(() => {
    const update = () => setIsOffline(!navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  const checkQuotaStatus = () => {
    const exhausted = isQuotaExhausted();
    setHasQuotaError(exhausted);
  };

  useEffect(() => {
    checkQuotaStatus();
    const interval = setInterval(checkQuotaStatus, 5000);
    window.addEventListener('storage', checkQuotaStatus);
    return () => {
      clearInterval(interval);
      window.removeEventListener('storage', checkQuotaStatus);
    };
  }, []);

  const handleRetrySync = async () => {
    setIsRetrying(true);
    setSuccessMsg(null);
    setErrorMsg(null);
    try {
      // 1. Brief delay for network handshake
      await new Promise((resolve) => setTimeout(resolve, 1500));

      // 2. Re-establish connection first
      await resetFirestoreConnection();

      // 3. Attempt to process the sync queue to test if data actually reaches DB
      const result = await syncQueue.processQueue();

      // 4. Verify if quota is still exhausted or if any items failed
      const isStillExhausted = isQuotaExhausted();

      if (isStillExhausted || result.failed > 0) {
        // CRITICAL: Data did NOT reach DB! Do NOT show OK!
        setErrorMsg(
          pickTpl('⚠️ ဒေတာ DB သို့ မရောက်သေးပါ (Queue တွင် မအောင်မြင်သော မှတ်တမ်း {0} ခု ရှိသည်)။ Sync Status Drawer တွင် အသေးစိတ် ကြည့်ရှုနိုင်ပါသည်။', '⚠️ Data has NOT reached DB ({0} failed items in queue). Open Sync Status for details.', lang, result.failed)
        );
        setIsRetrying(false);
        return;
      }

      // 5. If and only if data successfully reached DB without error
      if (typeof window !== 'undefined') {
        localStorage.removeItem('ngwe_quota_write_exhausted');
        localStorage.removeItem('ngwe_quota_exhausted');
        localStorage.removeItem('ngwe_quota_exhausted_at');
      }

      setSuccessMsg(
        pick('✅ ဒေတာများ Cloud Database သို့ အောင်မြင်စွာ ရောက်ရှိသွားပါပြီ!', '✅ Data successfully delivered to Cloud Database!', lang)
      );

      setTimeout(() => {
        setIsRetrying(false);
        setHasQuotaError(false);
        setSuccessMsg(null);
      }, 2500);
    } catch (err: any) {
      console.warn('Retry sync error:', err);
      setErrorMsg(
        pickTpl('❌ DB သို့ ပို့ဆောင်၍ မရသေးပါ: {0}', '❌ Failed to reach DB: {0}', lang, err?.message || 'Error')
      );
      setIsRetrying(false);
    }
  };

  if (!hasQuotaError && !successMsg && !errorMsg) return null;

  return (
    <div className="w-full bg-amber-600 text-white px-4 py-2 shadow-sm border-b border-amber-700 animate-fadeIn">
      <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="flex items-center gap-3 text-left">
          <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
            {successMsg ? <CheckCircle2 className="w-5 h-5 text-white" /> : <AlertTriangle className="w-5 h-5 text-white animate-pulse" />}
          </div>
          <div>
            <h4 className="font-bold text-xs sm:text-sm">
              {successMsg
                ? (pick('Cloud Backup ချိတ်ဆက်မှု အောင်မြင်သည်', 'Cloud Backup Confirmed', lang))
                : errorMsg
                ? (pick('Cloud သို့ ပို့ရန် စောင့်ဆိုင်းနေဆဲ ဖြစ်သည်', 'Waiting for Cloud Backup', lang))
                : isOffline
                ? (pick('📶 အင်တာနက် ချိတ်ဆက်မှု မရှိပါ', '📶 No internet connection', lang))
                : (pick('⏳ Cloud Backup ယာယီ စောင့်ဆိုင်းနေပါသည်', '⏳ Cloud backup is paused temporarily', lang))}
            </h4>
            <p className="text-[11px] sm:text-xs text-amber-50 opacity-95 break-words">
              {successMsg || errorMsg || (isOffline
                ? (pick('အင်တာနက် ပြတ်နေပါသည် — စာရင်းများ ဖုန်းထဲတွင် လုံခြုံစွာ သိမ်းထားပြီး အင်တာနက်ရတာနဲ့ အလိုအလျောက် ပို့ပေးပါမည်။', 'You are offline — records are safe on this device and will back up automatically when back online.', lang))
                : (pick('သင့်စာရင်းများ ဖုန်းထဲတွင် လုံခြုံစွာ သိမ်းထားပြီး ဖြစ်ပါသည်။ ယာယီ ကန့်သတ်ချက် ပြန်ပွင့်တာနဲ့ အလိုအလျောက် Cloud သို့ ပို့ပေးပါမည်။', 'Your records are safe on this device and will back up automatically once capacity resets. Tap Retry anytime to check.', lang)))}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          {onOpenSyncStatus && (
            <button
              type="button"
              onClick={onOpenSyncStatus}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-white/20 hover:bg-white/30 text-white transition-all shadow-sm cursor-pointer whitespace-nowrap"
            >
              <Layers className="w-3.5 h-3.5" />
              <span>{pick('📋 Sync Status ကြည့်ရန်', 'View Sync Status', lang)}</span>
            </button>
          )}

          {!successMsg && (
            <button
              type="button"
              onClick={handleRetrySync}
              disabled={isRetrying}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-white text-rose-700 hover:bg-rose-50 active:scale-95 transition-all shadow-sm cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              {isRetrying ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin text-rose-600" />
                  <span>{pick('DB သို့ စစ်ဆေးနေသည်...', 'Verifying with DB...', lang)}</span>
                </>
              ) : (
                <>
                  <RotateCcw className="w-4 h-4 text-rose-600" />
                  <span>{pick('🔄 ပြန်ပို့၍ စစ်ဆေးမည်', '🔄 Retry & Verify Sync', lang)}</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
