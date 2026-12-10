import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PRIVACY_POLICY } from '../../data/privacyPolicy';
import { ACCOUNT_DELETION_GRACE_DAYS } from '../../data/accountDeletionPolicy';

const ROOT_DIR = path.resolve(__dirname, '../../..');

describe('Audited Privacy Policy & Public /privacy Route', () => {
  it('defines bilingual (my + en) privacy policy sections covering real codebase architecture', () => {
    expect(PRIVACY_POLICY.lastUpdated).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(PRIVACY_POLICY.contactUrl).toContain('https://t.me/ankhsam');
    expect(PRIVACY_POLICY.publicPath).toBe('/privacy');

    for (const lang of ['my', 'en'] as const) {
      const policy = PRIVACY_POLICY[lang];
      expect(policy.title.length).toBeGreaterThan(5);
      expect(policy.subtitle.length).toBeGreaterThan(10);
      expect(policy.sections.length).toBeGreaterThanOrEqual(8);

      const joined = policy.sections
        .map((section) => `${section.title}\n${section.summary}\n${section.items.join('\n')}`)
        .join('\n');

      // Core audited technical facts
      expect(joined).toContain('AES-256-GCM');
      expect(joined).toContain('PostgreSQL');
      expect(joined).toContain('Firebase');
      expect(joined).toContain('WebAuthn');
      expect(joined).toContain('open.er-api.com');
      expect(joined).toContain('Intl.DateTimeFormat');
      expect(joined).toContain(`${ACCOUNT_DELETION_GRACE_DAYS}`);
      expect(joined).not.toContain('09777123456');
    }
  });

  it('ships a standalone CSP-safe public/privacy.html page with bilingual content', () => {
    const htmlPath = path.join(ROOT_DIR, 'public/privacy.html');
    expect(fs.existsSync(htmlPath)).toBe(true);

    const html = fs.readFileSync(htmlPath, 'utf8');
    expect(html).toContain('ငွေစာရင်း');
    expect(html).toContain('NgweSarYin');
    expect(html).toContain('Privacy Policy');
    expect(html).toContain('ကိုယ်ရေးအချက်အလက် လုံခြုံရေး မူဝါဒ');
    expect(html).toContain('AES-256-GCM');
    expect(html).toContain('PostgreSQL');
    expect(html).toContain('Firebase');
    expect(html).toContain('open.er-api.com');
    expect(html).toContain('90');
    expect(html).toContain('https://t.me/ankhsam');
    expect(html).toContain('id="account-deletion-policy"');
    // CSP compliance: no inline <script> blocks or external scripts
    expect(html).not.toMatch(/<script\b/i);
  });

  it('bypasses service worker interception for /privacy routes and configures cache headers', () => {
    const sw = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');
    expect(sw).toContain("url.pathname === '/privacy'");
    expect(sw).toContain("url.pathname === '/privacy.html'");

    const headers = fs.readFileSync(path.join(ROOT_DIR, 'public/_headers'), 'utf8');
    expect(headers).toContain('/privacy');
    expect(headers).toContain('/privacy.html');
  });

  it('wires PrivacyModal.tsx and App.tsx footer to PRIVACY_POLICY and /privacy', () => {
    const modal = fs.readFileSync(path.join(ROOT_DIR, 'src/components/PrivacyModal.tsx'), 'utf8');
    expect(modal).toContain('PRIVACY_POLICY');
    expect(modal).toContain('id="account-deletion-policy"');
    expect(modal).toContain('ACCOUNT_DELETION_POLICY');
    expect(modal).toContain('href="/privacy"');

    const app = fs.readFileSync(path.join(ROOT_DIR, 'src/App.tsx'), 'utf8');
    expect(app).toContain('setIsPrivacyModalOpen(true)');
    expect(app).toContain('href="/privacy"');
  });
});
