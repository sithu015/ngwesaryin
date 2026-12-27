import { Pool, type PoolClient } from 'pg';
import { Redis } from 'ioredis';
import { getConfig } from './config.js';
import { runWithTxRetry } from './txRetry.js';
import {
  aesGcmEncrypt,
  aesGcmDecrypt,
  deriveBlindIndex,
  generateWrappedDek,
  sha256Hex,
  unwrapDekCached,
} from './crypto/envelope.js';

let pool: Pool | null = null;
let redis: Redis | null = null;

export function getPool(): Pool {
  if (!pool) {
    const cfg = getConfig();
    pool = new Pool({
      connectionString: cfg.databaseUrl,
      max: 20,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
    });
  }
  return pool;
}

export function getRedis(): Redis {
  if (!redis) {
    const cfg = getConfig();
    redis = new Redis(cfg.redisUrl, {
      maxRetriesPerRequest: 2,
      enableReadyCheck: true,
    });
  }
  return redis;
}

export interface TenantContext {
  userId?: string | null;
  isAdmin?: boolean;
  serviceBypass?: boolean;
  isolationLevel?: 'READ COMMITTED' | 'SERIALIZABLE';
}

export async function ensureApiRoleMembership(): Promise<void> {
  const pool = getPool();
  try {
    const who = await pool.query<{
      current_user: string;
      is_member: boolean;
      can_grant: boolean;
    }>(
      `SELECT current_user,
              pg_has_role(current_user, 'ngwesaryin_app', 'MEMBER') AS is_member,
              COALESCE((SELECT rolsuper OR rolcreaterole FROM pg_roles WHERE rolname = current_user), false) AS can_grant`,
    );
    const row = who.rows[0];
    if (!row || row.is_member) return;
    if (row.can_grant) {
      await pool.query('GRANT ngwesaryin_app TO CURRENT_USER');
    }
  } catch {
    // Role switch stays fail-closed if membership cannot be established.
  }
}

export async function withTenantTx<T>(
  ctx: TenantContext,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  // [v7.7.64] SERIALIZABLE transactions are retried whole on
  // 40001/40P01 (see txRetry.ts): the sync queue's parallel
  // same-wallet upserts hit serialization failures by design and
  // used to surface them as 500s. Scoped to SERIALIZABLE callers,
  // which were checked tx-pure (database work only — Redis, fetch
  // and web-push calls all sit outside their transaction bodies);
  // READ COMMITTED callers keep single-attempt behaviour.
  if (ctx.isolationLevel === 'SERIALIZABLE') {
    return runWithTxRetry(() => withTenantTxOnce(ctx, fn));
  }
  return withTenantTxOnce(ctx, fn);
}

async function withTenantTxOnce<T>(
  ctx: TenantContext,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await getPool().connect();
  try {
    const iso = ctx.isolationLevel === 'SERIALIZABLE' ? 'SERIALIZABLE' : 'READ COMMITTED';
    await client.query(`BEGIN ISOLATION LEVEL ${iso}`);
    // Drop superuser / table-owner privileges for this transaction so FORCE RLS applies.
    // SET LOCAL ends with COMMIT or ROLLBACK. Failure is fatal: continuing as the login role would skip RLS.
    await client.query('SET LOCAL ROLE ngwesaryin_app');
    await client.query(`SELECT set_config('app.current_user_id', $1, true)`, [ctx.userId || '']);
    await client.query(`SELECT set_config('app.is_admin', $1, true)`, [ctx.isAdmin ? 'true' : 'false']);
    await client.query(`SELECT set_config('app.service_bypass', $1, true)`, [ctx.serviceBypass ? 'true' : 'false']);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function getOrCreateOwnerDek(client: PoolClient, ownerId: string): Promise<Buffer> {
  const cfg = getConfig();
  const res = await client.query<{
    wrapped_dek: Buffer;
    dek_iv_tag: Buffer;
    key_version: number;
  }>('SELECT wrapped_dek, dek_iv_tag, key_version FROM security.user_keys WHERE owner_id = $1', [ownerId]);
  if (res.rows[0]) {
    return unwrapDekCached(
      ownerId,
      cfg.kekV1,
      res.rows[0].wrapped_dek,
      res.rows[0].dek_iv_tag,
      res.rows[0].key_version,
    );
  }
  const { dek, wrappedDek, dekIvTag } = generateWrappedDek(cfg.kekV1);
  const inserted = await client.query<{ owner_id: string }>(
    `INSERT INTO security.user_keys (owner_id, key_version, wrapped_dek, dek_iv_tag)
     VALUES ($1, 1, $2, $3)
     ON CONFLICT (owner_id) DO NOTHING
     RETURNING owner_id`,
    [ownerId, wrappedDek, dekIvTag],
  );
  if (inserted.rows[0]) return dek;
  // Concurrent creation won the insert. Re-fetch its row — but
  // under SERIALIZABLE this transaction's snapshot may predate
  // that commit, so the row can be invisible here even though
  // our insert was skipped because of it. The locally generated
  // DEK was NOT stored in that case; returning it would encrypt
  // records under a key nobody can unwrap again. Fail with a
  // retryable serialization error instead: withTenantTx reruns
  // SERIALIZABLE transactions whole (txRetry.ts) and the fresh
  // snapshot sees the winner's row. READ COMMITTED callers get
  // a loud failure rather than silent data corruption.
  const confirm = await client.query<{
    wrapped_dek: Buffer;
    dek_iv_tag: Buffer;
    key_version: number;
  }>('SELECT wrapped_dek, dek_iv_tag, key_version FROM security.user_keys WHERE owner_id = $1', [ownerId]);
  if (confirm.rows[0]) {
    return unwrapDekCached(
      ownerId,
      cfg.kekV1,
      confirm.rows[0].wrapped_dek,
      confirm.rows[0].dek_iv_tag,
      confirm.rows[0].key_version,
    );
  }
  throw Object.assign(
    new Error('DEK creation raced a concurrent transaction; retry with a fresh snapshot'),
    { code: '40001' },
  );
}

export function encryptSensitiveText(
  dek: Buffer,
  value: string | null | undefined,
  withBlindIdx = false,
): { enc: Buffer | null; ivTag: Buffer | null; blindIdx: string | null } {
  if (!value) return { enc: null, ivTag: null, blindIdx: null };
  const cfg = getConfig();
  const { ciphertext, ivTag } = aesGcmEncrypt(dek, value);
  return {
    enc: ciphertext,
    ivTag,
    blindIdx: withBlindIdx ? deriveBlindIndex(value, cfg.blindIndexPepper) : null,
  };
}

export function decryptSensitiveText(
  dek: Buffer,
  enc: Buffer | null | undefined,
  ivTag: Buffer | null | undefined,
): string {
  return aesGcmDecrypt(dek, enc, ivTag);
}

// Hash-chained append-only audit logger
export async function appendAuditLog(
  client: PoolClient,
  params: {
    actorId?: string | null;
    actorEmail?: string | null;
    action: string;
    targetId?: string | null;
    detailSummary?: string | null;
    result: 'success' | 'failed' | 'blocked';
    ip?: string | null;
  },
): Promise<void> {
  const cfg = getConfig();
  const prevRes = await client.query<{ entry_hash: string }>(
    'SELECT entry_hash FROM public.audit_logs ORDER BY id DESC LIMIT 1',
  );
  const prevHash = prevRes.rows[0]?.entry_hash || 'GENESIS_0000000000000000';
  const emailBlind = params.actorEmail
    ? deriveBlindIndex(params.actorEmail, cfg.blindIndexPepper)
    : null;
  const ipHash = params.ip
    ? deriveBlindIndex(params.ip, cfg.blindIndexPepper).slice(0, 24)
    : null;
  const nowIso = new Date().toISOString();
  const entryHash = sha256Hex(
    `${prevHash}|${params.actorId || ''}|${params.action}|${params.targetId || ''}|${params.result}|${params.detailSummary || ''}|${nowIso}`,
  );
  await client.query(
    `INSERT INTO public.audit_logs (
       actor_id, actor_email_blind_idx, action, target_id, detail_summary, result, ip_hash, prev_hash, entry_hash
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      params.actorId || null,
      emailBlind,
      params.action,
      params.targetId || null,
      params.detailSummary || null,
      params.result,
      ipHash,
      prevHash,
      entryHash,
    ],
  );
}

// Redis sliding rate limiter
export async function checkRateLimit(
  bucket: string,
  maxRequests: number,
  windowSeconds: number,
): Promise<{ allowed: boolean; remaining: number; retryAfterSeconds: number }> {
  const r = getRedis();
  const key = `rl:${bucket}`;
  const count = await r.incr(key);
  if (count === 1) {
    await r.expire(key, windowSeconds);
  }
  const ttl = await r.ttl(key);
  return {
    allowed: count <= maxRequests,
    remaining: Math.max(0, maxRequests - count),
    retryAfterSeconds: Math.max(1, ttl > 0 ? ttl : windowSeconds),
  };
}
