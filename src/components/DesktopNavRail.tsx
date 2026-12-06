import React, { useState } from 'react';
import {
  LayoutDashboard,
  ArrowLeftRight,
  PieChart,
  BarChart3,
  Wallet,
  HandCoins,
  Award,
  Tags,
  Database,
  Car,
  Store,
  Scale,
  GraduationCap,
  MessageCircle,
  Crown,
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
} from 'lucide-react';
import type { Lang } from '../utils/i18n';
import { pick } from '../utils/i18nText';
import { helpTopicForTab, usePreferences } from '../context/PreferencesContext';

interface DesktopNavRailProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  onQuickAdd: () => void;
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
    { id: 'dashboard', label: pick('ပင်မ', 'Home', lang), icon: LayoutDashboard },
    { id: 'transactions', label: pick('စာရင်း', 'Records', lang), icon: ArrowLeftRight, count: counts.transactions },
    { id: 'budget', label: pick('ဘတ်ဂျက်', 'Budget', lang), icon: PieChart },
    { id: 'reports', label: pick('အစီရင်ခံစာ', 'Reports', lang), icon: BarChart3 },
    { id: 'wallets', label: pick('ပိုက်ဆံအိတ်', 'Wallets', lang), icon: Wallet, count: counts.wallets },
    { id: 'debts', label: pick('အကြွေး', 'Debts', lang), icon: HandCoins, count: counts.debts },
    {
      id: 'badges',
      label: pick('ဆုတံဆိပ်များ', 'Badges', lang),
      icon: Award,
      badgeText:
        counts.badgesTotal !== undefined
          ? `${counts.badgesUnlocked ?? 0}/${counts.badgesTotal}`
          : undefined,
    },
  ];

  const setupItems = [
    { id: 'categories', label: pick('ကဏ္ဍများ', 'Categories', lang), icon: Tags },
    { id: 'data_management', label: pick('ဒေတာ Backup', 'Backup & Data', lang), icon: Database },
    { id: 'education', label: pick('ပညာပေး', 'Learn', lang), icon: GraduationCap },
    { id: 'feedback', label: pick('အကြံပြုချက်', 'Feedback', lang), icon: MessageCircle },
    { id: 'plans', label: pick('အစီအစဉ်များ', 'Plans', lang), icon: Crown },
  ];

  const optionalItems = [
    ...(powerModules.vehicles
      ? [{ id: 'vehicles', label: pick('ယာဉ်များ', 'Vehicles', lang), icon: Car, count: counts.vehicles }]
      : []),
    ...(powerModules.shops
      ? [
          {
            id: 'shops',
            label: pick('ဆိုင်လိပ်စာ', 'Shops', lang),
            icon: Store,
            alertCount: shopReminderCount,
          },
          { id: 'compare', label: pick('ဈေးနှိုင်းယှဉ်', 'Price Compare', lang), icon: Scale },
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
      className={`hidden md:flex flex-col shrink-0 sticky top-14 sm:top-18 h-[calc(100dvh-3.5rem)] sm:h-[calc(100dvh-4.5rem)] bg-white border-r border-slate-200/90 transition-[width] duration-200 z-30 ${
        collapsed ? 'w-[74px]' : 'w-60'
      }`}
    >
      {/* Top Action + Collapse */}
      <div className="p-3 border-b border-slate-100 flex items-center gap-2">
        <button
          type="button"
          onClick={onQuickAdd}
          className={`flex-1 min-h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-xs transition-all active:scale-95 flex items-center justify-center gap-2 cursor-pointer ${
            collapsed ? 'px-0' : 'px-3'
          }`}
          title={pick('မှတ်တမ်းအသစ် ထည့်မည်', 'Add new record', lang)}
        >
          <Plus className="w-4 h-4 shrink-0" />
          {!collapsed && <span className="truncate">{pick('မှတ်တမ်းသစ်', 'New Record', lang)}</span>}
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
              {pick('နေ့စဉ်သုံး', 'Daily Essentials', lang)}
            </div>
          )}
          {coreItems.map((item) => {
            const Icon = item.icon;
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
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </span>
                {!collapsed && (item.badgeText || typeof item.count === 'number') && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                      active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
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
                {pick('လုပ်ငန်းသုံး ကဏ္ဍများ', 'Extra Modules', lang)}
              </span>
              <button
                type="button"
                onClick={() => setShowModulesPopover((v) => !v)}
                className="text-[10px] font-bold text-emerald-700 hover:underline cursor-pointer flex items-center gap-0.5"
              >
                <SlidersHorizontal className="w-3 h-3" />
                <span>{pick('ရွေးမည်', 'Customize', lang)}</span>
              </button>
            </div>
          )}

          {showModulesPopover && !collapsed && (
            <div className="mx-1 mb-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5 text-xs">
              <label className="flex items-center justify-between cursor-pointer py-0.5">
                <span className="font-medium text-slate-700">{pick('🚗 ယာဉ်စီမံခန့်ခွဲမှု', '🚗 Vehicle Fleet', lang)}</span>
                <input
                  type="checkbox"
                  checked={powerModules.vehicles}
                  onChange={() => togglePowerModule('vehicles')}
                  className="accent-emerald-600 w-4 h-4 cursor-pointer"
                />
              </label>
              <label className="flex items-center justify-between cursor-pointer py-0.5">
                <span className="font-medium text-slate-700">{pick('🏪 ဆိုင်နှင့် ဈေးနှုန်း', '🏪 Shops & Prices', lang)}</span>
                <input
                  type="checkbox"
                  checked={powerModules.shops}
                  onChange={() => togglePowerModule('shops')}
                  className="accent-emerald-600 w-4 h-4 cursor-pointer"
                />
              </label>
            </div>
          )}

          {optionalItems.length > 0 ? (
            optionalItems.map((item) => {
              const Icon = item.icon;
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
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon className="w-4 h-4 shrink-0" />
                    {!collapsed && <span className="truncate">{item.label}</span>}
                  </span>
                  {!collapsed && ('alertCount' in item && (item.alertCount || 0) > 0) ? (
                    <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                      {item.alertCount}
                    </span>
                  ) : !collapsed && typeof item.count === 'number' ? (
                    <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'}`}>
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
              {pick('စီမံခန့်ခွဲမှု', 'Setup & More', lang)}
            </div>
          )}
          {setupItems.map((item) => {
            const Icon = item.icon;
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
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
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
            title={pick('အကူအညီ', 'Help & Guide', lang)}
          >
            <HelpCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            {!collapsed && <span>{pick('အကူအညီ', 'Help', lang)}</span>}
          </button>
          <button
            type="button"
            onClick={openTutorial}
            className="flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-amber-50 hover:text-amber-900 hover:border-amber-200 text-[11px] font-bold cursor-pointer transition-colors"
            title={pick('စတင်နည်း လေ့ကျင့်ခန်း', 'Interactive Tutorial', lang)}
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            {!collapsed && <span>{pick('လမ်းညွှန်', 'Tour', lang)}</span>}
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
            title={hideBalances ? pick('ငွေပမာဏ ပြမည်', 'Show amounts', lang) : pick('ငွေပမာဏ ဝှက်မည်', 'Privacy hide amounts', lang)}
          >
            {hideBalances ? <EyeOff className="w-3.5 h-3.5 shrink-0" /> : <Eye className="w-3.5 h-3.5 shrink-0" />}
            {!collapsed && <span>{hideBalances ? pick('ဝှက်ထား', 'Hidden', lang) : pick('Privacy', 'Privacy', lang)}</span>}
          </button>
          <button
            type="button"
            onClick={toggleThemeMode}
            className="flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-xl bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 text-[11px] font-bold cursor-pointer transition-colors"
            title={themeMode === 'dark' ? pick('အလင်းပုံစံ', 'Light Mode', lang) : pick('အမှောင်ပုံစံ', 'Dark Mode', lang)}
          >
            {themeMode === 'dark' ? <Sun className="w-3.5 h-3.5 text-amber-500 shrink-0" /> : <Moon className="w-3.5 h-3.5 text-indigo-600 shrink-0" />}
            {!collapsed && <span>{themeMode === 'dark' ? pick('Light', 'Light', lang) : pick('Dark', 'Dark', lang)}</span>}
          </button>
        </div>
      </div>
    </aside>
  );
};
