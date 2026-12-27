import { randomBytes, randomUUID } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { setCookie, deleteCookie } from 'hono/cookie';
import { z } from 'zod';
import { getConfig } from '../config.js';
import {
  aesGcmEncrypt,
  deriveBlindIndex,
  hashSecretArgon2id,
  sha256Hex,
  signAccessJwt,
  signStepUpJwt,
  verifySecretArgon2id,
} from '../crypto/envelope.js';
import {
  appendAuditLog,
  checkRateLimit,
  decryptSensitiveText,
  encryptSensitiveText,
  getOrCreateOwnerDek,
  getRedis,
  withTenantTx,
} from '../db.js';
import { verifyFirebaseIdToken } from '../auth/firebaseVerify.js';
import {
  exchangeSupabaseAccessToken,
  normalizeSupportedLang,
  type SupportedLang,
} from '../auth/supabaseExchange.js';
import {
  consumeStepUpToken,
  extractClientIp,
  getRefreshCookieName,
  readRefreshCookie,
  requireAuth,
  type AuthVariables,
} from '../middleware/auth.js';

export const authRoutes = new Hono<{ Variables: Partial<AuthVariables> }>();

const REFRESH_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days rotating
export const MIN_PASSWORD_LENGTH = 8;

function honoredAdmin(row: { is_admin?: boolean | null; email_verified?: boolean | null } | null | undefined): boolean {
  return Boolean(row?.is_admin) && Boolean(row?.email_verified);
}

export async function issueSessionTokens(
  c: Context,
  account: {
    id: string;
    uuid: string;
    email?: string;
    plan: 'free' | 'premium';
    isAdmin: boolean;
  },
  existingFamilyId?: string,
  userAgent?: string,
): Promise<{ accessToken: string; familyId: string; expiresInSeconds: number }> {
  const cfg = getConfig();
  const r = getRedis();
  const familyId = existingFamilyId || randomUUID();
  const jti = randomUUID();
  const rawSecret = randomBytes(32).toString('base64url');
  const tokenHash = sha256Hex(rawSecret);
  const cookieValue = `${familyId}.${jti}.${rawSecret}`;
  const uaHash = sha256Hex(userAgent || '').slice(0, 24);
  const expiresAt = new Date(Date.now() + REFRESH_TTL_SECONDS * 1000);

  await withTenantTx({ serviceBypass: true }, async (client) => {
    await client.query(
      `INSERT INTO security.refresh_token_families (family_id, account_id, current_jti, user_agent_hash, expires_at)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (family_id) DO UPDATE
         SET current_jti = EXCLUDED.current_jti,
             expires_at = EXCLUDED.expires_at,
             revoked_at = NULL,
             revoked_reason = NULL`,
      [familyId, account.id, jti, uaHash, expiresAt.toISOString()],
    );
  });

  await r.set(
    `rt:${familyId}`,
    JSON.stringify({
      accountId: account.id,
      uuid: account.uuid,
      email: account.email || '',
      plan: account.plan,
      isAdmin: account.isAdmin,
      currentJti: jti,
      tokenHash,
    }),
    'EX',
    REFRESH_TTL_SECONDS,
  );

  setCookie(c, getRefreshCookieName(), cookieValue, {
    httpOnly: true,
    secure: cfg.cookieSecure,
    sameSite: 'Strict',
    path: '/api/v2/auth',
    maxAge: REFRESH_TTL_SECONDS,
  });

  const accessToken = await signAccessJwt(
    {
      sub: account.id,
      uuid: account.uuid,
      email: account.email,
      plan: account.plan,
      isAdmin: account.isAdmin,
      familyId,
    },
    cfg.ed25519PrivateKey,
    cfg.ed25519KeyId,
  );

  return { accessToken, familyId, expiresInSeconds: 900 };
}

function buildAccountResponse(
  row: Record<string, any>,
  dek: Buffer,
  isAdmin: boolean,
  providers: string[],
  invitedWorkspaces: any[],
) {
  const email = decryptSensitiveText(dek, row.email_enc, row.email_iv_tag);
  const displayName = decryptSensitiveText(dek, row.display_name_enc, row.display_name_iv_tag);
  const photoURL = decryptSensitiveText(dek, row.photo_url_enc, row.photo_url_iv_tag);
  return {
    uid: row.id,
    accountUuid: row.account_uuid,
    email,
    displayName: displayName || email.split('@')[0] || 'User',
    photoURL: photoURL || null,
    emailVerified: Boolean(row.email_verified),
    providers,
    hasPassword: Boolean(row.password_hash),
    plan: row.plan === 'premium' ? 'premium' : 'free',
    premiumActivatedAt: row.premium_activated_at || null,
    premiumMonths: row.premium_months ?? null,
    premiumExpiresAt: row.premium_expires_at || null,
    premiumCodeUsed: row.premium_code_used || null,
    trialClaimed: Boolean(row.trial_claimed),
    trialClaimedAt: row.trial_claimed_at || null,
    dailySpendingLimit: Number(row.daily_spending_limit ?? 20000),
    monthlySavingsTarget: Number(row.monthly_savings_target ?? 0),
    savingsTargetEnabled: Boolean(row.savings_target_enabled),
    customUnits: Array.isArray(row.custom_units_json) ? row.custom_units_json : [],
    customGasStations: Array.isArray(row.custom_gas_stations_json) ? row.custom_gas_stations_json : [],
    deletedCategoryIds: Array.isArray(row.deleted_category_ids_json) ? row.deleted_category_ids_json : [],
    deletedBudgetIds: Array.isArray(row.deleted_budget_ids_json) ? row.deleted_budget_ids_json : [],
    sharedWalletScopeOverrides:
      row.shared_wallet_scope_json && typeof row.shared_wallet_scope_json === 'object'
        ? row.shared_wallet_scope_json
        : {},
    preferredLang: row.preferred_lang || 'my',
    pinEnabled: Boolean(row.pin_enabled),
    pinRequireOnStart: row.pin_require_on_start !== false,
    isAdmin,
    accountStatus: row.status,
    deletionRequestedAt: row.deletion_requested_at || null,
    deletionScheduledFor: row.deletion_scheduled_for || null,
    accountCreatedAt: row.created_at,
    invitedWorkspaces,
  };
}

async function seedDefaultWalletIfEmpty(client: any, accountId: string) {
  const existing = await client.query('SELECT id FROM public.wallets WHERE owner_id = $1 LIMIT 1', [accountId]);
  if (existing.rows.length === 0) {
    await client.query(
      `INSERT INTO public.wallets (
         id, owner_id, name, name_en, currency_code, exchange_rate, initial_balance, cached_balance,
         include_in_totals, is_default, color, icon, last_edited_by
       ) VALUES ('cash', $1, 'ငွေသား (Cash)', 'Cash', 'MMK', 1, 0, 0, true, true, '#10b981', 'Banknote', $1)
       ON CONFLICT (owner_id, id) DO NOTHING`,
      [accountId],
    );
  }
}

const registerSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(MIN_PASSWORD_LENGTH).max(128),
  displayName: z.string().max(120).optional(),
  preferredLang: z.enum(['my', 'en', 'th', 'zh']).optional(),
});

authRoutes.post('/register', async (c) => {
  const ip = extractClientIp(c);
  const rl = await checkRateLimit(`register:${ip}`, 10, 900);
  if (!rl.allowed) return c.json({ error: 'RATE_LIMITED', retryAfterSeconds: rl.retryAfterSeconds }, 429);

  const body = await c.req.json().catch(() => null);
  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: 'INVALID_INPUT', details: parsed.error.flatten() }, 400);

  const cfg = getConfig();
  const cleanEmail = parsed.data.email.trim().toLowerCase();
  const emailBlind = deriveBlindIndex(cleanEmail, cfg.blindIndexPepper);
  const passwordHash = await hashSecretArgon2id(parsed.data.password);

  try {
    const created = await withTenantTx({ serviceBypass: true }, async (client) => {
      const dup = await client.query('SELECT id FROM public.accounts WHERE email_blind_idx = $1', [emailBlind]);
      if (dup.rows.length > 0) {
        return { conflict: true as const };
      }
      const accountId = randomUUID();
      const isMaster = cleanEmail === cfg.masterAdminEmail;
      const ins = await client.query(
        `INSERT INTO public.accounts (
           id, email_blind_idx, password_hash, email_verified, preferred_lang, is_admin, plan
         ) VALUES ($1, $2, $3, false, $4, $5, $6)
         RETURNING *`,
        [accountId, emailBlind, passwordHash, parsed.data.preferredLang || 'my', false, isMaster ? 'premium' : 'free'],
      );
      const dek = await getOrCreateOwnerDek(client, accountId);
      const emailEnc = encryptSensitiveText(dek, cleanEmail, true);
      const nameEnc = encryptSensitiveText(dek, parsed.data.displayName || cleanEmail.split('@')[0]);
      const upd = await client.query(
        `UPDATE public.accounts
            SET email_enc = $2, email_iv_tag = $3,
                display_name_enc = $4, display_name_iv_tag = $5
          WHERE id = $1 RETURNING *`,
        [accountId, emailEnc.enc, emailEnc.ivTag, nameEnc.enc, nameEnc.ivTag],
      );
      await client.query(
        `INSERT INTO public.user_identities (account_id, provider, provider_subject)
         VALUES ($1, 'password', $2) ON CONFLICT DO NOTHING`,
        [accountId, emailBlind],
      );
      await seedDefaultWalletIfEmpty(client, accountId);
      await appendAuditLog(client, {
        actorId: accountId,
        actorEmail: cleanEmail,
        action: 'auth_register',
        targetId: accountId,
        result: 'success',
        ip,
      });
      return { conflict: false as const, row: upd.rows[0] || ins.rows[0], dek };
    });

    if (created.conflict) {
      return c.json({ error: 'EMAIL_ALREADY_EXISTS' }, 409);
    }

    const row = created.row;
    const session = await issueSessionTokens(
      c,
      {
        id: row.id,
        uuid: row.account_uuid,
        email: cleanEmail,
        plan: row.plan,
        isAdmin: honoredAdmin(row),
      },
      undefined,
      c.req.header('user-agent'),
    );

    return c.json(
      {
        accessToken: session.accessToken,
        expiresInSeconds: session.expiresInSeconds,
        user: buildAccountResponse(row, created.dek, honoredAdmin(row), ['password'], []),
      },
      201,
    );
  } catch (err: any) {
    return c.json({ error: 'REGISTER_FAILED', message: err?.message }, 500);
  }
});

const loginSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(1).max(128),
});

authRoutes.post('/login', async (c) => {
  const ip = extractClientIp(c);
  const rl = await checkRateLimit(`login:${ip}`, 20, 300);
  if (!rl.allowed) return c.json({ error: 'RATE_LIMITED', retryAfterSeconds: rl.retryAfterSeconds }, 429);

  const body = await c.req.json().catch(() => null);
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: 'INVALID_INPUT' }, 400);

  const cfg = getConfig();
  const cleanEmail = parsed.data.email.trim().toLowerCase();
  const emailBlind = deriveBlindIndex(cleanEmail, cfg.blindIndexPepper);

  const result = await withTenantTx({ serviceBypass: true }, async (client) => {
    const res = await client.query('SELECT * FROM public.accounts WHERE email_blind_idx = $1', [emailBlind]);
    const row = res.rows[0];
    if (!row || !row.password_hash) {
      await appendAuditLog(client, {
        actorEmail: cleanEmail,
        action: 'auth_login_failed',
        result: 'failed',
        detailSummary: row ? 'no_password_hash' : 'account_not_found',
        ip,
      });
      return null;
    }
    const ok = await verifySecretArgon2id(row.password_hash, parsed.data.password);
    if (!ok) {
      await appendAuditLog(client, {
        actorId: row.id,
        actorEmail: cleanEmail,
        action: 'auth_login_failed',
        result: 'failed',
        detailSummary: 'wrong_password',
        ip,
      });
      return null;
    }
    // Password possession is the verification path for the configured master
    // admin. Password login previously never set email_verified, so requiring
    // that flag locked the master admin out.
    let account = row;
    if (cleanEmail === cfg.masterAdminEmail && (!account.email_verified || !account.is_admin)) {
      const promoted = await client.query(
        `UPDATE public.accounts
            SET email_verified = true, is_admin = true, updated_at = now()
          WHERE id = $1
          RETURNING *`,
        [account.id],
      );
      account = promoted.rows[0] || account;
    }
    const dek = await getOrCreateOwnerDek(client, account.id);
    const ids = await client.query<{ provider: string }>(
      'SELECT DISTINCT provider FROM public.user_identities WHERE account_id = $1',
      [account.id],
    );
    const ws = await client.query(
      `SELECT sw.owner_id AS uid, sw.owner_name AS "displayName", sw.name, sw.id AS "sharedDocId", swm.include_in_member_totals
         FROM public.shared_workspace_members swm
         JOIN public.shared_workspaces sw ON sw.id = swm.shared_workspace_id
        WHERE swm.member_account_id = $1 AND sw.status = 'active'`,
      [account.id],
    );
    await appendAuditLog(client, {
      actorId: account.id,
      actorEmail: cleanEmail,
      action: 'auth_login',
      targetId: account.id,
      result: 'success',
      ip,
    });
    return {
      row: account,
      dek,
      providers: ids.rows.map((r) => r.provider),
      invitedWorkspaces: ws.rows,
    };
  });

  if (!result) {
    return c.json({ error: 'INVALID_CREDENTIALS' }, 401);
  }

  const session = await issueSessionTokens(
    c,
    {
      id: result.row.id,
      uuid: result.row.account_uuid,
      email: cleanEmail,
      plan: result.row.plan,
      isAdmin: honoredAdmin(result.row),
    },
    undefined,
    c.req.header('user-agent'),
  );

  return c.json({
    accessToken: session.accessToken,
    expiresInSeconds: session.expiresInSeconds,
    user: buildAccountResponse(
      result.row,
      result.dek,
      honoredAdmin(result.row),
      result.providers,
      result.invitedWorkspaces,
    ),
  });
});

interface ExternalIdentityExchangeParams {
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
  picture?: string;
  identityProvider: 'google.com' | 'firebase_migrated' | 'supabase';
  auditAction: string;
  preferredLang: SupportedLang;
}

async function exchangeVerifiedExternalIdentity(
  c: Context,
  ip: string,
  identity: ExternalIdentityExchangeParams,
) {
  const cfg = getConfig();
  const cleanEmail = identity.email.trim().toLowerCase();
  const emailBlind = cleanEmail ? deriveBlindIndex(cleanEmail, cfg.blindIndexPepper) : null;

  const result = await withTenantTx({ serviceBypass: true }, async (client) => {
    // 1. Lookup by external identity OR direct account id OR blind email index (prevents duplicate splits)
    let res = await client.query('SELECT * FROM public.accounts WHERE id = $1', [identity.uid]);
    if (res.rows.length === 0) {
      res = await client.query(
        `SELECT a.* FROM public.accounts a
           JOIN public.user_identities ui ON ui.account_id = a.id
          WHERE ui.provider_subject = $1 LIMIT 1`,
        [identity.uid],
      );
    }
    if (res.rows.length === 0 && emailBlind) {
      res = await client.query('SELECT * FROM public.accounts WHERE email_blind_idx = $1 LIMIT 1', [emailBlind]);
    }

    let row = res.rows[0];
    if (!row) {
      const isMaster = cleanEmail === cfg.masterAdminEmail;
      const ins = await client.query(
        `INSERT INTO public.accounts (
           id, email_blind_idx, email_verified, preferred_lang, is_admin, plan
         ) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [identity.uid, emailBlind, identity.emailVerified, identity.preferredLang, isMaster && identity.emailVerified, isMaster ? 'premium' : 'free'],
      );
      row = ins.rows[0];
    }

    const dek = await getOrCreateOwnerDek(client, row.id);
    if (cleanEmail && (!row.email_enc || !row.display_name_enc)) {
      const eEnc = encryptSensitiveText(dek, cleanEmail, true);
      const nEnc = encryptSensitiveText(dek, identity.name || cleanEmail.split('@')[0]);
      const pEnc = encryptSensitiveText(dek, identity.picture || '');
      const upd = await client.query(
        `UPDATE public.accounts
            SET email_enc = COALESCE(email_enc, $2),
                email_iv_tag = COALESCE(email_iv_tag, $3),
                email_blind_idx = COALESCE(email_blind_idx, $4),
                display_name_enc = COALESCE(display_name_enc, $5),
                display_name_iv_tag = COALESCE(display_name_iv_tag, $6),
                photo_url_enc = COALESCE(photo_url_enc, $7),
                photo_url_iv_tag = COALESCE(photo_url_iv_tag, $8),
                email_verified = email_verified OR $9,
                updated_at = now()
          WHERE id = $1 RETURNING *`,
        [
          row.id,
          eEnc.enc,
          eEnc.ivTag,
          emailBlind,
          nEnc.enc,
          nEnc.ivTag,
          pEnc.enc,
          pEnc.ivTag,
          identity.emailVerified,
        ],
      );
      row = upd.rows[0];
    }

    if (identity.emailVerified && !row.email_verified) {
      const verified = await client.query(
        'UPDATE public.accounts SET email_verified = true, updated_at = now() WHERE id = $1 RETURNING *',
        [row.id],
      );
      row = verified.rows[0] || row;
    }
    if (identity.emailVerified && cleanEmail === cfg.masterAdminEmail && !row.is_admin) {
      const promoted = await client.query('UPDATE public.accounts SET is_admin = true, updated_at = now() WHERE id = $1 RETURNING *', [row.id]);
      row = promoted.rows[0] || row;
    }

    await client.query(
      `INSERT INTO public.user_identities (account_id, provider, provider_subject)
       VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
      [row.id, identity.identityProvider, identity.uid],
    );
    await seedDefaultWalletIfEmpty(client, row.id);

    // Link pending shared workspace invitations matching user's blind email index
    if (emailBlind) {
      await client.query(
        `UPDATE public.shared_workspace_members
            SET member_account_id = $1, joined_at = COALESCE(joined_at, now())
          WHERE member_email_blind_idx = $2 AND (member_account_id IS NULL OR member_account_id = $1)`,
        [row.id, emailBlind],
      );
    }

    const ids = await client.query<{ provider: string }>(
      'SELECT DISTINCT provider FROM public.user_identities WHERE account_id = $1',
      [row.id],
    );
    const ws = await client.query(
      `SELECT sw.owner_id AS uid, sw.owner_name AS "displayName", sw.name, sw.id AS "sharedDocId", swm.include_in_member_totals
         FROM public.shared_workspace_members swm
         JOIN public.shared_workspaces sw ON sw.id = swm.shared_workspace_id
        WHERE swm.member_account_id = $1 AND sw.status = 'active'`,
      [row.id],
    );
    await appendAuditLog(client, {
      actorId: row.id,
      actorEmail: cleanEmail,
      action: identity.auditAction,
      targetId: row.id,
      result: 'success',
      ip,
    });
    return { row, dek, providers: ids.rows.map((r) => r.provider), invitedWorkspaces: ws.rows };
  });

  const session = await issueSessionTokens(
    c,
    {
      id: result.row.id,
      uuid: result.row.account_uuid,
      email: cleanEmail,
      plan: result.row.plan,
      isAdmin: honoredAdmin(result.row),
    },
    undefined,
    c.req.header('user-agent'),
  );

  return {
    accessToken: session.accessToken,
    expiresInSeconds: session.expiresInSeconds,
    user: buildAccountResponse(
      result.row,
      result.dek,
      honoredAdmin(result.row),
      result.providers,
      result.invitedWorkspaces,
    ),
  };
}

// Exchange Firebase Auth ID Token (Google SSO / Legacy Password) -> Native Ed25519 JWT + HttpOnly Cookie
authRoutes.post('/exchange-firebase', async (c) => {
  const ip = extractClientIp(c);
  const rl = await checkRateLimit(`exchange:${ip}`, 30, 300);
  if (!rl.allowed) return c.json({ error: 'RATE_LIMITED', retryAfterSeconds: rl.retryAfterSeconds }, 429);

  const body = (await c.req.json().catch(() => null)) as { idToken?: string; preferredLang?: string } | null;
  const idToken = String(body?.idToken || '').trim();
  if (!idToken) return c.json({ error: 'MISSING_FIREBASE_ID_TOKEN' }, 400);

  let fbUser;
  try {
    fbUser = await verifyFirebaseIdToken(idToken);
  } catch (err: any) {
    return c.json({ error: 'INVALID_FIREBASE_TOKEN', message: err?.message }, 401);
  }

  const payload = await exchangeVerifiedExternalIdentity(c, ip, {
    uid: fbUser.uid,
    email: fbUser.email,
    emailVerified: fbUser.emailVerified,
    name: fbUser.name,
    picture: fbUser.picture,
    identityProvider: fbUser.signInProvider === 'google.com' ? 'google.com' : 'firebase_migrated',
    auditAction: 'auth_firebase_exchange',
    preferredLang: normalizeSupportedLang(body?.preferredLang),
  });
  return c.json(payload);
});

// Exchange Supabase Auth JWT (ES256 via JWKS or configured HS256) -> Native Ed25519 JWT + HttpOnly Cookie
authRoutes.post('/exchange-supabase', async (c) => {
  const ip = extractClientIp(c);
  const body = (await c.req.json().catch(() => null)) as {
    accessToken?: string;
    token?: string;
    preferredLang?: string;
  } | null;

  const outcome = await exchangeSupabaseAccessToken(
    {
      ip,
      accessToken: body?.accessToken,
      token: body?.token,
      preferredLang: body?.preferredLang,
    },
    {
      rateLimit: checkRateLimit,
      exchangeIdentity: (identity) => exchangeVerifiedExternalIdentity(c, ip, identity),
    },
  );
  return c.json(outcome.body, outcome.status);
});

// Refresh Token Rotation with Reuse Detection
authRoutes.post('/refresh', async (c) => {
  const cfg = getConfig();
  const cookieVal = readRefreshCookie(c);
  if (!cookieVal) return c.json({ error: 'NO_REFRESH_COOKIE' }, 401);
  const parts = cookieVal.split('.');
  if (parts.length !== 3) return c.json({ error: 'MALFORMED_REFRESH_COOKIE' }, 401);
  const [familyId, presentedJti, rawSecret] = parts;
  const r = getRedis();

  const redisRaw = await r.get(`rt:${familyId}`);
  if (!redisRaw) {
    return c.json({ error: 'REFRESH_EXPIRED_OR_UNKNOWN' }, 401);
  }
  const state = JSON.parse(redisRaw) as {
    accountId: string;
    uuid: string;
    email: string;
    plan: 'free' | 'premium';
    isAdmin: boolean;
    currentJti: string;
    tokenHash: string;
  };

  // Reuse Detection: if presented JTI or secret does not match latest rotated token -> compromise! Revoke ENTIRE family!
  const presentedHash = sha256Hex(rawSecret);
  if (state.currentJti !== presentedJti || state.tokenHash !== presentedHash) {
    await r.del(`rt:${familyId}`);
    await r.set(`rt_revoked:${familyId}`, '1', 'EX', REFRESH_TTL_SECONDS);
    await withTenantTx({ serviceBypass: true }, async (client) => {
      await client.query(
        `UPDATE security.refresh_token_families
            SET revoked_at = now(), revoked_reason = 'reuse_detected'
          WHERE family_id = $1`,
        [familyId],
      );
      await appendAuditLog(client, {
        actorId: state.accountId,
        action: 'refresh_token_reuse_detected',
        targetId: familyId,
        result: 'blocked',
        detailSummary: 'Revoked token family on replay attempt',
        ip: extractClientIp(c),
      });
    });
    deleteCookie(c, getRefreshCookieName(), { path: '/api/v2/auth' });
    return c.json({ error: 'REFRESH_TOKEN_REUSE_DETECTED' }, 401);
  }

  // Rotate cleanly keeping familyId
  const freshUser = await withTenantTx({ serviceBypass: true }, async (client) => {
    const res = await client.query('SELECT id, account_uuid, plan, is_admin, email_verified, status, password_hash FROM public.accounts WHERE id = $1', [
      state.accountId,
    ]);
    let row = res.rows[0];
    if (
      row &&
      row.password_hash &&
      state.email.trim().toLowerCase() === cfg.masterAdminEmail &&
      (!row.email_verified || !row.is_admin)
    ) {
      const promoted = await client.query(
        `UPDATE public.accounts
            SET email_verified = true, is_admin = true, updated_at = now()
          WHERE id = $1
          RETURNING id, account_uuid, plan, is_admin, email_verified, status, password_hash`,
        [row.id],
      );
      row = promoted.rows[0] || row;
    }
    return row;
  });
  if (!freshUser || freshUser.status === 'purged') {
    await r.del(`rt:${familyId}`);
    deleteCookie(c, getRefreshCookieName(), { path: '/api/v2/auth' });
    return c.json({ error: 'ACCOUNT_DISABLED' }, 401);
  }

  const nextSession = await issueSessionTokens(
    c,
    {
      id: freshUser.id,
      uuid: freshUser.account_uuid,
      email: state.email,
      plan: freshUser.plan === 'premium' ? 'premium' : 'free',
      isAdmin: honoredAdmin(freshUser),
    },
    familyId,
    c.req.header('user-agent'),
  );

  return c.json({
    accessToken: nextSession.accessToken,
    expiresInSeconds: nextSession.expiresInSeconds,
  });
});

authRoutes.post('/logout', async (c) => {
  const cookieVal = readRefreshCookie(c);
  if (cookieVal) {
    const [familyId] = cookieVal.split('.');
    if (familyId) {
      const r = getRedis();
      await r.del(`rt:${familyId}`);
      await r.set(`rt_revoked:${familyId}`, '1', 'EX', REFRESH_TTL_SECONDS);
      await withTenantTx({ serviceBypass: true }, async (client) => {
        await client.query(
          `UPDATE security.refresh_token_families SET revoked_at = now(), revoked_reason = 'user_logout' WHERE family_id = $1`,
          [familyId],
        );
      }).catch(() => {});
    }
  }
  deleteCookie(c, getRefreshCookieName(), { path: '/api/v2/auth' });
  return c.json({ ok: true });
});

authRoutes.get('/me', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  const data = await withTenantTx({ userId: auth.sub, isAdmin: auth.isAdmin }, async (client) => {
    const res = await client.query('SELECT * FROM public.accounts WHERE id = $1', [auth.sub]);
    const row = res.rows[0];
    if (!row) return null;
    const dek = await getOrCreateOwnerDek(client, row.id);
    const ids = await client.query<{ provider: string }>(
      'SELECT DISTINCT provider FROM public.user_identities WHERE account_id = $1',
      [row.id],
    );
    const ws = await client.query(
      `SELECT sw.owner_id AS uid, sw.owner_name AS "displayName", sw.name, sw.id AS "sharedDocId", swm.include_in_member_totals
         FROM public.shared_workspace_members swm
         JOIN public.shared_workspaces sw ON sw.id = swm.shared_workspace_id
        WHERE swm.member_account_id = $1 AND sw.status = 'active'`,
      [row.id],
    );
    return buildAccountResponse(
      row,
      dek,
      honoredAdmin(row),
      ids.rows.map((r) => r.provider),
      ws.rows,
    );
  });
  if (!data) return c.json({ error: 'NOT_FOUND' }, 404);
  return c.json({ user: data });
});

authRoutes.patch('/me', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  const body = (await c.req.json().catch(() => ({}))) as Record<string, any>;
  await withTenantTx({ userId: auth.sub, isAdmin: auth.isAdmin }, async (client) => {
    const dek = await getOrCreateOwnerDek(client, auth.sub);
    const sets: string[] = ['updated_at = now()', 'version = version + 1'];
    const params: any[] = [auth.sub];
    let idx = 2;

    if (typeof body.displayName === 'string' && body.displayName.trim()) {
      const enc = encryptSensitiveText(dek, body.displayName.trim().slice(0, 120));
      sets.push(`display_name_enc = $${idx++}`, `display_name_iv_tag = $${idx++}`);
      params.push(enc.enc, enc.ivTag);
    }
    if (typeof body.dailySpendingLimit === 'number' && Number.isFinite(body.dailySpendingLimit) && body.dailySpendingLimit >= 0) {
      sets.push(`daily_spending_limit = $${idx++}`);
      params.push(Math.round(body.dailySpendingLimit));
    }
    if (typeof body.monthlySavingsTarget === 'number' && Number.isFinite(body.monthlySavingsTarget) && body.monthlySavingsTarget >= 0) {
      sets.push(`monthly_savings_target = $${idx++}`);
      params.push(Math.round(body.monthlySavingsTarget));
    }
    if (typeof body.savingsTargetEnabled === 'boolean') {
      sets.push(`savings_target_enabled = $${idx++}`);
      params.push(body.savingsTargetEnabled);
    }
    if (Array.isArray(body.customUnits)) {
      const cleanUnits = body.customUnits.filter((u) => typeof u === 'string' && u.trim()).slice(0, 100);
      sets.push(`custom_units_json = $${idx++}::jsonb`);
      params.push(JSON.stringify(cleanUnits));
    }
    if (Array.isArray(body.customGasStations)) {
      const cleanStations = body.customGasStations.filter((g) => typeof g === 'string' && g.trim()).slice(0, 100);
      sets.push(`custom_gas_stations_json = $${idx++}::jsonb`);
      params.push(JSON.stringify(cleanStations));
    }
    if (Array.isArray(body.deletedCategoryIds)) {
      const cleanDelCats = Array.from(new Set(body.deletedCategoryIds.filter((x) => typeof x === 'string' && x.trim()))).slice(0, 200);
      sets.push(`deleted_category_ids_json = $${idx++}::jsonb`);
      params.push(JSON.stringify(cleanDelCats));
    }
    if (Array.isArray(body.deletedBudgetIds)) {
      const cleanDelBuds = Array.from(new Set(body.deletedBudgetIds.filter((x) => typeof x === 'string' && x.trim()))).slice(0, 200);
      sets.push(`deleted_budget_ids_json = $${idx++}::jsonb`);
      params.push(JSON.stringify(cleanDelBuds));
    }
    if (body.sharedWalletScopeOverrides && typeof body.sharedWalletScopeOverrides === 'object' && !Array.isArray(body.sharedWalletScopeOverrides)) {
      const cleanScope: Record<string, boolean> = {};
      for (const [k, v] of Object.entries(body.sharedWalletScopeOverrides)) {
        if (typeof k === 'string' && typeof v === 'boolean') cleanScope[k] = v;
      }
      sets.push(`shared_wallet_scope_json = $${idx++}::jsonb`);
      params.push(JSON.stringify(cleanScope));
    }
    if (typeof body.preferredLang === 'string' && ['my', 'en', 'th', 'zh'].includes(body.preferredLang)) {
      sets.push(`preferred_lang = $${idx++}`);
      params.push(body.preferredLang);
    }
    if (typeof body.pinEnabled === 'boolean') {
      sets.push(`pin_enabled = $${idx++}`);
      params.push(body.pinEnabled);
    }
    if (typeof body.pinRequireOnStart === 'boolean') {
      sets.push(`pin_require_on_start = $${idx++}`);
      params.push(body.pinRequireOnStart);
    }
    await client.query(`UPDATE public.accounts SET ${sets.join(', ')} WHERE id = $1`, params);
  });
  return c.json({ ok: true });
});

// Step-Up Token Issuance via Password or Firebase recent re-auth
authRoutes.post('/stepup/password', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  const rl = await checkRateLimit(`stepup:${auth.sub}`, 10, 300);
  if (!rl.allowed) return c.json({ error: 'RATE_LIMITED', retryAfterSeconds: rl.retryAfterSeconds }, 429);

  const body = (await c.req.json().catch(() => null)) as { password?: string; firebaseIdToken?: string } | null;
  const cfg = getConfig();
  let verifiedMethod: 'password' | 'google' | null = null;

  if (body?.password) {
    const hash = await withTenantTx({ userId: auth.sub }, async (client) => {
      const r = await client.query<{ password_hash: string | null }>('SELECT password_hash FROM public.accounts WHERE id = $1', [auth.sub]);
      return r.rows[0]?.password_hash || null;
    });
    if (hash && (await verifySecretArgon2id(hash, body.password))) {
      verifiedMethod = 'password';
    }
  } else if (body?.firebaseIdToken) {
    try {
      const fb = await verifyFirebaseIdToken(body.firebaseIdToken);
      if (fb.uid === auth.sub || (fb.email && fb.email === auth.email)) {
        verifiedMethod = 'google';
      }
    } catch {
      verifiedMethod = null;
    }
  }

  if (!verifiedMethod) {
    return c.json({ error: 'STEP_UP_VERIFICATION_FAILED' }, 401);
  }
  const jti = randomUUID();
  await getRedis().set(`stepup:${jti}`, auth.sub, 'EX', 300);
  const stepupToken = await signStepUpJwt(auth.sub, jti, verifiedMethod, cfg.ed25519PrivateKey, cfg.ed25519KeyId);
  return c.json({ stepupToken, method: verifiedMethod, expiresInSeconds: 300 });
});

// Set / update account password
authRoutes.post('/password/set', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  const body = (await c.req.json().catch(() => null)) as { newPassword?: string; currentPassword?: string } | null;
  const newPw = String(body?.newPassword || '');
  if (newPw.length < MIN_PASSWORD_LENGTH || newPw.length > 128) {
    return c.json({ error: 'INVALID_PASSWORD_LENGTH' }, 400);
  }
  const currentHash = await withTenantTx({ userId: auth.sub }, async (client) => {
    const r = await client.query<{ password_hash: string | null }>('SELECT password_hash FROM public.accounts WHERE id = $1', [auth.sub]);
    return r.rows[0]?.password_hash || null;
  });
  if (currentHash) {
    if (!body?.currentPassword || !(await verifySecretArgon2id(currentHash, body.currentPassword))) {
      return c.json({ error: 'CURRENT_PASSWORD_INVALID' }, 401);
    }
  }
  const nextHash = await hashSecretArgon2id(newPw);
  await withTenantTx({ userId: auth.sub }, async (client) => {
    await client.query('UPDATE public.accounts SET password_hash = $2, updated_at = now() WHERE id = $1', [auth.sub, nextHash]);
    const emailRow = await client.query<{ email_blind_idx: string | null }>('SELECT email_blind_idx FROM public.accounts WHERE id = $1', [auth.sub]);
    if (emailRow.rows[0]?.email_blind_idx) {
      await client.query(
        `INSERT INTO public.user_identities (account_id, provider, provider_subject)
         VALUES ($1, 'password', $2) ON CONFLICT DO NOTHING`,
        [auth.sub, emailRow.rows[0].email_blind_idx],
      );
    }
  });
  return c.json({ ok: true });
});

// Argon2id Server-Verified App Lock PIN (replaces client PBKDF2/plaintext)
authRoutes.post('/pin/set', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  const body = (await c.req.json().catch(() => null)) as { pin?: string; requireOnStart?: boolean } | null;
  const pin = String(body?.pin || '').trim();
  if (!/^\d{4,8}$/.test(pin)) return c.json({ error: 'INVALID_PIN_FORMAT' }, 400);
  const pinHash = await hashSecretArgon2id(pin);
  await withTenantTx({ userId: auth.sub }, async (client) => {
    await client.query(
      `UPDATE public.accounts
          SET pin_hash = $2, pin_enabled = true, pin_require_on_start = $3, updated_at = now()
        WHERE id = $1`,
      [auth.sub, pinHash, body?.requireOnStart !== false],
    );
  });
  return c.json({ ok: true });
});

authRoutes.post('/pin/verify', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  const rl = await checkRateLimit(`pin_fail:${auth.sub}`, 5, 30);
  if (!rl.allowed) return c.json({ error: 'PIN_LOCKED', retryAfterSeconds: rl.retryAfterSeconds }, 429);

  const body = (await c.req.json().catch(() => null)) as { pin?: string } | null;
  const pin = String(body?.pin || '').trim();
  const pinHash = await withTenantTx({ userId: auth.sub }, async (client) => {
    const r = await client.query<{ pin_hash: string | null }>('SELECT pin_hash FROM public.accounts WHERE id = $1', [auth.sub]);
    return r.rows[0]?.pin_hash || null;
  });
  if (!pinHash) return c.json({ error: 'PIN_NOT_CONFIGURED' }, 400);
  const valid = await verifySecretArgon2id(pinHash, pin);
  if (!valid) return c.json({ valid: false, error: 'PIN_MISMATCH' }, 401);
  await getRedis().del(`rl:pin_fail:${auth.sub}`);
  return c.json({ valid: true });
});

// Account Deletion Request (STEP-UP GATED + 90-day Retention Soft-Delete)
authRoutes.post('/account/delete-request', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  const stepUp = await consumeStepUpToken(c, auth.sub);
  if (!stepUp.ok) return stepUp.response;

  const body = (await c.req.json().catch(() => ({}))) as { confirmSoloSharedDelete?: boolean };
  const outcome = await withTenantTx({ userId: auth.sub, isolationLevel: 'SERIALIZABLE' }, async (client) => {
    // Check shared wallets owned by user that have other active members
    const ownedShared = await client.query(
      `SELECT sw.id, sw.name,
              COUNT(swm.id) FILTER (WHERE swm.member_account_id IS DISTINCT FROM $1) AS other_members
         FROM public.shared_workspaces sw
         LEFT JOIN public.shared_workspace_members swm ON swm.shared_workspace_id = sw.id
        WHERE sw.owner_id = $1 AND sw.status = 'active'
        GROUP BY sw.id, sw.name`,
      [auth.sub],
    );
    const blocked = ownedShared.rows.filter((r) => Number(r.other_members) > 0);
    if (blocked.length > 0) {
      return {
        ok: false as const,
        code: 'OWNED_SHARED_WALLETS_NEED_TRANSFER',
        blockedSharedWallets: blocked.map((b) => ({ id: b.id, name: b.name })),
      };
    }
    const solo = ownedShared.rows.filter((r) => Number(r.other_members) === 0);
    if (solo.length > 0 && !body.confirmSoloSharedDelete) {
      return {
        ok: false as const,
        code: 'CONFIRM_SOLO_SHARED_DELETE',
        soloSharedWallets: solo.map((s) => ({ id: s.id, name: s.name })),
      };
    }

    const scheduledFor = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString();
    await client.query(
      `UPDATE public.accounts
          SET status = 'pending_deletion',
              deletion_requested_at = now(),
              deletion_scheduled_for = $2,
              retention_until = $2,
              updated_at = now()
        WHERE id = $1`,
      [auth.sub, scheduledFor],
    );
    await appendAuditLog(client, {
      actorId: auth.sub,
      actorEmail: auth.email,
      action: 'account_delete_request',
      targetId: auth.sub,
      result: 'success',
      detailSummary: `stepup=${stepUp.method}, scheduled=${scheduledFor}`,
      ip: extractClientIp(c),
    });
    return { ok: true as const, deletionScheduledFor: scheduledFor };
  });

  if (!outcome.ok) {
    return c.json(outcome, 409);
  }
  return c.json(outcome);
});

authRoutes.post('/account/trial-claim', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  const outcome = await withTenantTx({ userId: auth.sub, isolationLevel: 'SERIALIZABLE' }, async (client) => {
    const upd = await client.query(
      `UPDATE public.accounts
          SET plan = 'premium',
              trial_claimed = true,
              trial_claimed_at = now(),
              premium_activated_at = now(),
              premium_months = 3,
              premium_expires_at = (now() + interval '90 days'),
              updated_at = now()
        WHERE id = $1 AND trial_claimed = false
        RETURNING *`,
      [auth.sub],
    );
    if (!upd.rows[0]) {
      return { alreadyClaimed: true as const };
    }
    const row = upd.rows[0];
    const dek = await getOrCreateOwnerDek(client, row.id);
    const ids = await client.query<{ provider: string }>(
      'SELECT DISTINCT provider FROM public.user_identities WHERE account_id = $1',
      [row.id],
    );
    const ws = await client.query(
      `SELECT sw.owner_id AS uid, sw.owner_name AS "displayName", sw.name, sw.id AS "sharedDocId", swm.include_in_member_totals
         FROM public.shared_workspace_members swm
         JOIN public.shared_workspaces sw ON sw.id = swm.shared_workspace_id
        WHERE swm.member_account_id = $1 AND sw.status = 'active'`,
      [row.id],
    );
    await appendAuditLog(client, {
      actorId: auth.sub,
      actorEmail: auth.email,
      action: 'account_trial_claim',
      targetId: auth.sub,
      result: 'success',
      ip: extractClientIp(c),
    });
    return {
      alreadyClaimed: false as const,
      user: buildAccountResponse(
        row,
        dek,
        honoredAdmin(row),
        ids.rows.map((r) => r.provider),
        ws.rows,
      ),
    };
  });
  if (outcome.alreadyClaimed) {
    return c.json({ ok: false, error: 'TRIAL_ALREADY_CLAIMED' }, 409);
  }
  return c.json({ ok: true, user: outcome.user });
});

authRoutes.post('/account/cancel-deletion', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  await withTenantTx({ userId: auth.sub }, async (client) => {
    await client.query(
      `UPDATE public.accounts
          SET status = 'active',
              deletion_requested_at = NULL,
              deletion_scheduled_for = NULL,
              retention_until = NULL,
              updated_at = now()
        WHERE id = $1 AND status = 'pending_deletion'`,
      [auth.sub],
    );
    await appendAuditLog(client, {
      actorId: auth.sub,
      action: 'account_cancel_deletion',
      targetId: auth.sub,
      result: 'success',
      ip: extractClientIp(c),
    });
  });
  return c.json({ ok: true });
});
