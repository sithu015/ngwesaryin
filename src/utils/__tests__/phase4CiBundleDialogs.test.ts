import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  buildRegisteredUserSet,
  computeUserEffectivePlan,
  findAssignedUserForCode,
  formatShopPriceAlertDate,
  formatShopReportDate,
  getAuditActionLabel,
  isActivationCodeExpired,
  isRegisteredMemberVisitor,
  shopReportTime,
  sortUsersNewestFirst,
  type ActivationCode,
  type UserDoc,
} from '../../components/admin/adminHelpers';

const ROOT = resolve(__dirname, '../../..');
const readRepoFile = (relPath: string) => readFileSync(resolve(ROOT, relPath), 'utf8');

describe('Phase 4 Step 4A: CI & automated Firestore rules testing', () => {
  it('defines build-and-test and Java 21 firestore-rules-emulator jobs in .github/workflows/ci.yml', () => {
    const ci = readRepoFile('.github/workflows/ci.yml');
    expect(ci).toContain('npm run typecheck');
    expect(ci).toContain('npm test');
    expect(ci).toContain('npm run build');
    expect(ci).toContain('test -s dist/_headers');
    expect(ci).toContain("java-version: '21'");
    expect(ci).toContain('npm run test:rules');
  });
});

describe('Phase 4 Step 4B: Bundle, dependency hygiene & CSP font link', () => {
  it('keeps firebase-admin in devDependencies instead of production dependencies', () => {
    const pkg = JSON.parse(readRepoFile('package.json'));
    expect(pkg.dependencies['firebase-admin']).toBeUndefined();
    expect(pkg.devDependencies['firebase-admin']).toBeTruthy();
    expect(readRepoFile('public/sw.js')).toContain('[phase4]');
  });

  it('removes unused external Google Fonts stylesheet in index.html', () => {
    const html = readRepoFile('index.html');
    expect(html).not.toContain('onload="this.media=\'all\'"');
    expect(html).not.toContain('fonts.googleapis.com/css2?family=Outfit');
  });

  it('lazy-loads secondary modals & EducationView and avoids mixed sharedWalletService imports', () => {
    const appSrc = readRepoFile('src/App.tsx');
    expect(appSrc).not.toContain("import('./lib/sharedWalletService')");
    expect(appSrc).toContain('backfillMyRefs,');
    for (const component of [
      'TransactionModal',
      'DebtModal',
      'RepaymentModal',
      'GlobalSearchModal',
      'AccountModal',
      'NotificationModal',
      'ReconcileBalanceModal',
      'PinSetupModal',
      'DatabaseSyncTrackerModal',
      'SyncHealthModal',
      'SyncStatusDrawer',
      'EducationView',
    ]) {
      expect(appSrc).toContain(`const ${component} = lazyWithRetry(`);
    }
  });
});

describe('Phase 4 Step 4C: Non-blocking in-app dialogs & inline errors', () => {
  it('replaces window.confirm/alert in useTransactionHandlers, FeedbackView, PremiumModal, and ShopCard clipboard fallback', () => {
    const txHandlers = readRepoFile('src/hooks/useTransactionHandlers.ts');
    const feedbackView = readRepoFile('src/components/FeedbackView.tsx');
    const premiumModal = readRepoFile('src/components/PremiumModal.tsx');
    const shopCard = readRepoFile('src/components/shops/ShopCard.tsx');

    expect(txHandlers).not.toContain('window.confirm(');
    expect(txHandlers).toContain('onPromptGuestSignIn');
    expect(feedbackView).not.toContain('confirm(lang');
    expect(feedbackView).toContain('<ConfirmDialog');
    expect(premiumModal).not.toContain('alert(lang');
    expect(premiumModal).toContain('setCopyError(');
    expect(shopCard).not.toContain("alert(lang === 'my' ? 'ကူးယူ၍ မရပါ");
    expect(shopCard).toContain('setCopyError(');
    // Keep pinned duplicate-unit window.alert untouched for duplicateUnitAlert7683.test.ts.
    expect(shopCard).toContain('window.alert(');
  });
});

describe('Phase 4 Step 4D: AdminPanel modular helper unit tests', () => {
  it('computeUserEffectivePlan demotes expired premium accounts while keeping active/unparseable premium intact', () => {
    const now = new Date('2026-12-05T12:00:00Z').getTime();
    const expired: UserDoc = { id: 'u1', plan: 'premium', premiumExpiresAt: '2026-12-01T00:00:00Z' };
    const active: UserDoc = { id: 'u2', plan: 'premium', premiumExpiresAt: '2027-01-01T00:00:00Z' };
    const free: UserDoc = { id: 'u3', plan: 'free', premiumExpiresAt: '2027-01-01T00:00:00Z' };

    expect(computeUserEffectivePlan(expired, now)).toBe('free');
    expect(computeUserEffectivePlan(active, now)).toBe('premium');
    expect(computeUserEffectivePlan(free, now)).toBe('free');
  });

  it('isActivationCodeExpired only flags unused codes past expiresAt', () => {
    const now = new Date('2026-12-05T12:00:00Z').getTime();
    const base: ActivationCode = {
      code: 'ABCD-EFGH',
      months: 3,
      isUsed: false,
      createdAt: '2025-11-01T00:00:00Z',
      createdBy: 'admin',
      expiresAt: '2026-12-01T00:00:00Z',
    };
    expect(isActivationCodeExpired(base, now)).toBe(true);
    expect(isActivationCodeExpired({ ...base, isUsed: true }, now)).toBe(false);
    expect(isActivationCodeExpired({ ...base, expiresAt: '2027-01-01T00:00:00Z' }, now)).toBe(false);
  });

  it('findAssignedUserForCode resolves direct code metadata and fallback user match', () => {
    const users: UserDoc[] = [
      { id: 'u1', email: 'Alice@Example.com', premiumExpiresAt: '2027-05-01T00:00:00Z', premiumCodeUsed: 'C1' },
      { id: 'u2', email: 'bob@example.com', premiumCodeUsed: 'C2' },
    ];
    expect(
      findAssignedUserForCode(
        { code: 'C1', months: 1, isUsed: true, usedEmail: 'alice@example.com', createdAt: '', createdBy: '' },
        users,
      ),
    ).toEqual({
      email: 'alice@example.com',
      id: 'u1',
      expiresAt: '2027-05-01T00:00:00Z',
    });
    expect(
      findAssignedUserForCode({ code: 'C2', months: 1, isUsed: true, createdAt: '', createdBy: '' }, users),
    ).toEqual({ email: 'bob@example.com', id: 'u2', expiresAt: undefined });
    expect(
      findAssignedUserForCode({ code: 'C3', months: 1, isUsed: false, createdAt: '', createdBy: '' }, users),
    ).toBeNull();
  });

  it('sortUsersNewestFirst, report timestamps, audit labels, and visitor member matching work consistently', () => {
    const sorted = sortUsersNewestFirst([
      { id: 'old', createdAt: '2026-01-01T00:00:00Z' },
      { id: 'missing' },
      { id: 'new', createdAt: '2026-12-01T00:00:00Z' },
    ]);
    expect(sorted.map((u) => u.id)).toEqual(['new', 'old', 'missing']);

    const ts = Date.UTC(2026, 11, 5, 10, 0, 0);
    expect(shopReportTime({ reportedAt: ts })).toBe(ts);
    expect(formatShopReportDate({ reportedAt: 0 } as any)).toBe('—');
    expect(formatShopPriceAlertDate({ reportedAt: 0 } as any)).toBe('—');
    expect(getAuditActionLabel('grant_premium', 'en')).toBe('Granted Premium');

    const regSet = buildRegisteredUserSet([{ id: 'uid_1', email: 'member@example.com' }]);
    expect(isRegisteredMemberVisitor({ id: 'uid_1' } as any, regSet)).toBe(true);
    expect(isRegisteredMemberVisitor({ id: 'guest_999' } as any, regSet)).toBe(false);
  });
});
