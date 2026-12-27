import type { User } from 'firebase/auth';
import type { ApiUserProfile } from '../lib/postgresApiClient';
import type { PlanType } from '../types';

export function effectivePlanFromApiUser(apiUser: ApiUserProfile, now = Date.now()): PlanType {
  let effectivePlan: PlanType = apiUser.plan === 'premium' ? 'premium' : 'free';
  if (effectivePlan === 'premium' && apiUser.premiumExpiresAt) {
    if (new Date(apiUser.premiumExpiresAt).getTime() < now) {
      effectivePlan = 'free';
    }
  }
  return effectivePlan;
}

export function profileFromApiUser(apiUser: ApiUserProfile, effectivePlan: PlanType) {
  return {
    plan: effectivePlan,
    premiumExpiresAt: apiUser.premiumExpiresAt,
    premiumActivatedAt: apiUser.premiumActivatedAt,
    premiumMonths: apiUser.premiumMonths,
    premiumCodeUsed: apiUser.premiumCodeUsed,
    trialClaimed: Boolean(apiUser.trialClaimed),
    trialClaimedAt: apiUser.trialClaimedAt,
    accountCreatedAt: apiUser.accountCreatedAt,
    accountUuid: apiUser.accountUuid,
    accountStatus: (apiUser.accountStatus === 'pending_deletion' ? 'pending_deletion' : 'active') as
      | 'active'
      | 'pending_deletion',
    deletionRequestedAt: apiUser.deletionRequestedAt,
    deletionScheduledFor: apiUser.deletionScheduledFor,
  };
}

export function syntheticUserFromApiUser(
  apiUser: ApiUserProfile,
  fbUser: User | null | undefined,
  readAccessToken: () => string,
): User {
  if (fbUser) return fbUser;
  return {
    uid: apiUser.uid,
    email: apiUser.email,
    displayName: apiUser.displayName,
    photoURL: apiUser.photoURL,
    emailVerified: apiUser.emailVerified,
    providerData: (apiUser.providers || []).map((pid) => ({
      providerId: pid,
      uid: apiUser.uid,
      displayName: apiUser.displayName,
      email: apiUser.email,
      phoneNumber: null,
      photoURL: apiUser.photoURL,
    })),
    metadata: {
      creationTime: apiUser.accountCreatedAt,
    },
    getIdToken: async () => readAccessToken(),
  } as unknown as User;
}
