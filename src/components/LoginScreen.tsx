import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  AlertCircle,
  Loader2,
  X,
  ArrowRight,
  ExternalLink,
  Mail,
  Lock,
  User as UserIcon,
  Eye,
  EyeOff,
  CheckCircle2,
  Copy,
  Check,
  Globe,
  Fingerprint,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { FortuneLogo, LogoStyle } from './FortuneLogo';
import { PublicLandingOverview } from './PublicLandingOverview';
import { getAuthErrorDetails, validateEmailAuthInput } from '../utils/authErrorMapper';
import { getRuntimeAppUrl } from '../lib/appUrl';
import {
  cancelPendingPasskeyCeremony,
  isConditionalPasskeySupported,
  isPasskeySupportedOnCurrentHost,
} from '../lib/passkeyService';
import { formatPasskeyActionError } from '../utils/passkeyError';
import {
  clearSavedLoginPreference,
  readSavedLoginPreference,
  writeSavedLoginPreference,
} from '../lib/savedLoginCookie';
import type { Lang } from '../utils/i18n';
import { pick, pickTpl } from '../utils/i18nText';

interface LoginScreenProps {
  lang: Lang;
  onToggleLang?: () => void;
  allowClose?: boolean;
  onClose?: () => void;
  logoStyle?: LogoStyle;
  onOpenPrivacy?: () => void;
  onOpenUserGuide?: () => void;
  hideGuestOption?: boolean;
  isForgotPinMode?: boolean;
  lockedEmail?: string | null;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  lang,
  onToggleLang,
  allowClose = false,
  onClose,
  logoStyle = 'pixiu',
  onOpenPrivacy,
  onOpenUserGuide,
  hideGuestOption = false,
  isForgotPinMode = false,
  lockedEmail = null,
}) => {
  const {
    loginWithGoogle,
    loginWithEmail,
    signupWithEmail,
    loginWithPasskey,
    resetPassword,
    reauthenticateCurrentUser,
    continueAsGuest,
    linkGoogleAndPasswordOnEmailCollision,
    isSyncing,
  } = useAuth();

  const initialSaved = readSavedLoginPreference();

  // [v7.5.60 G-S1] Default to Sign In — most visitors are returning users.
  const [isSignUp, setIsSignUp] = useState(false);
  const [email, setEmail] = useState(() => lockedEmail || (initialSaved.rememberMe ? initialSaved.email || '' : ''));
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [saveLogin, setSaveLogin] = useState<boolean>(() => initialSaved.rememberMe);
  const [savedCookieHint, setSavedCookieHint] = useState(() =>
    !isForgotPinMode && initialSaved.rememberMe && initialSaved.email
      ? { email: initialSaved.email, lastMethod: initialSaved.lastMethod, hasPasskey: initialSaved.hasPasskey }
      : null,
  );

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showNewTabOption, setShowNewTabOption] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [passkeySubmitting, setPasskeySubmitting] = useState(false);
  const [resetMsg, setResetMsg] = useState<string | null>(null);
  const [resetSending, setResetSending] = useState(false);

  const isInIframe = typeof window !== 'undefined' && window.self !== window.top;
  const isPublicHomepage = !allowClose && !isForgotPinMode;
  const appUrl = getRuntimeAppUrl();
  const passkeySupported = isPasskeySupportedOnCurrentHost();
  const isPagesDevHost =
    typeof window !== 'undefined' &&
    window.location?.hostname?.toLowerCase() === 'ngwesaryin.pages.dev';

  // Passive WebAuthn Conditional UI autofill while on Sign In mode
  useEffect(() => {
    if (isSignUp || isForgotPinMode || !passkeySupported) return;
    let active = true;

    isConditionalPasskeySupported()
      .then((available) => {
        if (!available || !active) return;
        return loginWithPasskey({ useBrowserAutofill: true, rememberMe: saveLogin }).then((res) => {
          if (active && res.success && onClose) {
            onClose();
          }
        });
      })
      .catch(() => {});

    return () => {
      active = false;
      cancelPendingPasskeyCeremony();
    };
    // Run only when sign-in mode / host passkey support flips
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSignUp, isForgotPinMode, passkeySupported]);

  const formatAuthError = (err: any): string => {
    const details = getAuthErrorDetails(err, lang);
    if (details.isIframeRelated || details.isVpnRelated) setShowNewTabOption(true);
    return `${details.title}: ${details.message}`;
  };

  const handleToggleSaveLogin = (checked: boolean) => {
    setSaveLogin(checked);
    writeSavedLoginPreference({ rememberMe: checked });
    if (!checked) {
      setSavedCookieHint(null);
    }
  };

  const handleForgetSavedCookie = () => {
    clearSavedLoginPreference(true);
    setSavedCookieHint(null);
    if (!lockedEmail) setEmail('');
  };

  const handlePasskeySignIn = async () => {
    setErrorMsg(null);
    setShowNewTabOption(false);
    cancelPendingPasskeyCeremony();
    setPasskeySubmitting(true);
    try {
      const res = await loginWithPasskey({ useBrowserAutofill: false, rememberMe: saveLogin });
      if (res.success) {
        if (onClose) onClose();
        return;
      }
      setErrorMsg(formatPasskeyActionError(res.error, lang, 'login'));
    } finally {
      setPasskeySubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setShowNewTabOption(false);
    cancelPendingPasskeyCeremony();
    setSubmitting(true);
    try {
      if (isForgotPinMode && lockedEmail) {
        const res = await reauthenticateCurrentUser();
        if (!res.success) {
          const mappedCode =
            res.error === 'REAUTH_CANCELLED'
              ? 'auth/popup-closed-by-user'
              : res.error === 'NETWORK_ERROR'
              ? 'auth/network-request-failed'
              : 'auth/unknown';
          setErrorMsg(formatAuthError({ code: mappedCode }));
          return;
        }
        if (onClose) onClose();
        return;
      }
      await loginWithGoogle({ rememberMe: saveLogin });
      if (onClose) onClose();
    } catch (err: any) {
      setErrorMsg(formatAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    const effectiveEmail = (isForgotPinMode && lockedEmail ? lockedEmail : email).trim();
    if (!effectiveEmail || !password) {
      setErrorMsg(pick('အီးမေးလ်နှင့် စကားဝှက် ဖြည့်စွက်ပေးပါ', 'Please enter email and password', lang));
      return;
    }
    const clientError = validateEmailAuthInput(email, password, isSignUp);
    if (clientError) {
      setErrorMsg(formatAuthError({ code: clientError }));
      return;
    }
    setErrorMsg(null);
    cancelPendingPasskeyCeremony();
    setSubmitting(true);
    try {
      if (isForgotPinMode && lockedEmail) {
        const res = await reauthenticateCurrentUser(password);
        if (!res.success) {
          const mappedCode =
            res.error === 'WRONG_PASSWORD'
              ? 'auth/wrong-password'
              : res.error === 'NETWORK_ERROR'
              ? 'auth/network-request-failed'
              : 'auth/unknown';
          setErrorMsg(formatAuthError({ code: mappedCode }));
          return;
        }
        if (onClose) onClose();
        return;
      }
      if (isSignUp) {
        try {
          await signupWithEmail(effectiveEmail, password, displayName.trim(), { rememberMe: saveLogin });
        } catch (signUpErr: any) {
          if (signUpErr?.code === 'auth/account-exists-with-google-unlinked') {
            const linkRes = await linkGoogleAndPasswordOnEmailCollision(effectiveEmail, password);
            if (!linkRes.success) {
              setErrorMsg(formatAuthError({ code: linkRes.errorCode || 'auth/account-exists-with-google-unlinked' }));
              return;
            }
            if (onClose) onClose();
            return;
          }
          throw signUpErr;
        }
      } else {
        await loginWithEmail(effectiveEmail, password, { rememberMe: saveLogin });
      }
      if (onClose) onClose();
    } catch (err: any) {
      setErrorMsg(formatAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleGuestContinue = () => {
    cancelPendingPasskeyCeremony();
    continueAsGuest();
    if (onClose) onClose();
  };

  const openInNewTab = () => {
    window.open(window.location.href, '_blank', 'noopener,noreferrer');
  };

  const handleForgotPassword = async () => {
    setErrorMsg(null);
    setResetMsg(null);
    if (!email.trim()) {
      setErrorMsg(
        pick('အရင် အထက်က Email အကွက်မှာ သင့်အီးမေးလ်ကို ရိုက်ထည့်ပါ၊ ပြီးမှ "စကားဝှက် မေ့သွားပြီ" ကို နှိပ်ပါ။', 'Enter your email in the field above first, then tap "Forgot password?".', lang),
      );
      return;
    }
    // [v7.7.2 B-09] Validate the format first, and answer neutrally:
    // the old success-vs-"no account" pair enumerated registered
    // emails. user-not-found now gets the SAME neutral message.
    const formatError = validateEmailAuthInput(email.trim(), 'reset-check', false);
    if (formatError === 'auth/invalid-email') {
      setErrorMsg(formatAuthError({ code: 'auth/invalid-email' }));
      return;
    }
    const neutralMsg = () =>
      pickTpl('ဤ Email ဖြင့် အကောင့်ရှိပါက စကားဝှက် ပြန်လည်သတ်မှတ်ရန် Email ကို {0} သို့ ပို့လိုက်ပါပြီ။ Email မရောက်လျှင် Spam / Junk Folder ကို စစ်ပါ၊ Email လိပ်စာ မှန်မမှန် ပြန်စစ်ပါ။', 'If an account exists for {0}, a password-reset email was sent. If it doesn\'t arrive, check your Spam / Junk folder and verify the email address.', lang, email.trim());
    setResetSending(true);
    try {
      await resetPassword(email.trim());
      setResetMsg(neutralMsg());
    } catch (err: any) {
      if (String(err?.code || '').includes('user-not-found')) {
        setResetMsg(neutralMsg());
      } else {
        setErrorMsg(formatAuthError(err));
      }
    } finally {
      setResetSending(false);
    }
  };

  const handleCopyOfficialLink = () => {
    navigator.clipboard?.writeText(appUrl).then(() => {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    }).catch(() => {});
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col justify-between selection:bg-violet-600 selection:text-white relative px-4 py-5 sm:py-8">
      {/* Top Bar */}
      <header className={`${isPublicHomepage ? 'max-w-6xl' : 'max-w-md'} w-full mx-auto flex flex-wrap items-center justify-between gap-3 pb-4`}>
        <div className="flex items-center gap-2.5">
          <FortuneLogo size="sm" style={logoStyle} />
          <div>
            <span className="font-black text-base text-slate-900 tracking-tight">
              NgweSarYin
            </span>
            <span className="ml-1.5 text-xs font-semibold text-violet-700">
              (ငွေစာရင်း)
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {isPublicHomepage && (
            <a
              href="/privacy"
              className="px-3 py-2 text-xs font-semibold rounded-lg text-violet-800 hover:bg-violet-50 bg-white border border-violet-200 transition-colors min-h-[36px] inline-flex items-center"
            >
              {pick('Privacy Policy', 'Privacy Policy', lang)}
            </a>
          )}
          {onToggleLang && (
            <button
              type="button"
              onClick={onToggleLang}
              className="px-3 py-2 text-xs font-semibold rounded-lg text-slate-700 hover:bg-slate-100 bg-white border border-slate-200 transition-colors cursor-pointer active:scale-95 shadow-2xs min-h-[36px]"
            >
              🌐 {pick('ဘာသာစကား', 'Language', lang)}
            </button>
          )}
          {allowClose && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
      </header>

      {/* Main Content: Public Overview (no login needed) + Authentication Card */}
      <div
        className={
          isPublicHomepage
            ? 'max-w-6xl w-full mx-auto my-auto py-2 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start'
            : 'max-w-md w-full mx-auto my-auto py-4'
        }
      >
        {isPublicHomepage && (
          <div className="lg:col-span-7">
            <PublicLandingOverview
              lang={lang}
              onContinueAsGuest={hideGuestOption ? undefined : handleGuestContinue}
              onOpenPrivacy={onOpenPrivacy}
              onOpenUserGuide={onOpenUserGuide}
            />
          </div>
        )}

        <div id="auth-panel" className={isPublicHomepage ? 'lg:col-span-5 max-w-md w-full mx-auto lg:mx-0 scroll-mt-4' : ''}>
        <div className="bg-white rounded-3xl border border-slate-200/80 p-6 sm:p-7 shadow-sm space-y-5">
          {/* Logo & Headline */}
          <div className="text-center">
            <div className="inline-flex p-2.5 rounded-2xl bg-violet-50 text-violet-700 mb-2.5 border border-violet-200">
              <FortuneLogo size="md" style={logoStyle} />
            </div>
            <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
              {pick('NgweSarYin (ငွေစာရင်း) သို့ ဝင်ရောက်ပါ', 'Welcome to NgweSarYin', lang)}
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-1 font-normal leading-relaxed">
              {pick('ဝင်ငွေ၊ ထွက်ငွေနှင့် အကြွေးစာရင်းများကို စိတ်ချလုံခြုံစွာ စီမံခန့်ခွဲပါ', 'Manage your income, expenses, and debts securely', lang)}
            </p>
            <p className="mt-1.5 text-[11px] sm:text-xs font-semibold text-amber-700 leading-relaxed">
              {pick('🎁 အကောင့်သစ်များ — Premium ၃ လ အခမဲ့ စမ်းသုံးနိုင်ပါသည်', '🎁 New accounts get 3 months of Premium free', lang)}
            </p>
          </div>

          {isForgotPinMode && (
            <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-950 leading-relaxed">
              {lockedEmail ? (
                <span>
                  {lang === 'my'
                    ? `🔒 PIN ပြန်လည်သတ်မှတ်ရန် ယခုအကောင့် (${lockedEmail}) ဖြင့်သာ ပြန်လည်အတည်ပြုဝင်ရောက်ပါ။`
                    : `🔒 Re-authenticate as ${lockedEmail} to verify your identity and clear the forgotten PIN.`}
                </span>
              ) : (
                <span>
                  {lang === 'my'
                    ? '🔒 PIN အဟောင်းကို ကျော်လွန်ရန် Google သို့မဟုတ် Email အကောင့်ဖြင့် ဝင်ရောက်ပါ။'
                    : '🔒 Sign in with a Google or Email account to unlock and reset the forgotten PIN.'}
                </span>
              )}
            </div>
          )}

          {/* Saved Login Cookie Banner (returning users) */}
          {savedCookieHint && (
            <div className="px-3.5 py-2.5 rounded-2xl bg-violet-50/70 border border-violet-200/80 flex items-center justify-between gap-2 text-xs">
              <div className="min-w-0">
                <div className="text-[10px] font-bold text-violet-700 uppercase tracking-wider">
                  {lang === 'my' ? 'သိမ်းဆည်းထားသော အကောင့်' : 'Saved Account'}
                </div>
                <div className="font-semibold text-slate-800 truncate">{savedCookieHint.email}</div>
              </div>
              <button
                type="button"
                onClick={handleForgetSavedCookie}
                className="text-[11px] font-bold text-slate-500 hover:text-rose-700 underline shrink-0 cursor-pointer"
              >
                {lang === 'my' ? 'ဖယ်ရှားမည်' : 'Forget'}
              </button>
            </div>
          )}

          {/* Sign In / Create Account Mode Switcher */}
          {!isForgotPinMode && (
            <div className="grid grid-cols-2 p-1 rounded-2xl bg-slate-100 border border-slate-200/70">
              <button
                type="button"
                onClick={() => {
                  setIsSignUp(false);
                  setErrorMsg(null);
                  setResetMsg(null);
                }}
                className={`py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  !isSignUp
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {lang === 'my' ? 'အကောင့်ဝင်မည်' : 'Sign In'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsSignUp(true);
                  setErrorMsg(null);
                  setResetMsg(null);
                }}
                className={`py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  isSignUp
                    ? 'bg-white text-violet-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {lang === 'my' ? 'အကောင့်သစ်ဖွင့်ရန်' : 'Create Account'}
              </button>
            </div>
          )}

          {/* Primary Passwordless Passkey Action (Sign In mode on supported host) */}
          {!isSignUp && !isForgotPinMode && (
            passkeySupported ? (
              <button
                type="button"
                id="btn-passkey-login"
                onClick={() => void handlePasskeySignIn()}
                disabled={passkeySubmitting || submitting || isSyncing}
                className="w-full py-3 px-4 rounded-2xl bg-violet-50 hover:bg-violet-100/80 border border-violet-200 text-violet-900 font-bold text-xs sm:text-sm flex items-center justify-center gap-2.5 transition-all cursor-pointer active:scale-98 disabled:opacity-60"
              >
                {passkeySubmitting ? (
                  <Loader2 className="w-4 h-4 animate-spin text-violet-700" />
                ) : (
                  <Fingerprint className="w-4 h-4 text-violet-700 shrink-0" />
                )}
                <span>
                  {lang === 'my'
                    ? 'Face ID / Touch ID / Passkey ဖြင့် ဝင်မည်'
                    : 'Sign in with Passkey (Face ID / Touch ID)'}
                </span>
              </button>
            ) : isPagesDevHost ? (
              <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 text-center">
                {lang === 'my'
                  ? 'Passkey ဖြင့် ဝင်ရောက်ရန် Official domain (https://www.ngwesaryin.cc.cd) မှ ဖွင့်ပါ။'
                  : 'For Passkey sign-in, open https://www.ngwesaryin.cc.cd.'}
              </div>
            ) : null
          )}

          {/* Error Banner */}
          {errorMsg && (
            <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-xs text-rose-900">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
                <div className="flex-1 font-medium leading-relaxed">{errorMsg}</div>
              </div>
              {(showNewTabOption || isInIframe) && (
                <button
                  type="button"
                  onClick={openInNewTab}
                  className="mt-2.5 w-full py-2 px-3 bg-white border border-rose-200 hover:border-rose-300 text-rose-900 font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-rose-700" />
                  <span>
                    {pick('🚀 Tab အသစ်တွင် သီးသန့်ဖွင့်၍ Google ဝင်ရောက်မည်', 'Open App in New Tab for Google Sign In', lang)}
                  </span>
                </button>
              )}
            </div>
          )}

          {/* Email Form (with WebAuthn Conditional UI autofill support) */}
          <form onSubmit={handleEmailAuth} noValidate className="space-y-3.5">
            {isSignUp && (
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {pick('သင့်အမည်', 'Full Name', lang)}
                </label>
                <div className="relative">
                  <UserIcon className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => {
                      setDisplayName(e.target.value);
                        setErrorMsg(null);
                    }}
                    placeholder={pick('ဥပမာ - မောင်မောင်', 'e.g. John Doe', lang)}
                    className="w-full pl-10 pr-3 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-violet-500 focus:outline-none"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {pick('အီးမေးလ်လိပ်စာ', 'Email Address', lang)}
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="email"
                  required
                  autoComplete="username webauthn"
                  readOnly={Boolean(isForgotPinMode && lockedEmail)}
                  value={isForgotPinMode && lockedEmail ? lockedEmail : email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                      setErrorMsg(null);
                  }}
                  placeholder="yourname@gmail.com"
                  className={`w-full pl-10 pr-3 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-violet-500 focus:outline-none ${
                    isForgotPinMode && lockedEmail ? 'bg-slate-100 text-slate-600 cursor-not-allowed' : ''
                  }`}
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {pick('စကားဝှက်', 'Password', lang)}
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete={isSignUp ? 'new-password' : 'current-password webauthn'}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                      setErrorMsg(null);
                  }}
                  placeholder={lang === 'my' ? 'အနည်းဆုံး ၈ လုံး' : 'At least 8 characters'}
                  className="w-full pl-10 pr-10 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-violet-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Save Login Cookie & Persistence Toggle + Forgot Password */}
            {!isForgotPinMode && (
              <div className="flex items-center justify-between gap-2 pt-0.5">
                <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
                  <input
                    id="chk-save-login"
                    type="checkbox"
                    checked={saveLogin}
                    onChange={(e) => handleToggleSaveLogin(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-violet-600 focus:ring-violet-500 cursor-pointer"
                  />
                  <span>
                    {pick('Login မှတ်ထားမည်', 'Keep me signed in', lang)}
                  </span>
                </label>

                {!isSignUp && (
                  <button
                    type="button"
                    onClick={handleForgotPassword}
                    disabled={resetSending}
                    className="text-xs font-bold text-violet-700 hover:text-violet-800 hover:underline underline-offset-2 transition-colors cursor-pointer disabled:opacity-60 shrink-0"
                  >
                    {resetSending
                      ? (pick('ပို့နေသည်...', 'Sending...', lang))
                      : (pick('စကားဝှက် မေ့သွားပြီ?', 'Forgot password?', lang))}
                  </button>
                )}
              </div>
            )}

            {resetMsg && (
              <div className="p-3 rounded-2xl bg-violet-50 border border-violet-200 text-xs text-violet-900 font-medium leading-relaxed">
                {resetMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || passkeySubmitting}
              className="w-full py-3.5 px-4 rounded-xl bg-violet-600 hover:bg-violet-700 text-white font-bold text-sm transition-all cursor-pointer active:scale-98 shadow-md hover:shadow-lg disabled:opacity-60 flex items-center justify-center gap-2"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin text-white" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-white" />
              )}
              <span>
                {isSignUp
                  ? pick('အကောင့်သစ် စတင်ဖွင့်မည်', 'Create Account Now', lang)
                  : lang === 'my'
                  ? 'အီးမေးလ်ဖြင့် ဝင်မည်'
                  : 'Sign In with Email'}
              </span>
            </button>
          </form>

          {/* Divider */}
          <div className="relative">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-slate-200" />
            </div>
            <div className="relative flex justify-center text-xs">
              <span className="bg-white px-3 text-slate-400 font-medium">
                {pick('သို့မဟုတ်', 'or', lang)}
              </span>
            </div>
          </div>

          {/* Google Sign-In (Clean button without scary VPN wall of text) */}
          <button
            type="button"
            id="btn-google-login"
            onClick={handleGoogleSignIn}
            disabled={submitting || passkeySubmitting || isSyncing}
            className="w-full py-2.5 px-3 rounded-xl border border-slate-200 hover:border-slate-300 bg-slate-50 hover:bg-white text-slate-700 font-semibold text-xs sm:text-sm flex items-center justify-center gap-2.5 transition-all cursor-pointer active:scale-98 disabled:opacity-60"
          >
            {submitting ? (
              <Loader2 className="w-4 h-4 animate-spin text-slate-500" />
            ) : (
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
                <path
                  fill="#4285F4"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                />
                <path
                  fill="#EA4335"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                />
              </svg>
            )}
            <span>
              {lang === 'my' ? 'Google ဖြင့် ဝင်မည်' : 'Continue with Google'}
            </span>
          </button>

          {/* Quiet Guest Mode Option */}
          {!hideGuestOption && !isForgotPinMode && (
            <button
              type="button"
              id="btn-guest-login"
              onClick={handleGuestContinue}
              className="w-full py-2.5 px-4 rounded-xl border border-slate-200/80 bg-white hover:bg-slate-50 text-slate-600 font-semibold text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer active:scale-98"
            >
              <span>
                {pick('အကောင့်မဖွင့်ဘဲ ဧည့်သည်အဖြစ် စမ်းသုံးမည်', 'Continue as Guest (Offline Mode)', lang)}
              </span>
              <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
            </button>
          )}

          {/* Calm Connectivity & Official App URL Footnote */}
          <div className="pt-2 border-t border-slate-100 space-y-1.5 text-[11px] text-slate-500">
            <p className="text-center leading-relaxed">
              {lang === 'my'
                ? 'Google ဝင်ရောက်မှု အဆင်မပြေပါက VPN လိုအပ်နိုင်ပါသည် — Email သို့မဟုတ် Passkey ဖြင့် တိုက်ရိုက်ဝင်နိုင်ပါသည်။'
                : 'If Google sign-in is blocked on your network, VPN may be needed — Email & Passkey work directly.'}
            </p>
            <div className="flex items-center justify-between gap-2 bg-slate-50 px-2.5 py-1.5 rounded-xl border border-slate-200/80">
              <span className="flex items-center gap-1.5 truncate font-mono text-[10px] text-slate-600">
                <Globe className="w-3 h-3 text-violet-600 shrink-0" />
                <span className="truncate">{appUrl}</span>
              </span>
              <button
                type="button"
                onClick={handleCopyOfficialLink}
                className="inline-flex items-center gap-1 text-[10px] font-bold text-violet-700 hover:text-violet-800 cursor-pointer shrink-0"
              >
                {copiedLink ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                <span>{copiedLink ? (pick('ကူးပြီး', 'Copied', lang)) : (lang === 'my' ? 'Copy' : 'Copy')}</span>
              </button>
            </div>
          </div>
        </div>
        </div>
      </div>

      {/* Footer reassurance */}
      <footer className={`${isPublicHomepage ? 'max-w-6xl' : 'max-w-md'} w-full mx-auto text-center space-y-2 pt-4`}>
        <div className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 font-normal">
          <ShieldCheck className="w-3.5 h-3.5 text-violet-600" />
          <span>
            {pick('NgweSarYin — Google Cloud Firebase Firestore ဖြင့် လုံခြုံစွာ ကာကွယ်ထားပါသည်', 'NgweSarYin — Encrypted and secured with Google Cloud Firebase Firestore', lang)}
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px]">
          {onOpenUserGuide && (
            <button
              type="button"
              onClick={onOpenUserGuide}
              className="font-bold text-violet-700 hover:text-violet-900 underline underline-offset-2 transition-colors cursor-pointer"
            >
              {pick('📖 အသုံးပြုပုံ လမ်းညွှန်', '📖 User Guide', lang)}
            </button>
          )}

          <a
            href="/privacy"
            className="font-semibold text-violet-700 hover:text-violet-900 underline underline-offset-2"
          >
            {pick('Privacy Policy (/privacy)', 'Privacy Policy (/privacy)', lang)}
          </a>

          {onOpenPrivacy && (
            <button
              type="button"
              onClick={onOpenPrivacy}
              className="font-semibold text-slate-500 hover:text-violet-700 underline decoration-slate-300 underline-offset-2 transition-colors cursor-pointer"
            >
              {pick('ဒေတာ လုံခြုံရေးနှင့် သီးသန့်မူဝါဒ', 'Privacy Summary Modal', lang)}
            </button>
          )}
        </div>
      </footer>
    </div>
  );
};
