/**
 * Unwraps `@simplewebauthn/browser` v13 wrapper codes (such as
 * `ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY` and `ERROR_CEREMONY_ABORTED`) and maps
 * WebAuthn / backend Passkey error codes into normalized tokens and user-friendly copy.
 */
export function normalizePasskeyClientErrorCode(err: unknown): string {
  if (!err || typeof err !== 'object') {
    return typeof err === 'string' ? err.trim() : '';
  }

  const obj = err as { code?: unknown; name?: unknown; message?: unknown; cause?: unknown };
  const rawCode = typeof obj.code === 'string' ? obj.code.trim() : '';
  const rawName = typeof obj.name === 'string' ? obj.name.trim() : '';
  const cause =
    obj.cause && typeof obj.cause === 'object'
      ? (obj.cause as { code?: unknown; name?: unknown; message?: unknown })
      : undefined;
  const causeCode = cause && typeof cause.code === 'string' ? cause.code.trim() : '';
  const causeName = cause && typeof cause.name === 'string' ? cause.name.trim() : '';

  if (rawCode === 'ERROR_CEREMONY_ABORTED' || rawName === 'AbortError' || causeName === 'AbortError') {
    return 'AbortError';
  }

  if (rawCode === 'ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY') {
    if (causeName && causeName !== 'Error') return causeName;
    if (causeCode) return causeCode;
    return 'NotAllowedError';
  }

  if (rawCode === 'NotAllowedError' || rawName === 'NotAllowedError' || causeName === 'NotAllowedError') {
    return 'NotAllowedError';
  }

  if (rawCode) return rawCode;
  if (rawName && rawName !== 'Error' && rawName !== 'WebAuthnError') return rawName;
  if (causeName && causeName !== 'Error') return causeName;
  if (typeof obj.message === 'string' && obj.message.trim()) return obj.message.trim();
  return '';
}

export function isPasskeyCancellationError(code: string): boolean {
  return code === 'NotAllowedError' || code === 'AbortError' || code === 'ERROR_CEREMONY_ABORTED';
}

export function formatPasskeyActionError(
  rawCodeOrMessage: string | undefined,
  lang: string,
  context: 'login' | 'register',
): string {
  const code = (rawCodeOrMessage || '').trim();
  const isMy = lang !== 'en';

  if (isPasskeyCancellationError(code)) {
    if (context === 'register') {
      return isMy
        ? '⚠️ Passkey ထည့်သွင်းမှုကို ပယ်ဖျက်လိုက်ပါသည်။'
        : '⚠️ Passkey setup was cancelled.';
    }
    return isMy
      ? '⚠️ Passkey အတည်ပြုမှု ပယ်ဖျက်လိုက်ပါသည် (သို့မဟုတ် ဤစက်တွင် Passkey မရှိသေးပါ)။ Email သို့မဟုတ် Google ဖြင့် ဝင်ပြီး Account Settings ထဲတွင် Passkey ထည့်ထားနိုင်ပါသည်။'
      : '⚠️ Passkey verification was cancelled (or no passkey is saved for this site on this device yet). Sign in with Email or Google and register a passkey in Account Settings.';
  }

  if (code === 'PASSKEY_NOT_FOUND') {
    return isMy
      ? '⚠️ ဤ Passkey နှင့် ချိတ်ဆက်ထားသော အကောင့် မတွေ့ပါ။ Email/Google ဖြင့် ဝင်ပြီး Account ထဲတွင် Passkey ထည့်ထားပါ။'
      : '⚠️ No account linked to this passkey yet. Sign in with Email or Google and register a passkey in Account Settings.';
  }

  if (code === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED' || code === 'InvalidStateError') {
    return isMy
      ? 'ℹ️ ဤစက်၏ Passkey ကို အကောင့်တွင် ထည့်သွင်းထားပြီးသား ဖြစ်ပါသည်။'
      : 'ℹ️ A passkey from this device is already registered on your account.';
  }

  if (code === 'CHALLENGE_EXPIRED_OR_INVALID') {
    return isMy
      ? '⚠️ Passkey အတည်ပြုချိန် ကုန်ဆုံးသွားပါသည်။ ထပ်မံ ကြိုးစားကြည့်ပါ။'
      : '⚠️ Passkey confirmation timed out. Please try again.';
  }

  if (
    code === 'ERROR_INVALID_DOMAIN' ||
    code === 'ERROR_INVALID_RP_ID' ||
    code === 'SecurityError' ||
    code === 'ORIGIN_NOT_ALLOWED' ||
    code === 'RP_ID_NOT_ALLOWED'
  ) {
    return isMy
      ? '⚠️ ဤ Domain (HTTPS) တွင် Passkey လုံခြုံရေး သတ်မှတ်ချက် မကိုက်ညီပါ။ တရားဝင် HTTPS လင့်ခ်မှ ဝင်ရောက်ပါ။'
      : '⚠️ Passkey domain security check failed. Please use the official HTTPS URL.';
  }

  if (
    code === 'NotSupportedError' ||
    code === 'ConstraintError' ||
    code === 'ERROR_AUTHENTICATOR_MISSING_DISCOVERABLE_CREDENTIAL_SUPPORT' ||
    code === 'ERROR_AUTHENTICATOR_MISSING_USER_VERIFICATION_SUPPORT' ||
    code === 'ERROR_AUTHENTICATOR_NO_SUPPORTED_PUBKEYCREDPARAMS_ALG' ||
    code === 'ERROR_AUTHENTICATOR_GENERAL_ERROR'
  ) {
    return isMy
      ? '⚠️ ဤစက် သို့မဟုတ် Browser တွင် Biometric / Passkey စနစ်ကို ပံ့ပိုးမှု မရှိသေးပါ (စက် Lock Screen ဖွင့်ထားကြောင်း စစ်ဆေးပါ)။'
      : '⚠️ This device or browser does not support biometric/Passkey sign-in (make sure device screen lock is enabled).';
  }

  if (context === 'register') {
    return isMy
      ? `⚠️ Passkey ထည့်သွင်း၍ မရပါ (${code || 'error'})။`
      : `⚠️ Could not register passkey (${code || 'error'}).`;
  }
  return isMy
    ? `⚠️ Passkey ဖြင့် ဝင်ရောက်၍ မရပါ (${code || 'error'})။`
    : `⚠️ Passkey sign-in failed (${code || 'error'}).`;
}
