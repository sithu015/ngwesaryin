import React from 'react';
import { Cloud, WifiOff, AlertTriangle, Clock, RefreshCw, X, CheckCircle2, ShieldAlert } from 'lucide-react';
import { Transaction, Category } from '../types';
import { getTransactionSyncStatus } from '../utils/transactionSyncStatus';
import { formatMMK, getCategoryDisplayName } from '../utils/formatters';
import { syncQueue } from '../lib/syncQueue';
import type { Lang } from '../utils/i18n';
import { labelOf, pick } from '../utils/i18nText';

interface TransactionSyncDetailModalProps {
  transaction: Transaction | null;
  cloudTxIds?: Set<string>;
  categories?: Category[];
  lang: Lang;
  onClose: () => void;
  onRefreshSync: () => void;
}

export const TransactionSyncDetailModal: React.FC<TransactionSyncDetailModalProps> = ({
  transaction,
  cloudTxIds,
  categories = [],
  lang,
  onClose,
  onRefreshSync,
}) => {
  const [isRetrying, setIsRetrying] = React.useState(false);
  // [v7.5.60] Retry result shown in the modal (F-S10) — never report
  // success without checking whether the item actually left the queue.
  const [retryResult, setRetryResult] = React.useState<'success' | 'failed' | null>(null);
  React.useEffect(() => {
    setRetryResult(null);
  }, [transaction?.id]);

  if (!transaction) return null;

  const syncInfo = getTransactionSyncStatus(transaction, cloudTxIds);
  const categoryName = getCategoryDisplayName(transaction.category, categories, lang);

  const handleRetry = async () => {
    setIsRetrying(true);
    setRetryResult(null);
    try {
      syncQueue.enqueue(
        'transactions',
        transaction.id,
        'upsert',
        transaction.userId || 'guest',
        transaction
      );
      const result = await syncQueue.processQueue();
      // Verify honestly: success only if the queue confirms it (same
      // client-side proxy as SyncStatusDrawer S-93 — the item is gone
      // from the pending queue / listed as succeeded).
      const succeeded =
        result.succeededEntityIds.some(
          (e) => e.entityType === 'transactions' && e.entityId === transaction.id
        ) || !syncQueue.isEntityPending('transactions', transaction.id);
      setRetryResult(succeeded ? 'success' : 'failed');
      onRefreshSync();
    } catch (err) {
      console.error('Retry sync failed:', err);
      setRetryResult('failed');
    } finally {
      setIsRetrying(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200">
      <div className="bg-white rounded-3xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden space-y-4 p-5 sm:p-6 relative">
        {/* Close Button */}
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Modal Header */}
        <div className="flex items-center gap-3 pr-8">
          <div className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${
            syncInfo.state === 'synced'
              ? 'bg-emerald-100 text-emerald-700'
              : syncInfo.state === 'failed'
              ? 'bg-rose-100 text-rose-700'
              : syncInfo.state === 'offline'
              ? 'bg-slate-100 text-slate-700'
              : 'bg-amber-100 text-amber-700'
          }`}>
            {syncInfo.state === 'synced' && <Cloud className="w-6 h-6" />}
            {syncInfo.state === 'failed' && <AlertTriangle className="w-6 h-6" />}
            {syncInfo.state === 'offline' && <WifiOff className="w-6 h-6" />}
            {syncInfo.state === 'pending' && <Clock className="w-6 h-6" />}
          </div>
          <div>
            <h3 className="font-bold text-slate-900 text-base">
              {pick('မှတ်တမ်း သိမ်းဆည်းမှု အခြေအနေ', 'Record Backup Status', lang)}
            </h3>
            <p className="text-xs text-slate-500 font-mono break-all">ID: {transaction.id}</p>
          </div>
        </div>

        {/* Status Badge Box */}
        <div className={`p-3.5 rounded-2xl border flex items-center justify-between gap-3 ${syncInfo.badgeClass}`}>
          <div className="flex items-center gap-2 font-bold text-xs">
            <span>{labelOf(syncInfo, lang)}</span>
          </div>
          <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-white/80 font-bold uppercase">
            {syncInfo.state}
          </span>
        </div>

        {/* Transaction Summary Card */}
        <div className="bg-slate-50 rounded-2xl p-3.5 border border-slate-200/80 space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-slate-500">{pick('ငွေပမာဏ:', 'Amount:', lang)}</span>
            <span className={`font-mono font-bold text-sm ${transaction.type === 'income' ? 'text-emerald-700' : 'text-rose-600'}`}>
              {transaction.type === 'income' ? '+' : '-'}{formatMMK(transaction.amount)}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-500">{pick('ကဏ္ဍ / မှတ်ချက်:', 'Category / Note:', lang)}</span>
            <span className="font-semibold text-slate-800 truncate max-w-[200px]">
              {categoryName} {transaction.note ? `("${transaction.note}")` : ''}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-500">{pick('ရက်စွဲ:', 'Date:', lang)}</span>
            <span className="font-mono font-medium text-slate-700">{transaction.date}</span>
          </div>
        </div>

        {/* Plain Reassuring Reason Box */}
        {syncInfo.errorMessage && (
          <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs space-y-2 text-amber-950">
            <div className="font-bold flex items-center gap-1.5 text-amber-900">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>{pick('Cloud သို့ မပို့နိုင်သေးသည့် အကြောင်းရင်း', 'Why cloud backup is waiting', lang)}</span>
            </div>
            <p className="text-[11px] text-amber-800 leading-relaxed">
              {pick('စိတ်မပူပါနှင့် — ဤမှတ်တမ်းသည် သင့်ဖုန်း/စက်ထဲတွင် လုံခြုံစွာ ရှိနေပါသည်။ အင်တာနက် သို့မဟုတ် ဆာဗာ အဆင်ပြေသည့်အခါ အလိုအလျောက် Cloud သို့ ပို့ပေးပါမည်။', 'Your record is safely saved on this device and will upload automatically as soon as the connection settles.', lang)}
            </p>
            <details className="pt-1">
              <summary className="text-[10px] font-semibold text-amber-700 cursor-pointer hover:underline">
                {pick('စက်ပိုင်းဆိုင်ရာ အသေးစိတ် (Technical Detail)', 'Technical Detail', lang)}
              </summary>
              <p className="mt-1.5 font-mono text-[10px] bg-white/90 p-2 rounded-xl border border-amber-200 text-slate-700 break-all">
                {syncInfo.errorMessage}
              </p>
            </details>
          </div>
        )}

        {syncInfo.state === 'synced' && (
          <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs flex items-center gap-2 text-emerald-900">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>
              {pick('ဤမှတ်တမ်းသည် Cloud ထဲသို့ လုံခြုံစွာ Backup သိမ်းဆည်းပြီး ဖြစ်ပါသည်။ မည်သည့်စက်မှမဆို အချိန်မရွေး ကြည့်ရှုနိုင်ပါသည်။', 'This record is safely backed up to your cloud account and available across all your devices.', lang)}
            </span>
          </div>
        )}

        {/* [v7.5.60] Retry result (F-S10) — shown in the modal so the user
            knows whether the retry actually worked. */}
        {retryResult && (
          <div
            className={`p-3.5 rounded-2xl border text-xs flex items-center gap-2 ${
              retryResult === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}
          >
            {retryResult === 'success' ? (
              <>
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>
                  {pick('✅ Cloud ရောက်သွားပြီ', '✅ Synced to the Cloud', lang)}
                </span>
              </>
            ) : (
              <>
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>
                  {pick('❌ မရသေးပါ — အင်တာနက်ကို စစ်ပြီး နောက်တစ်ကြိမ် ကြိုးစားပါ', '❌ Not synced yet — check your connection and try again', lang)}
                </span>
              </>
            )}
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex items-center gap-2 pt-2">
          {/* [v7.5.60] No Retry button for an already-synced record (F-S10) —
              retrying it is meaningless. */}
          {syncInfo.state !== 'synced' && (
            <button
              type="button"
              onClick={handleRetry}
              disabled={isRetrying}
              className="flex-1 py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer shadow-sm disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRetrying ? 'animate-spin' : ''}`} />
              <span>{pick('ထပ်မံ စင့်ခ်လုပ်မည် (Retry Sync)', 'Retry Sync', lang)}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="py-2.5 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-all cursor-pointer"
          >
            {pick('ပိတ်မည်', 'Close', lang)}
          </button>
        </div>
      </div>
    </div>
  );
};
