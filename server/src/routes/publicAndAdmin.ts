import { Hono } from 'hono';
import webpush from 'web-push';
import { getConfig } from '../config.js';
import { sha256Hex } from '../crypto/envelope.js';
import {
  appendAuditLog,
  checkRateLimit,
  decryptSensitiveText,
  encryptSensitiveText,
  getOrCreateOwnerDek,
  withTenantTx,
} from '../db.js';
import {
  extractClientIp,
  optionalAuth,
  requireAdmin,
  requireAuth,
  type AuthVariables,
} from '../middleware/auth.js';

export const publicRoutes = new Hono<{ Variables: Partial<AuthVariables> }>();
export const adminRoutes = new Hono<{ Variables: AuthVariables }>();
export const pushRoutes = new Hono<{ Variables: Partial<AuthVariables> }>();

// ----------------------------------------------------------------------------
// Public Community Catalogs (Shops, Units, Broadcasts, Contact Info, Feedbacks)
// ----------------------------------------------------------------------------
function publicShopItems(value: unknown): unknown[] | null {
  if (!Array.isArray(value) || value.length > 500) return null;
  return value;
}

publicRoutes.get('/shops', optionalAuth, async (c) => {
  const auth = c.get('auth');
  const rows = await withTenantTx({ userId: auth?.sub || null }, async (client) => {
    const r = await client.query(
      `SELECT id, name, phone, phones, city, state_region AS "stateRegion", township, ward, address, addresses,
              note, shop_category AS "shopCategory", custom_category AS "customCategory", sub_category AS "subCategory",
              added_by AS "addedBy", added_by_uid AS "addedByUid", kpay_number AS "kpayNumber",
              general_notes AS "generalNotes", latitude, longitude, items,
              (EXTRACT(EPOCH FROM created_at) * 1000)::bigint AS "createdAt"
         FROM public.public_shops WHERE status = 'active' ORDER BY created_at DESC LIMIT 500`,
    );
    return r.rows;
  });
  const shops = auth?.sub
    ? rows
    : rows.map((shop) => {
        const { phone: _phone, phones: _phones, kpayNumber: _kpay, ...publicFields } = shop;
        return publicFields;
      });
  return c.json({ shops });
});

publicRoutes.post('/shops', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  const body = (await c.req.json().catch(() => null)) as Record<string, any> | null;
  const shopId = String(body?.id || '').trim();
  if (!shopId) return c.json({ error: 'INVALID_PUBLIC_SHOP' }, 400);

  const outcome = await withTenantTx({ userId: auth.sub, isAdmin: auth.isAdmin }, async (client) => {
    const existingRes = await client.query<{
      added_by_uid: string | null;
      items: unknown;
    }>('SELECT added_by_uid, items FROM public.public_shops WHERE id = $1 FOR UPDATE', [shopId]);
    const existing = existingRes.rows[0];
    const items = body?.items === undefined ? undefined : publicShopItems(body.items);
    if (body?.items !== undefined && items === null) return { error: 'INVALID_PUBLIC_SHOP_ITEMS' as const };

    if (!existing) {
      if (!body?.name) return { error: 'INVALID_PUBLIC_SHOP' as const };
      await client.query(
        `INSERT INTO public.public_shops (
           id, name, phone, phones, city, state_region, township, ward, address, addresses,
           note, shop_category, custom_category, sub_category, added_by, added_by_uid,
           kpay_number, general_notes, latitude, longitude, items
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)`,
        [
          shopId, String(body.name), body.phone || '', Array.isArray(body.phones) ? body.phones : [],
          String(body.city || ''), body.stateRegion || null, body.township || null, body.ward || null,
          body.address || null, Array.isArray(body.addresses) ? body.addresses : [],
          body.note || null, body.shopCategory || null, body.customCategory || null, body.subCategory || null,
          body.addedBy || auth.email || 'Member', auth.sub,
          body.kpayNumber || null, body.generalNotes || null, body.latitude ?? null, body.longitude ?? null,
          JSON.stringify(items || []),
        ],
      );
      return { ok: true as const };
    }

    const ownsShop = existing.added_by_uid === auth.sub || Boolean(auth.isAdmin);
    if (!ownsShop) {
      const keys = Object.keys(body || {}).filter((key) => key !== 'id');
      const previousItems = Array.isArray(existing.items) ? existing.items : [];
      if (keys.length !== 1 || keys[0] !== 'items' || !items) {
        return { error: 'PUBLIC_SHOP_FORBIDDEN' as const };
      }
      if (previousItems.length > 0 && items.length === 0) {
        return { error: 'PUBLIC_SHOP_FORBIDDEN' as const };
      }
      await client.query(
        `UPDATE public.public_shops SET items = $2::jsonb, updated_at = now() WHERE id = $1`,
        [shopId, JSON.stringify(items)],
      );
      return { ok: true as const };
    }

    if (!body?.name) return { error: 'INVALID_PUBLIC_SHOP' as const };
    await client.query(
      `UPDATE public.public_shops
          SET name = $2, phone = $3, phones = $4, city = $5, state_region = $6, township = $7, ward = $8,
              address = $9, addresses = $10, note = $11, shop_category = $12, custom_category = $13,
              sub_category = $14, kpay_number = $15, general_notes = $16, latitude = $17, longitude = $18,
              items = $19::jsonb, updated_at = now()
        WHERE id = $1`,
      [
        shopId, String(body.name), body.phone || '', Array.isArray(body.phones) ? body.phones : [],
        String(body.city || ''), body.stateRegion || null, body.township || null, body.ward || null,
        body.address || null, Array.isArray(body.addresses) ? body.addresses : [],
        body.note || null, body.shopCategory || null, body.customCategory || null, body.subCategory || null,
        body.kpayNumber || null, body.generalNotes || null, body.latitude ?? null, body.longitude ?? null,
        JSON.stringify(items || []),
      ],
    );
    return { ok: true as const };
  });

  if ('error' in outcome) {
    const status = outcome.error === 'PUBLIC_SHOP_FORBIDDEN' ? 403 : 400;
    return c.json({ error: outcome.error }, status);
  }
  return c.json({ ok: true });
});

publicRoutes.get('/units', async (c) => {
  const rows = await withTenantTx({}, async (client) => {
    const r = await client.query('SELECT id, value, added_by AS "addedBy", added_by_uid AS "addedByUid", created_at AS "createdAt" FROM public.public_units ORDER BY value ASC');
    return r.rows;
  });
  return c.json({ units: rows });
});

publicRoutes.post('/units', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  const body = (await c.req.json().catch(() => null)) as { id?: string; value?: string; addedBy?: string } | null;
  if (!body?.value) return c.json({ error: 'INVALID_UNIT' }, 400);
  await withTenantTx({ userId: auth.sub }, async (client) => {
    await client.query(
      `INSERT INTO public.public_units (id, value, added_by, added_by_uid) VALUES ($1,$2,$3,$4) ON CONFLICT (value) DO NOTHING`,
      [String(body.id || encodeURIComponent(body.value!)), String(body.value).trim(), body.addedBy || auth.email || 'Member', auth.sub],
    );
  });
  return c.json({ ok: true });
});

publicRoutes.get('/system-messages', async (c) => {
  const rows = await withTenantTx({}, async (client) => {
    const r = await client.query(
      `SELECT id, title, content, type, is_marquee AS "isMarquee", is_active AS "isActive", author_email AS "authorEmail", created_at AS "createdAt", updated_at AS "updatedAt"
         FROM public.system_messages WHERE is_active = true ORDER BY created_at DESC`,
    );
    return r.rows;
  });
  return c.json({ messages: rows });
});

publicRoutes.get('/contact-info', async (c) => {
  const row = await withTenantTx({}, async (client) => {
    const r = await client.query(`SELECT value FROM public.system_settings WHERE key = 'contactInfo'`);
    return r.rows[0]?.value || null;
  });
  return c.json({ contactInfo: row });
});

publicRoutes.get('/feedbacks', optionalAuth, async (c) => {
  const auth = c.get('auth');
  const scope = c.req.query('scope') || 'all';
  const rows = await withTenantTx({ userId: auth?.sub || null, isAdmin: Boolean(auth?.isAdmin) }, async (client) => {
    const q =
      auth?.isAdmin
        ? 'SELECT * FROM public.feedbacks ORDER BY created_at DESC LIMIT 100'
        : scope === 'mine' && auth?.sub
        ? 'SELECT * FROM public.feedbacks WHERE owner_id = $1 ORDER BY created_at DESC LIMIT 100'
        : 'SELECT * FROM public.feedbacks WHERE is_public = true ORDER BY created_at DESC LIMIT 100';
    const params = !auth?.isAdmin && scope === 'mine' && auth?.sub ? [auth.sub] : [];
    const r = await client.query(q, params);
    return r.rows.map((f) => ({
      id: f.id,
      userId: f.owner_id,
      userName: f.user_name,
      userPlan: f.user_plan,
      rating: Number(f.rating),
      category: f.category,
      comment: f.comment,
      adminReply: f.admin_reply || undefined,
      adminRepliedAt: f.admin_replied_at || undefined,
      status: f.status,
      isPublic: Boolean(f.is_public),
      createdAt: new Date(f.created_at).getTime(),
    }));
  });
  return c.json({ feedbacks: rows });
});

publicRoutes.post('/feedbacks', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  const body = (await c.req.json().catch(() => null)) as Record<string, any> | null;
  if (!body?.comment || !body?.rating) return c.json({ error: 'INVALID_FEEDBACK' }, 400);
  const id = String(body.id || `fb_${Date.now()}`);
  await withTenantTx({ userId: auth.sub }, async (client) => {
    const dek = await getOrCreateOwnerDek(client, auth.sub);
    const emailEnc = encryptSensitiveText(dek, auth.email || '');
    await client.query(
      `INSERT INTO public.feedbacks (id, owner_id, user_name, user_email_enc, user_email_iv_tag, user_plan, rating, category, comment, is_public)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        id,
        auth.sub,
        String(body.userName || auth.email || 'User'),
        emailEnc.enc,
        emailEnc.ivTag,
        body.userPlan || auth.plan,
        Math.min(5, Math.max(1, Number(body.rating))),
        ['general', 'feature_request', 'bug_report', 'app_review'].includes(body.category) ? body.category : 'general',
        String(body.comment).slice(0, 4000),
        body.isPublic !== false,
      ],
    );
  });
  return c.json({ ok: true, id }, 201);
});

publicRoutes.post('/visitors', optionalAuth, async (c) => {
  const ip = extractClientIp(c);
  const rl = await checkRateLimit(`vis:${ip}`, 30, 300);
  if (!rl.allowed) return c.json({ ok: true });
  const auth = c.get('auth');
  const body = (await c.req.json().catch(() => ({}))) as Record<string, any>;
  if (!body?.id) return c.json({ ok: false }, 400);

  await withTenantTx({ userId: auth?.sub || null }, async (client) => {
    await client.query(
      `INSERT INTO public.visitors (id, is_guest, owner_id, user_name, country, country_code, city, device, browser, geo_inferred)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (id) DO UPDATE
         SET visit_count = public.visitors.visit_count + 1,
             is_guest = EXCLUDED.is_guest,
             owner_id = COALESCE(EXCLUDED.owner_id, public.visitors.owner_id),
             last_active_at = now()`,
      [
        String(body.id),
        !auth?.sub,
        auth?.sub || null,
        body.userName || null,
        body.country || 'Myanmar',
        body.countryCode || 'MM',
        body.city || 'Yangon',
        body.device || 'desktop',
        body.browser || 'Unknown',
        body.geoInferred !== false,
      ],
    );
  });
  return c.json({ ok: true });
});

// Activation Code Redemption (Atomic Row Lock FOR UPDATE prevents race-condition double spend!)
publicRoutes.post('/activation-codes/redeem', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  const body = (await c.req.json().catch(() => null)) as { code?: string } | null;
  const cleanCode = String(body?.code || '').trim().toUpperCase();
  if (!cleanCode) return c.json({ error: 'CODE_REQUIRED' }, 400);

  const outcome = await withTenantTx({ userId: auth.sub, isolationLevel: 'SERIALIZABLE' }, async (client) => {
    const codeRes = await client.query('SELECT * FROM public.activation_codes WHERE code = $1 FOR UPDATE', [cleanCode]);
    const row = codeRes.rows[0];
    if (!row) return { ok: false as const, error: 'INVALID_CODE' };
    if (row.is_used) return { ok: false as const, error: 'CODE_ALREADY_USED' };
    if (row.expires_at && new Date(row.expires_at).getTime() < Date.now()) return { ok: false as const, error: 'CODE_EXPIRED' };

    const months = Number(row.months || 1);
    const accRes = await client.query<{ premium_expires_at: Date | null }>('SELECT premium_expires_at FROM public.accounts WHERE id = $1 FOR UPDATE', [auth.sub]);
    const currentExp = accRes.rows[0]?.premium_expires_at ? new Date(accRes.rows[0].premium_expires_at).getTime() : 0;
    const baseMs = Math.max(Date.now(), currentExp);
    const nextExp = new Date(baseMs + months * 30 * 24 * 60 * 60 * 1000).toISOString();

    await client.query(
      `UPDATE public.activation_codes SET is_used = true, used_by = $2, used_email = $3, used_at = now() WHERE code = $1`,
      [cleanCode, auth.sub, auth.email || ''],
    );
    await client.query(
      `UPDATE public.accounts SET plan = 'premium', premium_activated_at = COALESCE(premium_activated_at, now()), premium_months = $2, premium_expires_at = $3, premium_code_used = $4, updated_at = now() WHERE id = $1`,
      [auth.sub, months, nextExp, cleanCode],
    );
    await appendAuditLog(client, {
      actorId: auth.sub,
      actorEmail: auth.email,
      action: 'redeem_activation_code',
      targetId: cleanCode,
      result: 'success',
      detailSummary: `months=${months}`,
      ip: extractClientIp(c),
    });
    return { ok: true as const, months, premiumExpiresAt: nextExp };
  });

  if (!outcome.ok) return c.json(outcome, 400);
  return c.json(outcome);
});

// ----------------------------------------------------------------------------
// Admin Console Routes (Master Admin Only + Tamper-Evident Audit Logging)
// ----------------------------------------------------------------------------
adminRoutes.use('*', requireAuth, requireAdmin);

adminRoutes.get('/overview', async (c) => {
  const data = await withTenantTx({ serviceBypass: true }, async (client) => {
    const users = await client.query(
      `SELECT id, account_uuid AS "accountUuid", plan, premium_expires_at AS "premiumExpiresAt",
              premium_months AS "premiumMonths", status, is_admin AS "isAdmin",
              created_at AS "createdAt", updated_at AS "updatedAt"
         FROM public.accounts ORDER BY created_at DESC LIMIT 200`,
    );
    const codes = await client.query(
      `SELECT code, months, is_used AS "isUsed", used_by AS "usedBy", used_email AS "usedEmail", used_at AS "usedAt",
              created_by AS "createdBy", expires_at AS "expiresAt", created_at AS "createdAt"
         FROM public.activation_codes ORDER BY created_at DESC LIMIT 200`,
    );
    const logs = await client.query(
      `SELECT id, actor_id AS "actorUid", action, target_id AS "targetUid", detail_summary AS detail,
              result, prev_hash AS "prevHash", entry_hash AS "entryHash", created_at AS "createdAt"
         FROM public.audit_logs ORDER BY id DESC LIMIT 100`,
    );
    const visitorsCount = await client.query('SELECT COUNT(*)::int AS total FROM public.visitors');
    const trialCheck = await client.query(
      `SELECT COALESCE(SUM(debit), 0)::text AS total_debits, COALESCE(SUM(credit), 0)::text AS total_credits,
              COUNT(*)::int AS total_lines
         FROM public.ledger_lines`,
    );
    return {
      users: users.rows,
      codes: codes.rows,
      auditLogs: logs.rows,
      visitorsTotal: visitorsCount.rows[0]?.total || 0,
      globalTrialBalance: trialCheck.rows[0],
    };
  });
  return c.json(data);
});

adminRoutes.post('/activation-codes', async (c) => {
  const auth = c.get('auth')!;
  const body = (await c.req.json().catch(() => null)) as { codes: string[]; months: number } | null;
  if (!Array.isArray(body?.codes) || !body?.months) return c.json({ error: 'INVALID_CODES' }, 400);
  const expAt = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
  await withTenantTx({ serviceBypass: true }, async (client) => {
    for (const raw of body.codes) {
      const code = String(raw).trim().toUpperCase();
      if (!code) continue;
      await client.query(
        `INSERT INTO public.activation_codes (code, months, created_by, expires_at) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING`,
        [code, Number(body.months), auth.email || auth.sub, expAt],
      );
    }
    await appendAuditLog(client, {
      actorId: auth.sub,
      actorEmail: auth.email,
      action: 'generate_codes',
      detailSummary: `count=${body.codes.length}, months=${body.months}`,
      result: 'success',
      ip: extractClientIp(c),
    });
  });
  return c.json({ ok: true });
});

adminRoutes.put('/contact-info', async (c) => {
  const auth = c.get('auth')!;
  const body = await c.req.json().catch(() => null);
  if (!body) return c.json({ error: 'INVALID_CONTACT_INFO' }, 400);
  await withTenantTx({ serviceBypass: true }, async (client) => {
    await client.query(
      `INSERT INTO public.system_settings (key, value, updated_at) VALUES ('contactInfo', $1, now())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
      [JSON.stringify({ ...body, updatedAt: new Date().toISOString() })],
    );
    await appendAuditLog(client, {
      actorId: auth.sub,
      actorEmail: auth.email,
      action: 'save_contact_info',
      result: 'success',
      ip: extractClientIp(c),
    });
  });
  return c.json({ ok: true });
});

// ----------------------------------------------------------------------------
// Web Push Subscriptions & Dispatch (Backed cleanly by PostgreSQL!)
// ----------------------------------------------------------------------------
pushRoutes.get('/vapid-public-key', (c) => {
  const cfg = getConfig();
  return c.json({
    configured: Boolean(cfg.vapidPublicKey && cfg.vapidPrivateKey),
    publicKey: cfg.vapidPublicKey || null,
  });
});

pushRoutes.post('/subscribe', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  const body = (await c.req.json().catch(() => null)) as {
    subscription?: { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
    lang?: string;
    deviceLabel?: string;
    utcOffsetMinutes?: number;
    dailyReminderEnabled?: boolean;
    dailyReminderHour?: number;
    dailyReminderMinute?: number;
    skipIfLoggedToday?: boolean;
  } | null;
  const endpoint = String(body?.subscription?.endpoint || '').trim();
  const p256dh = String(body?.subscription?.keys?.p256dh || '').trim();
  const authKey = String(body?.subscription?.keys?.auth || '').trim();
  if (!endpoint || !p256dh || !authKey) return c.json({ error: 'INVALID_SUBSCRIPTION' }, 400);

  const subId = sha256Hex(endpoint).slice(0, 40);
  await withTenantTx({ userId: auth.sub }, async (client) => {
    await client.query(
      `INSERT INTO public.push_subscriptions (
         id, owner_id, endpoint, p256dh, auth, lang, device_label, utc_offset_minutes,
         daily_reminder_enabled, daily_reminder_hour, daily_reminder_minute, skip_if_logged_today
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       ON CONFLICT (endpoint) DO UPDATE
         SET owner_id = EXCLUDED.owner_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth,
             lang = EXCLUDED.lang, device_label = EXCLUDED.device_label,
             utc_offset_minutes = EXCLUDED.utc_offset_minutes,
             daily_reminder_enabled = EXCLUDED.daily_reminder_enabled,
             daily_reminder_hour = EXCLUDED.daily_reminder_hour,
             daily_reminder_minute = EXCLUDED.daily_reminder_minute,
             skip_if_logged_today = EXCLUDED.skip_if_logged_today,
             updated_at = now()`,
      [
        subId,
        auth.sub,
        endpoint,
        p256dh,
        authKey,
        body?.lang === 'en' ? 'en' : 'my',
        body?.deviceLabel || 'Web Device',
        Number(body?.utcOffsetMinutes ?? 390),
        body?.dailyReminderEnabled !== false,
        Number(body?.dailyReminderHour ?? 21),
        Number(body?.dailyReminderMinute ?? 0),
        body?.skipIfLoggedToday !== false,
      ],
    );
  });
  return c.json({ ok: true, id: subId });
});

pushRoutes.post('/unsubscribe', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  const body = (await c.req.json().catch(() => ({}))) as { endpoint?: string };
  await withTenantTx({ userId: auth.sub }, async (client) => {
    if (body.endpoint) {
      await client.query('DELETE FROM public.push_subscriptions WHERE owner_id = $1 AND endpoint = $2', [auth.sub, body.endpoint]);
    } else {
      await client.query('DELETE FROM public.push_subscriptions WHERE owner_id = $1', [auth.sub]);
    }
  });
  return c.json({ ok: true });
});

pushRoutes.post('/test', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  const cfg = getConfig();
  if (!cfg.vapidPublicKey || !cfg.vapidPrivateKey) {
    return c.json({ error: 'PUSH_SERVER_NOT_CONFIGURED' }, 503);
  }
  webpush.setVapidDetails(cfg.vapidSubject || 'mailto:support@ngwesaryin.cc.cd', cfg.vapidPublicKey, cfg.vapidPrivateKey);

  const subs = await withTenantTx({ userId: auth.sub }, async (client) => {
    const r = await client.query('SELECT id, endpoint, p256dh, auth, lang FROM public.push_subscriptions WHERE owner_id = $1', [auth.sub]);
    return r.rows;
  });
  if (subs.length === 0) return c.json({ error: 'NO_SUBSCRIPTIONS' }, 404);

  let sent = 0;
  for (const s of subs) {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify({
          title: s.lang === 'en' ? 'NgweSarYin Test Notification' : 'ငွေစာရင်း စမ်းသပ်အသိပေးချက်',
          body: s.lang === 'en' ? 'Your PostgreSQL-backed Web Push works!' : 'သင့် Web Push စနစ် ကောင်းမွန်စွာ အလုပ်လုပ်နေပါပြီ!',
          url: '/',
        }),
      );
      sent++;
    } catch {
      // ignore single gone subscription
    }
  }
  return c.json({ ok: true, sent });
});
