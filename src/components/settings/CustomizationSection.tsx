import React from 'react';
import {
  Car,
  Compass,
  Eye,
  EyeOff,
  LayoutGrid,
  Moon,
  Sparkles,
  Store,
  Sun,
} from 'lucide-react';
import {
  usePreferences,
  type DefaultStartTab,
  type QuickEntryDefaultType,
} from '../../context/PreferencesContext';
import { t, type Lang } from '../../utils/i18n';
import { pick } from '../../utils/i18nText';
import { FortuneLogo, type LogoStyle } from '../FortuneLogo';
import { SettingsCardGroup, SettingsToggleRow } from './SettingsPrimitives';

interface CustomizationSectionProps {
  lang: Lang;
  logoStyle: LogoStyle;
  onSelectLogoStyle: (style: LogoStyle) => void;
}

export const CustomizationSection: React.FC<CustomizationSectionProps> = ({
  lang,
  logoStyle,
  onSelectLogoStyle,
}) => {
  const {
    themeMode,
    setThemeMode,
    hideBalances,
    toggleHideBalances,
    powerModules,
    togglePowerModule,
    defaultStartTab,
    setDefaultStartTab,
    defaultQuickEntryType,
    setDefaultQuickEntryType,
  } = usePreferences();

  const logoOptions: Array<{
    id: LogoStyle;
    title: string;
    desc: string;
  }> = [
    {
      id: 'pixiu',
      title: t('settings.customize.logoPixiu', lang),
      desc: t('settings.customize.logoPixiuDesc', lang),
    },
    {
      id: 'money_bag',
      title: t('settings.customize.logoMoneyBag', lang),
      desc: t('settings.customize.logoMoneyBagDesc', lang),
    },
    {
      id: 'gold_ingot',
      title: t('settings.customize.logoGoldIngot', lang),
      desc: t('settings.customize.logoGoldIngotDesc', lang),
    },
  ];

  const startTabOptions: Array<{ id: DefaultStartTab; label: string }> = [
    { id: 'dashboard', label: t('nav.home', lang) },
    { id: 'transactions', label: t('nav.records', lang) },
    { id: 'reports', label: t('nav.reports', lang) },
  ];

  const entryTypeOptions: Array<{ id: QuickEntryDefaultType; label: string }> = [
    { id: 'expense', label: pick('ထွက်ငွေ', 'Expense', lang) },
    { id: 'income', label: pick('ဝင်ငွေ', 'Income', lang) },
  ];

  return (
    <div className="space-y-4">
      {/* 1. Theme Selector */}
      <SettingsCardGroup
        icon={themeMode === 'dark' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
        title={t('settings.customize.themeTitle', lang)}
        subtitle={t('settings.customize.themeDesc', lang)}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            id="settings-theme-light"
            onClick={() => setThemeMode('light')}
            className={`min-h-11 p-3 rounded-xl border-2 text-left flex items-center gap-3 transition-all cursor-pointer ${
              themeMode === 'light'
                ? 'border-emerald-500 bg-emerald-50/70 shadow-2xs'
                : 'border-slate-200 hover:border-emerald-300 bg-slate-50/70'
            }`}
          >
            <div className="w-9 h-9 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
              <Sun className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-slate-900">
                {t('theme.light', lang)}
              </div>
              <div className="text-[11px] text-slate-500 leading-snug">
                {t('settings.customize.themeLightDesc', lang)}
              </div>
            </div>
          </button>

          <button
            type="button"
            id="settings-theme-dark"
            onClick={() => setThemeMode('dark')}
            className={`min-h-11 p-3 rounded-xl border-2 text-left flex items-center gap-3 transition-all cursor-pointer ${
              themeMode === 'dark'
                ? 'border-emerald-500 bg-emerald-50/70 shadow-2xs'
                : 'border-slate-200 hover:border-emerald-300 bg-slate-50/70'
            }`}
          >
            <div className="w-9 h-9 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0">
              <Moon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-slate-900">
                {t('theme.dark', lang)}
              </div>
              <div className="text-[11px] text-slate-500 leading-snug">
                {t('settings.customize.themeDarkDesc', lang)}
              </div>
            </div>
          </button>
        </div>
      </SettingsCardGroup>

      {/* 2. Privacy Shield */}
      <SettingsCardGroup
        icon={hideBalances ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        title={t('settings.customize.privacyTitle', lang)}
        subtitle={t('settings.customize.privacyDesc', lang)}
      >
        <SettingsToggleRow
          id="settings-privacy-toggle"
          icon={hideBalances ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          title={hideBalances ? t('privacy.showAll', lang) : t('privacy.hideAll', lang)}
          subtitle={t('settings.customize.privacyDesc', lang)}
          checked={hideBalances}
          onToggle={toggleHideBalances}
        />
      </SettingsCardGroup>

      {/* 3. Lucky Logo Emblem (Discoverable Visual Cards — replaces secret long-press) */}
      <SettingsCardGroup
        icon={<Sparkles className="w-4 h-4" />}
        title={t('settings.customize.logoTitle', lang)}
        subtitle={t('settings.customize.logoDesc', lang)}
      >
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {logoOptions.map((opt) => {
            const active = logoStyle === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                id={`settings-logo-${opt.id}`}
                onClick={() => onSelectLogoStyle(opt.id)}
                className={`min-h-11 p-3 rounded-xl border-2 text-left flex sm:flex-col items-center sm:items-start gap-3 sm:gap-2 transition-all cursor-pointer ${
                  active
                    ? 'border-emerald-500 bg-emerald-50/70 shadow-2xs'
                    : 'border-slate-200 hover:border-emerald-300 bg-slate-50/60'
                }`}
              >
                <FortuneLogo size="sm" style={opt.id} />
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-bold text-slate-900">
                    {opt.title}
                  </div>
                  <div className="text-[11px] text-slate-500 leading-snug mt-0.5">
                    {opt.desc}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </SettingsCardGroup>

      {/* 4. Optional Workspaces / Power Modules (Unified Mobile + Desktop) */}
      <SettingsCardGroup
        icon={<LayoutGrid className="w-4 h-4" />}
        title={t('settings.customize.modulesTitle', lang)}
        subtitle={t('settings.customize.modulesDesc', lang)}
      >
        <div className="space-y-2.5">
          <SettingsToggleRow
            id="settings-module-vehicles"
            icon={<Car className="w-4 h-4 text-emerald-600" />}
            title={t('settings.customize.vehiclesModule', lang)}
            subtitle={t('settings.customize.vehiclesModuleDesc', lang)}
            checked={powerModules.vehicles}
            onToggle={() => togglePowerModule('vehicles')}
          />
          <SettingsToggleRow
            id="settings-module-shops"
            icon={<Store className="w-4 h-4 text-amber-600" />}
            title={t('settings.customize.shopsModule', lang)}
            subtitle={t('settings.customize.shopsModuleDesc', lang)}
            checked={powerModules.shops}
            onToggle={() => togglePowerModule('shops')}
          />
        </div>
      </SettingsCardGroup>

      {/* 5. Workflow Defaults */}
      <SettingsCardGroup
        icon={<Compass className="w-4 h-4" />}
        title={t('settings.customize.workflowTitle', lang)}
        subtitle={t('settings.customize.startupScreenDesc', lang)}
      >
        <div className="space-y-3">
          <div>
            <div className="text-xs font-bold text-slate-700 mb-1.5">
              {t('settings.customize.startupScreenLabel', lang)}
            </div>
            <div className="grid grid-cols-3 gap-2">
              {startTabOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  id={`settings-starttab-${opt.id}`}
                  onClick={() => setDefaultStartTab(opt.id)}
                  className={`min-h-10 px-2.5 py-2 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                    defaultStartTab === opt.id
                      ? 'border-emerald-500 bg-emerald-600 text-white shadow-2xs'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="text-xs font-bold text-slate-700 mb-1.5">
              {t('settings.customize.quickEntryTypeLabel', lang)}
            </div>
            <div className="grid grid-cols-2 gap-2">
              {entryTypeOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  id={`settings-entrytype-${opt.id}`}
                  onClick={() => setDefaultQuickEntryType(opt.id)}
                  className={`min-h-10 px-3 py-2 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                    defaultQuickEntryType === opt.id
                      ? 'border-emerald-500 bg-emerald-600 text-white shadow-2xs'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </SettingsCardGroup>
    </div>
  );
};
