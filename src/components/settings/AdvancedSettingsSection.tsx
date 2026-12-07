import React, { useState } from 'react';
import {
  Activity,
  BookOpen,
  Database,
  Flame,
  HardDrive,
  History,
  Layers,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { usePreferences } from '../../context/PreferencesContext';
import { CURRENT_APP_VERSION, CURRENT_BUILD_NUMBER } from '../../data/versionMeta';
import { t, type Lang } from '../../utils/i18n';
import { pick } from '../../utils/i18nText';
import { readActiveScope } from '../../utils/storage';
import { SettingsActionRow, SettingsCardGroup } from './SettingsPrimitives';

interface AdvancedSettingsSectionProps {
  lang: Lang;
  onNavigateTab: (tab: string) => void;
  onOpenSyncHealth: () => void;
  onOpenSyncTracker: () => void;
  onOpenQuotaDashboard?: () => void;
  onOpenUserGuide: () => void;
  onOpenPrivacy: () => void;
  onOpenVersionHistory: () => void;
  onOpenAdminPanel?: () => void;
  onClearAllData: () => void;
  onOpenAccountModal: () => void;
}

export const AdvancedSettingsSection: React.FC<AdvancedSettingsSectionProps> = ({
  lang,
  onNavigateTab,
  onOpenSyncHealth,
  onOpenSyncTracker,
  onOpenQuotaDashboard,
  onOpenUserGuide,
  onOpenPrivacy,
  onOpenVersionHistory,
  onOpenAdminPanel,
  onClearAllData,
  onOpenAccountModal,
}) => {
  const { isAdmin, isGuest } = useAuth();
  const { resetUiPreferences, openTutorial, resetOnboardingTips } = usePreferences();
  const [prefResetMsg, setPrefResetMsg] = useState<string | null>(null);

  const storageCount =
    typeof window !== 'undefined' && window.localStorage ? window.localStorage.length : 0;
  const activeScope = readActiveScope() || 'guest';

  const handleRefreshUiCache = async () => {
    try {
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        await reg?.update();
      }
      if (typeof window !== 'undefined' && 'caches' in window) {
        const names = await caches.keys();
        await Promise.all(names.map((name) => caches.delete(name)));
      }
    } catch {
      // ignore SW/Cache cleanup failures
    }
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  return (
    <div className="space-y-4">
      {/* 1. Cloud Sync & Technical Diagnostics */}
      <SettingsCardGroup
        icon={<Activity className="w-4 h-4" />}
        title={t('settings.advanced.diagnosticsTitle', lang)}
        subtitle={t('settings.advanced.diagnosticsDesc', lang)}
      >
        <div className="space-y-2">
          <SettingsActionRow
            id="settings-open-sync-health"
            icon={<Activity className="w-4 h-4 text-emerald-600" />}
            title={t('settings.advanced.syncHealth', lang)}
            subtitle={t('settings.advanced.syncHealthDesc', lang)}
            onClick={onOpenSyncHealth}
          />
          <SettingsActionRow
            id="settings-open-sync-tracker"
            icon={<Layers className="w-4 h-4 text-indigo-600" />}
            title={t('settings.advanced.syncQueue', lang)}
            subtitle={t('settings.advanced.syncQueueDesc', lang)}
            onClick={onOpenSyncTracker}
          />
          {isAdmin && onOpenQuotaDashboard && (
            <SettingsActionRow
              id="settings-open-quota"
              icon={<Flame className="w-4 h-4 text-amber-600" />}
              title={t('settings.advanced.quotaDashboard', lang)}
              subtitle={t('settings.advanced.quotaDashboardDesc', lang)}
              onClick={onOpenQuotaDashboard}
            />
          )}
        </div>
      </SettingsCardGroup>

      {/* 2. Data Portability & Backup */}
      <SettingsCardGroup
        icon={<Database className="w-4 h-4" />}
        title={t('settings.advanced.dataBackupTitle', lang)}
        subtitle={t('settings.advanced.dataBackupDesc', lang)}
      >
        <SettingsActionRow
          id="settings-goto-data-mgmt"
          icon={<Database className="w-4 h-4 text-emerald-600" />}
          title={t('settings.advanced.openBackupView', lang)}
          subtitle={t('settings.advanced.dataBackupDesc', lang)}
          onClick={() => onNavigateTab('data_management')}
        />
      </SettingsCardGroup>

      {/* 3. Device Storage, UI Cache & Non-Destructive Prefs Reset */}
      <SettingsCardGroup
        icon={<HardDrive className="w-4 h-4" />}
        title={t('settings.advanced.cacheTitle', lang)}
        subtitle={t('settings.advanced.cacheDesc', lang)}
        badge={
          <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-slate-100 text-slate-700 border border-slate-200">
            {CURRENT_APP_VERSION} (#{CURRENT_BUILD_NUMBER})
          </span>
        }
      >
        <div className="space-y-2.5">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 flex flex-wrap items-center justify-between gap-2">
            <span>
              {pick('စက်တွင်း Keys', 'Local keys', lang)}: <strong className="text-slate-900">{storageCount}</strong>
            </span>
            <span className="font-mono text-[11px] text-slate-500 truncate max-w-[180px]">
              scope: {activeScope}
            </span>
          </div>

          <SettingsActionRow
            id="settings-refresh-cache"
            icon={<RefreshCw className="w-4 h-4 text-sky-600" />}
            title={t('settings.advanced.refreshUiCache', lang)}
            subtitle={t('settings.advanced.cacheDesc', lang)}
            onClick={handleRefreshUiCache}
          />

          <SettingsActionRow
            id="settings-reset-ui-prefs"
            icon={<RotateCcw className="w-4 h-4 text-amber-600" />}
            title={t('settings.advanced.resetPreferences', lang)}
            subtitle={t('settings.advanced.resetPreferencesDesc', lang)}
            onClick={() => {
              resetUiPreferences();
              setPrefResetMsg(t('settings.advanced.resetPreferencesDone', lang));
            }}
          />

          {prefResetMsg && (
            <p className="text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-1.5">
              {prefResetMsg}
            </p>
          )}
        </div>
      </SettingsCardGroup>

      {/* 4. Help, Legal, Install & Admin */}
      <SettingsCardGroup
        icon={<BookOpen className="w-4 h-4" />}
        title={t('settings.advanced.infoLegalTitle', lang)}
      >
        <div className="space-y-2">
          <SettingsActionRow
            id="settings-open-pwa-install"
            icon={<Smartphone className="w-4 h-4 text-emerald-600" />}
            title={pick('App အဖြစ် ထည့်သွင်းမည် (PWA)', 'Install App (PWA)', lang)}
            subtitle={pick('ဖုန်း/ကွန်ပျူတာ Home Screen မှ ၁ ချက်တည်း ဖွင့်ရန်', 'Add app icon for fast offline access', lang)}
            onClick={() => {
              if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('open-pwa-install'));
              }
            }}
          />
          <SettingsActionRow
            id="settings-replay-tour-tips"
            icon={<Sparkles className="w-4 h-4 text-amber-500" />}
            title={pick('စတင်နည်း Tour နှင့် Tips ပြန်ဖော်မည်', 'Replay Starter Tour & Tips', lang)}
            subtitle={pick('ပထမအကြိမ် လမ်းညွှန်နှင့် ပိတ်ထားသော အကြံပြုချက်များ ပြန်ကြည့်ရန်', 'Reopen the 4-step tour and restore hidden inline tips', lang)}
            onClick={() => {
              resetOnboardingTips();
              openTutorial();
            }}
          />
          <SettingsActionRow
            id="settings-open-user-guide"
            icon={<BookOpen className="w-4 h-4 text-teal-600" />}
            title={pick('အသုံးပြုပုံ လမ်းညွှန်', 'User Guide & Features', lang)}
            subtitle={pick('လုပ်ဆောင်ချက်များအား အသေးစိတ် ဖတ်ရှုရန်', 'Learn how every screen and tool works', lang)}
            onClick={onOpenUserGuide}
          />
          <SettingsActionRow
            id="settings-open-privacy"
            icon={<ShieldCheck className="w-4 h-4 text-slate-700" />}
            title={pick('ဒေတာ လုံခြုံရေးနှင့် သီးသန့်မူဝါဒ', 'Privacy Policy & Disclaimer', lang)}
            subtitle={pick('Cloud encryption နှင့် မူဝါဒ အချက်အလက်များ', 'Data privacy rights and disclaimers', lang)}
            onClick={onOpenPrivacy}
          />
          <SettingsActionRow
            id="settings-open-changelog"
            icon={<History className="w-4 h-4 text-purple-600" />}
            title={pick('ဗားရှင်းမှတ်တမ်း (Changelog)', 'Version History & Changelog', lang)}
            subtitle={`${t('common.version', lang)} ${CURRENT_APP_VERSION}`}
            onClick={onOpenVersionHistory}
          />
          {isAdmin && onOpenAdminPanel && (
            <SettingsActionRow
              id="settings-open-admin"
              icon={<ShieldCheck className="w-4 h-4 text-purple-700" />}
              title={t('account.adminCenter', lang)}
              subtitle={pick('Quota metrics, activation codes နှင့် Broadcast', 'Quota metrics, activation codes & broadcast', lang)}
              onClick={onOpenAdminPanel}
            />
          )}
        </div>
      </SettingsCardGroup>

      {/* 5. Danger Zone */}
      <SettingsCardGroup
        icon={<Trash2 className="w-4 h-4" />}
        title={pick('အန္တရာယ်ဇုန် (Danger Zone)', 'Danger Zone', lang)}
        subtitle={pick('ဒေတာအားလုံး ရှင်းလင်းခြင်းနှင့် အကောင့်ဖျက်ခြင်း', 'Reset local/cloud records or delete account', lang)}
        danger
      >
        <div className="space-y-2">
          <SettingsActionRow
            id="settings-clear-all-data"
            icon={<Trash2 className="w-4 h-4 text-rose-600" />}
            title={pick('ဒေတာအားလုံး ဖျက်မည်', 'Clear All Data', lang)}
            subtitle={pick('စာရင်းများ၊ အကြွေးနှင့် ကဏ္ဍအားလုံးကို Reset လုပ်မည်', 'Reset all transactions, debts, and custom categories', lang)}
            onClick={onClearAllData}
            danger
          />
          {!isGuest && (
            <SettingsActionRow
              id="settings-account-delete-link"
              icon={<ShieldCheck className="w-4 h-4 text-rose-600" />}
              title={pick('အကောင့် အပြီးတိုင် ဖျက်မည်', 'Delete Account', lang)}
              subtitle={pick('အကောင့်နှင့် Cloud ဒေတာများ ဖျက်ရန် Account စာမျက်နှာသို့ သွားမည်', 'Open Account Security to delete account permanently', lang)}
              onClick={onOpenAccountModal}
              danger
            />
          )}
        </div>
      </SettingsCardGroup>
    </div>
  );
};
