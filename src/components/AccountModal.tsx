import React, { useEffect, useState } from 'react';
import { safeGetItem } from '../utils/storage';
import {
  resolvePremiumExpiryIso,
  getPremiumDaysLeft,
  formatPremiumRemaining,
} from '../utils/premiumExpiry';
import { X, Cloud, CheckCircle2, LogOut, Sparkles, Smartphone, Laptop, ArrowUpCircle, ArrowDownCircle, FileJson, Download, Upload, Lock, Trash2, Crown, Clock, Calendar, Users, Mail, ShieldCheck, BookOpen, RefreshCw, AlertCircle, History, Eye, EyeOff, Fingerprint, KeyRound, Globe } from 'lucide-react';
import {
  getDefaultPasskeyDeviceLabel,
  isPasskeySupportedOnCurrentHost,
  listUserPasskeys,
  registerPasskeyForUser,
  revokeUserPasskeys,
  type UserPasskeyRecord,
} from '../lib/passkeyService';
import { formatPasskeyActionError, normalizePasskeyClientErrorCode } from '../utils/passkeyError';
import { writeSavedLoginPreference } from '../lib/savedLoginCookie';
import { useAuth } from '../context/AuthContext';
import { resetFirestoreConnection } from '../lib/firebase';
import { PinLockSettings, PlanType } from '../types';
import type { AmountDisplayMode } from '../utils/formatters';
// [v7.5.60 G-M8] Version badge reads the live version, never hardcoded.
import { CURRENT_APP_VERSION } from '../data/versionMeta';
// [v7.5.60 G-M3] Google sign-in errors go through the same mapper as
// the login screen — no raw Firebase codes shown to the user.
import { getAuthErrorDetails, validateEmailAuthInput, VPN_ADVICE_MY, VPN_ADVICE_EN } from '../utils/authErrorMapper';
import { HeadingInfoButton, useHeadingInfo } from './HeadingInfo';
import { friendlySyncErrorMessage } from '../utils/syncErrorMessage';
import { PinSetupModal } from './PinSetupModal';
import { PinLockScreen } from './PinLockScreen';
import { EmailVerificationBanner } from './EmailVerificationBanner';
import { t, getLocaleMeta, type Lang } from '../utils/i18n';
import { pick, pickTpl } from '../utils/i18nText';
import {
  formatReminderTime,
  useDailyReminderConfig,
} from '../utils/dailyReminderConfig';
import {
  getNotificationPermissionSafe,
  isIOSNonStandalone,
  isNotificationApiSupported,
  isWebPushSupported,
  showWebNotification,
} from '../utils/webNotifications';
import {
  disableWebPushSubscription,
  enableOrSyncWebPushSubscription,
  fetchVapidConfigStatus,
  getCurrentPushSubscription,
  sendServerTestWebPush,
  syncExistingPushScheduleIfSubscribed,
} from '../lib/pushSubscriptionService';

interface AccountModalProps {
  isOpen: boolean;
  onClose: () => void;
  lang: Lang;
  onToggleLang?: () => void;
  amountDisplayMode?: AmountDisplayMode;
  onSetAmountDisplayMode?: (mode: AmountDisplayMode) => void;
  onManualSyncUp: () => Promise<void>;
  onManualSyncDown: (overrideWorkspaceId?: string) => Promise<void>;
  onOpenLoginScreen?: () => void;
  onExportJson?: () => void;
  onImportJson?: (e: React.ChangeEvent<HTMLInputElement>) => void;
  pinSettings?: PinLockSettings;
  onUpdatePinSettings?: (settings: PinLockSettings) => void;
  onClearAllData?: () => void;
  onOpenAdminPanel?: () => void;
  plan?: PlanType;
  onOpenPremium?: () => void;
  onOpenPrivacy?: () => void;
  onOpenUserGuide?: () => void;
  onOpenVersionHistory?: () => void;
  onNavigateToWallets?: () => void;
}

export const AccountModal: React.FC<AccountModalProps> = ({
  isOpen,
  onClose,
  lang,
  onToggleLang,
  amountDisplayMode = 'lakh',
  onSetAmountDisplayMode,
  onManualSyncUp,
  onManualSyncDown,
  onOpenLoginScreen,
  onExportJson,
  onImportJson,
  pinSettings,
  onUpdatePinSettings,
  onClearAllData,
  onOpenAdminPanel,
  plan = 'free',
  onOpenPremium,
  onOpenPrivacy,
  onOpenUserGuide,
  onOpenVersionHistory,
  onNavigateToWallets,
}) => {
  const {
    user,
    userProfile,
    isGuest,
    isSyncing,
    lastSyncedAt,
    loginWithGoogle,
    logout,
    syncError,
    isAdmin,
    activeWorkspaceId,
    setActiveWorkspaceId,
    switchWorkspace,
    invitedWorkspaces = [],
    deleteAccount,
    setAccountPassword,
    resetPassword,
  } = useAuth();
  // [v7.6.44] Part E — display-time mapping only: the raw Firebase
  // syncError string is never rendered; null maps to null.
  const syncErrorMessage = friendlySyncErrorMessage(syncError, lang);
  const [syncingAction, setSyncingAction] = useState<string | null>(null);
  // [v7.6.64] Heading explanation behind an info icon.
  const accountSyncInfo = useHeadingInfo();
  const [workspaceInput, setWorkspaceInput] = useState('');
  const [workspaceMsg, setWorkspaceMsg] = useState({ type: '', text: '' });
  const [reconnectingVpn, setReconnectingVpn] = useState(false);
  const [vpnMsg, setVpnMsg] = useState<string | null>(null);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [showVpnHint, setShowVpnHint] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);
  // [v7.5.55 E11] PIN flows no longer use window.prompt(). Enable/change
  // go through PinSetupModal (two-step confirm + weak-PIN rejection);
  // change/disable first verify the CURRENT PIN via PinLockScreen.
  const [isPinSetupOpen, setIsPinSetupOpen] = useState(false);
  const [pinVerifyFor, setPinVerifyFor] = useState<'change' | 'disable' | null>(null);
  // [v7.5.56] Delete-account flow state. Password users type their
  // password into the inline field below (never window.prompt — the
  // password would echo in plain text); Google users are re-authed
  // with a popup inside deleteAccount().
  const [deletePassword, setDeletePassword] = useState('');
  const [showDeletePassword, setShowDeletePassword] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteMsg, setDeleteMsg] = useState({ type: '', text: '' });
  const [blockedSharedWallets, setBlockedSharedWallets] = useState<string[]>([]);
  const [soloSharedWalletsConfirmList, setSoloSharedWalletsConfirmList] = useState<string[]>([]);
  // [v7.6.53] Set-a-password card (Google users link an email/password
  // credential to their EXISTING account). All state lives with the
  // other modal state above the `if (!isOpen)` early return — never
  // place a hook after it (React #310).
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [setPasswordBusy, setSetPasswordBusy] = useState(false);
  const [setPasswordMsg, setSetPasswordMsg] = useState({ type: '', text: '' });
  // Set locally on success so the card flips to the already-set view
  // at once even if the refreshed providerData lags one render.
  const [passwordJustSet, setPasswordJustSet] = useState(false);
  const isPasswordUser = (user?.providerData || []).some((p) => p.providerId === 'password');

  // [phase6] Passkey management state
  const [userPasskeys, setUserPasskeys] = useState<UserPasskeyRecord[]>([]);
  const [passkeysLoading, setPasskeysLoading] = useState(false);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [passkeyDeviceLabel, setPasskeyDeviceLabel] = useState(() => getDefaultPasskeyDeviceLabel());
  const [passkeyMsg, setPasskeyMsg] = useState<{ type: '' | 'success' | 'error'; text: string }>({ type: '', text: '' });
  const passkeySupportedHere = isPasskeySupportedOnCurrentHost();
  const [reminderCfg, updateReminderCfg] = useDailyReminderConfig();
  const [pushConfigured, setPushConfigured] = useState(false);
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [reminderFeedback, setReminderFeedback] = useState<{ kind: 'ok' | 'err' | 'info'; text: string } | null>(null);
  const notifApiSupported = isNotificationApiSupported();
  const iosNonStandalone = isIOSNonStandalone();
  const webPushSupported = isWebPushSupported();
  const notifPerm = getNotificationPermissionSafe();

  useEffect(() => {
    if (!isOpen) return;
    setReminderFeedback(null);
    fetchVapidConfigStatus().then((st) => setPushConfigured(st.configured)).catch(() => {});
    getCurrentPushSubscription().then((sub) => setPushSubscribed(Boolean(sub))).catch(() => {});
  }, [isOpen, isGuest, user?.uid]);

  useEffect(() => {
    if (!isOpen || isGuest || !user?.uid) {
      setUserPasskeys([]);
      return;
    }
    let cancelled = false;
    setPasskeysLoading(true);
    listUserPasskeys(user.uid)
      .then((list) => {
        if (!cancelled) {
          setUserPasskeys(list);
          if (list.length > 0) {
            writeSavedLoginPreference({ hasPasskey: true });
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setPasskeysLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, isGuest, user?.uid]);

  const handleAddPasskey = async () => {
    if (!user) return;
    setPasskeyBusy(true);
    setPasskeyMsg({ type: '', text: '' });
    try {
      const created = await registerPasskeyForUser(user, passkeyDeviceLabel);
      setUserPasskeys((prev) => [created, ...prev.filter((p) => p.credId !== created.credId)]);
      writeSavedLoginPreference({ email: user.email || undefined, hasPasskey: true });
      setPasskeyMsg({
        type: 'success',
        text: lang === 'my'
          ? '✓ Passkey (Face ID / Touch ID) ကို အောင်မြင်စွာ ထည့်သွင်းပြီးပါပြီ။ နောက်တစ်ကြိမ် စကားဝှက်မလိုဘဲ ဝင်နိုင်ပါပြီ။'
          : '✓ Passkey added! You can now sign in with Face ID, Touch ID, or Security Key without a password.',
      });
    } catch (err: any) {
      const code = normalizePasskeyClientErrorCode(err);
      setPasskeyMsg({
        type: 'error',
        text: formatPasskeyActionError(code || err?.message, lang, 'register'),
      });
    } finally {
      setPasskeyBusy(false);
    }
  };

  const handleRemovePasskey = async (credId: string) => {
    if (!user) return;
    if (
      !window.confirm(
        lang === 'my'
          ? 'ဤ Passkey ကို ဖျက်သိမ်းမည်လား? ဤစက်မှ Biometric ဖြင့် ဝင်ရောက်၍ ရတော့မည် မဟုတ်ပါ။'
          : 'Remove this passkey? You will no longer be able to sign in with it on this device.',
      )
    ) {
      return;
    }
    setPasskeyBusy(true);
    setPasskeyMsg({ type: '', text: '' });
    try {
      await revokeUserPasskeys(user, { credId });
      setUserPasskeys((prev) => prev.filter((p) => p.credId !== credId));
      setPasskeyMsg({
        type: 'success',
        text: lang === 'my' ? '✓ Passkey ကို ဖယ်ရှားပြီးပါပြီ။' : '✓ Passkey removed.',
      });
    } catch (err: any) {
      setPasskeyMsg({
        type: 'error',
        text: lang === 'my' ? '⚠️ Passkey ဖယ်ရှား၍ မရပါ။' : `⚠️ Could not remove passkey: ${err?.message || ''}`,
      });
    } finally {
      setPasskeyBusy(false);
    }
  };

  const handleResetVpnConnection = async () => {
    setReconnectingVpn(true);
    setVpnMsg(null);
    try {
      await resetFirestoreConnection();
      await onManualSyncDown();
      setVpnMsg(pick('✓ VPN / လိုင်း ပြန်လည် ချိတ်ဆက်ပြီးပါပြီ', '✓ Reconnected successfully', lang));
    } catch (err) {
      setVpnMsg(pick('⚠️ လိုင်းပြန်ချိတ်ရန် ကြိုးပမ်းမှု မအောင်မြင်ပါ', '⚠️ Reconnect failed', lang));
    } finally {
      setReconnectingVpn(false);
    }
  };

  // ============================================================
  // Secure PIN setup / change handlers (hashed with PBKDF2)
  // ============================================================
  // Enable: two-step create flow in PinSetupModal (weak PINs rejected).
  const handleEnablePin = () => {
    setPinError(null);
    setIsPinSetupOpen(true);
  };

  // Change: current PIN must be verified first (PinLockScreen overlay).
  const handleChangePin = () => {
    setPinError(null);
    setPinVerifyFor('change');
  };

  // Disable: confirm first, then verify the CURRENT PIN before turning
  // the lock off — toggling the switch used to disable it immediately
  // with no confirm and no proof the user knows the PIN.
  const handleDisablePin = () => {
    setPinError(null);
    if (!window.confirm(pick('PIN Lock ကို ပိတ်မည်လား? အက်ပ်ဖွင့်တိုင်း PIN တောင်းတော့မည် မဟုတ်ပါ။', 'Turn off PIN Lock? The app will no longer ask for a PIN on start.', lang))) return;
    setPinVerifyFor('disable');
  };

  // Called by PinLockScreen after the current PIN unlocks.
  const handleCurrentPinVerified = () => {
    const action = pinVerifyFor;
    setPinVerifyFor(null);
    if (action === 'change') {
      setIsPinSetupOpen(true);
    } else if (action === 'disable') {
      onUpdatePinSettings?.({
        ...(pinSettings || { isEnabled: false, pin: '', pinSalt: '', requireOnStart: false }),
        isEnabled: false,
      });
    }
  };

  // Calculate Days Left — shared rule in utils/premiumExpiry.ts
  // (same computation + threshold as before; an unparseable expiry
  // now yields null instead of NaN).
  const expiryIso = resolvePremiumExpiryIso(
    userProfile?.premiumExpiresAt,
    safeGetItem('ngwe_premium_expires_at'),
  );
  const daysLeft = getPremiumDaysLeft(expiryIso);

  // [v7.5.56] Delete account: confirm first, then (password users)
  // ask for the password inline, then call deleteAccount() and report
  // its result honestly — success is shown only when it returns
  // success, and every error code gets its own message.
  const handleDeleteAccount = async (
    password?: string,
    confirmSoloSharedDelete = false,
    usePasskeyReauth = false,
  ) => {
    setDeletingAccount(true);
    setDeleteMsg({ type: '', text: '' });
    setBlockedSharedWallets([]);
    try {
      const res = await deleteAccount(password, { confirmSoloSharedDelete, usePasskeyReauth });
      if (res.success) {
        setShowDeletePassword(false);
        setDeletePassword('');
        setSoloSharedWalletsConfirmList([]);
        const dateStr = res.deletionScheduledFor
          ? new Date(res.deletionScheduledFor).toLocaleDateString(lang === 'my' ? 'my-MM' : 'en-US', {
              year: 'numeric',
              month: 'short',
              day: 'numeric',
            })
          : '';
        setDeleteMsg({
          type: 'success',
          text: lang === 'my'
            ? `✓ အကောင့်ကို ယာယီပိတ်သိမ်း (Deactivated) ပြီးပါပြီ။ ရက်ပေါင်း ၉၀ အတွင်း (${dateStr} မတိုင်မီ) ပြန်လည်ဝင်ရောက်၍ ပြန်ဖွင့်နိုင်ပါသည် — ရက် ၉၀ ပြည့်ပါက အပြီးတိုင် ဖျက်သိမ်းပါမည်။`
            : `✓ Account deactivated for 90-day hold. Log back in before ${dateStr || '90 days'} to restore, otherwise it will be permanently purged.`,
        });
        return;
      }
      if (res.error === 'OWNED_SHARED_WALLETS') {
        const list = res.ownedSharedWallets || [];
        setBlockedSharedWallets(list);
        const names = list.join(', ');
        setDeleteMsg({
          type: 'error',
          text: lang === 'my'
            ? `⛔ အကောင့်မဖျက်မီ အောက်ပါ Shared Ledger များအတွက် စီမံခန့်ခွဲခွင့် (Ownership) ကို အခြားသူထံ ဦးစွာ လွှဲပြောင်းပေးပါ (${names})။`
            : `⛔ Before deleting your account, please transfer Ownership of the following shared ledgers to another member (${names}).`,
        });
      } else if (res.error === 'SOLO_SHARED_WALLETS_CONFIRM') {
        const soloList = res.soloSharedWallets || [];
        setSoloSharedWalletsConfirmList(soloList);
        setDeleteMsg({
          type: 'error',
          text: lang === 'my'
            ? `⚠️ သင်တစ်ဦးတည်းသာ ပါဝင်သော Shared Ledger (${soloList.join(', ')}) ကိုပါ တစ်ပါတည်း အပြီးတိုင် ဖျက်သိမ်းရန် အောက်ပါခလုတ်ဖြင့် အတည်ပြုပါ။`
            : `⚠️ Confirm deleting your solo shared workspace(s) (${soloList.join(', ')}) together with your account.`,
        });
      } else if (res.error === 'WRONG_PASSWORD') {
        setDeleteMsg({
          type: 'error',
          text: pick('⚠️ စကားဝှက် မှားနေပါသည်။ မှန်ကန်သော စကားဝှက်ကို ပြန်ရိုက်ထည့်ပါ။', '⚠️ Wrong password. Please enter your correct password.', lang),
        });
      } else if (res.error === 'PASSWORD_REQUIRED') {
        setDeleteMsg({
          type: 'error',
          text: pick('⚠️ အကောင့်ဖျက်ရန် သင့်စကားဝှက် လိုအပ်ပါသည်။', '⚠️ Your password is required to delete your account.', lang),
        });
      } else if (res.error === 'REAUTH_CANCELLED') {
        setDeleteMsg({
          type: 'error',
          text: pick('⚠️ အတည်ပြုခြင်း ပြတင်းပေါက် ပိတ်သွားပါသည်။ အကောင့် မဖျက်ရသေးပါ။', '⚠️ The confirmation popup was closed. Your account was not deleted.', lang),
        });
      } else if (res.error === 'REQUIRES_RECENT_LOGIN') {
        setDeleteMsg({
          type: 'error',
          text: pick('⚠️ အကောင့်ဖျက်ရန် မကြာသေးခင် အကောင့်ဝင်ထားဖို့ လိုပါသည်။ အရင် အကောင့်ထွက်ပြီး ပြန်ဝင်ပြီးမှ ထပ်ကြိုးစားပါ။', '⚠️ For security, please sign out and sign back in, then try deleting your account again.', lang),
        });
      } else if (res.error === 'NOT_LOGGED_IN') {
        setDeleteMsg({
          type: 'error',
          text: pick('⚠️ အကောင့် ဝင်ထားခြင်း မရှိပါ။', '⚠️ You are not signed in.', lang),
        });
      } else {
        setDeleteMsg({
          type: 'error',
          text: lang === 'my'
            ? `⚠️ အကောင့်ဖျက်ခြင်း မအောင်မြင်ပါ${res.error ? ` (${res.error})` : ''}။ အင်တာနက် စစ်ပြီး ပြန်ကြိုးစားပါ။`
            : `⚠️ Could not delete your account${res.error ? ` (${res.error})` : ''}. Check your connection and try again.`,
        });
      }
    } finally {
      setDeletingAccount(false);
    }
  };

  const handleDeleteAccountClick = () => {
    setDeleteMsg({ type: '', text: '' });
    if (
      !window.confirm(
        pick('အကောင့်ကို အပြီးတိုင် ဖျက်မည်လား?\n\nသင့်စာရင်းမှတ်တမ်းများ၊ အကြွေးများ၊ ပိုက်ဆံအိတ်များ၊ ဘတ်ဂျက်များနှင့် Cloud ဒေတာအားလုံး အပြီးတိုင် ပျောက်ကွယ်သွားပါမည်။ ပြန်လည်ရယူ၍ မရပါ။\n\nမျှဝေထားသော Wallet များကို သင်ပိုင်ဆိုင်နေသေးပါက အကောင့် ဖျက်၍မရပါ — အရင် ပိုင်ဆိုင်မှု လွှဲပြောင်းပေးရပါမည်။', 'Permanently delete your account?\n\nAll of your transactions, debts, wallets, budgets and Cloud data will be permanently removed and cannot be recovered.\n\nIf you still own any shared wallets, the account cannot be deleted until you transfer their ownership first.', lang)
      )
    ) {
      return;
    }
    // Password users confirm with their password (inline field below);
    // Google users are re-authed with a popup inside deleteAccount().
    if (isPasswordUser) {
      setShowDeletePassword(true);
      return;
    }
    void handleDeleteAccount();
  };

  // [v7.6.53] Set a password on this (Google) account: validate with
  // the SAME rules as signup (validateEmailAuthInput, sign-up mode),
  // then link the credential to the existing account. Error keys from
  // setAccountPassword map to plain text here — never a raw code.
  const handleSetPassword = async () => {
    setSetPasswordMsg({ type: '', text: '' });
    const email = (user?.email || '').trim();
    if (!newPassword || !confirmPassword) {
      setSetPasswordMsg({
        type: 'error',
        text: pick('⚠️ စကားဝှက်အသစ်ကို နှစ်နေရာလုံး ရိုက်ထည့်ပါ။', '⚠️ Enter the new password in both fields.', lang),
      });
      return;
    }
    if (newPassword !== confirmPassword) {
      setSetPasswordMsg({
        type: 'error',
        text: pick('⚠️ စကားဝှက် နှစ်ခု တူမနေပါ။ ပြန်ရိုက်ကြည့်ပါ။', '⚠️ The two passwords do not match. Please re-enter them.', lang),
      });
      return;
    }
    const validationCode = validateEmailAuthInput(email, newPassword, true);
    if (validationCode) {
      const details = getAuthErrorDetails({ code: validationCode }, lang);
      setSetPasswordMsg({ type: 'error', text: `⚠️ ${details.title}: ${details.message}` });
      return;
    }
    setSetPasswordBusy(true);
    try {
      const res = await setAccountPassword(newPassword);
      if (res.success) {
        setNewPassword('');
        setConfirmPassword('');
        setPasswordJustSet(true);
        setSetPasswordMsg({
          type: 'success',
          text: pick('✓ စကားဝှက် သတ်မှတ်ပြီးပါပြီ — Google နဲ့လည်း ဝင်လို့ရပါတယ်၊ Email + စကားဝှက်နဲ့လည်း ဝင်လို့ရပါပြီ။', '✓ Password set — you can now sign in with Google or with email + password.', lang),
        });
        return;
      }
      if (res.error === 'ALREADY_HAS_PASSWORD') {
        setPasswordJustSet(true);
        setSetPasswordMsg({
          type: 'error',
          text: pick('⚠️ စကားဝှက် ရှိနှင့်ပြီးသားပါ။ ပြောင်းလိုလျှင် အောက်က "စကားဝှက်ပြောင်းမည်" ကို သုံးပါ။', '⚠️ A password is already set. Use "Change password" below to change it.', lang),
        });
      } else if (res.error === 'CREDENTIAL_ALREADY_IN_USE') {
        setSetPasswordMsg({
          type: 'error',
          text: pick('⚠️ ဤ Email ဖြင့် အခြားအကောင့် ရှိနှင့်ပြီးသားပါ — စကားဝှက် သတ်မှတ်၍ မရပါ။ အရင် ဝင်ခဲ့တဲ့ နည်းဖြင့် ပြန်ဝင်ပါ။', '⚠️ This email already belongs to another account — a password cannot be set here. Sign in with the method you used before.', lang),
        });
      } else if (res.error === 'WEAK_PASSWORD') {
        const details = getAuthErrorDetails({ code: 'auth/weak-password' }, lang);
        setSetPasswordMsg({ type: 'error', text: `⚠️ ${details.title}: ${details.message}` });
      } else if (res.error === 'REQUIRES_RECENT_LOGIN') {
        setSetPasswordMsg({
          type: 'error',
          text: pick('⚠️ လုံခြုံရေးအတွက် မကြာသေးခင် အကောင့်ဝင်ထားဖို့ လိုပါသည်။ အရင် အကောင့်ထွက်ပြီး ပြန်ဝင်ပြီးမှ ထပ်ကြိုးစားပါ။', '⚠️ For security, please sign out and sign back in, then try again.', lang),
        });
      } else if (res.error === 'REAUTH_CANCELLED') {
        setSetPasswordMsg({
          type: 'error',
          text: pick('⚠️ အတည်ပြုခြင်း ပြတင်းပေါက် ပိတ်သွားပါသည်။ စကားဝှက် မသတ်မှတ်ရသေးပါ။', '⚠️ The confirmation popup was closed. No password was set.', lang),
        });
      } else if (res.error === 'NETWORK_ERROR') {
        setSetPasswordMsg({
          type: 'error',
          text: lang === 'my' ? `⚠️ ${VPN_ADVICE_MY}` : `⚠️ ${VPN_ADVICE_EN}`,
        });
      } else if (res.error === 'NOT_LOGGED_IN') {
        setSetPasswordMsg({
          type: 'error',
          text: pick('⚠️ အကောင့် ဝင်ထားခြင်း မရှိပါ။', '⚠️ You are not signed in.', lang),
        });
      } else {
        setSetPasswordMsg({
          type: 'error',
          text: pick('⚠️ စကားဝှက် သတ်မှတ်၍ မရပါ။ အင်တာနက် စစ်ပြီး ပြန်ကြိုးစားပါ။', '⚠️ Could not set the password. Check your connection and try again.', lang),
        });
      }
    } finally {
      setSetPasswordBusy(false);
    }
  };

  // [v7.6.53] Already-has-password state: email a reset link instead
  // of linking again. resetPassword throws — map it like the login
  // screen does, never raw.
  const handleSendPasswordResetEmail = async () => {
    const email = (user?.email || '').trim();
    if (!email) return;
    setSetPasswordMsg({ type: '', text: '' });
    setSetPasswordBusy(true);
    try {
      await resetPassword(email);
      setSetPasswordMsg({
        type: 'success',
        text: pickTpl('✓ စကားဝှက်ပြောင်းရန် Email ပို့ပြီးပါပြီ ({0}) — Email ထဲက လင့်ကို နှိပ်ပြီး စကားဝှက်အသစ် သတ်မှတ်ပါ။', '✓ Password reset email sent ({0}) — tap the link in the email to set a new password.', lang, email),
      });
    } catch (err: any) {
      const details = getAuthErrorDetails(err, lang);
      setSetPasswordMsg({ type: 'error', text: `⚠️ ${details.title}: ${details.message}` });
    } finally {
      setSetPasswordBusy(false);
    }
  };

  const handleSwitchWorkspace = async () => {
    try {
      if (!workspaceInput.trim()) {
        setActiveWorkspaceId(null);
        setWorkspaceMsg({ type: 'success', text: pick('မူလ Workspace သို့ ပြန်ပြောင်းလိုက်ပါပြီ', 'Reverted to own workspace', lang) });
        await handleSyncDown(user?.uid);
        return;
      }
      setActiveWorkspaceId(workspaceInput.trim());
      setWorkspaceMsg({ type: 'success', text: pick('Workspace ပြောင်းပြီးပါပြီ', 'Workspace switched', lang) });
      await handleSyncDown(workspaceInput.trim());
    } catch (err) {
      setWorkspaceMsg({ type: 'error', text: 'Sync failed' });
    }
  };

  if (!isOpen) return null;

  const handleGoogleLogin = async () => {
    setLoginError(null);
    setShowVpnHint(false);
    try {
      await loginWithGoogle();
      await onManualSyncUp();
    } catch (err: any) {
      console.error(err);
      // [v7.5.60 G-M3/G-M4] Same friendly mapper as the login screen:
      // no raw codes, one VPN message everywhere.
      const details = getAuthErrorDetails(err, lang);
      if (details.isVpnRelated) setShowVpnHint(true);
      setLoginError(`${details.title}: ${details.message}`);
    }
  };

  const handleSyncUp = async () => {
    setSyncingAction('up');
    try {
      await onManualSyncUp();
    } finally {
      setSyncingAction(null);
    }
  };

  const handleSyncDown = async (overrideWorkspaceId?: string) => {
    setSyncingAction('down');
    try {
      await onManualSyncDown(overrideWorkspaceId);
    } finally {
      setSyncingAction(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs animate-fadeIn">
      <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-xl border border-slate-200 relative overflow-y-auto overflow-x-hidden max-h-[90vh]">
        {/* Close Button */}
        <button
          onClick={onClose}
          className="absolute top-4 right-4 w-10 h-10 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Header */}
        <div className="flex items-center gap-3 mb-5">
          <div className="w-11 h-11 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shadow-xs">
            <Cloud className="w-6 h-6 stroke-[2]" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1">
              <h2 className="text-lg font-bold text-slate-900 tracking-tight min-w-0">
                {pick('အကောင့်နှင့် Cloud Sync', 'Account & Cloud Sync', lang)}
              </h2>
              {/* [v7.6.64] Heading explanation behind an info icon. */}
              <HeadingInfoButton info={accountSyncInfo} lang={lang} />
            </div>
            {accountSyncInfo.open && (
            <p className="text-xs text-slate-500 font-normal">
              {pick('ဒေတာများ မပျောက်ပျက်စေရန် Cloud ပေါ်တွင် သိမ်းဆည်းပါ', 'Safeguard your finances with Cloud Backup', lang)}
            </p>
            )}
          </div>
        </div>

        {/* Current Account Status Box */}
        <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/90 mb-4">
          {user ? (
            <>
              <div className="flex items-center gap-3">
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName || 'User'}
                    className="w-11 h-11 rounded-full border border-emerald-300 shadow-xs"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className="w-11 h-11 rounded-full bg-emerald-700 text-white font-bold flex items-center justify-center text-sm shadow-xs">
                    {user.displayName ? user.displayName[0].toUpperCase() : 'U'}
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold text-sm text-slate-900 truncate min-w-0">
                      {user.displayName || 'User'}
                    </span>
                    <span className="inline-flex items-center gap-0.5 px-2 py-0.2 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200 shrink-0">
                      <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                      {pick('ချိတ်ဆက်ပြီး', 'Connected', lang)}
                    </span>
                    {isAdmin && (
                      <button
                        onClick={() => {
                          onClose();
                          onOpenAdminPanel?.();
                        }}
                        className="ml-auto px-2 py-0.5 rounded text-[10px] font-bold bg-indigo-100 text-indigo-700 border border-indigo-200 hover:bg-indigo-200 shrink-0"
                      >
                        Admin Panel
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 truncate">{user.email}</p>
                  <div className="flex flex-wrap items-center gap-1.5 mt-1">
                    {userProfile?.accountUuid && (
                      <span className="px-1.5 py-0.5 rounded bg-slate-200/70 text-slate-600 font-mono text-[10px]" title={userProfile.accountUuid}>
                        ID: {userProfile.accountUuid.slice(0, 8)}
                      </span>
                    )}
                    <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-semibold">
                      {(user.providerData || []).some((p) => p.providerId === 'google.com') &&
                      (user.providerData || []).some((p) => p.providerId === 'password')
                        ? (lang === 'my' ? 'Google + Password ချိတ်ဆက်ပြီး' : 'Google + Password Linked')
                        : (user.providerData || []).some((p) => p.providerId === 'google.com')
                        ? 'Google SSO'
                        : 'Email / Password'}
                    </span>
                  </div>
                  {lastSyncedAt && (
                    <p className="text-[10px] text-emerald-700 font-medium mt-0.5">
                      {pick('နောက်ဆုံး Sync:', 'Last synced:', lang)}{' '}
                      {lastSyncedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </p>
                  )}
                </div>
              </div>
              <EmailVerificationBanner lang={lang} variant="card" />
            </>
          ) : (
            <div className="flex items-center justify-between">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-sm text-slate-800">
                    {pick('ဧည့်သည်အဆင့် (Guest Mode)', 'Guest Mode (Local Storage)', lang)}
                  </span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-amber-100 text-amber-900 border border-amber-200 shrink-0">
                    {pick('စက်ထဲတွင်သာ', 'Offline / Local', lang)}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  {pick('လက်ရှိတွင် သင့်ဒေတာများကို ဤစက်ထဲ၌သာ သိမ်းထားပါသည်။', 'Your records are stored securely in this browser local storage.', lang)}
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Premium Status Box */}
        <div className="p-4 rounded-2xl bg-gradient-to-br from-amber-50/80 to-emerald-50/50 border border-amber-200/80 mb-5 shadow-2xs">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 shadow-xs ${
                plan === 'premium' ? 'bg-amber-500 text-white' : 'bg-slate-200 text-slate-600'
              }`}>
                <Crown className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h4 className="font-bold text-xs sm:text-sm text-slate-900">
                    {plan === 'premium'
                      ? pick('✨ Premium အဖွဲ့ဝင်', '✨ Premium Plan Active', lang)
                      : isGuest
                      ? pick('ဧည့်သည် အကောင့်', 'Guest Account', lang)
                      : pick('အခြေခံအဆင့် (Free Plan)', 'Free Plan', lang)}
                  </h4>
                  {plan === 'premium' && daysLeft !== null && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-200 flex items-center gap-1">
                      <Clock className="w-3 h-3 text-emerald-600" />
                      {formatPremiumRemaining(daysLeft, lang)}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  {plan === 'premium'
                    ? expiryIso
                      ? daysLeft && daysLeft > 3650
                        ? pick('သက်တမ်း: တစ်သက်တာ (Lifetime Access)', 'Duration: Lifetime Access', lang)
                        : `${pick('သက်တမ်းကုန်မည့်ရက်: ', 'Expires: ', lang)}${new Date(expiryIso).toLocaleDateString('en-GB')}`
                      : pick('အကန့်အသတ်မရှိ အင်္ဂါရပ်အားလုံး သုံးနိုင်ပါသည်', 'Unlimited features and ad-free experience', lang)
                    : pick('အကန့်အသတ်မရှိ သုံးစွဲရန် Premium သို့ မြှင့်တင်ပါ', 'Upgrade to Premium for unlimited records & features', lang)}
                </p>
              </div>
            </div>

            {onOpenPremium && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenPremium();
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer shadow-xs ${
                  plan === 'premium'
                    ? 'bg-amber-600 hover:bg-amber-700 text-white'
                    : 'bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white'
                }`}
              >
                {plan === 'premium'
                  ? pick('သက်တမ်းတိုး', 'Extend / Renew', lang)
                  : t('common.upgrade', lang)}
              </button>
            )}
          </div>
        </div>

        {/* [v7.5.60 G-S9] The duplicate "Clear All Data" button that used
            to sit here is removed — the Danger Zone copy at the bottom
            of this modal is the only one, so a stray tap can't wipe
            data twice as easily. */}

        {/* Workspace Sharing Panel */}
        {!isGuest && (
          <div className="mb-5 space-y-3">
            <div className="p-4 rounded-2xl bg-white border border-slate-200">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-xs font-bold text-slate-800 flex items-center gap-1.5 min-w-0">
                  <Users className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                  <span className="truncate">{pick('ပူးပေါင်းအသုံးပြုခြင်း (Workspace Sharing)', 'Workspace Sharing', lang)}</span>
                </h3>
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                  plan === 'premium'
                    ? 'bg-amber-100 text-amber-800 border border-amber-300'
                    : 'bg-slate-100 text-slate-700 border border-slate-200'
                }`}>
                  {plan === 'premium'
                    ? (pick('👑 Premium: အကန့်အသတ်မဲ့', '👑 Premium: Unlimited', lang))
                    : (pick('Free: အများဆုံး ၂ ယောက်', 'Free: Up to 2 members', lang))}
                </span>
              </div>

              <div className="mb-3 p-2.5 rounded-xl bg-indigo-50/90 border border-indigo-200/80 text-[11px] text-indigo-950 leading-relaxed font-medium flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-indigo-600 shrink-0" />
                <span>
                  {pick('💡 Wallet အလိုက် သီးသန့် မျှဝေလိုပါက "ပိုက်ဆံအိတ်များ" စာမျက်နှာရှိ Wallet ကဒ်တစ်ခုချင်းစီ၏ Share ခလုတ်ကို နှိပ်၍ အီးမေးလ်ဖြင့် ဖိတ်ခေါ်နိုင်ပါသည်!', '💡 To share specific individual wallets, go to the "Wallets" page and click the Share button on each wallet card!', lang)}
                </span>
              </div>
              
              <div className="space-y-4">
                <div className="space-y-2">
                  <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">
                    {pick('သင့် Workspace ID (အခြားသူသို့ပေးရန်)', 'Your Workspace ID', lang)}
                  </label>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 min-w-0 px-3 py-1.5 bg-slate-50 border border-slate-100 rounded-lg text-xs font-mono text-slate-700 truncate select-all">
                      {user?.uid}
                    </code>
                  </div>
                </div>

                                {/* [v7.5.56] The legacy root-collaborators list is gone:
                    sharing is per-wallet now — collaborators are listed on
                    each wallet card (Wallets page, Share button). The old
                    root array is no longer written and grants nothing. */}
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 leading-relaxed">
                  {pick('💡 ပူးပေါင်းအသုံးပြုသူများကို Wallet တစ်ခုချင်းစီတွင် ကြည့်နိုင်ပါသည် — "ပိုက်ဆံအိတ်များ" စာမျက်နှာရှိ Share ခလုတ်မှ ဖိတ်ခေါ်ထားသူများကို စစ်ဆေးပါ။', '💡 Collaborators are listed per wallet — check the Share button on each wallet card on the "Wallets" page.', lang)}
                </div>

                {/* [v7.5.56] No add-collaborator box here any more: it
                    only validated and never actually shared anything —
                    sharing happens per-wallet (Share button on a wallet
                    card in WalletsView). Direct users there instead of
                    leaving a dead input that implies it adds someone. */}
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 leading-relaxed">
                  {pick('💡 ပူးပေါင်းအသုံးပြုသူ ထည့်လိုပါက "ပိုက်ဆံအိတ်များ" စာမျက်နှာတွင် Wallet တစ်ခုချင်းစီ၏ Share ခလုတ်မှ ဖိတ်ခေါ်ပါ — ဤနေရာမှ တိုက်ရိုက် ထည့်၍မရပါ။', '💡 To invite a collaborator, share a wallet from the "Wallets" page using its Share button — collaborators can no longer be added from here.', lang)}
                </div>

                <hr className="border-slate-100" />

                {invitedWorkspaces && invitedWorkspaces.length > 0 && (
                  <div className="space-y-2">
                    <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">
                      {pick('သင့်ထံ မျှဝေဖိတ်ခေါ်ထားသော Workspace များ', 'Workspaces Invited To You', lang)}
                    </label>
                    <div className="space-y-2">
                      {invitedWorkspaces.map((ws) => {
                        const isActive = activeWorkspaceId === ws.uid;
                        return (
                          <div
                            key={ws.uid}
                            className={`p-3 rounded-xl border flex items-center justify-between gap-3 ${
                              isActive
                                ? 'bg-indigo-50/90 border-indigo-300'
                                : 'bg-slate-50 border-slate-200'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <p className="text-xs font-bold text-slate-800 truncate">
                                  {ws.displayName || ws.email}
                                </p>
                                {isActive && (
                                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-indigo-600 text-white">
                                    {pick('လက်ရှိ', 'Active', lang)}
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-slate-500 truncate">{ws.email}</p>
                            </div>
                            {isActive ? (
                              <button
                                type="button"
                                onClick={async () => {
                                  await switchWorkspace(null);
                                  setWorkspaceMsg({
                                    type: 'success',
                                    text: pick('မူလ Workspace သို့ ပြန်ပြောင်းလိုက်ပါပြီ', 'Switched back to your own workspace', lang),
                                  });
                                  await onManualSyncDown(user?.uid);
                                }}
                                className="px-2.5 py-1 text-xs font-semibold bg-white border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-100 shadow-2xs cursor-pointer shrink-0"
                              >
                                {pick('မူလသို့ပြန်မည်', 'Switch Back', lang)}
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={async () => {
                                  await switchWorkspace(ws.uid);
                                  setWorkspaceMsg({
                                    type: 'success',
                                    text: pickTpl('{0} ၏ Workspace သို့ ပြောင်းလိုက်ပါပြီ', 'Switched to {0}\'s workspace', lang, ws.email),
                                  });
                                  await onManualSyncDown(ws.uid);
                                }}
                                className="px-3 py-1 text-xs font-bold bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 shadow-2xs cursor-pointer shrink-0"
                              >
                                {pick('ချိတ်ဆက်မည်', 'Connect', lang)}
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">
                    {pick('အခြား Workspace သို့ ချိတ်ဆက်ရန် (ID ထည့်ပါ)', 'Join Workspace (Enter ID)', lang)}
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={workspaceInput}
                      onChange={(e) => setWorkspaceInput(e.target.value)}
                      placeholder={pick('Workspace ID ထည့်ပါ (အလွတ်ထားပါက မူလသို့ပြန်ရောက်မည်)', 'Workspace ID (Leave empty to reset)', lang)}
                      className="flex-1 min-w-0 px-3 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-indigo-500 font-mono"
                    />
                    <button
                      onClick={handleSwitchWorkspace}
                      className="px-3 py-1.5 bg-indigo-100 text-indigo-700 text-xs font-bold rounded-lg hover:bg-indigo-200 shrink-0"
                    >
                      {pick('ပြောင်းမည်', 'Switch', lang)}
                    </button>
                  </div>
                  {activeWorkspaceId && activeWorkspaceId !== user?.uid && (
                    <p className="text-[10px] text-indigo-600 font-medium">
                      {pick('အခြား Workspace သို့ ချိတ်ဆက်ထားပါသည်။', 'Connected to shared workspace.', lang)}
                    </p>
                  )}
                </div>

                {workspaceMsg.text && (
                  <div className={`text-xs p-2 rounded-lg break-words ${workspaceMsg.type === 'success' ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>
                    {workspaceMsg.text}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {syncErrorMessage && (
          <div className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium break-words">
            ⚠️ {syncErrorMessage}
          </div>
        )}

        {pinError && (
          <div className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium break-words">
            {pinError}
          </div>
        )}

        {isGuest ? (
          <div className="space-y-4">
            <div className="space-y-2 bg-slate-50 p-3.5 rounded-2xl border border-slate-200">
              <div className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                <span>{pick('အကောင့်ဝင်ရောက်ခြင်း၏ အကျိုးကျေးဇူးများ', 'Benefits of Connecting', lang)}</span>
              </div>
              <ul className="text-xs text-slate-600 space-y-1.5 pl-1">
                <li className="flex items-start gap-2">
                  <span className="text-emerald-600 font-bold">✓</span>
                  <span>{pick('ဖုန်းလဲသည့်အခါ/စက်ပျက်သည့်အခါ ဒေတာမပျောက်ပျက်စေခြင်း', 'Never lose your financial history when switching phones', lang)}</span>
                </li>
                <li className="flex items-start gap-2">
                  <div className="flex items-center gap-1 text-slate-600 pt-0.5">
                    <Smartphone className="w-3 h-3" />
                    <Laptop className="w-3 h-3" />
                  </div>
                  <span>{pick('ဖုန်းရော ကွန်ပျူတာပါ စက်အစုံမှ တပြိုင်နက်တည်း ကြည့်ရှုနိုင်ခြင်း', 'Access records simultaneously across phone and laptop', lang)}</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-emerald-600 font-bold">✓</span>
                  <span>{pick('Google Cloud ဖြင့် အလိုအလျောက် လုံခြုံစွာ Backup သိမ်းဆည်းပေးခြင်း', 'Automatic real-time cloud backup on Google Cloud', lang)}</span>
                </li>
              </ul>
            </div>

            {loginError && (
              <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-xs text-rose-900 space-y-1.5">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span className="font-semibold leading-relaxed break-words">{loginError}</span>
                </div>
                {showVpnHint && (
                  <p className="text-[11px] text-rose-800 pl-6">
                    {lang === 'my' ? VPN_ADVICE_MY : VPN_ADVICE_EN}
                  </p>
                )}
              </div>
            )}

            {onOpenLoginScreen && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenLoginScreen();
                }}
                className="w-full py-3 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs sm:text-sm shadow-md flex items-center justify-center gap-2 transition-all active:scale-95 cursor-pointer"
              >
                <Mail className="w-4 h-4 text-emerald-200" />
                <span>
                  {pick('Email ဖြင့် အကောင့်သစ်ဖွင့်မည် / ဝင်မည် (VPN မလိုပါ)', 'Create Account / Sign In with Email (No VPN)', lang)}
                </span>
              </button>
            )}

            <div className="pt-1 text-center">
              <button
                id="google-signin-btn"
                onClick={handleGoogleLogin}
                disabled={isSyncing}
                className="w-full py-2 px-3 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 shadow-2xs flex items-center justify-center gap-2.5 font-medium text-xs text-slate-700 transition-all active:scale-95 cursor-pointer disabled:opacity-60"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                  <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                  <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
                </svg>
                <span>
                  {isSyncing
                    ? (pick('ချိတ်ဆက်နေသည်...', 'Connecting...', lang))
                    : (pick('Google ဖြင့် ဝင်မည် (VPN လိုအပ်နိုင်ပါသည် — မရလျှင် Email ဖြင့် ဝင်ပါ)', 'Continue with Google (VPN may be needed — use Email if it fails)', lang))}
                </span>
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <button
                onClick={handleSyncUp}
                disabled={isSyncing}
                className="p-3.5 rounded-2xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-800 font-semibold text-xs flex flex-col items-center gap-1.5 shadow-xs transition-all active:scale-95 cursor-pointer disabled:opacity-50"
              >
                <ArrowUpCircle className={`w-5 h-5 text-emerald-600 ${syncingAction === 'up' ? 'animate-bounce' : ''}`} />
                <span>{pick('Cloud ပေါ်သိမ်းမည်', 'Upload to Cloud', lang)}</span>
              </button>

              <button
                onClick={() => handleSyncDown()}
                disabled={isSyncing}
                className="p-3.5 rounded-2xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-800 font-semibold text-xs flex flex-col items-center gap-1.5 shadow-xs transition-all active:scale-95 cursor-pointer disabled:opacity-50"
              >
                <ArrowDownCircle className={`w-5 h-5 text-teal-600 ${syncingAction === 'down' ? 'animate-bounce' : ''}`} />
                <span>{pick('Cloud မှ ပြန်ဆွဲမည်', 'Restore from Cloud', lang)}</span>
              </button>
            </div>

            <div className="p-3 rounded-2xl bg-indigo-50/80 border border-indigo-200/80 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <ShieldCheck className="w-4 h-4 text-indigo-600 shrink-0" />
                  <span className="text-xs font-bold text-slate-800">
                    {pick('VPN / လိုင်း မငြိမ်ပါက ချိတ်ဆက်မှု ပြန်စမည်', 'VPN / Network Reconnect', lang)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleResetVpnConnection}
                  disabled={reconnectingVpn}
                  className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold transition-all flex items-center gap-1 cursor-pointer disabled:opacity-60 shadow-xs shrink-0"
                >
                  <RefreshCw className={`w-3 h-3 ${reconnectingVpn ? 'animate-spin' : ''}`} />
                  <span>{reconnectingVpn ? (pick('ချိတ်နေသည်...', 'Connecting...', lang)) : (pick('ပြန်လည်ချိတ်မည်', 'Reconnect', lang))}</span>
                </button>
              </div>
              <p className="text-[10px] text-slate-500 leading-tight">
                {pick('VPN ဖွင့်ထား၍ လိုင်းနှေးနေပါက သို့မဟုတ် Sync ခလုတ် ငြိမ်နေပါက ဤခလုတ်ကို နှိပ်ပါ', 'If VPN packet loss causes sync delay, click to reset connection immediately', lang)}
              </p>
              {vpnMsg && (
                <p className="text-[11px] font-bold text-indigo-700 mt-1">
                  {vpnMsg}
                </p>
              )}
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-slate-100">
              <button
                onClick={logout}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-rose-600 hover:text-rose-800 hover:bg-rose-50 rounded-xl transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>{pick('အကောင့်ထွက်မည်', 'Disconnect / Sign Out', lang)}</span>
              </button>

              <button
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-900 text-white hover:bg-slate-800 transition-colors cursor-pointer"
              >
                {pick('ပြီးပါပြီ', 'Done', lang)}
              </button>
            </div>
          </div>
        )}

        {/* Local JSON Backup Section */}
        <div className="mt-6 pt-5 border-t border-slate-100">
          <div className="flex items-center gap-1.5 mb-3">
            <FileJson className="w-4 h-4 text-slate-500" />
            <h3 className="text-xs font-bold text-slate-700">
              {t('account.localBackupTitle', lang)}
            </h3>
          </div>
          <div className={`grid gap-3 ${plan === 'premium' ? 'grid-cols-2' : 'grid-cols-1'}`}>
            {plan === 'premium' && (
              <button
                onClick={onExportJson}
                className="p-3 rounded-xl bg-white border border-slate-200 text-slate-700 font-semibold text-xs flex flex-col items-center gap-1 hover:bg-slate-50 transition-colors shadow-xs"
              >
                <Download className="w-4 h-4 text-slate-400" />
                <span>{t('account.exportToFile', lang)}</span>
              </button>
            )}
            <label className="p-3 rounded-xl bg-white border border-slate-200 text-slate-700 font-semibold text-xs flex flex-col items-center gap-1 hover:bg-slate-50 transition-colors shadow-xs cursor-pointer">
              <Upload className="w-4 h-4 text-slate-400" />
              <span>{t('account.importFromFile', lang)}</span>
              <input type="file" accept=".json" onChange={onImportJson} className="hidden" />
            </label>
          </div>
          <p className="text-[10px] text-slate-400 mt-2 text-center">
            {pick('အင်တာနက်မလိုဘဲ ဖုန်းထဲသို့တိုက်ရိုက်သိမ်းနိုင်သည်', 'Keep an offline copy of your records.', lang)}
          </p>
        </div>

        {/* [v6.23.6 + phase7] Reminder & Closed-App Push Notifications Section */}
        <div className="mt-6 pt-5 border-t border-slate-100">
          <div className="flex items-center gap-1.5 mb-3">
            <Calendar className="w-4 h-4 text-slate-500" />
            <h3 className="text-xs font-bold text-slate-700">
              {pick('သတိပေးချက်များ (Reminders & Push)', 'Reminders & Notifications', lang)}
            </h3>
          </div>
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
            {/* 1. Daily Reminder Enable + Custom Time + Skip-if-logged */}
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-sm text-slate-900">
                  {pick('နေ့စဉ် စာရင်းသွင်း သတိပေးချက်', 'Daily Entry Reminder', lang)}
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
                  syncExistingPushScheduleIfSubscribed(lang, { ...reminderCfg, enabled: nextEnabled }).catch(() => {});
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
                  <span>{lang === 'my' ? 'သတိပေးမည့် အချိန်' : 'Reminder time'}</span>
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
                      syncExistingPushScheduleIfSubscribed(lang, { ...reminderCfg, hour: h, minute: m }).catch(() => {});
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
                      syncExistingPushScheduleIfSubscribed(lang, { ...reminderCfg, skipIfLoggedToday: skip }).catch(() => {});
                    }}
                    className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                  />
                  <span>{lang === 'my' ? 'ဒီနေ့ စာရင်းသွင်းပြီးလျှင် ကျော်မည်' : 'Skip if already logged today'}</span>
                </label>
              </div>
            )}

            {/* 2. OS Permission + Safe Test Notification */}
            <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-200/70">
              <div className="min-w-0 flex-1">
                <div className="text-xs font-bold text-slate-800">
                  {lang === 'my' ? 'စက်တွင်း Notification ခွင့်ပြုချက်' : 'Device Notification Permission'}
                </div>
                <div className="mt-1">
                  {!notifApiSupported && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                      {iosNonStandalone
                        ? (lang === 'my' ? 'iOS: Add to Home Screen အရင်လုပ်ပါ' : 'iOS: Add to Home Screen first')
                        : (lang === 'my' ? 'Browser မထောက်ပံ့ပါ' : 'Not supported')}
                    </span>
                  )}
                  {notifPerm === 'granted' && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                      <CheckCircle2 className="w-3 h-3" />
                      {lang === 'my' ? 'ဖွင့်ပြီး' : 'Enabled'}
                    </span>
                  )}
                  {notifPerm === 'denied' && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-200">
                      <AlertCircle className="w-3 h-3" />
                      {lang === 'my' ? 'ပိတ်ထား (Browser Settings)' : 'Blocked (Browser Settings)'}
                    </span>
                  )}
                  {notifPerm === 'default' && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                      {lang === 'my' ? 'မဖွင့်ရသေး' : 'Not enabled'}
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
                        lang === 'my' ? 'ငွေစာရင်း — စမ်းသပ်သတိပေးချက်' : 'NgweSarYin — Test Reminder',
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
                          ? { kind: 'ok', text: lang === 'my' ? '✅ စမ်းသပ်သတိပေးချက် ပို့ပြီးပါပြီ။' : '✅ Test notification sent.' }
                          : { kind: 'err', text: lang === 'my' ? `⚠️ မပို့နိုင်ပါ (${r.reason || 'blocked'})` : `⚠️ Failed (${r.reason || 'blocked'})` },
                      );
                    } else {
                      window.dispatchEvent(new Event('ngwe:request-notification'));
                    }
                  }}
                  className={`px-3 py-2 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer active:scale-95 ${
                    notifPerm === 'granted'
                      ? 'bg-slate-200 text-slate-700 hover:bg-slate-300'
                      : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs'
                  }`}
                >
                  {notifPerm === 'granted'
                    ? pick('စမ်းသပ်မည်', 'Send Test', lang)
                    : pick('ဖွင့်မည်', 'Enable', lang)}
                </button>
              )}
            </div>

            {/* 3. True Closed-App Web Push (P2) */}
            {webPushSupported && pushConfigured && user && !isGuest && (
              <div className="pt-2 border-t border-slate-200/70 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-slate-800">
                    {lang === 'my' ? 'App ပိတ်ထားချိန် Background Push' : 'Closed-App Background Push'}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {pushSubscribed
                      ? (lang === 'my' ? '🟢 ဤစက်ကို Background Push ချိတ်ဆက်ထားပြီးပါပြီ' : '🟢 Subscribed on this device')
                      : (lang === 'my' ? 'App ပိတ်ထားချိန်တွင်ပါ ညစဉ် Reminder နှင့် အရေးကြီး Alert ရယူရန်' : 'Receive reminders & alerts even when app is closed')}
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
                            ? { kind: 'ok', text: lang === 'my' ? '✅ Server Background Push စမ်းသပ်မှု အောင်မြင်ပါသည်။' : '✅ Server Background Push sent!' }
                            : { kind: 'err', text: lang === 'my' ? `⚠️ Server Push မအောင်မြင်ပါ (${res.error || 'error'})` : `⚠️ Server Push failed (${res.error || 'error'})` },
                        );
                      }}
                      className="px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-emerald-100 text-emerald-800 hover:bg-emerald-200 cursor-pointer disabled:opacity-50"
                    >
                      {lang === 'my' ? 'Push စမ်းမည်' : 'Test Push'}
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
                          setReminderFeedback({ kind: 'info', text: lang === 'my' ? 'Background Push ပိတ်ပြီးပါပြီ။' : 'Background Push disabled.' });
                        } else {
                          if (getNotificationPermissionSafe() !== 'granted') {
                            const perm = await Notification.requestPermission();
                            if (perm !== 'granted') return;
                          }
                          const res = await enableOrSyncWebPushSubscription({ lang, reminderConfig: reminderCfg });
                          setPushSubscribed(res.subscribed);
                          setReminderFeedback(
                            res.ok
                              ? { kind: 'ok', text: lang === 'my' ? '✅ Background Push ဖွင့်ပြီးပါပြီ။' : '✅ Background Push enabled!' }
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
                    {pushBusy ? '...' : pushSubscribed ? (lang === 'my' ? 'ပိတ်မည်' : 'Disable') : (lang === 'my' ? 'ဖွင့်မည်' : 'Enable')}
                  </button>
                </div>
              </div>
            )}

            {iosNonStandalone && (
              <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-2 leading-snug">
                {lang === 'my'
                  ? '📱 iPhone/iPad Safari တွင် Lock Screen Notification များ ရရှိရန် Safari အောက်ခြေ Share ခလုတ် → "Add to Home Screen" ပြုလုပ်ပြီး Home Screen App မှ ဖွင့်ပါ။'
                  : '📱 On iPhone/iPad Safari, tap Share → "Add to Home Screen" and open the Home Screen app to enable OS & closed-app push notifications.'}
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
        </div>

        {/* [v7.5.99] Amount display — lakh or full kyat numbers.
            Local-only preference (same mechanism as the language
            switcher); flipping it re-renders the app at once, no
            reload. Display-only: stored amounts never change. */}
        {onSetAmountDisplayMode && (
          <div className="mt-6 pt-5 border-t border-slate-100">
            <div className="flex items-center gap-1.5 mb-3">
              <Eye className="w-4 h-4 text-slate-500" />
              <h3 className="text-xs font-bold text-slate-700">
                {pick('ပမာဏ ပြပုံ', 'Amount display', lang)}
              </h3>
            </div>
            <div className="space-y-2" role="radiogroup" aria-label={pick('ပမာဏ ပြပုံ', 'Amount display', lang)}>
              <button
                type="button"
                role="radio"
                aria-checked={amountDisplayMode === 'lakh'}
                onClick={() => onSetAmountDisplayMode('lakh')}
                className={`w-full min-h-11 p-3 rounded-xl border-2 text-left transition-all cursor-pointer active:scale-98 flex items-start gap-3 ${
                  amountDisplayMode === 'lakh'
                    ? 'border-emerald-500 bg-emerald-50/60 shadow-sm'
                    : 'border-slate-200 hover:border-emerald-300 hover:bg-slate-50'
                }`}
              >
                <span className={`mt-0.5 w-4 h-4 rounded-full border-2 shrink-0 flex items-center justify-center ${amountDisplayMode === 'lakh' ? 'border-emerald-600' : 'border-slate-300'}`}>
                  {amountDisplayMode === 'lakh' && <span className="w-2 h-2 rounded-full bg-emerald-600" />}
                </span>
                <span className="min-w-0">
                  <span className="block font-semibold text-sm text-slate-900">
                    {pick('သိန်းဂဏန်း ဖြတ်မယ်', 'Show amounts in lakhs', lang)}
                  </span>
                  <span className="block text-[11px] text-slate-500 mt-0.5">
                    {pick('ဥပမာ: 15.07502 သိန်း', 'e.g. 15.07502 lakh', lang)}
                  </span>
                </span>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={amountDisplayMode === 'kyat'}
                onClick={() => onSetAmountDisplayMode('kyat')}
                className={`w-full min-h-11 p-3 rounded-xl border-2 text-left transition-all cursor-pointer active:scale-98 flex items-start gap-3 ${
                  amountDisplayMode === 'kyat'
                    ? 'border-emerald-500 bg-emerald-50/60 shadow-sm'
                    : 'border-slate-200 hover:border-emerald-300 hover:bg-slate-50'
                }`}
              >
                <span className={`mt-0.5 w-4 h-4 rounded-full border-2 shrink-0 flex items-center justify-center ${amountDisplayMode === 'kyat' ? 'border-emerald-600' : 'border-slate-300'}`}>
                  {amountDisplayMode === 'kyat' && <span className="w-2 h-2 rounded-full bg-emerald-600" />}
                </span>
                <span className="min-w-0">
                  <span className="block font-semibold text-sm text-slate-900">
                    {pick('သိန်းဂဏန်း မဖြတ်ဘူး', 'Show full kyat amounts', lang)}
                  </span>
                  <span className="block text-[11px] text-slate-500 mt-0.5">
                    {pick('ဥပမာ: 1,507,502 ကျပ်', 'e.g. 1,507,502 MMK', lang)}
                  </span>
                </span>
              </button>
            </div>
          </div>
        )}

        {/* Security / PIN Lock Section */}
        {pinSettings && onUpdatePinSettings && (
          <div className="mt-6 pt-5 border-t border-slate-100">
            <div className="flex items-center gap-1.5 mb-3">
              <Lock className="w-4 h-4 text-slate-500" />
              <h3 className="text-xs font-bold text-slate-700">
                {pick('လုံခြုံရေး (Security)', 'App Security', lang)}
              </h3>
            </div>
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
              <div className="flex items-center justify-between">
                <div className="min-w-0">
                  <div className="font-semibold text-sm text-slate-900">
                    {pick('လျှို့ဝှက်နံပါတ် ဖွင့်မည်', 'App PIN Lock', lang)}
                  </div>
                  <div className="text-[10px] text-slate-500 mt-0.5">
                    {pick('အက်ပ်ဖွင့်တိုင်း ၄ လုံး PIN တောင်းမည်', 'Require 4-digit PIN on start', lang)}
                  </div>
                </div>
                <label className="relative inline-flex items-center cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    className="sr-only peer"
                    checked={pinSettings.isEnabled}
                    onChange={(e) => {
                      if (!e.target.checked) {
                        handleDisablePin();
                      } else {
                        handleEnablePin();
                      }
                    }}
                  />
                  <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-emerald-600"></div>
                </label>
              </div>
              {/* [v7.5.60 G-M2/M-25] Guests have no account: a forgotten
                  PIN cannot be recovered by email, so link an account
                  BEFORE turning the lock on. */}
              {isGuest && !pinSettings.isEnabled && (
                <div className="mt-3 p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-2">
                  <p className="text-[11px] text-amber-900 font-semibold leading-relaxed">
                    {pick('⚠️ သတိပေးချက် — ဧည့်သည်အဖြစ် သုံးနေပါသည်။ PIN မေ့သွားလျှင် Email ဖြင့် ပြန်ယူ၍ မရပါ — ဒေတာ အပြီးတိုင် ပျောက်နိုင်ပါသည်။ PIN မဖွင့်မီ အကောင့် ချိတ်ဆက်ထားပါ။', '⚠️ Warning — you are using Guest Mode. If you forget the PIN there is no email recovery — your data may be lost for good. Link an account before turning on the PIN lock.', lang)}
                  </p>
                  {onOpenLoginScreen && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenLoginScreen();
                      }}
                      className="px-3 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition-colors cursor-pointer active:scale-95"
                    >
                      {pick('အရင် Google / Email အကောင့် ချိတ်ဆက်မည်', 'Link a Google / Email account first', lang)}
                    </button>
                  )}
                </div>
              )}
              {pinSettings.isEnabled && (
                <div className="mt-3 pt-3 border-t border-slate-200 flex justify-end">
                  <button
                    onClick={handleChangePin}
                    className="text-xs font-semibold text-emerald-600 hover:text-emerald-700"
                  >
                    {pick('PIN ပြောင်းမည်', 'Change PIN', lang)}
                  </button>
                </div>
              )}
              <p className="text-[10px] text-slate-400 mt-2 leading-tight">
                {pick('🔒 PIN ကို PBKDF2-SHA256 ဖြင့် hash လုပ်ပြီး သိမ်းဆည်းပါသည် (plaintext မသိမ်းပါ)', '🔒 PIN is stored as PBKDF2-SHA256 hash (never as plaintext)', lang)}
              </p>
            </div>

            {/* [v7.6.53] Set-a-password card: Google users link an
                email/password credential to their EXISTING account.
                Guests have no account, so the card never shows for
                them. Password users see the already-set state with a
                reset-email path instead of a second link attempt. */}
            {user && !isGuest && (
              <div className="mt-4 p-4 rounded-xl bg-slate-50 border border-slate-200">
                <div className="flex items-center gap-1.5 mb-1">
                  <Mail className="w-4 h-4 text-slate-500" />
                  <div className="font-semibold text-sm text-slate-900">
                    {pick('Email + စကားဝှက် ဖြင့် ဝင်ခြင်း', 'Email + password sign-in', lang)}
                  </div>
                </div>
                {isPasswordUser || passwordJustSet ? (
                  <div>
                    <p className="text-[11px] text-slate-500 leading-relaxed flex items-start gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      <span>
                        {pickTpl('စကားဝှက် သတ်မှတ်ပြီးပါပြီ — Email + စကားဝှက်နဲ့လည်း ဝင်လို့ရပါတယ်။ အကောင့်: {0}', 'A password is set — you can also sign in with email + password. Account: {0}', lang, user.email || '')}
                      </span>
                    </p>
                    <div className="mt-3 flex justify-end">
                      <button
                        type="button"
                        id="btn-account-send-reset-email"
                        onClick={() => void handleSendPasswordResetEmail()}
                        disabled={setPasswordBusy}
                        className="px-3 py-2 rounded-xl bg-white border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer active:scale-95 disabled:opacity-50"
                      >
                        {pick('စကားဝှက်ပြောင်းမည် (Email ပို့မည်)', 'Change password (send email)', lang)}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div>
                    <p className="text-[11px] text-slate-500 leading-relaxed">
                      {pick('အခု Google နဲ့ပဲ ဝင်နေပါတယ်။ အောက်မှာ စကားဝှက် သတ်မှတ်ထားလိုက်ရင် Email + စကားဝှက်နဲ့လည်း ဝင်လို့ရပါပြီ — Google နဲ့လည်း ဆက်ဝင်လို့ရပါတယ်။', 'You currently sign in with Google only. Set a password below to also sign in with email + password — Google sign-in keeps working too.', lang)}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-1.5">
                      {pick('အကောင့်: ', 'Account: ', lang)}
                      <span className="font-semibold text-slate-700">{user.email || ''}</span>
                    </p>
                    <label className="block mt-3">
                      <span className="block text-[11px] font-semibold text-slate-600 mb-1">
                        {pick('စကားဝှက်အသစ် (အနည်းဆုံး ၆ လုံး)', 'New password (at least 6 characters)', lang)}
                      </span>
                      <span className="relative block">
                        <input
                          type={showNewPassword ? 'text' : 'password'}
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          autoComplete="new-password"
                          className="w-full px-3.5 py-2.5 pr-11 text-sm bg-white border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                        <button
                          type="button"
                          onClick={() => setShowNewPassword((v) => !v)}
                          aria-label={showNewPassword ? (pick('စကားဝှက် ဖျောက်မည်', 'Hide password', lang)) : (pick('စကားဝှက် ပြမည်', 'Show password', lang))}
                          className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                        >
                          {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </span>
                    </label>
                    <label className="block mt-2.5">
                      <span className="block text-[11px] font-semibold text-slate-600 mb-1">
                        {pick('စကားဝှက် အတည်ပြုခြင်း', 'Confirm password', lang)}
                      </span>
                      <span className="relative block">
                        <input
                          type={showConfirmPassword ? 'text' : 'password'}
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          autoComplete="new-password"
                          className="w-full px-3.5 py-2.5 pr-11 text-sm bg-white border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                        <button
                          type="button"
                          onClick={() => setShowConfirmPassword((v) => !v)}
                          aria-label={showConfirmPassword ? (pick('စကားဝှက် ဖျောက်မည်', 'Hide password', lang)) : (pick('စကားဝှက် ပြမည်', 'Show password', lang))}
                          className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                        >
                          {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </span>
                    </label>
                    <div className="mt-3 flex justify-end">
                      <button
                        type="button"
                        id="btn-account-set-password"
                        onClick={() => void handleSetPassword()}
                        disabled={setPasswordBusy}
                        className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors cursor-pointer active:scale-95 disabled:opacity-50"
                      >
                        {setPasswordBusy
                          ? (pick('လုပ်ဆောင်နေသည်…', 'Working…', lang))
                          : (pick('စကားဝှက် သတ်မှတ်မည်', 'Set password', lang))}
                      </button>
                    </div>
                  </div>
                )}
                {setPasswordMsg.text && (
                  <p
                    role="status"
                    className={`mt-3 p-3 rounded-xl border text-[11px] font-semibold leading-relaxed ${setPasswordMsg.type === 'success' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-rose-50 border-rose-200 text-rose-800'}`}
                  >
                    {setPasswordMsg.text}
                  </p>
                )}
              </div>
            )}

            {/* [phase6] Passkeys (Face ID / Touch ID / Security Key) card */}
            {!isGuest && user && (
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Fingerprint className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span className="font-bold text-sm text-slate-900">
                      {lang === 'my' ? 'Passkeys (Face ID / လက်ဗွေဖြင့် ဝင်ရောက်ခြင်း)' : 'Passkeys (Biometric Sign-In)'}
                    </span>
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 shrink-0">
                    {userPasskeys.length} {lang === 'my' ? 'ခု' : 'saved'}
                  </span>
                </div>

                <p className="text-[11px] text-slate-600 leading-relaxed">
                  {lang === 'my'
                    ? 'စကားဝှက် သို့မဟုတ် Google Popup မလိုဘဲ Face ID / Touch ID / Device PIN ဖြင့် လုံခြုံမြန်ဆန်စွာ ဝင်ရောက်နိုင်ရန် Passkey ထည့်သွင်းထားနိုင်ပါသည်။'
                    : 'Sign in quickly without passwords or popups using Face ID, Touch ID, Windows Hello, or a hardware key.'}
                </p>

                {!passkeySupportedHere ? (
                  <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
                    {lang === 'my'
                      ? 'Passkey ကို https://www.ngwesaryin.cc.cd (သို့မဟုတ် https://ngwesaryin.cc.cd) တွင်သာ ဖွင့်သုံးနိုင်ပါသည်။'
                      : 'Passkeys require https://www.ngwesaryin.cc.cd or https://ngwesaryin.cc.cd in a WebAuthn-capable browser.'}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={passkeyDeviceLabel}
                        onChange={(e) => setPasskeyDeviceLabel(e.target.value)}
                        maxLength={80}
                        placeholder={lang === 'my' ? 'စက်အမည် (ဥပမာ - My iPhone)' : 'Device label (e.g. My iPhone)'}
                        className="flex-1 min-w-0 px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                      <button
                        type="button"
                        id="btn-add-passkey"
                        onClick={() => void handleAddPasskey()}
                        disabled={passkeyBusy}
                        className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 disabled:opacity-50 shrink-0"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        <span>
                          {passkeyBusy
                            ? (lang === 'my' ? 'စစ်ဆေးနေသည်...' : 'Working...')
                            : (lang === 'my' ? 'Passkey အသစ် ထည့်မည်' : 'Add Passkey')}
                        </span>
                      </button>
                    </div>

                    {passkeysLoading ? (
                      <div className="text-[11px] text-slate-400">
                        {lang === 'my' ? 'Passkeys များ ဖတ်နေသည်...' : 'Loading passkeys...'}
                      </div>
                    ) : userPasskeys.length > 0 ? (
                      <div className="space-y-1.5">
                        {userPasskeys.map((pk) => (
                          <div
                            key={pk.credId}
                            className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="font-bold text-slate-800 truncate flex items-center gap-1.5">
                                <span>{pk.deviceLabel || 'Passkey Device'}</span>
                                {pk.credentialBackedUp && (
                                  <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                                    Synced
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] text-slate-400">
                                {pk.lastUsedAt
                                  ? `${lang === 'my' ? 'နောက်ဆုံးသုံး' : 'Last used'}: ${new Date(pk.lastUsedAt).toLocaleDateString('en-GB')}`
                                  : ''}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleRemovePasskey(pk.credId)}
                              disabled={passkeyBusy}
                              aria-label="Remove passkey"
                              className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer shrink-0 disabled:opacity-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                )}

                {passkeyMsg.text && (
                  <p
                    role="status"
                    className={`p-2.5 rounded-xl border text-[11px] font-semibold leading-relaxed ${passkeyMsg.type === 'success' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-rose-50 border-rose-200 text-rose-800'}`}
                  >
                    {passkeyMsg.text}
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {/* Admin Control Center Banner */}
        {isAdmin && onOpenAdminPanel && (
          <div className="mt-5 p-4 rounded-2xl bg-gradient-to-r from-purple-900 via-indigo-950 to-slate-900 text-white flex items-center justify-between gap-3 shadow-md border border-purple-600/40">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-2xl bg-purple-500/20 border border-purple-400/30 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5 text-purple-300" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h4 className="font-extrabold text-xs sm:text-sm text-white truncate">
                    {t('account.adminCenter', lang)}
                  </h4>
                  <span className="px-2 py-0.2 rounded-full text-[9px] font-bold bg-purple-500/30 text-purple-200 border border-purple-400/30">
                    Dashboard
                  </span>
                </div>
                <p className="text-[11px] text-purple-200/80 truncate">
                  {pick('Quota Dashboard၊ Activation Codes နှင့် စနစ် စီမံခန့်ခွဲမှု', 'Quota metrics, activation codes & broadcast', lang)}
                </p>
              </div>
            </div>

            <button
              type="button"
              id="btn-account-admin-panel"
              onClick={() => {
                onClose();
                onOpenAdminPanel();
              }}
              className="px-3.5 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 active:scale-95 text-white font-bold text-xs transition-all cursor-pointer shrink-0 shadow-xs flex items-center gap-1.5"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>{pick('ဖွင့်မည်', 'Open', lang)}</span>
            </button>
          </div>
        )}

        {/* PWA Install Option */}
        <div className="mt-5 p-4 rounded-2xl bg-gradient-to-r from-emerald-50 to-teal-50 border border-emerald-200/80 flex items-center justify-between gap-3">
          <div className="space-y-0.5 min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-950">
              <Smartphone className="w-4 h-4 text-emerald-600" />
              <span>
                {pick('ဖုန်း/ကွန်ပျူတာထဲတွင် App အဖြစ် ထည့်သွင်းမည်', 'Install App on Phone / PC', lang)}
              </span>
            </div>
            <div className="text-[11px] text-emerald-800/80">
              {pick('Play Store မလိုဘဲ Native App ကဲ့သို့ ဖွင့်လှစ်အသုံးပြုနိုင်ပါသည်', 'Install as standalone PWA app for 1-tap fast access', lang)}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              onClose();
              window.dispatchEvent(new CustomEvent('open-pwa-install'));
            }}
            className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-all shadow-xs cursor-pointer shrink-0 flex items-center gap-1.5 active:scale-95"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{pick('App သွင်းမည်', 'Install', lang)}</span>
          </button>
        </div>

        {/* User Guide Banner */}
        {onOpenUserGuide && (
          <div className="mt-5 p-4 rounded-2xl bg-gradient-to-r from-emerald-900 via-teal-900 to-slate-900 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm border border-emerald-700/50">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center shrink-0">
                <BookOpen className="w-5 h-5 text-emerald-400" />
              </div>
              <div className="min-w-0">
                <h4 className="font-bold text-xs sm:text-sm text-white">
                  {pick('အသုံးပြုပုံ လမ်းညွှန်နှင့် Features များ', 'User Guide & App Features', lang)}
                </h4>
                <p className="text-[11px] text-slate-300">
                  {pick('အက်ပလီကေးရှင်း၏ လုပ်ဆောင်ချက်များအား အသေးစိတ် လေ့လာရန်', 'Learn how to use cash flow, debt, budgets & multi-wallets', lang)}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenUserGuide();
              }}
              className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-xs transition-all cursor-pointer shrink-0 text-center shadow-xs active:scale-95"
            >
              {pick('လမ်းညွှန် ကြည့်မည်', 'View Guide', lang)}
            </button>
          </div>
        )}

        {/* Privacy Policy Banner */}
        {onOpenPrivacy && (
          <div className="mt-5 p-4 rounded-2xl bg-slate-900 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5 text-emerald-400" />
              </div>
              <div className="min-w-0">
                <h4 className="font-bold text-xs sm:text-sm text-white">
                  {pick('ဒေတာ လုံခြုံရေးနှင့် သီးသန့်မူဝါဒများ', 'Data Privacy Policy & Disclaimer', lang)}
                </h4>
                <p className="text-[11px] text-slate-300">
                  {pick('Google Cloud လုံခြုံရေးနှင့် ဒေတာ အာမခံချက်များကို ဖတ်ရှုရန်', 'View privacy rights, encryption guarantees, and disclaimers', lang)}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenPrivacy();
              }}
              className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs transition-all cursor-pointer shrink-0 text-center border border-white/20 active:scale-95"
            >
              {pick('ဖတ်ရှုမည်', 'View Policy', lang)}
            </button>
          </div>
        )}

        {/* Language Selector */}
        {onToggleLang && (
          <div className="mt-5 p-4 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-2xl bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center justify-center shrink-0">
                <Globe className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="font-bold text-sm text-slate-900 truncate">
                  {t('account.languageSection', lang)}
                </div>
                <div className="text-xs text-slate-500 truncate">
                  {getLocaleMeta(lang).flag} {getLocaleMeta(lang).nativeLabel}
                </div>
              </div>
            </div>
            <button
              type="button"
              id="btn-account-language"
              onClick={() => {
                onClose();
                onToggleLang();
              }}
              className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 font-bold text-xs transition-all cursor-pointer shrink-0 shadow-2xs active:scale-95 whitespace-nowrap"
            >
              {t('common.languageLabel', lang)}
            </button>
          </div>
        )}

        {/* Version Info */}
        {onOpenVersionHistory && (
          <div className="mt-5 p-4 rounded-2xl bg-gradient-to-r from-purple-50 via-indigo-50 to-slate-50 border border-purple-200/80 flex flex-wrap items-center justify-between gap-3 shadow-2xs">
            {/* [v7.6.75 6-F3] Re-balanced: the text column needs room
                at 390px, so it takes a 240px basis and the button
                wraps below on narrow widths instead of squeezing
                the title into a word stack. Same card, same order,
                single row again once the modal is wide enough. */}
            <div className="flex grow shrink basis-60 items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-2xl bg-purple-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                <History className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 min-w-0">
                  {/* [v7.6.75 6-F3] No clipping class: the full title
                      must read at 390px — it wraps instead. */}
                  <span className="font-bold text-sm text-slate-900 leading-snug min-w-0">
                    {pick('ဗားရှင်းမှတ်တမ်းနှင့် ပြင်ဆင်မှုများ', 'Version History & Changelog', lang)}
                  </span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-purple-600 text-white shadow-2xs shrink-0">
                    {CURRENT_APP_VERSION}
                  </span>
                </div>
                {/* [v7.6.75 6-F3] Subtitle wraps instead of being cut off. */}
                <div className="text-xs text-slate-500 leading-relaxed">
                  {pick('စတင်ချိန်မှစ၍ ပြင်ဆင်ခဲ့သမျှ Version မှတ်တမ်းများ', 'Track all releases and system updates from day 1', lang)}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenVersionHistory();
              }}
              className="px-3.5 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs transition-all cursor-pointer shrink-0 shadow-xs active:scale-95 whitespace-nowrap"
            >
              {pick('မှတ်တမ်းကြည့်မည်', 'View History', lang)}
            </button>
          </div>
        )}

        {/* Danger Zone */}
        {onClearAllData && (
          <div className="mt-6 pt-5 border-t border-slate-200">
            <div className="flex items-center gap-2 mb-3">
              <Trash2 className="w-4 h-4 text-rose-600" />
              <h3 className="text-xs font-bold text-rose-600 uppercase tracking-wider">
                {pick('ဒေတာ စီမံခန့်ခွဲမှု (Danger Zone)', 'Data Management (Danger Zone)', lang)}
              </h3>
            </div>
            <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-bold text-sm text-slate-900 flex items-center gap-1.5">
                    <span>{pick('ဒေတာအားလုံး ဖျက်မည်', 'Clear All Data', lang)}</span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-200/80 text-rose-800 shrink-0">
                      Reset
                    </span>
                  </div>
                  <div className="text-xs text-slate-600 mt-1 leading-relaxed max-w-xs">
                    {pick('စာရင်းများ၊ အကြွေးစာရင်းများနှင့် စိတ်ကြိုက်ကဏ္ဍများကို ဖျက်မည်။ (Cash ပိုက်ဆံအိတ်တစ်ခုသာ ကျန်ရှိမည်)', 'Reset all transactions, debts, and custom categories. (Keeps Cash wallet only)', lang)}
                  </div>
                </div>
                <button
                  type="button"
                  id="btn-account-clear-all-data"
                  onClick={() => {
                    onClearAllData();
                    onClose();
                  }}
                  className="px-4 py-2.5 bg-rose-600 hover:bg-rose-700 active:scale-95 text-white text-xs font-bold rounded-xl shadow-xs transition-all shrink-0 flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{pick('ဒေတာဖျက်မည်', 'Clear Data', lang)}</span>
                </button>
              </div>
            </div>

            {/* [v7.5.56] Delete account (signed-in users only; guests have
                no account to delete). Confirm step first; password users
                then type their password inline; Google users are
                re-authed with a popup. Success is shown only when
                deleteAccount() returns success. */}
            {!isGuest && user && (
              <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 mt-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-bold text-sm text-slate-900 flex items-center gap-1.5">
                      <span>{pick('အကောင့် ဖျက်မည်', 'Delete Account', lang)}</span>
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-200/80 text-rose-800 shrink-0">
                        {pick('အပြီးတိုင်', 'Permanent', lang)}
                      </span>
                    </div>
                    <div className="text-xs text-slate-600 mt-1 leading-relaxed max-w-xs">
                      {lang === 'my'
                        ? 'အတည်ပြုပြီးသည်နှင့် အကောင့်ကို ချက်ချင်း ယာယီပိတ်သိမ်း (Deactivate) မည်ဖြစ်ပြီး ၉၀ ရက် စောင့်ဆိုင်းကာလ ပြည့်မြောက်မှသာ ကိုယ်ပိုင်ဒေတာအားလုံး အပြီးတိုင် ဖျက်သိမ်းပါမည် (၉၀ ရက်အတွင်း ပြန်လည်ဝင်ရောက်၍ ပြန်ဖွင့်နိုင်သည်)။'
                        : 'Deactivates your account immediately for a 90-day grace period before permanent erasure (log back in within 90 days to restore). Transfer shared ledgers with active members first.'}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 mt-2">
                      {onOpenPrivacy && (
                        <button
                          type="button"
                          id="btn-account-deletion-policy"
                          onClick={() => {
                            onClose();
                            onOpenPrivacy();
                          }}
                          className="text-[11px] font-bold text-rose-700 hover:text-rose-900 underline cursor-pointer"
                        >
                          {lang === 'my' ? 'အကောင့်ဖျက်သိမ်းခြင်း မူဝါဒ ဖတ်ရန်' : 'Read Account Deletion Policy'}
                        </button>
                      )}
                      {onExportJson && (
                        <button
                          type="button"
                          onClick={onExportJson}
                          className="text-[11px] font-semibold text-slate-700 hover:text-slate-900 underline cursor-pointer"
                        >
                          {lang === 'my' ? 'မဖျက်မီ JSON Export ကူးမည်' : 'Export JSON Backup First'}
                        </button>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    id="btn-account-delete-account"
                    onClick={handleDeleteAccountClick}
                    disabled={deletingAccount}
                    className="px-4 py-2.5 bg-rose-700 hover:bg-rose-800 active:scale-95 text-white text-xs font-bold rounded-xl shadow-xs transition-all shrink-0 flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{deletingAccount ? (pick('ဖျက်နေသည်...', 'Deleting...', lang)) : (pick('အကောင့်ဖျက်မည်', 'Delete Account', lang))}</span>
                  </button>
                </div>
                {!isPasswordUser && userPasskeys.length > 0 && passkeySupportedHere && (
                  <div className="mt-2.5 flex justify-end">
                    <button
                      type="button"
                      id="btn-delete-via-passkey"
                      disabled={deletingAccount}
                      onClick={() => {
                        if (
                          window.confirm(
                            lang === 'my'
                              ? 'Passkey (Face ID / Touch ID) ဖြင့် အတည်ပြု၍ အကောင့်ကို ၉၀ ရက် Deactivate လုပ်မည်လား?'
                              : 'Confirm with your Passkey (Face ID / Touch ID) to deactivate your account for the 90-day hold?',
                          )
                        ) {
                          void handleDeleteAccount(undefined, soloSharedWalletsConfirmList.length > 0, true);
                        }
                      }}
                      className="text-[11px] font-bold text-rose-700 hover:text-rose-900 underline inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <Fingerprint className="w-3.5 h-3.5" />
                      <span>{lang === 'my' ? 'Google Popup မရပါက Passkey ဖြင့် အတည်ပြုဖျက်မည်' : 'Confirm deletion using Passkey instead'}</span>
                    </button>
                  </div>
                )}
                {showDeletePassword && (
                  <div className="mt-3 pt-3 border-t border-rose-200 space-y-2">
                    <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">
                      {pick('အတည်ပြုရန် သင့်စကားဝှက် ရိုက်ထည့်ပါ', 'Enter your password to confirm', lang)}
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="password"
                        value={deletePassword}
                        onChange={(e) => setDeletePassword(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && deletePassword) void handleDeleteAccount(deletePassword, soloSharedWalletsConfirmList.length > 0);
                        }}
                        placeholder={pick('စကားဝှက်', 'Password', lang)}
                        autoComplete="current-password"
                        className="flex-1 min-w-0 px-3 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-rose-500 bg-white"
                      />
                      <button
                        type="button"
                        onClick={() => void handleDeleteAccount(deletePassword, soloSharedWalletsConfirmList.length > 0)}
                        disabled={!deletePassword || deletingAccount}
                        className="px-3 py-1.5 bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold rounded-lg disabled:opacity-50 cursor-pointer shrink-0"
                      >
                        {pick('အတည်ပြုပြီး ဖျက်မည်', 'Confirm Delete', lang)}
                      </button>
                    </div>
                  </div>
                )}
                {deleteMsg.text && (
                  <div className={`mt-3 text-xs p-2.5 rounded-lg break-words space-y-2 ${deleteMsg.type === 'success' ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-100 text-rose-800'}`}>
                    <div>{deleteMsg.text}</div>
                    {blockedSharedWallets.length > 0 && onNavigateToWallets && (
                      <button
                        type="button"
                        id="btn-go-transfer-ownership"
                        onClick={() => {
                          onNavigateToWallets();
                        }}
                        className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold cursor-pointer inline-flex items-center gap-1"
                      >
                        {lang === 'my' ? 'ပိုင်ဆိုင်မှု လွှဲပြောင်းရန် ပိုက်ဆံအိတ်များသို့ သွားမည် →' : 'Go to Wallets to Transfer Ownership →'}
                      </button>
                    )}
                    {soloSharedWalletsConfirmList.length > 0 && (
                      <button
                        type="button"
                        id="btn-confirm-solo-shared-delete"
                        disabled={deletingAccount}
                        onClick={() => {
                          if (isPasswordUser && !deletePassword) {
                            setShowDeletePassword(true);
                            return;
                          }
                          void handleDeleteAccount(deletePassword || undefined, true);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-[11px] font-bold cursor-pointer disabled:opacity-60"
                      >
                        {lang === 'my'
                          ? 'Solo Shared Ledger များကိုပါ ဖျက်သိမ်းပြီး အကောင့်ပိတ်မည်'
                          : 'Confirm Delete Solo Workspaces & Deactivate Account'}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* [v7.5.55 E11] PIN setup (two-step + weak-PIN rejection). */}
      <PinSetupModal
        isOpen={isPinSetupOpen}
        onClose={() => setIsPinSetupOpen(false)}
        lang={lang}
        isGuest={isGuest}
        onLinkAccount={
          onOpenLoginScreen
            ? () => {
                setIsPinSetupOpen(false);
                onClose();
                onOpenLoginScreen();
              }
            : undefined
        }
        onSavePin={(pinHash, pinSalt) => {
          onUpdatePinSettings?.(
            pinSettings?.isEnabled
              ? { ...pinSettings, pin: pinHash, pinSalt }
              : { isEnabled: true, pin: pinHash, pinSalt, requireOnStart: true }
          );
        }}
      />

      {/* [v7.5.55 E11] Verify the CURRENT PIN before change/disable. */}
      {pinVerifyFor && pinSettings?.pin && (
        <PinLockScreen
          pinHash={pinSettings.pin}
          pinSalt={pinSettings.pinSalt || ''}
          lang={lang}
          onUnlock={handleCurrentPinVerified}
          onForgotPin={() => {
            setPinVerifyFor(null);
            setPinError(
              pick('PIN မေ့နေပါက အက်ပ်ကို လော့ခ်ချပြီး Forgot PIN မှ ပြန်ဝင်ပါ', 'If you forgot the PIN, lock the app and use Forgot PIN from the lock screen.', lang)
            );
          }}
        />
      )}
    </div>
  );
};