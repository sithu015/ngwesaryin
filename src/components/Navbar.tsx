import React, { useState, useRef, useEffect } from 'react';
import { Crown, ShieldCheck, Search, Cloud, User as UserIcon, Lock, Bell, Share2, WifiOff, X, Eye, EyeOff, HelpCircle } from 'lucide-react';
import { PlanType } from '../types';
import { useAuth } from '../context/AuthContext';
import { usePreferences } from '../context/PreferencesContext';
import {
  resolvePremiumExpiryIso,
  getPremiumDaysLeft,
  formatPremiumRemaining,
} from '../utils/premiumExpiry';
import { FortuneLogo, LogoStyle } from './FortuneLogo';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { syncQueue } from '../lib/syncQueue';
import { safeGetItem } from '../utils/storage';
import type { Lang } from '../utils/i18n';
import { pick, pickTpl } from '../utils/i18nText';

interface NavbarProps {
  currentPlan: PlanType;
  // [v7.6.22] Premium expiry for the remaining-days chip beside the
  // VIP badge (App passes userProfile.premiumExpiresAt).
  premiumExpiresAt?: string | null;
  // [v7.5.60 C-N1] Compact one-line plan/usage summary, e.g.
  // "Free · မှတ်တမ်း 82/100 · အကြွေး 3/5" (computed by App).
  usageChip?: string;
  onOpenSearch: () => void;
  onOpenAccountModal: () => void;
  onLockApp: () => void;
  lang: Lang;
  setActiveTab: (tab: string) => void;
  logoStyle?: LogoStyle;
  onSelectLogoStyle?: (style: LogoStyle) => void;
  onOpenNotificationModal?: () => void;
  unreadNotificationCount?: number;
  onOpenAdminPanel?: () => void;
  onOpenShareApp?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  currentPlan,
  premiumExpiresAt,
  usageChip,
  onOpenSearch,
  onOpenAccountModal,
  onLockApp,
  lang,
  setActiveTab,
  logoStyle = 'pixiu',
  onSelectLogoStyle,
  onOpenNotificationModal,
  unreadNotificationCount = 0,
  onOpenAdminPanel,
  onOpenShareApp,
}) => {
  const { user, isGuest, isSyncing, isAdmin } = useAuth();
  const { hideBalances, toggleHideBalances, openHelp } = usePreferences();
  const { isInstalled, isStandalone } = usePWAInstall();
  const [showLogoPicker, setShowLogoPicker] = useState(false);
  const logoPickerRef = useRef<HTMLDivElement>(null);
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const [isQueueProcessing, setIsQueueProcessing] = useState(false);

  // Subscribe to background queue operations to detect active background auto-syncs
  useEffect(() => {
    return syncQueue.subscribe((_items, processing) => {
      setIsQueueProcessing(processing);
    });
  }, []);

  const isAutoSyncing = isSyncing || isQueueProcessing;

  // [v7.6.22] Remaining-days chip beside the VIP badge — same rule as
  // AccountModal (see utils/premiumExpiry.ts). Display-only; null
  // renders nothing.
  const premiumRemainingText =
    currentPlan === 'premium'
      ? formatPremiumRemaining(
          getPremiumDaysLeft(
            resolvePremiumExpiryIso(
              premiumExpiresAt,
              safeGetItem('ngwe_premium_expires_at'),
            ),
          ),
          lang,
        )
      : null;

  const handleLogoTap = () => {
    // [v7.5.60 S13] A tap goes home (Dashboard) — the old behaviour
    // opened the logo picker, which nobody expects from a logo. The
    // picker now opens on a long-press (600ms) instead.
    if (longPressFiredRef.current) {
      longPressFiredRef.current = false;
      return;
    }
    setShowLogoPicker(false);
    setActiveTab('dashboard');
  };

  // Long-press (600ms) opens the logo picker; a normal tap navigates home.
  const longPressTimerRef = useRef<number | null>(null);
  const longPressFiredRef = useRef(false);
  const handleLogoPointerDown = () => {
    longPressFiredRef.current = false;
    longPressTimerRef.current = window.setTimeout(() => {
      longPressFiredRef.current = true;
      setShowLogoPicker(true);
    }, 600);
  };
  const cancelLogoLongPress = () => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  // [v7.5.60 N3] Windows shows Ctrl+K (⌘K is Mac-only).
  const isWindows = typeof navigator !== 'undefined' && /Win/i.test(navigator.platform || navigator.userAgent || '');

  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (logoPickerRef.current && !logoPickerRef.current.contains(e.target as Node)) {
        setShowLogoPicker(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <header className="sticky top-0 z-50 bg-white/95 backdrop-blur-md border-b border-slate-200/80 shadow-xs">
      <div className="max-w-7xl mx-auto px-2 sm:px-4 lg:px-8">
        <div className="flex items-center justify-between h-14 sm:h-18 gap-1.5 sm:gap-2">
          {/* Left: Logo & Brand */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 flex-1 overflow-hidden">
            {/* [v7.5.84] Top Menu button removed — the bottom-nav "မီနူး"
                button is the single entry point to the sidebar. */}
            {/* Fortune Logo with Quick Auspicious Switcher */}
            <div className="relative shrink-0" ref={logoPickerRef}>
              <button
                type="button"
                onClick={handleLogoTap}
                onPointerDown={handleLogoPointerDown}
                onPointerUp={cancelLogoLongPress}
                onPointerLeave={cancelLogoLongPress}
                onContextMenu={(e) => e.preventDefault()}
                className="group relative flex items-center cursor-pointer transition-transform active:scale-95 focus:outline-none"
                title={
                  pick('ပင်မ စာမျက်နှာ ပြန်ရန် နှိပ်ပါ · Logo ပုံစံပြောင်းရန် ကြာကြာ ဖိပါ', 'Tap to go home · Long-press to change the logo style', lang)
                }
              >
                <FortuneLogo size="sm" style={logoStyle} animate />
              </button>

              {/* Auspicious Emblem Dropdown Picker */}
              {showLogoPicker && (
                <div className="absolute left-0 top-12 z-50 w-64 p-2 bg-white rounded-2xl border border-amber-200 shadow-2xl animate-fadeIn">
                  <div className="px-2 py-1.5 border-b border-amber-100 flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                      <span>✨</span>
                      <span>{pick('လာဘ်ရွှင်စေသော Logo ရွေးပါ', 'Select Lucky Logo', lang)}</span>
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="text-[10px] text-amber-700 font-semibold px-1.5 py-0.5 bg-amber-50 rounded">
                        Fortune
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowLogoPicker(false)}
                        className="min-w-8 min-h-8 w-8 h-8 rounded-full hover:bg-slate-100 text-slate-500 flex items-center justify-center cursor-pointer"
                        title={pick('ပိတ်မည်', 'Close', lang)}
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </span>
                  </div>

                  <div className="space-y-1 mt-1.5">
                    {/* Option 1: Golden Money Bag */}
                    <button
                      type="button"
                      onClick={() => {
                        if (onSelectLogoStyle) onSelectLogoStyle('money_bag');
                        setShowLogoPicker(false);
                      }}
                      className={`w-full p-2 rounded-xl flex items-center gap-2.5 transition-colors text-left cursor-pointer ${
                        logoStyle === 'money_bag'
                          ? 'bg-amber-50/80 border border-amber-300 text-amber-950 font-semibold'
                          : 'hover:bg-slate-50 text-slate-700'
                      }`}
                    >
                      <FortuneLogo size="sm" style="money_bag" />
                      <div className="flex-1">
                        <div className="text-xs font-semibold">
                          {pick('💰 ရွှေငွေထုပ်', '💰 Fortune Bag', lang)}
                        </div>
                        <div className="text-[10px] text-slate-500 font-normal">
                          {pick('စီးပွားတိုးတက် ငွေဝင်ကြမ်းစေခြင်း', 'Abundant Wealth & Savings', lang)}
                        </div>
                      </div>
                      {logoStyle === 'money_bag' && (
                        <span className="text-xs text-amber-600 font-bold">✓</span>
                      )}
                    </button>

                    {/* Option 2: Chinese Gold Ingot */}
                    <button
                      type="button"
                      onClick={() => {
                        if (onSelectLogoStyle) onSelectLogoStyle('gold_ingot');
                        setShowLogoPicker(false);
                      }}
                      className={`w-full p-2 rounded-xl flex items-center gap-2.5 transition-colors text-left cursor-pointer ${
                        logoStyle === 'gold_ingot'
                          ? 'bg-amber-50/80 border border-amber-300 text-amber-950 font-semibold'
                          : 'hover:bg-slate-50 text-slate-700'
                      }`}
                    >
                      <FortuneLogo size="sm" style="gold_ingot" />
                      <div className="flex-1">
                        <div className="text-xs font-semibold">
                          {pick('🪙 တရုတ်ရွှေတုံး (Yuanbao)', '🪙 Gold Ingot (Yuanbao)', lang)}
                        </div>
                        <div className="text-[10px] text-slate-500 font-normal">
                          {pick('ရွှေငွေရတနာ စည်းစိမ်တိုးပွားခြင်း', 'Prosperity & Pure Fortune', lang)}
                        </div>
                      </div>
                      {logoStyle === 'gold_ingot' && (
                        <span className="text-xs text-amber-600 font-bold">✓</span>
                      )}
                    </button>

                    {/* Option 3: Pixiu */}
                    <button
                      type="button"
                      onClick={() => {
                        if (onSelectLogoStyle) onSelectLogoStyle('pixiu');
                        setShowLogoPicker(false);
                      }}
                      className={`w-full p-2 rounded-xl flex items-center gap-2.5 transition-colors text-left cursor-pointer ${
                        logoStyle === 'pixiu'
                          ? 'bg-amber-50/80 border border-amber-300 text-amber-950 font-semibold'
                          : 'hover:bg-slate-50 text-slate-700'
                      }`}
                    >
                      <FortuneLogo size="sm" style="pixiu" />
                      <div className="flex-1">
                        <div className="text-xs font-semibold">
                          {pick('🦁 ဖီချူး (Pixiu)', '🦁 Auspicious Pixiu', lang)}
                        </div>
                        <div className="text-[10px] text-slate-500 font-normal">
                          {pick('ငွေဝင်မထွက် လာဘ်စုပ်အဆောင်', 'Attracts & Locks Wealth', lang)}
                        </div>
                      </div>
                      {logoStyle === 'pixiu' && (
                        <span className="text-xs text-amber-600 font-bold">✓</span>
                      )}
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="min-w-0 flex-1 flex items-center gap-1 sm:gap-2 overflow-hidden">
              <span
                className="hidden min-[400px]:inline font-extrabold text-xs sm:text-lg text-slate-900 tracking-tight whitespace-nowrap truncate cursor-pointer"
                onClick={() => setActiveTab('dashboard')}
                title={pick('ပင်မ စာမျက်နှာ ပြန်ရန်', 'Go to Dashboard', lang)}
              >
                {pick('ငွေစာရင်း', 'NgweSarYin', lang)}
              </span>
              {/* [v7.5.60 N1] The offline state was tracked but never shown
                  here (only the Sidebar badge showed it). */}
              {isOffline && (
                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-rose-50 text-rose-700 border border-rose-200 whitespace-nowrap shrink-0">
                  <WifiOff className="w-2.5 h-2.5" />
                  Offline
                </span>
              )}
              {/* [v7.5.60 F-N46 + N8] Guests get a "Guest" badge (was "Free");
                  the plan badge is no longer hidden on phones. */}
              {isGuest ? (
                <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[9px] font-medium bg-amber-50 text-amber-800 border border-amber-300 whitespace-nowrap shrink-0">
                  {pick('ဧည့်သည်', 'Guest', lang)}
                </span>
              ) : currentPlan === 'premium' ? (
                <>
                  <span className="inline-flex items-center gap-0.5 px-1 sm:px-1.5 py-0.5 rounded-full text-[9px] sm:text-[10px] font-bold bg-amber-50 text-amber-900 border border-amber-300/80 whitespace-nowrap shrink-0 shadow-2xs">
                    <Crown className="w-2.5 h-2.5 text-amber-600 fill-amber-500 shrink-0" />
                    <span>VIP</span>
                  </span>
                  {/* [v7.6.22] Remaining-days chip beside the VIP badge —
                      display-only, same rule as the AccountModal chip.
                      [v7.6.44] Part F: hidden below 380px. At 360px the
                      Myanmar chip (တစ်သက်တာ, 64px) overlapped the
                      notification button by 7px — both header sides
                      are shrink-0, so the row overlapped instead of
                      compressing. The measured overlap ends at 367px;
                      379px keeps a 12px margin for device font
                      variance and longer "N ရက်ကျန်" texts. At 390px
                      this class changes nothing (23px clearance, pill
                      still shown); the same info stays one tap away
                      in the Account screen. */}
                  {premiumRemainingText && (
                    <span
                      title={premiumRemainingText}
                      className="max-[379px]:hidden inline-flex items-center px-1.5 py-0.5 rounded-full text-[9px] sm:text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200 whitespace-nowrap shrink-0"
                    >
                      {premiumRemainingText}
                    </span>
                  )}
                </>
              ) : !usageChip ? (
                <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[9px] font-medium bg-slate-100 text-slate-600 border border-slate-200 whitespace-nowrap shrink-0">
                  Free
                </span>
              ) : (
                <span className="lg:hidden inline-flex items-center px-1.5 py-0.5 rounded-full text-[9px] font-medium bg-slate-100 text-slate-600 border border-slate-200 whitespace-nowrap shrink-0">
                  Free
                </span>
              )}
              {/* [v7.5.60 C-N1] Compact plan/usage chip — the big PlanBanner
                  stays removed; this one line is the one-place summary.
                  Hidden on phones (Navbar is crowded there). */}
              {usageChip && (
                <span
                  className="hidden lg:inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200 whitespace-nowrap shrink-0"
                  title={usageChip}
                >
                  {usageChip}
                </span>
              )}
            </div>
          </div>

          {/* Right Action buttons - Clean, spacious & responsive */}
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            {/* 0. Admin Control Center Button (Only visible to verified Admins on sm+) */}
            {isAdmin && onOpenAdminPanel && (
              <button
                id="navbar-admin-btn"
                type="button"
                onClick={onOpenAdminPanel}
                className="hidden sm:flex min-h-11 p-1.5 sm:px-2.5 sm:py-1.5 text-xs font-bold rounded-lg border transition-all cursor-pointer active:scale-95 items-center justify-center gap-1.5 shrink-0 shadow-2xs bg-purple-100 hover:bg-purple-200 text-purple-900 border-purple-300"
                title={pick('Admin Control Center (စီမံခန့်ခွဲမှု)', 'Admin Control Center', lang)}
              >
                <ShieldCheck className="w-3.5 h-3.5 text-purple-700 shrink-0" />
                <span className="hidden lg:inline font-bold">Admin</span>
              </button>
            )}

            {/* 1. Notification Bell Button (Always visible on mobile & desktop) */}
            {onOpenNotificationModal && (
              <button
                id="navbar-notification-btn"
                type="button"
                onClick={onOpenNotificationModal}
                className="relative min-h-11 min-w-11 p-1.5 sm:px-2.5 sm:py-1.5 text-xs font-bold rounded-xl text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-300 transition-all cursor-pointer active:scale-95 flex items-center justify-center gap-1.5 shrink-0 shadow-2xs"
                title={pick('အသိပေးချက်များ', 'Notifications & Alerts', lang)}
              >
                <Bell className="w-4 h-4 text-amber-700 shrink-0" />
                <span className="hidden xl:inline">
                  {pick('အသိပေးချက်', 'Alerts', lang)}
                </span>
                {unreadNotificationCount > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-4 px-1 flex items-center justify-center rounded-full bg-rose-500 text-[10px] font-black text-white shadow-xs animate-pulse border border-white">
                    {unreadNotificationCount > 9 ? '9+' : unreadNotificationCount}
                  </span>
                )}
              </button>
            )}

            {/* 1.5. Share App Button (Desktop — remains in NavRail/Sidebar on tablet & phones) */}
            {onOpenShareApp && (
              <button
                id="navbar-share-btn"
                type="button"
                onClick={onOpenShareApp}
                className="hidden lg:flex min-h-11 min-w-11 p-1.5 sm:px-2.5 sm:py-1.5 text-xs font-medium rounded-xl text-emerald-700 hover:text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 transition-all cursor-pointer active:scale-95 items-center justify-center gap-1.5 shrink-0"
                title={pick('အက်ပ် မျှဝေရန်', 'Share App', lang)}
              >
                <Share2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span className="hidden lg:inline font-bold">
                  {pick('မျှဝေရန်', 'Share', lang)}
                </span>
              </button>
            )}

            {/* 1.6. 1-Tap Global Privacy Eye */}
            <button
              id="navbar-privacy-btn"
              type="button"
              onClick={toggleHideBalances}
              className={`min-h-10 min-w-10 sm:min-h-11 sm:min-w-11 p-1.5 sm:px-2.5 sm:py-1.5 text-xs font-semibold rounded-xl border transition-all cursor-pointer active:scale-95 flex items-center justify-center gap-1.5 shrink-0 ${
                hideBalances
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-slate-100 hover:bg-slate-200/80 text-slate-600 hover:text-slate-900 border-slate-200/80'
              }`}
              aria-label={hideBalances ? pick('ငွေပမာဏ ပြမည်', 'Show all amounts', lang) : pick('ငွေပမာဏ ဝှက်မည်', 'Hide all amounts', lang)}
              title={hideBalances ? pick('ငွေပမာဏ ပြမည်', 'Show all amounts', lang) : pick('ငွေပမာဏ ဝှက်မည်', 'Hide all amounts', lang)}
            >
              {hideBalances ? <EyeOff className="w-4 h-4 shrink-0" /> : <Eye className="w-4 h-4 shrink-0" />}
              <span className="hidden xl:inline font-bold">
                {hideBalances ? pick('ဝှက်ထား', 'Hidden', lang) : pick('ကာကွယ်', 'Hide', lang)}
              </span>
            </button>

            {/* 1.7. Contextual Help Trigger */}
            <button
              id="navbar-help-btn"
              type="button"
              onClick={() => openHelp()}
              className="min-h-10 min-w-10 sm:min-h-11 sm:min-w-11 p-1.5 sm:px-2.5 sm:py-1.5 text-xs font-bold rounded-xl text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 transition-all cursor-pointer active:scale-95 flex items-center justify-center gap-1.5 shrink-0"
              aria-label={pick('အကူအညီ', 'Help & Guide', lang)}
              title={pick('ဒီစာမျက်နှာ အသုံးပြုပုံ အကူအညီ', 'Help for this screen', lang)}
            >
              <HelpCircle className="w-4 h-4 text-emerald-700 shrink-0" />
              <span className="hidden xl:inline">
                {pick('အကူအညီ', 'Help', lang)}
              </span>
            </button>

            {/* 2. Quick Search Trigger (Always visible) */}
            <button
              id="navbar-search-btn"
              onClick={onOpenSearch}
              className="min-h-11 min-w-11 p-1.5 sm:px-2.5 sm:py-1.5 text-xs font-medium rounded-xl text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200/80 border border-slate-200/80 transition-all cursor-pointer active:scale-95 flex items-center justify-center gap-1.5 shrink-0"
              title={pickTpl('မှတ်တမ်းများ ရှာဖွေရန် ({0})', 'Search records, debts, notes ({0})', lang, isWindows ? 'Ctrl+K' : '⌘K')}
            >
              <Search className="w-4 h-4 text-slate-600 shrink-0" />
              <span className="hidden lg:inline">
                {pick('ရှာဖွေရန်', 'Search', lang)}
              </span>
              <kbd className="hidden xl:inline-block px-1.5 py-0.2 text-[10px] font-mono text-slate-500 bg-white border border-slate-200 rounded">
                {isWindows ? 'Ctrl+K' : '⌘K'}
              </kbd>
            </button>

            {/* 5. Cloud Sync & Account / Avatar Button (Always visible) */}
            <button
              id="navbar-account-btn"
              onClick={onOpenAccountModal}
              className={`min-h-11 flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer active:scale-95 border shrink-0 ${
                user
                  ? isAutoSyncing
                    ? 'bg-sky-50/90 text-slate-800 border-sky-200 hover:bg-sky-100 shadow-2xs'
                    : 'bg-slate-50 text-slate-800 border-slate-200 hover:bg-slate-100 shadow-2xs'
                  : 'bg-amber-50/80 text-amber-900 border-amber-200 hover:bg-amber-100/80 shadow-2xs'
              }`}
              title={
                lang === 'my'
                  ? user
                    ? isAutoSyncing
                      ? `အကောင့်: ${user.displayName || user.email} (နောက်ခံမှ အလိုအလျောက် Sync နေပါသည်...)`
                      : `အကောင့်: ${user.displayName || user.email} (Cloud Sync ပြုလုပ်ထားသည်)`
                    : 'ဧည့်သည်စနစ် (စက်တွင်း၌ သိမ်းဆည်းထားသည်။ Cloud သို့ ချိတ်ဆက်ရန် နှိပ်ပါ)'
                  : user
                  ? isAutoSyncing
                    ? `Account: ${user.displayName || user.email} (Background syncing...)`
                    : `Account: ${user.displayName || user.email} (Cloud Synced)`
                  : 'Guest Mode (Data saved locally. Tap to connect cloud)'
              }
            >
              {user ? (
                <>
                  {user.photoURL ? (
                    <img
                      src={user.photoURL}
                      alt="avatar"
                      className="w-5 h-5 rounded-full border border-slate-300 object-cover shrink-0"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div className="w-5 h-5 rounded-full bg-slate-800 text-white text-[9px] flex items-center justify-center font-bold shrink-0">
                      {user.displayName ? user.displayName[0].toUpperCase() : 'U'}
                    </div>
                  )}
                  <span className="hidden xl:inline truncate max-w-[85px]">
                    {user.displayName?.split(' ')[0] || user.email?.split('@')[0] || 'User'}
                  </span>

                  {/* Subtle Sync Progress Indicator: Active only during background auto-syncs */}
                  <span className="inline-flex items-center gap-1 shrink-0">
                    <span className="relative flex items-center justify-center w-4 h-4">
                      <Cloud
                        className={`w-3.5 h-3.5 transition-all duration-300 ${
                          isAutoSyncing
                            ? 'text-sky-500 scale-105 drop-shadow-[0_0_4px_rgba(14,165,233,0.5)]'
                            : 'text-emerald-600'
                        }`}
                      />
                      {/* Subtle spinning arc ring around the cloud icon */}
                      {isAutoSyncing && (
                        <svg
                          className="absolute -inset-0.75 w-5.5 h-5.5 animate-spin text-sky-500 pointer-events-none"
                          viewBox="0 0 24 24"
                          fill="none"
                        >
                          <circle
                            className="opacity-20"
                            cx="12"
                            cy="12"
                            r="10"
                            stroke="currentColor"
                            strokeWidth="2.5"
                          />
                          <path
                            className="opacity-95"
                            fill="currentColor"
                            d="M4 12a8 8 0 018-8v2.5a5.5 5.5 0 00-5.5 5.5H4z"
                          />
                        </svg>
                      )}
                    </span>

                    {/* Subtle pulse indicator dot and mini label next to cloud icon */}
                    {isAutoSyncing && (
                      <span className="flex items-center gap-1 animate-fadeIn">
                        <span className="relative flex h-1.5 w-1.5">
                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-sky-400 opacity-75"></span>
                          <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-sky-500"></span>
                        </span>
                        <span className="hidden xl:inline text-[9px] font-extrabold uppercase tracking-wider text-sky-600 animate-pulse">
                          {pick('ချိတ်ဆက်နေ...', 'Syncing', lang)}
                        </span>
                      </span>
                    )}
                  </span>
                </>
              ) : (
                <>
                  <UserIcon className="w-4 h-4 text-amber-700 shrink-0" />
                  <span className="hidden sm:inline font-medium">
                    {pick('ဧည့်သည်စနစ်', 'Guest', lang)}
                  </span>
                </>
              )}
            </button>

            {/* Quick App Lock Button (Desktop / Tablet only) */}
            <button
              id="navbar-lock-btn"
              type="button"
              onClick={onLockApp}
              className="hidden md:flex min-h-11 min-w-11 p-1.5 sm:p-2 rounded-xl text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200/80 border border-slate-200/80 transition-all cursor-pointer active:scale-95 items-center justify-center gap-1 shadow-2xs shrink-0"
              title={pick('အက်ပ်ကို လော့ခ်ချမည် (Lock App with PIN)', 'Lock App with PIN', lang)}
            >
              <Lock className="w-3.5 h-3.5 text-slate-700" />
              <span className="hidden xl:inline text-xs font-semibold text-slate-700">
                {pick('လော့ခ်ချမည်', 'Lock', lang)}
              </span>
            </button>


          </div>
        </div>
      </div>
    </header>
  );
};
