import { Wallet, Transaction, Debt } from '../types';
import { convertToMMK } from './currency';
import { isReconcileTransaction } from './financialHealth'; // [v7.6.73] Reconcile lines are visible but never counted: calculateWalletLiveBalance skips them; the absorb lives in initialBalance.
import { fromMinorUnits, toMinorUnits } from './moneyMinor';

/**
 * Checks whether a transaction is an internal transfer between wallets.
 */
export function isTransferTransaction(tx: Transaction | Partial<Transaction> | undefined | null): boolean {
  if (!tx) return false;
  // Explicit false override
  if (tx.isTransfer === false) return false;

  // Explicit true flag
  if (tx.isTransfer === true) return true;

  // Check category (cat_transfer or transfer)
  if (typeof tx.category === 'string' && (tx.category === 'cat_transfer' || tx.category === 'transfer')) return true;

  // Check transaction ID prefix
  if (typeof tx.id === 'string' && (tx.id.startsWith('tx_tf_') || tx.id.startsWith('tf_'))) return true;

  // Check explicit note transfer tags
  if (typeof tx.note === 'string') {
    const n = tx.note.toLowerCase();
    if (
      tx.note.includes('[ငွေလွှဲ]') ||
      tx.note.includes('[ငွေလွှဲဝင်]') ||
      tx.note.includes('[ငွေလွှဲထွက်]') ||
      n.includes('[transfer]') ||
      n.includes('[transfer in]') ||
      n.includes('[transfer out]')
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Options for isWalletMatch.
 */
export interface IsWalletMatchOptions {
  /**
   * Allow name-based matching (case-insensitive exact + bounded
   * substring fuzzy). Default: false. Reserved for the LEGACY repair
   * path (resolveTransactionWallet note-based fallbacks) where the
   * target string is a wallet display name extracted from an old
   * transaction note, not a stable identifier.
   */
  allowNameMatch?: boolean;
}

/**
 * Checks whether a wallet matches a target identifier (or, optionally,
 * a display name).
 *
 * [v6.12.0 S5] Default (strict) mode matches ONLY by stable IDs:
 *   - wallet.id
 *   - wallet.originalId
 *   - wallet.sharedDocId
 *   - shared_<uid>_<id> prefix stripping (still ID-based)
 *
 * Prevents two wallets with the same display name (e.g. duplicate
 * "Cash") from aliasing each other's transactions.
 *
 * Name matching (exact case-insensitive + bounded substring fuzzy) is
 * opt-in via { allowNameMatch: true }, and is only used by the legacy
 * repair path.
 */
/**
 * Effective include-in-totals for ONE wallet, for THIS viewer: for a shared
 * wallet the viewer's own scope override (keyed by shared doc id, then the
 * wallet id) wins when set; otherwise the wallet's includeInTotals. Own
 * wallets use includeInTotals as before. Same key rule as the Dashboard's
 * inline effectiveIncludeInTotals (v7.5.56).
 */
export function effectiveIncludeInTotals(
  wallet: Wallet,
  scopeOverrides?: Record<string, boolean>
): boolean {
  if (wallet.isSharedFromOther || (wallet.sharedWith && wallet.sharedWith.length > 0)) {
    const key = wallet.sharedDocId || wallet.originalId || wallet.id;
    const ov = scopeOverrides?.[key] ?? scopeOverrides?.[wallet.id];
    if (typeof ov === 'boolean') return ov;
  }
  return wallet.includeInTotals !== false;
}

export function isWalletMatch(
  wallet: Wallet,
  targetWalletId: string | undefined | null,
  options: IsWalletMatchOptions = {}
): boolean {
  if (!wallet || !targetWalletId) return false;
  const target = targetWalletId.trim();
  if (!target) return false;

  // 1. Strict ID-based matches (always on)
  if (wallet.id === target) return true;
  if (wallet.originalId && wallet.originalId === target) return true;
  if (wallet.sharedDocId && wallet.sharedDocId === target) return true;

  // 2. shared_<uid>_<id> prefix stripping (still ID-based)
  if (target.startsWith('shared_')) {
    const rawTarget = target.replace(/^shared_[^_]+_/, '');
    if (
      wallet.id === rawTarget ||
      (wallet.originalId && wallet.originalId === rawTarget) ||
      (wallet.sharedDocId && wallet.sharedDocId === rawTarget)
    ) {
      return true;
    }
    const strippedOnce = target.replace(/^shared_/, '');
    if (wallet.id === strippedOnce || wallet.sharedDocId === strippedOnce) {
      return true;
    }
  }

  if (wallet.id.startsWith('shared_')) {
    const rawWalletId = wallet.id.replace(/^shared_[^_]+_/, '');
    if (target === rawWalletId || (wallet.originalId && target === wallet.originalId)) {
      return true;
    }
    const strippedOnce = wallet.id.replace(/^shared_/, '');
    if (target === strippedOnce) return true;
  }

  if (
    wallet.sharedDocId &&
    (wallet.sharedDocId.endsWith('_' + target) || wallet.sharedDocId === target)
  ) {
    return true;
  }

  if (wallet.id && (target.endsWith('_' + wallet.id) || target === 'shared_' + wallet.id)) {
    return true;
  }
  if (
    wallet.originalId &&
    (target.endsWith('_' + wallet.originalId) || target === 'shared_' + wallet.originalId)
  ) {
    return true;
  }

  // 3. Name-based matches (opt-in legacy only)
  if (options.allowNameMatch) {
    const cleanTarget = target.toLowerCase();
    const wName = (wallet.name || '').trim().toLowerCase();
    const wNameEn = (wallet.nameEn || '').trim().toLowerCase();

    if (wName && wName === cleanTarget) return true;
    if (wNameEn && wNameEn === cleanTarget) return true;

    // Bounded substring fuzzy — only when target looks like a human
    // name, not an ID/GUID.
    const isTargetAnId =
      cleanTarget.includes('_') ||
      cleanTarget.startsWith('wallet') ||
      cleanTarget.startsWith('tx') ||
      /\d{4,}/.test(cleanTarget);
    if (!isTargetAnId) {
      if (
        wName &&
        wName.length >= 3 &&
        cleanTarget.length > 5 &&
        wName.includes(cleanTarget)
      ) {
        return true;
      }
      if (
        wNameEn &&
        wNameEn.length >= 3 &&
        cleanTarget.length > 5 &&
        wNameEn.includes(cleanTarget)
      ) {
        return true;
      }
    }
  }

  return false;
}

// [v7.6.21] B-17 consolidation: the one shared-wallet predicate.
// Nine copies (components, hooks, inline Booleans) all computed the
// same thing — shared TO me (isSharedFromOther) or shared OUT by me
// (a non-empty sharedWith list). Null/undefined wallets are not
// shared; every call site's existence guard is preserved by
// accepting them here.
export function isSharedWallet(wallet: Wallet | undefined | null): boolean {
  return !!wallet && (!!wallet.isSharedFromOther || !!(wallet.sharedWith && wallet.sharedWith.length > 0));
}

// [v7.6.21] B-18 consolidation: the one scope check for a
// transaction. Three identical copies (CategorySpendingTrendLineChart,
// MonthlySummaryChart, ItemPriceAnalyticsView) each looked the
// transaction's wallet up, kept unknown wallets, and otherwise asked
// effectiveIncludeInTotals with the viewer's scope overrides.
export function isScopedTx(
  walletMap: Map<string, Wallet>,
  wallets: Wallet[],
  sharedWalletScopeOverrides: Record<string, boolean> | undefined,
  t: Transaction,
): boolean {
  const w = walletMap.get(t.walletId) || wallets.find((wall) => isWalletMatch(wall, t.walletId));
  return !w || effectiveIncludeInTotals(w, sharedWalletScopeOverrides);
}

// [v7.6.21] B-16 consolidation: the one transaction-to-MMK
// conversion. Eight identical copies converted a transaction (or one
// split slice) through its wallet's currency/rate, falling back from
// the wallet map to an isWalletMatch scan. The two call patterns are
// both preserved: convertTxToMMK(map, wallets, t) converts t.amount,
// convertTxToMMK(map, wallets, t, amount) converts the given amount.
export function convertTxToMMK(
  walletMap: Map<string, Wallet>,
  wallets: Wallet[],
  t: Transaction,
  amount: number = t.amount,
): number {
  let w = walletMap.get(t.walletId);
  if (!w) w = wallets.find((wall) => isWalletMatch(wall, t.walletId));
  return convertToMMK(amount, w?.currency, w?.exchangeRate);
}

/**
 * Builds a comprehensive lookup map that maps all possible alias IDs for each wallet
 * (w.id, w.originalId, w.sharedDocId, stripped IDs, names) to the Wallet instance.
 */
export function buildWalletMap(wallets: Wallet[]): Map<string, Wallet> {
  const map = new Map<string, Wallet>();
  wallets.forEach((w) => {
    map.set(w.id, w);
    if (w.name) {
      map.set(w.name, w);
      map.set(w.name.trim().toLowerCase(), w);
    }
    if (w.nameEn) {
      map.set(w.nameEn, w);
      map.set(w.nameEn.trim().toLowerCase(), w);
    }
    if (w.originalId) map.set(w.originalId, w);
    if (w.sharedDocId) {
      map.set(w.sharedDocId, w);
      map.set(`shared_${w.sharedDocId}`, w);
      if (w.sharedDocId.includes('_')) {
        const parts = w.sharedDocId.split('_');
        if (parts.length >= 2) {
          const docRawId = parts.slice(1).join('_');
          map.set(docRawId, w);
        }
      }
    }
    if (w.ownerUid && w.id) {
      map.set(`${w.ownerUid}_${w.id}`, w);
      map.set(`shared_${w.ownerUid}_${w.id}`, w);
    }
    if (w.id.startsWith('shared_')) {
      const stripped = w.id.replace(/^shared_[^_]+_/, '');
      map.set(stripped, w);
      map.set(w.id.replace(/^shared_/, ''), w);
    }
  });
  return map;
}

/**
 * Intelligently resolves the target wallet for a transaction based on:
 * 1. Direct wallet ID / alias match
 * 2. Transfer-in logic (destination wallet is the non-sender wallet)
 * 3. Transfer-out logic (source wallet is the non-recipient wallet)
 * 4. Default fallback wallet
 */
export function resolveTransactionWallet(
  txWalletId: string | undefined | null,
  wallets: Wallet[],
  walletMap?: Map<string, Wallet>,
  tx?: Partial<Transaction>
): Wallet | undefined {
  if (wallets.length === 0) return undefined;
  const map = walletMap || buildWalletMap(wallets);

  // 1. ALWAYS prioritize direct valid txWalletId matching FIRST
  if (txWalletId) {
    // [v6.12.0 S5] Strict ID-first resolution — no name shortcut.
    const directIdMatch =
      wallets.find((w) => w.id === txWalletId) ||
      wallets.find((w) => w.originalId === txWalletId) ||
      wallets.find((w) => w.sharedDocId === txWalletId);
    if (directIdMatch) return directIdMatch;

    // Strict isWalletMatch (handles shared_<uid>_<id> stripping etc.)
    const strictMatch = wallets.find((w) => isWalletMatch(w, txWalletId));
    if (strictMatch) return strictMatch;

    // Legacy fallback — name matching only for historical data
    const legacyMatch = wallets.find((w) =>
      isWalletMatch(w, txWalletId, { allowNameMatch: true })
    );
    if (legacyMatch) return legacyMatch;
  }

  const note = tx?.note || '';
  const isTransfer = tx ? isTransferTransaction(tx) : false;

  // 2. Fallback transfer note parsing only if txWalletId is missing or invalid
  if (isTransfer && (tx?.transferType === 'transfer_in' || tx?.type === 'income' || note.includes('[ငွေလွှဲဝင်]'))) {
    let senderWallet: Wallet | undefined = undefined;
    for (const w of wallets) {
      if ((w.name && note.includes(w.name)) || (w.nameEn && note.includes(w.nameEn))) {
        senderWallet = w;
        break;
      }
    }
    if (!senderWallet) {
      const senderMatch = note.match(/⬅\s*([^\s(]+)/);
      if (senderMatch) {
        // [v6.12.0 S5] Legacy path — senderMatch[1] is a name from the note.
        senderWallet = wallets.find((w) =>
          isWalletMatch(w, senderMatch[1], { allowNameMatch: true })
        );
      }
    }
    const recipientWallet = wallets.find((w) => !senderWallet || w.id !== senderWallet.id) || wallets[1] || wallets[0];
    return recipientWallet;
  }

  if (isTransfer && (tx?.transferType === 'transfer_out' || tx?.type === 'expense' || note.includes('[ငွေလွှဲထွက်]'))) {
    let targetWallet: Wallet | undefined = undefined;
    for (const w of wallets) {
      if ((w.name && note.includes(w.name)) || (w.nameEn && note.includes(w.nameEn))) {
        targetWallet = w;
        break;
      }
    }
    if (!targetWallet) {
      const targetMatch = note.match(/➔\s*([^\s(]+)/);
      if (targetMatch) {
        // [v6.12.0 S5] Legacy path — targetMatch[1] is a name from the note.
        targetWallet = wallets.find((w) =>
          isWalletMatch(w, targetMatch[1], { allowNameMatch: true })
        );
      }
    }
    const senderWallet = wallets.find((w) => !targetWallet || w.id !== targetWallet.id) || wallets[0];
    return senderWallet;
  }

  // 3. Fallback to default or first wallet
  return wallets.find((w) => w.isDefault) || wallets[0];
}

/**
 * Repairs any orphaned or mismatched wallet IDs on all transactions.
 */
export function repairOrphanedTransactions(
  transactions: Transaction[],
  wallets: Wallet[]
): { repaired: Transaction[]; hasChanges: boolean } {
  if (wallets.length === 0 || transactions.length === 0) {
    return { repaired: transactions, hasChanges: false };
  }

  let hasChanges = false;
  const walletMap = buildWalletMap(wallets);

  const repaired = transactions.map((t) => {
    let updatedTx = { ...t };
    const isTransfer = isTransferTransaction(t);

    if (isTransfer) {
      if (t.isTransfer !== true) {
        updatedTx.isTransfer = true;
        hasChanges = true;
      }
      if (!t.transferType) {
        if (t.type === 'income' || (t.note && t.note.includes('[ငွေလွှဲဝင်]'))) {
          updatedTx.transferType = 'transfer_in';
          hasChanges = true;
        } else if (t.type === 'expense' || (t.note && t.note.includes('[ငွေလွှဲထွက်]'))) {
          updatedTx.transferType = 'transfer_out';
          hasChanges = true;
        }
      }
    } else {
      if (t.isTransfer !== false) {
        updatedTx.isTransfer = false;
        hasChanges = true;
      }
      if (t.transferType !== undefined) {
        delete updatedTx.transferType;
        hasChanges = true;
      }
      if (t.transferToWalletId !== undefined) {
        delete updatedTx.transferToWalletId;
        hasChanges = true;
      }
    }

    // Only assign a fallback wallet if t.walletId is completely missing or blank
    if (!t.walletId || t.walletId.trim() === '') {
      const resolvedWallet = resolveTransactionWallet(t.walletId, wallets, walletMap, t);
      if (resolvedWallet) {
        updatedTx.walletId = resolvedWallet.id;
        hasChanges = true;
      }
    }

    return updatedTx;
  });

  return { repaired, hasChanges };
}

/**
 * Returns a Set containing all possible alias IDs for the provided wallets.
 */
export function getMatchingWalletIds(wallets: Wallet[]): Set<string> {
  const ids = new Set<string>();
  wallets.forEach((w) => {
    ids.add(w.id);
    if (w.originalId) ids.add(w.originalId);
    if (w.sharedDocId) {
      ids.add(w.sharedDocId);
      ids.add(`shared_${w.sharedDocId}`);
      if (w.sharedDocId.includes('_')) {
        const parts = w.sharedDocId.split('_');
        if (parts.length >= 2) {
          ids.add(parts.slice(1).join('_'));
        }
      }
    }
    if (w.ownerUid && w.id) {
      ids.add(`${w.ownerUid}_${w.id}`);
      ids.add(`shared_${w.ownerUid}_${w.id}`);
    }
    if (w.id.startsWith('shared_')) {
      ids.add(w.id.replace(/^shared_[^_]+_/, ''));
      ids.add(w.id.replace(/^shared_/, ''));
    }
  });
  return ids;
}

/**
 * Computes the real-time balance for a given wallet by factoring in:
 * 1. The wallet's initial starting balance (initialBalance, if defined, or base balance)
 * 2. Income transactions assigned to this wallet (+)
 * 3. Expense transactions assigned to this wallet (-)
 * 4. Transfer in / out movements
 * 5. Standalone unlinked debts/repayments (avoiding double-counting automated transaction records)
 */
export function calculateWalletLiveBalance(
  wallet: Wallet,
  transactions: Transaction[] = [],
  _debts: Debt[] = [],
  _allWallets?: Wallet[]
): number {
  // 1. Initial Opening Balance Base
  let openingBalance = 0;
  if (wallet.initialBalance !== undefined && !isNaN(Number(wallet.initialBalance))) {
    openingBalance = Number(wallet.initialBalance);
  } else if (wallet.id === 'cash') {
    openingBalance = 0;
  } else {
    // For legacy wallets without explicit initialBalance:
    // If transactions already exist for this wallet, assume openingBalance is 0 unless specified,
    // to prevent double-counting existing balance with transactions.
    const hasTxs = transactions && transactions.some((t) => isWalletMatch(wallet, t.walletId));
    openingBalance = hasTxs ? 0 : (Number(wallet.balance) || 0);
  }

  // [v7.6.75 1-F1] Transfer-pair mate detection, computed ONCE for
  // the whole list: a transfer leg whose mate leg is also present
  // must be counted through its OWN walletId only. The old code
  // applied the transferToWalletId (else-if) branch as well, so an
  // entry-form pair was counted TWICE in each wallet (out leg via
  // walletId + in leg via transferToWalletId on cash, and the mirror
  // image on bank). The else-if branch stays for a SINGLE-leg
  // transfer only: a leg with no mate in the list still moves the
  // other wallet. Mate shapes, all seen in the wild:
  //   (a) cross-referenced ids — the save paths stamp
  //       out.transferPairId = in.id and in.transferPairId = out.id
  //       (useTransactionHandlers / useWalletHandlers);
  //   (b) a shared pair id carried by both legs (the review seed
  //       shape: both legs carry transferPairId 'pair1');
  //   (c) a one-sided pointer — one leg's transferPairId names the
  //       other leg's id. A self-pointer (transferPairId === own id)
  //       is never a mate on its own.
  const transferIdSet = new Set<string>();
  const pairIdCounts = new Map<string, number>();
  for (const t of transactions || []) {
    if (!isTransferTransaction(t)) continue;
    if (typeof t.id === 'string' && t.id) transferIdSet.add(t.id);
    if (typeof t.transferPairId === 'string' && t.transferPairId) {
      pairIdCounts.set(t.transferPairId, (pairIdCounts.get(t.transferPairId) || 0) + 1);
    }
  }
  const hasMateLeg = (t: Transaction): boolean => {
    const pid = t.transferPairId;
    // (a) this leg names its mate's id, and that id is a transfer leg.
    if (pid && pid !== t.id && transferIdSet.has(pid)) return true;
    // (c) another transfer leg names this leg's id.
    const refsToSelf = pairIdCounts.get(t.id) || 0;
    if (refsToSelf > (pid === t.id ? 1 : 0)) return true;
    // (b) two or more transfer legs carry the same pair id.
    if (pid && (pairIdCounts.get(pid) || 0) >= 2) return true;
    return false;
  };

  // 2. Transactions strictly matched to this specific wallet (သူ့ Wallet နဲ့သူ).
  // Amounts are summed as integer minor units so 0.1 + 0.2 cannot drift.
  const txMinor = (transactions || []).reduce((sum, t) => {
    // [v7.6.73] Reconcile lines are visible but never counted, at the
    // same gate that already excludes transfers. A record whose note
    // merely contains [စာရင်းညှိ] but whose category is not
    // cat_reconcile is NOT excluded (the predicate reads the primary
    // category only, by design — see isReconcileTransaction).
    if (isReconcileTransaction(t)) return sum;
    const amt = toMinorUnits(t.amount);
    const isTransfer = isTransferTransaction(t);

    if (isTransfer) {
      if (isWalletMatch(wallet, t.walletId)) {
        if (t.transferType === 'transfer_in' || t.type === 'income') return sum + amt;
        if (t.transferType === 'transfer_out' || t.type === 'expense') return sum - amt;
      } else if (
        t.transferToWalletId &&
        isWalletMatch(wallet, t.transferToWalletId) &&
        // [v7.6.75 1-F1] Only a mate-less (single-leg) transfer moves
        // the other wallet through transferToWalletId. When the mate
        // leg is present it carries this wallet in its own walletId,
        // and the walletId branch above (on the mate leg) already
        // applies the movement exactly once.
        !hasMateLeg(t)
      ) {
        if (t.transferType === 'transfer_out' || t.type === 'expense') return sum + amt;
        if (t.transferType === 'transfer_in' || t.type === 'income') return sum - amt;
      }
      return sum;
    }

    // Direct match: Only transactions assigned to this wallet affect its balance
    if (isWalletMatch(wallet, t.walletId)) {
      return sum + (t.type === 'income' ? amt : -amt);
    }

    return sum;
  }, 0);

  return fromMinorUnits(toMinorUnits(openingBalance) + txMinor);
}

/**
 * Returns a new list of wallets where each wallet's balance is dynamically synchronized with all transaction records.
 */
export function syncWalletsWithTransactions(
  wallets: Wallet[],
  transactions: Transaction[],
  debts: Debt[] = []
): Wallet[] {
  return wallets.map((w) => {
    const liveBalance = calculateWalletLiveBalance(w, transactions, debts, wallets);
    const initial =
      w.initialBalance !== undefined && !isNaN(Number(w.initialBalance))
        ? Number(w.initialBalance)
        : w.id === 'cash'
        ? 0
        : (transactions.some((t) => isWalletMatch(w, t.walletId)) ? 0 : (Number(w.balance) || 0));

    if (w.balance !== liveBalance || w.initialBalance !== initial) {
      return { ...w, initialBalance: initial, balance: liveBalance };
    }
    return w;
  });
}

