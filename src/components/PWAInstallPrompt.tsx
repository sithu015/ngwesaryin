import React, { useState, useEffect } from 'react';
import { safeGetItem, safeSetItem } from '../utils/storage';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { Download, Smartphone, Apple, X, ShieldCheck, Zap } from 'lucide-react';
import { t, type Lang } from '../utils/i18n';
import { pick } from '../utils/i18nText';

interface PWAInstallPromptProps {
  lang: Lang;
}

export const PWAInstallPrompt: React.FC<PWAInstallPromptProps> = ({ lang }) => {
  const { isInstallable, isInstalled, isStandalone, isIOS, isAndroid, isWindows, install } =
    usePWAInstall();

  // State to control auto-popup modal
  const [showAutoModal, setShowAutoModal] = useState<boolean>(false);
  // State to control floating bottom banner
  // [v7.5.52] Remember banner dismissal for 7 days. It used to be plain
  // React state, so the banner came back on every fresh launch.
  // [v7.5.55 E22] DEVICE-GLOBAL keys (no 'ngwe_' prefix): storage.ts
  // scopes every ngwe_* key per user, so ngwe_pwa_* dismissals were
  // per-account. These keys deliberately bypass that scoping.
  const PWA_INSTALL_DISMISSED_KEY = 'pwa_install_dismissed_time';
  const PWA_BANNER_DISMISSED_KEY = 'pwa_banner_dismissed_time';
  const readDismissed = (key: string, legacyKey: string): string | null =>
    safeGetItem(key) || safeGetItem(legacyKey);
  const [isBannerDismissed, setIsBannerDismissed] = useState<boolean>(() => {
    const t = readDismissed(PWA_BANNER_DISMISSED_KEY, 'ngwe_pwa_banner_dismissed_time');
    return !!t && Date.now() - Number(t) < 7 * 24 * 60 * 60 * 1000;
  });
  // [v7.5.55 E29] Banner must not flash before the 1.5s modal timer.
  const [modalTimerDone, setModalTimerDone] = useState(false);
  // iOS guide modal state
  const [showIOSModal, setShowIOSModal] = useState<boolean>(false);

  useEffect(() => {
    // If already running as an installed native PWA, do nothing
    if (isInstalled || isStandalone) {
      return;
    }

    // [v7.5.52] Full-screen modal shows only on the very first launch, before
    // the user has ever dismissed it. It used to come back every 24h and pop
    // up 1.5s after load, on top of the entry form.
    const dismissedTime = readDismissed(PWA_INSTALL_DISMISSED_KEY, 'ngwe_pwa_install_dismissed_time');

    if (!dismissedTime) {
      // Show auto modal shortly after loading (1.5s) to allow page to settle
      const timer = setTimeout(() => {
        setModalTimerDone(true);
        setShowAutoModal(true);
      }, 1500);
      return () => clearTimeout(timer);
    }
    // Already dismissed before: no modal timer, banner may show at once.
    setModalTimerDone(true);
  }, [isInstalled, isStandalone]);

  useEffect(() => {
    const handleOpenModal = () => {
      setShowAutoModal(true);
    };
    window.addEventListener('open-pwa-install', handleOpenModal);
    return () => window.removeEventListener('open-pwa-install', handleOpenModal);
  }, []);

  const handleDismiss = () => {
    setShowAutoModal(false);
    setIsBannerDismissed(true);
    safeSetItem(PWA_INSTALL_DISMISSED_KEY, Date.now().toString());
    // [v7.5.52] Dismissing the modal also snoozes the banner, otherwise it
    // pops back on the next launch even though the modal stays away.
    safeSetItem(PWA_BANNER_DISMISSED_KEY, Date.now().toString());
  };

  // [v7.5.52] Banner X: remember the dismissal, otherwise the banner
  // returns on the next launch.
  const handleBannerDismiss = () => {
    setIsBannerDismissed(true);
    safeSetItem(PWA_BANNER_DISMISSED_KEY, Date.now().toString());
  };

  // [v7.5.55 E29] Closing the iOS guide also dismisses the banner
  // (7-day snooze) — otherwise the banner underneath stays until X'd.
  const handleCloseIOSGuide = () => {
    setShowIOSModal(false);
    handleBannerDismiss();
  };

  const handleInstallClick = async () => {
    if (isIOS) {
      setShowAutoModal(false);
      setShowIOSModal(true);
      return;
    }

    if (isInstallable) {
      const outcome = await install();
      if (outcome) {
        setShowAutoModal(false);
      }
    } else {
      // Fallback instructions if browser doesn't support beforeinstallprompt
      if (isAndroid) {
        alert(
          pick('Chrome Browser ၏ အပေါ်ညာဘက် အစက်သုံးစက် (⋮) ကို နှိပ်ပြီး "Install app" သို့မဟုတ် "Add to Home screen" ကို နှိပ်ပါ', 'Tap the three dots (⋮) in Chrome and select "Install app" or "Add to Home screen"', lang)
        );
      } else {
        alert(
          pick('Browser ၏ Address bar ညာဘက်ရှိ Install သင်္ကေတ (သို့မဟုတ် Browser Menu) မှတစ်ဆင့် ကွန်ပျူတာ/ဖုန်းထဲသို့ Install ပြုလုပ်နိုင်ပါသည်', 'Click the install icon in your browser address bar to install this app', lang)
        );
      }
    }
  };

  // If already installed, hide everything
  if (isInstalled || isStandalone) {
    return null;
  }

  return (
    <>
      {/* 1. AUTO POPUP MODAL (App ကို ဖွင့်ဖွင့်ချင်း ပြသပေးမည့် တိုက်ရိုက် Install Prompt Modal) */}
      {showAutoModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-fadeIn">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 relative text-slate-800 animate-scaleUp">
            {/* Close button */}
            <button
              type="button"
              onClick={handleDismiss}
              className="absolute top-4 right-4 p-2 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            {/* App Icon & Header */}
            <div className="flex items-center gap-4 mb-4">
              <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-emerald-600 to-teal-700 p-2 shadow-lg shadow-emerald-600/30 flex items-center justify-center shrink-0 border-2 border-emerald-400/40">
                <img
                  src="/icon.svg"
                  alt="App Icon"
                  className="w-full h-full object-contain drop-shadow"
                />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
                    PWA Fast App
                  </span>
                  <span className="text-[10px] text-slate-400 font-semibold">
                    {isIOS ? 'iOS / iPhone' : isAndroid ? 'Android' : 'Windows / PC'}
                  </span>
                </div>
                <h3 className="text-lg font-black text-slate-900 leading-snug mt-1">
                  {pick('ဖုန်းထဲသို့ Install ပြုလုပ်မည်လား?', 'Install Ngwe Sar Yin App?', lang)}
                </h3>
                <p className="text-xs text-slate-500 font-medium">
                  {pick('ငွေစာရင်း - ဘဏ္ဍာရေး စီမံခန့်ခွဲမှု', 'Income & Debt Manager', lang)}
                </p>
              </div>
            </div>

            {/* Feature Highlights */}
            <div className="bg-slate-50 rounded-2xl p-3.5 space-y-2.5 mb-5 border border-slate-100 text-xs text-slate-600">
              <div className="flex items-center gap-2.5">
                <div className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center shrink-0">
                  <Zap className="w-3 h-3" />
                </div>
                <span>
                  {pick('Play Store / App Store ဒေါင်းလုဒ်စရာမလိုဘဲ တန်း install နိုင်ခြင်း', 'Instant install without waiting for app store downloads', lang)}
                </span>
              </div>
              <div className="flex items-center gap-2.5">
                <div className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center shrink-0">
                  <Smartphone className="w-3 h-3" />
                </div>
                <span>
                  {pick('ဖုန်း Home Screen ပေါ်တွင် Native App ကဲ့သို့ မျက်နှာပြင်အပြည့် အသုံးပြုနိုင်ခြင်း', 'Runs in standalone fullscreen mode right from home screen', lang)}
                </span>
              </div>
              <div className="flex items-center gap-2.5">
                <div className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-3 h-3" />
                </div>
                <span>
                  {pick('ပေါ့ပါးမြန်ဆန်ပြီး Offline (အင်တာနက်ပြတ်တောက်ချိန်) တွင်လည်း ဖွင့်နိုင်ခြင်း', 'Lightweight & instant loading with offline caching', lang)}
                </span>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="space-y-2">
              <button
                type="button"
                onClick={handleInstallClick}
                className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold text-sm shadow-md shadow-emerald-600/30 flex items-center justify-center gap-2 transition-all active:scale-98 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>
                  {isIOS
                    ? pick('📲 iPhone/iPad တွင် သွင်းနည်းကြည့်မည်', 'Install on iPhone / iPad', lang)
                    : pick('📲 ဖုန်းထဲသို့ အခုပဲ Install ပြုလုပ်မည်', 'Install App Now', lang)}
                </span>
              </button>

              <button
                type="button"
                onClick={handleDismiss}
                className="w-full py-2.5 px-4 rounded-xl text-xs font-semibold text-slate-500 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                {pick('နောက်မှ လုပ်မည် (Browser ဖြင့်သာ ဆက်သုံးမည်)', 'Maybe Later', lang)}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 2. FLOATING BOTTOM BAR (If auto modal was closed, persistent easy access banner) */}
      {!showAutoModal && !isBannerDismissed && modalTimerDone && (
        <div className="fixed bottom-20 sm:bottom-6 left-3 right-3 sm:left-auto sm:right-6 sm:max-w-md z-40 animate-slideUp">
          <div className="bg-slate-900 text-white p-3.5 sm:p-4 rounded-2xl shadow-xl border border-slate-700 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-emerald-500 p-1.5 flex items-center justify-center shrink-0">
                <img src="/icon.svg" alt="App" className="w-full h-full object-contain" />
              </div>
              <div className="min-w-0">
                <h4 className="text-xs sm:text-sm font-bold truncate">
                  {pick('ငွေစာရင်း App ကို Install လုပ်မည်', 'Install Ngwe Sar Yin App', lang)}
                </h4>
                <p className="text-[11px] text-slate-300 truncate">
                  {pick('ဖုန်း Home Screen ပေါ်တွင် အမြန်ဖွင့်နိုင်ရန် ထည့်သွင်းပါ', 'Add to home screen for 1-tap fast access', lang)}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleInstallClick}
                className="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold transition-all active:scale-95 cursor-pointer flex items-center gap-1 shadow-sm"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{isIOS ? (pick('သွင်းနည်း', 'How to install', lang)) : t('common.install', lang)}</span>
              </button>
              <button
                type="button"
                onClick={handleBannerDismiss}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
                title="Dismiss"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3. iOS SPECIFIC INSTALL GUIDE MODAL (Apple Safari Add to Home Screen instructions) */}
      {showIOSModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm animate-fadeIn">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 relative text-slate-800">
            <button
              type="button"
              onClick={handleCloseIOSGuide}
              className="absolute top-4 right-4 p-2 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-3 mb-4">
              <div className="w-12 h-12 rounded-2xl bg-slate-900 text-white flex items-center justify-center shrink-0">
                <Apple className="w-6 h-6" />
              </div>
              <div className="min-w-0">
                <h3 className="text-base font-black text-slate-900">
                  {pick('iPhone / iPad တွင် ထည့်သွင်းနည်း', 'Install on iPhone / iPad', lang)}
                </h3>
                <p className="text-xs text-slate-500">
                  {pick('Safari Browser ဖြင့် အောက်ပါ အဆင့် ၃ ဆင့် လုပ်ဆောင်ပါ', 'Follow these 3 simple steps in Safari', lang)}
                </p>
              </div>
            </div>

            <div className="space-y-3.5 my-4 text-xs sm:text-sm">
              <div className="flex items-start gap-3 p-3 rounded-2xl bg-slate-50 border border-slate-100">
                <div className="w-7 h-7 rounded-xl bg-blue-100 text-blue-600 flex items-center justify-center font-bold shrink-0">
                  1
                </div>
                <div>
                  <span className="font-bold text-slate-800 block">
                    {pick('Safari ၏ Share (မျှဝေခြင်း) ခလုတ်ကို နှိပ်ပါ', 'Tap the Share Button', lang)}
                  </span>
                  <span className="text-slate-500 text-xs">
                    {pick('မျက်နှာပြင် အောက်ခြေဘားရှိ မျှဝေသင်္ကေတ (မြှားအပေါ်ထိုးထားသော လေးထောင့်အကွက်) ကို နှိပ်ပါ', 'Tap the Share icon (square with upward arrow) at bottom of Safari', lang)}
                  </span>
                </div>
              </div>

              <div className="flex items-start gap-3 p-3 rounded-2xl bg-slate-50 border border-slate-100">
                <div className="w-7 h-7 rounded-xl bg-emerald-100 text-emerald-600 flex items-center justify-center font-bold shrink-0">
                  2
                </div>
                <div>
                  <span className="font-bold text-slate-800 block">
                    {pick('"Add to Home Screen" (ပင်မမျက်နှာပြင်သို့ ထည့်မည်) ကို ရွေးပါ', 'Tap "Add to Home Screen"', lang)}
                  </span>
                  <span className="text-slate-500 text-xs">
                    {pick('ရွေးချယ်စရာများထဲတွင် အောက်သို့ဆွဲပြီး ပေါင်းလက္ခဏာ (+) ပါသော စာတန်းကို နှိပ်ပါ', 'Scroll down the share sheet and tap Add to Home Screen with the (+) icon', lang)}
                  </span>
                </div>
              </div>

              <div className="flex items-start gap-3 p-3 rounded-2xl bg-slate-50 border border-slate-100">
                <div className="w-7 h-7 rounded-xl bg-purple-100 text-purple-600 flex items-center justify-center font-bold shrink-0">
                  3
                </div>
                <div>
                  <span className="font-bold text-slate-800 block">
                    {pick('ညာဘက်အပေါ်ရှိ "Add" ကို နှိပ်ပါ', 'Tap "Add" on Top-Right', lang)}
                  </span>
                  <span className="text-slate-500 text-xs">
                    {pick('သင့်ဖုန်း Screen ပေါ်တွင် အခြား App များကဲ့သို့ တန်းရောက်သွားပါမည်!', 'The app icon will now appear on your iPhone home screen!', lang)}
                  </span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={handleCloseIOSGuide}
              className="w-full py-3 px-4 rounded-xl bg-slate-900 text-white font-bold text-xs hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {pick('နားလည်ပါပြီ', 'Got it', lang)}
            </button>
          </div>
        </div>
      )}
    </>
  );
};
