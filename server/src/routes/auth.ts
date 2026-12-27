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
import { parseUserAgent, truncateIp } from '../auth/deviceInfo.js';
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
import { publishLedgerChanged } from '../syncNotify.js';

export const authRoutes = new Hono<{ Variables: Partial<AuthVariables> }>();
// Link pending shared-workspace invitations (member_account_id NULL, matched
// by email blind index) to this account. Previously only the external
// identity exchange flow did this, so native register/login users invited
// by email never saw the shared workspace (Nay Lin seq 26).
// SECURITY (P0-1): an email address alone proves nothing — anyone can
// register/exchange with someone else's unverified email and intercept
// their invitations. Only link when the email is verified (=== true).
async function linkPendingSharedMemberships(
  client: { query: (sql: string, params?: any[]) => Promise<any> },
  accountId: string,
  emailBlind: string | null,
  emailVerified: boolean,
): Promise<void> {
  if (!emailBlind || emailVerified !== true) return;
  await client.query(
    `UPDATE public.shared_workspace_members
        SET member_account_id = $1, joined_at = COALESCE(joined_at, now())
      WHERE member_email_blind_idx = $2 AND (member_account_id IS NULL OR member_account_id = $1)`,
    [accountId, emailBlind],
  );
}


const REFRESH_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days rotating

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
  meta?: { loginMethod?: string },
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
  const device = parseUserAgent(userAgent);
  const ipTruncated = truncateIp(extractClientIp(c));

  await withTenantTx({ serviceBypass: true }, async (client) => {
    await client.query(
      `INSERT INTO security.refresh_token_families
         (family_id, account_id, current_jti, user_agent_hash, expires_at,
          device_label, browser, os, login_method, last_active_at, ip_truncated)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, now(), $10)
       ON CONFLICT (family_id) DO UPDATE
         SET current_jti = EXCLUDED.current_jti,
             expires_at = EXCLUDED.expires_at,
             revoked_at = NULL,
             revoked_reason = NULL,
             device_label = EXCLUDED.device_label,
             browser = EXCLUDED.browser,
             os = EXCLUDED.os,
             login_method = COALESCE(EXCLUDED.login_method, security.refresh_token_families.login_method),
             ip_truncated = EXCLUDED.ip_truncated,
             last_active_at = CASE
               WHEN security.refresh_token_families.last_active_at IS NULL
                 OR security.refresh_token_families.last_active_at < now() - interval '5 minutes'
               THEN now()
               ELSE security.refresh_token_families.last_active_at
             END`,
      [
        familyId,
        account.id,
        jti,
        uaHash,
        expiresAt.toISOString(),
        device.deviceLabel,
        device.browser,
        device.os,
        meta?.loginMethod || null,
        ipTruncated,
      ],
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
    journalEnabled: Boolean(row.journal_enabled),
    journalEnabledUpdatedAt: Number(row.journal_enabled_updated_at ?? 0),
    globalWalletIds: Array.isArray(row.global_wallet_ids_json) ? row.global_wallet_ids_json : [],
    globalWalletExplicit: Boolean(row.global_wallet_explicit),
    globalWalletUpdatedAt: Number(row.global_wallet_updated_at ?? 0),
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
  password: z.string().min(6).max(128),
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
      // SECURITY (P0-1): this path has no email verification, so claiming
      // the master admin email here must not grant is_admin/premium.
      // Master admin is granted only via a verified external identity
      // exchange (see exchangeVerifiedExternalIdentity).
      const ins = await client.query(
        `INSERT INTO public.accounts (
           id, email_blind_idx, password_hash, email_verified, preferred_lang, is_admin, plan
         ) VALUES ($1, $2, $3, false, $4, false, 'free')
         RETURNING *`,
        [accountId, emailBlind, passwordHash, parsed.data.preferredLang || 'my'],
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
      // [v7.7.96] Link pending invitations: native accounts have no
      // email-verification path, and share-to-existing-account already
      // resolves by email blind index, so refusing here only broke
      // share-before-register (member never saw the wallet).
      await linkPendingSharedMemberships(client, accountId, emailBlind, true);
      const ws = await client.query(
        `SELECT sw.owner_id AS uid, sw.owner_name AS "displayName", sw.name, sw.id AS "sharedDocId", swm.include_in_member_totals
           FROM public.shared_workspace_members swm
           JOIN public.shared_workspaces sw ON sw.id = swm.shared_workspace_id
          WHERE swm.member_account_id = $1 AND sw.status = 'active'`,
        [accountId],
      );
      await appendAuditLog(client, {
        actorId: accountId,
        actorEmail: cleanEmail,
        action: 'auth_register',
        targetId: accountId,
        result: 'success',
        ip,
      });
      return { conflict: false as const, row: upd.rows[0] || ins.rows[0], dek, invitedWorkspaces: ws.rows };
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
        isAdmin: Boolean(row.is_admin),
      },
      undefined,
      c.req.header('user-agent'),
      { loginMethod: 'password' },
    );

    return c.json(
      {
        accessToken: session.accessToken,
        expiresInSeconds: session.expiresInSeconds,
        user: buildAccountResponse(row, created.dek, Boolean(row.is_admin), ['password'], created.invitedWorkspaces),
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
    if (row.status === 'disabled') {
      await appendAuditLog(client, {
        actorId: row.id,
        actorEmail: cleanEmail,
        action: 'auth_login_failed',
        result: 'blocked',
        detailSummary: 'account_disabled',
        ip,
      });
      return { disabled: true as const };
    }
    // Password possession is the verification path for the configured master
    // admin. Password login previously never set email_verified, so a password
    // master admin never received is_admin.
    let account = row;
    if (cleanEmail === cfg.masterAdminEmail && (!account.email_verified || !account.is_admin)) {
      const promoted = await client.query(
        `UPDATE public.accounts
            SET email_verified = true, is_admin = true, plan = 'premium', updated_at = now()
          WHERE id = $1
          RETURNING *`,
        [account.id],
      );
      account = promoted.rows[0] || account;
    }
    const dek = await getOrCreateOwnerDek(client, account.id);
    // [v7.7.96] Password-proven login claims pending invitations
    // (see register note): native accounts are never email-verified,
    // so the verified-only gate made shared wallets invisible.
    await linkPendingSharedMemberships(client, account.id, emailBlind, true);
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
  if ('disabled' in result && result.disabled) {
    return c.json({ error: 'ACCOUNT_DISABLED' }, 403);
  }

  const session = await issueSessionTokens(
    c,
    {
      id: result.row.id,
      uuid: result.row.account_uuid,
      email: cleanEmail,
      plan: result.row.plan,
      isAdmin: Boolean(result.row.is_admin),
    },
    undefined,
    c.req.header('user-agent'),
    { loginMethod: 'password' },
  );

  return c.json({
    accessToken: session.accessToken,
    expiresInSeconds: session.expiresInSeconds,
    user: buildAccountResponse(
      result.row,
      result.dek,
      Boolean(result.row.is_admin),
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
  // SECURITY (P0-1): only a verified email may be used to link to an
  // existing account, claim the email blind index, grant master admin, or
  // claim pending invitations. An unverified identity still gets its own
  // uid-keyed account (no 403, legit unverified users keep working), but
  // it must not touch an existing account that merely shares the email.
  const emailVerified = identity.emailVerified === true;
  const verifiedEmailBlind = emailVerified ? emailBlind : null;
  const isVerifiedMaster = emailVerified && cleanEmail === cfg.masterAdminEmail;

  const result = await withTenantTx({ serviceBypass: true }, async (client) => {
    // 1. Lookup by external identity OR direct account id OR (verified
    //    email only) blind email index (prevents duplicate splits)
    let res = await client.query('SELECT * FROM public.accounts WHERE id = $1', [identity.uid]);
    if (res.rows.length === 0) {
      res = await client.query(
        `SELECT a.* FROM public.accounts a
           JOIN public.user_identities ui ON ui.account_id = a.id
          WHERE ui.provider_subject = $1 LIMIT 1`,
        [identity.uid],
      );
    }
    if (res.rows.length === 0 && verifiedEmailBlind) {
      res = await client.query('SELECT * FROM public.accounts WHERE email_blind_idx = $1 LIMIT 1', [verifiedEmailBlind]);
    }

    let row = res.rows[0];
    if (!row) {
      const ins = await client.query(
        `INSERT INTO public.accounts (
           id, email_blind_idx, email_verified, preferred_lang, is_admin, plan
         ) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        // Unverified: email_blind_idx stays NULL so the email is not
        // squatted — a later verified owner must not merge into this
        // account. It is claimed on a later verified exchange (below).
        [identity.uid, verifiedEmailBlind, emailVerified, identity.preferredLang, isVerifiedMaster, isVerifiedMaster ? 'premium' : 'free'],
      );
      row = ins.rows[0];
    } else if (isVerifiedMaster && !row.is_admin) {
      // Existing account (e.g. password-registered with the master email,
      // which no longer grants admin) proven via verified external email.
      const upd = await client.query(
        `UPDATE public.accounts SET is_admin = true, plan = 'premium', updated_at = now()
          WHERE id = $1 RETURNING *`,
        [row.id],
      );
      row = upd.rows[0];
    }

    const dek = await getOrCreateOwnerDek(client, row.id);
    if (
      cleanEmail &&
      (!row.email_enc || !row.display_name_enc || (emailVerified && (!row.email_verified || !row.email_blind_idx)))
    ) {
      const eEnc = encryptSensitiveText(dek, cleanEmail, true);
      const nEnc = encryptSensitiveText(dek, identity.name || cleanEmail.split('@')[0]);
      const pEnc = encryptSensitiveText(dek, identity.picture || '');
      const upd = await client.query(
        `UPDATE public.accounts
            SET email_enc = COALESCE(email_enc, $2),
                email_iv_tag = COALESCE(email_iv_tag, $3),
                -- $4 is the blind index only for a verified email (NULL
                -- otherwise, P0-1); skip claiming it if another account
                -- already holds it (split account) instead of failing the
                -- whole exchange on the unique index.
                email_blind_idx = CASE
                  WHEN email_blind_idx IS NOT NULL THEN email_blind_idx
                  WHEN $4::text IS NOT NULL AND NOT EXISTS (
                    SELECT 1 FROM public.accounts other
                     WHERE other.email_blind_idx = $4 AND other.id <> $1
                  ) THEN $4
                  ELSE NULL
                END,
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
          verifiedEmailBlind,
          nEnc.enc,
          nEnc.ivTag,
          pEnc.enc,
          pEnc.ivTag,
          emailVerified,
        ],
      );
      row = upd.rows[0];
    }

    await client.query(
      `INSERT INTO public.user_identities (account_id, provider, provider_subject)
       VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
      [row.id, identity.identityProvider, identity.uid],
    );
    await seedDefaultWalletIfEmpty(client, row.id);

    await linkPendingSharedMemberships(client, row.id, emailBlind, emailVerified);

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

  if (result.row.status === 'disabled') {
    return { error: 'ACCOUNT_DISABLED', status: 403 } as any;
  }

  // Reuse the existing device family when the refresh cookie still points at a
  // live family for this account — otherwise every app boot would mint a new
  // "device" row. Revoked/expired/mismatched cookie -> fresh family.
  let reuseFamilyId: string | undefined;
  const cookieVal = readRefreshCookie(c);
  if (cookieVal) {
    const [cookieFamilyId] = cookieVal.split('.');
    if (cookieFamilyId) {
      const revokedFlag = await getRedis().get(`rt_revoked:${cookieFamilyId}`).catch(() => null);
      if (!revokedFlag) {
        const fam = await withTenantTx({ serviceBypass: true }, async (client) => {
          const res = await client.query(
            `SELECT family_id FROM security.refresh_token_families
              WHERE family_id = $1 AND account_id = $2
                AND revoked_at IS NULL AND expires_at > now()`,
            [cookieFamilyId, result.row.id],
          );
          return res.rows[0];
        }).catch(() => null);
        if (fam) reuseFamilyId = cookieFamilyId;
      }
    }
  }

  const session = await issueSessionTokens(
    c,
    {
      id: result.row.id,
      uuid: result.row.account_uuid,
      email: cleanEmail,
      plan: result.row.plan,
      isAdmin: Boolean(result.row.is_admin),
    },
    reuseFamilyId,
    c.req.header('user-agent'),
    {
      loginMethod:
        identity.identityProvider === 'google.com'
          ? 'google'
          : identity.identityProvider === 'supabase'
            ? 'supabase'
            : 'firebase',
    },
  );

  return {
    accessToken: session.accessToken,
    expiresInSeconds: session.expiresInSeconds,
    user: buildAccountResponse(
      result.row,
      result.dek,
      Boolean(result.row.is_admin),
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
  if ((payload as any).error) return c.json(payload, (payload as any).status || 403);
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
    const res = await client.query(
      'SELECT id, account_uuid, plan, is_admin, email_verified, status, password_hash FROM public.accounts WHERE id = $1',
      [state.accountId],
    );
    let row = res.rows[0];
    if (
      row &&
      row.password_hash &&
      state.email.trim().toLowerCase() === cfg.masterAdminEmail &&
      (!row.email_verified || !row.is_admin)
    ) {
      const promoted = await client.query(
        `UPDATE public.accounts
            SET email_verified = true, is_admin = true, plan = 'premium', updated_at = now()
          WHERE id = $1
          RETURNING id, account_uuid, plan, is_admin, email_verified, status, password_hash`,
        [row.id],
      );
      row = promoted.rows[0] || row;
    }
    return row;
  });
  if (!freshUser || freshUser.status === 'purged' || freshUser.status === 'disabled') {
    await r.del(`rt:${familyId}`);
    await r.set(`rt_revoked:${familyId}`, '1', 'EX', REFRESH_TTL_SECONDS);
    deleteCookie(c, getRefreshCookieName(), { path: '/api/v2/auth' });
    return c.json({ error: 'ACCOUNT_DISABLED' }, freshUser?.status === 'disabled' ? 403 : 401);
  }

  const nextSession = await issueSessionTokens(
    c,
    {
      id: freshUser.id,
      uuid: freshUser.account_uuid,
      email: state.email,
      plan: freshUser.plan === 'premium' ? 'premium' : 'free',
      isAdmin: Boolean(freshUser.is_admin),
    },
    familyId,
    c.req.header('user-agent'),
  );

  return c.json({
    accessToken: nextSession.accessToken,
    expiresInSeconds: nextSession.expiresInSeconds,
  });
});

async function revokeFamily(familyId: string, reason: string): Promise<void> {
  const r = getRedis();
  await r.del(`rt:${familyId}`);
  await r.set(`rt_revoked:${familyId}`, '1', 'EX', REFRESH_TTL_SECONDS);
  await withTenantTx({ serviceBypass: true }, async (client) => {
    await client.query(
      `UPDATE security.refresh_token_families
          SET revoked_at = now(), revoked_reason = $2
        WHERE family_id = $1 AND revoked_at IS NULL`,
      [familyId, reason],
    );
  }).catch(() => {});
}

authRoutes.post('/logout', async (c) => {
  const cookieVal = readRefreshCookie(c);
  if (cookieVal) {
    const [familyId] = cookieVal.split('.');
    if (familyId) await revokeFamily(familyId, 'user_logout');
  }
  deleteCookie(c, getRefreshCookieName(), { path: '/api/v2/auth' });
  return c.json({ ok: true });
});

// Device / session list for the signed-in account.
authRoutes.get('/sessions', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  const rows = await withTenantTx({ serviceBypass: true }, async (client) => {
    const res = await client.query(
      `SELECT family_id, device_label, browser, os, login_method,
              created_at, last_active_at, ip_truncated
         FROM security.refresh_token_families
        WHERE account_id = $1 AND revoked_at IS NULL AND expires_at > now()
        ORDER BY last_active_at DESC NULLS LAST, created_at DESC`,
      [auth.sub],
    );
    return res.rows;
  });
  return c.json({
    sessions: rows.map((row: any) => ({
      id: row.family_id,
      deviceLabel: row.device_label || 'Device',
      browser: row.browser || null,
      os: row.os || null,
      loginMethod: row.login_method || null,
      createdAt: row.created_at,
      lastActiveAt: row.last_active_at || row.created_at,
      ipTruncated: row.ip_truncated || null,
      isCurrent: row.family_id === auth.familyId,
    })),
  });
});

authRoutes.delete('/sessions/:familyId', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  const familyId = c.req.param('familyId') || '';
  const owned = await withTenantTx({ serviceBypass: true }, async (client) => {
    const res = await client.query(
      `SELECT family_id FROM security.refresh_token_families
        WHERE family_id = $1 AND account_id = $2 AND revoked_at IS NULL`,
      [familyId, auth.sub],
    );
    return res.rows[0];
  });
  if (!owned) return c.json({ error: 'SESSION_NOT_FOUND' }, 404);

  await revokeFamily(familyId, 'remote_signout');
  await withTenantTx({ serviceBypass: true }, async (client) => {
    await appendAuditLog(client, {
      actorId: auth.sub,
      action: 'session_revoked',
      targetId: familyId,
      result: 'success',
      detailSummary: familyId === auth.familyId ? 'current device signed out' : 'remote device signed out',
      ip: extractClientIp(c),
    });
  }).catch(() => {});
  if (familyId === auth.familyId) {
    deleteCookie(c, getRefreshCookieName(), { path: '/api/v2/auth' });
  }
  return c.json({ ok: true });
});

authRoutes.post('/sessions/revoke-others', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  const rows = await withTenantTx({ serviceBypass: true }, async (client) => {
    const res = await client.query(
      `SELECT family_id FROM security.refresh_token_families
        WHERE account_id = $1 AND revoked_at IS NULL AND expires_at > now()
          AND family_id <> $2`,
      [auth.sub, auth.familyId || ''],
    );
    return res.rows;
  });
  for (const row of rows) {
    await revokeFamily(row.family_id, 'remote_signout');
  }
  if (rows.length > 0) {
    await withTenantTx({ serviceBypass: true }, async (client) => {
      await appendAuditLog(client, {
        actorId: auth.sub,
        action: 'sessions_revoked_others',
        targetId: auth.sub,
        result: 'success',
        detailSummary: `${rows.length} other device(s) signed out`,
        ip: extractClientIp(c),
      });
    }).catch(() => {});
  }
  return c.json({ ok: true, revoked: rows.length });
});

// Presence heartbeat: client pings every 60s while visible. Writes are
// throttled server-side (only when the stored value is >30s old).
authRoutes.post('/heartbeat', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  await withTenantTx({ serviceBypass: true }, async (client) => {
    if (auth.familyId) {
      await client.query(
        `UPDATE security.refresh_token_families
            SET last_seen_at = now()
          WHERE family_id = $1 AND account_id = $2
            AND (last_seen_at IS NULL OR last_seen_at < now() - interval '30 seconds')`,
        [auth.familyId, auth.sub],
      );
    }
    await client.query(
      `UPDATE public.accounts
          SET last_seen_at = now()
        WHERE id = $1
          AND (last_seen_at IS NULL OR last_seen_at < now() - interval '30 seconds')`,
      [auth.sub],
    );
  }).catch(() => {});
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
      Boolean(row.is_admin),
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
    // [v7.7.90] journalEnabled + globalWalletPick (migration 011).
    // Last-writer-wins by the client timestamp carried in the write:
    // a stale queued task replayed after a newer pick landed must
    // confirm (so the queue clears) WITHOUT overwriting the newer
    // value. The conditional CASE keeps that atomic in one UPDATE.
    const ts = (v: any) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : null);
    const journalAt = ts(body.journalEnabledUpdatedAt);
    if (typeof body.journalEnabled === 'boolean') {
      if (journalAt !== null) {
        sets.push(`journal_enabled = CASE WHEN journal_enabled_updated_at <= $${idx} THEN $${idx + 1} ELSE journal_enabled END`);
        sets.push(`journal_enabled_updated_at = GREATEST(journal_enabled_updated_at, $${idx})`);
        params.push(journalAt, body.journalEnabled); idx += 2;
      } else {
        sets.push(`journal_enabled = $${idx++}`);
        params.push(body.journalEnabled);
      }
    }
    const pickAt = ts(body.globalWalletUpdatedAt);
    const pickIds = Array.isArray(body.globalWalletIds)
      ? Array.from(new Set(body.globalWalletIds.filter((x: any) => typeof x === 'string' && x.trim()))).slice(0, 100)
      : null;
    if (pickIds !== null || typeof body.globalWalletExplicit === 'boolean') {
      if (pickAt !== null) {
        if (pickIds !== null) {
          sets.push(`global_wallet_ids_json = CASE WHEN global_wallet_updated_at <= $${idx} THEN $${idx + 1}::jsonb ELSE global_wallet_ids_json END`);
          params.push(pickAt, JSON.stringify(pickIds)); idx += 2;
        }
        if (typeof body.globalWalletExplicit === 'boolean') {
          sets.push(`global_wallet_explicit = CASE WHEN global_wallet_updated_at <= $${idx} THEN $${idx + 1} ELSE global_wallet_explicit END`);
          params.push(pickAt, body.globalWalletExplicit); idx += 2;
        }
        sets.push(`global_wallet_updated_at = GREATEST(global_wallet_updated_at, $${idx++})`);
        params.push(pickAt);
      } else {
        if (pickIds !== null) {
          sets.push(`global_wallet_ids_json = $${idx++}::jsonb`);
          params.push(JSON.stringify(pickIds));
        }
        if (typeof body.globalWalletExplicit === 'boolean') {
          sets.push(`global_wallet_explicit = $${idx++}`);
          params.push(body.globalWalletExplicit);
        }
      }
    }
    await client.query(`UPDATE public.accounts SET ${sets.join(', ')} WHERE id = $1`, params);
  });
  // Other devices pull the new prefs via SSE/light-check + /state.
  void publishLedgerChanged({ ownerId: auth.sub, actorId: auth.sub });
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
      // Email match only counts when verified (P0-1); uid match is the
      // identity itself and needs no email trust.
      if (fb.uid === auth.sub || (fb.emailVerified === true && fb.email && fb.email === auth.email)) {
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
  if (newPw.length < 6 || newPw.length > 128) {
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
        Boolean(row.is_admin),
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
