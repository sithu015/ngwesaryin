import { createPrivateKey, createPublicKey, type KeyObject } from 'node:crypto';

export interface AppConfig {
  port: number;
  nodeEnv: string;
  databaseUrl: string;
  redisUrl: string;
  kekV1: Buffer;
  blindIndexPepper: Buffer;
  internalProxySecret: string;
  passkeyChallengeSecret: string;
  firebaseProjectId: string;
  allowedOrigins: Set<string>;
  masterAdminEmail: string;
  cookieSecure: boolean;
  ed25519PrivateKey: KeyObject;
  ed25519PublicKey: KeyObject;
  ed25519PublicKeyPem: string;
  ed25519KeyId: string;
  supabaseUrl: string;
  supabaseJwksUrl: string;
  supabaseJwtIssuers: string[];
  supabaseJwtAudience: string;
  supabaseJwtSecret?: string;
  vapidPublicKey?: string;
  vapidPrivateKey?: string;
  vapidSubject?: string;
  pushCronSecret?: string;
}

function requireHexKey(name: string, expectedBytes: number, fallbackHex?: string): Buffer {
  const raw = (process.env[name] || fallbackHex || '').trim();
  if (!raw || raw.length !== expectedBytes * 2 || !/^[0-9a-fA-F]+$/.test(raw)) {
    throw new Error(`Invalid or missing ${name} (expected ${expectedBytes * 2} hex chars)`);
  }
  return Buffer.from(raw, 'hex');
}

function loadEd25519Keys(): { privateKey: KeyObject; publicKey: KeyObject; publicPem: string } {
  const privB64 = (process.env.ED25519_PRIVATE_KEY_B64 || '').trim();
  const pubB64 = (process.env.ED25519_PUBLIC_KEY_B64 || '').trim();
  if (!privB64 || !pubB64) {
    throw new Error('Missing ED25519_PRIVATE_KEY_B64 or ED25519_PUBLIC_KEY_B64');
  }
  const privPem = Buffer.from(privB64, 'base64').toString('utf8');
  const pubPem = Buffer.from(pubB64, 'base64').toString('utf8');
  return {
    privateKey: createPrivateKey(privPem),
    publicKey: createPublicKey(pubPem),
    publicPem: pubPem,
  };
}

let cachedConfig: AppConfig | null = null;

export function getConfig(): AppConfig {
  if (cachedConfig) return cachedConfig;
  const { privateKey, publicKey, publicPem } = loadEd25519Keys();
  const supabaseUrl = (process.env.SUPABASE_URL || 'https://db4me.cc.cd').trim().replace(/\/+$/, '');
  const supabaseJwksUrl = (
    process.env.SUPABASE_JWKS_URL || `${supabaseUrl}/auth/v1/.well-known/jwks.json`
  ).trim();
  const explicitSupabaseIssuer = (process.env.SUPABASE_JWT_ISSUER || '').trim();
  const supabaseJwtIssuers = explicitSupabaseIssuer
    ? explicitSupabaseIssuer
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : [supabaseUrl, `${supabaseUrl}/auth/v1`];
  const allowedOrigins = new Set(
    (process.env.ALLOWED_ORIGINS || 'https://dev.ngwesaryin.cc.cd,http://localhost:3000')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );
  cachedConfig = {
    port: Number(process.env.PORT || 8790),
    nodeEnv: process.env.NODE_ENV || 'production',
    databaseUrl: process.env.DATABASE_URL || '',
    redisUrl: process.env.REDIS_URL || 'redis://127.0.0.1:6379',
    kekV1: requireHexKey('KEK_V1_HEX', 32),
    blindIndexPepper: requireHexKey('BLIND_INDEX_PEPPER_HEX', 32),
    internalProxySecret: (process.env.INTERNAL_PROXY_SECRET || '').trim(),
    passkeyChallengeSecret: (process.env.PASSKEY_CHALLENGE_SECRET || '').trim(),
    firebaseProjectId: (process.env.FIREBASE_PROJECT_ID || 'ngwesaryin-dev-4402').trim(),
    allowedOrigins,
    masterAdminEmail: (process.env.MASTER_ADMIN_EMAIL || 'khunthanshwe@gmail.com').trim().toLowerCase(),
    cookieSecure: process.env.COOKIE_SECURE !== 'false',
    ed25519PrivateKey: privateKey,
    ed25519PublicKey: publicKey,
    ed25519PublicKeyPem: publicPem,
    ed25519KeyId: 'ngwe-ed25519-v1',
    supabaseUrl,
    supabaseJwksUrl,
    supabaseJwtIssuers,
    supabaseJwtAudience: (process.env.SUPABASE_JWT_AUDIENCE || 'authenticated').trim(),
    supabaseJwtSecret: process.env.SUPABASE_JWT_SECRET?.trim() || undefined,
    vapidPublicKey: process.env.VAPID_PUBLIC_KEY?.trim(),
    vapidPrivateKey: process.env.VAPID_PRIVATE_KEY?.trim(),
    vapidSubject: process.env.VAPID_SUBJECT?.trim(),
    pushCronSecret: process.env.PUSH_CRON_SECRET?.trim(),
  };
  return cachedConfig;
}
