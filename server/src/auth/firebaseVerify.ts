import { createPublicKey } from 'node:crypto';
import { decodeProtectedHeader, jwtVerify } from 'jose';
import { getConfig } from '../config.js';

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedCerts: { certs: Record<string, string>; expiresAt: number } | null = null;

async function fetchGooglePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && cachedCerts && cachedCerts.expiresAt > now) {
    return cachedCerts.certs;
  }
  const res = await fetch(GOOGLE_CERTS_URL, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`GOOGLE_CERTS_FETCH_FAILED_${res.status}`);
  }
  const cc = res.headers.get('cache-control') || '';
  const match = cc.match(/max-age=(\d+)/);
  const maxAgeSec = match ? Math.min(21600, Math.max(60, Number(match[1]))) : 3600;
  const certs = (await res.json()) as Record<string, string>;
  cachedCerts = { certs, expiresAt: now + maxAgeSec * 1000 };
  return certs;
}

export interface VerifiedFirebaseIdentity {
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
  picture?: string;
  signInProvider?: string;
}

export async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseIdentity> {
  const cfg = getConfig();
  const projectId = cfg.firebaseProjectId;
  const header = decodeProtectedHeader(idToken);
  if (!header.kid || header.alg !== 'RS256') {
    throw new Error('INVALID_FIREBASE_TOKEN_HEADER');
  }

  let certs = await fetchGooglePublicCerts(false);
  let pem = certs[header.kid];
  if (!pem) {
    certs = await fetchGooglePublicCerts(true);
    pem = certs[header.kid];
  }
  if (!pem) {
    throw new Error('FIREBASE_CERT_KID_NOT_FOUND');
  }

  const key = createPublicKey(pem);
  const { payload } = await jwtVerify(idToken, key, {
    issuer: `https://securetoken.google.com/${projectId}`,
    audience: projectId,
    algorithms: ['RS256'],
  });

  const uid = typeof payload.sub === 'string' && payload.sub.trim() ? payload.sub.trim() : '';
  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  if (!uid || uid.length > 128) {
    throw new Error('INVALID_FIREBASE_UID');
  }
  const firebaseClaim = (payload.firebase || {}) as { sign_in_provider?: string };
  return {
    uid,
    email,
    emailVerified: Boolean(payload.email_verified),
    name: typeof payload.name === 'string' ? payload.name : undefined,
    picture: typeof payload.picture === 'string' ? payload.picture : undefined,
    signInProvider: firebaseClaim.sign_in_provider,
  };
}
