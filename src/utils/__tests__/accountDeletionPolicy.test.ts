import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  ACCOUNT_DELETION_GRACE_DAYS,
  ACCOUNT_DELETION_GRACE_MS,
  ACCOUNT_DELETION_POLICY,
  DELETED_USER_LABEL,
  classifyOwnedSharedWallets,
  computeDeletionSchedule,
  getDeletionHoldRemainingDays,
  isDeletionHoldExpired,
} from '../../data/accountDeletionPolicy';

const ROOT = resolve(__dirname, '../../..');
const readRepoFile = (relPath: string) => readFileSync(resolve(ROOT, relPath), 'utf8');

describe('Account Deletion Policy & 90-Day Grace Period', () => {
  it('computes a 90-day grace schedule and remaining/expired hold checks accurately', () => {
    const startMs = Date.UTC(2026, 0, 1, 0, 0, 0);
    const schedule = computeDeletionSchedule(startMs);

    expect(ACCOUNT_DELETION_GRACE_DAYS).toBe(90);
    expect(schedule.deletionRequestedAt).toBe('2026-01-01T00:00:00.000Z');
    expect(schedule.deletionScheduledMs).toBe(startMs + ACCOUNT_DELETION_GRACE_MS);
    expect(getDeletionHoldRemainingDays(schedule.deletionScheduledFor, startMs)).toBe(90);
    expect(getDeletionHoldRemainingDays(schedule.deletionScheduledFor, startMs + 10 * 86_400_000)).toBe(80);
    expect(isDeletionHoldExpired(schedule.deletionScheduledFor, startMs + 89 * 86_400_000)).toBe(false);
    expect(isDeletionHoldExpired(schedule.deletionScheduledFor, schedule.deletionScheduledMs)).toBe(true);
    expect(getDeletionHoldRemainingDays(schedule.deletionScheduledFor, schedule.deletionScheduledMs + 1000)).toBe(0);
  });

  it('distinguishes owned shared wallets with active members from solo shared workspaces', () => {
    const result = classifyOwnedSharedWallets(
      [
        { id: 'personal', name: 'Cash', isShared: false, sharedWith: [] },
        {
          id: 'team_ledger',
          name: 'Team Ledger',
          isShared: true,
          sharedWith: ['owner@example.com', 'member@example.com'],
        },
        {
          id: 'solo_shared_flag',
          name: 'Solo Flagged Ledger',
          isShared: true,
          sharedWith: ['owner@example.com'],
        },
        {
          id: 'solo_cloud_doc',
          name: 'Solo Cloud Ledger',
          isShared: false,
          hasCloudSharedDoc: true,
          sharedWith: [],
        },
      ],
      'Owner@Example.com',
    );

    expect(result.activeMemberWallets).toEqual(['Team Ledger']);
    expect(result.soloSharedWallets).toEqual([
      { id: 'solo_shared_flag', name: 'Solo Flagged Ledger' },
      { id: 'solo_cloud_doc', name: 'Solo Cloud Ledger' },
    ]);
  });

  it('provides complete bilingual Myanmar & English deletion policy sections', () => {
    expect(ACCOUNT_DELETION_POLICY.my.sections.length).toBeGreaterThanOrEqual(3);
    expect(ACCOUNT_DELETION_POLICY.en.sections.length).toBeGreaterThanOrEqual(3);
    expect(ACCOUNT_DELETION_POLICY.my.intro).toContain('https://dev.ngwesaryin.cc.cd');
    expect(ACCOUNT_DELETION_POLICY.en.intro).toContain('https://dev.ngwesaryin.cc.cd');
    expect(DELETED_USER_LABEL.my).toBeTruthy();
    expect(DELETED_USER_LABEL.en).toBe('Deleted User');
  });

  it('wires bilingual policy, 90-day pending deletion UI, transfer link, solo delete, and anonymization across components', () => {
    const privacySrc = readRepoFile('src/components/PrivacyModal.tsx');
    expect(privacySrc).toContain('id="account-deletion-policy"');
    expect(privacySrc).toContain('ACCOUNT_DELETION_POLICY');

    const accountSrc = readRepoFile('src/components/AccountModal.tsx');
    expect(accountSrc).toContain('btn-account-deletion-policy');
    expect(accountSrc).toContain('btn-go-transfer-ownership');
    expect(accountSrc).toContain('btn-confirm-solo-shared-delete');
    expect(accountSrc).toContain('onNavigateToWallets');

    const pendingSrc = readRepoFile('src/components/PendingDeletionModal.tsx');
    expect(pendingSrc).toContain('btn-restore-pending-account');
    expect(pendingSrc).toContain('btn-keep-pending-signout');

    const appSrc = readRepoFile('src/App.tsx');
    expect(appSrc).toContain('PendingDeletionModal');
    expect(appSrc).toContain('pendingDeletionInfo');
    expect(appSrc).toContain('onNavigateToWallets');

    const txSrc = readRepoFile('src/components/TransactionsView.tsx');
    expect(txSrc).toContain('deletedMemberUids');
    expect(txSrc).toContain('DELETED_USER_LABEL');

    const adminSrc = readRepoFile('src/components/AdminPanel.tsx');
    expect(adminSrc).toContain("pending_deletion");
    expect(adminSrc).toContain('deleteEmailRegistryForEmail');
  });
});
