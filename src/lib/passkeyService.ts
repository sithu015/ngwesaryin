import {
  startAuthentication,
  startRegistration,
  WebAuthnAbortService,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser';
import type { User } from 'firebase/auth';
import { collection, doc, getDocs, updateDoc } from 'firebase/firestore';
import { db } from './firebase';
import { isPostgresEngine } from './dbEngine';
import { apiRequest, getInMemoryAccessToken } from './postgresApiClient';

export interface UserPasskeyRecord {
  credId: string;
  credIdHash?: string;
  uid: string;
  deviceLabel: string;
  credentialDeviceType?: string;
  credentialBackedUp?: boolean;
  transports?: string[];
  createdAt?: string;
  updatedAt?: string;
  lastUsedAt?: string;
}

const PASSKEY_SUPPORTED_HOSTS = new Set([
  'dev.ngwesaryin.cc.cd',
  'www.ngwesaryin.cc.cd',
  'ngwesaryin.cc.cd',
  'localhost',
  '127.0.0.1',
]);

export function isPasskeySupportedOnHost(hostname?: string, isSecureContext?: boolean): boolean {
  const cleanHost = (hostname || '').trim().toLowerCase();
  const secure =
    isSecureContext !== undefined
      ? isSecureContext
      : typeof window !== 'undefined'
      ? Boolean(window.isSecureContext)
      : false;
  if (!cleanHost || !secure) return false;
  if (PASSKEY_SUPPORTED_HOSTS.has(cleanHost)) return true;
  const rawAllowedHosts =
    typeof import.meta !== 'undefined' && import.meta.env
      ? import.meta.env.VITE_PASSKEY_ALLOWED_HOSTS
      : undefined;
  const extraHosts = String(rawAllowedHosts || '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  return extraHosts.includes(cleanHost);
}

export function isPasskeySupportedOnCurrentHost(): boolean {
  if (typeof window === 'undefined' || typeof window.PublicKeyCredential === 'undefined') {
    return false;
  }
  return isPasskeySupportedOnHost(window.location?.hostname, window.isSecureContext);
}

export async function isConditionalPasskeySupported(): Promise<boolean> {
  if (!isPasskeySupportedOnCurrentHost()) return false;
  try {
    const fn = (window.PublicKeyCredential as any).isConditionalMediationAvailable;
    if (typeof fn === 'function') {
      return Boolean(await fn.call(window.PublicKeyCredential));
    }
  } catch {
    return false;
  }
  return false;
}

export function getDefaultPasskeyDeviceLabel(userAgent?: string): string {
  const ua = userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  if (/iPhone/i.test(ua)) return 'iPhone Passkey';
  if (/iPad/i.test(ua)) return 'iPad Passkey';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'Mac Passkey';
  if (/Android/i.test(ua)) return 'Android Passkey';
  if (/Windows/i.test(ua)) return 'Windows Hello Passkey';
  return 'Passkey Device';
}

export function cancelPendingPasskeyCeremony(): void {
  try {
    WebAuthnAbortService.cancelCeremony();
  } catch {
    // ignore
  }
}

async function postJson<T>(url: string, body: unknown, idToken?: string): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (idToken) headers.Authorization = `Bearer ${idToken}`;
  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as T & { error?: string; message?: string };
  if (!res.ok) {
    const err = new Error(json?.message || json?.error || `HTTP_${res.status}`);
    (err as any).code = json?.error || `HTTP_${res.status}`;
    throw err;
  }
  return json;
}

export async function registerPasskeyForUser(
  user: User,
  deviceLabel?: string,
): Promise<UserPasskeyRecord> {
  const label = (deviceLabel || '').trim() || getDefaultPasskeyDeviceLabel();
  if (isPostgresEngine() && getInMemoryAccessToken()) {
    const { options, challengeToken } = await apiRequest<{
      options: PublicKeyCredentialCreationOptionsJSON;
      challengeToken: string;
    }>('/passkey/register-options', { method: 'POST', body: '{}' });
    const attestation = await startRegistration({ optionsJSON: options });
    const verified = await apiRequest<{ verified: boolean; passkey: UserPasskeyRecord }>('/passkey/register-verify', {
      method: 'POST',
      body: JSON.stringify({ response: attestation, challengeToken, deviceLabel: label }),
    });
    return verified.passkey;
  }

  const idToken = await user.getIdToken();
  const { options, challengeToken } = await postJson<{
    options: PublicKeyCredentialCreationOptionsJSON;
    challengeToken: string;
  }>('/api/passkey/register-options', {}, idToken);

  const attestation = await startRegistration({ optionsJSON: options });

  const verified = await postJson<{ verified: boolean; passkey: UserPasskeyRecord }>(
    '/api/passkey/register-verify',
    { response: attestation, challengeToken, deviceLabel: label },
    idToken,
  );
  return verified.passkey;
}

export async function authenticateWithPasskey(options?: {
  useBrowserAutofill?: boolean;
  purpose?: 'login' | 'reauth';
  idToken?: string;
}): Promise<{
  verified: boolean;
  customToken?: string;
  accessToken?: string;
  stepupToken?: string;
  reauthenticated?: boolean;
  uid: string;
  email?: string;
  displayName?: string;
}> {
  const purpose = options?.purpose === 'reauth' ? 'reauth' : 'login';
  if (isPostgresEngine()) {
    const { options: authOpts, challengeToken } = await apiRequest<{
      options: PublicKeyCredentialRequestOptionsJSON;
      challengeToken: string;
    }>('/passkey/login-options', {
      method: 'POST',
      skipAuth: purpose !== 'reauth',
      body: JSON.stringify({ purpose }),
    });
    const assertion = await startAuthentication({
      optionsJSON: authOpts,
      useBrowserAutofill: Boolean(options?.useBrowserAutofill),
      verifyBrowserAutofillInput: false,
    });
    return apiRequest<{
      verified: boolean;
      accessToken?: string;
      stepupToken?: string;
      reauthenticated?: boolean;
      uid: string;
      email?: string;
      displayName?: string;
    }>('/passkey/login-verify', {
      method: 'POST',
      skipAuth: purpose !== 'reauth',
      body: JSON.stringify({ response: assertion, challengeToken, purpose }),
    });
  }

  const { options: authOpts, challengeToken } = await postJson<{
    options: PublicKeyCredentialRequestOptionsJSON;
    challengeToken: string;
  }>('/api/passkey/login-options', { purpose }, options?.idToken);

  const assertion = await startAuthentication({
    optionsJSON: authOpts,
    useBrowserAutofill: Boolean(options?.useBrowserAutofill),
    verifyBrowserAutofillInput: false,
  });

  return postJson<{ verified: boolean; customToken?: string; reauthenticated?: boolean; uid: string }>(
    '/api/passkey/login-verify',
    { response: assertion, challengeToken, purpose },
    options?.idToken,
  );
}

export async function listUserPasskeys(uid: string): Promise<UserPasskeyRecord[]> {
  if (!uid) return [];
  if (isPostgresEngine() && getInMemoryAccessToken()) {
    const res = await apiRequest<{ passkeys: UserPasskeyRecord[] }>('/passkey/list');
    return res.passkeys || [];
  }
  const snap = await getDocs(collection(db, 'users', uid, 'passkeys'));
  return snap.docs
    .map((d) => ({ credId: d.id, ...(d.data() as Omit<UserPasskeyRecord, 'credId'>) }))
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}

export async function renameUserPasskey(uid: string, credId: string, deviceLabel: string): Promise<void> {
  const clean = deviceLabel.trim().slice(0, 80);
  if (!clean) return;
  if (isPostgresEngine() && getInMemoryAccessToken()) {
    await apiRequest(`/passkey/${encodeURIComponent(credId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ deviceLabel: clean }),
    });
    return;
  }
  await updateDoc(doc(db, 'users', uid, 'passkeys', credId), {
    deviceLabel: clean,
    updatedAt: new Date().toISOString(),
  });
}

export async function revokeUserPasskeys(
  user: User,
  opts: { credId?: string; all?: boolean },
): Promise<void> {
  if (isPostgresEngine() && getInMemoryAccessToken()) {
    await apiRequest('/passkey/revoke', { method: 'POST', body: JSON.stringify(opts) });
    return;
  }
  const idToken = await user.getIdToken();
  await postJson('/api/passkey/revoke', opts, idToken);
}
