import React, { useState } from 'react';
import {
  Plus,
  HelpCircle,
  Sun,
  Moon,
  Eye,
  EyeOff,
  PanelLeftClose,
  PanelLeftOpen,
  SlidersHorizontal,
  Sparkles,
  Globe,
} from 'lucide-react';
import { getLocaleMeta, t, type Lang } from '../utils/i18n';
import { pick } from '../utils/i18nText';
import { helpTopicForTab, usePreferences } from '../context/PreferencesContext';
import { JadeNavIcon } from './icons/JadeReserveIcons';

interface DesktopNavRailProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  onQuickAdd: () => void;
  onToggleLang?: () => void;
  lang: Lang;
  counts: {
    transactions: number;
    wallets: number;
    debts: number;
    vehicles: number;
    badgesUnlocked?: number;
    badgesTotal?: number;
  };
  shopReminderCount?: number;
}

export const DesktopNavRail: React.FC<DesktopNavRailProps> = ({
  activeTab,
  setActiveTab,
  onQuickAdd,
  onToggleLang,
  lang,
  counts,
  shopReminderCount = 0,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const [showModulesPopover, setShowModulesPopover] = useState(false);
  const {
    hideBalances,
    toggleHideBalances,
    themeMode,
    toggleThemeMode,
    powerModules,
    togglePowerModule,
    openHelp,
    openTutorial,
  } = usePreferences();

  const coreItems = [
    { id: 'dashboard', label: t('nav.home', lang) },
    { id: 'transactions', label: t('nav.records', lang), count: counts.transactions },
    { id: 'budget', label: t('nav.budget', lang) },
    { id: 'reports', label: t('nav.reports', lang) },
    { id: 'wallets', label: t('nav.wallets', lang), count: counts.wallets },
    { id: 'debts', label: t('nav.debts', lang), count: counts.debts },
    {
      id: 'badges',
      label: t('nav.badges', lang),
      badgeText:
        counts.badgesTotal !== undefined
          ? `${counts.badgesUnlocked ?? 0}/${counts.badgesTotal}`
          : undefined,
    },
  ];

  const setupItems = [
    { id: 'categories', label: t('nav.categories', lang) },
    { id: 'data_management', label: t('nav.backupAndData', lang) },
    { id: 'settings', label: t('nav.settings', lang) },
    { id: 'education', label: t('nav.learn', lang) },
    { id: 'feedback', label: t('nav.feedback', lang) },
    { id: 'plans', label: t('nav.plans', lang) },
  ];

  const optionalItems = [
    ...(powerModules.vehicles
      ? [{ id: 'vehicles', label: t('nav.vehicles', lang), count: counts.vehicles }]
      : []),
    ...(powerModules.shops
      ? [
          {
            id: 'shops',
            label: t('nav.shops', lang),
            alertCount: shopReminderCount,
          },
          { id: 'compare', label: t('nav.compare', lang) },
        ]
      : []),
  ];

  const isTabActive = (id: string) => {
    if (id === 'reports' && (activeTab === 'analytics' || activeTab === 'reports')) return true;
    if (id === 'budget' && (activeTab === 'budget' || activeTab === 'budgets')) return true;
    return activeTab === id;
  };

  return (
    <aside
      aria-label={pick('ပင်မလမ်းညွှန်', 'Desktop Navigation', lang)}
      className={`hidden md:flex flex-col shrink-0 sticky top-14 sm:top-18 h-[calc(100dvh-3.5rem)] sm:h-[calc(100dvh-4.5rem)] bg-white border-r border-[#DDE5E0] transition-[width] duration-200 z-30 ${
        collapsed ? 'w-[74px]' : 'w-60'
      }`}
    >
      {/* Top Action + Collapse */}
      <div className="p-3 border-b border-slate-100 flex items-center gap-2">
        <button
          type="button"
          onClick={onQuickAdd}
          className={`flex-1 min-h-11 rounded-xl bg-gradient-to-br from-[#0E342B] to-[#059669] hover:brightness-110 text-white font-bold text-xs shadow-sm shadow-emerald-950/15 transition-all active:scale-95 flex items-center justify-center gap-2 cursor-pointer ${
            collapsed ? 'px-0' : 'px-3'
          }`}
          title={pick('မှတ်တမ်းအသစ် ထည့်မည်', 'Add new record', lang)}
        >
          <Plus className="w-4 h-4 shrink-0" />
          {!collapsed && <span className="truncate">{t('nav.newRecord', lang)}</span>}
        </button>
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          className="min-w-9 min-h-9 p-2 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
          title={collapsed ? pick('ဘေးဘားချဲ့မည်', 'Expand sidebar', lang) : pick('ဘေးဘားကျဉ်းမည်', 'Collapse sidebar', lang)}
        >
          {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
        </button>
      </div>

      {/* Scrollable Navigation Sections */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden p-2.5 space-y-4">
        <div className="space-y-1">
          {!collapsed && (
            <div className="px-2.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              {t('nav.dailyEssentials', lang)}
            </div>
          )}
          {coreItems.map((item) => {
            const active = isTabActive(item.id);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                title={collapsed ? item.label : undefined}
                className={`w-full flex items-center gap-2.5 px-2.5 py-2.5 min-h-10 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                  collapsed ? 'justify-center' : 'justify-between'
                } ${
                  active
                    ? 'bg-[#0B2620] text-white shadow-sm shadow-emerald-950/15'
                    : 'text-slate-700 hover:bg-[#F3F6F4]'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <JadeNavIcon
                    name={item.id}
                    active={active}
                    className={`w-4 h-4 shrink-0 ${active ? 'text-[#34D399]' : 'text-slate-500'}`}
                  />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </span>
                {!collapsed && (item.badgeText || typeof item.count === 'number') && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                      active ? 'bg-white/15 text-[#A7F3D0]' : 'bg-[#EAF0EC] text-slate-600'
                    }`}
                  >
                    {item.badgeText ?? item.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Optional Power Modules Section */}
        <div className="space-y-1 pt-2 border-t border-slate-100">
          {!collapsed && (
            <div className="px-2.5 pb-1 flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                {t('nav.extraModules', lang)}
              </span>
              <button
                type="button"
                onClick={() => setShowModulesPopover((v) => !v)}
                className="text-[10px] font-bold text-emerald-700 hover:underline cursor-pointer flex items-center gap-0.5"
              >
                <SlidersHorizontal className="w-3 h-3" />
                <span>{t('nav.customize', lang)}</span>
              </button>
            </div>
          )}

          {showModulesPopover && !collapsed && (
            <div className="mx-1 mb-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5 text-xs">
              <label className="flex items-center justify-between cursor-pointer py-0.5">
                <span className="flex items-center gap-2 font-medium text-slate-700">
                  <JadeNavIcon name="vehicles" className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                  <span>{t('nav.vehicles', lang)}</span>
                </span>
                <input
                  type="checkbox"
                  checked={powerModules.vehicles}
                  onChange={() => togglePowerModule('vehicles')}
                  className="accent-emerald-600 w-4 h-4 cursor-pointer"
                />
              </label>
              <label className="flex items-center justify-between cursor-pointer py-0.5">
                <span className="flex items-center gap-2 font-medium text-slate-700">
                  <JadeNavIcon name="shops" className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                  <span>{t('nav.shops', lang)}</span>
                </span>
                <input
                  type="checkbox"
                  checked={powerModules.shops}
                  onChange={() => togglePowerModule('shops')}
                  className="accent-emerald-600 w-4 h-4 cursor-pointer"
                />
              </label>
              <button
                type="button"
                onClick={() => {
                  setShowModulesPopover(false);
                  setActiveTab('settings');
                }}
                className="w-full pt-1.5 mt-1 border-t border-slate-200 text-left text-[11px] font-bold text-emerald-700 hover:underline cursor-pointer"
              >
                {t('settings.openFullSettings', lang)} →
              </button>
            </div>
          )}

          {optionalItems.length > 0 ? (
            optionalItems.map((item) => {
              const active = isTabActive(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  title={collapsed ? item.label : undefined}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-2 min-h-10 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                    collapsed ? 'justify-center' : 'justify-between'
                  } ${
                    active
                      ? 'bg-[#0B2620] text-white shadow-sm shadow-emerald-950/15'
                      : 'text-slate-700 hover:bg-[#F3F6F4]'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <JadeNavIcon
                      name={item.id}
                      active={active}
                      className={`w-4 h-4 shrink-0 ${active ? 'text-[#34D399]' : 'text-slate-500'}`}
                    />
                    {!collapsed && <span className="truncate">{item.label}</span>}
                  </span>
                  {!collapsed && ('alertCount' in item && (item.alertCount || 0) > 0) ? (
                    <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                      {item.alertCount}
                    </span>
                  ) : !collapsed && typeof item.count === 'number' ? (
                    <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${active ? 'bg-white/15 text-[#A7F3D0]' : 'bg-[#EAF0EC] text-slate-600'}`}>
                      {item.count}
                    </span>
                  ) : null}
                </button>
              );
            })
          ) : !collapsed ? (
            <button
              type="button"
              onClick={() => setShowModulesPopover(true)}
              className="w-full text-left px-2.5 py-2 rounded-xl border border-dashed border-slate-300 text-[11px] font-medium text-slate-500 hover:text-emerald-700 hover:border-emerald-300 transition-colors cursor-pointer"
            >
              {pick('+ ယာဉ် / ဆိုင်လိပ်စာ ထပ်ဖွင့်ရန်', '+ Enable Vehicles / Shops', lang)}
            </button>
          ) : null}
        </div>

        {/* Setup & Community */}
        <div className="space-y-1 pt-2 border-t border-slate-100">
          {!collapsed && (
            <div className="px-2.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              {t('nav.setupAndMore', lang)}
            </div>
          )}
          {setupItems.map((item) => {
            const active = isTabActive(item.id);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                title={collapsed ? item.label : undefined}
                className={`w-full flex items-center gap-2.5 px-2.5 py-2 min-h-10 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                  collapsed ? 'justify-center' : 'justify-start'
                } ${
                  active
                    ? 'bg-[#0B2620] text-white shadow-sm shadow-emerald-950/15'
                    : 'text-slate-600 hover:bg-[#F3F6F4]'
                }`}
              >
                <JadeNavIcon
                  name={item.id}
                  active={active}
                  className={`w-4 h-4 shrink-0 ${active ? 'text-[#34D399]' : 'text-slate-500'}`}
                />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </div>
      </div>

      {/* Bottom Quick Utilities */}
      <div className="p-2.5 border-t border-slate-100 space-y-1.5 bg-slate-50/70">
        <div className={`grid gap-1.5 ${collapsed ? 'grid-cols-1' : 'grid-cols-2'}`}>
          <button
            type="button"
            onClick={() => openHelp(helpTopicForTab(activeTab))}
            className="flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-emerald-50 hover:text-emerald-800 hover:border-emerald-200 text-[11px] font-bold cursor-pointer transition-colors"
            title={t('nav.help', lang)}
          >
            <HelpCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            {!collapsed && <span className="truncate">{t('nav.help', lang)}</span>}
          </button>
          <button
            type="button"
            onClick={openTutorial}
            className="flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-amber-50 hover:text-amber-900 hover:border-amber-200 text-[11px] font-bold cursor-pointer transition-colors"
            title={t('nav.tour', lang)}
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            {!collapsed && <span className="truncate">{t('nav.tour', lang)}</span>}
          </button>
        </div>

        <div className={`grid gap-1.5 ${collapsed ? 'grid-cols-1' : 'grid-cols-2'}`}>
          <button
            type="button"
            onClick={toggleHideBalances}
            className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-xl border text-[11px] font-bold cursor-pointer transition-colors ${
              hideBalances
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
            }`}
            title={hideBalances ? t('privacy.showAll', lang) : t('privacy.hideAll', lang)}
          >
            {hideBalances ? <EyeOff className="w-3.5 h-3.5 shrink-0" /> : <Eye className="w-3.5 h-3.5 shrink-0" />}
            {!collapsed && <span className="truncate">{hideBalances ? t('privacy.hiddenShort', lang) : t('privacy.hideShort', lang)}</span>}
          </button>
          <button
            type="button"
            onClick={toggleThemeMode}
            className="flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-xl bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 text-[11px] font-bold cursor-pointer transition-colors"
            title={themeMode === 'dark' ? t('theme.switchToLight', lang) : t('theme.switchToDark', lang)}
          >
            {themeMode === 'dark' ? <Sun className="w-3.5 h-3.5 text-amber-500 shrink-0" /> : <Moon className="w-3.5 h-3.5 text-emerald-700 shrink-0" />}
            {!collapsed && <span className="truncate">{themeMode === 'dark' ? t('theme.light', lang) : t('theme.dark', lang)}</span>}
          </button>
        </div>

        {onToggleLang && (
          <button
            type="button"
            id="rail-lang-btn"
            onClick={onToggleLang}
            className="w-full flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-emerald-50 hover:text-emerald-800 hover:border-emerald-200 text-[11px] font-bold cursor-pointer transition-colors"
            title={t('common.languageTitle', lang)}
          >
            <Globe className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            {!collapsed && (
              <span className="truncate">
                {getLocaleMeta(lang).nativeLabel} · {t('common.languageLabel', lang)}
              </span>
            )}
          </button>
        )}
      </div>
    </aside>
  );
};
