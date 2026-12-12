import React, { useEffect, useState } from 'react';
import { Database, Trash2, Download, Upload, KeyRound, AlertTriangle, Crown, Cloud, CloudOff, CheckCircle2, Clock } from 'lucide-react';
import { BudgetConfig, Category, Debt, PlanType, ShopContact, Transaction, Vehicle, Wallet } from '../types';
import { useAuth } from '../context/AuthContext';
import { exportToCSV } from '../utils/formatters';
import { buildCsvExportData } from '../utils/csvExport';
import { downloadXlsxFile } from '../utils/xlsxExport';
import { parseCsvImport, type CsvImportResult, type CsvImportRow } from '../utils/csvImport';
import { encryptBackupWithPassphrase, decryptBackupWithPassphrase, sha256HexClient } from '../utils/e2eeBackup';
import { apiSignExportPayload } from '../lib/postgresApiClient';
import { usePgCloud } from '../lib/postgresSyncBridge';
import { syncQueue, type SyncQueueItem } from '../lib/syncQueue';
import { getTransactionSyncSummary } from '../utils/transactionSyncSummary';
import { HeadingInfoButton, useHeadingInfo } from './HeadingInfo';
import { t, type Lang } from '../utils/i18n';
import { nameOf, pick, pickTpl } from '../utils/i18nText';
import { readExportHistory, recordExportHistory, subscribeExportHistory, type ExportHistoryEntry } from '../utils/exportHistory';

interface DataManagementViewProps {
  transactions: Transaction[];
  debts: Debt[];
  wallets: Wallet[];
  categories: Category[];
  budgets?: BudgetConfig[];
  vehicles?: Vehicle[];
  shops?: ShopContact[];
  plan: PlanType;
  lang: Lang;
  cloudTxIds?: Set<string>;
  onClearAllData: () => void;
  onExportJson: () => void;
  onImportJson: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onOpenPremiumModal: () => void;
  /** Open the Sync Status drawer (queued / failed work detail). */
  onOpenSyncStatus?: () => void;
  /** Confirmed CSV rows land in the existing transaction store/sync
      path (App). Optional: without it the CSV import card is hidden. */
  onImportCsvTransactions?: (rows: CsvImportRow[]) => void;
  /** Current plan's per-calendar-month transaction limit, from the
      limits table (Guest 15 / Free 150) — never hardcoded here. */
  maxTransactions?: number;
}

export const DataManagementView: React.FC<DataManagementViewProps> = ({
  transactions,
  debts,
  wallets,
  categories,
  budgets = [],
  vehicles = [],
  shops = [],
  plan,
  lang,
  cloudTxIds,
  onClearAllData,
  onExportJson,
  onImportJson,
  onOpenPremiumModal,
  onOpenSyncStatus,
  onImportCsvTransactions,
  maxTransactions = 999999,
}) => {
  const { isGuest, isSyncing } = useAuth();

  // [v7.6.56] The sync card subscribes to the queue (same pattern as
  // SyncStatusDrawer) so it re-renders the moment work lands,
  // finishes, or dead-letters — it never goes stale.
  const [queueItems, setQueueItems] = useState<SyncQueueItem[]>([]);
  // [v7.6.64] Heading explanations behind info icons (one state per
  // heading; opening one never opens another).
  const dangerZoneInfo = useHeadingInfo();
  const backupInfo = useHeadingInfo();
  const csvImportInfo = useHeadingInfo();
  const premiumCodeInfo = useHeadingInfo();
  const [failedItems, setFailedItems] = useState<SyncQueueItem[]>([]);
  const [isQueueProcessing, setIsQueueProcessing] = useState(false);
  useEffect(() => {
    const unsubscribe = syncQueue.subscribe((items, processing) => {
      setQueueItems(items);
      setFailedItems(syncQueue.getFailedItems());
      setIsQueueProcessing(processing);
    });
    return () => unsubscribe();
  }, []);

  // [v7.6.26] CSV export — moved here from the Records header.
  // Premium-only: hidden entirely for other plans (no locked button,
  // no upgrade prompt) and gated here too. Exports ALL transactions
  // (this view has no filters); labels and row order come from
  // buildCsvExportData, mirroring the old Records export exactly.
  const handleExportCsv = async () => {
    if (plan !== 'premium') {
      return;
    }
    const { rows, catLabels, walletLabels, subCatLabels } =
      buildCsvExportData(transactions, categories, wallets);
    exportToCSV(rows, catLabels, walletLabels, subCatLabels);
    recordExportHistory('csv');
    if (usePgCloud()) {
      try {
        const digest = await sha256HexClient(JSON.stringify(rows));
        const cert = await apiSignExportPayload({ kind: 'csv', sha256: digest, recordCount: rows.length });
        const blob = new Blob([JSON.stringify(cert, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `ngwesaryin-csv-seal-${new Date().toISOString().slice(0, 10)}.sig.json`;
        a.click();
        URL.revokeObjectURL(url);
      } catch {
        // Best-effort digital seal certificate
      }
    }
  };

  const [e2eePassphrase, setE2eePassphrase] = useState('');
  const [e2eeStatus, setE2eeStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [exportHistory, setExportHistory] = useState<ExportHistoryEntry[]>(readExportHistory);

  useEffect(() => subscribeExportHistory(() => setExportHistory(readExportHistory())), []);

  const handleExportE2EEBackup = async () => {
    setE2eeStatus(null);
    if (e2eePassphrase.trim().length < 6) {
      setE2eeStatus({
        kind: 'err',
        text: pick('E2EE စကားဝှက် အနည်းဆုံး ၆ လုံး ထည့်ပါ', 'Enter a passphrase of at least 6 characters', lang),
      });
      return;
    }
    try {
      const envelope = await encryptBackupWithPassphrase(
        { transactions, debts, wallets, categories, budgets, vehicles, shops, exportedAt: new Date().toISOString() },
        e2eePassphrase.trim(),
      );
      const raw = JSON.stringify(envelope, null, 2);
      const blob = new Blob([raw], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ngwesaryin-e2ee-${new Date().toISOString().slice(0, 10)}.ngwe.enc.json`;
      a.click();
      URL.revokeObjectURL(url);
      recordExportHistory('e2ee');
      setE2eePassphrase('');
      setE2eeStatus({
        kind: 'ok',
        text: pick('✓ AES-256-GCM E2EE Backup ဒေါင်းလုဒ်ဆွဲပြီးပါပြီ', '✓ Encrypted E2EE Backup downloaded', lang),
      });
    } catch (err: any) {
      setE2eeStatus({ kind: 'err', text: err?.message || 'E2EE export failed' });
    }
  };

  const handleImportE2EEBackup = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (e2eePassphrase.trim().length < 6) {
      setE2eeStatus({
        kind: 'err',
        text: pick('ဖိုင်ဖွင့်ရန် စကားဝှက် အနည်းဆုံး ၆ လုံး အရင်ရိုက်ထည့်ပါ', 'Enter your decryption passphrase first (6+ chars)', lang),
      });
      return;
    }
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const envelope = JSON.parse(String(ev.target?.result || '{}'));
        const decrypted = await decryptBackupWithPassphrase(envelope, e2eePassphrase.trim());
        const syntheticBlob = new File([JSON.stringify(decrypted)], 'decrypted-backup.json', { type: 'application/json' });
        const dt = new DataTransfer();
        dt.items.add(syntheticBlob);
        onImportJson({ target: { files: dt.files, value: '' } } as any);
        setE2eePassphrase('');
        setE2eeStatus({
          kind: 'ok',
          text: pick('✓ E2EE Backup အောင်မြင်စွာ ဖွင့်ထည့်ပြီးပါပြီ', '✓ Encrypted E2EE backup decrypted & restored', lang),
        });
      } catch {
        setE2eeStatus({
          kind: 'err',
          text: pick('စကားဝှက် မှားနေသည် သို့မဟုတ် E2EE ဖိုင်ပျက်နေသည်', 'Incorrect passphrase or corrupted E2EE backup file', lang),
        });
      }
    };
    reader.readAsText(file);
  };

  // [v7.6.64] Real .xlsx export (genuine spreadsheet, stdlib-only
  // ZIP+XML — not a renamed CSV). Premium-only, same gate and same
  // rows/labels as the CSV export.
  const handleExportXlsx = () => {
    if (plan !== 'premium') {
      return;
    }
    downloadXlsxFile(buildCsvExportData(transactions, categories, wallets));
    recordExportHistory('xlsx');
  };

  // [v7.6.64] CSV import (design3): parse + preview first, import
  // only after the user confirms. Bad rows and duplicates are
  // counted and shown, never imported; plan limits are enforced
  // in the parser from the limits table (see utils/csvImport).
  const [csvPreview, setCsvPreview] = useState<CsvImportResult | null>(null);
  const [csvFileName, setCsvFileName] = useState('');
  const [csvError, setCsvError] = useState('');

  const handleCsvFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const text = String(event.target?.result || '');
      try {
        const result = parseCsvImport(text, {
          categories,
          wallets,
          existingTransactions: transactions,
          maxTransactions,
        });
        setCsvPreview(result);
        setCsvFileName(file.name);
        setCsvError('');
      } catch {
        setCsvPreview(null);
        setCsvError(pick('CSV ဖိုင် ဖတ်၍ မရပါ', 'Could not read the CSV file', lang));
      }
    };
    reader.readAsText(file);
  };

  const csvStatusByRow = new Map<number, string>();
  if (csvPreview) {
    for (const p of csvPreview.invalid) csvStatusByRow.set(p.rowNumber, p.reason);
    for (const p of csvPreview.duplicates) csvStatusByRow.set(p.rowNumber, p.reason);
    for (const p of csvPreview.limitSkipped) csvStatusByRow.set(p.rowNumber, p.reason);
  }
  const csvPreviewRows = csvPreview
    ? csvPreview.valid.slice(0, 8).map((r) => ({ row: r, status: 'ok' as const }))
    : [];

  return (
    <div className="max-w-4xl mx-auto py-3 sm:py-4 space-y-3">
      {/* Header — compact single row [v7.6.33] */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm px-3.5 py-3">
        <div className="flex items-center justify-between flex-wrap gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center shadow-md shadow-slate-900/10 shrink-0">
              <Database className="w-5 h-5 text-emerald-400" />
            </div>
            <h1 className="text-lg sm:text-xl font-black text-slate-900">
              {pick('ဒေတာ စီမံခန့်ခွဲမှု (Data Management)', 'Data Management & Reset', lang)}
            </h1>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={`px-3 py-1 rounded-full text-xs font-bold flex items-center gap-1.5 ${
                plan === 'premium'
                  ? 'bg-amber-100 text-amber-900 border border-amber-300'
                  : 'bg-slate-100 text-slate-700 border border-slate-200'
              }`}
            >
              {plan === 'premium' ? <Crown className="w-3.5 h-3.5 text-amber-600" /> : null}
              <span>{plan === 'premium' ? 'Premium Active' : isGuest ? t('common.guest', lang) : 'Free Plan'}</span>
            </span>
          </div>
        </div>

        {/* Live Stored Data Counts Strip — aligned columns [v7.6.56]:
            the old flex-wrap row with freestanding separators wrapped
            into ragged rows with no column structure (user screenshot:
            "Alignment မမှန်"). A grid keeps every label/number/unit
            column lined up at 390px AND 360px, MY + EN. All 7 counts,
            labels and values are UNCHANGED; units stay English. */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-2 mt-3 pt-3 border-t border-slate-100 text-xs sm:text-sm">
          <span className="flex items-baseline justify-between gap-2 min-w-0">
            <span className="text-slate-400 text-[11px] font-medium min-w-0">{pick('စာရင်းမှတ်တမ်း', 'Transactions', lang)}</span>
            <span className="flex items-baseline gap-1 shrink-0">
              <span className="font-bold text-slate-900 text-base">{transactions.length}</span>
              <span className="text-[10px] text-slate-400">records</span>
            </span>
          </span>
          <span className="flex items-baseline justify-between gap-2 min-w-0">
            <span className="text-slate-400 text-[11px] font-medium min-w-0">{pick('အကြွေးစာရင်း', 'Debts', lang)}</span>
            <span className="flex items-baseline gap-1 shrink-0">
              <span className="font-bold text-slate-900 text-base">{debts.length}</span>
              <span className="text-[10px] text-slate-400">entries</span>
            </span>
          </span>
          <span className="flex items-baseline justify-between gap-2 min-w-0">
            <span className="text-slate-400 text-[11px] font-medium min-w-0">{pick('ပိုက်ဆံအိတ်များ', 'Wallets', lang)}</span>
            <span className="flex items-baseline gap-1 shrink-0">
              <span className="font-bold text-slate-900 text-base">{wallets.length}</span>
              <span className="text-[10px] text-slate-400">accounts</span>
            </span>
          </span>
          <span className="flex items-baseline justify-between gap-2 min-w-0">
            <span className="text-slate-400 text-[11px] font-medium min-w-0">{pick('ကဏ္ဍများ', 'Categories', lang)}</span>
            <span className="flex items-baseline gap-1 shrink-0">
              <span className="font-bold text-slate-900 text-base">{categories.length}</span>
              <span className="text-[10px] text-slate-400">categories</span>
            </span>
          </span>
          <span className="flex items-baseline justify-between gap-2 min-w-0">
            <span className="text-slate-400 text-[11px] font-medium min-w-0">{pick('ဘတ်ဂျက်သတ်မှတ်ချက်', 'Budgets', lang)}</span>
            <span className="flex items-baseline gap-1 shrink-0">
              <span className="font-bold text-slate-900 text-base">{budgets.length}</span>
              <span className="text-[10px] text-slate-400">targets</span>
            </span>
          </span>
          <span className="flex items-baseline justify-between gap-2 min-w-0">
            <span className="text-slate-400 text-[11px] font-medium min-w-0">{pick('ယာဉ်များ', 'Vehicles', lang)}</span>
            <span className="flex items-baseline gap-1 shrink-0">
              <span className="font-bold text-slate-900 text-base">{vehicles.length}</span>
              <span className="text-[10px] text-slate-400">vehicles</span>
            </span>
          </span>
          <span className="flex items-baseline justify-between gap-2 min-w-0">
            <span className="text-slate-400 text-[11px] font-medium min-w-0">{pick('ဆိုင်များ', 'Shops', lang)}</span>
            <span className="flex items-baseline gap-1 shrink-0">
              <span className="font-bold text-slate-900 text-base">{shops.length}</span>
              <span className="text-[10px] text-slate-400">shops</span>
            </span>
          </span>
        </div>
      </div>

      {/* [v7.2.9] Cloud Sync Status — Cloud vs Local breakdown; compact slim row [v7.6.35] */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm px-3.5 py-3">
        <div className="flex items-center gap-2 mb-2.5">
          <div className="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center">
            <Cloud className="w-4 h-4" />
          </div>
          <h2 className="text-base font-bold text-slate-900">
            {pick('Cloud Sync အခြေအနေ', 'Cloud Sync Status', lang)}
          </h2>
        </div>

        {(() => {
          // [v7.6.56] ONE source of truth with the tracker/health
          // (transactionSyncSummary): confirmed = in the server set
          // AND no queue/dead-letter work for the id. The old count
          // (cloudTxIds.size vs .length, queue never consulted)
          // read 100% while delete tasks were outstanding.
          const summary = getTransactionSyncSummary(transactions, cloudTxIds, queueItems, failedItems);
          const txTotal = summary.totalCount;
          const txCloud = summary.confirmedCount;
          const txPending = summary.unconfirmedCount;
          // [v7.5.60 S-92] 0/0 is NOT "100% synced" — there is nothing to
          // sync yet. Say so honestly instead of a false perfect score.
          const txPct = summary.percent;
          const hasNoRecords = txTotal === 0;
          const isWorking = isSyncing || isQueueProcessing;
          // Green ONLY when nothing is outstanding AND nothing is
          // actively syncing — a spinning indicator beside a green
          // 100% card was the exact lie this screen told.
          const allSynced = !hasNoRecords && summary.isFullySynced && !isWorking;

          return (
            <div className="space-y-2">
              {/* Slim status row — Transactions only (has confirmed cloudTxIds set) [v7.6.35] */}
              <div className={`px-3 py-2.5 rounded-xl flex items-center justify-between gap-3 ${hasNoRecords ? 'bg-slate-50 border border-slate-200' : allSynced ? 'bg-emerald-50 border border-emerald-200' : 'bg-amber-50 border border-amber-200'}`}>
                <div className="flex items-center gap-2.5 min-w-0">
                  {hasNoRecords ? (
                    <Database className="w-5 h-5 text-slate-400 shrink-0" />
                  ) : allSynced ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                  ) : isWorking ? (
                    <Clock className="w-5 h-5 text-amber-600 shrink-0" />
                  ) : (
                    <CloudOff className="w-5 h-5 text-amber-600 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className={`font-bold text-sm ${hasNoRecords ? 'text-slate-700' : allSynced ? 'text-emerald-900' : 'text-amber-900'}`}>
                      {pick('စာရင်းမှတ်တမ်းများ (Transactions)', 'Transactions', lang)}
                    </div>
                    <div className={`text-[11px] mt-0.5 ${hasNoRecords ? 'text-slate-500' : allSynced ? 'text-emerald-700' : 'text-amber-700'}`}>
                      {hasNoRecords
                        ? (pick('မှတ်တမ်း မရှိသေးပါ — စစ်ဆေးစရာ မရှိပါ', 'No records yet — nothing to sync', lang))
                        : allSynced
                        ? (pick('✓ အားလုံး Cloud Database ပေါ် ရောက်ရှိပြီးဖြစ်သည်', '✓ All records synced to Cloud', lang))
                        : failedItems.length > 0
                        ? (pickTpl('⚠️ {0} ခု ပို့၍မရပါ — အသေးစိတ်ကြည့်ပြီး ပြန်ကြိုးစားပါ', '⚠️ {0} failed to sync — view details and retry', lang, failedItems.length))
                        : isWorking
                        ? (pick('Cloud နှင့် ချိတ်ဆက်နေပါသည်…', 'Syncing with Cloud…', lang))
                        : (pickTpl('⚠️ {0} ခု စက်တွင်းတွင် ကျန်ရှိသည် (Cloud ရောက်ရန် စောင့်ဆိုင်းနေသည်)', '⚠️ {0} pending (waiting to sync)', lang, txPending))}
                    </div>
                  </div>
                </div>
                <div className="text-right shrink-0 whitespace-nowrap">
                  <span className={`font-mono font-black text-base ${hasNoRecords ? 'text-slate-500' : allSynced ? 'text-emerald-700' : 'text-amber-800'}`}>
                    {txCloud}/{txTotal}
                  </span>
                  <span className={`text-[10px] font-bold ml-1.5 ${hasNoRecords ? 'text-slate-400' : allSynced ? 'text-emerald-600' : 'text-amber-700'}`}>
                    {hasNoRecords ? '—' : `${txPct}% synced`}
                  </span>
                  {summary.outstandingCount > 0 && onOpenSyncStatus && (
                    <button
                      type="button"
                      onClick={onOpenSyncStatus}
                      className="block ml-auto mt-1 px-2 py-1 rounded-lg bg-white border border-amber-300 text-amber-800 text-[10px] font-bold active:scale-95 transition-all cursor-pointer"
                    >
                      {pick('အသေးစိတ် ကြည့်မည်', 'View details', lang)}
                    </button>
                  )}
                </div>
              </div>

              {/* Progress bar */}
              <div className="w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${hasNoRecords ? 'bg-slate-300' : allSynced ? 'bg-emerald-500' : 'bg-amber-500'}`}
                  style={{ width: `${txPct}%` }}
                />
              </div>

              {/* [v7.6.35] The four counts above duplicate the strip at the top of this screen (same .length values) — tiles removed. The syncs-on-save fact is kept as one caption line. */}
              <p className="text-[10px] leading-relaxed text-slate-400">
                {pick('အကြွေး၊ ပိုက်ဆံအိတ်၊ ကဏ္ဍနှင့် ဘတ်ဂျက်များသည် သိမ်းတာနဲ့ Cloud ရောက် — အတိအကျ စစ်ဆေးပြတာ စာရင်းမှတ်တမ်းများအတွက်သာ ဖြစ်သည်။', 'Debts, wallets, categories and budgets sync on save — precise confirmation is shown for transactions only.', lang)}
              </p>
            </div>
          );
        })()}
      </div>

      {/* Main Operations Card (Danger Zone / Clear All Data) */}
      <div className="bg-white rounded-3xl border border-rose-200/80 shadow-sm p-3.5 sm:p-4 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-32 h-32 bg-rose-50 rounded-full blur-3xl -z-10 pointer-events-none" />

        <div className="flex items-center gap-2.5 mb-2">
          <div className="w-8 h-8 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center">
            <Trash2 className="w-4 h-4" />
          </div>
          <h2 className="text-lg font-bold text-rose-950">
            {pick('ဒေတာအားလုံး ရှင်းလင်းဖျက်သိမ်းမည် (Danger Zone)', 'Clear All Data (Danger Zone)', lang)}
          </h2>
          {/* [v7.6.64] Heading explanation behind an info icon. */}
          <HeadingInfoButton info={dangerZoneInfo} lang={lang} className="ml-auto" />
        </div>

        {dangerZoneInfo.open && (
        <p className="text-xs sm:text-sm text-slate-600 mb-4 leading-relaxed max-w-2xl">
          {pick('စာရင်းမှတ်တမ်းအားလုံး၊ အကြွေးစာရင်းများ၊ ဘတ်ဂျက်များ၊ စိတ်ကြိုက်ကဏ္ဍများ၊ ဆိုင်များ၊ ယာဉ်များနှင့် ယာဉ်မှတ်တမ်းများ (ဆီ၊ ပြုပြင်ထိန်းသိမ်းမှု၊ တာယာဖိအား) ကို အပြီးတိုင် ဖျက်ပစ်ပါမည်။ မူလအခြေခံ Cash ပိုက်ဆံအိတ်တစ်ခုနှင့် မူလကဏ္ဍများသာ ကျန်ရှိစေမည် ဖြစ်ပါသည်။', 'Permanently deletes all transactions, debts, budgets, custom categories, shops, vehicles, and vehicle logs (fuel, maintenance, tire pressure). Only a clean default Cash wallet and the default categories remain.', lang)}
        </p>
        )}

        <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <div className="text-xs text-rose-900">
              <span className="font-bold block">
                {pick('သတိပြုရန် - ပြန်လည်ရယူနိုင်မည် မဟုတ်ပါ', 'Warning - Cannot be undone', lang)}
              </span>
              <span className="text-rose-800/90 text-[11px]">
                {pick('မဖျက်မီ JSON Backup အား သိမ်းဆည်းထားရန် အကြံပြုအပ်ပါသည်။ ဖျက်လိုက်တာနဲ့ backup JSON ဖိုင် တစ်ခု အလိုအလျောက် download ဆွဲပေးပါမည် — ဖိုင်ကို သေချာသိမ်းထားပါ။', 'Please download a JSON backup first if you might need this data later. A backup JSON file will also download automatically when you delete — keep that file safe.', lang)}
              </span>
            </div>
          </div>

          <button
            type="button"
            id="btn-clear-all-data-main"
            onClick={() => onClearAllData()}
            className="w-full sm:w-auto px-5 py-3 bg-rose-600 hover:bg-rose-700 active:scale-95 text-white text-xs sm:text-sm font-bold rounded-xl shadow-sm transition-all flex items-center justify-center gap-2 cursor-pointer shrink-0"
          >
            <Trash2 className="w-4 h-4" />
            <span>{pick('ဒေတာအားလုံး ဖျက်မည်', 'Clear All Data Now', lang)}</span>
          </button>
        </div>
      </div>

      {/* Backup & Restore Card [v7.6.35: compact padding] */}
      <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-3.5 sm:p-4">
        <div className="flex items-center gap-2.5 mb-2">
          <div className="w-8 h-8 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center">
            <Download className="w-4 h-4" />
          </div>
          <h2 className="text-lg font-bold text-slate-900">
            {pick('ဖိုင်အဖြစ် သိမ်းဆည်းခြင်းနှင့် ပြန်သွင်းခြင်း (Backup & Restore)', 'Backup & Restore', lang)}
          </h2>
          {/* [v7.6.64] Heading explanation behind an info icon. */}
          <HeadingInfoButton info={backupInfo} lang={lang} className="ml-auto" />
        </div>

        {backupInfo.open && (
        <p className="text-xs sm:text-sm text-slate-500 mb-4 leading-relaxed">
          {pick('သင့်ဒေတာများအား JSON ဖိုင်ဖြင့် သင့်ဖုန်း/ကွန်ပျူတာထဲတွင် အချိန်မရွေး သိမ်းဆည်းထားနိုင်ပြီး ပြန်လည်အသုံးပြုနိုင်ပါသည်', 'Safeguard your dataset by exporting to a JSON file, or restore data from a previous export file.', lang)}
        </p>
        )}

        <section className="space-y-2.5">
          <div>
            <h3 className="text-sm font-bold text-slate-800">{pick('အပြည့်အစုံ Backup နှင့် ပြန်သွင်းရန်', 'Full backup and restore', lang)}</h3>
            <p className="text-[11px] text-slate-500">{pick('JSON သည် အပြည့်အစုံဒေတာကို သိမ်းဆည်းပြီး E2EE က စကားဝှက်ဖြင့် ကာကွယ်ပေးသည်။', 'JSON contains the full dataset; E2EE adds passphrase-based encryption.', lang)}</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              id="btn-export-backup"
              onClick={onExportJson}
              className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50/60 hover:bg-slate-100/80 active:scale-95 transition-all text-left flex items-start gap-3 cursor-pointer group"
            >
              <div className="w-9 h-9 rounded-xl bg-white border border-slate-200 text-slate-700 flex items-center justify-center shrink-0 group-hover:bg-emerald-50 group-hover:text-emerald-700 transition-colors"><Download className="w-4 h-4" /></div>
              <div>
                <span className="font-bold text-xs text-slate-900 block">{pick('JSON Backup သိမ်းမည်', 'Export JSON backup', lang)}</span>
                <span className="text-[11px] text-slate-500 block mt-0.5">{pick('ဖိုင်အဖြစ် ဖုန်း/ကွန်ပျူတာထဲ သိမ်းရန်', 'Download an unencrypted backup file', lang)}</span>
              </div>
            </button>
            <label id="lbl-import-backup" className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50/60 hover:bg-slate-100/80 active:scale-95 transition-all text-left flex items-start gap-3 cursor-pointer group">
              <div className="w-9 h-9 rounded-xl bg-white border border-slate-200 text-slate-700 flex items-center justify-center shrink-0 group-hover:bg-emerald-50 group-hover:text-emerald-700 transition-colors"><Upload className="w-4 h-4" /></div>
              <div>
                <span className="font-bold text-xs text-slate-900 block">{pick('JSON Backup ထည့်မည်', 'Import JSON backup', lang)}</span>
                <span className="text-[11px] text-slate-500 block mt-0.5">{pick('ယခင်သိမ်းထားသောဖိုင် ပြန်ထည့်ရန်', 'Restore from a previous backup file', lang)}</span>
              </div>
              <input type="file" accept=".json" onChange={onImportJson} className="hidden" />
            </label>
          </div>
        </section>

        <section className="mt-3 p-3.5 rounded-2xl border border-indigo-200/80 bg-indigo-50/40 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-900">
              {pick('E2EE လုံခြုံရေးစကားဝှက်ဖြင့် Backup (AES-256-GCM)', 'End-to-End Encrypted Backup (AES-256-GCM)', lang)}
            </span>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800">PBKDF2-310K</span>
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="password"
              value={e2eePassphrase}
              onChange={(e) => setE2eePassphrase(e.target.value)}
              placeholder={pick('Backup စကားဝှက် (၆ လုံး+)', 'Encryption passphrase (6+ chars)', lang)}
              className="flex-1 min-w-0 px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-indigo-500"
            />
            <button
              type="button"
              onClick={handleExportE2EEBackup}
              className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer shrink-0"
            >
              {pick('E2EE ထုတ်မည်', 'Export E2EE', lang)}
            </button>
            <label className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 border border-indigo-300 text-indigo-800 text-xs font-bold cursor-pointer shrink-0 text-center">
              <span>{pick('E2EE ပြန်ထည့်မည်', 'Restore E2EE', lang)}</span>
              <input type="file" accept=".json" onChange={handleImportE2EEBackup} className="hidden" />
            </label>
          </div>
          {e2eeStatus && (
            <p className={`text-[11px] font-semibold ${e2eeStatus.kind === 'ok' ? 'text-emerald-700' : 'text-rose-700'}`}>
              {e2eeStatus.text}
            </p>
          )}
        </section>

        {plan === 'premium' && (
          <section className="mt-4 space-y-2.5">
            <div>
              <h3 className="text-sm font-bold text-slate-800">{pick('စာရင်းစစ်ဆေးရန် CSV / Excel ထုတ်ယူခြင်း', 'CSV and Excel exports', lang)}</h3>
              <p className="text-[11px] text-slate-500">{pick('အပြည့်အစုံပြန်သွင်းရန် မဟုတ်ဘဲ စာရင်းကြည့်ရှု၊ တွက်ချက်ရန် သင့်တော်သည်။', 'For reviewing and calculating with records, not restoring a full backup.', lang)}</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button type="button" id="btn-export-csv" onClick={handleExportCsv} className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50/60 hover:bg-slate-100/80 active:scale-95 transition-all text-left flex items-start gap-3 cursor-pointer group">
                <div className="w-9 h-9 rounded-xl bg-white border border-slate-200 text-slate-700 flex items-center justify-center shrink-0 group-hover:bg-emerald-50 group-hover:text-emerald-700 transition-colors"><Download className="w-4 h-4" /></div>
                <div><span className="font-bold text-xs text-slate-900 block">{pick('CSV ထုတ်ယူမည်', 'Export CSV', lang)}</span><span className="text-[11px] text-slate-500 block mt-0.5">{pick('စာရင်းအားလုံး CSV ဖိုင်အဖြစ် ထုတ်ယူရန်', 'Download all transactions as CSV', lang)}</span></div>
              </button>
              <button type="button" id="btn-export-xlsx" onClick={handleExportXlsx} className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50/60 hover:bg-slate-100/80 active:scale-95 transition-all text-left flex items-start gap-3 cursor-pointer group">
                <div className="w-9 h-9 rounded-xl bg-white border border-slate-200 text-slate-700 flex items-center justify-center shrink-0 group-hover:bg-emerald-50 group-hover:text-emerald-700 transition-colors"><Download className="w-4 h-4" /></div>
                <div><span className="font-bold text-xs text-slate-900 block">{pick('Excel (.xlsx) ထုတ်ယူမည်', 'Export Excel (.xlsx)', lang)}</span><span className="text-[11px] text-slate-500 block mt-0.5">{pick('အစစ်အမှန် Excel ဖိုင်ပါ။ CSV နဲ့ ကော်လံ အတူတူပါ။', 'A real Excel file with the same columns as CSV.', lang)}</span></div>
              </button>
            </div>
          </section>
        )}

        <section className="mt-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
          <div className="flex items-center gap-2 mb-2">
            <Clock className="w-4 h-4 text-slate-500" />
            <h3 className="text-xs font-bold text-slate-800">{pick('နောက်ဆုံး Export မှတ်တမ်း', 'Recent export history', lang)}</h3>
          </div>
          {exportHistory.length === 0 ? (
            <p className="text-[11px] text-slate-500">{pick('Export မှတ်တမ်း မရှိသေးပါ', 'No exports recorded yet', lang)}</p>
          ) : (
            <ul className="space-y-1.5">
              {exportHistory.slice(0, 5).map((entry, index) => {
                const kindLabel = entry.kind === 'json' ? 'JSON backup'
                  : entry.kind === 'e2ee' ? 'E2EE backup'
                    : entry.kind === 'csv' ? 'CSV' : 'Excel (.xlsx)';
                const exportedAt = new Date(entry.exportedAt).toLocaleString(
                  lang === 'my' ? 'my-MM' : lang === 'th' ? 'th-TH' : lang === 'zh' ? 'zh-CN' : 'en-US',
                );
                return <li key={`${entry.exportedAt}-${entry.kind}-${index}`} className="flex items-center justify-between gap-3 text-[11px] text-slate-600"><span className="font-semibold">{kindLabel}</span><time dateTime={entry.exportedAt} className="text-right">{exportedAt}</time></li>;
              })}
            </ul>
          )}
          <p className="mt-2 text-[10px] text-slate-400">{pick('ဤမှတ်တမ်းသည် ဤစက်ပစ္စည်းတွင်သာ သိမ်းထားသည်။', 'This history is stored on this device only.', lang)}</p>
        </section>
      </div>

      {/* [v7.6.64] CSV import (design3) — preview + confirm. Bad
          rows and duplicates are skipped and counted; the monthly
          plan limit is enforced before import. Nothing is written
          until the user confirms the preview. */}
      {onImportCsvTransactions && (
      <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-3.5 sm:p-4">
        <div className="flex items-center gap-2.5 mb-2">
          <div className="w-8 h-8 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center">
            <Upload className="w-4 h-4" />
          </div>
          <h2 className="text-lg font-bold text-slate-900">
            {pick('CSV ထည့်မည်', 'Import CSV', lang)}
          </h2>
          {/* [v7.6.64] Heading explanation behind an info icon. */}
          <HeadingInfoButton info={csvImportInfo} lang={lang} className="ml-auto" />
        </div>
        {csvImportInfo.open && (
        <p className="text-xs sm:text-sm text-slate-500 mb-4 leading-relaxed">
          {pick('ကော်လံ — ရက်စွဲ, အမျိုးအစား, ကဏ္ဍ, ကဏ္ဍခွဲ (မဖြစ်မနေ မဟုတ်), ပိုက်ဆံအိတ်, ပမာဏ, မှတ်ချက်။ မြန်မာဂဏန်း ရပါတယ်။', 'Columns — date, type, category, sub-category (optional), wallet, amount, note. Myanmar digits are accepted.', lang)}
        </p>
        )}

        <label className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50/60 hover:bg-slate-100/80 active:scale-95 transition-all text-left flex items-start gap-3 cursor-pointer group">
          <div className="w-9 h-9 rounded-xl bg-white border border-slate-200 text-slate-700 flex items-center justify-center shrink-0 group-hover:bg-emerald-50 group-hover:text-emerald-700 transition-colors">
            <Upload className="w-4 h-4" />
          </div>
          <div>
            <span className="font-bold text-xs text-slate-900 block">
              {csvFileName || (pick('CSV ဖိုင် ရွေးမည်', 'Choose a CSV file', lang))}
            </span>
            <span className="text-[11px] text-slate-500 block mt-0.5">
              {pick('ဖိုင် ရွေးပြီးရင် အရင် ပြပါမယ် — အတည်ပြုပြီးမှ ထည့်ပါမယ်', 'The file is previewed first — nothing is imported until you confirm', lang)}
            </span>
          </div>
          <input type="file" accept=".csv,text/csv" onChange={handleCsvFile} className="hidden" />
        </label>

        {csvError && (
          <p className="mt-3 text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
            {csvError}
          </p>
        )}

        {csvPreview && (
          <div className="mt-3 space-y-3">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="text-left text-slate-500">
                  <th className="py-1.5 pr-2 font-bold">{pick('ရက်စွဲ', 'Date', lang)}</th>
                  <th className="py-1.5 pr-2 font-bold">{pick('ကဏ္ဍ', 'Category', lang)}</th>
                  <th className="py-1.5 pr-2 font-bold text-right">{pick('ပမာဏ', 'Amount', lang)}</th>
                  <th className="py-1.5 font-bold" />
                </tr>
              </thead>
              <tbody>
                {csvPreviewRows.map(({ row }) => {
                  const cat = categories.find((c) => c.id === row.category);
                  return (
                    <tr key={row.rowNumber} className="border-t border-slate-100">
                      <td className="py-1.5 pr-2">{row.date}</td>
                      <td className="py-1.5 pr-2">{(cat ? nameOf(cat, lang) : undefined)}</td>
                      <td className="py-1.5 pr-2 text-right font-bold">{row.amount.toLocaleString()}</td>
                      <td className="py-1.5 text-emerald-700 font-bold">✓ {pick('ရမယ်', 'OK', lang)}</td>
                    </tr>
                  );
                })}
                {[...csvPreview.invalid, ...csvPreview.duplicates, ...csvPreview.limitSkipped]
                  .slice(0, 8)
                  .map((p) => (
                    <tr key={`bad-${p.rowNumber}`} className="border-t border-rose-100 bg-rose-50/50">
                      <td className="py-1.5 pr-2" colSpan={3}>
                        {pickTpl('အတန်း {0}', 'Row {0}', lang, p.rowNumber)} — {p.reason}
                      </td>
                      <td className="py-1.5 text-rose-700 font-bold">✗</td>
                    </tr>
                  ))}
              </tbody>
            </table>
            <p className="text-xs text-slate-500 leading-relaxed">
              {lang === 'my'
                ? `စုစုပေါင်း ${csvPreview.totalRows} တန်း — ထည့်မည် ${csvPreview.valid.length} ခု · မှား ${csvPreview.invalid.length} · ထပ်နေ ${csvPreview.duplicates.length} · ကန့်သတ်ကြောင့် ကျော် ${csvPreview.limitSkipped.length}။ မှားတဲ့ အတန်း မထည့်ပါ။ ထပ်နေတာ ကျော်ပါ။ လစဉ် ကန့်သတ် (${maxTransactions}) ကို အရင်အတိုင်း စစ်ပါတယ်။`
                : `${csvPreview.totalRows} rows — ${csvPreview.valid.length} to import · ${csvPreview.invalid.length} invalid · ${csvPreview.duplicates.length} duplicates · ${csvPreview.limitSkipped.length} skipped by the monthly limit (${maxTransactions}). Bad rows are not imported; duplicates are skipped.`}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => { setCsvPreview(null); setCsvFileName(''); }}
                className="flex-1 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-700 font-bold text-xs cursor-pointer"
              >
                {pick('မလုပ်တော့ပါ', 'Cancel', lang)}
              </button>
              <button
                type="button"
                disabled={csvPreview.valid.length === 0}
                onClick={() => {
                  onImportCsvTransactions(csvPreview.valid);
                  setCsvPreview(null);
                  setCsvFileName('');
                }}
                className="flex-1 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs cursor-pointer disabled:opacity-50"
              >
                {pickTpl('{0} ခု ထည့်မည်', 'Import {0}', lang, csvPreview.valid.length)}
              </button>
            </div>
          </div>
        )}
      </div>
      )}

      {/* Premium & Activation Code Card [v7.6.35: compact padding] */}
      <div className="bg-white rounded-3xl border border-slate-200 shadow-sm px-3.5 py-3 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center">
              <KeyRound className="w-4 h-4" />
            </div>
            <h3 className="font-bold text-sm sm:text-base text-slate-900">
              {pick('Premium နှင့် Activation Code', 'Premium & Activation Code', lang)}
            </h3>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-200">
              PRO
            </span>
            {/* [v7.6.64] Heading explanation behind an info icon. */}
            <HeadingInfoButton info={premiumCodeInfo} lang={lang} className="ml-auto" />
          </div>

          {premiumCodeInfo.open && (
          <p className="text-xs text-slate-600 leading-relaxed max-w-xl">
            {pick('Admin ထံမှ ရရှိသော Activation Code ဖြင့် Premium ဖွင့်ရန် (သို့မဟုတ်) အစီအစဉ် အသေးစိတ် ကြည့်ရှုရန်', 'Redeem your VIP activation code or explore Premium benefits.', lang)}
          </p>
          )}
        </div>

        <button
          type="button"
          onClick={onOpenPremiumModal}
          className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white text-xs sm:text-sm font-bold transition-all active:scale-95 flex items-center justify-center gap-2 cursor-pointer shadow-xs shrink-0"
        >
          <KeyRound className="w-4 h-4" />
          <span>{pick('Activation Code ထည့်မည် / အဆင့်မြှင့်မည်', 'Enter Code / Upgrade', lang)}</span>
        </button>
      </div>
    </div>
  );
};
