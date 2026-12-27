/**
 * First-party PostgreSQL Backend API Client (/api/v2/*)
 * Security invariants:
 * - Access JWT (Ed25519, 15m) held ONLY in RAM — never persisted in localStorage/sessionStorage.
 * - Refresh token stays strictly inside HttpOnly; Secure; SameSite=Strict cookie handled by the browser.
 * - Single-flight mutex wraps POST /api/v2/auth/refresh so parallel 401s never replay rotated tokens.
 */

const API_BASE = '/api/v2';

// Volatile RAM-only access token (never written to localStorage/sessionStorage!)
let memoryAccessToken: string | null = null;
let inFlightRefresh: Promise<string | null> | null = null;

export function getInMemoryAccessToken(): string | null {
  return memoryAccessToken;
}

export function isAccessTokenRefreshInFlight(): boolean {
  return inFlightRefresh !== null;
}

export function setInMemoryAccessToken(token: string | null): void {
  memoryAccessToken = token ? token.trim() : null;
}

export interface ApiError extends Error {
  status: number;
  code: string;
  details?: any;
}

function makeApiError(status: number, code: string, message?: string, details?: any): ApiError {
  const err = new Error(message || code) as ApiError;
  err.status = status;
  err.code = code;
  err.details = details;
  return err;
}

export async function refreshAccessTokenSingleFlight(): Promise<string | null> {
  if (inFlightRefresh) return inFlightRefresh;
  inFlightRefresh = (async () => {
    try {
      const res = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
      });
      if (!res.ok) {
        memoryAccessToken = null;
        return null;
      }
      const data = (await res.json()) as { accessToken?: string };
      memoryAccessToken = data.accessToken || null;
      return memoryAccessToken;
    } catch {
      return null;
    } finally {
      inFlightRefresh = null;
    }
  })();
  return inFlightRefresh;
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit & {
    skipAuth?: boolean;
    idempotencyKey?: string;
    stepupToken?: string;
    retryOn401?: boolean;
  } = {},
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (!options.skipAuth && memoryAccessToken) {
    headers.set('Authorization', `Bearer ${memoryAccessToken}`);
  }
  if (options.idempotencyKey) {
    headers.set('X-Idempotency-Key', options.idempotencyKey);
  }
  if (options.stepupToken) {
    headers.set('X-Stepup-Token', options.stepupToken);
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials: 'include',
  });

  if (res.status === 401 && !options.skipAuth && options.retryOn401 !== false) {
    const refreshed = await refreshAccessTokenSingleFlight();
    if (refreshed) {
      headers.set('Authorization', `Bearer ${refreshed}`);
      const retryRes = await fetch(`${API_BASE}${path}`, {
        ...options,
        headers,
        credentials: 'include',
      });
      const retryJson = await retryRes.json().catch(() => ({}));
      if (!retryRes.ok) {
        throw makeApiError(retryRes.status, retryJson.error || `HTTP_${retryRes.status}`, retryJson.message, retryJson);
      }
      return retryJson as T;
    }
  }

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw makeApiError(res.status, json.error || `HTTP_${res.status}`, json.message, json);
  }
  return json as T;
}

export interface ApiUserProfile {
  uid: string;
  accountUuid: string;
  email: string;
  displayName: string;
  photoURL: string | null;
  emailVerified: boolean;
  providers: string[];
  hasPassword: boolean;
  plan: 'free' | 'premium';
  premiumActivatedAt: string | null;
  premiumMonths: number | null;
  premiumExpiresAt: string | null;
  premiumCodeUsed: string | null;
  trialClaimed: boolean;
  trialClaimedAt: string | null;
  dailySpendingLimit: number;
  monthlySavingsTarget: number;
  savingsTargetEnabled?: boolean;
  customUnits?: string[];
  customGasStations?: string[];
  deletedCategoryIds?: string[];
  deletedBudgetIds?: string[];
  sharedWalletScopeOverrides?: Record<string, boolean>;
  preferredLang: 'my' | 'en' | 'th' | 'zh';
  pinEnabled: boolean;
  pinRequireOnStart: boolean;
  isAdmin: boolean;
  accountStatus: 'active' | 'pending_deletion' | 'archived' | 'purged';
  deletionRequestedAt: string | null;
  deletionScheduledFor: string | null;
  accountCreatedAt: string;
  invitedWorkspaces: Array<{
    uid: string;
    displayName: string;
    name?: string;
    sharedDocId?: string;
    include_in_member_totals?: boolean;
  }>;
}

export async function apiExchangeFirebase(idToken: string, preferredLang?: string) {
  const res = await apiRequest<{ accessToken: string; user: ApiUserProfile }>('/auth/exchange-firebase', {
    method: 'POST',
    skipAuth: true,
    retryOn401: false,
    body: JSON.stringify({ idToken, preferredLang }),
  });
  setInMemoryAccessToken(res.accessToken);
  return res;
}

export async function apiNativeRegister(email: string, password: string, displayName?: string, preferredLang?: string) {
  const res = await apiRequest<{ accessToken: string; user: ApiUserProfile }>('/auth/register', {
    method: 'POST',
    skipAuth: true,
    retryOn401: false,
    body: JSON.stringify({ email, password, displayName, preferredLang }),
  });
  setInMemoryAccessToken(res.accessToken);
  return res;
}

export async function apiNativeLogin(email: string, password: string) {
  const res = await apiRequest<{ accessToken: string; user: ApiUserProfile }>('/auth/login', {
    method: 'POST',
    skipAuth: true,
    retryOn401: false,
    body: JSON.stringify({ email, password }),
  });
  setInMemoryAccessToken(res.accessToken);
  return res;
}

export async function apiLogout(): Promise<void> {
  try {
    await apiRequest('/auth/logout', { method: 'POST', retryOn401: false });
  } finally {
    setInMemoryAccessToken(null);
  }
}

export async function apiGetMe(): Promise<{ user: ApiUserProfile }> {
  return apiRequest<{ user: ApiUserProfile }>('/auth/me');
}

export async function apiUpdateMe(patch: Record<string, any>) {
  return apiRequest<{ ok: boolean }>('/auth/me', { method: 'PATCH', body: JSON.stringify(patch) });
}

export async function apiSetServerPin(pin: string, requireOnStart = true) {
  return apiRequest<{ ok: boolean }>('/auth/pin/set', {
    method: 'POST',
    body: JSON.stringify({ pin, requireOnStart }),
  });
}

export async function apiVerifyServerPin(pin: string): Promise<{ valid: boolean }> {
  return apiRequest<{ valid: boolean }>('/auth/pin/verify', {
    method: 'POST',
    body: JSON.stringify({ pin }),
  });
}

export async function apiIssueStepUp(creds: { password?: string; firebaseIdToken?: string }) {
  return apiRequest<{ stepupToken: string; method: string; expiresInSeconds: number }>('/auth/stepup/password', {
    method: 'POST',
    body: JSON.stringify(creds),
  });
}

export async function apiSetPassword(newPassword: string, currentPassword?: string) {
  return apiRequest<{ ok: boolean }>('/auth/password/set', {
    method: 'POST',
    body: JSON.stringify({ newPassword, currentPassword }),
  });
}

export async function apiRequestAccountDeletion(confirmSoloSharedDelete: boolean, stepupToken: string) {
  return apiRequest<{ ok: boolean; deletionScheduledFor?: string; code?: string; blockedSharedWallets?: any[]; soloSharedWallets?: any[] }>(
    '/auth/account/delete-request',
    {
      method: 'POST',
      stepupToken,
      body: JSON.stringify({ confirmSoloSharedDelete }),
    },
  );
}

export async function apiCancelAccountDeletion() {
  return apiRequest<{ ok: boolean }>('/auth/account/cancel-deletion', { method: 'POST', body: '{}' });
}

export async function apiClaimTrial() {
  return apiRequest<{ ok: boolean; user: ApiUserProfile }>('/auth/account/trial-claim', {
    method: 'POST',
    body: '{}',
  });
}

export async function apiFetchJournal(params?: { startDate?: string; endDate?: string }) {
  const sp = new URLSearchParams();
  if (params?.startDate) sp.set('startDate', params.startDate);
  if (params?.endDate) sp.set('endDate', params.endDate);
  const qs = sp.toString() ? `?${sp.toString()}` : '';
  return apiRequest<{ entries: any[]; tombstones: string[] }>(`/domains/journal${qs}`);
}

export async function apiUpsertJournalEntry(entry: Record<string, any>) {
  return apiRequest<{ ok: boolean; id: string }>('/domains/journal/upsert', {
    method: 'POST',
    body: JSON.stringify(entry),
  });
}

export async function apiDeleteJournalEntry(id: string) {
  return apiRequest<{ ok: boolean; id: string }>(`/domains/journal/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function apiFetchLedgerState(workspaceId?: string | null) {
  const qs = workspaceId ? `?workspaceId=${encodeURIComponent(workspaceId)}` : '';
  return apiRequest<{
    wallets: any[];
    transactions: any[];
    categories: any[];
    budgets: any[];
    debts: any[];
    savingsPots: any[];
    shops: any[];
    vehicles: any[];
    fuelLogs: any[];
    vehicleMaintenance: any[];
    tirePressureLogs: any[];
    tombstones: any[];
    trialBalance: any[];
    accountPrefs?: {
      dailySpendingLimit: number;
      savingsTargetDefault: number;
      savingsTargetEnabled: boolean;
      customUnits: string[];
      customGasStations: string[];
      deletedCategoryIds: string[];
      deletedBudgetIds: string[];
      sharedWalletScopeOverrides: Record<string, boolean>;
    };
  }>(`/ledger/state${qs}`);
}

export async function apiPostTransaction(tx: any, idempotencyKey?: string) {
  const key = idempotencyKey || (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : undefined);
  return apiRequest<{ ok: boolean; id: string; idempotencyKey: string }>('/ledger/transactions', {
    method: 'POST',
    idempotencyKey: key,
    body: JSON.stringify(tx),
  });
}

export async function apiPostTransfer(payload: any) {
  return apiRequest<{ ok: boolean; outId: string; inId: string }>('/ledger/transfers', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function apiUpdateTransaction(id: string, tx: any) {
  return apiRequest<{ ok: boolean; id: string; supersededId: string }>(`/ledger/transactions/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(tx),
  });
}

export async function apiDeleteTransaction(id: string, workspaceId?: string | null) {
  const qs = workspaceId ? `?workspaceId=${encodeURIComponent(workspaceId)}` : '';
  return apiRequest<{ ok: boolean; voidedId: string; voidedPairId?: string | null }>(
    `/ledger/transactions/${encodeURIComponent(id)}${qs}`,
    { method: 'DELETE' },
  );
}

export async function apiSyncBatch(payload: { transactions?: any[]; deletedTransactionIds?: string[] }) {
  return apiRequest<{ ok: boolean; results: { inserted: number; skipped: number; voided: number } }>('/ledger/sync', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function apiFetchTrialBalance() {
  return apiRequest<{ balanced: boolean; totalDebits: string; totalCredits: string; entryCount: number; wallets: any[] }>(
    '/ledger/trial-balance',
  );
}

export async function apiAnchorMerkleBatch() {
  return apiRequest<{ empty: boolean; batch?: any; publicKeyPem?: string }>('/ledger/merkle/anchor', {
    method: 'POST',
    body: '{}',
  });
}

export async function apiFetchMerkleProofs() {
  return apiRequest<{ batches: any[]; publicKeyPem: string }>('/ledger/merkle-proofs');
}

export async function apiSignExportPayload(
  params: { kind: 'full_json' | 'csv' | 'xlsx' | 'pdf_statement'; sha256: string; recordCount: number; requireStepUp?: boolean },
  stepupToken?: string,
) {
  return apiRequest<{ statementId: string; issuedAt: string; keyId: string; signature: string; payload: string; publicKeyPem: string }>(
    '/ledger/export/sign',
    {
      method: 'POST',
      stepupToken,
      body: JSON.stringify(params),
    },
  );
}

export async function apiRedeemActivationCode(code: string) {
  return apiRequest<{ ok: boolean; months: number; premiumExpiresAt: string }>('/public/activation-codes/redeem', {
    method: 'POST',
    body: JSON.stringify({ code }),
  });
}
