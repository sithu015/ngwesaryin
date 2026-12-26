import { randomBytes, randomUUID } from 'node:crypto';
import { Hono, type Context } from 'hono';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import { getConfig } from '../config.js';
import { sha256Hex, signStepUpJwt } from '../crypto/envelope.js';
import { appendAuditLog, checkRateLimit, decryptSensitiveText, getOrCreateOwnerDek, getRedis, withTenantTx } from '../db.js';
import { extractClientIp, optionalAuth, requireAuth, type AuthVariables } from '../middleware/auth.js';
import { issueSessionTokens } from './auth.js';

export const passkeyRoutes = new Hono<{ Variables: Partial<AuthVariables> }>();

const ALLOWED_PASSKEY_ORIGINS = new Set([
  'https://www.ngwesaryin.cc.cd',
  'https://ngwesaryin.cc.cd',
  'https://app.ngwesaryin.cc.cd',
  'https://ngwesaryin.pages.dev',
  'https://dev.ngwesaryin.cc.cd',
  'https://ngwesaryin-dev.pages.dev',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
]);

function resolveRpContext(c: Context): { rpID: string; origin: string; expectedOrigins: string[] } {
  const rawOrigin = c.req.header('origin') || '';
  const fwdHost = (c.req.header('x-forwarded-host') || c.req.header('host') || '').split(',')[0].trim();
  let rpID = 'www.ngwesaryin.cc.cd';
  let origin = 'https://www.ngwesaryin.cc.cd';
  try {
    if (rawOrigin) {
      const u = new URL(rawOrigin);
      if (ALLOWED_PASSKEY_ORIGINS.has(u.origin)) {
        origin = u.origin;
        rpID = u.hostname;
      }
    } else if (fwdHost) {
      const cleanHost = fwdHost.replace(/:\d+$/, '');
      rpID = cleanHost;
      origin = cleanHost === 'localhost' || cleanHost === '127.0.0.1' ? `http://${fwdHost}` : `https://${cleanHost}`;
    }
  } catch {
    // fallback default
  }
  const expectedOrigins = Array.from(
    new Set([origin, ...ALLOWED_PASSKEY_ORIGINS].filter((o) => {
      try {
        const h = new URL(o).hostname;
        return h === rpID || h.endsWith(`.${rpID}`);
      } catch {
        return false;
      }
    })),
  );
  return { rpID, origin, expectedOrigins };
}

passkeyRoutes.get('/list', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  const rows = await withTenantTx({ userId: auth.sub }, async (client) => {
    const res = await client.query(
      `SELECT cred_id AS "credId", cred_id_hash AS "credIdHash", owner_id AS uid,
              device_label AS "deviceLabel", credential_device_type AS "credentialDeviceType",
              credential_backed_up AS "credentialBackedUp", transports,
              created_at AS "createdAt", updated_at AS "updatedAt", last_used_at AS "lastUsedAt"
         FROM public.passkey_credentials
        WHERE owner_id = $1
        ORDER BY created_at DESC`,
      [auth.sub],
    );
    return res.rows;
  });
  return c.json({ passkeys: rows });
});

passkeyRoutes.patch('/:credId', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  const credId = c.req.param('credId') || '';
  const body = (await c.req.json().catch(() => ({}))) as { deviceLabel?: string };
  const label = String(body.deviceLabel || '').trim().slice(0, 80);
  if (!label) return c.json({ error: 'INVALID_LABEL' }, 400);
  const hash = sha256Hex(credId);
  await withTenantTx({ userId: auth.sub }, async (client) => {
    await client.query(
      `UPDATE public.passkey_credentials SET device_label = $3, updated_at = now() WHERE owner_id = $1 AND cred_id_hash = $2`,
      [auth.sub, hash, label],
    );
  });
  return c.json({ ok: true });
});

passkeyRoutes.post('/register-options', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  const { rpID } = resolveRpContext(c);

  const accountAndCreds = await withTenantTx({ userId: auth.sub }, async (client) => {
    const credsRes = await client.query<{ cred_id: string; transports: string[] }>(
      'SELECT cred_id, transports FROM public.passkey_credentials WHERE owner_id = $1',
      [auth.sub],
    );
    const accRes = await client.query('SELECT email_enc, email_iv_tag, display_name_enc, display_name_iv_tag FROM public.accounts WHERE id = $1', [auth.sub]);
    const dek = await getOrCreateOwnerDek(client, auth.sub);
    const email = accRes.rows[0] ? decryptSensitiveText(dek, accRes.rows[0].email_enc, accRes.rows[0].email_iv_tag) : '';
    const displayName = accRes.rows[0] ? decryptSensitiveText(dek, accRes.rows[0].display_name_enc, accRes.rows[0].display_name_iv_tag) : '';
    return {
      email: email || auth.email || auth.sub,
      displayName: displayName || auth.email || 'NgweSarYin User',
      creds: credsRes.rows,
    };
  });

  const options = await generateRegistrationOptions({
    rpName: 'NgweSarYin',
    rpID,
    userID: new TextEncoder().encode(auth.sub),
    userName: accountAndCreds.email,
    userDisplayName: accountAndCreds.displayName,
    timeout: 90_000,
    attestationType: 'none',
    excludeCredentials: accountAndCreds.creds.map((cr) => ({
      id: cr.cred_id,
      transports: (cr.transports || []) as any[],
    })),
    authenticatorSelection: {
      residentKey: 'required',
      userVerification: 'preferred',
    },
  });

  const challengeNonce = randomBytes(24).toString('base64url');
  await getRedis().set(
    `pk_reg:${challengeNonce}`,
    JSON.stringify({ uid: auth.sub, rpID, challenge: options.challenge }),
    'EX',
    300,
  );

  return c.json({ options, challengeToken: challengeNonce });
});

passkeyRoutes.post('/register-verify', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  const body = (await c.req.json().catch(() => null)) as {
    response?: any;
    challengeToken?: string;
    deviceLabel?: string;
  } | null;
  if (!body?.response || !body?.challengeToken) {
    return c.json({ error: 'INVALID_REQUEST' }, 400);
  }
  const rawChallenge = await getRedis().getdel(`pk_reg:${body.challengeToken}`);
  if (!rawChallenge) return c.json({ error: 'CHALLENGE_EXPIRED_OR_REUSED' }, 400);
  const stored = JSON.parse(rawChallenge) as { uid: string; rpID: string; challenge: string };
  if (stored.uid !== auth.sub) return c.json({ error: 'CHALLENGE_UID_MISMATCH' }, 403);

  const { expectedOrigins } = resolveRpContext(c);
  const verification = await verifyRegistrationResponse({
    response: body.response,
    expectedChallenge: stored.challenge,
    expectedOrigin: expectedOrigins,
    expectedRPID: stored.rpID,
    requireUserVerification: false,
  });

  if (!verification.verified || !verification.registrationInfo) {
    return c.json({ error: 'PASSKEY_REGISTRATION_FAILED' }, 400);
  }

  const info = verification.registrationInfo;
  const credId = info.credential.id;
  const credIdHash = sha256Hex(credId);
  const publicKeyBase64 = Buffer.from(info.credential.publicKey).toString('base64');
  const transports = Array.isArray(info.credential.transports) ? info.credential.transports : [];
  const label = String(body.deviceLabel || 'Passkey Device').trim().slice(0, 80);

  const passkey = await withTenantTx({ userId: auth.sub }, async (client) => {
    const ins = await client.query(
      `INSERT INTO public.passkey_credentials (
         cred_id_hash, cred_id, owner_id, public_key_base64, counter, rp_id,
         device_label, credential_device_type, credential_backed_up, transports
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (cred_id_hash) DO UPDATE
         SET public_key_base64 = EXCLUDED.public_key_base64,
             counter = EXCLUDED.counter,
             device_label = EXCLUDED.device_label,
             transports = EXCLUDED.transports,
             updated_at = now()
       RETURNING cred_id AS "credId", cred_id_hash AS "credIdHash", owner_id AS uid,
                 device_label AS "deviceLabel", credential_device_type AS "credentialDeviceType",
                 credential_backed_up AS "credentialBackedUp", transports, created_at AS "createdAt"`,
      [
        credIdHash,
        credId,
        auth.sub,
        publicKeyBase64,
        info.credential.counter,
        stored.rpID,
        label,
        info.credentialDeviceType || null,
        Boolean(info.credentialBackedUp),
        transports,
      ],
    );
    await client.query(
      `INSERT INTO public.user_identities (account_id, provider, provider_subject)
       VALUES ($1, 'passkey', $2) ON CONFLICT DO NOTHING`,
      [auth.sub, credIdHash],
    );
    await appendAuditLog(client, {
      actorId: auth.sub,
      actorEmail: auth.email,
      action: 'passkey_registered',
      targetId: credIdHash.slice(0, 16),
      result: 'success',
      ip: extractClientIp(c),
    });
    return ins.rows[0];
  });

  return c.json({ verified: true, passkey });
});

passkeyRoutes.post('/login-options', optionalAuth, async (c) => {
  const ip = extractClientIp(c);
  const rl = await checkRateLimit(`pk_opts:${ip}`, 40, 300);
  if (!rl.allowed) return c.json({ error: 'RATE_LIMITED' }, 429);

  const auth = c.get('auth');
  const body = (await c.req.json().catch(() => ({}))) as { purpose?: 'login' | 'reauth' };
  const purpose: 'login' | 'reauth' = body?.purpose === 'reauth' ? 'reauth' : 'login';
  if (purpose === 'reauth' && !auth?.sub) {
    return c.json({ error: 'AUTH_REQUIRED_FOR_REAUTH' }, 401);
  }

  const { rpID } = resolveRpContext(c);
  let allowCredentials: Array<{ id: string; transports?: any[] }> = [];
  if (purpose === 'reauth' && auth?.sub) {
    allowCredentials = await withTenantTx({ userId: auth.sub }, async (client) => {
      const r = await client.query<{ cred_id: string; transports: string[] }>(
        'SELECT cred_id, transports FROM public.passkey_credentials WHERE owner_id = $1',
        [auth.sub],
      );
      return r.rows.map((x) => ({
        id: x.cred_id,
        transports: (x.transports || []) as any[],
      }));
    });
  }

  const options = await generateAuthenticationOptions({
    rpID,
    timeout: 90_000,
    userVerification: 'preferred',
    allowCredentials: allowCredentials.length > 0 ? allowCredentials : undefined,
  });

  const challengeNonce = randomBytes(24).toString('base64url');
  await getRedis().set(
    `pk_auth:${challengeNonce}`,
    JSON.stringify({
      purpose,
      uid: purpose === 'reauth' ? auth?.sub : null,
      rpID,
      challenge: options.challenge,
    }),
    'EX',
    300,
  );

  return c.json({ options, challengeToken: challengeNonce });
});

passkeyRoutes.post('/login-verify', optionalAuth, async (c) => {
  const ip = extractClientIp(c);
  const rl = await checkRateLimit(`pk_verify:${ip}`, 30, 300);
  if (!rl.allowed) return c.json({ error: 'RATE_LIMITED' }, 429);

  const body = (await c.req.json().catch(() => null)) as {
    response?: any;
    challengeToken?: string;
    purpose?: 'login' | 'reauth';
  } | null;
  if (!body?.response?.id || !body?.challengeToken) {
    return c.json({ error: 'INVALID_REQUEST' }, 400);
  }

  // Atomic one-time burn via GETDEL in Redis (replay protection!)
  const rawChallenge = await getRedis().getdel(`pk_auth:${body.challengeToken}`);
  if (!rawChallenge) return c.json({ error: 'CHALLENGE_EXPIRED_OR_REUSED' }, 400);

  const challengeState = JSON.parse(rawChallenge) as {
    purpose: 'login' | 'reauth';
    uid: string | null;
    rpID: string;
    challenge: string;
  };
  const auth = c.get('auth');
  if (challengeState.purpose === 'reauth' && (!auth?.sub || auth.sub !== challengeState.uid)) {
    return c.json({ error: 'REAUTH_UID_MISMATCH' }, 403);
  }

  const credIdHash = sha256Hex(String(body.response.id));
  const { expectedOrigins } = resolveRpContext(c);

  const credAndAccount = await withTenantTx({ serviceBypass: true }, async (client) => {
    const r = await client.query(
      `SELECT pc.*, a.account_uuid, a.plan, a.is_admin, a.email_verified, a.status, a.email_enc, a.email_iv_tag, a.display_name_enc, a.display_name_iv_tag
         FROM public.passkey_credentials pc
         JOIN public.accounts a ON a.id = pc.owner_id
        WHERE pc.cred_id_hash = $1
        FOR UPDATE`,
      [credIdHash],
    );
    return r.rows[0] || null;
  });

  if (!credAndAccount || credAndAccount.status === 'purged') {
    return c.json({ error: 'PASSKEY_NOT_FOUND' }, 404);
  }
  if (challengeState.purpose === 'reauth' && credAndAccount.owner_id !== challengeState.uid) {
    return c.json({ error: 'PASSKEY_WRONG_ACCOUNT' }, 403);
  }

  const verification = await verifyAuthenticationResponse({
    response: body.response,
    expectedChallenge: challengeState.challenge,
    expectedOrigin: expectedOrigins,
    expectedRPID: credAndAccount.rp_id || challengeState.rpID,
    credential: {
      id: credAndAccount.cred_id,
      publicKey: new Uint8Array(Buffer.from(credAndAccount.public_key_base64, 'base64')),
      counter: Number(credAndAccount.counter || 0),
      transports: (credAndAccount.transports || []) as any[],
    },
    requireUserVerification: false,
  });

  if (!verification.verified) {
    return c.json({ error: 'PASSKEY_VERIFICATION_FAILED' }, 401);
  }

  const nextCounter = verification.authenticationInfo.newCounter;
  const emailAndName = await withTenantTx({ serviceBypass: true }, async (client) => {
    await client.query(
      `UPDATE public.passkey_credentials
          SET counter = GREATEST(counter, $2), last_used_at = now(), updated_at = now()
        WHERE cred_id_hash = $1`,
      [credIdHash, nextCounter],
    );
    const dek = await getOrCreateOwnerDek(client, credAndAccount.owner_id);
    const email = decryptSensitiveText(dek, credAndAccount.email_enc, credAndAccount.email_iv_tag);
    const displayName = decryptSensitiveText(dek, credAndAccount.display_name_enc, credAndAccount.display_name_iv_tag);
    await appendAuditLog(client, {
      actorId: credAndAccount.owner_id,
      actorEmail: email,
      action: challengeState.purpose === 'reauth' ? 'passkey_stepup' : 'passkey_login',
      targetId: credIdHash.slice(0, 16),
      result: 'success',
      ip,
    });
    return { email, displayName };
  });

  const cfg = getConfig();
  if (challengeState.purpose === 'reauth') {
    const jti = randomUUID();
    await getRedis().set(`stepup:${jti}`, credAndAccount.owner_id, 'EX', 300);
    const stepupToken = await signStepUpJwt(
      credAndAccount.owner_id,
      jti,
      'passkey',
      cfg.ed25519PrivateKey,
      cfg.ed25519KeyId,
    );
    return c.json({
      verified: true,
      reauthenticated: true,
      uid: credAndAccount.owner_id,
      stepupToken,
    });
  }

  const session = await issueSessionTokens(
    c,
    {
      id: credAndAccount.owner_id,
      uuid: credAndAccount.account_uuid,
      email: emailAndName.email,
      plan: credAndAccount.plan === 'premium' ? 'premium' : 'free',
      isAdmin: Boolean(credAndAccount.is_admin) && Boolean(credAndAccount.email_verified),
    },
    undefined,
    c.req.header('user-agent'),
  );

  return c.json({
    verified: true,
    uid: credAndAccount.owner_id,
    accessToken: session.accessToken,
    expiresInSeconds: session.expiresInSeconds,
    email: emailAndName.email,
    displayName: emailAndName.displayName,
  });
});

passkeyRoutes.post('/revoke', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  const body = (await c.req.json().catch(() => ({}))) as { credId?: string; all?: boolean };
  await withTenantTx({ userId: auth.sub }, async (client) => {
    if (body.all) {
      await client.query('DELETE FROM public.passkey_credentials WHERE owner_id = $1', [auth.sub]);
    } else if (body.credId) {
      await client.query('DELETE FROM public.passkey_credentials WHERE owner_id = $1 AND cred_id_hash = $2', [
        auth.sub,
        sha256Hex(body.credId),
      ]);
    }
    await appendAuditLog(client, {
      actorId: auth.sub,
      action: 'passkey_revoke',
      targetId: body.all ? 'all' : body.credId?.slice(0, 16),
      result: 'success',
      ip: extractClientIp(c),
    });
  });
  return c.json({ ok: true });
});
