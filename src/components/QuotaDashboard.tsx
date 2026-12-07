import React, { useState, useEffect, useMemo } from 'react';
import { Activity, AlertTriangle, CheckCircle2, Clock, Flame, HardDrive, Layers, RefreshCw, RotateCcw, ShieldAlert, Zap } from 'lucide-react';
import { getQuotaOverviewStats, subscribeQuotaUpdates, clearTodayQuotaStats, estimateFirestoreStorage, QuotaOverviewStats, getTimeUntilPacificMidnight } from '../lib/quotaTracker';
import {
  testFirestoreQuotaPing,
  resumeNetworkFromQuota,
  isQuotaExhausted,
} from '../lib/firebase';
import { t, type Lang } from '../utils/i18n';
import { pick, pickTpl } from '../utils/i18nText';


interface QuotaDashboardProps {
  lang: Lang;
  usersCount?: number;
  transactionsCount?: number;
  walletsCount?: number;
  codesCount?: number;
  messagesCount?: number;
  visitorsCount?: number;
  // [v7.5.64 A-08] Extra storage collections (categories reuses the
  // already-fetched systemCategories; the rest come from AdminPanel).
  categoriesCount?: number;
  debtsCount?: number;
  vehiclesCount?: number;
  fuelLogsCount?: number;
  vehicleMaintenanceCount?: number;
  tirePressureLogsCount?: number;
  budgetsCount?: number;
  savingsTargetsCount?: number;
  shopsCount?: number;
  feedbacksCount?: number;
  adminsCount?: number;
  onRefreshData?: () => void;
}

export const QuotaDashboard: React.FC<QuotaDashboardProps> = ({
  lang,
  usersCount = 0,
  transactionsCount = 0,
  walletsCount = 0,
  codesCount = 0,
  messagesCount = 0,
  visitorsCount = 0,
  categoriesCount = 0,
  debtsCount = 0,
  vehiclesCount = 0,
  fuelLogsCount = 0,
  vehicleMaintenanceCount = 0,
  tirePressureLogsCount = 0,
  budgetsCount = 0,
  savingsTargetsCount = 0,
  shopsCount = 0,
  feedbacksCount = 0,
  adminsCount = 0,
  onRefreshData,
}) => {
  const [stats, setStats] = useState<QuotaOverviewStats>(getQuotaOverviewStats);
  const [isTestingPing, setIsTestingPing] = useState(false);
  const [pingResult, setPingResult] = useState<{
    success: boolean;
    latencyMs: number;
    message: string;
    testedAt: string;
  } | null>(null);
  const [isResumingNetwork, setIsResumingNetwork] = useState(false);
  const [networkResumeMsg, setNetworkResumeMsg] = useState<string | null>(null);
  const [countdown, setCountdown] = useState(getTimeUntilPacificMidnight());
  // [v7.5.60 S-47] App-styled clear confirm (replaces window.confirm).
  const [confirmClearStats, setConfirmClearStats] = useState(false);

  // Subscribe to live quota increments
  useEffect(() => {
    const unsub = subscribeQuotaUpdates((newStats) => {
      setStats(newStats);
    });

    // Countdown tick every second
    const interval = setInterval(() => {
      setCountdown(getTimeUntilPacificMidnight());
    }, 1000);

    return () => {
      unsub();
      clearInterval(interval);
    };
  }, []);

  // Storage and document estimations
  const storageEstimates = useMemo(() => {
    return estimateFirestoreStorage({
      transactions: transactionsCount,
      wallets: walletsCount,
      users: usersCount,
      activationCodes: codesCount,
      systemMessages: messagesCount,
      visitors: visitorsCount,
      categories: categoriesCount,
      debts: debtsCount,
      vehicles: vehiclesCount,
      fuelLogs: fuelLogsCount,
      vehicleMaintenance: vehicleMaintenanceCount,
      tirePressureLogs: tirePressureLogsCount,
      budgets: budgetsCount,
      savingsTargets: savingsTargetsCount,
      shops: shopsCount,
      feedbacks: feedbacksCount,
      admins: adminsCount,
    });
  }, [transactionsCount, walletsCount, usersCount, codesCount, messagesCount, visitorsCount, categoriesCount, debtsCount, vehiclesCount, fuelLogsCount, vehicleMaintenanceCount, tirePressureLogsCount, budgetsCount, savingsTargetsCount, shopsCount, feedbacksCount, adminsCount]);

  const handleRunPingTest = async () => {
    setIsTestingPing(true);
    setPingResult(null);
    try {
      const res = await testFirestoreQuotaPing();
      setPingResult({
        ...res,
        testedAt: new Date().toLocaleTimeString(),
      });
      // Refresh local quota overview
      setStats(getQuotaOverviewStats());
    } catch (err: any) {
      setPingResult({
        success: false,
        latencyMs: 0,
        message: err?.message || 'Ping failed',
        testedAt: new Date().toLocaleTimeString(),
      });
    } finally {
      setIsTestingPing(false);
    }
  };

  const handleResetQuotaLock = async () => {
    setIsResumingNetwork(true);
    setNetworkResumeMsg(null);
    try {
      const resumed = await resumeNetworkFromQuota();
      if (resumed) {
        setNetworkResumeMsg(
          pick('Firestore ကွန်ရက်ကို ပြန်လည်ဖွင့်ပြီးပါပြီ ✓', 'Firestore network unlocked successfully ✓', lang)
        );
      } else {
        setNetworkResumeMsg(
          pick('ကွန်ရက် ပြန်လည်ဖွင့်ရာတွင် အခက်အခဲရှိပါသည်', 'Failed to resume network', lang)
        );
      }
      setTimeout(() => setNetworkResumeMsg(null), 4000);
    } catch (err: any) {
      setNetworkResumeMsg(`Error: ${err?.message || 'Failed'}`);
    } finally {
      setIsResumingNetwork(false);
    }
  };

  const handleClearDailyStats = () => {
    clearTodayQuotaStats();
    setStats(getQuotaOverviewStats());
    setConfirmClearStats(false);
  };

  // Helpers for Status Styles & Badges
  const getStatusBadge = (status: 'normal' | 'moderate' | 'warning' | 'critical' | 'exhausted') => {
    switch (status) {
      case 'exhausted':
        return (
          <span className="px-2.5 py-1 rounded-full text-xs font-black bg-rose-600 text-white flex items-center gap-1 shadow-xs shrink-0 whitespace-nowrap">
            <ShieldAlert className="w-3.5 h-3.5" />
            {pick('Quota ပြည့်', 'Exhausted', lang)}
          </span>
        );
      case 'critical':
        return (
          <span className="px-2.5 py-1 rounded-full text-xs font-black bg-orange-600 text-white flex items-center gap-1 shadow-xs animate-pulse shrink-0 whitespace-nowrap">
            <AlertTriangle className="w-3.5 h-3.5" />
            {pick('၉၀% ကျော်', 'Critical (>90%)', lang)}
          </span>
        );
      case 'warning':
        return (
          <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-amber-500 text-slate-950 flex items-center gap-1 shadow-xs shrink-0 whitespace-nowrap">
            <AlertTriangle className="w-3.5 h-3.5" />
            {pick('၇၅% ကျော်', 'Warning (>75%)', lang)}
          </span>
        );
      case 'moderate':
        return (
          <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-sky-100 text-sky-800 border border-sky-300 flex items-center gap-1 shrink-0 whitespace-nowrap">
            <Activity className="w-3.5 h-3.5" />
            {pick('အလယ်အလတ်', 'Moderate', lang)}
          </span>
        );
      case 'normal':
      default:
        return (
          <span className="px-2.5 py-1 rounded-full text-xs font-black bg-emerald-100 text-emerald-800 border border-emerald-300 flex items-center gap-1 shrink-0 whitespace-nowrap">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
            {pick('🟢 ပုံမှန်', '🟢 Normal & Healthy', lang)}
          </span>
        );
    }
  };

  const getProgressColor = (percent: number) => {
    if (percent >= 100) return 'bg-rose-600';
    if (percent >= 90) return 'bg-orange-500';
    if (percent >= 70) return 'bg-amber-500';
    if (percent >= 40) return 'bg-sky-500';
    return 'bg-emerald-500';
  };

  const currentlyExhausted = isQuotaExhausted() || stats.overallStatus === 'exhausted';

  return (
    <div className="space-y-5 animate-fadeIn">
      {/* Top Banner: Global Status & Real-time Diagnostic Controls */}
      <div className={`rounded-2xl p-5 border text-white shadow-lg transition-all ${
        currentlyExhausted
          ? 'bg-gradient-to-r from-rose-950 via-red-900 to-rose-950 border-rose-600/50'
          : stats.overallStatus === 'warning' || stats.overallStatus === 'critical'
          ? 'bg-gradient-to-r from-amber-950 via-yellow-900 to-amber-950 border-amber-600/50'
          : 'bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 border-indigo-800/40'
      }`}>
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3.5">
            <div className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 border ${
              currentlyExhausted
                ? 'bg-rose-500/20 border-rose-400/40 text-rose-300 animate-pulse'
                : 'bg-indigo-500/20 border-indigo-400/30 text-indigo-300'
            }`}>
              <Flame className="w-6 h-6 text-amber-400" />
            </div>
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h3 className="text-base sm:text-lg font-black tracking-tight text-white flex items-center gap-2">
                  🔥 {t('sync.quotaDashboardTitle', lang)}
                </h3>
                {getStatusBadge(currentlyExhausted ? 'exhausted' : stats.overallStatus)}
              </div>
              <p className="text-xs sm:text-sm text-slate-300 mt-1 leading-relaxed">
                {pick('⚠️ ဤကိန်းဂဏန်းများသည် ဤဖုန်းတစ်လုံးတည်းတွင် ခန့်မှန်းတိုင်းတာထားသော ဒေသတွင်း ခန့်မှန်းခြေသာ ဖြစ်ပါသည် — Firebase အမှန်တကယ် သုံးစွဲမှုမဟုတ်ပါ။ အမှန်တကယ် သုံးစွဲမှုကို Firebase Console > Firestore > Usage တွင် ကြည့်ပါ။', '⚠️ These numbers are estimates counted on this device only — not real Firebase usage. See real usage in Firebase Console > Firestore > Usage.', lang)}
              </p>
            </div>
          </div>

          {/* Quick Action Buttons */}
          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <button
              type="button"
              onClick={handleRunPingTest}
              disabled={isTestingPing}
              className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-bold rounded-xl transition-colors flex items-center gap-1.5 shadow-sm cursor-pointer"
            >
              <Zap className={`w-3.5 h-3.5 text-yellow-300 ${isTestingPing ? 'animate-spin' : ''}`} />
              {isTestingPing
                ? pick('စစ်ဆေးနေသည်...', 'Testing...', lang)
                : pick('⚡ Connection စစ်ဆေးမည်', '⚡ Ping Test', lang)}
            </button>

            {currentlyExhausted && (
              <button
                type="button"
                onClick={handleResetQuotaLock}
                disabled={isResumingNetwork}
                className="px-3.5 py-2 bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold rounded-xl transition-colors flex items-center gap-1.5 shadow-sm cursor-pointer animate-bounce"
              >
                <RotateCcw className={`w-3.5 h-3.5 ${isResumingNetwork ? 'animate-spin' : ''}`} />
                {pick('သော့ ပြန်ဖွင့်မည် (Resume)', 'Unlock Network', lang)}
              </button>
            )}

            {onRefreshData && (
              <button
                type="button"
                onClick={onRefreshData}
                className="p-2 bg-white/10 hover:bg-white/20 border border-white/20 text-white rounded-xl transition-colors cursor-pointer"
                title={pick('အသစ်ပြန်ဆွဲမည်', 'Refresh', lang)}
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Diagnostic Messages & Toast */}
        {pingResult && (
          <div className={`mt-3.5 p-3 rounded-xl border text-xs flex items-center justify-between gap-2 ${
            pingResult.success
              ? 'bg-emerald-950/70 border-emerald-500/40 text-emerald-200'
              : 'bg-rose-950/70 border-rose-500/40 text-rose-200'
          }`}>
            <div className="flex items-center gap-2">
              {pingResult.success ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              )}
              <span className="min-w-0 break-words">{pingResult.message}</span>
            </div>
            <div className="text-[11px] font-mono opacity-80 shrink-0">
              Latency: {pingResult.latencyMs}ms ({pingResult.testedAt})
            </div>
          </div>
        )}

        {networkResumeMsg && (
          <div className="mt-2.5 p-2.5 rounded-xl bg-emerald-900/80 border border-emerald-500/50 text-emerald-200 text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            <span className="min-w-0 break-words">{networkResumeMsg}</span>
          </div>
        )}

        {/* Reset Countdown Pill */}
        <div className="mt-4 pt-3 border-t border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-300">
          <div className="flex flex-wrap items-center gap-1.5 font-medium">
            <Clock className="w-3.5 h-3.5 text-indigo-400" />
            <span>
              {pick('နောက်တစ်ကြိမ် နေ့စဉ် Quota Reset ဖြစ်ရန် ကျန်ရှိချိန်:', 'Next Daily Quota Reset in:', lang)}
            </span>
            <span className="font-mono font-bold text-amber-300 bg-amber-950/60 px-2 py-0.5 rounded-md border border-amber-500/30">
              {countdown.formatted}
            </span>
            <span className="text-[11px] text-slate-400">(00:00 Pacific / 13:30 MMT)</span>
          </div>

          <div className="flex items-center gap-3">
            <span className="text-[11px] text-emerald-300 flex items-center gap-1">
              <Zap className="w-3 h-3 text-emerald-400" />
              {pickTpl('IndexedDB Cache ဖြင့် ကာကွယ်ထားသော Reads: {0} ကြိမ်', 'Reads Saved via Offline Cache: {0}', lang, stats.cachedReadsSaved.toLocaleString())}
            </span>
          </div>
        </div>
      </div>

      {/* 3 Core Quota Limit Cards: Reads (50k), Writes (20k), Deletes (20k) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* CARD 1: DOCUMENT READS (50,000 / Day) */}
        <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200 shadow-sm hover:shadow-md transition-shadow relative overflow-hidden">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-sky-50 text-sky-600 border border-sky-100 flex items-center justify-center font-bold">
                📖
              </div>
              <div>
                <h4 className="font-black text-sm text-slate-800">
                  {pick('ဖတ်ရှုမှု (Reads)', 'Document Reads', lang)}
                </h4>
                <p className="text-[11px] text-slate-500">
                  {pick('နေ့စဉ် ကန့်သတ်ချက်:', 'Daily Limit:', lang)} 50,000 / Day
                </p>
              </div>
            </div>
            {getStatusBadge(stats.readStatus)}
          </div>

          <div className="mt-4">
            <div className="flex items-baseline justify-between">
              <div className="flex items-baseline gap-1.5">
                <span className="text-2xl sm:text-3xl font-black text-slate-900 font-mono">
                  {stats.readsUsed.toLocaleString()}
                </span>
                <span className="text-xs text-slate-400 font-medium">/ 50,000</span>
              </div>
              <span className={`text-sm font-black font-mono ${
                stats.readsPercent >= 90 ? 'text-rose-600' : stats.readsPercent >= 70 ? 'text-amber-600' : 'text-emerald-600'
              }`}>
                {stats.readsPercent}%
              </span>
            </div>

            {/* Progress Bar */}
            <div className="w-full bg-slate-100 rounded-full h-2.5 mt-2 overflow-hidden border border-slate-100">
              <div
                className={`h-full transition-all duration-500 rounded-full ${getProgressColor(stats.readsPercent)}`}
                style={{ width: `${Math.min(100, Math.max(stats.readsPercent, stats.readsUsed > 0 ? 3 : 0))}%` }}
              />
            </div>

            <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
              <span>{pick('ကျန်ရှိနေသော Reads:', 'Remaining Reads:', lang)}</span>
              <span className="font-bold text-slate-800 font-mono">
                {stats.readsRemaining.toLocaleString()}
              </span>
            </div>
          </div>
        </div>

        {/* CARD 2: DOCUMENT WRITES (20,000 / Day) */}
        <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200 shadow-sm hover:shadow-md transition-shadow relative overflow-hidden">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 border border-amber-100 flex items-center justify-center font-bold">
                ✍️
              </div>
              <div>
                <h4 className="font-black text-sm text-slate-800">
                  {pick('ရေးသွင်းမှု (Writes)', 'Document Writes', lang)}
                </h4>
                <p className="text-[11px] text-slate-500">
                  {pick('နေ့စဉ် ကန့်သတ်ချက်:', 'Daily Limit:', lang)} 20,000 / Day
                </p>
              </div>
            </div>
            {getStatusBadge(stats.writeStatus)}
          </div>

          <div className="mt-4">
            <div className="flex items-baseline justify-between">
              <div className="flex items-baseline gap-1.5">
                <span className="text-2xl sm:text-3xl font-black text-slate-900 font-mono">
                  {stats.writesUsed.toLocaleString()}
                </span>
                <span className="text-xs text-slate-400 font-medium">/ 20,000</span>
              </div>
              <span className={`text-sm font-black font-mono ${
                stats.writesPercent >= 90 ? 'text-rose-600' : stats.writesPercent >= 70 ? 'text-amber-600' : 'text-emerald-600'
              }`}>
                {stats.writesPercent}%
              </span>
            </div>

            {/* Progress Bar */}
            <div className="w-full bg-slate-100 rounded-full h-2.5 mt-2 overflow-hidden border border-slate-100">
              <div
                className={`h-full transition-all duration-500 rounded-full ${getProgressColor(stats.writesPercent)}`}
                style={{ width: `${Math.min(100, Math.max(stats.writesPercent, stats.writesUsed > 0 ? 3 : 0))}%` }}
              />
            </div>

            <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
              <span>{pick('ကျန်ရှိနေသော Writes:', 'Remaining Writes:', lang)}</span>
              <span className="font-bold text-slate-800 font-mono">
                {stats.writesRemaining.toLocaleString()}
              </span>
            </div>
          </div>
        </div>

        {/* CARD 3: DOCUMENT DELETES (20,000 / Day) */}
        <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200 shadow-sm hover:shadow-md transition-shadow relative overflow-hidden">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 border border-rose-100 flex items-center justify-center font-bold">
                🗑️
              </div>
              <div>
                <h4 className="font-black text-sm text-slate-800">
                  {pick('ဖျက်ပစ်မှု (Deletes)', 'Document Deletes', lang)}
                </h4>
                <p className="text-[11px] text-slate-500">
                  {pick('နေ့စဉ် ကန့်သတ်ချက်:', 'Daily Limit:', lang)} 20,000 / Day
                </p>
              </div>
            </div>
            {getStatusBadge(stats.deleteStatus)}
          </div>

          <div className="mt-4">
            <div className="flex items-baseline justify-between">
              <div className="flex items-baseline gap-1.5">
                <span className="text-2xl sm:text-3xl font-black text-slate-900 font-mono">
                  {stats.deletesUsed.toLocaleString()}
                </span>
                <span className="text-xs text-slate-400 font-medium">/ 20,000</span>
              </div>
              <span className={`text-sm font-black font-mono ${
                stats.deletesPercent >= 90 ? 'text-rose-600' : stats.deletesPercent >= 70 ? 'text-amber-600' : 'text-emerald-600'
              }`}>
                {stats.deletesPercent}%
              </span>
            </div>

            {/* Progress Bar */}
            <div className="w-full bg-slate-100 rounded-full h-2.5 mt-2 overflow-hidden border border-slate-100">
              <div
                className={`h-full transition-all duration-500 rounded-full ${getProgressColor(stats.deletesPercent)}`}
                style={{ width: `${Math.min(100, Math.max(stats.deletesPercent, stats.deletesUsed > 0 ? 3 : 0))}%` }}
              />
            </div>

            <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
              <span>{pick('ကျန်ရှိနေသော Deletes:', 'Remaining Deletes:', lang)}</span>
              <span className="font-bold text-slate-800 font-mono">
                {stats.deletesRemaining.toLocaleString()}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Storage & Stored Documents Distribution Card */}
      <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 border border-indigo-100 flex items-center justify-center">
              <HardDrive className="w-5 h-5" />
            </div>
            <div>
              <h4 className="font-black text-sm text-slate-800">
                {pick('💾 Storage နေရာနှင့် စုစုပေါင်း မှတ်တမ်းများ', '💾 Storage Capacity & Live Document Stats', lang)}
              </h4>
              <p className="text-xs text-slate-500">
                {pick('Firestore 1 GB (1,024 MB) အခမဲ့ Storage ပေါ်ရှိ လက်ရှိ သိမ်းဆည်းထားမှု', 'Total volume of stored records across 17 collections', lang)}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="px-3 py-1 bg-slate-100 text-slate-700 font-bold rounded-xl border border-slate-200">
              {pick('စုစုပေါင်း မှတ်တမ်း:', 'Total Docs:', lang)}{' '}
              <strong className="text-indigo-600">{storageEstimates.documentCount.toLocaleString()}</strong>
            </span>
            <span className="px-3 py-1 bg-indigo-50 text-indigo-700 font-bold rounded-xl border border-indigo-200">
              {storageEstimates.totalMB} MB / 1,024 MB ({storageEstimates.percentOfGB}%)
            </span>
          </div>
        </div>

        {/* Live Document Counts Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mt-4">
          <div className="bg-slate-50/80 rounded-xl p-3 border border-slate-100 text-center">
            <span className="text-[11px] font-bold text-slate-500 block">
              {pick('👤 အသုံးပြုသူများ', 'Users', lang)}
            </span>
            <span className="text-lg font-black text-slate-800 font-mono mt-0.5 block">
              {usersCount.toLocaleString()}
            </span>
          </div>

          <div className="bg-slate-50/80 rounded-xl p-3 border border-slate-100 text-center">
            <span className="text-[11px] font-bold text-slate-500 block">
              {pick('💳 ငွေစာရင်းများ', 'Transactions', lang)}
            </span>
            <span className="text-lg font-black text-slate-800 font-mono mt-0.5 block">
              {transactionsCount.toLocaleString()}
            </span>
          </div>

          <div className="bg-slate-50/80 rounded-xl p-3 border border-slate-100 text-center">
            <span className="text-[11px] font-bold text-slate-500 block">
              {pick('👛 ပိုက်ဆံအိတ်များ', 'Wallets', lang)}
            </span>
            <span className="text-lg font-black text-slate-800 font-mono mt-0.5 block">
              {walletsCount.toLocaleString()}
            </span>
          </div>

          <div className="bg-slate-50/80 rounded-xl p-3 border border-slate-100 text-center">
            <span className="text-[11px] font-bold text-slate-500 block">
              {pick('🔑 ပရီမီယမ် ကုဒ်များ', 'Codes', lang)}
            </span>
            <span className="text-lg font-black text-slate-800 font-mono mt-0.5 block">
              {codesCount.toLocaleString()}
            </span>
          </div>

          <div className="bg-slate-50/80 rounded-xl p-3 border border-slate-100 text-center">
            <span className="text-[11px] font-bold text-slate-500 block">
              {pick('📢 စာတန်းပြေးများ', 'Broadcasts', lang)}
            </span>
            <span className="text-lg font-black text-slate-800 font-mono mt-0.5 block">
              {messagesCount.toLocaleString()}
            </span>
          </div>

          <div className="bg-slate-50/80 rounded-xl p-3 border border-slate-100 text-center">
            <span className="text-[11px] font-bold text-slate-500 block">
              {pick('🌐 ဧည့်သည် Logs', 'Visitors', lang)}
            </span>
            <span className="text-lg font-black text-slate-800 font-mono mt-0.5 block">
              {visitorsCount.toLocaleString()}
            </span>
          </div>

          {/* [v7.5.64 A-08] Extra storage collections */}
          <div className="bg-slate-50/80 rounded-xl p-3 border border-slate-100 text-center">
            <span className="text-[11px] font-bold text-slate-500 block">
              {pick('📂 ကဏ္ဍများ', 'Categories', lang)}
            </span>
            <span className="text-lg font-black text-slate-800 font-mono mt-0.5 block">
              {categoriesCount.toLocaleString()}
            </span>
          </div>

          <div className="bg-slate-50/80 rounded-xl p-3 border border-slate-100 text-center">
            <span className="text-[11px] font-bold text-slate-500 block">
              {pick('💸 အကြွေးများ', 'Debts', lang)}
            </span>
            <span className="text-lg font-black text-slate-800 font-mono mt-0.5 block">
              {debtsCount.toLocaleString()}
            </span>
          </div>

          <div className="bg-slate-50/80 rounded-xl p-3 border border-slate-100 text-center">
            <span className="text-[11px] font-bold text-slate-500 block">
              {pick('🚗 ယာဉ်များ', 'Vehicles', lang)}
            </span>
            <span className="text-lg font-black text-slate-800 font-mono mt-0.5 block">
              {vehiclesCount.toLocaleString()}
            </span>
          </div>

          <div className="bg-slate-50/80 rounded-xl p-3 border border-slate-100 text-center">
            <span className="text-[11px] font-bold text-slate-500 block">
              {pick('⛽ ဆီမှတ်တမ်းများ', 'Fuel Logs', lang)}
            </span>
            <span className="text-lg font-black text-slate-800 font-mono mt-0.5 block">
              {fuelLogsCount.toLocaleString()}
            </span>
          </div>

          <div className="bg-slate-50/80 rounded-xl p-3 border border-slate-100 text-center">
            <span className="text-[11px] font-bold text-slate-500 block">
              {pick('🔧 ပြုပြင်ထိန်းသိမ်းမှု', 'Maintenance', lang)}
            </span>
            <span className="text-lg font-black text-slate-800 font-mono mt-0.5 block">
              {vehicleMaintenanceCount.toLocaleString()}
            </span>
          </div>

          <div className="bg-slate-50/80 rounded-xl p-3 border border-slate-100 text-center">
            <span className="text-[11px] font-bold text-slate-500 block">
              {pick('🛞 တာယာဖိအား', 'Tire Pressure', lang)}
            </span>
            <span className="text-lg font-black text-slate-800 font-mono mt-0.5 block">
              {tirePressureLogsCount.toLocaleString()}
            </span>
          </div>

          <div className="bg-slate-50/80 rounded-xl p-3 border border-slate-100 text-center">
            <span className="text-[11px] font-bold text-slate-500 block">
              {pick('🎯 ဘတ်ဂျက်များ', 'Budgets', lang)}
            </span>
            <span className="text-lg font-black text-slate-800 font-mono mt-0.5 block">
              {budgetsCount.toLocaleString()}
            </span>
          </div>

          <div className="bg-slate-50/80 rounded-xl p-3 border border-slate-100 text-center">
            <span className="text-[11px] font-bold text-slate-500 block">
              {pick('💰 စုငွေပန်းတိုင်များ', 'Savings Targets', lang)}
            </span>
            <span className="text-lg font-black text-slate-800 font-mono mt-0.5 block">
              {savingsTargetsCount.toLocaleString()}
            </span>
          </div>

          <div className="bg-slate-50/80 rounded-xl p-3 border border-slate-100 text-center">
            <span className="text-[11px] font-bold text-slate-500 block">
              {pick('🏪 ဆိုင်များ', 'Shops', lang)}
            </span>
            <span className="text-lg font-black text-slate-800 font-mono mt-0.5 block">
              {shopsCount.toLocaleString()}
            </span>
          </div>

          <div className="bg-slate-50/80 rounded-xl p-3 border border-slate-100 text-center">
            <span className="text-[11px] font-bold text-slate-500 block">
              {pick('💬 အကြံပြုချက်များ', 'Feedback', lang)}
            </span>
            <span className="text-lg font-black text-slate-800 font-mono mt-0.5 block">
              {feedbacksCount.toLocaleString()}
            </span>
          </div>

          <div className="bg-slate-50/80 rounded-xl p-3 border border-slate-100 text-center">
            <span className="text-[11px] font-bold text-slate-500 block">
              {pick('🛡️ Admin များ', 'Admins', lang)}
            </span>
            <span className="text-lg font-black text-slate-800 font-mono mt-0.5 block">
              {adminsCount.toLocaleString()}
            </span>
          </div>
        </div>

        {/* [v7.5.64 A-08] sharedWallets cannot be counted: Firestore rules disable admin listing of /sharedWallets. */}
        <p className="text-[11px] text-slate-400 mt-3">
          {pick('Shared wallet များကို မရေတွက်ပါ — Firestore စည်းမျဉ်းအရ admin က shared wallet စာရင်း ဆွဲ၍ မရပါ။', 'Shared wallets are not counted — Firestore rules disable admin listing of shared wallets.', lang)}
        </p>
      </div>

      {/* Collection-Level Operations Breakdown Table */}
      <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-indigo-600" />
            <h4 className="font-black text-sm text-slate-800">
              {pick('ကဏ္ဍအလိုက် ယနေ့ လုပ်ဆောင်ချက်များ (Today Operations Breakdown)', 'Operations Breakdown by Collection', lang)}
            </h4>
          </div>

          <button
            type="button"
            onClick={() => setConfirmClearStats(true)}
            className="text-xs text-slate-400 hover:text-slate-700 underline cursor-pointer"
          >
            {pick('သုညသို့ Reset လုပ်မည်', 'Reset Daily Tracking', lang)}
          </button>
        </div>

        <div className="overflow-x-auto mt-3">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-100 text-slate-400 font-bold bg-slate-50/60">
                <th className="py-2.5 px-3">{pick('Collection အမည်', 'Collection', lang)}</th>
                <th className="py-2.5 px-3 text-right">{pick('ဖတ်ရှုမှု (Reads)', 'Reads', lang)}</th>
                <th className="py-2.5 px-3 text-right">{pick('ရေးသွင်းမှု (Writes)', 'Writes', lang)}</th>
                <th className="py-2.5 px-3 text-right">{pick('ဖျက်ပစ်မှု (Deletes)', 'Deletes', lang)}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {Object.entries(stats.collections).map(([colName, data]) => (
                <tr key={colName} className="hover:bg-slate-50/80 transition-colors">
                  <td className="py-2.5 px-3 font-bold text-slate-700 capitalize flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-indigo-500" />
                    {colName}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono font-medium text-slate-800">
                    {data.reads.toLocaleString()}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono font-medium text-amber-600">
                    {data.writes.toLocaleString()}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono font-medium text-rose-600">
                    {data.deletes.toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Free Tier Guide & Performance Insights */}
      <div className="bg-gradient-to-br from-indigo-50/80 to-sky-50/80 rounded-2xl p-5 border border-indigo-100 shadow-xs">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-sm shadow-indigo-600/20">
            <Zap className="w-5 h-5 text-yellow-300" />
          </div>
          <div className="space-y-2 text-xs text-slate-700 leading-relaxed">
            <h5 className="font-bold text-sm text-indigo-950">
              {pick('💡 Firestore Free Quota (50k/20k) ကို အထိရောက်ဆုံး သုံးစွဲနိုင်ရန် သိကောင်းစရာများ', '💡 Best Practices & Quota Optimization Guide', lang)}
            </h5>
            <ul className="list-disc list-inside space-y-1 text-slate-600 pl-1">
              <li>
                <strong>IndexedDB Local Cache:</strong>{' '}
                {pick('အပလီကေးရှင်းတွင် စက်ထဲသိမ်းဆည်းသော Persistent Local Cache စနစ် ပါရှိပြီးဖြစ်သောကြောင့် အသုံးပြုသူများ စာရင်းကြည့်တိုင်း Cloud သို့ အကြိမ်ကြိမ် မတောင်းဆိုဘဲ Reads ပေါင်း သောင်းချီ သက်သာစေပါသည်။', 'Built-in IndexedDB persistent caching serves repeated queries locally, preserving your 50,000 daily read limit.', lang)}
              </li>
              <li>
                <strong>Daily Reset (00:00 Pacific):</strong>{' '}
                {pick('နေ့စဉ် မြန်မာစံတော်ချိန် နေ့လယ် ၁:၃၀ နာရီ (00:00 Pacific) တွင် Google Firestore Quota အလိုအလျောက် သုညမှ ပြန်စတင်ပါသည်။', 'Daily quota resets automatically at 00:00 Pacific (13:30 MMT) every 24 hours.', lang)}
              </li>
              <li>
                <strong>User Capacity:</strong>{' '}
                {pick('နေ့စဉ် Reads 50,000 နှင့် Writes 20,000 သည် ပုံမှန် အသုံးပြုသူ အယောက် ၁,၀၀၀ ကျော်အတွက် တစ်ရက်တာ အေးအေးဆေးဆေး လုံလောက်သော ပမာဏ ဖြစ်ပါသည်။', 'With optimized batching and local caching, 50k reads and 20k writes comfortably handle hundreds of active daily users.', lang)}
              </li>
            </ul>
          </div>
        </div>
      </div>

      {/* [v7.5.60 S-47] App-styled clear confirm (replaces window.confirm). */}
      {confirmClearStats && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-sm rounded-2xl shadow-2xl border border-slate-200 p-5 space-y-4">
            <h3 className="font-bold text-base text-slate-900">
              {pick('ယနေ့ Quota မှတ်တမ်း Reset လုပ်မလား?', 'Reset today’s quota tracking?', lang)}
            </h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              {pick('ယနေ့ ဒေသတွင်း Quota မှတ်တမ်းကို သုညသို့ ပြန်လည်စတင်ပါမည်။ Cloud ဒေတာများ မထိခိုက်ပါ။', 'Local daily quota tracking counters will reset to 0. Cloud data is not affected.', lang)}
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmClearStats(false)}
                className="px-4 py-2.5 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                {pick('မလုပ်တော့ပါ', 'Cancel', lang)}
              </button>
              <button
                type="button"
                onClick={handleClearDailyStats}
                className="px-4 py-2.5 rounded-xl text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 cursor-pointer"
              >
                {pick('Reset လုပ်မည်', 'Reset', lang)}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
