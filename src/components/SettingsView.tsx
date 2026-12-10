import React from 'react';
import { Palette, Settings, Sliders, Wrench } from 'lucide-react';
import { PinLockSettings } from '../types';
import type {
  AmountDisplayMode,
  SmartNumeralStyle,
  SmartUnitMode,
} from '../utils/formatters';
import { t, type Lang } from '../utils/i18n';
import type { LogoStyle } from './FortuneLogo';
import { GeneralSettingsSection } from './settings/GeneralSettingsSection';
import { CustomizationSection } from './settings/CustomizationSection';
import { ConfigurationSection } from './settings/ConfigurationSection';
import { AdvancedSettingsSection } from './settings/AdvancedSettingsSection';

export type SettingsTabId = 'general' | 'customize' | 'config' | 'advanced';

interface SettingsViewProps {
  lang: Lang;
  langMode: 'auto' | 'manual';
  activeSubTab: SettingsTabId;
  onChangeSubTab: (tab: SettingsTabId) => void;
  onToggleLang: () => void;
  onResetLangToAuto: () => void;
  logoStyle: LogoStyle;
  onSelectLogoStyle: (style: LogoStyle) => void;
  amountDisplayMode: AmountDisplayMode;
  onSetAmountDisplayMode: (mode: AmountDisplayMode) => void;
  smartUnitMode?: SmartUnitMode;
  onSetSmartUnitMode?: (mode: SmartUnitMode) => void;
  smartNumeralStyle?: SmartNumeralStyle;
  onSetSmartNumeralStyle?: (style: SmartNumeralStyle) => void;
  pinSettings?: PinLockSettings;
  onNavigateTab: (tab: string) => void;
  onOpenAccountModal: () => void;
  onOpenSyncHealth: () => void;
  onOpenSyncTracker: () => void;
  onOpenQuotaDashboard?: () => void;
  onOpenUserGuide: () => void;
  onOpenPrivacy: () => void;
  onOpenVersionHistory: () => void;
  onOpenAdminPanel?: () => void;
  onClearAllData: () => void;
}

/**
 * Dedicated 4-pillar Settings Hub:
 * 1. General Settings (Language, Reminders, Push, Security link)
 * 2. Customization (Theme, Privacy, Lucky Emblem, Power Modules, Startup Defaults)
 * 3. Configuration (Amount Format, Daily Spending Limit, Wallets/Categories/Budget)
 * 4. Advanced & Diagnostics (Sync Health, Queue Tracker, Cache Reset, Legal, Danger Zone)
 */
export const SettingsView: React.FC<SettingsViewProps> = ({
  lang,
  langMode,
  activeSubTab,
  onChangeSubTab,
  onToggleLang,
  onResetLangToAuto,
  logoStyle,
  onSelectLogoStyle,
  amountDisplayMode,
  onSetAmountDisplayMode,
  smartUnitMode,
  onSetSmartUnitMode,
  smartNumeralStyle,
  onSetSmartNumeralStyle,
  pinSettings,
  onNavigateTab,
  onOpenAccountModal,
  onOpenSyncHealth,
  onOpenSyncTracker,
  onOpenQuotaDashboard,
  onOpenUserGuide,
  onOpenPrivacy,
  onOpenVersionHistory,
  onOpenAdminPanel,
  onClearAllData,
}) => {
  const tabs: Array<{ id: SettingsTabId; label: string; icon: React.FC<{ className?: string }> }> = [
    { id: 'general', label: t('settings.tabs.general', lang), icon: Settings },
    { id: 'customize', label: t('settings.tabs.customize', lang), icon: Palette },
    { id: 'config', label: t('settings.tabs.config', lang), icon: Sliders },
    { id: 'advanced', label: t('settings.tabs.advanced', lang), icon: Wrench },
  ];

  return (
    <div className="max-w-3xl mx-auto space-y-4 pb-8">
      {/* Header Banner */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 shadow-2xs flex items-start gap-3">
        <div className="w-11 h-11 rounded-2xl bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center justify-center shrink-0">
          <Settings className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <h1 className="text-base sm:text-lg font-extrabold text-slate-900 leading-snug">
            {t('settings.pageTitle', lang)}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5 leading-relaxed">
            {t('settings.pageSubtitle', lang)}
          </p>
        </div>
      </div>

      {/* 4-Tab Pill Switcher */}
      <div
        role="tablist"
        aria-label={t('settings.pageTitle', lang)}
        className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 bg-white p-1.5 rounded-2xl border border-slate-200/90 shadow-2xs"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeSubTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`settings-tab-${tab.id}`}
              aria-selected={active}
              onClick={() => onChangeSubTab(tab.id)}
              className={`min-h-11 px-3 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                active
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Active Section */}
      {activeSubTab === 'general' && (
        <GeneralSettingsSection
          lang={lang}
          langMode={langMode}
          onToggleLang={onToggleLang}
          onResetLangToAuto={onResetLangToAuto}
          pinSettings={pinSettings}
          onOpenAccountModal={onOpenAccountModal}
        />
      )}

      {activeSubTab === 'customize' && (
        <CustomizationSection
          lang={lang}
          logoStyle={logoStyle}
          onSelectLogoStyle={onSelectLogoStyle}
        />
      )}

      {activeSubTab === 'config' && (
        <ConfigurationSection
          lang={lang}
          amountDisplayMode={amountDisplayMode}
          onSetAmountDisplayMode={onSetAmountDisplayMode}
          smartUnitMode={smartUnitMode}
          onSetSmartUnitMode={onSetSmartUnitMode}
          smartNumeralStyle={smartNumeralStyle}
          onSetSmartNumeralStyle={onSetSmartNumeralStyle}
          onNavigateTab={onNavigateTab}
        />
      )}

      {activeSubTab === 'advanced' && (
        <AdvancedSettingsSection
          lang={lang}
          onNavigateTab={onNavigateTab}
          onOpenSyncHealth={onOpenSyncHealth}
          onOpenSyncTracker={onOpenSyncTracker}
          onOpenQuotaDashboard={onOpenQuotaDashboard}
          onOpenUserGuide={onOpenUserGuide}
          onOpenPrivacy={onOpenPrivacy}
          onOpenVersionHistory={onOpenVersionHistory}
          onOpenAdminPanel={onOpenAdminPanel}
          onClearAllData={onClearAllData}
          onOpenAccountModal={onOpenAccountModal}
        />
      )}
    </div>
  );
};
