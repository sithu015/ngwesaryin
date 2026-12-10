export interface PasskeyEnv {
  FIREBASE_CLIENT_EMAIL?: string;
  FIREBASE_PRIVATE_KEY?: string;
  FIREBASE_PROJECT_ID?: string;
  FIRESTORE_DATABASE_ID?: string;
  FIREBASE_AUTH_DOMAIN?: string;
  PASSKEY_CHALLENGE_SECRET?: string;
  PASSKEY_ALLOWED_ORIGINS?: string;
  FIRESTORE_EMULATOR_HOST?: string;
  FIREBASE_AUTH_EMULATOR_HOST?: string;
}

export function hasFirebaseAdminConfig(env: PasskeyEnv): boolean {
  return Boolean(
    env.FIRESTORE_EMULATOR_HOST?.trim() ||
      (env.FIREBASE_CLIENT_EMAIL?.trim() && env.FIREBASE_PRIVATE_KEY?.trim()),
  );
}

export interface PasskeyOriginConfig {
  ok: true;
  origin: string;
  rpID: string;
  rpName: string;
}

export interface PasskeyOriginError {
  ok: false;
  error: 'UNSUPPORTED_ORIGIN';
  message: string;
}

export type PasskeyPurpose = 'register' | 'login' | 'reauth';

export interface SignedChallengePayload {
  challenge: string;
  purpose: PasskeyPurpose;
  rpID: string;
  origin: string;
  uid?: string;
  iat: number;
  exp: number;
}

const PROD_ORIGINS = new Set([
  'https://dev.ngwesaryin.cc.cd',
  'https://www.ngwesaryin.cc.cd',
  'https://ngwesaryin.cc.cd',
]);

const DEV_ORIGINS = new Set([
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:8788',
  'http://127.0.0.1:8788',
]);

export function resolvePasskeyOriginAndRpId(
  requestUrl: string,
  originHeader?: string | null,
  env?: PasskeyEnv,
): PasskeyOriginConfig | PasskeyOriginError {
  const candidate = (originHeader || new URL(requestUrl).origin).trim().replace(/\/+$/, '');
  if (PROD_ORIGINS.has(candidate)) {
    return {
      ok: true,
      origin: candidate,
      rpID: 'ngwesaryin.cc.cd',
      rpName: 'NgweSarYin',
    };
  }
  const extraOrigins = new Set(
    String(env?.PASSKEY_ALLOWED_ORIGINS || '')
      .split(',')
      .map((o) => o.trim().replace(/\/+$/, ''))
      .filter(Boolean),
  );
  if (extraOrigins.has(candidate)) {
    const hostname = new URL(candidate).hostname;
    return {
      ok: true,
      origin: candidate,
      rpID: hostname,
      rpName: 'NgweSarYin (Dev)',
    };
  }
  if (DEV_ORIGINS.has(candidate)) {
    const hostname = new URL(candidate).hostname;
    return {
      ok: true,
      origin: candidate,
      rpID: hostname === '127.0.0.1' ? '127.0.0.1' : 'localhost',
      rpName: 'NgweSarYin (Dev)',
    };
  }
  return {
    ok: false,
    error: 'UNSUPPORTED_ORIGIN',
    message: 'Passkeys are supported only on https://dev.ngwesaryin.cc.cd, https://www.ngwesaryin.cc.cd, and https://ngwesaryin.cc.cd',
  };
}

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlDecode(str: string): Uint8Array {
  const norm = str.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (norm.length % 4)) % 4;
  const padded = norm + '='.repeat(padLen);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function importHmacKey(secret: string, usage: 'sign' | 'verify'): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    [usage],
  );
}

export async function signChallengeToken(
  secret: string,
  payload: SignedChallengePayload,
): Promise<string> {
  const encodedPayload = base64UrlEncode(new TextEncoder().encode(JSON.stringify(payload)));
  const key = await importHmacKey(secret, 'sign');
  const sig = new Uint8Array(
    await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(encodedPayload)),
  );
  return `${encodedPayload}.${base64UrlEncode(sig)}`;
}

export async function verifyChallengeToken(
  secret: string,
  token: string,
  expectedPurpose: PasskeyPurpose,
  expectedRpID: string,
  expectedOrigin: string,
  expectedUid?: string,
  nowMs: number = Date.now(),
): Promise<SignedChallengePayload | null> {
  if (!secret || !token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, encodedSig] = parts;
  if (!encodedPayload || !encodedSig) return null;

  try {
    const key = await importHmacKey(secret, 'verify');
    const sigBytes = base64UrlDecode(encodedSig);
    const sigBuf = sigBytes.buffer.slice(sigBytes.byteOffset, sigBytes.byteOffset + sigBytes.byteLength) as ArrayBuffer;
    const ok = await crypto.subtle.verify(
      'HMAC',
      key,
      sigBuf,
      new TextEncoder().encode(encodedPayload),
    );
    if (!ok) return null;

    const payloadJson = new TextDecoder().decode(base64UrlDecode(encodedPayload));
    const payload = JSON.parse(payloadJson) as SignedChallengePayload;
    if (!payload || typeof payload.challenge !== 'string') return null;
    if (payload.purpose !== expectedPurpose) return null;
    if (payload.rpID !== expectedRpID) return null;
    if (payload.origin !== expectedOrigin) return null;
    if (typeof payload.exp !== 'number' || nowMs > payload.exp) return null;
    if (expectedUid && payload.uid !== expectedUid) return null;
    return payload;
  } catch {
    return null;
  }
}

export function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export function readBearerToken(request: Request): string | null {
  const header = request.headers.get('authorization') || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}
