import React, { useState, useEffect } from 'react';
import { Cloud, RefreshCw, Trash2, X, ShieldAlert, CheckCircle2, Layers } from 'lucide-react';
import { syncQueue, SyncQueueItem } from '../lib/syncQueue';
import { friendlySyncErrorMessage } from '../utils/syncErrorMessage';
// [v7.5.99 top-up] Pending sync items carry any wallet currency:
// formatLakhs is aliased to the lakh-only form so no foreign-currency
// amount ever gains a ကျပ် suffix.
import { formatMMK, formatLakhAmount as formatLakhs, getCategoryDisplayName } from '../utils/formatters';
import { useAuth } from '../context/AuthContext';
import { Transaction, Category } from '../types';
import type { Lang } from '../utils/i18n';
import { pick, pickTpl } from '../utils/i18nText';

interface SyncStatusDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  lang: Lang;
  transactions: Transaction[];
  cloudTxIds: Set<string>;
  categories?: Category[];
  onDeleteTransaction: (id: string) => void;
  // [v7.6.60 F7] The DatabaseSyncTrackerModal (and through it the
  // SyncHealthModal repair paths) had no opener anywhere. This
  // drawer is the one sync-detail surface that exists, so it
  // carries the single opener.
  onOpenDatabaseTracker?: () => void;
}

export const SyncStatusDrawer: React.FC<SyncStatusDrawerProps> = ({
  isOpen,
  onClose,
  lang,
  transactions,
  cloudTxIds,
  categories = [],
  onDeleteTransaction,
  onOpenDatabaseTracker,
}) => {
  const { user } = useAuth();
  const [queueItems, setQueueItems] = useState<SyncQueueItem[]>([]);
  // [v7.6.52] Dead-lettered items (permission/quota failures) live
  // outside the queue — without this state they were invisible.
  const [failedItems, setFailedItems] = useState<SyncQueueItem[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const loadQueue = () => {
    setQueueItems(syncQueue.getQueue());
    setFailedItems(syncQueue.getFailedItems());
  };

  useEffect(() => {
    if (isOpen) {
      loadQueue();
      const unsubscribe = syncQueue.subscribe((items) => {
        setQueueItems(items);
        setFailedItems(syncQueue.getFailedItems());
      });
      return () => {
        unsubscribe();
      };
    }
  }, [isOpen]);

  // Find local transactions that are not in cloudTxIds or are in queue
  const pendingOrFailedTransactions = transactions.filter((t) => {
    const isPendingInQueue = queueItems.some((q) => q.entityType === 'transactions' && q.entityId === t.id);
    const notInCloud = !cloudTxIds.has(t.id);
    // [v7.6.56] A dead-lettered record is pending/failed even when a
    // stale cloudTxIds still contains its id and no queue task
    // remains for it — without this leg it vanished from the list.
    const isDeadLettered = syncQueue.isEntityInDeadLetter('transactions', t.id);
    return isPendingInQueue || notInCloud || isDeadLettered;
  });

  // [v7.5.60 M-22] Pending records that never entered the queue were
  // computed but never rendered — this is where they are listed.
  const pendingNotInQueue = pendingOrFailedTransactions.filter(
    (t) => !queueItems.some((q) => q.entityType === 'transactions' && q.entityId === t.id)
  );

  // [v7.6.56] Header count: queued + dead-lettered + pending records
  // never queued. A dead-lettered record appears in BOTH failedItems
  // and pendingNotInQueue — subtract that overlap so one record is
  // never counted twice.
  const pendingNotInQueueOverlap = pendingNotInQueue.filter((t) =>
    failedItems.some((f) => f.entityType === 'transactions' && f.entityId === t.id)
  ).length;
  const headerPendingCount =
    queueItems.length + failedItems.length + pendingNotInQueue.length - pendingNotInQueueOverlap;

  // [v7.5.60 S-93] A retry is only a success if the item actually left
  // the queue afterwards — processQueue() returning without throwing
  // does NOT prove the record reached Cloud.
  const isStillQueued = (entityType: string, entityId: string) =>
    syncQueue.getQueue().some((q) => q.entityType === entityType && q.entityId === entityId);

  const handleRetryItem = async (item: SyncQueueItem) => {
    setIsProcessing(true);
    setActionNotice(null);
    try {
      syncQueue.enqueue(item.entityType, item.entityId, item.operation, item.targetUid, item.data);
      await syncQueue.processQueue();
      loadQueue();
      if (isStillQueued(item.entityType, item.entityId)) {
        setActionNotice(
          pickTpl('⚠️ မအောင်မြင်သေးပါ — မှတ်တမ်း {0} သည် Queue ထဲတွင် ကျန်နေသေးသည်။ နောက်တစ်ကြိမ် ကြိုးစားပါ', '⚠️ Not synced yet — item {0} is still in the queue. Please try again.', lang, item.entityId)
        );
      } else {
        setActionNotice(
          pickTpl('✅ အမှတ် {0} ကို DB သို့ ထပ်မံ ပို့ဆောင်ပြီးပါပြီ!', '✅ Successfully retried syncing item {0}!', lang, item.entityId)
        );
      }
    } catch (err: any) {
      setActionNotice(
        pickTpl('❌ ထပ်မံပို့ဆောင်မှု မအောင်မြင်ပါ: {0}', '❌ Retry failed: {0}', lang, err?.message || 'Error')
      );
    } finally {
      setIsProcessing(false);
    }
  };

  // [v7.5.60 M-22] Retry for a pending record that is not in the queue:
  // enqueue it first, then process and verify it actually left the queue.
  const handleRetryTransaction = async (tx: Transaction) => {
    if (!user?.uid) {
      setActionNotice(
        pick('❌ ထပ်ကြိုးစားရန် အကောင့်ဝင်ရန် လိုအပ်ပါသည်', '❌ Sign in to retry sync', lang)
      );
      return;
    }
    setIsProcessing(true);
    setActionNotice(null);
    try {
      syncQueue.enqueue('transactions', tx.id, 'upsert', user.uid, tx as any);
      await syncQueue.processQueue();
      loadQueue();
      if (isStillQueued('transactions', tx.id)) {
        setActionNotice(
          pickTpl('⚠️ မအောင်မြင်သေးပါ — မှတ်တမ်း {0} သည် Queue ထဲတွင် ကျန်နေသေးသည်။ နောက်တစ်ကြိမ် ကြိုးစားပါ', '⚠️ Not synced yet — record {0} is still in the queue. Please try again.', lang, tx.id)
        );
      } else {
        setActionNotice(
          pick('✅ မှတ်တမ်းကို Cloud သို့ ထပ်မံ ပို့ဆောင်ပြီးပါပြီ!', '✅ Record synced to Cloud!', lang)
        );
      }
    } catch (err: any) {
      setActionNotice(
        pickTpl('❌ ထပ်မံပို့ဆောင်မှု မအောင်မြင်ပါ: {0}', '❌ Retry failed: {0}', lang, err?.message || 'Error')
      );
    } finally {
      setIsProcessing(false);
    }
  };

  const handleDeleteLocalCopy = (entityType: string, entityId: string) => {
    // [v7.5.60 M-23] The old "စက်တွင်း ဖျက်မည်" label + confirm sounded
    // like deleting a spare local copy. In truth this deletes the ONE
    // and only copy when the record has not reached Cloud yet — say so.
    if (
      window.confirm(
        pick('⚠️ သတိပေးချက်: ဤမှတ်တမ်းသည် Cloud ကို မရောက်သေးပါ — ဖျက်လိုက်ရင် ပြန်ရမည် မဟုတ်ပါ။ မှတ်တမ်း အပြီးဖျက်ရန် သေချာပါသလား?', '⚠️ Warning: this record has NOT reached Cloud yet — deleting it removes the only copy forever. Delete the record permanently?', lang)
      )
    ) {
      syncQueue.remove(entityType as any, entityId);
      if (entityType === 'transactions') {
        onDeleteTransaction(entityId);
      }
      loadQueue();
      setActionNotice(
        pick('🗑️ မှတ်တမ်းကို အပြီးဖျက်ပြီးပါပြီ', '🗑️ Record permanently deleted', lang)
      );
    }
  };

  const handleRetryAll = async () => {
    setIsProcessing(true);
    setActionNotice(null);
    try {
      const beforeCount = syncQueue.getQueue().length;
      await syncQueue.processQueue();
      loadQueue();
      const remaining = syncQueue.getQueue().length;
      // [v7.5.60 S-93] Report the real outcome, not a blanket success.
      if (remaining > 0) {
        setActionNotice(
          pickTpl('⚠️ {0} ခုထဲမှ {1} ခု မအောင်မြင်သေးပါ — Queue ထဲတွင် ကျန်နေသည်။ နောက်တစ်ကြိမ် ကြိုးစားပါ', '⚠️ {1} of {0} items are still in the queue — not all synced. Please try again.', lang, beforeCount, remaining)
        );
      } else {
        setActionNotice(
          pick('✅ အားလုံးကို DB သို့ ပြန်လည် ပို့ဆောင်ပြီးပါပြီ!', '✅ Processed all pending sync items!', lang)
        );
      }
    } catch (err: any) {
      setActionNotice(
        pickTpl('❌ အားလုံးပို့ဆောင်မှုတွင် အမှားရှိသည်: {0}', '❌ Error processing queue: {0}', lang, err?.message)
      );
    } finally {
      setIsProcessing(false);
    }
  };

  // [v7.6.52] Retry one dead-lettered item: move it back to the
  // queue, process, and verify it actually left both lists.
  const handleRetryFailedItem = async (item: SyncQueueItem) => {
    setIsProcessing(true);
    setActionNotice(null);
    try {
      const moved = syncQueue.retryFailedItem(item.entityType, item.entityId);
      if (moved) await syncQueue.processQueue();
      loadQueue();
      const stillFailed = syncQueue.isEntityInDeadLetter(item.entityType, item.entityId);
      const stillQueued = isStillQueued(item.entityType, item.entityId);
      if (!stillFailed && !stillQueued) {
        setActionNotice(
          pickTpl('✅ အမှတ် {0} ကို DB သို့ ထပ်မံ ပို့ဆောင်ပြီးပါပြီ!', '✅ Successfully retried syncing item {0}!', lang, item.entityId)
        );
      } else {
        setActionNotice(
          pickTpl('⚠️ မအောင်မြင်သေးပါ — အမှတ် {0} သည် ထပ်မံကြိုးစားရန် ကျန်နေသေးသည်။', '⚠️ Not synced yet — item {0} still needs retry.', lang, item.entityId)
        );
      }
    } catch (err: any) {
      setActionNotice(
        pickTpl('❌ ထပ်မံပို့ဆောင်မှု မအောင်မြင်ပါ: {0}', '❌ Retry failed: {0}', lang, err?.message || 'Error')
      );
    } finally {
      setIsProcessing(false);
    }
  };

  const handleRetryAllFailed = async () => {
    setIsProcessing(true);
    setActionNotice(null);
    try {
      const beforeCount = syncQueue.getFailedItems().length;
      syncQueue.retryAllFailed();
      await syncQueue.processQueue();
      loadQueue();
      const remaining = syncQueue.getFailedItems().length + syncQueue.getQueue().length;
      if (remaining > 0) {
        setActionNotice(
          pickTpl('⚠️ {0} ခုထဲမှ {1} ခု မအောင်မြင်သေးပါ — နောက်တစ်ကြိမ် ကြိုးစားပါ', '⚠️ {1} item(s) still pending — please try again.', lang, beforeCount, remaining)
        );
      } else {
        setActionNotice(
          pick('✅ မအောင်မြင်သော အရာအားလုံးကို ထပ်မံ ပို့ဆောင်ပြီးပါပြီ!', '✅ All failed items retried successfully!', lang)
        );
      }
    } catch (err: any) {
      setActionNotice(
        pickTpl('❌ အားလုံးပို့ဆောင်မှုတွင် အမှားရှိသည်: {0}', '❌ Error processing queue: {0}', lang, err?.message)
      );
    } finally {
      setIsProcessing(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex justify-end animate-in fade-in duration-200">
      <div className="bg-white w-full max-w-lg h-full shadow-2xl border-l border-slate-200 flex flex-col overflow-hidden">
        {/* Drawer Header */}
        <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center shrink-0 shadow-2xs">
              <Layers className="w-4 h-4 stroke-[2.5]" />
            </div>
            <div className="min-w-0">
              <h2 className="font-bold text-sm sm:text-base text-slate-900">
                {pick('Database Sync Status & Error Tracker', 'Sync Status & Error Tracker', lang)}
              </h2>
              <p className="text-[11px] text-slate-500 font-medium">
                {pickTpl('မအောင်မြင်သေးသော / စောင့်ဆိုင်းနေသော မှတ်တမ်းများ ({0} ခု)', '{0} items pending or failed sync', lang, headerPendingCount)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-slate-200/80 hover:bg-slate-300 text-slate-700 flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Action Notice Banner */}
        {actionNotice && (
          <div className="mx-4 mt-4 p-3 rounded-2xl bg-indigo-50 border border-indigo-200 text-xs text-indigo-950 font-medium flex items-center justify-between shrink-0">
            <span className="min-w-0">{actionNotice}</span>
            <button onClick={() => setActionNotice(null)} className="text-indigo-600 font-bold ml-2 shrink-0">×</button>
          </div>
        )}

        {/* Drawer Body - Failed / Pending Queue Items */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden p-4 sm:p-5 space-y-3.5">
          {queueItems.length === 0 && failedItems.length === 0 && pendingOrFailedTransactions.length === 0 ? (
            <div className="py-20 text-center text-slate-400 space-y-3">
              <CheckCircle2 className="w-12 h-12 mx-auto text-emerald-500" />
              <p className="text-sm font-bold text-slate-800">
                {pick('ချိတ်ဆက်မှု အားလုံး ပြီးပြည့်စုံပါသည် (All Synced)', 'All items successfully synced to Cloud DB!', lang)}
              </p>
              <p className="text-xs text-slate-500 max-w-xs mx-auto">
                {pick('စက်တွင်းရှိ မှတ်တမ်းအားလုံးသည် Google Cloud Firestore Database သို့ အပြည့်အဝ ရောက်ရှိပြီး ဖြစ်ပါသည်။', 'All local records are fully confirmed and stored in the remote cloud database.', lang)}
              </p>
            </div>
          ) : (
            <>
              {/* Queue Items List */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700">
                    {pick('Sync Queue & Failed Operations', 'Sync Queue & Failed Operations', lang)}
                  </span>
                  <button
                    type="button"
                    onClick={handleRetryAll}
                    disabled={isProcessing}
                    className="px-3 py-1.5 rounded-xl text-xs font-bold bg-indigo-600 text-white hover:bg-indigo-700 transition-all shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isProcessing ? 'animate-spin' : ''}`} />
                    <span>{pick('အားလုံး ထပ်မံကြိုးစားမည် (Retry All)', 'Retry All', lang)}</span>
                  </button>
                </div>

                {queueItems.map((item) => {
                  const isFailed = item.status === 'failed';
                  const txData = item.data;
                  // [v7.5.60] Display in lakhs; exact kyat in the tooltip.
                  const amt = txData?.amount ? formatLakhs(txData.amount, lang) : '';
                  const amtExact = txData?.amount ? formatMMK(txData.amount) : '';

                  return (
                    <div
                      key={item.id}
                      className={`p-4 rounded-2xl border space-y-2.5 transition-all ${
                        isFailed ? 'bg-rose-50/70 border-rose-200' : 'bg-amber-50/70 border-amber-200'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${isFailed ? 'bg-rose-500 animate-ping' : 'bg-amber-500'}`} />
                          <span className="font-bold text-xs text-slate-900 uppercase truncate">
                            {item.entityType} ({item.operation})
                          </span>
                        </div>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-white/80 border text-slate-600 font-semibold shrink-0">
                          {isFailed ? (pick('❌ မအောင်မြင် (Failed)', 'Failed', lang)) : (pick('⏳ စောင့်ဆိုင်းဆဲ', 'Pending', lang))}
                        </span>
                      </div>

                      {/* Transaction info if available */}
                      {txData && (
                        <div className="bg-white/90 p-2.5 rounded-xl border border-slate-200 text-xs space-y-1">
                          <div className="flex items-center justify-between font-bold text-slate-900">
                            <span className="min-w-0 truncate">{getCategoryDisplayName(txData.category, categories, lang)}</span>
                            {amt && <span className="font-mono text-emerald-700 shrink-0" title={amtExact}>{amt}</span>}
                          </div>
                          {txData.note && <p className="text-slate-600 italic text-[11px]">"{txData.note}"</p>}
                        </div>
                      )}

                      {/* Exact Error Message from Firestore Operation */}
                      {item.lastError && (
                        <div className="p-2.5 rounded-xl bg-rose-100/80 border border-rose-300 text-xs text-rose-950 space-y-1">
                          <div className="font-bold flex items-center gap-1 text-rose-900">
                            <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                            <span>{pick('Firestore Operation Error:', 'Firestore Error Message:', lang)}</span>
                          </div>
                          <p className="font-mono text-[11px] bg-white p-2 rounded-lg border border-rose-200 text-rose-900 break-all">
                            {friendlySyncErrorMessage(item.lastError, lang) || item.lastError}
                          </p>
                        </div>
                      )}

                      {/* Context-aware Actions: Retry or Delete Local Copy */}
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => handleRetryItem(item)}
                          disabled={isProcessing}
                          className="flex-1 py-2 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-xs disabled:opacity-50"
                        >
                          <RefreshCw className="w-3 h-3" />
                          <span>{pick('🔄 Retry (ထပ်ကြိုးစားမည်)', 'Retry', lang)}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteLocalCopy(item.entityType, item.entityId)}
                          disabled={isProcessing}
                          className="py-2 px-3 rounded-xl bg-rose-100 hover:bg-rose-200 text-rose-800 font-bold text-xs flex items-center gap-1.5 transition-all cursor-pointer"
                          title={pick('ဤမှတ်တမ်းသည် Cloud ကို မရောက်သေးပါ — ဖျက်လိုက်ရင် ပြန်ရမည် မဟုတ်ပါ', 'This record has not reached Cloud yet — deleting removes it forever', lang)}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>{pick('မှတ်တမ်း အပြီးဖျက်မည်', 'Delete Record Permanently', lang)}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* [v7.6.52] Dead-lettered items: permission/quota
                  failures that will NOT auto-retry. Previously these
                  were invisible — the delete or write simply never
                  landed and nothing said so. */}
              {failedItems.length > 0 && (
                <div className="space-y-3 pt-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-rose-800">
                      {pickTpl('မအောင်မြင်သော အရာများ — အလိုအလျောက် ထပ်မကြိုးစားပါ ({0} ခု)', 'Failed items — will NOT auto-retry ({0})', lang, failedItems.length)}
                    </span>
                    <button
                      type="button"
                      onClick={handleRetryAllFailed}
                      disabled={isProcessing}
                      className="px-3 py-1.5 rounded-xl text-xs font-bold bg-rose-600 text-white hover:bg-rose-700 transition-all shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isProcessing ? 'animate-spin' : ''}`} />
                      <span>{pick('အားလုံး ထပ်မံကြိုးစားမည် (Retry All)', 'Retry All Failed', lang)}</span>
                    </button>
                  </div>
                  {failedItems.map((item) => {
                    const txData = item.data;
                    const amt = txData?.amount ? formatLakhs(txData.amount, lang) : '';
                    const amtExact = txData?.amount ? formatMMK(txData.amount) : '';
                    return (
                      <div key={item.id} className="p-4 rounded-2xl border space-y-2.5 bg-rose-50/70 border-rose-200">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="w-2.5 h-2.5 rounded-full shrink-0 bg-rose-500" />
                            <span className="font-bold text-xs text-slate-900 uppercase truncate">
                              {item.entityType} ({item.operation})
                            </span>
                          </div>
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-white/80 border text-rose-700 font-semibold shrink-0">
                            {pick('❌ မအောင်မြင် (Failed)', 'Failed', lang)}
                          </span>
                        </div>
                        {txData && (
                          <div className="bg-white/90 p-2.5 rounded-xl border border-slate-200 text-xs space-y-1">
                            <div className="flex items-center justify-between font-bold text-slate-900">
                              <span className="min-w-0 truncate">{getCategoryDisplayName(txData.category, categories, lang)}</span>
                              {amt && <span className="font-mono text-emerald-700 shrink-0" title={amtExact}>{amt}</span>}
                            </div>
                            {txData.note && <p className="text-slate-600 italic text-[11px]">"{txData.note}"</p>}
                          </div>
                        )}
                        {item.lastError && (
                          <div className="p-2.5 rounded-xl bg-rose-100/80 border border-rose-300 text-xs text-rose-950 space-y-1">
                            <div className="font-bold flex items-center gap-1 text-rose-900">
                              <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                              <span>{pick('Firestore Operation Error:', 'Firestore Error Message:', lang)}</span>
                            </div>
                            <p className="font-mono text-[11px] bg-white p-2 rounded-lg border border-rose-200 text-rose-900 break-all">
                              {friendlySyncErrorMessage(item.lastError, lang) || item.lastError}
                            </p>
                          </div>
                        )}
                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => handleRetryFailedItem(item)}
                            disabled={isProcessing}
                            className="flex-1 py-2 px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-xs disabled:opacity-50"
                          >
                            <RefreshCw className="w-3 h-3" />
                            <span>{pick('🔄 Retry (ထပ်ကြိုးစားမည်)', 'Retry', lang)}</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* [v7.5.60 M-22] Pending records NOT in the queue — previously
                  computed but never shown anywhere, so the user knew a
                  count existed but could never see or retry the records. */}
              {pendingNotInQueue.length > 0 && (
                <div className="space-y-3 pt-1">
                  <span className="text-xs font-bold text-slate-700">
                    {pickTpl('Queue ထဲ မဝင်သေးတဲ့ ပို့ရန်ကျန် စာရင်းများ ({0} ခု)', 'Pending records not in queue ({0})', lang, pendingNotInQueue.length)}
                  </span>
                  {pendingNotInQueue.map((tx) => (
                    <div
                      key={tx.id}
                      className="p-4 rounded-2xl border space-y-2.5 bg-slate-50/70 border-slate-200"
                    >
                      <div className="bg-white/90 p-2.5 rounded-xl border border-slate-200 text-xs space-y-1">
                        <div className="flex items-center justify-between font-bold text-slate-900 gap-2">
                          <span className="min-w-0 truncate">{getCategoryDisplayName(tx.category, categories, lang)}</span>
                          <span
                            className={`font-mono shrink-0 ${tx.type === 'income' ? 'text-emerald-700' : 'text-slate-800'}`}
                            title={formatMMK(tx.amount || 0)}
                          >
                            {tx.type === 'income' ? '+' : '-'}{formatLakhs(tx.amount || 0, lang)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-slate-500">
                          <span className="font-mono text-[11px]">{tx.date}</span>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200">
                            {pick('⏳ Cloud မရောက်သေးပါ', 'Not synced yet', lang)}
                          </span>
                        </div>
                        {tx.note && <p className="text-slate-600 italic text-[11px]">"{tx.note}"</p>}
                      </div>
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => handleRetryTransaction(tx)}
                          disabled={isProcessing}
                          className="flex-1 py-2 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-xs disabled:opacity-50"
                        >
                          <RefreshCw className="w-3 h-3" />
                          <span>{pick('🔄 Retry (ထပ်ကြိုးစားမည်)', 'Retry', lang)}</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        {/* Drawer Footer */}
        <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between shrink-0 text-xs gap-2">
          <span className="text-slate-500 font-medium min-w-0 truncate">
            {pick('စက်တွင်း ဒေတာများ လုံခြုံစွာ ရှိနေပါသည်', 'Local data is safely stored on device', lang)}
          </span>
          <div className="flex items-center gap-2 shrink-0">
            {/* [v7.6.60 F7] The single opener for the database sync
                tracker (and through it the SyncHealth repair paths).
                The drawer and the tracker modal share z-50 and the
                drawer mounts later, so the drawer MUST close here —
                otherwise the tracker opens underneath it and looks
                dead. No other button changes behaviour. */}
            {onOpenDatabaseTracker && (
              <details className="relative">
                <summary className="list-none px-3 py-2 rounded-xl bg-slate-200/80 hover:bg-slate-200 text-slate-700 font-bold transition-all cursor-pointer select-none">
                  {pick('⚙️ စက်ပိုင်းစစ်ဆေးချက်', '⚙️ Advanced', lang)}
                </summary>
                <div className="absolute right-0 bottom-full mb-2 w-52 bg-white border border-slate-200 rounded-xl shadow-lg p-2 z-10">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenDatabaseTracker();
                    }}
                    className="w-full px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs transition-all cursor-pointer text-left"
                  >
                    {pick('Sync အသေးစိတ် ကြည့်မည်', 'View full sync details', lang)}
                  </button>
                </div>
              </details>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-bold transition-all cursor-pointer shrink-0"
            >
              {pick('ပိတ်မည်', 'Close', lang)}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
