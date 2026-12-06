import { base64UrlDecode, base64UrlEncode, PasskeyEnv } from './_passkeyConfig';

export const FIREBASE_PROJECT_ID = 'ngwesaryin';
export const FIRESTORE_DATABASE_ID = 'ai-studio-incomeexpensedeb-8b430923-ad0a-45a6-9f38-4c9cb02bcf7e';

export function resolveFirebaseProjectId(env?: PasskeyEnv): string {
  const override = (env?.FIREBASE_PROJECT_ID || '').trim();
  return override || FIREBASE_PROJECT_ID;
}

export function resolveFirestoreDatabaseId(env?: PasskeyEnv): string {
  const override = (env?.FIRESTORE_DATABASE_ID || '').trim();
  return override || FIRESTORE_DATABASE_ID;
}

const FIREBASE_JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const CUSTOM_TOKEN_AUD = 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit';

let cachedAccessToken: { token: string; expiresAtMs: number; email: string } | null = null;
let cachedJwks: { keys: JsonWebKeyWithKid[]; expiresAtMs: number } | null = null;

interface JsonWebKeyWithKid extends JsonWebKey {
  kid?: string;
}

export interface VerifiedIdToken {
  uid: string;
  email: string;
  name: string;
  emailVerified: boolean;
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const normalized = pem.replace(/\\n/g, '\n');
  const b64 = normalized
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

async function importServiceAccountSigningKey(privateKeyPem: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'pkcs8',
    pemToArrayBuffer(privateKeyPem),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  );
}

async function signRs256Jwt(
  privateKeyPem: string,
  claims: Record<string, unknown>,
  headerExtras?: Record<string, unknown>,
): Promise<string> {
  const header = { alg: 'RS256', typ: 'JWT', ...(headerExtras || {}) };
  const h = base64UrlEncode(new TextEncoder().encode(JSON.stringify(header)));
  const p = base64UrlEncode(new TextEncoder().encode(JSON.stringify(claims)));
  const signingInput = `${h}.${p}`;
  const key = await importServiceAccountSigningKey(privateKeyPem);
  const sig = new Uint8Array(
    await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(signingInput)),
  );
  return `${signingInput}.${base64UrlEncode(sig)}`;
}

export async function createFirebaseCustomToken(
  env: PasskeyEnv,
  uid: string,
  additionalClaims: Record<string, unknown> = {},
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Promise<string> {
  if (env.FIREBASE_AUTH_EMULATOR_HOST) {
    const h = base64UrlEncode(new TextEncoder().encode(JSON.stringify({ alg: 'none', typ: 'JWT' })));
    const p = base64UrlEncode(
      new TextEncoder().encode(
        JSON.stringify({
          iss: 'firebase-auth-emulator@example.com',
          sub: 'firebase-auth-emulator@example.com',
          aud: CUSTOM_TOKEN_AUD,
          iat: nowSeconds,
          exp: nowSeconds + 3600,
          uid,
          claims: additionalClaims,
        }),
      ),
    );
    return `${h}.${p}.`;
  }
  const clientEmail = (env.FIREBASE_CLIENT_EMAIL || '').trim();
  const privateKey = env.FIREBASE_PRIVATE_KEY || '';
  if (!clientEmail || !privateKey) {
    throw new Error('MISSING_FIREBASE_SERVICE_ACCOUNT_ENV');
  }
  return signRs256Jwt(privateKey, {
    iss: clientEmail,
    sub: clientEmail,
    aud: CUSTOM_TOKEN_AUD,
    iat: nowSeconds,
    exp: nowSeconds + 3600,
    uid,
    claims: additionalClaims,
  });
}

export async function getGoogleAdminAccessToken(env: PasskeyEnv): Promise<string> {
  if (env.FIRESTORE_EMULATOR_HOST) {
    return 'owner';
  }
  const clientEmail = (env.FIREBASE_CLIENT_EMAIL || '').trim();
  const privateKey = env.FIREBASE_PRIVATE_KEY || '';
  if (!clientEmail || !privateKey) {
    throw new Error('MISSING_FIREBASE_SERVICE_ACCOUNT_ENV');
  }

  const nowMs = Date.now();
  if (
    cachedAccessToken &&
    cachedAccessToken.email === clientEmail &&
    nowMs < cachedAccessToken.expiresAtMs - 60_000
  ) {
    return cachedAccessToken.token;
  }

  const nowSec = Math.floor(nowMs / 1000);
  const assertion = await signRs256Jwt(privateKey, {
    iss: clientEmail,
    scope: 'https://www.googleapis.com/auth/datastore',
    aud: GOOGLE_TOKEN_URL,
    iat: nowSec,
    exp: nowSec + 3600,
  });

  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!res.ok) {
    throw new Error(`OAUTH_TOKEN_FAILED_${res.status}`);
  }
  const data = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) {
    throw new Error('OAUTH_TOKEN_MISSING');
  }
  cachedAccessToken = {
    token: data.access_token,
    email: clientEmail,
    expiresAtMs: nowMs + (data.expires_in || 3600) * 1000,
  };
  return data.access_token;
}

async function getFirebasePublicKeys(forceRefresh = false): Promise<JsonWebKeyWithKid[]> {
  const nowMs = Date.now();
  if (!forceRefresh && cachedJwks && nowMs < cachedJwks.expiresAtMs) {
    return cachedJwks.keys;
  }
  const res = await fetch(FIREBASE_JWKS_URL);
  if (!res.ok) {
    throw new Error(`JWKS_FETCH_FAILED_${res.status}`);
  }
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const ttlSec = maxAgeMatch ? Math.min(Number(maxAgeMatch[1]), 3600) : 300;
  const body = (await res.json()) as { keys?: JsonWebKeyWithKid[] };
  const keys = Array.isArray(body.keys) ? body.keys : [];
  cachedJwks = { keys, expiresAtMs: nowMs + ttlSec * 1000 };
  return keys;
}

export async function verifyFirebaseIdToken(
  idToken: string,
  env?: PasskeyEnv,
): Promise<VerifiedIdToken | null> {
  if (!idToken || typeof idToken !== 'string') return null;

  if (env?.FIREBASE_AUTH_EMULATOR_HOST) {
    try {
      const host = env.FIREBASE_AUTH_EMULATOR_HOST.replace(/^https?:\/\//, '').replace(/\/+$/, '');
      const res = await fetch(
        `http://${host}/identitytoolkit.googleapis.com/v1/accounts:lookup?key=dev-emulator`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken }),
        },
      );
      if (!res.ok) return null;
      const data = (await res.json()) as {
        users?: Array<{ localId?: string; email?: string; displayName?: string; emailVerified?: boolean }>;
      };
      const u = data.users?.[0];
      if (!u?.localId) return null;
      return {
        uid: u.localId,
        email: typeof u.email === 'string' ? u.email : '',
        name: typeof u.displayName === 'string' ? u.displayName : '',
        emailVerified: Boolean(u.emailVerified),
      };
    } catch {
      return null;
    }
  }

  const parts = idToken.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;

  try {
    const header = JSON.parse(new TextDecoder().decode(base64UrlDecode(headerB64))) as {
      alg?: string;
      kid?: string;
    };
    if (header.alg !== 'RS256' || !header.kid) return null;

    let keys = await getFirebasePublicKeys(false);
    let jwk = keys.find((k) => k.kid === header.kid);
    if (!jwk) {
      keys = await getFirebasePublicKeys(true);
      jwk = keys.find((k) => k.kid === header.kid);
    }
    if (!jwk) return null;

    const key = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    const sigBytes = base64UrlDecode(sigB64);
    const sigBuf = sigBytes.buffer.slice(sigBytes.byteOffset, sigBytes.byteOffset + sigBytes.byteLength) as ArrayBuffer;
    const validSig = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      key,
      sigBuf,
      new TextEncoder().encode(`${headerB64}.${payloadB64}`),
    );
    if (!validSig) return null;

    const projectId = resolveFirebaseProjectId(env);
    const claims = JSON.parse(new TextDecoder().decode(base64UrlDecode(payloadB64))) as Record<string, any>;
    const nowSec = Math.floor(Date.now() / 1000);
    if (claims.aud !== projectId) return null;
    if (claims.iss !== `https://securetoken.google.com/${projectId}`) return null;
    if (typeof claims.exp !== 'number' || nowSec >= claims.exp) return null;
    if (typeof claims.sub !== 'string' || !claims.sub) return null;

    return {
      uid: claims.sub,
      email: typeof claims.email === 'string' ? claims.email : '',
      name: typeof claims.name === 'string' ? claims.name : '',
      emailVerified: Boolean(claims.email_verified),
    };
  } catch {
    return null;
  }
}

// ─── Firestore REST Value Helpers ───────────────────────────────────────────

type FirestoreValue =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { nullValue: null }
  | { arrayValue: { values?: FirestoreValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreValue> } };

function toFirestoreValue(val: unknown): FirestoreValue {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'string') return { stringValue: val };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (Number.isInteger(val)) return { integerValue: String(val) };
    return { doubleValue: val };
  }
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((v) => toFirestoreValue(v)) } };
  }
  if (typeof val === 'object') {
    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) fields[k] = toFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function fromFirestoreValue(v: any): unknown {
  if (!v || typeof v !== 'object') return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('nullValue' in v) return null;
  if ('arrayValue' in v) {
    return Array.isArray(v.arrayValue?.values) ? v.arrayValue.values.map(fromFirestoreValue) : [];
  }
  if ('mapValue' in v) {
    const out: Record<string, unknown> = {};
    for (const [k, fv] of Object.entries(v.mapValue?.fields || {})) {
      out[k] = fromFirestoreValue(fv);
    }
    return out;
  }
  return null;
}

function decodeFirestoreFields(fields?: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  if (!fields) return out;
  for (const [k, v] of Object.entries(fields)) {
    out[k] = fromFirestoreValue(v);
  }
  return out;
}

function encodeFirestoreFields(obj: Record<string, unknown>): Record<string, FirestoreValue> {
  const fields: Record<string, FirestoreValue> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) fields[k] = toFirestoreValue(v);
  }
  return fields;
}

function firestoreDocUrl(docPath: string, env?: PasskeyEnv): string {
  const clean = docPath.replace(/^\/+/, '');
  const emuHost = (env?.FIRESTORE_EMULATOR_HOST || '').trim();
  const origin = emuHost
    ? `http://${emuHost.replace(/^https?:\/\//, '').replace(/\/+$/, '')}`
    : 'https://firestore.googleapis.com';
  const projectId = resolveFirebaseProjectId(env);
  const databaseId = resolveFirestoreDatabaseId(env);
  return `${origin}/v1/projects/${projectId}/databases/${databaseId}/documents/${clean}`;
}

export async function firestoreGetDoc(
  env: PasskeyEnv,
  docPath: string,
): Promise<Record<string, any> | null> {
  const token = await getGoogleAdminAccessToken(env);
  const res = await fetch(firestoreDocUrl(docPath, env), {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new Error(`FIRESTORE_GET_FAILED_${res.status}`);
  }
  const json = (await res.json()) as { fields?: Record<string, any> };
  return decodeFirestoreFields(json.fields);
}

export async function firestoreSetDoc(
  env: PasskeyEnv,
  docPath: string,
  data: Record<string, unknown>,
  mergeFields?: string[],
): Promise<void> {
  const token = await getGoogleAdminAccessToken(env);
  const url = new URL(firestoreDocUrl(docPath, env));
  if (mergeFields && mergeFields.length > 0) {
    for (const f of mergeFields) {
      url.searchParams.append('updateMask.fieldPaths', f);
    }
  }
  const res = await fetch(url.toString(), {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ fields: encodeFirestoreFields(data) }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`FIRESTORE_SET_FAILED_${res.status}:${errText.slice(0, 120)}`);
  }
}

export async function firestoreDeleteDoc(env: PasskeyEnv, docPath: string): Promise<void> {
  const token = await getGoogleAdminAccessToken(env);
  const res = await fetch(firestoreDocUrl(docPath, env), {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 404) return;
  if (!res.ok) {
    throw new Error(`FIRESTORE_DELETE_FAILED_${res.status}`);
  }
}

export async function firestoreListCollection(
  env: PasskeyEnv,
  collectionPath: string,
): Promise<Array<{ id: string; data: Record<string, any> }>> {
  const token = await getGoogleAdminAccessToken(env);
  const res = await fetch(`${firestoreDocUrl(collectionPath, env)}?pageSize=50`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 404) return [];
  if (!res.ok) {
    throw new Error(`FIRESTORE_LIST_FAILED_${res.status}`);
  }
  const json = (await res.json()) as {
    documents?: Array<{ name: string; fields?: Record<string, any> }>;
  };
  return (json.documents || []).map((doc) => ({
    id: doc.name.split('/').pop() || '',
    data: decodeFirestoreFields(doc.fields),
  }));
}
export async function firestoreListCollectionAll(
  env: PasskeyEnv,
  collectionPath: string,
  pageSize = 200,
  maxDocs = 2000,
): Promise<Array<{ id: string; data: Record<string, any> }>> {
  const token = await getGoogleAdminAccessToken(env);
  const out: Array<{ id: string; data: Record<string, any> }> = [];
  let pageToken = '';
  while (out.length < maxDocs) {
    const url = new URL(firestoreDocUrl(collectionPath, env));
    url.searchParams.set('pageSize', String(pageSize));
    if (pageToken) url.searchParams.set('pageToken', pageToken);
    const res = await fetch(url.toString(), {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 404) break;
    if (!res.ok) {
      throw new Error(`FIRESTORE_LIST_FAILED_${res.status}`);
    }
    const json = (await res.json()) as {
      documents?: Array<{ name: string; fields?: Record<string, any> }>;
      nextPageToken?: string;
    };
    for (const doc of json.documents || []) {
      out.push({
        id: doc.name.split('/').pop() || '',
        data: decodeFirestoreFields(doc.fields),
      });
    }
    if (!json.nextPageToken || !json.documents?.length) break;
    pageToken = json.nextPageToken;
  }
  return out;
}

export async function isServerAdminUser(
  env: PasskeyEnv,
  verified: VerifiedIdToken,
): Promise<boolean> {
  if (verified.emailVerified && verified.email.trim().toLowerCase() === 'khunthanshwe@gmail.com') {
    return true;
  }
  const adminDoc = await firestoreGetDoc(env, `admins/${verified.uid}`).catch(() => null);
  return adminDoc !== null;
}
