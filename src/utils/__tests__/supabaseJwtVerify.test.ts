import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import { verifySupabaseJwt, resetSupabaseJwksCacheForTests } from '../../../server/src/auth/supabaseVerify';
import { exchangeSupabaseAccessToken } from '../../../server/src/auth/supabaseExchange';

describe('Supabase ES256 JWKS & Legacy HS256 Verification', () => {
  let jwksServer: Server;
  let jwksUrl: string;
  let activeJwks: { keys: JWK[] } = { keys: [] };

  let ecKey1: Awaited<ReturnType<typeof generateKeyPair>>;
  let ecJwk1: JWK;
  let ecKey2: Awaited<ReturnType<typeof generateKeyPair>>;
  let ecJwk2: JWK;

  beforeAll(async () => {
    ecKey1 = await generateKeyPair('ES256');
    ecJwk1 = { ...(await exportJWK(ecKey1.publicKey)), kid: 'kid-1', use: 'sig', alg: 'ES256' };

    ecKey2 = await generateKeyPair('ES256');
    ecJwk2 = { ...(await exportJWK(ecKey2.publicKey)), kid: 'kid-2', use: 'sig', alg: 'ES256' };

    activeJwks = { keys: [ecJwk1] };

    jwksServer = createServer((req, res) => {
      if (req.url === '/auth/v1/.well-known/jwks.json') {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(activeJwks));
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => {
      jwksServer.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = jwksServer.address() as AddressInfo;
    jwksUrl = `http://127.0.0.1:${addr.port}/auth/v1/.well-known/jwks.json`;
  });

  afterAll(async () => {
    resetSupabaseJwksCacheForTests();
    await new Promise<void>((resolve, reject) => {
      jwksServer.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it('verifies a valid ES256 Supabase user JWT via remote JWKS endpoint', async () => {
    const token = await new SignJWT({
      email: 'Sithu@Example.com',
      email_verified: true,
      role: 'authenticated',
      aal: 'aal1',
      session_id: 'sess-1',
      app_metadata: { provider: 'email' },
      user_metadata: { full_name: 'Sithu Aung', avatar_url: 'https://example.com/avatar.png' },
    })
      .setProtectedHeader({ alg: 'ES256', typ: 'JWT', kid: 'kid-1' })
      .setSubject('550e8400-e29b-41d4-a716-446655440000')
      .setIssuer('https://db4me.cc.cd')
      .setAudience('authenticated')
      .setIssuedAt()
      .setExpirationTime('10m')
      .sign(ecKey1.privateKey);

    const identity = await verifySupabaseJwt(token, {
      jwksUrl,
      expectedIssuers: ['https://db4me.cc.cd', 'https://db4me.cc.cd/auth/v1'],
      expectedAudience: 'authenticated',
    });

    expect(identity).toEqual({
      uid: '550e8400-e29b-41d4-a716-446655440000',
      email: 'sithu@example.com',
      emailVerified: true,
      role: 'authenticated',
      aal: 'aal1',
      sessionId: 'sess-1',
      provider: 'email',
      name: 'Sithu Aung',
      picture: 'https://example.com/avatar.png',
      alg: 'ES256',
    });
  });

  it('accepts /auth/v1 issuer variant and refreshes JWKS on key rotation', async () => {
    activeJwks = { keys: [ecJwk2] };
    resetSupabaseJwksCacheForTests();

    const rotatedToken = await new SignJWT({
      email: 'rotated@example.com',
      role: 'authenticated',
      user_metadata: { email_verified: true, name: 'Rotated User' },
    })
      .setProtectedHeader({ alg: 'ES256', typ: 'JWT', kid: 'kid-2' })
      .setSubject('user-rotated-2')
      .setIssuer('https://db4me.cc.cd/auth/v1')
      .setAudience('authenticated')
      .setIssuedAt()
      .setExpirationTime('10m')
      .sign(ecKey2.privateKey);

    const identity = await verifySupabaseJwt(rotatedToken, {
      jwksUrl,
      expectedIssuers: ['https://db4me.cc.cd', 'https://db4me.cc.cd/auth/v1'],
      expectedAudience: 'authenticated',
    });

    expect(identity.uid).toBe('user-rotated-2');
    expect(identity.emailVerified).toBe(true);
    expect(identity.name).toBe('Rotated User');
    expect(identity.alg).toBe('ES256');

    activeJwks = { keys: [ecJwk1] };
    resetSupabaseJwksCacheForTests();
  });

  it('rejects HS256 when jwtSecret is unconfigured, and verifies HS256 when explicitly configured', async () => {
    const hsSecret = 'super-secret-legacy-hs256-key-at-least-32-chars';
    const hsToken = await new SignJWT({
      email: 'legacy@example.com',
      email_verified: true,
      role: 'authenticated',
    })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject('legacy-user-1')
      .setIssuer('https://db4me.cc.cd')
      .setAudience('authenticated')
      .setIssuedAt()
      .setExpirationTime('10m')
      .sign(new TextEncoder().encode(hsSecret));

    await expect(
      verifySupabaseJwt(hsToken, {
        jwksUrl,
        expectedIssuers: ['https://db4me.cc.cd'],
        expectedAudience: 'authenticated',
      }),
    ).rejects.toThrow('SUPABASE_HS256_NOT_CONFIGURED');

    const identity = await verifySupabaseJwt(hsToken, {
      jwksUrl,
      expectedIssuers: ['https://db4me.cc.cd'],
      expectedAudience: 'authenticated',
      jwtSecret: hsSecret,
    });
    expect(identity.uid).toBe('legacy-user-1');
    expect(identity.alg).toBe('HS256');
  });

  it('rejects non-user roles (anon/service_role), expired tokens, wrong issuer, and alg confusion', async () => {
    const anonJwt = await new SignJWT({ role: 'anon' })
      .setProtectedHeader({ alg: 'ES256', typ: 'JWT', kid: 'kid-1' })
      .setSubject('anon-sub')
      .setIssuer('https://db4me.cc.cd')
      .setAudience('authenticated')
      .setIssuedAt()
      .setExpirationTime('10m')
      .sign(ecKey1.privateKey);

    await expect(
      verifySupabaseJwt(anonJwt, {
        jwksUrl,
        expectedIssuers: ['https://db4me.cc.cd'],
        expectedAudience: 'authenticated',
      }),
    ).rejects.toThrow('SUPABASE_USER_ROLE_REQUIRED');

    const expiredJwt = await new SignJWT({ role: 'authenticated', email: 'u@example.com' })
      .setProtectedHeader({ alg: 'ES256', typ: 'JWT', kid: 'kid-1' })
      .setSubject('user-1')
      .setIssuer('https://db4me.cc.cd')
      .setAudience('authenticated')
      .setIssuedAt(Math.floor(Date.now() / 1000) - 3600)
      .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
      .sign(ecKey1.privateKey);

    await expect(
      verifySupabaseJwt(expiredJwt, {
        jwksUrl,
        expectedIssuers: ['https://db4me.cc.cd'],
        expectedAudience: 'authenticated',
      }),
    ).rejects.toThrow();

    const wrongIssuerJwt = await new SignJWT({ role: 'authenticated' })
      .setProtectedHeader({ alg: 'ES256', typ: 'JWT', kid: 'kid-1' })
      .setSubject('user-1')
      .setIssuer('https://evil.example.com')
      .setAudience('authenticated')
      .setIssuedAt()
      .setExpirationTime('10m')
      .sign(ecKey1.privateKey);

    await expect(
      verifySupabaseJwt(wrongIssuerJwt, {
        jwksUrl,
        expectedIssuers: ['https://db4me.cc.cd'],
        expectedAudience: 'authenticated',
      }),
    ).rejects.toThrow();

    const algNoneHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const algNonePayload = Buffer.from(JSON.stringify({ sub: 'user-1', role: 'authenticated' })).toString('base64url');
    await expect(
      verifySupabaseJwt(`${algNoneHeader}.${algNonePayload}.`, {
        jwksUrl,
        expectedIssuers: ['https://db4me.cc.cd'],
        expectedAudience: 'authenticated',
      }),
    ).rejects.toThrow('UNSUPPORTED_SUPABASE_JWT_ALG');
  });

  it('handles /exchange-supabase validation, rate limiting, and verified ES256 identity exchange', async () => {
    const rateLimited = await exchangeSupabaseAccessToken(
      { ip: '127.0.0.1', accessToken: 'ignored' },
      {
        rateLimit: async () => ({ allowed: false, remaining: 0, retryAfterSeconds: 42 }),
        exchangeIdentity: async () => ({ ok: true }),
      },
    );
    expect(rateLimited).toEqual({
      status: 429,
      body: { error: 'RATE_LIMITED', retryAfterSeconds: 42 },
    });

    const missingRes = await exchangeSupabaseAccessToken(
      { ip: '127.0.0.1' },
      {
        rateLimit: async () => ({ allowed: true, remaining: 29, retryAfterSeconds: 0 }),
        exchangeIdentity: async () => ({ ok: true }),
      },
    );
    expect(missingRes).toEqual({
      status: 400,
      body: { error: 'MISSING_SUPABASE_ACCESS_TOKEN' },
    });

    const badRes = await exchangeSupabaseAccessToken(
      { ip: '127.0.0.1', accessToken: 'not.a.jwt' },
      {
        rateLimit: async () => ({ allowed: true, remaining: 29, retryAfterSeconds: 0 }),
        verifyJwt: (token) =>
          verifySupabaseJwt(token, {
            jwksUrl,
            expectedIssuers: ['https://db4me.cc.cd', 'https://db4me.cc.cd/auth/v1'],
            expectedAudience: 'authenticated',
          }),
        exchangeIdentity: async () => ({ ok: true }),
      },
    );
    expect(badRes.status).toBe(401);
    expect((badRes.body as { error: string }).error).toBe('INVALID_SUPABASE_TOKEN');

    const validJwt = await new SignJWT({
      email: 'Exchange@Example.com',
      email_verified: true,
      role: 'authenticated',
      user_metadata: { full_name: 'Exchange User' },
    })
      .setProtectedHeader({ alg: 'ES256', typ: 'JWT', kid: 'kid-1' })
      .setSubject('sb-user-999')
      .setIssuer('https://db4me.cc.cd')
      .setAudience('authenticated')
      .setIssuedAt()
      .setExpirationTime('10m')
      .sign(ecKey1.privateKey);

    let capturedIdentity: Record<string, unknown> | null = null;
    const okRes = await exchangeSupabaseAccessToken(
      { ip: '127.0.0.1', accessToken: validJwt, preferredLang: 'en' },
      {
        rateLimit: async () => ({ allowed: true, remaining: 29, retryAfterSeconds: 0 }),
        verifyJwt: (token) =>
          verifySupabaseJwt(token, {
            jwksUrl,
            expectedIssuers: ['https://db4me.cc.cd', 'https://db4me.cc.cd/auth/v1'],
            expectedAudience: 'authenticated',
          }),
        exchangeIdentity: async (identity) => {
          capturedIdentity = identity as unknown as Record<string, unknown>;
          return { accessToken: 'ed25519-jwt', expiresInSeconds: 900, user: { uid: identity.uid } };
        },
      },
    );
    expect(okRes.status).toBe(200);
    expect(capturedIdentity).toEqual({
      uid: 'sb-user-999',
      email: 'exchange@example.com',
      emailVerified: true,
      name: 'Exchange User',
      picture: undefined,
      identityProvider: 'supabase',
      auditAction: 'auth_supabase_exchange',
      preferredLang: 'en',
    });

    const authRouteSrc = readFileSync(resolve(__dirname, '../../../server/src/routes/auth.ts'), 'utf8');
    const migrationSql = readFileSync(
      resolve(__dirname, '../../../server/sql/002_supabase_identity_provider.sql'),
      'utf8',
    );
    expect(authRouteSrc).toContain("authRoutes.post('/exchange-supabase'");
    expect(migrationSql).toContain("'supabase'");
  });
});
