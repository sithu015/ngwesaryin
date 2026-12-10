import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { getOfficialAppUrl, getRuntimeAppUrl } from '../../lib/appUrl';
import { generateSecureActivationCode } from '../activationCode';

const ROOT_URL = new URL('../../../', import.meta.url);
const readRepoFile = (rel: string) => readFileSync(new URL(rel, ROOT_URL), 'utf8');

describe('Phase 2: Official Domain Unification', () => {
  const origWindow = (globalThis as { window?: unknown }).window;

  afterEach(() => {
    if (origWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = origWindow;
    }
  });

  it('defaults official URL to custom primary domain https://dev.ngwesaryin.cc.cd', () => {
    expect(getOfficialAppUrl()).toBe('https://dev.ngwesaryin.cc.cd');
  });

  it('uses runtime non-localhost origin and falls back cleanly on localhost', () => {
    (globalThis as { window?: { location: { origin: string } } }).window = {
      location: { origin: 'http://localhost:5173' },
    };
    expect(getRuntimeAppUrl()).toBe('https://dev.ngwesaryin.cc.cd');

    (globalThis as { window?: { location: { origin: string } } }).window = {
      location: { origin: 'https://ngwesaryin.pages.dev/' },
    };
    expect(getRuntimeAppUrl()).toBe('https://ngwesaryin.pages.dev');
  });

  it('removes hardcoded ngwesaryin.pages.dev from UI components in favor of appUrl helper', () => {
    const loginSrc = readRepoFile('src/components/LoginScreen.tsx');
    const shareSrc = readRepoFile('src/components/ShareAppModal.tsx');
    const guideSrc = readRepoFile('src/components/UserGuideModal.tsx');

    expect(loginSrc).toContain('getRuntimeAppUrl()');
    expect(shareSrc).toContain('getOfficialAppUrl()');
    expect(guideSrc).toContain('getOfficialAppUrl()');

    expect(loginSrc).not.toContain('https://ngwesaryin.pages.dev');
    expect(shareSrc).not.toContain('https://ngwesaryin.pages.dev');
    expect(guideSrc).not.toContain('https://ngwesaryin.pages.dev');
    expect(guideSrc).toContain('ngwesaryin.ai.studio');
  });
});

describe('Phase 2: Cryptographic Activation Code Generation', () => {
  it('generates XXXX-XXXX formatted codes from the 32-char unambiguous alphabet', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 50; i++) {
      const code = generateSecureActivationCode();
      expect(code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/);
      seen.add(code);
    }
    expect(seen.size).toBeGreaterThan(45);
  });

  it('AdminPanel uses generateSecureActivationCode and records expiresAtMs without Math.random', () => {
    const adminSrc = readRepoFile('src/components/AdminPanel.tsx');
    expect(adminSrc).toContain('generateSecureActivationCode()');
    expect(adminSrc).toContain('expiresAtMs:');
    const fnStart = adminSrc.indexOf('const generateRandomCode');
    const fnSlice = adminSrc.slice(fnStart, fnStart + 180);
    expect(fnSlice).not.toContain('Math.random');
  });
});

describe('Phase 2: Email Verification Flow', () => {
  it('AuthContext sends initial verification on email signup and exposes resend + reload helpers', () => {
    const authSrc = readRepoFile('src/context/AuthContext.tsx');
    expect(authSrc).toContain('sendEmailVerification');
    expect(authSrc).toContain('reload(');
    expect(authSrc).toContain('resendVerificationEmail');
    expect(authSrc).toContain('reloadCurrentUser');
    expect(authSrc).toContain('emailVerified:');
  });

  it('EmailVerificationBanner is wired into both App and AccountModal', () => {
    const appSrc = readRepoFile('src/App.tsx');
    const accountSrc = readRepoFile('src/components/AccountModal.tsx');
    const bannerSrc = readRepoFile('src/components/EmailVerificationBanner.tsx');

    expect(appSrc).toContain('<EmailVerificationBanner lang={lang} variant="banner" />');
    expect(accountSrc).toContain('<EmailVerificationBanner lang={lang} variant="card" />');
    expect(bannerSrc).toContain('if (!user || !user.email || emailVerified) return null;');
    expect(bannerSrc).toContain('resendVerificationEmail');
    expect(bannerSrc).toContain('reloadCurrentUser');
  });
});

describe('Phase 2: Firestore Rules Hardening', () => {
  const rulesSrc = readRepoFile('firestore.rules');

  it('requires verified email token for master admin, shared wallets, and sharedWalletRefs email access', () => {
    expect(rulesSrc).toContain('function isVerifiedEmail()');
    expect(rulesSrc).toContain('request.auth.token.email_verified == true');
    expect(rulesSrc).toContain("return isVerifiedEmail() && userEmailLower() == 'khunthanshwe@gmail.com';");
  });

  it('enforces activation code months match, expiresAtMs server time check, and user createdAt immutability', () => {
    expect(rulesSrc).toContain('request.resource.data.premiumMonths == get(/databases/$(database)/documents/activationCodes/$(request.resource.data.premiumCodeUsed)).data.months');
    expect(rulesSrc).toContain('request.time.toMillis() <= ');
    expect(rulesSrc).toContain("request.resource.data.get('createdAt', resource.data.createdAt) == resource.data.createdAt");
  });

  it('prevents visitor identity spoofing and public_shops empty-list wipe / non-list corruption', () => {
    expect(rulesSrc).toContain("visitorId.matches('^v_.*')");
    expect(rulesSrc).toContain("visitorId == ('u_' + request.auth.uid)");
    expect(rulesSrc).toContain("request.resource.data.get('isGuest', null) == resource.data.get('isGuest', null)");
    expect(rulesSrc).toContain('request.resource.data.items is list');
    expect(rulesSrc).toContain('request.resource.data.items.size() <= 500');
  });
});

describe('Phase 2: Cloudflare Pages & Firebase Security Headers', () => {
  it('defines matching security headers in public/_headers and firebase.json', () => {
    const cfHeaders = readRepoFile('public/_headers');
    const firebaseJson = JSON.parse(readRepoFile('firebase.json'));

    for (const required of [
      'X-Content-Type-Options: nosniff',
      'X-Frame-Options: DENY',
      'Referrer-Policy: strict-origin-when-cross-origin',
      'Strict-Transport-Security:',
      'Cross-Origin-Opener-Policy: same-origin-allow-popups',
      'Content-Security-Policy:',
      "frame-ancestors 'none'",
      'https://firestore.googleapis.com',
      'https://api.qrserver.com',
      'https://*.googleusercontent.com',
    ]) {
      expect(cfHeaders).toContain(required);
    }

    const fbHeaders = firebaseJson.hosting.headers?.[0]?.headers ?? [];
    const byKey = Object.fromEntries(fbHeaders.map((h: { key: string; value: string }) => [h.key, h.value]));
    expect(byKey['X-Frame-Options']).toBe('DENY');
    expect(byKey['X-Content-Type-Options']).toBe('nosniff');
    expect(byKey['Cross-Origin-Opener-Policy']).toBe('same-origin-allow-popups');
    expect(byKey['Content-Security-Policy']).toContain("frame-ancestors 'none'");
    expect(byKey['Content-Security-Policy']).toContain('https://open.er-api.com');
  });
});
