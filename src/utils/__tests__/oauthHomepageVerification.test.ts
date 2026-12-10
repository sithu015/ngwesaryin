import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT_DIR = path.resolve(__dirname, '../../..');
const readRepo = (rel: string) => fs.readFileSync(path.join(ROOT_DIR, rel), 'utf8');

describe('Google OAuth Verification & Public Homepage Compliance', () => {
  it('aligns official app name NgweSarYin across index.html, manifest.webmanifest, and privacy.html', () => {
    const indexHtml = readRepo('index.html');
    expect(indexHtml).toContain('<title>NgweSarYin');
    expect(indexHtml).toContain('property="og:title" content="NgweSarYin');
    expect(indexHtml).toContain('name="apple-mobile-web-app-title" content="NgweSarYin"');
    expect(indexHtml).toContain('href="/privacy"');
    // Static crawler / non-JS fallback explains app purpose clearly
    expect(indexHtml).toContain('Income, Expense');
    expect(indexHtml).toContain('Debt');

    const manifest = JSON.parse(readRepo('public/manifest.webmanifest'));
    expect(manifest.short_name).toBe('NgweSarYin');
    expect(manifest.name).toMatch(/^NgweSarYin\b/);

    const privacyHtml = readRepo('public/privacy.html');
    expect(privacyHtml).toContain('<title>NgweSarYin');
  });

  it('provides PublicLandingOverview explaining app purpose and Google Sign-In data use without login', () => {
    const landingPath = path.join(ROOT_DIR, 'src/components/PublicLandingOverview.tsx');
    expect(fs.existsSync(landingPath)).toBe(true);

    const landing = readRepo('src/components/PublicLandingOverview.tsx');
    expect(landing).toContain('NgweSarYin');
    expect(landing).toContain('Income, Expense');
    expect(landing).toContain('Google Sign-In');
    expect(landing).toContain('href="/privacy"');
    expect(landing).toContain('href="/privacy#account-deletion-policy"');
    expect(landing).toContain('https://t.me/ankhsam');
  });

  it('mounts PublicLandingOverview on unauthenticated root LoginScreen while preserving auth & trial pins', () => {
    const loginSrc = readRepo('src/components/LoginScreen.tsx');
    expect(loginSrc).toContain('PublicLandingOverview');
    expect(loginSrc).toContain('!allowClose && !isForgotPinMode');
    expect(loginSrc).toContain('NgweSarYin');
    expect(loginSrc).toContain('href="/privacy"');
    expect(loginSrc).toContain('id="btn-google-login"');
    expect(loginSrc).toContain('id="btn-guest-login"');
  });
});
