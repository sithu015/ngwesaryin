import { verifySupabaseJwt, type VerifiedSupabaseIdentity } from './supabaseVerify.js';

export type SupportedLang = 'my' | 'en' | 'th' | 'zh';

export interface SupabaseExchangeIdentityPayload {
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
  picture?: string;
  identityProvider: 'supabase';
  auditAction: 'auth_supabase_exchange';
  preferredLang: SupportedLang;
}

export interface SupabaseExchangeDeps<TResult = unknown> {
  rateLimit: (
    key: string,
    limit: number,
    windowSeconds: number,
  ) => Promise<{ allowed: boolean; remaining: number; retryAfterSeconds: number }>;
  verifyJwt?: (token: string) => Promise<VerifiedSupabaseIdentity>;
  exchangeIdentity: (identity: SupabaseExchangeIdentityPayload) => Promise<TResult>;
}

export type SupabaseExchangeOutcome<TResult = unknown> =
  | { status: 200; body: TResult }
  | { status: 400; body: { error: 'MISSING_SUPABASE_ACCESS_TOKEN' } }
  | { status: 401; body: { error: 'INVALID_SUPABASE_TOKEN'; message?: string } }
  | { status: 429; body: { error: 'RATE_LIMITED'; retryAfterSeconds: number } };

export function normalizeSupportedLang(lang?: string): SupportedLang {
  return lang === 'my' || lang === 'en' || lang === 'th' || lang === 'zh' ? lang : 'my';
}

/**
 * Validates rate limits, verifies a Supabase ES256/HS256 user JWT, and delegates
 * account linking + Ed25519 session issuance to the caller's identity exchanger.
 */
export async function exchangeSupabaseAccessToken<TResult>(
  input: {
    ip: string;
    accessToken?: string;
    token?: string;
    preferredLang?: string;
  },
  deps: SupabaseExchangeDeps<TResult>,
): Promise<SupabaseExchangeOutcome<TResult>> {
  const rl = await deps.rateLimit(`exchange_supabase:${input.ip}`, 30, 300);
  if (!rl.allowed) {
    return {
      status: 429,
      body: { error: 'RATE_LIMITED', retryAfterSeconds: rl.retryAfterSeconds },
    };
  }

  const accessToken = String(input.accessToken || input.token || '').trim();
  if (!accessToken) {
    return { status: 400, body: { error: 'MISSING_SUPABASE_ACCESS_TOKEN' } };
  }

  const verifyJwt = deps.verifyJwt ?? verifySupabaseJwt;
  let sbUser: VerifiedSupabaseIdentity;
  try {
    sbUser = await verifyJwt(accessToken);
  } catch (err: any) {
    return {
      status: 401,
      body: { error: 'INVALID_SUPABASE_TOKEN', message: err?.message },
    };
  }

  const result = await deps.exchangeIdentity({
    uid: sbUser.uid,
    email: sbUser.email,
    emailVerified: sbUser.emailVerified,
    name: sbUser.name,
    picture: sbUser.picture,
    identityProvider: 'supabase',
    auditAction: 'auth_supabase_exchange',
    preferredLang: normalizeSupportedLang(input.preferredLang),
  });

  return { status: 200, body: result };
}
