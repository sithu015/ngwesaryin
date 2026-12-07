import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  sign as cryptoSign,
  verify as cryptoVerify,
  type KeyObject,
} from 'node:crypto';
import argon2 from 'argon2';
import { SignJWT, jwtVerify } from 'jose';

const DEK_CACHE_TTL_MS = 10 * 60 * 1000; // 10-minute bounded in-memory DEK cache
const MAX_DEK_CACHE_ENTRIES = 1000;

interface CachedDekEntry {
  dek: Buffer;
  keyVersion: number;
  expiresAt: number;
}

const dekCache = new Map<string, CachedDekEntry>();

export function clearDekCache(ownerId?: string): void {
  if (ownerId) dekCache.delete(ownerId);
  else dekCache.clear();
}

export function deriveBlindIndex(value: string, pepper: Buffer): string {
  const normalized = value.trim().toLowerCase();
  return createHmac('sha256', pepper).update(normalized, 'utf8').digest('hex');
}

export function aesGcmEncrypt(
  key: Buffer,
  plaintext: string | Buffer,
): { ciphertext: Buffer; ivTag: Buffer } {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const buf = typeof plaintext === 'string' ? Buffer.from(plaintext, 'utf8') : plaintext;
  const ciphertext = Buffer.concat([cipher.update(buf), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const ivTag = Buffer.concat([iv, authTag]); // 28 bytes (12 IV + 16 tag)
  return { ciphertext, ivTag };
}

export function aesGcmDecrypt(
  key: Buffer,
  ciphertext: Buffer | null | undefined,
  ivTag: Buffer | null | undefined,
): string {
  if (!ciphertext || !ivTag || ivTag.length !== 28) return '';
  const iv = ivTag.subarray(0, 12);
  const authTag = ivTag.subarray(12, 28);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const out = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return out.toString('utf8');
}

export function generateWrappedDek(kek: Buffer): {
  dek: Buffer;
  wrappedDek: Buffer;
  dekIvTag: Buffer;
} {
  const dek = randomBytes(32);
  const { ciphertext: wrappedDek, ivTag: dekIvTag } = aesGcmEncrypt(kek, dek);
  return { dek, wrappedDek, dekIvTag };
}

export function unwrapDekCached(
  ownerId: string,
  kek: Buffer,
  wrappedDek: Buffer,
  dekIvTag: Buffer,
  keyVersion = 1,
): Buffer {
  const cached = dekCache.get(ownerId);
  const now = Date.now();
  if (cached && cached.keyVersion === keyVersion && cached.expiresAt > now) {
    return cached.dek;
  }
  const iv = dekIvTag.subarray(0, 12);
  const authTag = dekIvTag.subarray(12, 28);
  const decipher = createDecipheriv('aes-256-gcm', kek, iv);
  decipher.setAuthTag(authTag);
  const dek = Buffer.concat([decipher.update(wrappedDek), decipher.final()]);
  if (dekCache.size >= MAX_DEK_CACHE_ENTRIES) {
    const oldestKey = dekCache.keys().next().value;
    if (oldestKey) dekCache.delete(oldestKey);
  }
  dekCache.set(ownerId, { dek, keyVersion, expiresAt: now + DEK_CACHE_TTL_MS });
  return dek;
}

// Tier 1: OWASP Argon2id password & PIN hashing
export async function hashSecretArgon2id(secret: string): Promise<string> {
  return argon2.hash(secret, {
    type: argon2.argon2id,
    memoryCost: 65536, // 64 MiB
    timeCost: 3,
    parallelism: 1,
  });
}

export async function verifySecretArgon2id(hash: string, secret: string): Promise<boolean> {
  if (!hash || !secret) return false;
  try {
    return await argon2.verify(hash, secret);
  } catch {
    return false;
  }
}

// Tier 1: Ed25519 JWT signing & verification (Access + Step-up tokens)
export interface AccessTokenClaims {
  sub: string;
  uuid: string;
  email?: string;
  plan: 'free' | 'premium';
  isAdmin: boolean;
  familyId: string;
  purpose: 'access' | 'reauth';
  jti: string;
}

export async function signAccessJwt(
  claims: Omit<AccessTokenClaims, 'purpose' | 'jti'>,
  privateKey: KeyObject,
  keyId: string,
): Promise<string> {
  const jti = randomBytes(16).toString('hex');
  return new SignJWT({
    uuid: claims.uuid,
    email: claims.email,
    plan: claims.plan,
    isAdmin: claims.isAdmin,
    familyId: claims.familyId,
    purpose: 'access',
  })
    .setProtectedHeader({ alg: 'EdDSA', kid: keyId })
    .setSubject(claims.sub)
    .setIssuer('ngwesaryin-api')
    .setAudience('ngwesaryin-app')
    .setJti(jti)
    .setIssuedAt()
    .setExpirationTime('15m')
    .sign(privateKey);
}

export async function signStepUpJwt(
  sub: string,
  jti: string,
  method: 'password' | 'passkey' | 'google',
  privateKey: KeyObject,
  keyId: string,
): Promise<string> {
  return new SignJWT({
    purpose: 'reauth',
    method,
  })
    .setProtectedHeader({ alg: 'EdDSA', kid: keyId })
    .setSubject(sub)
    .setIssuer('ngwesaryin-api')
    .setAudience('ngwesaryin-stepup')
    .setJti(jti)
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(privateKey);
}

export async function verifyEd25519Jwt(
  token: string,
  publicKey: KeyObject,
  expectedAudience: string,
): Promise<AccessTokenClaims & { method?: string }> {
  const { payload } = await jwtVerify(token, publicKey, {
    issuer: 'ngwesaryin-api',
    audience: expectedAudience,
    algorithms: ['EdDSA'],
  });
  return {
    sub: String(payload.sub || ''),
    uuid: String(payload.uuid || ''),
    email: typeof payload.email === 'string' ? payload.email : undefined,
    plan: payload.plan === 'premium' ? 'premium' : 'free',
    isAdmin: Boolean(payload.isAdmin),
    familyId: String(payload.familyId || ''),
    purpose: payload.purpose === 'reauth' ? 'reauth' : 'access',
    jti: String(payload.jti || ''),
    method: typeof payload.method === 'string' ? payload.method : undefined,
  };
}

// Batch Merkle Root & Ed25519 Asymmetric Signature
export function sha256Hex(input: string | Buffer): string {
  return createHash('sha256').update(input).digest('hex');
}

export function computeMerkleRoot(leafHashes: string[]): string {
  if (leafHashes.length === 0) return sha256Hex('EMPTY_BATCH');
  let level = [...leafHashes];
  while (level.length > 1) {
    const next: string[] = [];
    for (let i = 0; i < level.length; i += 2) {
      const left = level[i];
      const right = i + 1 < level.length ? level[i + 1] : left;
      next.push(sha256Hex(`${left}:${right}`));
    }
    level = next;
  }
  return level[0];
}

export function signPayloadEd25519(payload: string, privateKey: KeyObject): string {
  return cryptoSign(null, Buffer.from(payload, 'utf8'), privateKey).toString('base64url');
}

export function verifyPayloadEd25519(payload: string, signatureB64Url: string, publicKey: KeyObject): boolean {
  try {
    return cryptoVerify(
      null,
      Buffer.from(payload, 'utf8'),
      publicKey,
      Buffer.from(signatureB64Url, 'base64url'),
    );
  } catch {
    return false;
  }
}

// Fixed-point NUMERIC(19,4) string normalization without floating-point rounding drift
export function toNumeric4(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '0.0000';
  if (typeof value === 'string') {
    const cleaned = value.trim();
    if (/^-?\d+(\.\d+)?$/.test(cleaned)) {
      const neg = cleaned.startsWith('-');
      const [intPartRaw, fracRaw = ''] = (neg ? cleaned.slice(1) : cleaned).split('.');
      const intPart = intPartRaw.replace(/^0+(?=\d)/, '') || '0';
      const fracPart = (fracRaw + '0000').slice(0, 4);
      return `${neg ? '-' : ''}${intPart}.${fracPart}`;
    }
  }
  const num = Number(value);
  if (!Number.isFinite(num)) return '0.0000';
  return num.toFixed(4);
}
