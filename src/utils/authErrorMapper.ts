// [v7.5.60 G-M3/G-M4] Every Firebase auth error code maps to a plain
// Burmese message WITH a next action. Raw codes (auth/wrong-password
// etc.) are NEVER shown to the user — they go to the console only.
import type { Lang } from './i18n';
import { pick } from './i18nText';
export interface AuthErrorDetails {
  title: string;
  message: string;
  suggestion?: string;
  isVpnRelated?: boolean;
  isIframeRelated?: boolean;
}

// [v7.5.60 G-M4] ONE VPN message everywhere in the app (login,
// account modal, error mapper): "VPN ဖွင့်ပြီး ပြန်ကြိုးစားပါ၊
// မရလျှင် Email ဖြင့် ဝင်ပါ". The old contradictory advice
// ("VPN ပိတ်ပါ" here vs "VPN ဖွင့်ပါ" elsewhere) is gone.
export const VPN_ADVICE_MY = 'VPN ဖွင့်ပြီး ပြန်ကြိုးစားပါ၊ မရလျှင် Email ဖြင့် ဝင်ပါ';
export const VPN_ADVICE_EN = 'Turn on VPN and try again — if it still fails, sign in with Email';

// [v7.6.44] Client-side pre-validation for the LoginScreen email
// form, so the app's own Burmese messages show INSTEAD of the
// browser's native English validation bubble (which appears when the
// form relies on required/minLength alone). Returns the Firebase
// error code whose mapper text must be shown, or null when the
// values pass. Empty values return null: the caller shows its own
// "fill in both fields" message for those. Email format uses the
// same pattern as ShareWalletModal / WalletsView /
// useWalletHandlers; the password floor applies ONLY in sign-up
// mode — sign-in never blocks a short password client-side (the
// server is the authority there).
export function validateEmailAuthInput(
  email: string,
  password: string,
  isSignUp: boolean,
): 'auth/invalid-email' | 'auth/weak-password' | null {
  const trimmed = email.trim();
  if (trimmed && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed)) {
    return 'auth/invalid-email';
  }
  if (isSignUp && password && password.length < 6) {
    return 'auth/weak-password';
  }
  return null;
}

// [v7.6.53] Error keys for the set-a-password flow (Google users
// linking an email/password credential to their EXISTING account).
// The context function returns one of these keys; the AccountModal
// maps each to its own plain Burmese/English text — raw Firebase
// codes are never rendered, same rule as every other auth error.
export type SetPasswordErrorKey =
  | 'NOT_LOGGED_IN'
  | 'NO_EMAIL'
  | 'ALREADY_HAS_PASSWORD'
  | 'CREDENTIAL_ALREADY_IN_USE'
  | 'WEAK_PASSWORD'
  | 'INVALID_EMAIL'
  | 'REQUIRES_RECENT_LOGIN'
  | 'REAUTH_CANCELLED'
  | 'NETWORK_ERROR'
  | 'UNKNOWN';

// Map a Firebase error from linkWithCredential / reauthenticateWithPopup
// to a set-password error key. `auth/credential-already-in-use` is the
// code linkWithCredential throws when the credential's email already
// belongs to a DIFFERENT account — it has no case in
// getAuthErrorDetails, so it is mapped here, never shown raw.
export function mapSetPasswordError(error: any): SetPasswordErrorKey {
  const errCode = String(error?.code || '');
  const errStr = String(error?.message || error || '').toLowerCase();
  if (errCode === 'auth/credential-already-in-use' || errCode === 'auth/email-already-in-use') {
    return 'CREDENTIAL_ALREADY_IN_USE';
  }
  if (errCode === 'auth/weak-password') return 'WEAK_PASSWORD';
  if (errCode === 'auth/invalid-email') return 'INVALID_EMAIL';
  if (errCode === 'auth/requires-recent-login') return 'REQUIRES_RECENT_LOGIN';
  if (errCode === 'auth/popup-closed-by-user') return 'REAUTH_CANCELLED';
  if (
    errCode === 'auth/network-request-failed' ||
    errStr.includes('network') ||
    errStr.includes('timeout') ||
    errStr.includes('connect')
  ) {
    return 'NETWORK_ERROR';
  }
  return 'UNKNOWN';
}

export function getAuthErrorDetails(error: any, lang: Lang): AuthErrorDetails {
  const errCode = error?.code || '';
  const errStr = String(error?.message || error || '').toLowerCase();

  // Raw codes are for debugging only — never rendered to the user.
  if (errCode) console.warn('[auth] Firebase error code:', errCode);

  const isVpn =
    errStr.includes('network') ||
    errStr.includes('connect') ||
    errStr.includes('timeout') ||
    errCode === 'auth/network-request-failed';

  const isIframe =
    errStr.includes('iframe') ||
    errStr.includes('origin') ||
    errStr.includes('popup-blocked') ||
    errCode === 'auth/popup-blocked' ||
    errCode === 'auth/unauthorized-domain';

  if (errCode === 'auth/popup-closed-by-user') {
    return {
      title: pick('Sign in အဆင့်ကို ပိတ်လိုက်ပါသည်', 'Sign in cancelled', lang),
      message: pick('Google Sign in ဝင်ရောက်ခြင်းကို ပယ်ဖျက်လိုက်ပါသည်။ ပြန်ကြိုးစားလိုက Google ခလုတ်ကို ထပ်နှိပ်ပါ။', 'Sign in window was closed before completing. Tap the Google button to try again.', lang),
    };
  }

  if (errCode === 'auth/unauthorized-domain' || isIframe) {
    return {
      title: pick('Browser Preview ထိန်းချုပ်မှု သတိပေးချက်', 'Domain / Preview Constraint', lang),
      message: pick('Preview iFrame အတွင်း Google Login တိုက်ရိုက်ဝင်ရောက်၍ မရပါက အပေါ်ဘက်ရှိ "Open in new tab" ခလုတ်ကို နှိပ်၍ Sign in ဝင်ရောက်ပါ။', 'Google Sign in may be restricted inside an embedded iFrame. Please click "Open in new tab" above to sign in.', lang),
      isIframeRelated: true,
    };
  }

  if (isVpn) {
    return {
      title: pick('ကွန်ရက် ချိတ်ဆက်မှု အခက်အခဲ', 'Network Connection Issue', lang),
      message: lang === 'my' ? VPN_ADVICE_MY : VPN_ADVICE_EN,
      isVpnRelated: true,
    };
  }

  // Per-code friendly messages — each with a concrete next step.
  switch (errCode) {
    case 'INVALID_CREDENTIALS':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return {
        title: pick('စကားဝှက် မှားနေပါသည်', 'Wrong password', lang),
        message: pick('စကားဝှက် မှားနေပါသည်။ ပြန်ရိုက်ကြည့်ပါ — မေ့သွားလျှင် အောက်က "စကားဝှက် မေ့သွားပြီ" ကို နှိပ်ပါ။', 'The password is incorrect. Try again — or tap "Forgot password?" below if you forgot it.', lang),
      };
    case 'auth/user-not-found':
      return {
        title: pick('အကောင့် မတွေ့ပါ', 'Account not found', lang),
        message: pick('ဤ Email ဖြင့် အကောင့် မရှိသေးပါ။ Email မှန်မမှန် စစ်ပါ၊ သို့မဟုတ် "အကောင့်သစ်ဖွင့်ရန်" ဖြင့် အကောင့်အသစ် ဖွင့်ပါ။', 'No account exists for this email. Check the spelling, or create a new account with "Sign Up".', lang),
      };
    case 'auth/invalid-email':
      return {
        title: pick('Email ပုံစံ မမှန်ပါ', 'Invalid email', lang),
        message: pick('Email လိပ်စာ ပုံစံ မမှန်ပါ။ ဥပမာ — yourname@gmail.com ပုံစံ မှန်မမှန် စစ်ပါ။', 'The email address format is wrong. Check it looks like yourname@gmail.com.', lang),
      };
    case 'auth/email-already-in-use':
      return {
        title: pick('Email ကို သုံးပြီးသားပါ', 'Email already in use', lang),
        message: pick('ဤ Email ဖြင့် အကောင့် ရှိပြီးသားပါ။ "Sign In သို့" ကို နှိပ်ပြီး ဝင်ပါ — စကားဝှက် မေ့လျှင် "စကားဝှက် မေ့သွားပြီ" ကို သုံးပါ။', 'An account with this email already exists. Switch to "Sign In" — or use "Forgot password?" if you forgot the password.', lang),
      };
    case 'auth/weak-password':
      return {
        title: pick('စကားဝှက် အားနည်းပါသည်', 'Password too weak', lang),
        message: pick('စကားဝှက် အားနည်းပါသည်။ အနည်းဆုံး စာလုံး ၆ လုံး ပါရပါမည် — စာလုံး + ဂဏန်း ရောထည့်လျှင် ပိုလုံခြုံပါသည်။', 'The password is too weak. Use at least 6 characters — mixing letters and numbers is safer.', lang),
      };
    case 'auth/too-many-requests':
      return {
        title: pick('ခဏခဏ ကြိုးစားလွန်းပါသည်', 'Too many attempts', lang),
        message: pick('မှားယွင်းစွာ ခဏခဏ ကြိုးစားထားသဖြင့် ယာယီ ပိတ်ထားပါသည်။ ခဏစောင့်ပြီးမှ ပြန်ကြိုးစားပါ — စကားဝှက် မေ့လျှင် "စကားဝှက် မေ့သွားပြီ" ကို သုံးပါ။', 'Too many failed attempts — temporarily locked. Wait a while and try again, or use "Forgot password?".', lang),
      };
    case 'auth/user-disabled':
      return {
        title: pick('အကောင့် ပိတ်ထားပါသည်', 'Account disabled', lang),
        message: pick('ဤအကောင့်ကို ပိတ်ထားပါသည်။ အကူအညီ လိုအပ်ပါက App စီမံခန့်ခွဲသူကို ဆက်သွယ်ပါ။', 'This account has been disabled. Please contact the app administrator for help.', lang),
      };
    case 'auth/account-exists-with-different-credential':
      return {
        title: pick('အကောင့် ရှိနှင့်ပြီးသားပါ', 'Account already exists', lang),
        message: lang === 'my'
          ? 'ဤ Email ဖြင့် အခြားနည်းဖြင့် (Google သို့မဟုတ် Email) အကောင့် ဖွင့်ပြီးသားပါ။ အရင် ဝင်ခဲ့တဲ့ နည်းဖြင့် ဝင်ရောက်ပါက တူညီသော User ID တစ်ခုတည်းသို့ အလိုအလျောက် ချိတ်ဆက်ပေးပါမည်။'
          : 'This email already has an account created another way (Google or Email). Sign in with your previous method to automatically link them to your single User ID.',
      };
    case 'auth/account-exists-with-google-unlinked':
      return {
        title: lang === 'my' ? 'Google အကောင့် ရှိနှင့်ပြီးသားပါ' : 'Google account already exists',
        message: lang === 'my'
          ? 'ဤ Email ဖြင့် Google အကောင့် ရှိနှင့်ပြီးသားပါ။ အကောင့်သစ် မခွဲဘဲ Google ဖြင့် ဝင်ရောက်ကာ တူညီသော User ID ထဲသို့ စကားဝှက် ချိတ်ဆက်အသုံးပြုပါ။'
          : 'This email already belongs to a Google account. Sign in with Google to link your password onto the same User ID without creating a duplicate account.',
      };
    case 'auth/email-mismatch-on-link':
      return {
        title: lang === 'my' ? 'ရွေးချယ်သည့် Email မတူညီပါ' : 'Email mismatch while linking',
        message: lang === 'my'
          ? 'Google ဖြင့် ရွေးဝင်သည့် Email သည် အထက်တွင် ဖြည့်ထားသော Email နှင့် မတူညီပါ။ တူညီသော Gmail ဖြင့်သာ ဝင်ရောက်ချိတ်ဆက်ပါ။'
          : 'The Google account you signed in with does not match the email entered above. Please choose the matching Gmail to link them.',
      };
    case 'auth/requires-recent-login':
      return {
        title: pick('ပြန်ဝင်ရန် လိုအပ်ပါသည်', 'Please sign in again', lang),
        message: pick('လုံခြုံရေးအတွက် အကောင့် ပြန်ဝင်ဖို့ လိုပါသည်။ အကောင့်ထွက်ပြီး ပြန်ဝင်ပြီးမှ ထပ်ကြိုးစားပါ။', 'For security, please sign out and sign back in, then try again.', lang),
      };
    case 'auth/operation-not-allowed':
      return {
        title: pick('ဤဝင်ရောက်မှု ပိတ်ထားပါသည်', 'Sign-in method disabled', lang),
        message: pick('ဤနည်းဖြင့် ဝင်ရောက်ခြင်းကို ပိတ်ထားပါသည်။ အခြားနည်း (Google သို့မဟုတ် Email) ဖြင့် ဝင်ကြည့်ပါ။', 'This sign-in method is disabled. Try another method (Google or Email).', lang),
      };
    default:
      return {
        title: pick('Sign in မအောင်မြင်ပါ', 'Sign in failed', lang),
        message: pick('လော့ဂ်အင် ဝင်ရာတွင် အမှားအယွင်း ရှိနေပါသည်။ အင်တာနက် စစ်ပြီး ပြန်ကြိုးစားပါ — မရလျှင် Email ဖြင့် ဝင်ကြည့်ပါ။', 'Something went wrong signing in. Check your connection and try again — or try Email sign-in.', lang),
      };
  }
}
