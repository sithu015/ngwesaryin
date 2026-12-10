import { createRemoteJWKSet, decodeProtectedHeader, jwtVerify } from 'jose';
import { getConfig } from '../config.js';

export interface VerifiedSupabaseIdentity {
  uid: string;
  email: string;
  emailVerified: boolean;
  role: string;
  aal?: string;
  sessionId?: string;
  provider?: string;
  name?: string;
  picture?: string;
  alg: 'ES256' | 'HS256';
}

export interface VerifySupabaseJwtOptions {
  jwksUrl?: string;
  expectedIssuers?: string[];
  expectedAudience?: string;
  jwtSecret?: string;
}

const jwksCache = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

function getRemoteJwks(jwksUrl: string): ReturnType<typeof createRemoteJWKSet> {
  let cached = jwksCache.get(jwksUrl);
  if (!cached) {
    cached = createRemoteJWKSet(new URL(jwksUrl));
    jwksCache.set(jwksUrl, cached);
  }
  return cached;
}

/** Clears cached remote JWKS sets; intended for isolated unit tests. */
export function resetSupabaseJwksCacheForTests(): void {
  jwksCache.clear();
}

/**
 * Verifies a Supabase Auth user JWT using ES256 via the self-hosted JWKS endpoint
 * (with optional HS256 legacy fallback only when jwtSecret is explicitly configured).
 */
export async function verifySupabaseJwt(
  token: string,
  opts?: VerifySupabaseJwtOptions,
): Promise<VerifiedSupabaseIdentity> {
  const cleanToken = String(token || '').trim();
  if (!cleanToken) {
    throw new Error('MISSING_SUPABASE_ACCESS_TOKEN');
  }

  const header = decodeProtectedHeader(cleanToken);
  const alg = header.alg;
  if (alg !== 'ES256' && alg !== 'HS256') {
    throw new Error('UNSUPPORTED_SUPABASE_JWT_ALG');
  }

  const resolvedOpts = opts ?? (() => {
    const cfg = getConfig();
    return {
      jwksUrl: cfg.supabaseJwksUrl,
      expectedIssuers: cfg.supabaseJwtIssuers,
      expectedAudience: cfg.supabaseJwtAudience,
      jwtSecret: cfg.supabaseJwtSecret,
    };
  })();

  const jwksUrl = resolvedOpts.jwksUrl || 'https://db4me.cc.cd/auth/v1/.well-known/jwks.json';
  const issuers = resolvedOpts.expectedIssuers?.length
    ? resolvedOpts.expectedIssuers
    : ['https://db4me.cc.cd', 'https://db4me.cc.cd/auth/v1'];
  const audience = resolvedOpts.expectedAudience || 'authenticated';

  let payload: Record<string, any>;
  if (alg === 'ES256') {
    if (!header.kid) {
      throw new Error('MISSING_SUPABASE_JWT_KID');
    }
    const verified = await jwtVerify(cleanToken, getRemoteJwks(jwksUrl), {
      issuer: issuers,
      audience,
      algorithms: ['ES256'],
    });
    payload = verified.payload;
  } else {
    if (!resolvedOpts.jwtSecret) {
      throw new Error('SUPABASE_HS256_NOT_CONFIGURED');
    }
    const secretKey = new TextEncoder().encode(resolvedOpts.jwtSecret);
    const verified = await jwtVerify(cleanToken, secretKey, {
      issuer: issuers,
      audience,
      algorithms: ['HS256'],
    });
    payload = verified.payload;
  }

  const uid = typeof payload.sub === 'string' && payload.sub.trim() ? payload.sub.trim() : '';
  if (!uid || uid.length > 128) {
    throw new Error('INVALID_SUPABASE_UID');
  }

  const role = typeof payload.role === 'string' ? payload.role.trim() : '';
  if (role !== 'authenticated') {
    throw new Error('SUPABASE_USER_ROLE_REQUIRED');
  }

  const appMeta = (payload.app_metadata && typeof payload.app_metadata === 'object'
    ? payload.app_metadata
    : {}) as Record<string, unknown>;
  const userMeta = (payload.user_metadata && typeof payload.user_metadata === 'object'
    ? payload.user_metadata
    : {}) as Record<string, unknown>;

  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  const emailVerified = Boolean(payload.email_verified ?? userMeta.email_verified);
  const name =
    typeof userMeta.full_name === 'string' && userMeta.full_name.trim()
      ? userMeta.full_name.trim()
      : typeof userMeta.name === 'string' && userMeta.name.trim()
        ? userMeta.name.trim()
        : undefined;
  const picture =
    typeof userMeta.avatar_url === 'string' && userMeta.avatar_url.trim()
      ? userMeta.avatar_url.trim()
      : typeof userMeta.picture === 'string' && userMeta.picture.trim()
        ? userMeta.picture.trim()
        : undefined;

  return {
    uid,
    email,
    emailVerified,
    role,
    aal: typeof payload.aal === 'string' ? payload.aal : undefined,
    sessionId: typeof payload.session_id === 'string' ? payload.session_id : undefined,
    provider: typeof appMeta.provider === 'string' ? appMeta.provider : undefined,
    name,
    picture,
    alg,
  };
}
