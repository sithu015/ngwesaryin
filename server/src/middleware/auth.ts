import type { Context, Next } from 'hono';
import { getCookie } from 'hono/cookie';
import { getConfig } from '../config.js';
import { verifyEd25519Jwt, type AccessTokenClaims } from '../crypto/envelope.js';
import { getRedis } from '../db.js';

export type AuthVariables = {
  auth: AccessTokenClaims;
  clientIp: string;
};

export function extractClientIp(c: Context): string {
  const cfIp = c.req.header('cf-connecting-ip');
  if (cfIp) return cfIp.trim();
  const xff = c.req.header('x-forwarded-for');
  if (xff) return xff.split(',')[0].trim();
  return '127.0.0.1';
}

export async function requireAuth(c: Context<{ Variables: AuthVariables }>, next: Next): Promise<Response | void> {
  c.set('clientIp', extractClientIp(c));
  const authHeader = c.req.header('authorization') || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const token = match ? match[1].trim() : '';
  if (!token) {
    return c.json({ error: 'AUTH_REQUIRED', message: 'Missing Bearer access token' }, 401);
  }
  try {
    const cfg = getConfig();
    const claims = await verifyEd25519Jwt(token, cfg.ed25519PublicKey, 'ngwesaryin-app');
    if (claims.purpose !== 'access' || !claims.sub) {
      return c.json({ error: 'INVALID_ACCESS_TOKEN' }, 401);
    }
    // Check instant session-family revocation in Redis
    if (claims.familyId) {
      const revoked = await getRedis().get(`rt_revoked:${claims.familyId}`);
      if (revoked) {
        return c.json({ error: 'SESSION_REVOKED' }, 401);
      }
    }
    c.set('auth', claims);
    await next();
  } catch {
    return c.json({ error: 'INVALID_OR_EXPIRED_TOKEN' }, 401);
  }
}

export async function optionalAuth(c: Context<{ Variables: Partial<AuthVariables> }>, next: Next): Promise<void> {
  c.set('clientIp', extractClientIp(c));
  const authHeader = c.req.header('authorization') || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const token = match ? match[1].trim() : '';
  if (token) {
    try {
      const cfg = getConfig();
      const claims = await verifyEd25519Jwt(token, cfg.ed25519PublicKey, 'ngwesaryin-app');
      if (claims.purpose === 'access' && claims.sub) {
        const revoked = claims.familyId ? await getRedis().get(`rt_revoked:${claims.familyId}`) : null;
        if (!revoked) {
          c.set('auth', claims);
        }
      }
    } catch {
      // ignore invalid optional token
    }
  }
  await next();
}

export async function consumeStepUpToken(
  c: Context,
  expectedUserId: string,
): Promise<{ ok: true; method: string } | { ok: false; response: Response }> {
  const stepToken = (c.req.header('x-stepup-token') || '').trim();
  if (!stepToken) {
    return {
      ok: false,
      response: c.json(
        {
          error: 'STEP_UP_REQUIRED',
          message: 'Sensitive action requires recent Passkey or password step-up confirmation.',
        },
        403,
      ),
    };
  }
  try {
    const cfg = getConfig();
    const claims = await verifyEd25519Jwt(stepToken, cfg.ed25519PublicKey, 'ngwesaryin-stepup');
    if (claims.purpose !== 'reauth' || claims.sub !== expectedUserId || !claims.jti) {
      return { ok: false, response: c.json({ error: 'INVALID_STEP_UP_TOKEN' }, 403) };
    }
    // Single-use jti atomic burn in Redis (prevents replay)
    const r = getRedis();
    const storedUid = await r.getdel(`stepup:${claims.jti}`);
    if (storedUid !== expectedUserId) {
      return { ok: false, response: c.json({ error: 'STEP_UP_TOKEN_EXPIRED_OR_REUSED' }, 403) };
    }
    return { ok: true, method: claims.method || 'password' };
  } catch {
    return { ok: false, response: c.json({ error: 'INVALID_STEP_UP_TOKEN' }, 403) };
  }
}

export async function requireAdmin(c: Context<{ Variables: AuthVariables }>, next: Next): Promise<Response | void> {
  const auth = c.get('auth');
  if (!auth?.isAdmin) {
    return c.json({ error: 'ADMIN_REQUIRED' }, 403);
  }
  await next();
}

export function getRefreshCookieName(): string {
  return 'ngwe_refresh';
}

export function readRefreshCookie(c: Context): string | null {
  const val = getCookie(c, getRefreshCookieName());
  return val ? val.trim() : null;
}
