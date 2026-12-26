import React, { createContext, useContext, useEffect, useState, useRef, ReactNode } from 'react';
import { User, AuthCredential, onAuthStateChanged, signInWithPopup, signInWithRedirect, getRedirectResult, signInWithEmailAndPassword, createUserWithEmailAndPassword, updateProfile, sendEmailVerification, reload, signOut as firebaseSignOut, deleteUser, reauthenticateWithCredential, reauthenticateWithPopup, EmailAuthProvider, GoogleAuthProvider, linkWithPopup, sendPasswordResetEmail, signInWithCustomToken, setPersistence, browserLocalPersistence, browserSessionPersistence, linkWithCredential } from 'firebase/auth';
import { isPostgresEngine } from '../lib/dbEngine';
import {
  apiCancelAccountDeletion,
  apiClaimTrial,
  apiExchangeFirebase,
  apiGetMe,
  apiIssueStepUp,
  apiLogout,
  apiNativeLogin,
  apiNativeRegister,
  apiRequestAccountDeletion,
  apiSetPassword,
  getInMemoryAccessToken,
  getLastRefreshOutcome,
  refreshAccessTokenSingleFlight,
  setInMemoryAccessToken,
  type ApiUserProfile,
} from '../lib/postgresApiClient';
import {
  pgClearAllAccountData,
  pgHydrateLedgerState,
  pgSyncFullSnapshot,
  pgUpdateSharedWalletScope,
  usePgCloud,
} from '../lib/postgresSyncBridge';
import {
  doc,
  getDoc,
  getDocFromServer,
  collection,
  getDocs,
  getDocsFromServer,
  writeBatch,
  setDoc,
  query,
  where,
  onSnapshot,
  arrayRemove,
  updateDoc,
  runTransaction,
} from 'firebase/firestore';
import { auth, db, defaultDb, googleProvider, handleFirestoreError, OperationType, cleanForFirestore, isQuotaExhausted, resumeNetworkFromQuota, safeSetDoc, safeDeleteDoc, withTimeout } from '../lib/firebase';
import { syncQueue } from '../lib/syncQueue';
import { writeUserDocFields } from '../lib/userDocSync';
import { Transaction, Debt, Wallet, Category, Budget, PlanType, InvitedWorkspace, ShopContact, Vehicle, FuelLog, VehicleMaintenance, TirePressureLog } from '../types';
import { safeGetItem, safeSetItem, safeRemoveItem, setStorageScope } from '../utils/storage';
import { setPgIdentity } from '../utils/pgIdentity';
import { getSharedWalletDocId, recomputeSharedWalletBalance } from '../lib/sharedWalletService';
import { fetchMyRefs, deleteSharedWalletRef, subscribeMyRefs } from '../lib/sharedWalletRefs';
import { computeSyncSignature, computeContentFingerprint } from '../utils/syncGuards';
import { fetchTombstoneTxIds, fetchEntityTombstones, getDeletedCategoryIds, getDeletedBudgetIds, adoptDeletedCategoryIds, adoptDeletedBudgetIds } from '../utils/deletedMarkers';
import { buildTrialProfileUpdate } from '../utils/premiumActivation';
import { isWalletMatch } from '../utils/walletBalance';
import { mapSetPasswordError } from '../utils/authErrorMapper';
import { pullCollection } from '../utils/pullResult';
import { serverVoidedTxIds } from '../utils/voidReconciliation';
import { canonicalizeEmail, generateUuidV4 } from '../utils/identity';
import { deleteEmailRegistryForEmail, lookupEmailRegistry, syncEmailRegistryForUser } from '../lib/emailRegistry';
import { authenticateWithPasskey, revokeUserPasskeys } from '../lib/passkeyService';
import { isPasskeyCancellationError, normalizePasskeyClientErrorCode } from '../utils/passkeyError';
import { disableWebPushSubscription } from '../lib/pushSubscriptionService';
import { clearSavedLoginPreference, readSavedLoginPreference, writeSavedLoginPreference } from '../lib/savedLoginCookie';
import { deleteSharedWalletDoc, leaveSharedWallet } from '../lib/sharedWalletService';
import { classifyOwnedSharedWallets, computeDeletionSchedule, isDeletionHoldExpired } from '../data/accountDeletionPolicy';
import { withAuthTimeout, AUTH_PERSISTENCE_TIMEOUT_MS } from '../utils/authTimeout';
import {
  clearCachedIdentity,
  findDataScopeFromKeys,
  listLocalStorageKeys,
  readCachedIdentity,
  shouldEnterOfflineCached,
  wasExplicitlyLoggedOut,
  writeCachedIdentity,
  type CachedPgIdentity,
} from '../utils/offlineCachedSession';
import { readEncryptedVaultEntriesByPrefix } from '../lib/localEncryptedStore';
import { subscribeSyncPullState } from '../utils/syncPullState';

interface AuthContextType {
  user: User | null;
  emailVerified: boolean;
  userProfile: {
    plan?: PlanType;
    premiumExpiresAt?: string | null;
    premiumActivatedAt?: string | null;
    premiumMonths?: number | null;
    premiumCodeUsed?: string | null;
    trialClaimed?: boolean;
    trialClaimedAt?: string | null;
    accountCreatedAt?: string;
    accountUuid?: string | null;
    accountStatus?: 'active' | 'pending_deletion';
    deletionRequestedAt?: string | null;
    deletionScheduledFor?: string | null;
  } | null;
  pendingDeletionInfo: {
    scheduledFor: string;
    requestedAt: string | null;
  } | null;
  loading: boolean;
  // [v7.7.32] True when the boot session check could not reach the
  // sign-in server in time (loading released by the fail-safe with no
  // auth callback yet) — LoginScreen explains instead of silently
  // presenting a fresh login. Cleared when auth answers.
  authCheckTimedOut: boolean;
  isGuest: boolean;
  isGuestSession: boolean;
  isSyncing: boolean;
  lastSyncedAt: Date | null;
  syncError: string | null;
  isQuotaExhausted: boolean;
  resumeNetworkFromQuota: () => Promise<boolean>;
  isAdmin: boolean;
  showLoginModal: boolean;
  setShowLoginModal: (show: boolean) => void;
  loginWithGoogle: (options?: { rememberMe?: boolean }) => Promise<void>;
  loginWithEmail: (email: string, pass: string, options?: { rememberMe?: boolean }) => Promise<void>;
  signupWithEmail: (email: string, pass: string, displayName: string, options?: { rememberMe?: boolean }) => Promise<void>;
  loginWithPasskey: (options?: { useBrowserAutofill?: boolean; rememberMe?: boolean }) => Promise<{ success: boolean; error?: string }>;
  // [v7.5.60 G-M1] Forgot password — sends a reset email (Firebase).
  resetPassword: (email: string) => Promise<void>;
  // [v7.6.53] Set an email/password on the EXISTING account (Google
  // users): links the credential to the same UID — same data, no
  // migration, Google sign-in keeps working. Returns an error key
  // (see mapSetPasswordError); the caller maps it to plain text.
  setAccountPassword: (password: string) => Promise<{ success: boolean; error?: string }>;
  continueAsGuest: () => void;
  logout: () => Promise<void>;
  refreshUserProfile: () => Promise<void>;
  claimFreeTrial: () => Promise<{ success: boolean; error?: string }>;
  syncDataToCloud: (
    transactions: Transaction[],
    debts: Debt[],
    wallets: Wallet[],
    categories: Category[],
    budgets: Budget[],
    plan: PlanType,
    overrideWorkspaceId?: string,
    shops?: ShopContact[],
    vehicles?: Vehicle[],
    fuelLogs?: FuelLog[],
    maintenanceLogs?: VehicleMaintenance[],
    tireLogs?: TirePressureLog[],
    forceSync?: boolean,
    cloudTxIds?: Set<string>
  ) => Promise<boolean>;
  clearAllCloudData: () => Promise<boolean>;
  pullDataFromCloud: (overrideWorkspaceId?: string) => Promise<{
    transactions?: Transaction[];
    debts?: Debt[];
    wallets?: Wallet[];
    categories?: Category[];
    budgets?: Budget[];
    shops?: ShopContact[];
    vehicles?: Vehicle[];
    fuelLogs?: FuelLog[];
    maintenanceLogs?: VehicleMaintenance[];
    tireLogs?: TirePressureLog[];
    plan?: PlanType;
    premiumExpiresAt?: string;
    premiumActivatedAt?: string;
    premiumMonths?: number;
  } | null>;
  activeWorkspaceId: string | null;
  setActiveWorkspaceId: (id: string | null) => void;
  switchWorkspace: (id: string | null) => Promise<boolean>;
  invitedWorkspaces: InvitedWorkspace[];
  collaborators: string[];
  addCollaborator: (email: string) => Promise<{ success: boolean; error?: string }>;
  removeCollaborator: (email: string) => Promise<boolean>;
  // [v7.5.56] Per-viewer Separate choice for shared wallets (key = shared
  // wallet doc id, value = include in THIS viewer's totals). Loaded from
  // the viewer's own user doc; the WalletsView toggle writes via
  // updateSharedWalletScopeOverride.
  sharedWalletScopeOverrides: Record<string, boolean>;
  updateSharedWalletScopeOverride: (sharedDocId: string, includeInTotals: boolean) => Promise<boolean>;
  // [v7.5.56] Delete the signed-in account: re-authenticates, deletes the
  // user's Firestore data, then deletes the Auth user. BLOCKS when the
  // user owns shared wallets (lists them — ownership must be transferred
  // first). Password users must pass their password; Google users are
  // re-authenticated with a popup.
  // [phase1-fix] Re-authenticate the ALREADY signed-in user for Forgot-PIN
  // recovery so another throwaway account can never wipe this user's PIN.
  reauthenticateCurrentUser: (password?: string) => Promise<{ success: boolean; error?: string }>;
  resendVerificationEmail: () => Promise<{ success: boolean; error?: string }>;
  reloadCurrentUser: () => Promise<boolean>;
  cancelAccountDeletion: () => Promise<{ success: boolean; error?: string }>;
  deleteAccount: (
    password?: string,
    options?: { confirmSoloSharedDelete?: boolean; mode?: 'grace_90d' | 'immediate'; usePasskeyReauth?: boolean }
  ) => Promise<{
    success: boolean;
    error?: string;
    ownedSharedWallets?: string[];
    soloSharedWallets?: string[];
    deletionScheduledFor?: string;
  }>;
  linkGoogleAndPasswordOnEmailCollision: (expectedEmail: string, password: string) => Promise<{ success: boolean; errorCode?: string }>;
  linkGoogleToCurrentUser: () => Promise<{ success: boolean; errorCode?: string }>;
}

// Cross-platform safe date parser (Safari/iOS compatible)
export const parseExpiryTime = (dateStr?: string | null): number | null => {
  if (!dateStr) return null;
  try {
    const formatted = typeof dateStr === 'string' ? dateStr.replace(' ', 'T') : dateStr;
    const time = new Date(formatted).getTime();
    return isNaN(time) ? null : time;
  } catch {
    return null;
  }
};

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<{
    plan?: PlanType;
    premiumExpiresAt?: string | null;
    premiumActivatedAt?: string | null;
    premiumMonths?: number | null;
    premiumCodeUsed?: string | null;
    trialClaimed?: boolean;
    trialClaimedAt?: string | null;
    accountCreatedAt?: string;
    accountUuid?: string | null;
    accountStatus?: 'active' | 'pending_deletion';
    deletionRequestedAt?: string | null;
    deletionScheduledFor?: string | null;
  } | null>(() => {
    try {
      const saved = safeGetItem('ngwe_user_profile');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const [loading, setLoading] = useState(true);
  const [authCheckTimedOut, setAuthCheckTimedOut] = useState(false);
  const authAnsweredRef = useRef(false);
  // [v7.8.1 offline] True while running on the cached identity with
  // no live session; reconnect re-establishes the real session.
  const offlineCachedRef = useRef(false);
  const [emailVerifiedState, setEmailVerifiedState] = useState<boolean>(false);
  const [isGuestSession, setIsGuestSession] = useState<boolean>(() => {
    return safeGetItem('ngwe_guest_mode') === 'true';
  });
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [pendingDeletionInfo, setPendingDeletionInfo] = useState<{ scheduledFor: string; requestedAt: string | null } | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const lastSyncedSignatureRef = useRef<string>('');
  // [phase5] Pending OAuth credential captured when Firebase raises
  // auth/account-exists-with-different-credential so the next sign-in links
  // providers onto the single existing UID instead of splitting accounts.
  const pendingOAuthCredentialRef = useRef<AuthCredential | null>(null);
  const pendingOAuthEmailRef = useRef<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(() => {
    const saved = safeGetItem('ngwe_last_synced');
    return saved ? new Date(saved) : null;
  });
  // [v7.8.9] Auto-pull (runPgHydrate) records live pulls in
  // syncPullState only; without this the displayed last Sync time
  // froze at the last manual pull/push while sync kept working.
  // Cached/failed pulls must never move it.
  useEffect(() => subscribeSyncPullState((pull) => {
    if (pull.status !== 'live' || !pull.lastLiveAt) return;
    const at = new Date(pull.lastLiveAt);
    setLastSyncedAt(at);
    safeSetItem('ngwe_last_synced', at.toISOString());
  }), []);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [isAdminState, setIsAdminState] = useState(false);
  const [collaborators, setCollaborators] = useState<string[]>([]);
  const [invitedWorkspaces, setInvitedWorkspaces] = useState<InvitedWorkspace[]>([]);
  // [v7.5.56] Per-viewer shared-wallet scope overrides, loaded from the
  // viewer's own user doc (sharedWalletScopeOverrides).
  const [sharedWalletScopeOverrides, setSharedWalletScopeOverrides] = useState<Record<string, boolean>>({});
  const [activeWorkspaceId, setActiveWorkspaceIdState] = useState<string | null>(() => {
    const savedWs = safeGetItem('ngwe_active_workspace'); return savedWs === 'guest' ? null : savedWs;
  });

  // Admin is the server-issued isAdmin claim only (accounts.is_admin ->
  // JWT -> /auth/me). No client-side master-email hardcode: the server
  // requireAdmin gate is authoritative, this flag only shows/hides UI.
  const isAdmin = isAdminState;

  const setActiveWorkspaceId = (id: string | null) => {
    if (id === 'guest') id = null; // [v7.8.7] guest is never a workspace
    setActiveWorkspaceIdState(id);
    if (id) {
      safeSetItem('ngwe_active_workspace', id);
    } else {
      safeRemoveItem('ngwe_active_workspace');
    }
  };

  const switchWorkspace = async (id: string | null): Promise<boolean> => {
    setActiveWorkspaceId(id);
    return true;
  };

  // [v7.5.56] Real-time discovery of workspaces shared with the current
  // user, derived from the user's OWN sharedWalletRefs. The old
  // root-users `collaborators` array-contains query is gone: under the
  // new rules that array grants nothing and a collaborator can no
  // longer read the owner's root user doc, so the old query returned
  // nothing and new invitees never appeared here. Refs carry
  // ownerUid/ownerEmail (no owner display name, no plan), so
  // displayName falls back to the owner-email prefix — the same
  // fallback the shared-wallet hydration in sharedWalletService uses.
  // `plan` is 'free': no consumer reads InvitedWorkspace.plan
  // (Dashboard / AccountModal / WalletsView only use uid, email and
  // displayName for switching + owner attribution) and the owner's real
  // plan is unreadable to the invitee, so the most restrictive honest
  // value is used — never claim premium. `collaborators` is [] for the
  // same reason (unknown and unreadable). Several shared wallets from
  // the same owner collapse to one workspace entry. The owner's root
  // user doc is never read. All refs are included regardless of
  // pending/accepted status, matching the wallet list (which hydrates
  // every ref) and the old behaviour (no pending concept).
  useEffect(() => {
    if (!user || !user.email) {
      setInvitedWorkspaces([]);
      return;
    }
    if (usePgCloud()) return;

    const cleanEmail = user.email.trim().toLowerCase();
    const unsub = subscribeMyRefs(
      cleanEmail,
      (refs) => {
        const map = new Map<string, InvitedWorkspace>();
        refs.forEach((ref) => {
          if (!ref.ownerUid || map.has(ref.ownerUid)) return;
          const ownerEmail = ref.ownerEmail || '';
          map.set(ref.ownerUid, {
            uid: ref.ownerUid,
            email: ownerEmail,
            displayName: ownerEmail ? ownerEmail.split('@')[0] : '',
            plan: 'free',
            collaborators: [],
          });
        });
        setInvitedWorkspaces(Array.from(map.values()));
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'sharedWalletRefs (invited workspaces)');
      }
    );

    return () => {
      unsub();
    };
  }, [user]);

  const currentWorkspaceId = activeWorkspaceId || user?.uid;

  const refreshUserProfile = async () => {
    if (usePgCloud()) {
      try {
        const { user: apiUser } = await apiGetMe();
        applyPgSessionUser(apiUser, auth.currentUser);
      } catch {
        // keep current state on transient offline
      }
      return;
    }
    if (!auth.currentUser) {
      setPendingDeletionInfo(null);
      setUserProfile(null);
      safeRemoveItem('ngwe_user_profile');
      safeRemoveItem('ngwe_plan');
      safeRemoveItem('ngwe_premium_expires_at');
      return;
    }
    try {
      const userDoc = await getDoc(doc(db, 'users', auth.currentUser.uid));
      if (userDoc.exists()) {
        const data = userDoc.data();
        let effectivePlan = (data.plan as PlanType) || 'free';
        if (effectivePlan === 'premium' && data.premiumExpiresAt) {
          const expTime = new Date(data.premiumExpiresAt).getTime();
          if (expTime < Date.now()) {
            effectivePlan = 'free';
          }
        }
        const profile = {
          plan: effectivePlan,
          premiumExpiresAt: data.premiumExpiresAt,
          premiumActivatedAt: data.premiumActivatedAt,
          premiumMonths: data.premiumMonths,
          premiumCodeUsed: data.premiumCodeUsed,
          trialClaimed: !!data.trialClaimed,
          trialClaimedAt: data.trialClaimedAt,
          accountCreatedAt: data.createdAt,
          accountUuid: data.accountUuid || null,
          accountStatus: (data.accountStatus === 'pending_deletion' ? 'pending_deletion' : 'active') as 'active' | 'pending_deletion',
          deletionRequestedAt: data.deletionRequestedAt || null,
          deletionScheduledFor: data.deletionScheduledFor || null,
        };
        setUserProfile(profile);
        if (data.accountStatus === 'pending_deletion' && data.deletionScheduledFor) {
          setPendingDeletionInfo({
            scheduledFor: data.deletionScheduledFor,
            requestedAt: data.deletionRequestedAt || null,
          });
        } else {
          setPendingDeletionInfo(null);
        }
        setCollaborators(Array.isArray(data.collaborators) ? data.collaborators : []);
        // [v7.5.56] Load the viewer's per-wallet scope overrides.
        setSharedWalletScopeOverrides(
          data.sharedWalletScopeOverrides && typeof data.sharedWalletScopeOverrides === 'object'
            ? data.sharedWalletScopeOverrides
            : {}
        );
        safeSetItem('ngwe_user_profile', JSON.stringify(profile));
        safeSetItem('ngwe_plan', effectivePlan);
        if (data.premiumExpiresAt) {
          safeSetItem('ngwe_premium_expires_at', data.premiumExpiresAt);
        }
      }
    } catch (err) {
      console.warn('Failed to refresh user profile:', err);
    }
  };

  // [v7.5.55 E30] Live listener on the user's own profile doc.
  // A grant / revocation / expiry must take effect mid-session,
  // without a reload (the profile used to load once on sign-in).
  useEffect(() => {
    if (!user) return;
    const userRef = doc(db, 'users', user.uid);
    const unsub = onSnapshot(
      userRef,
      () => { refreshUserProfile(); },
      (err) => { console.warn('Profile listener error:', err); }
    );
    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  // [v7.5.56] Owner-boot reconcile for shared wallets (finding 5 + prune).
  // Runs fire-and-forget on boot/sync — never blocks sign-in:
  //  (a) Prune stale collaborators: the root users/{uid}.collaborators
  //      array is vestigial (it grants nothing under the new rules), but
  //      anyone sharing no wallet must not linger in it. Keep only emails
  //      sharing >= 1 wallet with the owner (from wallets' sharedWith).
  //  (b) Recompute the stored balance of each owned shared wallet so the
  //      shared doc never goes stale after member writes.
  const reconcileOwnedSharedWallets = async (): Promise<void> => {
    const cu = auth.currentUser;
    if (!cu) return;
    try {
      const walletsSnap = await getDocs(collection(db, 'users', cu.uid, 'wallets'));
      const ownedShared: Wallet[] = [];
      const sharingEmails = new Set<string>();
      walletsSnap.docs.forEach((d) => {
        const w = { id: d.id, ...d.data() } as Wallet;
        if (Array.isArray(w.sharedWith) && w.sharedWith.length > 0) {
          ownedShared.push(w);
          w.sharedWith.forEach((e) => {
            if (typeof e === 'string' && e.includes('@')) sharingEmails.add(e.trim().toLowerCase());
          });
        }
      });

      // (a) Prune stale entries from the root collaborators array.
      try {
        const userSnap = await getDoc(doc(db, 'users', cu.uid));
        if (userSnap.exists()) {
          const stored: string[] = Array.isArray(userSnap.data().collaborators)
            ? userSnap.data().collaborators
            : [];
          const stale = stored.filter(
            (c) => typeof c === 'string' && c.includes('@') && !sharingEmails.has(c.trim().toLowerCase())
          );
          if (stale.length > 0) {
            // NOTE: updateDoc directly, NOT safeUpdateDoc — safeUpdateDoc
            // runs cleanForFirestore(), which would mangle the
            // arrayRemove() FieldValue sentinel into a plain object.
            // [v7.6.101] Failure is logged, not swallowed; the boot
            // reconcile re-runs on the next sign-in and retries it.
            await withTimeout(
              updateDoc(doc(db, 'users', cu.uid), { collaborators: arrayRemove(...stale) }),
              8000
            ).catch((err) => console.warn('[v7.6.101] collaborators prune failed, will retry next sign-in:', err));
            setCollaborators(stored.filter((c) => !stale.includes(c)));
          }
        }
      } catch (pruneErr) {
        console.warn('[v7.5.56] prune stale collaborators notice:', pruneErr);
      }

      // (b) Recompute each owned shared wallet's stored balance.
      for (const w of ownedShared) {
        try {
          await recomputeSharedWalletBalance(getSharedWalletDocId(w, cu.uid));
        } catch (reErr) {
          console.warn('[v7.5.56] recompute shared wallet notice:', w.id, reErr);
        }
      }
    } catch (err) {
      console.warn('[v7.5.56] reconcileOwnedSharedWallets notice:', err);
    }
  };

  // [v7.5.56] Write a per-viewer scope override for one shared wallet
  // (called by the WalletsView Separate toggle). Stored in the viewer's
  // OWN user doc only — never on the shared doc — so one member's choice
  // never changes another member's totals.
  const updateSharedWalletScopeOverride = async (
    sharedDocId: string,
    includeInTotals: boolean
  ): Promise<boolean> => {
    if (usePgCloud()) {
      try {
        await pgUpdateSharedWalletScope(sharedDocId, includeInTotals);
        setSharedWalletScopeOverrides((prev) => ({ ...prev, [sharedDocId]: includeInTotals }));
        return true;
      } catch {
        return false;
      }
    }
    if (!auth.currentUser || !sharedDocId) return false;
    // Read the doc first so a rapid double-toggle cannot lose an update
    // to a stale local copy of the overrides map.
    const userSnap = await getDoc(doc(db, 'users', auth.currentUser.uid)).catch(() => null);
    const stored = userSnap && userSnap.exists() && userSnap.data().sharedWalletScopeOverrides
      && typeof userSnap.data().sharedWalletScopeOverrides === 'object'
      ? userSnap.data().sharedWalletScopeOverrides
      : sharedWalletScopeOverrides;
    const next = { ...stored, [sharedDocId]: includeInTotals };
    // [v7.6.101] Queued durable root-doc write (was an unqueued
    // 2-segment safeSetDoc: an offline toggle was lost forever).
    // The profile listener adopts the confirmed value on every
    // device; failure surfaces in the sync queue/drawer.
    const ok = writeUserDocFields(auth.currentUser.uid, 'sharedWalletScope', {
      sharedWalletScopeOverrides: next,
      updatedAt: new Date().toISOString(),
    });
    if (!ok) return false;
    setSharedWalletScopeOverrides(next);
    return true;
  };

  const claimFreeTrial = async (): Promise<{ success: boolean; error?: string }> => {
    if (usePgCloud()) {
      try {
        const { user: apiUser } = await apiClaimTrial();
        applyPgSessionUser(apiUser, auth.currentUser);
        return { success: true };
      } catch (err: any) {
        if (err?.code === 'TRIAL_ALREADY_CLAIMED') {
          return {
            success: false,
            error: 'ဤအကောင့်ဖြင့် ၃ လ အခမဲ့ စမ်းသုံးခွင့် ရယူပြီး ဖြစ်ပါသည်',
          };
        }
        if (err?.code === 'TRIAL_WINDOW_EXPIRED') {
          return {
            success: false,
            error: 'အကောင့်ဖွင့်ပြီး ၁ လ (ရက် ၃၀) အတွင်းသာ ၃ လ အခမဲ့ လက်ဆောင် ရယူနိုင်ပါသည်',
          };
        }
        return {
          success: false,
          error: err?.message || 'Cloud သို့ သိမ်းဆည်းမရပါ — အင်တာနက်/VPN စစ်ပြီး ပြန်ကြိုးစားပါ',
        };
      }
    }
    if (!auth.currentUser) {
      return { success: false, error: 'Please sign in first to claim free trial' };
    }
    const currentUid = auth.currentUser.uid;
    try {
      const userRef = doc(db, 'users', currentUid);
      const now = new Date();
      const nowTime = Date.now();
      // [v7.7.2 B-14] Transactional claim: the already-claimed check
      // and the write are one atomic unit, so simultaneous claims on
      // two devices cannot both pass and stack +90 days twice.
      let updatedProfile: ReturnType<typeof buildTrialProfileUpdate> | null = null;
      let claimError: string | null = null;
      await runTransaction(db, async (tx) => {
        const userSnap = await tx.get(userRef);
        const data = userSnap.exists() ? userSnap.data() : {};
        if (data.trialClaimed || userProfile?.trialClaimed) {
          claimError = 'ဤအကောင့်ဖြင့် ၃ လ အခမဲ့ စမ်းသုံးခွင့် ရယူပြီး ဖြစ်ပါသည်';
          return;
        }
        const rawCreatedAt = data.createdAt || auth.currentUser!.metadata.creationTime || now.toISOString();
        const diffDays = (nowTime - new Date(rawCreatedAt).getTime()) / (1000 * 60 * 60 * 24);
        // [v7.5.55 E30] Trial eligibility is 30 days everywhere.
        if (diffDays > 30) {
          claimError = 'အကောင့်ဖွင့်ပြီး ၁ လ (ရက် ၃၀) အတွင်းသာ ၃ လ အခမဲ့ လက်ဆောင် ရယူနိုင်ပါသည်';
          return;
        }
        // [v7.5.92] buildTrialProfileUpdate ALWAYS includes
        // premiumCodeUsed: null — rules Path A reads it directly.
        updatedProfile = buildTrialProfileUpdate({
          plan: data.plan,
          premiumExpiresAt: data.premiumExpiresAt,
          premiumMonths: data.premiumMonths,
          nowIso: now.toISOString(),
          nowMs: nowTime,
          rawCreatedAt,
        });
        tx.set(userRef, {
          userId: currentUid,
          email: auth.currentUser!.email || '',
          displayName: auth.currentUser!.displayName || '',
          ...updatedProfile,
          updatedAt: now.toISOString(),
        }, { merge: true });
      });
      if (claimError || !updatedProfile) {
        return { success: false, error: claimError || 'Cloud သို့ သိမ်းဆည်းမရပါ — အင်တာနက်/VPN စစ်ပြီး ပြန်ကြိုးစားပါ' };
      }
      const expiresAt = updatedProfile.premiumExpiresAt;

      // [v7.7.2 B-14] Merge into the existing profile instead of
      // replacing it wholesale (accountUuid/accountStatus were
      // dropped until the next refresh).
      setUserProfile((prev) => {
        const merged = { ...(prev || {}), ...updatedProfile! };
        safeSetItem('ngwe_user_profile', JSON.stringify(merged));
        return merged;
      });
      safeSetItem('ngwe_plan', 'premium');
      safeSetItem('ngwe_premium_expires_at', expiresAt);

      return { success: true };
    } catch (err: any) {
      console.error('Failed to claim free trial', err);
      return {
        success: false,
        error: err.message || 'Error activating free trial'
      };
    }
  };

  // [auto-sync-plan] Reconcile local plan with Firestore on every boot.
  // Fixes false-positive Premium (localStorage cached 'premium' while
  // Firestore says 'free' — happens when trial write previously failed).
  useEffect(() => {
    if (!auth.currentUser || loading || usePgCloud()) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const userDoc = await getDoc(doc(db, 'users', auth.currentUser!.uid));
        if (!userDoc.exists() || cancelled) return;
        const d = userDoc.data();
        const cloudPlan = (d.plan as PlanType) || 'free';
        const localPlan = (safeGetItem('ngwe_plan') || '') as string;
        if (localPlan && localPlan !== cloudPlan) {
          console.log('[auto-sync-plan] Plan mismatch — local:', localPlan, '→ cloud:', cloudPlan);
          safeSetItem('ngwe_plan', cloudPlan);
          const refreshed = {
            plan: cloudPlan,
            premiumExpiresAt: d.premiumExpiresAt || null,
            premiumActivatedAt: d.premiumActivatedAt || null,
            premiumMonths: d.premiumMonths || null,
            premiumCodeUsed: d.premiumCodeUsed || null,
            trialClaimed: !!d.trialClaimed,
            trialClaimedAt: d.trialClaimedAt || null,
            accountCreatedAt: d.createdAt || new Date().toISOString(),
          };
          setUserProfile(refreshed);
          safeSetItem('ngwe_user_profile', JSON.stringify(refreshed));
        }
      } catch (e) {
        console.warn('[auto-sync-plan] reconcile failed:', e);
      }
    }, 1500);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [user?.uid, loading]);

  // Postgres-native session hydration helper (RAM Access JWT + HttpOnly Refresh cookie)
  const applyPgSessionUser = (apiUser: ApiUserProfile, fbUser?: User | null) => {
    const syntheticUser: User = fbUser || ({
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
      getIdToken: async () => getInMemoryAccessToken() || '',
    } as unknown as User);

    setStorageScope(apiUser.uid);
    // [v7.7.64] user.uid stays the Firebase uid (listeners are
    // keyed by it); only the Postgres router translates my own
    // uid to the Postgres account id (utils/pgIdentity).
    setPgIdentity(fbUser?.uid, apiUser.uid);
    // [v7.8.1 offline] Remember WHO is signed in (no secret) so a
    // later offline boot can enter the locally stored data instead
    // of stopping at the login screen.
    writeCachedIdentity({
      uid: apiUser.uid,
      email: apiUser.email ?? null,
      displayName: apiUser.displayName ?? null,
      photoURL: apiUser.photoURL ?? null,
      emailVerified: Boolean(apiUser.emailVerified),
      providers: apiUser.providers || [],
      accountCreatedAt: apiUser.accountCreatedAt,
    });
    offlineCachedRef.current = false;
    setUser(syntheticUser);
    setEmailVerifiedState(Boolean(apiUser.emailVerified));
    setIsGuestSession(false);
    safeRemoveItem('ngwe_guest_mode');
    setShowLoginModal(false);

    let effectivePlan: PlanType = apiUser.plan === 'premium' ? 'premium' : 'free';
    if (effectivePlan === 'premium' && apiUser.premiumExpiresAt) {
      if (new Date(apiUser.premiumExpiresAt).getTime() < Date.now()) {
        effectivePlan = 'free';
      }
    }
    const profile = {
      plan: effectivePlan,
      premiumExpiresAt: apiUser.premiumExpiresAt,
      premiumActivatedAt: apiUser.premiumActivatedAt,
      premiumMonths: apiUser.premiumMonths,
      premiumCodeUsed: apiUser.premiumCodeUsed,
      trialClaimed: Boolean(apiUser.trialClaimed),
      trialClaimedAt: apiUser.trialClaimedAt,
      accountCreatedAt: apiUser.accountCreatedAt,
      accountUuid: apiUser.accountUuid,
      accountStatus: (apiUser.accountStatus === 'pending_deletion' ? 'pending_deletion' : 'active') as 'active' | 'pending_deletion',
      deletionRequestedAt: apiUser.deletionRequestedAt,
      deletionScheduledFor: apiUser.deletionScheduledFor,
    };
    setUserProfile(profile);
    safeSetItem('ngwe_user_profile', JSON.stringify(profile));
    safeSetItem('ngwe_plan', effectivePlan);
    if (apiUser.premiumExpiresAt) safeSetItem('ngwe_premium_expires_at', apiUser.premiumExpiresAt);

    if (apiUser.dailySpendingLimit >= 0) {
      safeSetItem('ngwe_daily_spending_limit', String(apiUser.dailySpendingLimit));
    }
    safeSetItem('ngwe_pin_settings', JSON.stringify({
      isEnabled: Boolean(apiUser.pinEnabled),
      pin: apiUser.pinEnabled ? 'server_argon2id' : '',
      pinSalt: '',
      requireOnStart: apiUser.pinRequireOnStart !== false,
    }));

    if (Array.isArray(apiUser.deletedCategoryIds)) {
      adoptDeletedCategoryIds(
        apiUser.deletedCategoryIds,
        syncQueue.isEntityPending('deletedCategories', apiUser.uid),
      );
    }
    if (Array.isArray(apiUser.deletedBudgetIds)) {
      adoptDeletedBudgetIds(
        apiUser.deletedBudgetIds,
        syncQueue.isEntityPending('deletedBudgets', apiUser.uid),
      );
    }

    if (apiUser.accountStatus === 'pending_deletion' && apiUser.deletionScheduledFor) {
      setPendingDeletionInfo({
        scheduledFor: apiUser.deletionScheduledFor,
        requestedAt: apiUser.deletionRequestedAt,
      });
    } else {
      setPendingDeletionInfo(null);
    }

    const overrides: Record<string, boolean> =
      apiUser.sharedWalletScopeOverrides && typeof apiUser.sharedWalletScopeOverrides === 'object'
        ? { ...apiUser.sharedWalletScopeOverrides }
        : {};
    const invited = (apiUser.invitedWorkspaces || []).map((w) => {
      if (w.sharedDocId && w.include_in_member_totals !== undefined && overrides[w.sharedDocId] === undefined) {
        overrides[w.sharedDocId] = Boolean(w.include_in_member_totals);
      }
      return {
        uid: w.uid,
        email: '',
        displayName: w.displayName || 'Shared Owner',
        plan: 'free' as PlanType,
        collaborators: [],
      };
    });
    setInvitedWorkspaces(invited);
    setSharedWalletScopeOverrides(overrides);
    setIsAdminState(Boolean(apiUser.isAdmin));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('ngwe:pg-account-prefs-hydrated', {
          detail: {
            dailySpendingLimit: apiUser.dailySpendingLimit,
            savingsTargetDefault: apiUser.monthlySavingsTarget,
            savingsTargetEnabled: apiUser.savingsTargetEnabled,
            customUnits: apiUser.customUnits,
            customGasStations: apiUser.customGasStations,
            deletedCategoryIds: apiUser.deletedCategoryIds,
            deletedBudgetIds: apiUser.deletedBudgetIds,
            sharedWalletScopeOverrides: overrides,
          },
        }),
      );
      window.dispatchEvent(new CustomEvent('ngwe:pg-sync-request'));
    }
  };

  // [v7.8.1 offline] Enter the app on the cached identity + local
  // data when the session check cannot reach the server. Returns
  // false (login screen stands) when there is no remembered user,
  // the user explicitly logged out, or the server rejected the
  // session. Data and the sync queue are untouched; writes queue
  // and sync after reconnect (see the online listener below).
  const tryEnterOfflineCached = async (opts?: { bootGraceExpired?: boolean }): Promise<boolean> => {
    if (offlineCachedRef.current) return true;
    if (getInMemoryAccessToken()) return false;
    // A deliberate guest session is never hijacked into an account.
    if (safeGetItem('ngwe_guest_mode') === 'true') return false;
    let identity: CachedPgIdentity | null = readCachedIdentity();
    if (!identity && !wasExplicitlyLoggedOut()) {
      // Signed in before this fix: recover the scope holding data.
      // Plaintext keys may have been migrated into the encrypted
      // vault, so scan both stores.
      let keys = listLocalStorageKeys();
      try {
        const vault = await readEncryptedVaultEntriesByPrefix('_u_');
        if (vault.ok) keys = keys.concat(vault.entries.map(([k]) => k));
      } catch { /* vault scan is best-effort */ }
      const scope = findDataScopeFromKeys(keys);
      if (scope) {
        const saved = readSavedLoginPreference();
        identity = {
          uid: scope,
          email: saved.email || null,
          displayName: null,
          photoURL: null,
          emailVerified: false,
          providers: saved.lastMethod ? [saved.lastMethod] : [],
          savedAt: 0,
        };
      }
    }
    const allowed = shouldEnterOfflineCached({
      outcome: getLastRefreshOutcome(),
      navigatorOnLine: typeof navigator === 'undefined' ? true : navigator.onLine,
      hasIdentity: Boolean(identity),
      explicitlyLoggedOut: wasExplicitlyLoggedOut(),
      bootGraceExpired: Boolean(opts?.bootGraceExpired),
    });
    if (!allowed || !identity) return false;
    offlineCachedRef.current = true;
    setStorageScope(identity.uid);
    setPgIdentity(undefined, identity.uid);
    const cachedUser = {
      uid: identity.uid,
      email: identity.email,
      displayName: identity.displayName,
      photoURL: identity.photoURL,
      emailVerified: identity.emailVerified,
      providerData: identity.providers.map((pid) => ({
        providerId: pid,
        uid: identity!.uid,
        displayName: identity!.displayName,
        email: identity!.email,
        phoneNumber: null,
        photoURL: identity!.photoURL,
      })),
      metadata: { creationTime: identity.accountCreatedAt },
      getIdToken: async () => getInMemoryAccessToken() || '',
    } as unknown as User;
    setUser(cachedUser);
    setEmailVerifiedState(identity.emailVerified);
    setIsGuestSession(false);
    safeRemoveItem('ngwe_guest_mode');
    setShowLoginModal(false);
    setAuthCheckTimedOut(false);
    try {
      const savedProfile = safeGetItem('ngwe_user_profile');
      if (savedProfile) setUserProfile(JSON.parse(savedProfile));
    } catch { /* cached profile is best-effort */ }
    { const ws = safeGetItem('ngwe_active_workspace'); setActiveWorkspaceIdState(ws === 'guest' ? null : ws); }
    const scopedLastSynced = safeGetItem('ngwe_last_synced');
    setLastSyncedAt(scopedLastSynced ? new Date(scopedLastSynced) : null);
    setLoading(false);
    return true;
  };

  useEffect(() => {
    console.log('AuthContext: Setting up auth listener...');
    // Fail-safe timer to guarantee loading state resolves even on slow connections
    const failSafeTimer = setTimeout(() => {
      console.warn('AuthContext: Fail-safe timer triggered - forcing loading to false');
      // [v7.7.32] No auth callback within the bound means the cached
      // session check is stuck reaching the sign-in server (blocked
      // endpoint hangs, it does not fail). Release to the login
      // screen WITH an explanation + alternate address, not silently.
      if (!authAnsweredRef.current) setAuthCheckTimedOut(true);
      setLoading(false);
    }, 3000);

    // Try silent first-party HttpOnly Refresh Cookie restoration first when PostgreSQL engine is active
    if (isPostgresEngine()) {
      void (async () => {
        // [v7.8.4] Internet up + VPN down blackholes the refresh
        // fetch: it hangs for the full 15s timeout with outcome
        // still 'unknown', and the login screen stood meanwhile.
        // Race a short grace; no answer by then means enter on the
        // cached identity now. The refresh keeps running: a late
        // success applies the real session, a late rejection
        // (expired/revoked) forgets the identity and returns to
        // login, local data/queue untouched.
        const refreshPromise = refreshAccessTokenSingleFlight().catch(() => null);
        const grace = new Promise<'grace'>((resolve) => setTimeout(() => resolve('grace'), 3500));
        const first = await Promise.race([refreshPromise, grace]);
        if (first === 'grace') {
          if (await tryEnterOfflineCached({ bootGraceExpired: true })) {
            clearTimeout(failSafeTimer);
          }
        }
        try {
          const tok = await refreshPromise;
          if (tok) {
            const { user: apiUser } = await apiGetMe();
            if (apiUser) {
              applyPgSessionUser(apiUser, auth.currentUser);
              setLoading(false);
              clearTimeout(failSafeTimer);
            }
          } else if (getLastRefreshOutcome() === 'unauthorized' && offlineCachedRef.current) {
            clearCachedIdentity(true);
            offlineCachedRef.current = false;
            setUser(null);
            setShowLoginModal(false);
            setLoading(false);
          } else if (await tryEnterOfflineCached()) {
            clearTimeout(failSafeTimer);
          }
        } catch {
          // Network/server unreachable: cached local entry if allowed.
          if (await tryEnterOfflineCached()) clearTimeout(failSafeTimer);
        }
      })();
    }

    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      authAnsweredRef.current = true;
      setAuthCheckTimedOut(false);
      console.log('AuthContext: onAuthStateChanged callback entered', { currentUser });
      // Logic settled inside this callback
      try {
        if (isPostgresEngine()) {
          if (currentUser) {
            try {
              const idToken = await withAuthTimeout(currentUser.getIdToken(), 8000);
              const exchanged = await apiExchangeFirebase(idToken);
              applyPgSessionUser(exchanged.user, currentUser);
              setLoading(false);
              clearTimeout(failSafeTimer);
              return;
            } catch (pgErr) {
              console.warn('Firebase->Postgres session exchange notice:', pgErr);
              // [v7.8.4] Exchange unreachable (VPN down): enter on
              // the cached identity instead of standing at login.
              if (await tryEnterOfflineCached({ bootGraceExpired: true })) {
                setLoading(false);
                clearTimeout(failSafeTimer);
                return;
              }
            }
          } else if (getInMemoryAccessToken()) {
            // Preserve active PostgreSQL native session (email/pass or passkey) when Firebase currentUser is null!
            setLoading(false);
            clearTimeout(failSafeTimer);
            return;
          } else if (safeGetItem('ngwe_guest_mode') !== 'true') {
            // [v7.8.1 offline] No Firebase user and no live PG
            // session yet. Do NOT drop to guest scope (that hid the
            // user's local data): try cached offline entry; if it
            // declines (online + rejected session / logged out),
            // user stays null and the login screen shows as before.
            void tryEnterOfflineCached();
            setLoading(false);
            clearTimeout(failSafeTimer);
            return;
          }
        }
        setUser(currentUser);
        setEmailVerifiedState(Boolean(currentUser?.emailVerified));
        // [v6.11.0 S4] Scope localStorage to the current user (or guest).
        // Must run before any safe*Item() read/write in this callback.
        setStorageScope(currentUser ? currentUser.uid : 'guest');
        lastSyncedSignatureRef.current = '';
        const scopedLastSynced = safeGetItem('ngwe_last_synced');
        setLastSyncedAt(scopedLastSynced ? new Date(scopedLastSynced) : null);
        { const ws = safeGetItem('ngwe_active_workspace'); setActiveWorkspaceIdState(ws === 'guest' ? null : ws); }
        // [v7.7.14] Release the loading gate as soon as the user is
        // known: cached profile + local data render immediately and
        // the cloud profile sync below continues in the background,
        // updating the UI when it lands. Before this, content waited
        // on sequential Firestore fetches (10s timeout each) even
        // though everything needed to render was already on device —
        // on a blocked/slow connection that was a spinner, not data.
        setLoading(false);
        clearTimeout(failSafeTimer);
        if (currentUser) {
          console.log('AuthContext: User authenticated');
          setIsGuestSession(false);
          safeRemoveItem('ngwe_guest_mode');
          setShowLoginModal(false);
          
          // No server claim on this fallback path -> not admin.
          const isAdminUser = false;
          setIsAdminState(false);

          // Background asynchronous Cloud profile sync with timeout
          try {
            console.log('AuthContext: Syncing profile...');
            const userDocRef = doc(db, 'users', currentUser.uid);
            let userDoc = await withTimeout(getDoc(userDocRef), 10000).catch(() => null);
            let uData = userDoc && userDoc.exists() ? userDoc.data() : null;

            // Check if profile exists and has premium plan in the (default) database instead (only if db is different)
            if (db !== defaultDb && (!uData || uData.plan !== 'premium')) {
              try {
                const defaultUserDocRef = doc(defaultDb, 'users', currentUser.uid);
                const defaultUserDoc = await withTimeout(getDoc(defaultUserDocRef), 3000).catch(() => null);
                if (defaultUserDoc && defaultUserDoc.exists()) {
                  const defaultData = defaultUserDoc.data();
                  if (defaultData && defaultData.plan === 'premium') {
                    // Automatically consolidate profile to custom database
                    const consolidatedProfile = {
                      userId: currentUser.uid,
                      email: currentUser.email || defaultData.email || '',
                      displayName: currentUser.displayName || defaultData.displayName || 'User',
                      photoURL: currentUser.photoURL || defaultData.photoURL || '',
                      plan: 'premium' as PlanType,
                      premiumExpiresAt: defaultData.premiumExpiresAt || null,
                      premiumActivatedAt: defaultData.premiumActivatedAt || null,
                      premiumMonths: defaultData.premiumMonths || null,
                      premiumCodeUsed: defaultData.premiumCodeUsed || null,
                      createdAt: defaultData.createdAt || new Date().toISOString(),
                      updatedAt: new Date().toISOString(),
                    };
                    await safeSetDoc(userDocRef, consolidatedProfile, { merge: true }).then((ok) => { if (!ok) console.warn('[v7.6.101] profile consolidation write did not land; next sign-in retries'); });
                    // Re-fetch user doc to proceed with consolidated data
                    userDoc = await getDoc(userDocRef).catch(() => null);
                    uData = userDoc && userDoc.exists() ? userDoc.data() : null;
                  }
                }
              } catch (defaultDbErr) {
                console.warn('Failed to query default database for premium plan consolidation:', defaultDbErr);
              }
            }

            if (userDoc && userDoc.exists() && uData) {
              let effectivePlan = (uData.plan as PlanType) || (isAdminUser ? 'premium' : 'free');
              let expAt = uData.premiumExpiresAt;
              let resolvedAccountUuid: string | null = typeof uData.accountUuid === 'string' && uData.accountUuid ? uData.accountUuid : null;
              if (!resolvedAccountUuid) {
                resolvedAccountUuid = generateUuidV4();
                await safeSetDoc(userDocRef, {
                  accountUuid: resolvedAccountUuid,
                  ...(currentUser.email ? { canonicalEmail: canonicalizeEmail(currentUser.email) } : {}),
                  updatedAt: new Date().toISOString(),
                }, { merge: true }).then((ok) => { if (!ok) console.warn('[v7.6.101] profile write did not land; next sign-in re-consolidates'); });
              }
              if (isAdminUser && (!uData.plan || uData.plan === 'free')) {
                effectivePlan = 'premium';
                expAt = new Date(Date.now() + 100 * 365.25 * 24 * 60 * 60 * 1000).toISOString();
                await safeSetDoc(userDocRef, {
                  plan: 'premium',
                  premiumExpiresAt: expAt,
                  premiumActivatedAt: new Date().toISOString(),
                  premiumMonths: 999,
                  updatedAt: new Date().toISOString(),
                }, { merge: true }).then((ok) => { if (!ok) console.warn('[v7.6.101] profile write did not land; next sign-in re-consolidates'); });
                
                // Re-fetch to ensure uData is in sync with database values
                const refetched = await getDoc(userDocRef).catch(() => null);
                if (refetched && refetched.exists()) {
                  uData = refetched.data();
                }
              } else if (effectivePlan === 'premium' && uData.premiumExpiresAt) {
                const expTime = parseExpiryTime(uData.premiumExpiresAt);
                if (expTime !== null && expTime < Date.now()) {
                  effectivePlan = 'free';
                }
              }
              if (uData.accountStatus === 'pending_deletion') {
                if (isDeletionHoldExpired(uData.deletionScheduledFor)) {
                  // [v7.7.2 B-11] Claim erasure ONLY on success. The
                  // purge runs on this sign-in (no server schedule);
                  // a failure must say so honestly, never "erased".
                  try {
                    await purgeAccountRecordsAndAuth(currentUser);
                    setSyncError('90-day deletion grace period expired — account permanently erased.');
                  } catch {
                    await firebaseSignOut(auth).catch(() => {});
                    setSyncError('90-day deletion grace period expired, but permanent erasure could not be completed. Please sign in again to retry, or contact support — your data has NOT been erased yet.');
                  }
                  setLoading(false);
                  return;
                }
                setPendingDeletionInfo({
                  scheduledFor: uData.deletionScheduledFor || new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString(),
                  requestedAt: uData.deletionRequestedAt || null,
                });
              } else {
                setPendingDeletionInfo(null);
              }
              const profile = {
                plan: effectivePlan,
                premiumExpiresAt: expAt || null,
                premiumActivatedAt: uData?.premiumActivatedAt || null,
                premiumMonths: uData?.premiumMonths || null,
                premiumCodeUsed: uData?.premiumCodeUsed || null,
                trialClaimed: !!uData?.trialClaimed,
                trialClaimedAt: uData?.trialClaimedAt || null,
                accountCreatedAt: uData?.createdAt || new Date().toISOString(),
                accountUuid: resolvedAccountUuid,
                accountStatus: uData.accountStatus === 'pending_deletion' ? ('pending_deletion' as const) : ('active' as const),
                deletionRequestedAt: uData?.deletionRequestedAt || null,
                deletionScheduledFor: uData?.deletionScheduledFor || null,
              };
              setUserProfile(profile);
              setCollaborators(Array.isArray(uData?.collaborators) ? uData.collaborators : []);
              // [v7.5.56] Load the viewer's per-wallet scope overrides.
              setSharedWalletScopeOverrides(
                uData?.sharedWalletScopeOverrides && typeof uData.sharedWalletScopeOverrides === 'object'
                  ? uData.sharedWalletScopeOverrides
                  : {}
              );
              safeSetItem('ngwe_user_profile', JSON.stringify(profile));
              safeSetItem('ngwe_plan', effectivePlan);
              if (expAt) {
                safeSetItem('ngwe_premium_expires_at', expAt);
              }
            } else if (userDoc) {
              const isAutoPrem = isAdminUser;
              const expAt = isAutoPrem ? new Date(Date.now() + 100 * 365.25 * 24 * 60 * 60 * 1000).toISOString() : undefined;
              const defaultAccountUuid = generateUuidV4();
              const defaultProfile = {
                plan: (isAutoPrem ? 'premium' : 'free') as PlanType,
                premiumExpiresAt: expAt || null,
                premiumActivatedAt: isAutoPrem ? new Date().toISOString() : null,
                premiumMonths: isAutoPrem ? 999 : null,
                trialClaimed: false,
                accountCreatedAt: new Date().toISOString(),
                accountUuid: defaultAccountUuid,
              };
              setUserProfile(defaultProfile);
              setCollaborators([]);
              setSharedWalletScopeOverrides({});
              safeSetItem('ngwe_user_profile', JSON.stringify(defaultProfile));
              safeSetItem('ngwe_plan', defaultProfile.plan);
              if (expAt) {
                safeSetItem('ngwe_premium_expires_at', expAt);
              }
              await safeSetDoc(userDocRef, {
                userId: currentUser.uid,
                accountUuid: defaultAccountUuid,
                email: currentUser.email || '',
                canonicalEmail: currentUser.email ? canonicalizeEmail(currentUser.email) : '',
                displayName: currentUser.displayName || 'User',
                photoURL: currentUser.photoURL || '',
                plan: defaultProfile.plan,
                premiumExpiresAt: expAt || null,
                premiumActivatedAt: isAutoPrem ? new Date().toISOString() : null,
                premiumMonths: isAutoPrem ? 999 : null,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              }, { merge: true }).then((ok) => { if (!ok) console.warn('[v7.6.101] profile write did not land; next sign-in re-consolidates'); });
            }
          } catch (e) {
            console.warn('Failed to load user profile doc on auth change', e);
          }

          // [phase5] Ensure canonical email registry always reflects current UID + linked providers.
          void syncEmailRegistryForUser(currentUser);
          // [v7.5.56] Owner boot: prune stale collaborators + recompute
          // owned shared wallet balances (fire-and-forget, never blocks).
          void reconcileOwnedSharedWallets();
        } else {
          console.log('AuthContext: No user authenticated');
          setIsAdminState(false);
          setUserProfile(null);
          setCollaborators([]);
          setSharedWalletScopeOverrides({});
          safeRemoveItem('ngwe_user_profile');
          safeRemoveItem('ngwe_plan');
          safeRemoveItem('ngwe_premium_expires_at');
        }
      } catch (err) {
        console.warn('Error during onAuthStateChanged handler execution:', err);
      } finally {
        console.log('AuthContext: Setting loading to false');
        setLoading(false);
        clearTimeout(failSafeTimer);
      }
    });

    // Handle Google redirect auth return
    getRedirectResult(auth)
      .then(async (result) => {
        if (result?.user) {
          const loggedUser = result.user;
          const userDocRef = doc(db, 'users', loggedUser.uid);
          const userSnap = await getDoc(userDocRef);
          if (!userSnap.exists()) {
            await safeSetDoc(userDocRef, {
              userId: loggedUser.uid,
              email: loggedUser.email || '',
              displayName: loggedUser.displayName || 'User',
              photoURL: loggedUser.photoURL || '',
              plan: 'free',
              collaborators: [],
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            });
          }
          setIsGuestSession(false);
          safeRemoveItem('ngwe_guest_mode');
          setShowLoginModal(false);
        }
      })
      .catch((err: any) => {
        // [v7.7.2 B-08] Redirect sign-in errors were swallowed: the
        // user landed back on login with no message and no
        // pending-credential linking. Surface them like the popup path.
        console.warn('Redirect sign-in check notice:', err);
        if (err?.code === 'auth/account-exists-with-different-credential') {
          const cred = GoogleAuthProvider.credentialFromError(err);
          const errEmail = err?.customData?.email;
          if (cred && typeof errEmail === 'string' && errEmail.trim()) {
            pendingOAuthCredentialRef.current = cred;
            pendingOAuthEmailRef.current = canonicalizeEmail(errEmail);
          }
          setSyncError('ဤ Email ဖြင့် အခြားနည်းဖြင့် အကောင့်ရှိပြီးသားပါ — Email/Password ဖြင့် ဝင်လိုက်ပါက Google အကောင့်ကို ချိတ်ဆက်ပေးပါမည်။');
          return;
        }
        const code = String(err?.code || '').toLowerCase();
        if (code.includes('network') || code.includes('fetch-failed')) {
          setSyncError('အင်တာနက် သို့မဟုတ် VPN ချိတ်ဆက်မှု အဆင်မပြေပါသဖြင့် Google Sign-in မရပါ။ VPN/အင်တာနက် စစ်ဆေးပြီး ပြန်လည်ကြိုးစားပါ သို့မဟုတ် Email/Password ဖြင့် ဝင်ရောက်ပါ။');
        } else if (code) {
          setSyncError('Google Sign-in ဝင်ရောက်ရာတွင် အဆင်မပြေပါ။ ပြန်လည်ကြိုးစားပါ သို့မဟုတ် Email/Password / ဧည့်သည်စနစ်ဖြင့် ဝင်ရောက်ပါ။');
        }
      });

    return () => {
      unsubscribe();
    };
  }, []);

  const continueAsGuest = () => {
    // [v7.8.1 offline] Boot no longer forces guest scope before the
    // login screen, so guest entry itself must scope to guest data —
    // never the previous account's local records.
    setStorageScope('guest');
    setIsGuestSession(true);
    safeSetItem('ngwe_guest_mode', 'true');
    setShowLoginModal(false);
  };

  const applyLoginPersistence = async (rememberMe?: boolean): Promise<boolean> => {
    const remember = rememberMe ?? readSavedLoginPreference().rememberMe;
    await withAuthTimeout(
      setPersistence(
        auth,
        remember ? browserLocalPersistence : browserSessionPersistence,
      ),
      AUTH_PERSISTENCE_TIMEOUT_MS,
    ).catch(() => {});
    return remember;
  };

  const loginWithGoogle = async (options?: { rememberMe?: boolean }) => {
    try {
      setSyncError(null);
      setIsSyncing(true);
      const remember = await applyLoginPersistence(options?.rememberMe);
      
      let loggedUser: User | null = null;
      try {
        const result = await signInWithPopup(auth, googleProvider);
        loggedUser = result.user;
      } catch (popupErr: any) {
        const popupCode = String(popupErr?.code || '');
        const isStandalonePwa =
          typeof window !== 'undefined' &&
          ((window.navigator as any).standalone === true ||
            (typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches));
        if (
          popupCode === 'auth/popup-blocked' ||
          popupCode === 'auth/operation-not-supported-in-this-environment' ||
          (isStandalonePwa && popupCode === 'auth/cancelled-popup-request')
        ) {
          await signInWithRedirect(auth, googleProvider);
          return;
        }
        console.warn('Google Popup sign-in notice:', popupErr);
        throw popupErr;
      }

      // Ensure user state and modal close immediately on popup success
      if (loggedUser) {
        writeSavedLoginPreference({
          rememberMe: remember,
          email: loggedUser.email || undefined,
          lastMethod: 'google',
        });
        setIsGuestSession(false);
        safeRemoveItem('ngwe_guest_mode');
        setShowLoginModal(false);
        setUser(loggedUser);
        setEmailVerifiedState(Boolean(loggedUser?.emailVerified));

        // [phase3.1] Ensure user doc & admin bootstrap truly run in the
        // background so Firestore latency never leaves LoginScreen spinning.
        void (async () => {
          try {
            const userDocRef = doc(db, 'users', loggedUser.uid);
            const userSnap = await getDoc(userDocRef);
            if (!userSnap.exists()) {
              await safeSetDoc(userDocRef, {
                userId: loggedUser.uid,
                accountUuid: generateUuidV4(),
                email: loggedUser.email || '',
                canonicalEmail: loggedUser.email ? canonicalizeEmail(loggedUser.email) : '',
                displayName: loggedUser.displayName || 'User',
                photoURL: loggedUser.photoURL || '',
                plan: 'free',
                collaborators: [],
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              });
            }
            await syncEmailRegistryForUser(loggedUser);

          } catch (docErr) {
            console.warn('User document initialization background notice:', docErr);
          }
        })();
      }
    } catch (error: any) {
      if (error?.code === 'auth/account-exists-with-different-credential') {
        const cred = GoogleAuthProvider.credentialFromError(error);
        const errEmail = error?.customData?.email;
        if (cred && typeof errEmail === 'string' && errEmail.trim()) {
          pendingOAuthCredentialRef.current = cred;
          pendingOAuthEmailRef.current = canonicalizeEmail(errEmail);
        }
      }
      const errCode = String(error?.code || error?.message || error || '').toLowerCase();
      console.warn('Google Sign-in status:', error);
      
      if (
        errCode.includes('popup-closed-by-user') ||
        errCode.includes('cancelled-popup-request') ||
        errCode.includes('popup-blocked')
      ) {
        setSyncError('Google Sign-in Popup ပိတ်သွားပါသဖြင့် မအောင်မြင်ပါ။ ပြန်လည် ကြိုးစားပါ သို့မဟုတ် Email/Password ဖြင့် ဝင်ရောက်ပါ။');
      } else if (errCode.includes('network') || errCode.includes('fetch-failed')) {
        setSyncError('အင်တာနက် သို့မဟုတ် VPN ချိတ်ဆက်မှု အဆင်မပြေပါသဖြင့် Google Sign-in မရပါ။ VPN/အင်တာနက် စစ်ဆေးပြီး ပြန်လည်ကြိုးစားပါ သို့မဟုတ် Email/Password ဖြင့် ဝင်ရောက်ပါ။');
      } else if (errCode.includes('unauthorized-domain')) {
        setSyncError(`Google Auth ခွင့်မပြုထားသော Domain (Domain: ${window.location.hostname}) ဖြစ်နေပါသည်။ Firebase Console -> Authentication -> Settings -> Authorized Domains တွင် '${window.location.hostname}' ကို Add Domain ပြုလုပ်ပေးပါ။ သို့မဟုတ် Email/Password ဖြင့် Sign In ဝင်ရောက်နိုင်ပါသည်။`);
      } else {
        setSyncError('Google Sign-in ဝင်ရောက်ရာတွင် အဆင်မပြေပါ။ Browser တွင် Pop-up ခွင့်ပြုထားခြင်း ရှိမရှိ စစ်ဆေးပါ သို့မဟုတ် Email/Password / ဧည့်သည်စနစ်ဖြင့် ဝင်ရောက်ပါ။');
      }
      throw error;
    } finally {
      setIsSyncing(false);
    }
  };

  const loginWithEmail = async (email: string, pass: string, options?: { rememberMe?: boolean }) => {
    try {
      setSyncError(null);
      setIsSyncing(true);
      const remember = await applyLoginPersistence(options?.rememberMe);
      if (isPostgresEngine()) {
        try {
          const res = await withAuthTimeout(apiNativeLogin(email.trim(), pass));
          writeSavedLoginPreference({
            rememberMe: remember,
            email: res.user.email || email.trim(),
            lastMethod: 'email',
          });
          applyPgSessionUser(res.user);
          return;
        } catch (pgErr: any) {
          // Fallback to Firebase for accounts not yet carrying a PG Argon2id password
          if (pgErr?.status !== 401) throw pgErr;
        }
      }
      const result = await withAuthTimeout(signInWithEmailAndPassword(auth, email.trim(), pass));
      const loggedUser = result.user;
      if (loggedUser) {
        if (isPostgresEngine()) {
          const idTok = await loggedUser.getIdToken();
          const ex = await apiExchangeFirebase(idTok);
          applyPgSessionUser(ex.user, loggedUser);
        }
        writeSavedLoginPreference({
          rememberMe: remember,
          email: loggedUser.email || email.trim(),
          lastMethod: 'email',
        });
        if (
          pendingOAuthCredentialRef.current &&
          pendingOAuthEmailRef.current &&
          loggedUser.email &&
          canonicalizeEmail(loggedUser.email) === pendingOAuthEmailRef.current
        ) {
          try {
            await linkWithCredential(loggedUser, pendingOAuthCredentialRef.current);
          } catch (linkErr) {
            console.warn('Auto-link pending credential after email login failed:', linkErr);
          } finally {
            pendingOAuthCredentialRef.current = null;
            pendingOAuthEmailRef.current = null;
          }
        }
        setIsGuestSession(false);
        safeRemoveItem('ngwe_guest_mode');
        setShowLoginModal(false);
        setUser(loggedUser);
        setEmailVerifiedState(Boolean(loggedUser?.emailVerified));

        // [phase3.1] Run Firestore user/admin bootstrap in the background so
        // email sign-in closes LoginScreen immediately once Auth resolves.
        void (async () => {
          try {
            const userDocRef = doc(db, 'users', loggedUser.uid);
            const userSnap = await getDoc(userDocRef);
            if (!userSnap.exists()) {
              await safeSetDoc(userDocRef, {
                userId: loggedUser.uid,
                accountUuid: generateUuidV4(),
                email: loggedUser.email || '',
                canonicalEmail: loggedUser.email ? canonicalizeEmail(loggedUser.email) : '',
                displayName: loggedUser.displayName || email.split('@')[0] || 'User',
                photoURL: '',
                plan: 'free',
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              });
            }
            await syncEmailRegistryForUser(loggedUser);

          } catch (bgErr) {
            console.warn('Background user profile check after email login:', bgErr);
          }
        })();
      }
    } catch (error: any) {
      console.error('Email login failed:', error);
      setSyncError(error?.message || 'Email login failed');
      throw error;
    } finally {
      setIsSyncing(false);
    }
  };

  const signupWithEmail = async (email: string, pass: string, displayName: string, options?: { rememberMe?: boolean }) => {
    try {
      setSyncError(null);
      setIsSyncing(true);
      const remember = await applyLoginPersistence(options?.rememberMe);
      if (isPostgresEngine()) {
        try {
          const reg = await withAuthTimeout(apiNativeRegister(email.trim(), pass, displayName.trim()));
          writeSavedLoginPreference({
            rememberMe: remember,
            email: email.trim(),
            lastMethod: 'email',
          });
          applyPgSessionUser(reg.user);
          return;
        } catch (pgErr: any) {
          if (pgErr?.code === 'EMAIL_ALREADY_EXISTS' || pgErr?.status === 409) {
            const err: any = new Error('Email already in use');
            err.code = 'auth/email-already-in-use';
            throw err;
          }
          throw pgErr;
        }
      }
      const canonical = canonicalizeEmail(email);
      const existingRegistry = await withAuthTimeout(lookupEmailRegistry(canonical));
      if (existingRegistry) {
        if (existingRegistry.providers.includes('google.com') && !existingRegistry.providers.includes('password')) {
          const err: any = new Error('An account already exists via Google');
          err.code = 'auth/account-exists-with-google-unlinked';
          err.canonicalEmail = canonical;
          throw err;
        }
        const err: any = new Error('Email already in use');
        err.code = 'auth/email-already-in-use';
        throw err;
      }
      const result = await withAuthTimeout(createUserWithEmailAndPassword(auth, email.trim(), pass));
      const loggedUser = result.user;
      if (loggedUser) {
        writeSavedLoginPreference({
          rememberMe: remember,
          email: email.trim(),
          lastMethod: 'email',
        });
        if (displayName.trim()) {
          await updateProfile(loggedUser, { displayName: displayName.trim() });
        }
        // [phase2] Trigger Firebase email verification on email/password signup.
        await sendEmailVerification(loggedUser).catch((verifyErr) => {
          console.warn('Initial verification email failed:', verifyErr);
        });
        setEmailVerifiedState(Boolean(loggedUser.emailVerified));
        const userDocRef = doc(db, 'users', loggedUser.uid);
        await safeSetDoc(userDocRef, {
          userId: loggedUser.uid,
          accountUuid: generateUuidV4(),
          email: loggedUser.email || '',
          canonicalEmail: canonical,
          displayName: displayName.trim() || email.split('@')[0] || 'User',
          photoURL: '',
          plan: 'free',
          collaborators: [],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        });
        await syncEmailRegistryForUser(loggedUser);

        writeSavedLoginPreference({
          rememberMe: remember,
          email: email.trim(),
          lastMethod: 'email',
        });
        setIsGuestSession(false);
        safeRemoveItem('ngwe_guest_mode');
        setShowLoginModal(false);
      }
    } catch (error: any) {
      console.error('Sign up failed:', error);
      setSyncError(error?.message || 'Sign up failed');
      throw error;
    } finally {
      setIsSyncing(false);
    }
  };

  // [v7.5.60 G-M1] Forgot password — sends a Firebase reset email to
  // the address. Throws the Firebase error so the caller can map it
  // to a friendly message (authErrorMapper).
  const loginWithPasskey = async (options?: {
    useBrowserAutofill?: boolean;
    rememberMe?: boolean;
  }): Promise<{ success: boolean; error?: string }> => {
    try {
      setSyncError(null);
      if (!options?.useBrowserAutofill) {
        setIsSyncing(true);
      }
      const authRes = await authenticateWithPasskey({
        useBrowserAutofill: options?.useBrowserAutofill,
        purpose: 'login',
      });
      if (isPostgresEngine() && authRes.verified && authRes.accessToken) {
        setIsSyncing(true);
        await applyLoginPersistence(options?.rememberMe);
        setInMemoryAccessToken(authRes.accessToken);
        const { user: apiUser } = await apiGetMe();
        writeSavedLoginPreference({
          rememberMe: options?.rememberMe !== false,
          email: apiUser.email || authRes.email || undefined,
          lastMethod: 'passkey',
          hasPasskey: true,
        });
        applyPgSessionUser(apiUser);
        return { success: true };
      }
      if (!authRes.verified || !authRes.customToken) {
        return { success: false, error: 'PASSKEY_VERIFY_FAILED' };
      }
      setIsSyncing(true);
      const remember = await applyLoginPersistence(options?.rememberMe);
      const cred = await withAuthTimeout(signInWithCustomToken(auth, authRes.customToken));
      const loggedUser = cred.user;
      if (loggedUser) {
        writeSavedLoginPreference({
          rememberMe: remember,
          email: loggedUser.email || undefined,
          lastMethod: 'passkey',
          hasPasskey: true,
        });
        setIsGuestSession(false);
        safeRemoveItem('ngwe_guest_mode');
        setShowLoginModal(false);
        setUser(loggedUser);
        setEmailVerifiedState(Boolean(loggedUser.emailVerified));
      }
      return { success: true };
    } catch (err: any) {
      const code = normalizePasskeyClientErrorCode(err);
      if (isPasskeyCancellationError(code)) {
        return { success: false, error: code };
      }
      console.warn('Passkey login error:', err);
      return { success: false, error: code || err?.message || 'PASSKEY_LOGIN_FAILED' };
    } finally {
      setIsSyncing(false);
    }
  };

  const resetPassword = async (email: string) => {
    try {
      await withAuthTimeout(sendPasswordResetEmail(auth, email.trim()));
    } catch (error: any) {
      console.error('Password reset failed:', error);
      throw error;
    }
  };

  // [v7.6.53] Set an email/password on the EXISTING signed-in account
  // (for Google users). linkWithCredential attaches the credential to
  // the SAME user/UID — no new account, no data migration, and Google
  // sign-in keeps working afterwards. Guards: not signed in, no email
  // on the account, password provider already linked. Firebase demands
  // a recent login for linking: on requires-recent-login the Google
  // user is re-authenticated with a popup and the link is retried
  // ONCE. The password floor (min 6) is the SAME rule as signup
  // validation (validateEmailAuthInput, sign-up mode) — enforced here
  // as well as in the form, so the rule cannot drift apart.
  const setAccountPassword = async (
    password: string
  ): Promise<{ success: boolean; error?: string }> => {
    if (usePgCloud()) {
      try {
        await apiSetPassword(password);
        const { user: refreshed } = await apiGetMe();
        applyPgSessionUser(refreshed, auth.currentUser);
        return { success: true };
      } catch (err: any) {
        return { success: false, error: err?.code || err?.message || 'FAILED' };
      }
    }
    const cu = auth.currentUser;
    if (!cu) return { success: false, error: 'NOT_LOGGED_IN' };
    const email = (cu.email || '').trim();
    if (!email) return { success: false, error: 'NO_EMAIL' };
    const providerIds = (cu.providerData || []).map((p) => p.providerId);
    if (providerIds.includes('password')) {
      return { success: false, error: 'ALREADY_HAS_PASSWORD' };
    }
    if (!password || password.length < 6) {
      return { success: false, error: 'WEAK_PASSWORD' };
    }
    const credential = EmailAuthProvider.credential(email, password);
    const attemptLink = () => linkWithCredential(cu, credential);
    try {
      await attemptLink();
    } catch (err: any) {
      const key = mapSetPasswordError(err);
      if (key !== 'REQUIRES_RECENT_LOGIN') {
        console.error('Set account password failed:', err);
        return { success: false, error: key };
      }
      // Recent login required: re-authenticate with Google, then retry
      // the link once. A closed popup is reported as cancelled, not as
      // a generic failure — the password was never set in that case.
      try {
        await reauthenticateWithPopup(cu, new GoogleAuthProvider());
      } catch (reauthErr: any) {
        const reauthKey = mapSetPasswordError(reauthErr);
        if (reauthKey === 'REAUTH_CANCELLED') {
          return { success: false, error: 'REAUTH_CANCELLED' };
        }
        return { success: false, error: 'REQUIRES_RECENT_LOGIN' };
      }
      try {
        await attemptLink();
      } catch (err2: any) {
        console.error('Set account password failed after re-auth:', err2);
        return { success: false, error: mapSetPasswordError(err2) };
      }
    }
    // Refresh the context user so providerData (now including
    // 'password') reaches the UI at once; the auth-state listener
    // fires as well, so this is a belt-and-suspenders refresh.
    setUser(auth.currentUser);
    void syncEmailRegistryForUser(auth.currentUser);
    return { success: true };
  };

  const logout = async () => {
    // [v7.8.1 offline] Explicit logout must never resurrect offline.
    clearCachedIdentity(true);
    offlineCachedRef.current = false;
    try {
      setIsSyncing(true);
      if (isPostgresEngine()) {
        await apiLogout().catch(() => {});
        setInMemoryAccessToken(null);
      }
      await firebaseSignOut(auth);
      setUser(null);
      setEmailVerifiedState(false);
      setUserProfile(null);
      setCollaborators([]);
      setSharedWalletScopeOverrides({});
      setInvitedWorkspaces([]);
      setActiveWorkspaceId(null);
      setLastSyncedAt(null);
      lastSyncedSignatureRef.current = '';
      setIsGuestSession(false);
      safeRemoveItem('ngwe_guest_mode');
      safeRemoveItem('ngwe_user_profile');
      safeRemoveItem('ngwe_plan');
      safeRemoveItem('ngwe_premium_expires_at');
      if (!readSavedLoginPreference().rememberMe) {
        clearSavedLoginPreference(false);
      }
    } catch (error) {
      console.error('Logout error:', error);
    } finally {
      setIsSyncing(false);
    }
  };

  // Remote sign-out: another device revoked this session. Clear local state
  // and sign out of Firebase too, so boot-time exchange cannot silently
  // resurrect the session. App.tsx shows the notice toast on the same event.
  const sessionRevokedHandlingRef = useRef(false);
  useEffect(() => {
    const onSessionRevoked = () => {
      if (sessionRevokedHandlingRef.current) return;
      sessionRevokedHandlingRef.current = true;
      void logout().finally(() => {
        sessionRevokedHandlingRef.current = false;
      });
    };
    window.addEventListener('ngwe:session-revoked', onSessionRevoked);
    return () => window.removeEventListener('ngwe:session-revoked', onSessionRevoked);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // [v7.8.1 offline] Connection returned while running on the cached
  // identity: re-establish the real session so queued writes sync.
  // If the server now rejects the session (expired/revoked while
  // offline), forget the cached identity and return to login — local
  // data and the queue stay on device untouched.
  useEffect(() => {
    const onOnline = () => {
      if (!offlineCachedRef.current || getInMemoryAccessToken()) return;
      void (async () => {
        const tok = await refreshAccessTokenSingleFlight().catch(() => null);
        if (tok) {
          try {
            const { user: apiUser } = await apiGetMe();
            if (apiUser) {
              applyPgSessionUser(apiUser, auth.currentUser);
              if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('ngwe:pg-sync-request'));
              }
              return;
            }
          } catch { /* stay cached; next online/boot retries */ }
        } else if (getLastRefreshOutcome() === 'unauthorized') {
          clearCachedIdentity(true);
          offlineCachedRef.current = false;
          setUser(null);
          setShowLoginModal(false);
        }
      })();
    };
    window.addEventListener('online', onOnline);
    // [v7.8.4] VPN coming back fires no 'online' event (the device
    // was online all along), so also retry on a timer while running
    // on the cached identity; sync resumes by itself.
    const retryTimer = setInterval(onOnline, 30000);
    return () => {
      window.removeEventListener('online', onOnline);
      clearInterval(retryTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // [phase1-fix] Re-authenticate the ALREADY signed-in user for Forgot-PIN recovery.
  const removeCollaborator = async (emailToRemove: string): Promise<boolean> => {
    if (!auth.currentUser) return false;
    try {
      const userRef = doc(db, 'users', auth.currentUser.uid);
      const userSnap = await getDoc(userRef);
      if (userSnap.exists()) {
        const data = userSnap.data();
        const currentCollaborators: string[] = Array.isArray(data.collaborators) ? data.collaborators : [];
        const updated = currentCollaborators.filter(
          (c) => c.toLowerCase() !== emailToRemove.toLowerCase()
        );
        await safeSetDoc(userRef, { collaborators: updated }, { merge: true });
        setCollaborators(updated);
        return true;
      }
      return false;
    } catch (err) {
      console.error('Failed to remove collaborator', err);
      return false;
    }
  };

  const reauthenticateCurrentUser = async (
    password?: string
  ): Promise<{ success: boolean; error?: string }> => {
    const cu = auth.currentUser;
    if (!cu) return { success: false, error: 'NOT_LOGGED_IN' };
    try {
      const providerIds = (cu.providerData || []).map((p) => p.providerId);
      if (providerIds.includes('password')) {
        if (!password) return { success: false, error: 'PASSWORD_REQUIRED' };
        const cred = EmailAuthProvider.credential(cu.email || '', password);
        await reauthenticateWithCredential(cu, cred);
      } else {
        await reauthenticateWithPopup(cu, googleProvider);
      }
      return { success: true };
    } catch (err: any) {
      const code = String(err?.code || err?.message || '');
      if (code.includes('wrong-password') || code.includes('invalid-credential') || code.includes('invalid-password')) {
        return { success: false, error: 'WRONG_PASSWORD' };
      }
      if (code.includes('popup-closed-by-user') || code.includes('cancelled-popup-request')) {
        return { success: false, error: 'REAUTH_CANCELLED' };
      }
      if (code.includes('network-request-failed') || code.includes('network')) {
        return { success: false, error: 'NETWORK_ERROR' };
      }
      return { success: false, error: err?.code || err?.message || 'FAILED' };
    }
  };

  const resendVerificationEmail = async (): Promise<{ success: boolean; error?: string }> => {
    const cu = auth.currentUser;
    if (!cu) return { success: false, error: 'NOT_LOGGED_IN' };
    try {
      await sendEmailVerification(cu);
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.code || err?.message || 'SEND_FAILED' };
    }
  };

  const reloadCurrentUser = async (): Promise<boolean> => {
    const cu = auth.currentUser;
    if (!cu) return false;
    try {
      await reload(cu);
      const verified = Boolean(auth.currentUser?.emailVerified);
      setEmailVerifiedState(verified);
      setUser(auth.currentUser);
      return verified;
    } catch {
      return Boolean(auth.currentUser?.emailVerified);
    }
  };

  // Upload local data to Firestore
  const syncDataToCloud = async (
    transactions: Transaction[],
    debts: Debt[],
    wallets: Wallet[],
    categories: Category[],
    budgets: Budget[],
    plan: PlanType,
    overrideWorkspaceId?: string,
    shops?: ShopContact[],
    vehicles?: Vehicle[],
    fuelLogs?: FuelLog[],
    maintenanceLogs?: VehicleMaintenance[],
    tireLogs?: TirePressureLog[],
    forceSync?: boolean,
    cloudTxIds?: Set<string>
  ): Promise<boolean> => {
    if (usePgCloud() && user?.uid) {
      try {
        setIsSyncing(true);
        const ok = await pgSyncFullSnapshot(overrideWorkspaceId || user.uid, {
          transactions, debts, wallets, categories, budgets, shops, vehicles, fuelLogs, maintenanceLogs, tireLogs,
        });
        if (ok) {
          const now = new Date();
          setLastSyncedAt(now);
          safeSetItem('ngwe_last_synced', now.toISOString());
        }
        return ok;
      } finally {
        setIsSyncing(false);
      }
    }
    if (!auth.currentUser) return false;
    if (isSyncing && !forceSync) return false;
    const uid = auth.currentUser.uid;
    const targetUid = overrideWorkspaceId || currentWorkspaceId || uid;

    // [v7.6.60] F4: learn the server's tombstones FIRST — a device
    // that was offline when a delete landed elsewhere must not
    // re-push its stale copy through the batch below. Bounded and
    // failure-tolerant: the fetches fall back to the local cache
    // internally, and a timeout never blocks the sync (the push
    // filters below still consult the pending/dead-letter/marker
    // legs of isDeleteBlocked).
    try {
      await withTimeout(
        Promise.all([fetchTombstoneTxIds(targetUid), fetchEntityTombstones(targetUid)]),
        5000
      );
    } catch {
      // Local tombstone cache stands.
    }

    // [v6.10.0 S3] Content-aware signature. Full per-entity hash replaces
    // the old count+sum+firstId heuristic, which silently missed note/
    // category/date/walletId edits and offsetting amount changes.
    const currentSig = computeSyncSignature(
      computeContentFingerprint(transactions),
      computeContentFingerprint(debts),
      computeContentFingerprint(wallets),
      computeContentFingerprint(categories),
      computeContentFingerprint(budgets, (b) => b.categoryId),
      computeContentFingerprint(shops),
      computeContentFingerprint(vehicles),
      computeContentFingerprint(fuelLogs),
      computeContentFingerprint(maintenanceLogs),
      computeContentFingerprint(tireLogs)
    );

    if (lastSyncedSignatureRef.current === currentSig && !forceSync) {
      console.log('[syncDataToCloud] Local data signature is identical. Skipping redundant cloud write batch.');
      return true;
    }

    try {
      setIsSyncing(true);
      setSyncError(null);

      // Build list of all document write operations
      const operations: { ref: any; data: any }[] = [];

      // 1. User Doc
      if (targetUid === uid) {
        operations.push({
          ref: doc(db, 'users', uid),
          data: {
            userId: uid,
            email: auth.currentUser.email || '',
            displayName: auth.currentUser.displayName || '',
            photoURL: auth.currentUser.photoURL || '',
            updatedAt: new Date().toISOString(),
          },
        });
      }

      // 2. Transactions — STRICT queue-only push.
      //
      // ⚠️ CRITICAL: NEVER auto-push a local tx just because it's missing from
      // cloudTxIds. That path resurrects transactions that were deleted on
      // another device, causing an infinite delete/push loop (counts never match).
      //
      // The syncQueue is the single source of truth for pending changes.
      // New/edited txs are enqueued by the caller; deleted txs are handled by
      // their own 'delete' queue operation. Anything else is either already
      // synced or was deleted by another device — leave it alone.
      // [v7.6.52] DELETE WINS on every branch: a tx with a pending
      // delete, a dead-lettered delete, a tombstone, or a local
      // deletion marker is NEVER batch-pushed — not even on a forced
      // full sync. The old forceSync branch pushed ALL local txs and
      // resurrected deletes made on other devices.
      const txsToPush = transactions.filter(
        (tx) =>
          tx &&
          tx.id &&
          !syncQueue.isDeleteBlocked('transactions', tx.id) &&
          ((cloudTxIds && !forceSync)
            ? syncQueue.isEntityPending('transactions', tx.id)
            : true)
      );

      console.log(`[syncDataToCloud] Total local: ${transactions.length}, Queue-pending to push: ${txsToPush.length}`);

      for (const tx of txsToPush) {
        operations.push({
          ref: doc(db, 'users', targetUid, 'transactions', tx.id),
          data: { ...tx, userId: targetUid },
        });
      }

      // Shared wallet operations (kept in a separate list to prevent cross-collection rollback)
      const sharedOperations: { ref: any; data: any }[] = [];
      const sharedWalletsList = wallets.filter((w) => w.isSharedFromOther || (w.sharedWith && w.sharedWith.length > 0));
      for (const sw of sharedWalletsList) {
        const sharedDocId = getSharedWalletDocId(sw, uid);
        const txsForSw = transactions.filter((t) => isWalletMatch(sw, t.walletId));
        for (const tx of txsForSw) {
          // [v7.6.52] DELETE WINS: skip txs deleted anywhere — a
          // personal delete task/marker/tombstone, or a shared-copy
          // delete task for this shared doc.
          if (syncQueue.isDeleteBlocked('transactions', tx.id)) continue;
          if (syncQueue.isEntityPendingDelete('sharedWallets', `${sharedDocId}/transactions/${tx.id}`)) continue;
          // [v7.5.56] Write the SHARED DOC ID as walletId: the rules
          // require request.resource.data.walletId == path walletId, so
          // the raw local walletId was always denied.
          sharedOperations.push({
            ref: doc(db, 'sharedWallets', sharedDocId, 'transactions', tx.id),
            data: { ...tx, walletId: sharedDocId },
          });
        }
      }

      // 3. Debts (Upsert)
      for (const debt of debts) {
        if (syncQueue.isDeleteBlocked('debts', debt.id)) continue;
        operations.push({
          ref: doc(db, 'users', targetUid, 'debts', debt.id),
          data: { ...debt, userId: targetUid },
        });
      }

      // 4. Wallets (Upsert only OWN wallets)
      const ownWallets = wallets.filter((w) => !w.isSharedFromOther && !w.id.startsWith('shared_'));
      for (const wallet of ownWallets) {
        if (syncQueue.isDeleteBlocked('wallets', wallet.id)) continue;
        operations.push({
          ref: doc(db, 'users', targetUid, 'wallets', wallet.id),
          data: { ...wallet, userId: targetUid },
        });

        // Sync shared wallet document to top-level sharedWallets collection ONLY if current user is owner
        if (wallet.sharedWith && wallet.sharedWith.length > 0) {
          const sharedDocId = getSharedWalletDocId(wallet, uid);
          const rawSharedWith = wallet.sharedWith || [];
          const normalizedSet = new Set<string>();
          rawSharedWith.forEach((e) => {
            const trimmed = e.trim();
            if (trimmed && trimmed.includes('@')) {
              normalizedSet.add(trimmed.toLowerCase());
              normalizedSet.add(trimmed);
            }
          });
          const normalizedSharedWith = Array.from(normalizedSet);

          if (normalizedSharedWith.length > 0) {
            sharedOperations.push({
              ref: doc(db, 'sharedWallets', sharedDocId),
              data: {
                id: wallet.originalId || wallet.id,
                ownerUid: uid,
                ownerEmail: (auth.currentUser?.email || '').trim().toLowerCase(),
                ownerName: auth.currentUser?.displayName || 'Owner',
                name: wallet.name,
                nameEn: wallet.nameEn || wallet.name,
                type: 'mobile',
                balance: Number(wallet.balance) || 0,
                includeInTotals: wallet.includeInTotals !== false,
                color: wallet.color || '#B25EE3',
                icon: wallet.icon || 'Wallet',
                currency: wallet.currency || 'MMK',
                exchangeRate: wallet.exchangeRate || 1,
                sharedWith: normalizedSharedWith,
                collaboratorPermissions: wallet.collaboratorPermissions || {},
                // [v7.6.31] Explicit, even when []: merge:true +
                // omission would resurrect a cleared denylist.
                hiddenCategoryIds: [...(wallet.hiddenCategoryIds || [])],
                updatedAt: new Date().toISOString(),
                ...(wallet.initialBalance !== undefined ? { initialBalance: Number(wallet.initialBalance) } : {}),
                ...(wallet.accountNumber ? { accountNumber: wallet.accountNumber.trim() } : {}),
              },
            });
          }
        }
      }

      // 5. Categories (Upsert)
      if (categories && categories.length > 0) {
        for (const cat of categories) {
          if (getDeletedCategoryIds().has(cat.id) || syncQueue.isDeleteBlocked('categories', cat.id)) continue; // [v7.6.101 A-D6]
          operations.push({
            ref: doc(db, 'users', targetUid, 'categories', cat.id),
            data: { ...cat, userId: targetUid },
          });
        }
      }

      // 6. Budgets (Upsert)
      for (const budget of budgets) {
        if (getDeletedBudgetIds().has(budget.categoryId) || syncQueue.isDeleteBlocked('budgets', budget.categoryId)) continue; // [v7.6.101 A-D6]
        operations.push({
          ref: doc(db, 'users', targetUid, 'budgets', budget.categoryId),
          data: { ...budget, userId: targetUid },
        });
      }

      // 7. Shops (Upsert)
      if (shops && shops.length > 0) {
        for (const shop of shops) {
          if (syncQueue.isDeleteBlocked('shops', shop.id)) continue;
          operations.push({
            ref: doc(db, 'users', targetUid, 'shops', shop.id),
            data: { ...shop, userId: targetUid },
          });
        }
      }

      // 8. Vehicles (Upsert)
      if (vehicles && vehicles.length > 0) {
        for (const veh of vehicles) {
          if (syncQueue.isDeleteBlocked('vehicles', veh.id)) continue;
          operations.push({
            ref: doc(db, 'users', targetUid, 'vehicles', veh.id),
            data: { ...veh, userId: targetUid },
          });
        }
      }

      // 9. Fuel Logs (Upsert)
      if (fuelLogs && fuelLogs.length > 0) {
        for (const fl of fuelLogs) {
          if (syncQueue.isDeleteBlocked('fuelLogs', fl.id)) continue;
          operations.push({
            ref: doc(db, 'users', targetUid, 'fuelLogs', fl.id),
            data: { ...fl, userId: targetUid },
          });
        }
      }

      // 10. Vehicle Maintenance (Upsert)
      if (maintenanceLogs && maintenanceLogs.length > 0) {
        for (const ml of maintenanceLogs) {
          if (syncQueue.isDeleteBlocked('vehicleMaintenance', ml.id)) continue;
          operations.push({
            ref: doc(db, 'users', targetUid, 'vehicleMaintenance', ml.id),
            data: { ...ml, userId: targetUid },
          });
        }
      }

      // 11. Tire Pressure Logs (Upsert)
      if (tireLogs && tireLogs.length > 0) {
        for (const tl of tireLogs) {
          if (syncQueue.isDeleteBlocked('tirePressureLogs', tl.id)) continue;
          operations.push({
            ref: doc(db, 'users', targetUid, 'tirePressureLogs', tl.id),
            data: { ...tl, userId: targetUid },
          });
        }
      }

      // [v7.6.60] F3/F4: derive durable backup descriptors for
      // everything this call pushes (from the doc paths, so the
      // push loops above stay untouched), and the in-flight
      // delete-block re-check used before every chunk commit: a
      // delete enqueued while the batch was being built must not
      // be pushed by a stale chunk.
      const toBackupOp = (op: { ref: any; data: any }) => {
        const parts = String(op.ref?.path || '').split('/');
        if (parts.length === 4 && parts[0] === 'users') {
          return {
            entityType: parts[2] as any,
            entityId: parts[3],
            operation: 'upsert' as const,
            targetUid: parts[1],
            data: op.data,
          };
        }
        if (parts[0] === 'sharedWallets' && parts.length >= 2) {
          return {
            entityType: 'sharedWallets' as any,
            entityId: parts.slice(1).join('/'),
            operation: 'upsert' as const,
            targetUid: uid,
            data: op.data,
          };
        }
        return null;
      };
      const backupOps = [...operations, ...sharedOperations]
        .map(toBackupOp)
        .filter((o): o is NonNullable<typeof o> => o !== null);
      const isPersonalOpDeleteBlocked = (op: { ref: any }) => {
        const parts = String(op.ref?.path || '').split('/');
        if (parts.length === 4 && parts[0] === 'users') {
          return syncQueue.isDeleteBlocked(parts[2] as any, parts[3]);
        }
        return false;
      };
      const isSharedOpDeleteBlocked = (op: { ref: any; data: any }) => {
        const parts = String(op.ref?.path || '').split('/');
        if (parts[0] === 'sharedWallets' && parts.length === 4 && parts[2] === 'transactions') {
          return (
            syncQueue.isDeleteBlocked('transactions', parts[3]) ||
            syncQueue.isEntityPendingDelete('sharedWallets', parts.slice(1).join('/'))
          );
        }
        return false;
      };

      // Execute in chunks with resilient per-document fallback
      const CHUNK_SIZE = 200;
      for (let i = 0; i < operations.length; i += CHUNK_SIZE) {
        const chunk = operations
          .slice(i, i + CHUNK_SIZE)
          .filter((op) => !isPersonalOpDeleteBlocked(op));
        if (chunk.length === 0) continue;
        try {
          const currentBatch = writeBatch(db);
          for (const op of chunk) {
            currentBatch.set(op.ref, cleanForFirestore(op.data), { merge: true });
          }
          await withTimeout(currentBatch.commit(), 20000, 'Cloud အကောင့် တိုကင် ပြန်လည်ရယူ၍ မရပါ။ ပြောင်းလဲမှုကို စက်ထဲတွင် သိမ်းထားပြီး ချိတ်ဆက်မှု ပြန်ရလျှင် ပို့ပေးပါမည်');
        } catch (batchErr) {
          console.warn('Batch write encountered error, falling back to granular per-document sync & retry queue:', batchErr);
          // Fallback to per-document execution so partial successes are preserved and errors isolated
          const results = await Promise.allSettled(
            chunk.map(async (op) => {
              // [v7.6.52] Bounded: an unbounded setDoc can hang
              // forever on iOS WebKit and stall the whole sync.
              await withTimeout(setDoc(op.ref, cleanForFirestore(op.data), { merge: true }), 8000);
              return op.ref.path;
            })
          );

          // Any failed operation gets enqueued to syncQueue for background retry with exponential backoff
          for (let k = 0; k < results.length; k++) {
            const res = results[k];
            if (res.status === 'rejected') {
              const op = chunk[k];
              const parts = op.ref.path.split('/');
              if (parts.length === 4 && parts[0] === 'users') {
                const [, tUid, entityType, entityId] = parts;
                syncQueue.enqueue(entityType as any, entityId, 'upsert', tUid, op.data);
              }
            }
          }
        }
      }

      // Commit sharedOperations in an isolated batch so shared permissions never block personal sync.
      // [v7.5.56] Honest result: a failed/skipped shared batch used to be
      // swallowed ("skipped") while syncDataToCloud still returned true.
      // Now a failed shared write falls back to per-document writes, the
      // still-failing ones are queued to syncQueue ('sharedWallets' entity,
      // bounded retry), and the sync reports false with an honest error —
      // personal data synced, shared data did NOT.
      let sharedFailed = 0;
      const sharedFailedPaths: string[] = [];
      if (sharedOperations.length > 0) {
        for (let i = 0; i < sharedOperations.length; i += CHUNK_SIZE) {
          const chunk = sharedOperations
            .slice(i, i + CHUNK_SIZE)
            .filter((op) => !isSharedOpDeleteBlocked(op));
          if (chunk.length === 0) continue;
          try {
            const swBatch = writeBatch(db);
            for (const op of chunk) {
              swBatch.set(op.ref, cleanForFirestore(op.data), { merge: true });
            }
            await withTimeout(swBatch.commit(), 10000);
          } catch (batchErr) {
            console.warn('Shared wallet batch failed, falling back to per-document writes:', batchErr);
            const results = await Promise.allSettled(
              chunk.map(async (op) => {
                // [v7.6.52] Bounded, like the personal fallback above.
                await withTimeout(setDoc(op.ref, cleanForFirestore(op.data), { merge: true }), 8000);
                return op.ref.path;
              })
            );
            for (let k = 0; k < results.length; k++) {
              if (results[k].status === 'rejected') {
                const op = chunk[k];
                sharedFailed++;
                sharedFailedPaths.push(op.ref.path);
                // Queue for bounded retry via syncQueue (permission-denied
                // gives up after 2 attempts and surfaces via dead letter).
                const parts = String(op.ref.path || '').split('/');
                if (parts.length >= 2 && parts[0] === 'sharedWallets') {
                  const entityId = parts.slice(1).join('/');
                  syncQueue.enqueue('sharedWallets', entityId, 'upsert', uid, op.data);
                }
              }
            }
          }
        }
      }

      // [v7.6.60] F3: the batch/setDoc resolves above are LOCAL
      // accepts, not server confirmation. Wait (bounded) for the
      // SDK to acknowledge the pending writes; on timeout or
      // rejection the gate enqueues durable backup tasks for
      // every pushed op. The signature advances ONLY on
      // acknowledgement — unconfirmed, the next sync re-pushes
      // instead of skipping on an identical signature.
      const batchConfirmed = await syncQueue.confirmBatchWritesOrEnqueueBackup(backupOps);

      if (sharedFailed > 0) {
        console.error('[syncDataToCloud] ' + sharedFailed + ' shared write(s) failed:', sharedFailedPaths.slice(0, 20));
        setSyncError(
          'Shared Wallet ' + sharedFailed + ' ခု Cloud သို့ မရောက်ပါ — ပြန်ကြိုးစားနေပါသည်။ ကိုယ်ပိုင်ဒေတာများ Cloud သို့ ရောက်ပြီးပါပြီ။'
        );
        return false;
      }

      if (batchConfirmed) {
        lastSyncedSignatureRef.current = currentSig;
        const now = new Date();
        setLastSyncedAt(now);
        safeSetItem('ngwe_last_synced', now.toISOString());
      }
      return true;
    } catch (error: any) {
      console.error('Sync to cloud error:', error);
      handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
      const errStr = String(error?.message || error || '').toLowerCase();
      if (errStr.includes('resource-exhausted') || errStr.includes('quota')) {
        setSyncError('Cloud Write Quota ကုန်ဆုံးသွားပါသဖြင့် ယနေ့အတွက် ဒေတာများကို ဖုန်း/စက်ထဲတွင်သာ အော့ဖ်လိုင်း ဆက်လက်သိမ်းဆည်းထားပါမည်။ မနက်ဖြန်တွင် Cloud သို့ အလိုအလျောက် ပြန်လည် ချိတ်ဆက်ပေးပါမည်။');
      } else if (errStr.includes('401') || errStr.includes('unauthorized') || errStr.includes('unauthenticated') || errStr.includes('token-expired')) {
        setSyncError('401 Unauthorized: အကောင့် သက်တမ်းကုန်ဆုံးသွားပါသဖြင့် ပြန်လည် အကောင့်ဝင်ပေးပါ။ (စက်ထဲရှိ ဒေတာများ မပျောက်ပါ)');
      } else {
        setSyncError(error?.message || 'Sync failed');
      }
      return false;
    } finally {
      setIsSyncing(false);
    }
  };

  // Pull data from Cloud
  const pullDataFromCloud = async (overrideWorkspaceId?: string) => {
    if (usePgCloud() && user?.uid) {
      try {
        setIsSyncing(true);
        setSyncError(null);
        const { state, fromCache } = await pgHydrateLedgerState(user.uid, overrideWorkspaceId || activeWorkspaceId);
        // [v7.7.83] A cached vault snapshot is NOT server truth:
        // the fetch failed and this is the device's old copy. It
        // must not move lastSyncedAt, adopt account prefs, or
        // supply tombstones — the caller merges it as a stale
        // union only and says so in the toast.
        if (!fromCache) {
          const now = new Date();
          setLastSyncedAt(now);
          safeSetItem('ngwe_last_synced', now.toISOString());
        }
        if (!fromCache && state.accountPrefs) {
          if (Array.isArray(state.accountPrefs.deletedCategoryIds)) {
            adoptDeletedCategoryIds(
              state.accountPrefs.deletedCategoryIds,
              syncQueue.isEntityPending('deletedCategories', user.uid),
            );
          }
          if (Array.isArray(state.accountPrefs.deletedBudgetIds)) {
            adoptDeletedBudgetIds(
              state.accountPrefs.deletedBudgetIds,
              syncQueue.isEntityPending('deletedBudgets', user.uid),
            );
          }
          if (typeof window !== 'undefined') {
            window.dispatchEvent(
              new CustomEvent('ngwe:pg-account-prefs-hydrated', { detail: state.accountPrefs }),
            );
          }
        }
        // [v7.7.67] Manual sync-down reconciles local void copies
        // from the same explicit server confirmation as hydrate.
        return {
          ...state,
          fromCache,
          transactionsFromServer: !fromCache,
          tombstoneTxIds: fromCache ? [] : serverVoidedTxIds(state),
        };
      } catch (err: any) {
        setSyncError(err?.message || 'Sync error');
        return null;
      } finally {
        setIsSyncing(false);
      }
    }
    if (!auth.currentUser) return null;
    const uid = auth.currentUser.uid;
    const targetUid = overrideWorkspaceId || currentWorkspaceId || uid;

    try {
      setIsSyncing(true);
      setSyncError(null);

      // Helper to fetch individual collections safely with server-first strategy to bypass stale IndexedDB caches
      async function safeFetch<T>(serverFn: () => Promise<T>, fallbackFn?: () => Promise<T>, timeoutMs: number = 15000): Promise<T | null> {
        try {
          return await withTimeout(serverFn(), timeoutMs);
        } catch {
          if (fallbackFn) {
            try {
              return await withTimeout(fallbackFn(), timeoutMs);
            } catch {}
          }
          return null;
        }
      }

      // Fetch all collections in parallel directly from Server first (with local fallback)
      const [
        userDocSnap,
        walletsSnap,
        txSnap,
        debtsSnap,
        catSnap,
        budgetSnap,
        shopsSnap,
        vehiclesSnap,
        fuelLogsSnap,
        maintSnap,
        tiresSnap,
        tombstonesSnap,
        sharedDocs,
      ] = await Promise.all([
        safeFetch(
          () => getDocFromServer(doc(db, 'users', targetUid)),
          () => getDoc(doc(db, 'users', targetUid)),
          15000
        ),
        safeFetch(
          () => getDocsFromServer(collection(db, 'users', targetUid, 'wallets')),
          () => getDocs(collection(db, 'users', targetUid, 'wallets')),
          15000
        ),
        safeFetch(
          () => getDocsFromServer(collection(db, 'users', targetUid, 'transactions')),
          () => getDocs(collection(db, 'users', targetUid, 'transactions')),
          18000
        ),
        safeFetch(
          () => getDocsFromServer(collection(db, 'users', targetUid, 'debts')),
          () => getDocs(collection(db, 'users', targetUid, 'debts')),
          15000
        ),
        safeFetch(
          () => getDocsFromServer(collection(db, 'users', targetUid, 'categories')),
          () => getDocs(collection(db, 'users', targetUid, 'categories')),
          12000
        ),
        safeFetch(
          () => getDocsFromServer(collection(db, 'users', targetUid, 'budgets')),
          () => getDocs(collection(db, 'users', targetUid, 'budgets')),
          12000
        ),
        safeFetch(
          () => getDocsFromServer(collection(db, 'users', targetUid, 'shops')),
          () => getDocs(collection(db, 'users', targetUid, 'shops')),
          12000
        ),
        safeFetch(
          () => getDocsFromServer(collection(db, 'users', targetUid, 'vehicles')),
          () => getDocs(collection(db, 'users', targetUid, 'vehicles')),
          12000
        ),
        safeFetch(
          () => getDocsFromServer(collection(db, 'users', targetUid, 'fuelLogs')),
          () => getDocs(collection(db, 'users', targetUid, 'fuelLogs')),
          12000
        ),
        safeFetch(
          () => getDocsFromServer(collection(db, 'users', targetUid, 'vehicleMaintenance')),
          () => getDocs(collection(db, 'users', targetUid, 'vehicleMaintenance')),
          12000
        ),
        safeFetch(
          () => getDocsFromServer(collection(db, 'users', targetUid, 'tirePressureLogs')),
          () => getDocs(collection(db, 'users', targetUid, 'tirePressureLogs')),
          12000
        ),
        // [v7.6.52] Deletion tombstones: ids deleted on any device.
        // A failed fetch returns null and the caller falls back to
        // the local tombstone cache — never an empty clear.
        safeFetch(
          () => getDocsFromServer(collection(db, 'users', targetUid, 'tombstones')),
          () => getDocs(collection(db, 'users', targetUid, 'tombstones')),
          12000
        ),
        // [v7.5.56] sharedWallets list is DISABLED in the rules
        // (allow list: if false), so the old ownerUid / sharedWith list
        // queries were always denied. Discover shared wallets via the
        // per-user refs collection, then get() each shared doc (get is
        // allowed for members). Owned shared wallets are fetched by their
        // canonical doc id — also a get(), never a list.
        // Returns docs shaped like { id, data(): SharedWalletPayload } so
        // the merge block below is unchanged.
        (async () => {
          const docs: { id: string; data: () => any }[] = [];
          const seen = new Set<string>();
          const pushDoc = (snap: any) => {
            if (snap && snap.exists() && !seen.has(snap.id)) {
              seen.add(snap.id);
              docs.push({ id: snap.id, data: () => snap.data() });
            }
          };
          try {
            // (a) Incoming shares via my refs.
            const me = (auth.currentUser?.email || '').trim().toLowerCase();
            if (me) {
              const refs = await fetchMyRefs(me).catch(() => []);
              for (const r of refs) {
                const snap = await getDoc(doc(db, 'sharedWallets', r.docId)).catch(() => null);
                pushDoc(snap);
              }
            }
            // (b) Owned shared wallets: my own wallets subcollection is
            // fetched above (walletsSnap), so their shared docs are known
            // by canonical id. They are fetched here, after walletsSnap
            // resolves — see the post-fetch loop below; this IIFE only
            // covers refs. Owned docs are appended in the merge section.
          } catch {
            // Discovery failure must not fail the whole pull.
          }
          return docs;
        })(),
      ]);

      let userPlan: PlanType | undefined = undefined;
      let premiumExpiresAt: string | undefined = undefined;
      let premiumActivatedAt: string | undefined = undefined;
      let premiumMonths: number | undefined = undefined;

      if (userDocSnap && userDocSnap.exists()) {
        const uData = userDocSnap.data();
        userPlan = uData.plan as PlanType;
        premiumExpiresAt = uData.premiumExpiresAt;
        premiumActivatedAt = uData.premiumActivatedAt;
        premiumMonths = uData.premiumMonths;
        
        // Update user profile state if it's our own
        if (targetUid === uid) {
          const profile = {
            plan: userPlan,
            premiumExpiresAt,
            premiumActivatedAt,
            premiumMonths,
            premiumCodeUsed: uData.premiumCodeUsed,
          };
          setUserProfile(profile);
          safeSetItem('ngwe_user_profile', JSON.stringify(profile));
        }
      }

      // Process fetched docs (include all valid documents returned from collection)
      const allWallets = walletsSnap ? walletsSnap.docs.map((d) => ({ id: d.id, ...d.data() } as Wallet)) : [];
      const allTransactions = txSnap ? txSnap.docs.map((d) => ({ id: d.id, ...d.data() } as Transaction)) : [];

      // Wallet-level collaboration filtering
      const userEmail = (auth.currentUser?.email || '').trim().toLowerCase();
      const isOwnWorkspace = targetUid === uid;
      const targetUserEmail = userDocSnap && userDocSnap.exists() ? (userDocSnap.data()?.email || '') : '';

      const walletMap = new Map<string, Wallet>();
      allWallets.forEach((w) => walletMap.set(w.id, w));

      const txMap = new Map<string, Transaction>();
      allTransactions.forEach((t) => txMap.set(t.id, t));

      // [v7.5.56] Owned shared wallets: fetch each shared doc by its
      // canonical id (a get(), never a list) so the owner's own shared
      // wallets still get their balance/metadata refreshed on cold pull.
      const allSharedDocs = [...(sharedDocs || [])];
      {
        const seenIds = new Set(allSharedDocs.map((d) => d.id));
        for (const w of allWallets) {
          if (Array.isArray(w.sharedWith) && w.sharedWith.length > 0 && !w.isSharedFromOther) {
            const docId = getSharedWalletDocId(w, uid);
            if (seenIds.has(docId)) continue;
            seenIds.add(docId);
            const snap = await getDoc(doc(db, 'sharedWallets', docId)).catch(() => null);
            if (snap && snap.exists()) {
              allSharedDocs.push({ id: snap.id, data: () => snap.data() });
            }
          }
        }
      }

      // Query & merge top-level sharedWallets subcollections
      // (wallets discovered via refs above, plus owned docs just fetched)
      if (allSharedDocs.length > 0) {
        for (const sDoc of allSharedDocs) {
          const sData = sDoc.data();
          if (!sData) continue;

          const isMine =
            (sData.ownerUid && sData.ownerUid === uid) ||
            (sData.ownerEmail && sData.ownerEmail.trim().toLowerCase() === userEmail);
          const sharedList: string[] = Array.isArray(sData.sharedWith) ? sData.sharedWith : [];
          const isSharedToMe = sharedList.some(
            (e) => typeof e === 'string' && e.trim().toLowerCase() === userEmail
          );

          if (isMine || isSharedToMe) {
            const rawWalletId = sData.id || sDoc.id.replace(/^[a-zA-Z0-9]+_/, '');
            
            // Sync/update shared wallet balance and metadata
            const existingWallet = walletMap.get(rawWalletId) || walletMap.get(sDoc.id);
            if (existingWallet) {
              walletMap.set(existingWallet.id, {
                ...existingWallet,
                balance:
                  typeof sData.balance === 'number' && !isNaN(sData.balance)
                    ? sData.balance
                    : sData.balance !== undefined && !isNaN(Number(sData.balance))
                    ? Number(sData.balance)
                    : existingWallet.balance,
                sharedWith: sharedList.length > 0 ? sharedList : existingWallet.sharedWith,
                sharedDocId: sDoc.id,
                // [v7.5.56] Cold pull MUST set the same fields the live
                // listener sets, or the wallet counts differently on cold
                // start vs after the listener fires (finding 14).
                ...(sData.includeInTotals !== undefined
                  ? { includeInTotals: sData.includeInTotals !== false }
                  : {}),
                ...(sData.exchangeRate !== undefined
                  ? { exchangeRate: Number(sData.exchangeRate) || 1 }
                  : {}),
                ...(sData.initialBalance !== undefined
                  ? { initialBalance: Number(sData.initialBalance) }
                  : {}),
                // [v7.6.31] Same mirror rule: only overwrite the local
                // denylist when the shared doc actually carries one
                // (old docs have no field — a missing field must not
                // wipe a locally-set list).
                ...(sData.hiddenCategoryIds !== undefined
                  ? { hiddenCategoryIds: Array.isArray(sData.hiddenCategoryIds) ? [...sData.hiddenCategoryIds] : [] }
                  : {}),
              });
            } else if (isSharedToMe) {
              // [v7.5.56] Mirror subscribeIncomingSharedWallets exactly:
              // includeInTotals, exchangeRate, initialBalance included.
              // Never fall back to the literal 'Partner' (finding 35) —
              // use the owner email / its prefix, or '' when unknown.
              const sharedWalletObj: Wallet = {
                id: `shared_${sDoc.id}`,
                originalId: rawWalletId,
                sharedDocId: sDoc.id,
                name: sData.name || 'Shared Wallet',
                nameEn: sData.nameEn || sData.name || 'Shared Wallet',
                balance: Number(sData.balance) || 0,
                initialBalance: sData.initialBalance !== undefined ? Number(sData.initialBalance) : undefined,
                includeInTotals: sData.includeInTotals !== false,
                color: sData.color || '#B25EE3',
                icon: sData.icon || 'Wallet',
                currency: sData.currency || 'MMK',
                exchangeRate: sData.exchangeRate || 1,
                sharedWith: sharedList,
                // [v7.6.31] Mirrored denylist from the shared doc.
                hiddenCategoryIds: Array.isArray(sData.hiddenCategoryIds) ? [...sData.hiddenCategoryIds] : undefined,
                ownerUid: sData.ownerUid || '',
                ownerEmail: sData.ownerEmail || '',
                ownerName: sData.ownerName || (sData.ownerEmail ? sData.ownerEmail.split('@')[0] : ''),
                isSharedFromOther: true,
              };
              walletMap.set(sharedWalletObj.id, sharedWalletObj);
            } else if (isMine) {
              // [v7.5.56] Transferred-ownership case: the viewer now OWNS
              // this shared doc but has no local copy — create it as an
              // owned wallet (not shared-from-other), or a later cold
              // pull drops it from state entirely.
              const ownedWalletObj: Wallet = {
                id: rawWalletId,
                originalId: rawWalletId,
                sharedDocId: sDoc.id,
                name: sData.name || 'Shared Wallet',
                nameEn: sData.nameEn || sData.name || 'Shared Wallet',
                balance: Number(sData.balance) || 0,
                initialBalance: sData.initialBalance !== undefined ? Number(sData.initialBalance) : undefined,
                includeInTotals: sData.includeInTotals !== false,
                color: sData.color || '#B25EE3',
                icon: sData.icon || 'Wallet',
                currency: sData.currency || 'MMK',
                exchangeRate: sData.exchangeRate || 1,
                sharedWith: sharedList,
                // [v7.6.31] Mirrored denylist from the shared doc.
                hiddenCategoryIds: Array.isArray(sData.hiddenCategoryIds) ? [...sData.hiddenCategoryIds] : undefined,
                ownerUid: sData.ownerUid || '',
                ownerEmail: sData.ownerEmail || '',
                ownerName: sData.ownerName || (sData.ownerEmail ? sData.ownerEmail.split('@')[0] : ''),
                isSharedFromOther: false,
              };
              walletMap.set(ownedWalletObj.id, ownedWalletObj);
            }

            // Fetch shared transactions subcollection
            try {
              const sharedTxsSnap = await getDocs(collection(db, 'sharedWallets', sDoc.id, 'transactions')).catch(() => null);
              if (sharedTxsSnap && !sharedTxsSnap.empty) {
                sharedTxsSnap.docs.forEach((tDoc) => {
                  const tData = { id: tDoc.id, ...tDoc.data() } as Transaction;
                  if (tData && tData.id && !txMap.has(tData.id)) {
                    txMap.set(tData.id, tData);
                  }
                });
              }
            } catch (err) {
              // Ignore subcollection error
            }
          }
        }
      }

      const visibleWallets = Array.from(walletMap.values());
      const visibleTransactions = Array.from(txMap.values());

      const debts = debtsSnap ? debtsSnap.docs.map((d) => ({ id: d.id, ...d.data() } as Debt)) : [];
      const categories = catSnap ? catSnap.docs.map((d) => ({ id: d.id, ...d.data() } as Category)) : [];
      const budgets = budgetSnap ? budgetSnap.docs.map((d) => ({ id: d.id, ...d.data() } as unknown as Budget)) : [];
      const shops = shopsSnap ? shopsSnap.docs.map((d) => ({ id: d.id, ...d.data() } as ShopContact)) : [];
      const vehicles = vehiclesSnap ? vehiclesSnap.docs.map((d) => ({ id: d.id, ...d.data() } as Vehicle)) : [];
      const fuelLogs = fuelLogsSnap ? fuelLogsSnap.docs.map((d) => ({ id: d.id, ...d.data() } as FuelLog)) : [];
      const maintenanceLogs = maintSnap ? maintSnap.docs.map((d) => ({ id: d.id, ...d.data() } as VehicleMaintenance)) : [];
      const tireLogs = tiresSnap ? tiresSnap.docs.map((d) => ({ id: d.id, ...d.data() } as TirePressureLog)) : [];

      const now = new Date();
      setLastSyncedAt(now);
      safeSetItem('ngwe_last_synced', now.toISOString());

      // [v7.5.56] Sync-time reconcile: prune stale collaborators +
      // recompute owned shared wallet balances (fire-and-forget).
      void reconcileOwnedSharedWallets();

      return {
        // [v7.6.34] Failed fetches (null snap) return undefined so
        // the caller skips the collection; a successful-but-empty
        // fetch still returns [] exactly as before. See pullResult.
        transactions: pullCollection(txSnap, visibleTransactions),
        debts: pullCollection(debtsSnap, debts),
        wallets: visibleWallets.length > 0 ? visibleWallets : undefined,
        categories: categories.length > 0 ? categories : undefined,
        budgets: budgets.length > 0 ? budgets : undefined,
        shops: pullCollection(shopsSnap, shops),
        vehicles: pullCollection(vehiclesSnap, vehicles),
        fuelLogs: pullCollection(fuelLogsSnap, fuelLogs),
        maintenanceLogs: pullCollection(maintSnap, maintenanceLogs),
        tireLogs: pullCollection(tiresSnap, tireLogs),
        // [v7.6.52] Tombstone ids from this pull (empty when the fetch
        // failed — the caller unions them into the local cache).
        tombstoneTxIds: tombstonesSnap ? tombstonesSnap.docs.map((d) => d.id) : [],
        // [v7.6.52] True only when the transactions snapshot came from
        // the server: only then may the caller prune local records
        // the server no longer has (deleted elsewhere).
        transactionsFromServer: txSnap ? txSnap.metadata?.fromCache === false : false,
        plan: userPlan,
        premiumExpiresAt,
        premiumActivatedAt,
        premiumMonths,
      };
    } catch (error: any) {
      console.error('Pull from cloud error:', error);
      handleFirestoreError(error, OperationType.GET, `users/${targetUid}`);
      const errStr = String(error?.message || error || '').toLowerCase();
      if (errStr.includes('401') || errStr.includes('unauthorized') || errStr.includes('unauthenticated') || errStr.includes('token-expired')) {
        setSyncError('401 Unauthorized: အကောင့် သက်တမ်းကုန်ဆုံးသွားပါသဖြင့် ပြန်လည် အကောင့်ဝင်ပေးပါ။ (စက်ထဲရှိ ဒေတာများ မပျောက်ပါ)');
      } else {
        setSyncError(error?.message || 'Pull failed');
      }
      return null;
    } finally {
      setIsSyncing(false);
    }
  };

  // [v7.5.56] STOP writing users/{uid}.collaborators on share: the root
  // array grants NOTHING under the new rules (sharing lives on the wallet
  // doc's sharedWith + the per-recipient refs). This function now only
  // VALIDATES and returns the same codes callers check
  // (true / 'CANNOT_ADD_SELF' / 'ALREADY_EXISTS' / 'FREE_LIMIT_REACHED' /
  // 'INVALID_EMAIL' / 'NOT_LOGGED_IN') — the actual share write happens
  // in the wallet-share flow. Limits/duplicates are checked against the
  // distinct emails actually sharing >= 1 wallet with the owner.
  const addCollaborator = async (rawEmail: string): Promise<{ success: boolean; error?: string }> => {
    if (!auth.currentUser) return { success: false, error: 'NOT_LOGGED_IN' };
    const email = rawEmail.trim().toLowerCase();
    if (!email || !email.includes('@')) {
      return { success: false, error: 'INVALID_EMAIL' };
    }
    if (email === auth.currentUser.email?.toLowerCase()) {
      return { success: false, error: 'CANNOT_ADD_SELF' };
    }

    try {
      const userRef = doc(db, 'users', auth.currentUser.uid);
      const userSnap = await getDoc(userRef);
      const currentPlan = (userSnap.exists() ? (userSnap.data().plan as PlanType) : undefined)
        || userProfile?.plan
        || 'free';

      // Distinct emails sharing >= 1 wallet with the owner.
      const walletsSnap = await getDocs(collection(db, 'users', auth.currentUser.uid, 'wallets'));
      const sharing = new Set<string>();
      walletsSnap.docs.forEach((d) => {
        const w = d.data() as Wallet;
        if (Array.isArray(w.sharedWith)) {
          w.sharedWith.forEach((e) => {
            if (typeof e === 'string' && e.includes('@')) sharing.add(e.trim().toLowerCase());
          });
        }
      });

      if (sharing.has(email)) {
        return { success: false, error: 'ALREADY_EXISTS' };
      }

      // Free plan limit: max 2 collaborators
      if (currentPlan === 'free' && sharing.size >= 2) {
        return { success: false, error: 'FREE_LIMIT_REACHED' };
      }

      // No root-array write: the caller persists the share on the wallet
      // (sharedWith + refs). Returning success keeps the share flow moving.
      return { success: true };
    } catch (err: any) {
      console.error('Failed to add collaborator', err);
      return { success: false, error: err?.message || 'FAILED' };
    }
  };

  const clearAllCloudData = async (): Promise<boolean> => {
    if (usePgCloud()) {
      try {
        setIsSyncing(true);
        const uidToPurge = user?.uid;
        const ok = await pgClearAllAccountData();
        if (ok) {
          syncQueue.purgeEntityTypes(['journalEntries', 'journalTombstones'], uidToPurge);
          safeRemoveItem('ngwe_journal_entries');
          safeRemoveItem('ngwe_journal_deleted_ids');
        }
        return ok;
      } finally {
        setIsSyncing(false);
      }
    }
    if (!auth.currentUser) return true;
    const uid = auth.currentUser.uid;
    const targetUid = currentWorkspaceId || uid;

    try {
      setIsSyncing(true);
      setSyncError(null);

      const subcollections = ['transactions', 'debts', 'wallets', 'categories', 'budgets', 'shops', 'vehicles', 'fuelLogs', 'vehicleMaintenance', 'tirePressureLogs'];
      // [v7.6.101 E-01] Clear root-doc lists/scalars too (queued, durable).
      writeUserDocFields(uid, 'savingsPots', { savingsPots: [] });
      writeUserDocFields(uid, 'customGasStations', { customGasStations: [] });
      writeUserDocFields(uid, 'dailySpendingLimit', { dailySpendingLimit: 0 });
      writeUserDocFields(uid, 'savingsTarget', { savingsTargetDefault: 0, savingsTargetEnabled: false });
      // [v6.9-phase1a] Track deletion failures so we can report honestly
      // instead of returning success even when some deletes failed.
      let deletionFailures = 0;
      const failedPaths: string[] = [];
      for (const subcol of subcollections) {
        try {
          const snap = await getDocs(collection(db, 'users', targetUid, subcol)).catch(() => null);
          if (snap && !snap.empty) {
            for (const docItem of snap.docs) {
              const ok = await safeDeleteDoc(docItem.ref);
              if (!ok) {
                deletionFailures++;
                failedPaths.push(subcol + '/' + docItem.id);
              }
            }
          }
        } catch (subErr) {
          console.warn('Error clearing subcollection ' + subcol + ':', subErr);
          deletionFailures++;
          failedPaths.push(subcol);
        }
      }
      // [v7.7.0] Daily Notes clear under the auth uid ONLY —
      // never the workspace target above (a workspace owner must
      // not be able to clear someone else's diary, and clear-all
      // must not miss the journal because a workspace is active).
      // Runs even when Daily Notes is toggled off on this device:
      // clear-all is an explicit delete-everything order.
      for (const subcol of ['journalEntries', 'journalTombstones']) {
        try {
          const snap = await getDocs(collection(db, 'users', uid, subcol));
          for (const docItem of snap.docs) {
            const ok = await safeDeleteDoc(docItem.ref);
            if (!ok) {
              deletionFailures++;
              failedPaths.push(subcol + '/' + docItem.id);
            }
          }
        } catch (subErr) {
          console.warn('Error clearing subcollection ' + subcol + ':', subErr);
          deletionFailures++;
          failedPaths.push(subcol);
        }
      }
      // Queued/dead-letter journal payloads carry note text; they
      // must not survive a clear-all and re-upload later.
      syncQueue.purgeEntityTypes(['journalEntries', 'journalTombstones'], uid);
      safeRemoveItem('ngwe_journal_entries');
      safeRemoveItem('ngwe_journal_deleted_ids');
      if (deletionFailures > 0) {
        console.error('[clearAllCloudData] ' + deletionFailures + ' deletion(s) failed:', failedPaths.slice(0, 20));
        setSyncError(
          'Cloud ဒေတာ ' + deletionFailures + ' ခု ဖျက်ခြင်း မပြီးမြောက်ပါ။ အင်တာနက် စစ်ပြီး ပြန်ကြိုးစားပါ။'
        );
        return false;
      }

      // Re-create initial default wallet in Firestore so account remains valid
      try {
        const defaultWalletRef = doc(db, 'users', targetUid, 'wallets', 'cash');
        await safeSetDoc(defaultWalletRef, {
          id: 'cash',
          name: 'ငွေသား (လက်ဝယ်)',
          nameEn: 'Cash',
          balance: 0,
          color: '#10B981',
          icon: 'Banknote',
          isDefault: true,
          userId: targetUid,
        });
      } catch (wErr) {
        console.warn('Could not reset default cash wallet in cloud:', wErr);
      }

      const now = new Date();
      setLastSyncedAt(now);
      safeSetItem('ngwe_last_synced', now.toISOString());
      return true;
    } catch (err: any) {
      console.error('Failed to clear all cloud data:', err);
      setSyncError(err?.message || 'Failed to clear cloud data');
      return false;
    } finally {
      setIsSyncing(false);
    }
  };

  // [v7.5.56] Delete the signed-in account (decision 24). No delete-account
  // handler existed anywhere in src, so this is new.
  // Flow: (1) BLOCK if the user owns shared wallets — they must transfer
  // ownership first (transfer UI is another worker's job); the returned
  // ownedSharedWallets list names them. (2) Re-authenticate — Firebase
  // requires a recent login to delete a user (password users pass their
  // password; Google users get a re-auth popup). (3) Delete the user's
  // Firestore data (all personal subcollections + user doc + admin doc +
  // the user's own discovery refs). Wallets the user only JOINS are NOT
  // deleted — they belong to their owners; the user's refs to them are
  // removed and the user stays listed in sharedWith until the owner
  // removes them (members cannot edit the shared doc). (4) Delete the
  // Auth user and clear local state.
  const purgeAccountRecordsAndAuth = async (cu: User): Promise<void> => {
    const uid = cu.uid;
    // [v7.7.0] Daily Notes purge FIRST and fail loud: if journal
    // entries/tombstones cannot be deleted, abort before the Auth
    // user is deleted — orphaned diary text with no owner able to
    // reach it must never be left behind silently.
    for (const subcol of ['journalEntries', 'journalTombstones']) {
      const snap = await getDocs(collection(db, 'users', uid, subcol));
      for (const docItem of snap.docs) {
        const ok = await safeDeleteDoc(docItem.ref);
        if (!ok) {
          throw new Error('JOURNAL_PURGE_FAILED:' + subcol + '/' + docItem.id);
        }
      }
    }
    syncQueue.purgeEntityTypes(['journalEntries', 'journalTombstones'], uid);
    safeRemoveItem('ngwe_journal_entries');
    safeRemoveItem('ngwe_journal_deleted_ids');
    await revokeUserPasskeys(cu, { all: true }).catch(() => {});
    await disableWebPushSubscription({ all: true }).catch(() => {});
    const subcollections = [
      'transactions',
      'tombstones',
      'debts',
      'wallets',
      'categories',
      'budgets',
      'savingsTargets',
      'shops',
      'vehicles',
      'fuelLogs',
      'vehicleMaintenance',
      'tirePressureLogs',
      'passkeys',
      'pushSubscriptions',
    ];
    for (const subcol of subcollections) {
      try {
        const snap = await getDocs(collection(db, 'users', uid, subcol)).catch(() => null);
        if (snap && !snap.empty) {
          for (const docItem of snap.docs) {
            await safeDeleteDoc(docItem.ref);
          }
        }
      } catch (subErr) {
        console.warn('purgeAccount: could not clear subcollection ' + subcol + ':', subErr);
      }
    }
    const me = (cu.email || '').trim().toLowerCase();
    if (me) {
      const refs = await fetchMyRefs(me).catch(() => []);
      for (const r of refs) {
        await deleteSharedWalletRef(me, r.docId).catch(() => {});
      }
    }
    // [v7.7.2 B-13] Top-level traces: the user's feedback docs and
    // their visitor analytics doc (u_<uid>) survive a purge no more.
    // Feedback delete is owner-allowed by rules; visitor delete is
    // owner-allowed by the v7.7.2 rules change (deploy required —
    // until then this delete is denied and logged, never faked).
    try {
      const fbSnap = await getDocs(query(collection(db, 'feedbacks'), where('userId', '==', uid)));
      for (const fbDoc of fbSnap.docs) {
        await safeDeleteDoc(fbDoc.ref);
      }
    } catch (fbErr) {
      console.warn('purgeAccount: could not clear feedbacks:', fbErr);
    }
    const visitorDeleted = await safeDeleteDoc(doc(db, 'visitors', 'u_' + uid)).catch(() => false);
    await safeDeleteDoc(doc(db, 'visitors', uid)).catch(() => false); // legacy raw-uid doc
    if (!visitorDeleted) {
      console.warn('purgeAccount: visitor doc not deleted (rules deploy may be pending)');
    }
    await safeDeleteDoc(doc(db, 'users', uid));
    await deleteEmailRegistryForEmail(cu.email);
    await safeDeleteDoc(doc(db, 'admins', uid));
    await deleteUser(cu);

    setUser(null);
    setEmailVerifiedState(false);
    setPendingDeletionInfo(null);
    setUserProfile(null);
    setCollaborators([]);
    setSharedWalletScopeOverrides({});
    setInvitedWorkspaces([]);
    safeRemoveItem('ngwe_user_profile');
    safeRemoveItem('ngwe_plan');
    safeRemoveItem('ngwe_premium_expires_at');
  };

  const cancelAccountDeletion = async (): Promise<{ success: boolean; error?: string }> => {
    if (usePgCloud()) {
      try {
        await apiCancelAccountDeletion();
        const { user: refreshed } = await apiGetMe();
        applyPgSessionUser(refreshed, auth.currentUser);
        return { success: true };
      } catch (err: any) {
        return { success: false, error: err?.message || 'FAILED' };
      }
    }
    const cu = auth.currentUser;
    if (!cu) return { success: false, error: 'NOT_LOGGED_IN' };
    try {
      const nowIso = new Date().toISOString();
      const ok = await safeSetDoc(
        doc(db, 'users', cu.uid),
        {
          accountStatus: 'active',
          deletionRequestedAt: null,
          deletionScheduledFor: null,
          deactivatedAt: null,
          updatedAt: nowIso,
        },
        { merge: true },
      );
      if (!ok) return { success: false, error: 'UPDATE_FAILED' };
      await syncEmailRegistryForUser(cu, { status: 'active', deletionScheduledFor: null });
      setPendingDeletionInfo(null);
      await refreshUserProfile();
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'RESTORE_FAILED' };
    }
  };

  const deleteAccount = async (
    password?: string,
    options?: { confirmSoloSharedDelete?: boolean; mode?: 'grace_90d' | 'immediate'; usePasskeyReauth?: boolean }
  ): Promise<{
    success: boolean;
    error?: string;
    ownedSharedWallets?: string[];
    soloSharedWallets?: string[];
    deletionScheduledFor?: string;
  }> => {
    if (usePgCloud() && user?.uid) {
      try {
        let stepupToken = '';
        if (options?.usePasskeyReauth) {
          const pk = await authenticateWithPasskey({ purpose: 'reauth' });
          if (!pk.reauthenticated || !pk.stepupToken) return { success: false, error: 'REAUTH_CANCELLED' };
          stepupToken = pk.stepupToken;
        } else if (password) {
          const st = await apiIssueStepUp({ password });
          stepupToken = st.stepupToken;
        } else if (auth.currentUser) {
          await reauthenticateWithPopup(auth.currentUser, new GoogleAuthProvider());
          const idToken = await auth.currentUser.getIdToken();
          const st = await apiIssueStepUp({ firebaseIdToken: idToken });
          stepupToken = st.stepupToken;
        } else {
          return { success: false, error: 'PASSWORD_REQUIRED' };
        }
        const delRes = await apiRequestAccountDeletion(Boolean(options?.confirmSoloSharedDelete), stepupToken);
        if (!delRes.ok) {
          if (delRes.code === 'OWNED_SHARED_WALLETS_NEED_TRANSFER') {
            return { success: false, error: 'OWNED_SHARED_WALLETS', ownedSharedWallets: (delRes.blockedSharedWallets || []).map((b: any) => b.name) };
          }
          if (delRes.code === 'CONFIRM_SOLO_SHARED_DELETE') {
            return { success: false, error: 'SOLO_SHARED_WALLETS_CONFIRM', soloSharedWallets: (delRes.soloSharedWallets || []).map((s: any) => s.name) };
          }
          return { success: false, error: delRes.code || 'FAILED' };
        }
        await logout();
        return { success: true, deletionScheduledFor: delRes.deletionScheduledFor };
      } catch (err: any) {
        if (err?.status === 401 || err?.code === 'STEP_UP_VERIFICATION_FAILED') return { success: false, error: 'WRONG_PASSWORD' };
        if (err?.code === 'OWNED_SHARED_WALLETS_NEED_TRANSFER') {
          return { success: false, error: 'OWNED_SHARED_WALLETS', ownedSharedWallets: (err.details?.blockedSharedWallets || []).map((b: any) => b.name) };
        }
        if (err?.code === 'CONFIRM_SOLO_SHARED_DELETE') {
          return { success: false, error: 'SOLO_SHARED_WALLETS_CONFIRM', soloSharedWallets: (err.details?.soloSharedWallets || []).map((s: any) => s.name) };
        }
        return { success: false, error: err?.message || 'FAILED' };
      }
    }
    const cu = auth.currentUser;
    if (!cu) return { success: false, error: 'NOT_LOGGED_IN' };
    const uid = cu.uid;
    const mode = options?.mode || 'grace_90d';

    try {
      // (1) Inspect owned wallets: block if other active members exist;
      //     prompt solo-workspace deletion confirm if owner is sole member.
      const walletsSnap = await getDocs(collection(db, 'users', uid, 'wallets'));
      const walletInputs = await Promise.all(
        walletsSnap.docs.map(async (d) => {
          const w = d.data() as Wallet;
          let hasCloudSharedDoc = false;
          let cloudSharedWith = w.sharedWith;
          if (!Array.isArray(cloudSharedWith) || cloudSharedWith.length === 0) {
            const candidateDocId = `${uid}_${d.id}`;
            const swSnap = await getDoc(doc(db, 'sharedWallets', candidateDocId)).catch(() => null);
            if (swSnap && swSnap.exists()) {
              hasCloudSharedDoc = true;
              const swData = swSnap.data() as any;
              if (Array.isArray(swData?.sharedWith)) cloudSharedWith = swData.sharedWith;
            }
          }
          return {
            id: d.id,
            name: w.name,
            nameEn: w.nameEn,
            isShared: Boolean((w as any).isShared),
            sharedWith: cloudSharedWith,
            sharedDocId: (w as any).sharedDocId,
            hasCloudSharedDoc,
          };
        }),
      );

      const { activeMemberWallets, soloSharedWallets } = classifyOwnedSharedWallets(walletInputs, cu.email);
      if (activeMemberWallets.length > 0) {
        return { success: false, error: 'OWNED_SHARED_WALLETS', ownedSharedWallets: activeMemberWallets };
      }
      if (soloSharedWallets.length > 0 && !options?.confirmSoloSharedDelete) {
        return {
          success: false,
          error: 'SOLO_SHARED_WALLETS_CONFIRM',
          soloSharedWallets: soloSharedWallets.map((s) => s.name),
        };
      }

      // (2) Re-authenticate (Firebase requires a recent login).
      const providerIds = (cu.providerData || []).map((p) => p.providerId);
      if (options?.usePasskeyReauth) {
        const idToken = await cu.getIdToken();
        const passkeyCheck = await authenticateWithPasskey({ purpose: 'reauth', idToken });
        if (!passkeyCheck.reauthenticated) {
          return { success: false, error: 'REAUTH_CANCELLED' };
        }
      } else if (providerIds.includes('password')) {
        if (!password) return { success: false, error: 'PASSWORD_REQUIRED' };
        const cred = EmailAuthProvider.credential(cu.email || '', password);
        await reauthenticateWithCredential(cu, cred);
      } else {
        await reauthenticateWithPopup(cu, new GoogleAuthProvider());
      }

      // (3) Clean up confirmed solo shared workspaces + leave joined shared ledgers
      //     with UID anonymization (transactions stay intact as "Deleted User").
      for (const solo of soloSharedWallets) {
        await deleteSharedWalletDoc(solo.id, uid).catch(() => {});
      }
      const me = (cu.email || '').trim().toLowerCase();
      if (me) {
        const refs = await fetchMyRefs(me).catch(() => []);
        for (const r of refs) {
          await leaveSharedWallet(r.docId, me, r.docId, r.ownerUid, uid).catch(() => {});
          await deleteSharedWalletRef(me, r.docId).catch(() => {});
        }
      }

      if (mode === 'immediate') {
        await purgeAccountRecordsAndAuth(cu);
        return { success: true };
      }

      // (4) 90-Day Grace Period: mark account deactivated / pending_deletion,
      //     preserve encrypted/cloud state for 90 days, and sign out locally.
      const schedule = computeDeletionSchedule();
      const userUpdated = await safeSetDoc(
        doc(db, 'users', uid),
        {
          accountStatus: 'pending_deletion',
          deletionRequestedAt: schedule.deletionRequestedAt,
          deletionScheduledFor: schedule.deletionScheduledFor,
          deactivatedAt: schedule.deletionRequestedAt,
          updatedAt: schedule.deletionRequestedAt,
        },
        { merge: true },
      );
      if (!userUpdated) {
        return { success: false, error: 'DEACTIVATION_WRITE_FAILED' };
      }
      await syncEmailRegistryForUser(cu, {
        status: 'pending_deletion',
        deletionScheduledFor: schedule.deletionScheduledMs,
      });

      await firebaseSignOut(auth).catch(() => {});
      setUser(null);
      setEmailVerifiedState(false);
      setPendingDeletionInfo(null);
      setUserProfile(null);
      setCollaborators([]);
      setSharedWalletScopeOverrides({});
      setInvitedWorkspaces([]);
      safeRemoveItem('ngwe_user_profile');
      safeRemoveItem('ngwe_plan');
      safeRemoveItem('ngwe_premium_expires_at');
      return { success: true, deletionScheduledFor: schedule.deletionScheduledFor };
    } catch (err: any) {
      console.error('Failed to delete account:', err);
      const passkeyCode = normalizePasskeyClientErrorCode(err);
      if (isPasskeyCancellationError(passkeyCode)) {
        return { success: false, error: 'REAUTH_CANCELLED' };
      }
      const code = String(err?.code || err?.message || '');
      if (code.includes('requires-recent-login')) {
        return { success: false, error: 'REQUIRES_RECENT_LOGIN' };
      }
      if (code.includes('wrong-password') || code.includes('invalid-credential') || code.includes('invalid-password')) {
        return { success: false, error: 'WRONG_PASSWORD' };
      }
      if (code.includes('popup-closed-by-user') || code.includes('cancelled-popup-request')) {
        return { success: false, error: 'REAUTH_CANCELLED' };
      }
      return { success: false, error: err?.message || 'FAILED' };
    }
  };

  const linkGoogleAndPasswordOnEmailCollision = async (
    expectedEmail: string,
    password: string,
  ): Promise<{ success: boolean; errorCode?: string }> => {
    try {
      const popupResult = await signInWithPopup(auth, googleProvider);
      const cu = popupResult.user;
      const expectedCanon = canonicalizeEmail(expectedEmail);
      const actualCanon = canonicalizeEmail(cu.email || '');
      if (!actualCanon || actualCanon !== expectedCanon) {
        await firebaseSignOut(auth).catch(() => {});
        return { success: false, errorCode: 'auth/email-mismatch-on-link' };
      }
      const providerIds = (cu.providerData || []).map((p) => p.providerId);
      if (!providerIds.includes('password') && password && password.length >= 6) {
        const cred = EmailAuthProvider.credential((cu.email || expectedEmail).trim(), password);
        await linkWithCredential(cu, cred).catch((linkErr) => {
          console.warn('Link password after Google collision notice:', linkErr);
        });
      }
      setIsGuestSession(false);
      safeRemoveItem('ngwe_guest_mode');
      setShowLoginModal(false);
      setUser(auth.currentUser);
      setEmailVerifiedState(Boolean(auth.currentUser?.emailVerified));
      void syncEmailRegistryForUser(auth.currentUser);
      return { success: true };
    } catch (err: any) {
      return { success: false, errorCode: err?.code || 'auth/unknown' };
    }
  };

  const linkGoogleToCurrentUser = async (): Promise<{ success: boolean; errorCode?: string }> => {
    const cu = auth.currentUser;
    if (!cu) return { success: false, errorCode: 'auth/user-not-found' };
    try {
      const res = await linkWithPopup(cu, googleProvider);
      const expectedCanon = canonicalizeEmail(cu.email || '');
      const googleEmail = res.user.providerData.find((p) => p.providerId === 'google.com')?.email || res.user.email || '';
      if (expectedCanon && googleEmail && canonicalizeEmail(googleEmail) !== expectedCanon) {
        console.warn('Linked Google email differs from account canonical email');
      }
      setUser(auth.currentUser);
      setEmailVerifiedState(Boolean(auth.currentUser?.emailVerified));
      void syncEmailRegistryForUser(auth.currentUser);
      return { success: true };
    } catch (err: any) {
      return { success: false, errorCode: err?.code || 'auth/unknown' };
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        userProfile,
        loading,
        authCheckTimedOut,
        isGuest: !user,
        isGuestSession,
        isSyncing,
        lastSyncedAt,
        syncError,
        isQuotaExhausted: isQuotaExhausted(),
        resumeNetworkFromQuota,
        isAdmin,
        showLoginModal,
        setShowLoginModal,
        loginWithGoogle,
        loginWithEmail,
        signupWithEmail,
        loginWithPasskey,
        resetPassword,
        setAccountPassword,
        continueAsGuest,
        logout,
        refreshUserProfile,
        claimFreeTrial,
        syncDataToCloud,
        clearAllCloudData,
        pullDataFromCloud,
        activeWorkspaceId,
        setActiveWorkspaceId,
        switchWorkspace,
        invitedWorkspaces,
        collaborators,
        addCollaborator,
        removeCollaborator,
        sharedWalletScopeOverrides,
        updateSharedWalletScopeOverride,
        reauthenticateCurrentUser,
        resendVerificationEmail,
        reloadCurrentUser,
        emailVerified: emailVerifiedState || Boolean(user?.emailVerified),
        pendingDeletionInfo,
        cancelAccountDeletion,
        deleteAccount,
        linkGoogleAndPasswordOnEmailCollision,
        linkGoogleToCurrentUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
