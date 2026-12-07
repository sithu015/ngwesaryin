/**
 * [v6.15.0] ConflictBanner — End-user-friendly Multi-Device Comparison & Choice UI.
 *
 * Shows a calm dismissible pill when genuine concurrent multi-device edits need review.
 * Renders plain human-readable names, translated field labels, formatted nested lists
 * (never `[object Object]` or `1/1/1970`), and one-tap Keep Cloud vs Restore Device actions.
 */

import React, { useEffect, useState, useCallback } from 'react';
import { AlertTriangle, X, Trash2, CheckCircle2, RefreshCw, Smartphone, Cloud, Check } from 'lucide-react';
import {
  getConflicts,
  clearAllConflicts,
  removeConflict,
  markResolved,
  getMeaningfulConflictDiffs,
  getEntityTypeBadge,
  getFieldLabel,
  formatConflictValue,
  formatFriendlyTimestamp,
  getFriendlyRecordTitle,
  type ConflictRecord,
} from '../utils/conflictResolver';
import { syncQueue, type SyncEntityType } from '../lib/syncQueue';
import { useAuth } from '../context/AuthContext';
import { t, type Lang } from '../utils/i18n';
import { pick } from '../utils/i18nText';

export {
  getEntityTypeBadge,
  getFieldLabel,
  formatConflictValue,
  formatFriendlyTimestamp,
  getFriendlyRecordTitle,
};

const RESTORABLE_TYPES = new Set<string>([
  'transactions', 'debts', 'wallets', 'categories', 'budgets',
  'savingsTargets', 'shops', 'vehicles', 'fuelLogs',
  'vehicleMaintenance', 'tirePressureLogs',
]);

interface ConflictBannerProps {
  lang: Lang;
}

export const ConflictBanner: React.FC<ConflictBannerProps> = ({ lang }) => {
  const { user } = useAuth();
  const [records, setRecords] = useState<ConflictRecord[]>([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [clearAllArmed, setClearAllArmed] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const refresh = useCallback(() => {
    setRecords(getConflicts());
  }, []);

  useEffect(() => {
    refresh();
    const onDetected = () => refresh();
    const onUpdated = () => refresh();
    window.addEventListener('ngwe:conflict-detected', onDetected as any);
    window.addEventListener('ngwe:conflict-updated', onUpdated as any);
    return () => {
      window.removeEventListener('ngwe:conflict-detected', onDetected as any);
      window.removeEventListener('ngwe:conflict-updated', onUpdated as any);
    };
  }, [refresh]);

  const unresolved = records.filter((r) => !r.resolved);

  if (unresolved.length === 0) return null;

  const handleKeepMine = async (c: ConflictRecord) => {
    setBusyId(c.id);
    setNotice(null);
    try {
      const targetUid = (c.localSnapshot?.userId as string) || user?.uid || 'guest';
      const restored = {
        ...c.localSnapshot,
        id: c.entityId,
        version: Math.max(Number(c.cloudVersion) || 0, Number(c.localVersion) || 0) + 1,
        updatedAt: Date.now(),
        lastEditedBy: user?.uid || targetUid,
      };
      syncQueue.enqueue(
        c.entityType as SyncEntityType,
        c.entityId,
        'upsert',
        targetUid,
        restored,
      );
      const result = await syncQueue.processQueue();
      const ok =
        result.succeededEntityIds.some((e) => e.entityId === c.entityId) ||
        !syncQueue.isEntityPending(c.entityType as SyncEntityType, c.entityId);
      if (ok) {
        markResolved(c.id);
        refresh();
        setNotice({
          kind: 'ok',
          text: pick('✅ ဤစက်မှ ပြင်ဆင်ချက်ကို Cloud သို့ ပြန်သိမ်းပြီးပါပြီ', '✅ Your device version has been restored to Cloud', lang),
        });
      } else {
        setNotice({
          kind: 'err',
          text: pick('❌ ပြန်ပို့၍ မရသေးပါ — အင်တာနက်စစ်ပြီး ထပ်ကြိုးစားပါ', '❌ Could not send back yet — check connection and retry', lang),
        });
      }
    } catch (err) {
      console.error('[ConflictBanner] keep-mine failed:', err);
      setNotice({
        kind: 'err',
        text: pick('❌ ပြန်ပို့၍ မရသေးပါ — အင်တာနက်စစ်ပြီး ထပ်ကြိုးစားပါ', '❌ Could not send back yet — check connection and retry', lang),
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <>
      {/* Calm Floating Pill */}
      <div className="fixed top-16 sm:top-20 right-3 z-40 max-w-xs">
        <button
          type="button"
          onClick={() => setIsModalOpen(true)}
          className="w-full flex items-center gap-2 px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/90 border border-amber-300 dark:border-amber-700/80 shadow-md hover:bg-amber-100 dark:hover:bg-amber-900/90 active:scale-95 transition-all text-left cursor-pointer"
        >
          <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-300 shrink-0" />
          <div className="flex-1 min-w-0">
            <div className="text-[11px] font-black text-amber-900 dark:text-amber-100 leading-tight flex items-center gap-1.5">
              <span className="truncate">
                {pick('စက် ၂ ခု ပြင်ဆင်မှု ကွဲနေသည်', 'Edited differently on 2 devices', lang)}
              </span>
              <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-amber-200 dark:bg-amber-800 text-amber-950 dark:text-amber-100 shrink-0">
                {unresolved.length}
              </span>
            </div>
            <div className="text-[10px] text-amber-700 dark:text-amber-300 truncate">
              {pick('နှိပ်ပြီး ကြိုက်ရာ ရွေးချယ်ပါ', 'Tap to choose which version to keep', lang)}
            </div>
          </div>
        </button>
      </div>

      {/* End-User Friendly Review Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-y-auto overflow-x-hidden">
          <div className="w-full max-w-2xl bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 my-8 overflow-hidden">
            {/* Header */}
            <div className="flex items-center justify-between p-4 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2 min-w-0">
                <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                  {t('sync.conflictResolution', lang)}
                </h3>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 dark:bg-amber-900/60 text-amber-900 dark:text-amber-200 shrink-0">
                  {unresolved.length}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                aria-label={pick('ပိတ်မည်', 'Close', lang)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Clear Intro */}
            <div className="px-4 pt-3 pb-2 space-y-2">
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {pick(
                  'စက် ၂ ခုမှာ တစ်ချိန်တည်း ပြင်မိထားလို့ Cloud ပေါ်ရှိ နောက်ဆုံးစာရင်းကို လုံခြုံစွာ သိမ်းထားပေးပါတယ်။ အောက်မှာ ယှဉ်ကြည့်ပြီး ကြိုက်နှစ်သက်ရာကို ရွေးချယ်နိုင်ပါတယ်။',
                  'This item was edited on two devices around the same time, so the latest Cloud copy is safely active. Compare both below and keep whichever you prefer.',
                  lang,
                )}
              </p>
              {notice && (
                <p
                  className={`text-xs font-bold p-2.5 rounded-xl border ${
                    notice.kind === 'ok'
                      ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800'
                      : 'bg-rose-50 dark:bg-rose-950/60 text-rose-800 dark:text-rose-200 border-rose-200 dark:border-rose-800'
                  }`}
                >
                  {notice.text}
                </p>
              )}
            </div>

            {/* Side-by-Side Comparison List */}
            <div className="px-4 py-2 max-h-[55vh] overflow-y-auto overflow-x-hidden space-y-3">
              {unresolved.map((c) => {
                const rows = getMeaningfulConflictDiffs(c.localSnapshot, c.cloudSnapshot);
                const entityBadge = getEntityTypeBadge(c.entityType, lang);
                const title = getFriendlyRecordTitle(c, lang);
                const localWhen = formatFriendlyTimestamp(c.localUpdatedAt, lang);
                const cloudWhen = formatFriendlyTimestamp(c.cloudUpdatedAt, lang);

                return (
                  <div
                    key={c.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/60 p-3.5 space-y-2.5"
                  >
                    {/* Record Identity */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-bold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 shrink-0">
                          {entityBadge}
                        </span>
                        <span className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                          {title}
                        </span>
                      </div>
                    </div>

                    {/* Human-Friendly Side-by-Side Diffs */}
                    {rows.length > 0 ? (
                      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
                        {rows.slice(0, 5).map((r) => (
                          <div key={r.key} className="p-2.5 space-y-1.5">
                            <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                              {getFieldLabel(r.key, lang)}
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
                              <div className="rounded-lg bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200/80 dark:border-indigo-800/60 px-2.5 py-1.5 min-w-0">
                                <div className="text-[10px] font-bold text-indigo-700 dark:text-indigo-300 flex items-center gap-1 mb-0.5">
                                  <Smartphone className="w-3 h-3 shrink-0" />
                                  <span>{pick('ဤစက်မှ', 'This device', lang)}</span>
                                </div>
                                <div className="text-slate-800 dark:text-slate-100 font-semibold break-words">
                                  {formatConflictValue(r.local, lang)}
                                </div>
                              </div>
                              <div className="rounded-lg bg-emerald-50/70 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-800/60 px-2.5 py-1.5 min-w-0">
                                <div className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-1 mb-0.5">
                                  <Cloud className="w-3 h-3 shrink-0" />
                                  <span>{pick('Cloud (လက်ရှိ)', 'Cloud (Active)', lang)}</span>
                                </div>
                                <div className="text-slate-800 dark:text-slate-100 font-semibold break-words">
                                  {formatConflictValue(r.cloud, lang)}
                                </div>
                              </div>
                            </div>
                          </div>
                        ))}
                        {rows.length > 5 && (
                          <div className="px-3 py-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                            {lang === 'my'
                              ? `နောက်ထပ် ကွာခြားချက် ${rows.length - 5} ခု ရှိသေးသည်`
                              : `${rows.length - 5} more field difference(s)`}
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        {pick('အဓိက အချက်အလက်များ တူညီနေပါသည် — Cloud မှ နောက်ဆုံးအတိုင်း ထားနိုင်ပါသည်။', 'Core details already match — safe to keep the Cloud version.', lang)}
                      </p>
                    )}

                    {/* Clean Readable Timestamps (No v0/1970) */}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1">
                        <Smartphone className="w-3 h-3" />
                        {localWhen}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Cloud className="w-3 h-3" />
                        {cloudWhen}
                      </span>
                    </div>

                    {/* Clear Choice Actions */}
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-0.5">
                      {RESTORABLE_TYPES.has(c.entityType) && (
                        <button
                          type="button"
                          disabled={busyId === c.id}
                          onClick={() => handleKeepMine(c)}
                          className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                        >
                          <Smartphone className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {busyId === c.id
                              ? pick('ပြန်ပို့နေသည်…', 'Restoring…', lang)
                              : pick('ဤစက်မှဟာကို ယူမည်', 'Use This Device', lang)}
                          </span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          markResolved(c.id);
                          refresh();
                        }}
                        className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5 shrink-0" />
                        <span>{pick('Cloud အတိုင်း ထားမည်', 'Keep Cloud Version', lang)}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (confirmDeleteId === c.id) {
                            removeConflict(c.id);
                            setConfirmDeleteId(null);
                            refresh();
                          } else {
                            setConfirmDeleteId(c.id);
                          }
                        }}
                        className={`flex items-center justify-center gap-1 px-3 py-2 rounded-xl border text-xs font-bold cursor-pointer shrink-0 ${
                          confirmDeleteId === c.id
                            ? 'bg-rose-600 border-rose-600 text-white'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <Trash2 className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {confirmDeleteId === c.id
                            ? pick('သေချာလား?', 'Confirm?', lang)
                            : pick('ဖျက်', 'Dismiss', lang)}
                        </span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Footer */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900">
              <button
                type="button"
                onClick={() => {
                  if (clearAllArmed) {
                    clearAllConflicts();
                    setClearAllArmed(false);
                    setIsModalOpen(false);
                  } else {
                    setClearAllArmed(true);
                  }
                }}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-white text-xs font-bold cursor-pointer ${
                  clearAllArmed ? 'bg-rose-800' : 'bg-rose-600 hover:bg-rose-700'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>
                  {clearAllArmed
                    ? pick('သေချာလား? စာရင်းများ မပျက်ပါ', 'Confirm clear? (Data stays safe)', lang)
                    : pick('အားလုံး Cloud အတိုင်း ထားပြီး ရှင်းမည်', 'Accept Cloud & Clear All', lang)}
                </span>
              </button>
              <button
                type="button"
                onClick={refresh}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{pick('ပြန်စစ်', 'Refresh', lang)}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
