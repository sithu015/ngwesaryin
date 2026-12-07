import React, { useEffect, useState } from 'react';
import { AlertCircle, Bell, CheckCircle2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import type { Lang } from '../../utils/i18n';
import { pick } from '../../utils/i18nText';
import {
  formatReminderTime,
  useDailyReminderConfig,
} from '../../utils/dailyReminderConfig';
import {
  getNotificationPermissionSafe,
  isIOSNonStandalone,
  isNotificationApiSupported,
  isWebPushSupported,
  showWebNotification,
} from '../../utils/webNotifications';
import {
  disableWebPushSubscription,
  enableOrSyncWebPushSubscription,
  fetchVapidConfigStatus,
  getCurrentPushSubscription,
  sendServerTestWebPush,
  syncExistingPushScheduleIfSubscribed,
} from '../../lib/pushSubscriptionService';

interface NotificationSettingsCardProps {
  lang: Lang;
  isActive?: boolean;
}

/**
 * Shared Daily Reminder & Closed-App Web Push configuration panel.
 */
export const NotificationSettingsCard: React.FC<NotificationSettingsCardProps> = ({
  lang,
  isActive = true,
}) => {
  const { user, isGuest } = useAuth();
  const [reminderCfg, updateReminderCfg] = useDailyReminderConfig();
  const [pushConfigured, setPushConfigured] = useState(false);
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [reminderFeedback, setReminderFeedback] = useState<{
    kind: 'ok' | 'err' | 'info';
    text: string;
  } | null>(null);

  const notifApiSupported = isNotificationApiSupported();
  const iosNonStandalone = isIOSNonStandalone();
  const webPushSupported = isWebPushSupported();
  const notifPerm = getNotificationPermissionSafe();

  useEffect(() => {
    if (!isActive) return;
    setReminderFeedback(null);
    fetchVapidConfigStatus()
      .then((st) => setPushConfigured(st.configured))
      .catch(() => {});
    getCurrentPushSubscription()
      .then((sub) => setPushSubscribed(Boolean(sub)))
      .catch(() => {});
  }, [isActive, isGuest, user?.uid]);

  return (
    <div className="space-y-3">
      {/* 1. Daily Reminder Enable + Custom Time + Skip-if-logged */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="font-semibold text-sm text-slate-900 flex items-center gap-1.5">
            <Bell className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{pick('နေ့စဉ် စာရင်းသွင်း သတိပေးချက်', 'Daily Entry Reminder', lang)}</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 leading-snug">
            {lang === 'my'
              ? `နေ့စဉ် ${formatReminderTime(reminderCfg.hour, reminderCfg.minute)} နာရီတွင် စာရင်းသွင်းရန် သတိပေးမည်`
              : `Daily reminder at ${formatReminderTime(reminderCfg.hour, reminderCfg.minute)} to record your transactions`}
          </div>
        </div>
        <button
          id="toggle-daily-reminder"
          type="button"
          role="switch"
          aria-checked={reminderCfg.enabled}
          onClick={() => {
            const nextEnabled = !reminderCfg.enabled;
            updateReminderCfg({ enabled: nextEnabled });
            syncExistingPushScheduleIfSubscribed(lang, {
              ...reminderCfg,
              enabled: nextEnabled,
            }).catch(() => {});
          }}
          className={`relative w-11 h-6 rounded-full transition-colors cursor-pointer shrink-0 ${
            reminderCfg.enabled ? 'bg-emerald-600' : 'bg-slate-300'
          }`}
        >
          <span
            className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all ${
              reminderCfg.enabled ? 'left-[22px]' : 'left-0.5'
            }`}
          />
        </button>
      </div>

      {reminderCfg.enabled && (
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200/70">
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
            <span>{pick('သတိပေးမည့် အချိန်', 'Reminder time', lang)}</span>
            <input
              id="input-daily-reminder-time"
              type="time"
              value={formatReminderTime(reminderCfg.hour, reminderCfg.minute)}
              onChange={(e) => {
                const parts = e.target.value.split(':');
                if (parts.length !== 2) return;
                const h = Number(parts[0]);
                const m = Number(parts[1]);
                if (!Number.isFinite(h) || !Number.isFinite(m)) return;
                updateReminderCfg({ hour: h, minute: m });
                syncExistingPushScheduleIfSubscribed(lang, {
                  ...reminderCfg,
                  hour: h,
                  minute: m,
                }).catch(() => {});
              }}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-800"
            />
          </label>

          <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              id="chk-skip-if-logged"
              type="checkbox"
              checked={reminderCfg.skipIfLoggedToday}
              onChange={(e) => {
                const skip = e.target.checked;
                updateReminderCfg({ skipIfLoggedToday: skip });
                syncExistingPushScheduleIfSubscribed(lang, {
                  ...reminderCfg,
                  skipIfLoggedToday: skip,
                }).catch(() => {});
              }}
              className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
            />
            <span>
              {pick('ဒီနေ့ စာရင်းသွင်းပြီးလျှင် ကျော်မည်', 'Skip if already logged today', lang)}
            </span>
          </label>
        </div>
      )}

      {/* 2. OS Permission + Safe Test Notification */}
      <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-200/70">
        <div className="min-w-0 flex-1">
          <div className="text-xs font-bold text-slate-800">
            {pick('စက်တွင်း Notification ခွင့်ပြုချက်', 'Device Notification Permission', lang)}
          </div>
          <div className="mt-1">
            {!notifApiSupported && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                {iosNonStandalone
                  ? pick('iOS: Add to Home Screen အရင်လုပ်ပါ', 'iOS: Add to Home Screen first', lang)
                  : pick('Browser မထောက်ပံ့ပါ', 'Not supported', lang)}
              </span>
            )}
            {notifPerm === 'granted' && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                <CheckCircle2 className="w-3 h-3" />
                {pick('ဖွင့်ပြီး', 'Enabled', lang)}
              </span>
            )}
            {notifPerm === 'denied' && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-200">
                <AlertCircle className="w-3 h-3" />
                {pick('ပိတ်ထား (Browser Settings)', 'Blocked (Browser Settings)', lang)}
              </span>
            )}
            {notifPerm === 'default' && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                {pick('မဖွင့်ရသေး', 'Not enabled', lang)}
              </span>
            )}
          </div>
        </div>
        {notifApiSupported && (
          <button
            type="button"
            onClick={async () => {
              setReminderFeedback(null);
              if (notifPerm === 'granted') {
                window.dispatchEvent(new Event('ngwe:request-notification'));
                const r = await showWebNotification(
                  pick('ငွေစာရင်း — စမ်းသပ်သတိပေးချက်', 'NgweSarYin — Test Reminder', lang),
                  {
                    body:
                      lang === 'my'
                        ? `နေ့စဉ် ${formatReminderTime(reminderCfg.hour, reminderCfg.minute)} တွင် သတိပေးပါမည်။`
                        : `Scheduled daily at ${formatReminderTime(reminderCfg.hour, reminderCfg.minute)}.`,
                    tag: `ngwe-account-test-${Date.now()}`,
                  },
                );
                setReminderFeedback(
                  r.shown
                    ? { kind: 'ok', text: pick('✅ စမ်းသပ်သတိပေးချက် ပို့ပြီးပါပြီ။', '✅ Test notification sent.', lang) }
                    : { kind: 'err', text: lang === 'my' ? `⚠️ မပို့နိုင်ပါ (${r.reason || 'blocked'})` : `⚠️ Failed (${r.reason || 'blocked'})` },
                );
              } else {
                window.dispatchEvent(new Event('ngwe:request-notification'));
              }
            }}
            className={`min-h-10 px-3 py-2 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer active:scale-95 ${
              notifPerm === 'granted'
                ? 'bg-slate-200 text-slate-700 hover:bg-slate-300'
                : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs'
            }`}
          >
            {notifPerm === 'granted' ? pick('စမ်းသပ်မည်', 'Send Test', lang) : pick('ဖွင့်မည်', 'Enable', lang)}
          </button>
        )}
      </div>

      {/* 3. True Closed-App Web Push (P2) */}
      {webPushSupported && pushConfigured && user && !isGuest && (
        <div className="pt-2 border-t border-slate-200/70 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="text-xs font-bold text-slate-800">
              {pick('App ပိတ်ထားချိန် Background Push', 'Closed-App Background Push', lang)}
            </div>
            <div className="text-[10px] text-slate-500">
              {pushSubscribed
                ? pick('🟢 ဤစက်ကို Background Push ချိတ်ဆက်ထားပြီးပါပြီ', '🟢 Subscribed on this device', lang)
                : pick('App ပိတ်ထားချိန်တွင်ပါ ညစဉ် Reminder နှင့် အရေးကြီး Alert ရယူရန်', 'Receive reminders & alerts even when app is closed', lang)}
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {pushSubscribed && (
              <button
                type="button"
                disabled={pushBusy}
                onClick={async () => {
                  setPushBusy(true);
                  const res = await sendServerTestWebPush(lang);
                  setPushBusy(false);
                  setReminderFeedback(
                    res.ok
                      ? { kind: 'ok', text: pick('✅ Server Background Push စမ်းသပ်မှု အောင်မြင်ပါသည်။', '✅ Server Background Push sent!', lang) }
                      : { kind: 'err', text: lang === 'my' ? `⚠️ Server Push မအောင်မြင်ပါ (${res.error || 'error'})` : `⚠️ Server Push failed (${res.error || 'error'})` },
                  );
                }}
                className="px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-emerald-100 text-emerald-800 hover:bg-emerald-200 cursor-pointer disabled:opacity-50"
              >
                {pick('Push စမ်းမည်', 'Test Push', lang)}
              </button>
            )}
            <button
              type="button"
              disabled={pushBusy}
              onClick={async () => {
                setPushBusy(true);
                setReminderFeedback(null);
                try {
                  if (pushSubscribed) {
                    await disableWebPushSubscription();
                    setPushSubscribed(false);
                    setReminderFeedback({ kind: 'info', text: pick('Background Push ပိတ်ပြီးပါပြီ။', 'Background Push disabled.', lang) });
                  } else {
                    if (getNotificationPermissionSafe() !== 'granted') {
                      const perm = await Notification.requestPermission();
                      if (perm !== 'granted') return;
                    }
                    const res = await enableOrSyncWebPushSubscription({ lang, reminderConfig: reminderCfg });
                    setPushSubscribed(res.subscribed);
                    setReminderFeedback(
                      res.ok
                        ? { kind: 'ok', text: pick('✅ Background Push ဖွင့်ပြီးပါပြီ။', '✅ Background Push enabled!', lang) }
                        : { kind: 'err', text: lang === 'my' ? `⚠️ မအောင်မြင်ပါ (${res.error || 'error'})` : `⚠️ Failed (${res.error || 'error'})` },
                    );
                  }
                } finally {
                  setPushBusy(false);
                }
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50 ${
                pushSubscribed
                  ? 'bg-white border border-slate-300 text-slate-700 hover:bg-slate-100'
                  : 'bg-emerald-600 text-white hover:bg-emerald-700'
              }`}
            >
              {pushBusy ? '...' : pushSubscribed ? pick('ပိတ်မည်', 'Disable', lang) : pick('ဖွင့်မည်', 'Enable', lang)}
            </button>
          </div>
        </div>
      )}

      {iosNonStandalone && (
        <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-2 leading-snug">
          {pick(
            '📱 iPhone/iPad Safari တွင် Lock Screen Notification များ ရရှိရန် Safari အောက်ခြေ Share ခလုတ် → "Add to Home Screen" ပြုလုပ်ပြီး Home Screen App မှ ဖွင့်ပါ။',
            '📱 On iPhone/iPad Safari, tap Share → "Add to Home Screen" and open the Home Screen app to enable OS & closed-app push notifications.',
            lang,
          )}
        </p>
      )}

      {reminderFeedback && (
        <p
          className={`text-[11px] font-medium px-2.5 py-1.5 rounded-lg border ${
            reminderFeedback.kind === 'ok'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : reminderFeedback.kind === 'err'
              ? 'bg-rose-50 text-rose-800 border-rose-200'
              : 'bg-sky-50 text-sky-800 border-sky-200'
          }`}
        >
          {reminderFeedback.text}
        </p>
      )}
    </div>
  );
};
