import type { Dispatch, SetStateAction } from 'react';
import { useEffect, useRef } from 'react';
import { deleteField, doc, updateDoc } from 'firebase/firestore';
import { db, safeSetDoc, safeDeleteDoc, isQuotaExhausted } from '../lib/firebase';
import { safeSetItem } from '../utils/storage';
import { generateEntityId } from '../utils/identity';
import { syncQueue } from '../lib/syncQueue';
import { markTxDeleted, unmarkTxDeleted, markVehicleLogDeleted } from '../utils/deletedMarkers';
import { getCollaboratorPermissions } from '../utils/permissions';
import { getLocalDateString } from '../utils/dateUtils';
// [v7.5.93] Multi-row vehicle service entries: one maintenance record
// per distinct row service type, each with its own cost + title.
import { applyLaborCostToRowGroups, groupServiceRowsByType, resolvePerTypeTitle } from '../utils/vehicleServiceRows';
import { isWalletMatch, isSharedWallet } from '../utils/walletBalance';
// [v7.6.07 D1] Clearing splits on edit: a merge write keeps an
// omitted `splits` field, so had-splits → now-none edits write
// `splits: []` (see shouldClearSplits) instead of omitting the key.
import { shouldClearSplits } from '../utils/transactionSplits';
// [v7.6.64 repair] Pure next-state for one deletion (record + paired
// transfer leg, from the CURRENT list) — the bulk handler threads
// it so a second deletion can never resurrect the first.
import { nextTransactionsAfterDelete, removeDeletedIds } from '../utils/transactionDelete';
// [v7.6.45] Single vehicle-name rule (no "Starex ()" when the plate
// is empty) + the shared fuel auto-note builder.
import { buildFuelAutoNote, formatVehicleDisplayName } from '../utils/vehicleNames';
import {
  saveSharedWalletTransaction,
  deleteSharedWalletTransaction,
  getSharedWalletDocId,
  // [v7.5.56] Provided by the shared-wallet service worker — recomputes
  // a shared wallet's stored balance from its cloud transactions.
  // Do NOT reimplement here; this import fails until that worker lands it.
  recomputeSharedWalletBalance,
} from '../lib/sharedWalletService';
import type {
  Category,
  Debt,
  FuelLog,
  PlanLimits,
  PlanType,
  TirePressureLog,
  Transaction,
  TransactionType,
  Vehicle,
  VehicleLinkData,
  VehicleMaintenance,
  Wallet,
} from '../types';
import type { Lang } from '../utils/i18n';
import { nameOf, pick, pickTpl } from '../utils/i18nText';

interface UseTransactionHandlersParams {
  user: { uid: string; email?: string | null; displayName?: string | null } | null;
  activeWorkspaceId: string | null | undefined;
  plan: PlanType;
  limits: PlanLimits;
  lang: Lang;
  showToast: (msg: string) => void;
  showUndoToast: (msg: string, onUndo: () => void, duration?: number) => void;
  setIsTxModalOpen: (open: boolean) => void;
  setIsAuthModalOpen: (open: boolean) => void;
  setIsPremiumModalOpen: (open: boolean) => void;
  setShowPremiumTxLimitNotice: (show: boolean) => void;
  setIsDebtModalOpen: (open: boolean) => void;
  setTxModalInitialType: (t: TransactionType) => void;
  setTxModalInitialWalletId: (id: string | undefined) => void;
  setTxModalInitialModel: (m: 'general' | 'fuel' | 'vehicle_service') => void;
  editingTransaction: Transaction | null;
  setEditingTransaction: (t: Transaction | null) => void;
  setDuplicatingTransaction: (t: Transaction | null) => void;
  transactions: Transaction[];
  setTransactions: Dispatch<SetStateAction<Transaction[]>>;
  debts: Debt[];
  wallets: Wallet[];
  computedWallets: Wallet[];
  categories: Category[];
  vehicles: Vehicle[];
  fuelLogs: FuelLog[];
  setFuelLogs: Dispatch<SetStateAction<FuelLog[]>>;
  vehicleMaintenance: VehicleMaintenance[];
  setVehicleMaintenance: Dispatch<SetStateAction<VehicleMaintenance[]>>;
  tirePressureLogs: TirePressureLog[];
  setTirePressureLogs: Dispatch<SetStateAction<TirePressureLog[]>>;
  setCloudTxIds: Dispatch<SetStateAction<Set<string>>>;
  handleSaveVehicle: (vehicle: Vehicle) => void;
  // [phase4] In-app guest sign-in prompt (replaces blocking window.confirm).
  onPromptGuestSignIn?: (message: string) => void;
  // [v7.6.69] The ONE global wallet pick (App): when a wallet is picked,
  // the edit form opens on the PICKED wallet even when the record
  // belongs to another wallet (saving moves the record — ordered
  // behavior). Undefined = no pick = edit keeps the record's wallet.
  globalSingleWalletId?: string;
}

export function useTransactionHandlers({
  user,
  activeWorkspaceId,
  plan,
  limits,
  lang,
  showToast,
  showUndoToast,
  setIsTxModalOpen,
  setIsAuthModalOpen,
  setIsPremiumModalOpen,
  setShowPremiumTxLimitNotice,
  setIsDebtModalOpen,
  setTxModalInitialType,
  setTxModalInitialWalletId,
  setTxModalInitialModel,
  editingTransaction,
  setEditingTransaction,
  setDuplicatingTransaction,
  transactions,
  setTransactions,
  debts,
  wallets,
  computedWallets,
  categories,
  vehicles,
  fuelLogs,
  setFuelLogs,
  vehicleMaintenance,
  setVehicleMaintenance,
  tirePressureLogs,
  setTirePressureLogs,
  setCloudTxIds,
  handleSaveVehicle,
  onPromptGuestSignIn,
  globalSingleWalletId,
}: UseTransactionHandlersParams) {

  const transactionsRef = useRef(transactions);
  const fuelLogsRef = useRef(fuelLogs);
  const vehicleMaintenanceRef = useRef(vehicleMaintenance);
  const tirePressureLogsRef = useRef(tirePressureLogs);
  transactionsRef.current = transactions;
  fuelLogsRef.current = fuelLogs;
  vehicleMaintenanceRef.current = vehicleMaintenance;
  tirePressureLogsRef.current = tirePressureLogs;
  const pendingDeleteTimersRef = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const pendingDeleteIdsRef = useRef(new Set<string>());
  const pendingDeleteTokensRef = useRef(new Map<string, string>());
  const deleteScope = `${user?.uid || 'guest'}:${activeWorkspaceId || ''}`;
  const liveDeleteScopeRef = useRef(deleteScope);
  liveDeleteScopeRef.current = deleteScope;
  const deleteScopeRef = useRef(deleteScope);

  useEffect(() => {
    if (deleteScopeRef.current === deleteScope) return;
    const hadPendingDeletes = pendingDeleteTimersRef.current.size > 0;
    pendingDeleteTimersRef.current.forEach((timer) => clearTimeout(timer));
    pendingDeleteTimersRef.current.clear();
    pendingDeleteIdsRef.current.clear();
    pendingDeleteTokensRef.current.clear();
    deleteScopeRef.current = deleteScope;
    if (hadPendingDeletes) {
      showToast(pick(
        'အကောင့် သို့မဟုတ် Workspace ပြောင်းသွားသဖြင့် စောင့်နေသော ဖျက်ခြင်းကို ပယ်ဖျက်လိုက်ပါသည်။',
        'Pending deletions were cancelled because the account or workspace changed.',
        lang,
      ));
    }
  }, [deleteScope]);

  useEffect(() => () => {
    pendingDeleteTimersRef.current.forEach((timer) => clearTimeout(timer));
    pendingDeleteTimersRef.current.clear();
    pendingDeleteIdsRef.current.clear();
    pendingDeleteTokensRef.current.clear();
  }, []);

  // [v7.5.55] safe* Firestore helpers return false when the write did not
  // land (they enqueue a retry in the sync queue, so local data is safe).
  // Surface that as a "cloud save pending" notice instead of a silent
  // false success.
  const cloudPendingMsg =
    pick('☁️ Cloud သို့ သိမ်းဆည်းခြင်း ခေတ္တမရသေးပါ — အင်တာနက်ရလျှင် အလိုအလျောက် ထပ်တင်ပါမည်', '☁️ Cloud save is pending — it will retry automatically when you are back online', lang);
  const persistDoc = (ref: any, data: any, options?: any) => {
    safeSetDoc(ref, data, options).then((ok) => {
      if (ok === false) showToast(cloudPendingMsg);
    }).catch(() => {});
  };
  const deleteDocChecked = (ref: any) => {
    safeDeleteDoc(ref).then((ok) => {
      if (ok === false && liveDeleteScopeRef.current === deleteScope) showToast(cloudPendingMsg);
    }).catch(() => {});
  };

  // [v7.5.56] Shared-wallet helpers (A1–A9).
  const creatorName = user?.displayName || user?.email?.split('@')[0] || '';
  // I own a wallet when it is not shared TO me (my own wallet, even one
  // I shared out) — or when the shared doc names me as owner.
  const isWalletOwner = (w?: Wallet | null): boolean =>
    !w || !w.isSharedFromOther || !w.ownerUid || w.ownerUid === user?.uid;
  const sharedFailMsg =
    pick('⚠️ မျှဝေထားသော ပိုက်ဆံအိတ်သို့ Cloud သို့ သိမ်းဆည်း၍ မရပါ — အင်တာနက်ရလျှင် အလိုအလျောက် ထပ်တင်ပါမည်', '⚠️ Could not save to the shared wallet cloud — it will retry automatically when you are back online', lang);
  const randomSuffix = () => Math.random().toString(36).slice(2, 8);

  // [v7.5.56 A2] Creator-or-owner gate. Owners always pass. A collaborator
  // passes only for their own txs (createdBy === uid); legacy txs with no
  // createdBy fall back to the per-type permission check.
  const canActOnTx = (
    wallet: Wallet | null | undefined,
    tx: Transaction,
    type: TransactionType,
    action: 'edit' | 'delete'
  ): boolean => {
    if (!isWalletOwner(wallet) && tx.createdBy && user?.uid && tx.createdBy !== user.uid) return false;
    const perms = getCollaboratorPermissions(wallet, user?.email, user?.uid);
    if (action === 'edit') return type === 'income' ? perms.canEditIncome : perms.canEditExpense;
    return type === 'income' ? perms.canDeleteIncome : perms.canDeleteExpense;
  };
  const denyEditMsg = (type: TransactionType) =>
    lang === 'my'
      ? `⚠️ ဤ Wallet ပိုင်ရှင်မှ ${type === 'income' ? 'ဝင်ငွေ' : 'ထွက်ငွေ'} ပြင်ဆင်ခွင့် ပိတ်ထားပါသည် (သို့မဟုတ် သင်ဖန်တီးထားသော မှတ်တမ်းမဟုတ်ပါ)`
      : 'Permission denied: wallet owner has disabled transaction editing (or this is not a record you created)';

  // [v7.5.56 A9] Shared-write retry via the queue worker's helpers
  // (src/lib/syncQueue.ts), which call the sharedWallets entity type:
  //   syncQueue.enqueueSharedWalletTx(sharedDocId, tx, user.uid)
  //     → enqueue('sharedWallets', `${sharedDocId}/transactions/${tx.id}`,
  //         'upsert', ownerUid, { ...tx, walletId: sharedDocId })
  //   syncQueue.enqueueSharedWalletTxDelete(sharedDocId, tx.id, user.uid)
  //     → enqueue('sharedWallets', `${sharedDocId}/transactions/${tx.id}`,
  //         'delete', ownerUid)
  // Do NOT hand-roll the entityId: the processor parses the
  // `docId/transactions/txId` path form.
  const enqueueSharedTxRetry = (tx: Transaction, sharedDocId: string, operation: 'upsert' | 'delete') => {
    if (!user?.uid || !sharedDocId || !tx?.id) return;
    if (operation === 'delete') {
      syncQueue.enqueueSharedWalletTxDelete(sharedDocId, tx.id, user.uid);
    } else {
      syncQueue.enqueueSharedWalletTx(sharedDocId, { ...tx, sharedDocId, walletId: sharedDocId }, user.uid);
    }
  };

  // [v7.5.56 A3/A6] Save one tx to its shared wallet, check the result,
  // then recompute the stored shared balance from the cloud state.
  // postBalance is the balance AFTER this tx's effect — never a
  // pre-edit / pre-delete balance. Returns false when the cloud write
  // did not land (caller toasts + the retry is already enqueued).
  const saveSharedTxChecked = async (wallet: Wallet, tx: Transaction, postBalance: number): Promise<boolean> => {
    if (!user?.uid) return false;
    const sharedDocId = getSharedWalletDocId(wallet, user.uid);
    const ok = await saveSharedWalletTransaction(wallet.id, tx, sharedDocId, user.uid);
    if (!ok) {
      enqueueSharedTxRetry(tx, sharedDocId, 'upsert');
      return false;
    }
    const recomputed = await recomputeSharedWalletBalance(sharedDocId);
    if (!recomputed) return false;
    return true;
  };
  const deleteSharedTxChecked = async (wallet: Wallet, txId: string, postBalance: number): Promise<boolean> => {
    if (!user?.uid) return false;
    const sharedDocId = getSharedWalletDocId(wallet, user.uid);
    const ok = await deleteSharedWalletTransaction(wallet.id, txId, postBalance, sharedDocId, user.uid);
    if (!ok) {
      enqueueSharedTxRetry({ id: txId } as Transaction, sharedDocId, 'delete');
      return false;
    }
    const recomputed = await recomputeSharedWalletBalance(sharedDocId);
    if (!recomputed) return false;
    return true;
  };
  // Signed effect of a tx on its wallet balance (+income, −expense).
  const txEffect = (t: Transaction): number => (t.type === 'income' ? t.amount : -t.amount);

  // [v7.5.55] Decision 1 — transaction limit window (v7.5.68: BOTH
  // Guest and Free are per CALENDAR MONTH — user decision 2026-11-06:
  // Guest 15, Free 150 per month): count transactions dated within
  // the window (local YYYY-MM-DD compare).
  // The count blocks the moment it reaches the CURRENT plan's
  // maxTransactions (guest 15, free 150), even if reached in 10 days.
  // [v7.5.56 A8] A tx counts toward MY plan limit iff I created it
  // (legacy txs with no createdBy still count) AND its wallet is mine
  // or a shared wallet I own. A collaborator's tx in someone else's
  // shared wallet never counts toward my limit.
  const countsTowardMyLimit = (t: Transaction): boolean => {
    if (user?.uid && t.createdBy && t.createdBy !== user.uid) return false;
    const w =
      wallets.find((x) => isWalletMatch(x, t.walletId)) ||
      computedWallets.find((x) => isWalletMatch(x, t.walletId));
    if (!w) return true;
    if (w.isSharedFromOther && w.ownerUid && user?.uid && w.ownerUid !== user.uid) return false;
    return true;
  };
  // [v7.5.68] Transaction limit is per CALENDAR MONTH for both Guest
  // and Free (user decision 2026-11-06): count transactions dated
  // on/after the 1st of the current month. The count resets to 0 on
  // the 1st of each month — start on the 1st or the 20th, it resets
  // at month end.
  const countCalendarMonthTransactions = (txs: Transaction[]) => {
    const now = new Date();
    const start = getLocalDateString(new Date(now.getFullYear(), now.getMonth(), 1));
    return txs.filter((t) => t.date && t.date >= start && countsTowardMyLimit(t)).length;
  };

  // [v7.5.55] C8c — motorcycle logs store frontPsi/rearPsi; car logs store
  // the 4-wheel fields. The form sends Front/Rear as frontLeftPsi/
  // rearLeftPsi and they are mapped here by vehicle type.
  const resolveTirePsi = (
    link: VehicleLinkData,
    vehicle?: Vehicle
  ): {
    frontPsi?: number;
    rearPsi?: number;
    frontLeftPsi?: number;
    frontRightPsi?: number;
    rearLeftPsi?: number;
    rearRightPsi?: number;
  } => {
    if (vehicle?.type === 'motorcycle') {
      return {
        frontPsi: link.frontLeftPsi,
        rearPsi: link.rearLeftPsi,
        frontLeftPsi: undefined,
        frontRightPsi: undefined,
        rearLeftPsi: undefined,
        rearRightPsi: undefined,
      };
    }
    return {
      frontLeftPsi: link.frontLeftPsi,
      frontRightPsi: link.frontRightPsi,
      rearLeftPsi: link.rearLeftPsi,
      rearRightPsi: link.rearRightPsi,
    };
  };

  const handleOpenAddTx = (
    type: TransactionType = 'expense',
    targetWalletId?: string,
    initialModel: 'general' | 'fuel' | 'vehicle_service' = 'general',
    duplicateTransaction?: Transaction,
  ) => {
    // [v7.5.55] Count against the CURRENT plan's row — both Guest and
    // Free count the calendar month (v7.5.68; user decision 2026-11-06:
    // Guest 15, Free 150 per calendar month).
    const monthTxCount = countCalendarMonthTransactions(transactions);

    if (plan === 'guest' && monthTxCount >= limits.maxTransactions) {
      const msg = pickTpl('Guest Mode တွင် ဒီလ အတွင်း မှတ်တမ်း ({0}) ခုသာ ထည့်သွင်းနိုင်ပါသည်။ Google Account ဖြင့် Sign in ပြုလုပ်ပါ သို့မဟုတ် Premium သို့ တိုးမြှင့်ပါ', 'Guest Mode allows up to {0} transactions this month. Please Sign In with Google or Upgrade.', lang, limits.maxTransactions);
      if (onPromptGuestSignIn) {
        onPromptGuestSignIn(msg);
      } else {
        setIsAuthModalOpen(true);
      }
      return false;
    }

    if (plan === 'free' && monthTxCount >= limits.maxTransactions) {
      setShowPremiumTxLimitNotice(true);
      setIsPremiumModalOpen(true);
      return false;
    }
    setTxModalInitialType(type);
    setTxModalInitialWalletId(targetWalletId);
    setTxModalInitialModel(initialModel);
    setEditingTransaction(null);
    setDuplicatingTransaction(duplicateTransaction || null);
    setIsTxModalOpen(true);
    return true;
  };

  const handleOpenEditTx = (tx: Transaction) => {
    const targetWallet = wallets.find((w) => isWalletMatch(w, tx.walletId));
    // [v7.5.56 A2] Creator-or-owner gate: a collaborator may only open
    // their own txs for editing (legacy txs with no createdBy fall back
    // to the per-type permission check inside canActOnTx).
    if (!canActOnTx(targetWallet, tx, tx.type, 'edit')) {
      showToast(denyEditMsg(tx.type));
      return;
    }
    // [v7.6.69] Edit-override: a global wallet pick opens the form on
    // the PICKED wallet (TransactionModal prefers a valid
    // initialWalletId over the record's wallet); no pick leaves the
    // initial wallet unset so the form keeps the record's wallet.
    setTxModalInitialWalletId(globalSingleWalletId);
    setEditingTransaction(tx);
    setDuplicatingTransaction(null);
    setIsTxModalOpen(true);
  };

  const handleOpenAddDebt = () => {
    if (!limits.hasDebts || plan === 'guest') {
      const msg = pick('Guest Mode တွင် အကြွေးစာရင်း သုံးစွဲ၍ မရပါခင်ဗျာ။ စာရင်းမှတ်တမ်းတင်ရန် Google Account ဖြင့် Sign in ပြုလုပ်ပါ', 'Debts feature is not available in Guest mode. Please Sign In with Google.', lang);
      if (onPromptGuestSignIn) {
        onPromptGuestSignIn(msg);
      } else {
        setIsAuthModalOpen(true);
      }
      return;
    }
    const activeDebtsCount = debts.filter((d) => d.status === 'active').length;
    // [v7.5.55] Per-plan limit from the limits table: any non-premium plan
    // enforces its own row (guest is already turned away above; free = 5).
    if (plan !== 'premium' && activeDebtsCount >= limits.maxDebts) {
      setIsPremiumModalOpen(true);
      return;
    }
    setIsDebtModalOpen(true);
  };

  // [v7.5.60 S2] Returns false when the save is blocked (permission /
  // plan limit) so the modal stays open and the typed entry
  // is not lost; returns true on success. The modal is closed ONLY
  // after all validation passes — never up-front.
  // [v7.6.13] onCreated (optional): fired with the created
  // transaction in the plain single-transaction create branch ONLY
  // (never on edit, never for a paired transfer, never for the
  // free tire check) so a caller that needs the new id — a
  // savings-pot entry linking to its transaction — can capture it
  // synchronously. TransactionModal does not pass it: its behavior
  // is unchanged.
  const handleAddTransaction = (
    newTx: Omit<Transaction, 'id' | 'createdAt'>,
    vehicleLinkData?: VehicleLinkData,
    onCreated?: (tx: Transaction) => void
  ): boolean => {
    const cleanAmount = Math.abs(Number(newTx.amount) || 0);
    let sanitizedTx = { ...newTx, amount: cleanAmount };

    // [v7.6.45] Entry-form fuel saves must not lose the note: the
    // VehiclesView handler stamps an auto-summary when the user types
    // no note, but this path kept the empty note — so a note-less fuel
    // transaction fell back to the bare category name in the
    // statement. Stamp the same summary here; user-typed notes are
    // preserved as-is. The display-time fallback in statementData
    // covers older note-less saves.
    if (
      !sanitizedTx.note?.trim() &&
      vehicleLinkData?.logType === 'fuel' &&
      sanitizedTx.type === 'expense'
    ) {
      const liters = vehicleLinkData.liters || 0;
      const autoNote = buildFuelAutoNote({
        vehicleName: formatVehicleDisplayName(
          vehicles.find((v) => v.id === vehicleLinkData.vehicleId),
        ),
        liters,
        pricePerLiter:
          vehicleLinkData.pricePerLiter ||
          (liters > 0 ? Math.round(cleanAmount / liters) : 0),
        gasStation: vehicleLinkData.gasStation,
      });
      if (autoNote) sanitizedTx = { ...sanitizedTx, note: autoNote };
    }

    if (editingTransaction) {
      const editWallet = wallets.find((w) => isWalletMatch(w, editingTransaction.walletId));
      const editTargetWallet =
        computedWallets.find((w) => isWalletMatch(w, sanitizedTx.walletId)) ||
        wallets.find((w) => isWalletMatch(w, sanitizedTx.walletId));
      // [v7.5.56 A2] Edit must validate the OLD type as well as the NEW
      // type — no income↔expense flip without the edit right for the old
      // type, and a collaborator may only edit their own txs.
      const canEditOld = canActOnTx(editWallet, editingTransaction, editingTransaction.type, 'edit');
      const canEditNew = canActOnTx(editTargetWallet, editingTransaction, sanitizedTx.type, 'edit');
      if (!canEditOld || !canEditNew) {
        showToast(
          editingTransaction.type !== sanitizedTx.type
            ? (pick('⚠️ ဝင်ငွေ ↔ ထွက်ငွေ ပြောင်းလဲရန် ခွင့်ပြုချက်မရှိပါ — အမျိုးအစားဟောင်း/အသစ် နှစ်မျိုးလုံးအတွက် ပြင်ဆင်ခွင့် လိုအပ်ပါသည်', 'Permission denied: changing income ↔ expense needs edit permission for both the old and the new type', lang))
            : denyEditMsg(editingTransaction.type)
        );
        return false;
      }
      setEditingTransaction(null);
      setTxModalInitialWalletId(undefined);

      // [v7.5.56 A1] createdBy/createdByName are stamped on add and NEVER
      // overwritten on edit (a legacy tx with no author stays authorless).
      const updatedTx = { ...sanitizedTx, id: editingTransaction.id, createdAt: editingTransaction.createdAt, createdBy: editingTransaction.createdBy, createdByName: editingTransaction.createdByName, updatedAt: Date.now(), version: (editingTransaction.version || 0) + 1, lastEditedBy: user?.uid || 'guest',
        // [v7.6.07 D1] Had splits → now none: write `splits: []` so the
        // merge writes below (owner doc + shared-wallet doc, including
        // their retry-queue replays) overwrite the stored slices
        // instead of leaving them to resurrect on the next pull.
        // Still-split edits and new records never reach this spread.
        ...(shouldClearSplits(editingTransaction.splits, sanitizedTx.splits) ? { splits: [] } : {}),
      } as Transaction;
      setTransactions((prev) => {
        const next = prev.map((t) => (t.id === editingTransaction.id ? updatedTx : t));
        safeSetItem('ngwe_transactions', JSON.stringify(next));
        return next;
      });

      if (editingTransaction.transferPairId) {
        const pairTx = transactions.find((t) => t.id === editingTransaction.transferPairId);
        if (pairTx) {
          const updatedPair: Transaction = {
            ...pairTx,
            amount: cleanAmount,
            date: sanitizedTx.date,
            note: sanitizedTx.note || pairTx.note,
            updatedAt: Date.now(),
            version: (pairTx.version || 0) + 1,
            lastEditedBy: user?.uid || 'guest',
          };
          setTransactions((prev) => {
            const next = prev.map((t) => (t.id === pairTx.id ? updatedPair : t));
            safeSetItem('ngwe_transactions', JSON.stringify(next));
            return next;
          });
          if (user?.uid) {
            const targetUid = activeWorkspaceId || user.uid;
            persistDoc(doc(db, 'users', targetUid, 'transactions', pairTx.id), {
              ...updatedPair,
              userId: targetUid,
            }, { merge: true });
          }
        }
      }

      if (user?.uid) {
        const targetUid = activeWorkspaceId || user.uid;
        persistDoc(doc(db, 'users', targetUid, 'transactions', editingTransaction.id), {
          ...updatedTx,
          userId: targetUid,
        }, { merge: true });
      }

      // Cloud sync for shared wallets
      // [v7.5.56 A3/A4/A6] Shared writes are awaited + checked (never
      // fire-and-forget), the balance passed is the POST-edit balance,
      // the transfer pair leg is saved to ITS wallet's shared doc too,
      // and the stored balance is recomputed after every shared write.
      const oldWallet = computedWallets.find((w) => isWalletMatch(w, editingTransaction.walletId));
      const newWallet = computedWallets.find((w) => isWalletMatch(w, sanitizedTx.walletId));
      if (newWallet && isSharedWallet(newWallet)) {
        const sameWallet = isWalletMatch(newWallet, editingTransaction.walletId);
        const postBal =
          (Number(newWallet.balance) || 0) -
          (sameWallet ? txEffect(editingTransaction) : 0) +
          txEffect(updatedTx);
        saveSharedTxChecked(newWallet, updatedTx, postBal).then((ok) => {
          if (!ok) showToast(sharedFailMsg);
        });
      }
      if (oldWallet && !isWalletMatch(oldWallet, sanitizedTx.walletId) && isSharedWallet(oldWallet)) {
        const postBal = (Number(oldWallet.balance) || 0) - txEffect(editingTransaction);
        deleteSharedTxChecked(oldWallet, editingTransaction.id, postBal).then((ok) => {
          if (!ok) showToast(sharedFailMsg);
        });
      }
      // Transfer pair leg (A4): the pair lives in its own wallet — save
      // it to that wallet's shared doc, not just the main leg's wallet.
      if (editingTransaction.transferPairId) {
        const pairTx = transactions.find((t) => t.id === editingTransaction.transferPairId);
        if (pairTx) {
          const pairWallet = computedWallets.find((w) => isWalletMatch(w, pairTx.walletId));
          if (pairWallet && isSharedWallet(pairWallet)) {
            const updatedPairForShared: Transaction = {
              ...pairTx,
              amount: cleanAmount,
              date: sanitizedTx.date,
              note: sanitizedTx.note || pairTx.note,
              updatedAt: Date.now(),
              version: (pairTx.version || 0) + 1,
              lastEditedBy: user?.uid || 'guest',
            };
            const postBal =
              (Number(pairWallet.balance) || 0) - txEffect(pairTx) + txEffect(updatedPairForShared);
            saveSharedTxChecked(pairWallet, updatedPairForShared, postBal).then((ok) => {
              if (!ok) showToast(sharedFailMsg);
            });
          }
        }
      }

      // [v7.2.2] Update linked vehicle log (fuel/maintenance/tire) on edit
      if (vehicleLinkData && vehicleLinkData.vehicleId && sanitizedTx.type === 'expense') {
        const linkedFuel = fuelLogs.find((f) => f.transactionId === editingTransaction.id);
        const linkedMaint = vehicleMaintenance.find((m) => m.transactionId === editingTransaction.id);
        const linkedTire = tirePressureLogs.find((tp) => tp.transactionId === editingTransaction.id);

        if (linkedFuel) {
          const updatedFuel: FuelLog = {
            ...linkedFuel,
            vehicleId: vehicleLinkData.vehicleId,
            date: sanitizedTx.date,
            odometer: vehicleLinkData.odometer || linkedFuel.odometer,
            liters: vehicleLinkData.liters || linkedFuel.liters,
            pricePerLiter: vehicleLinkData.pricePerLiter || linkedFuel.pricePerLiter,
            totalCost: cleanAmount,
            isFullTank: vehicleLinkData.isFullTank !== false,
            fuelType: vehicleLinkData.fuelType || linkedFuel.fuelType,
            gasStation: vehicleLinkData.gasStation,
            walletId: sanitizedTx.walletId,
            note: sanitizedTx.note,
            updatedAt: Date.now(),
          };
          setFuelLogs((prev) => {
            const next = prev.map((f) => (f.id === updatedFuel.id ? updatedFuel : f));
            safeSetItem('ngwe_fuel_logs', JSON.stringify(next));
            return next;
          });
          if (user?.uid) {
            const uid = activeWorkspaceId || user.uid;
            persistDoc(doc(db, 'users', uid, 'fuelLogs', updatedFuel.id), { ...updatedFuel, userId: uid }, { merge: true });
          }
        }
        if (linkedMaint) {
          // [v7.5.93] Multi-row edit: the saved rows may now span
          // different types than the old record(s), so delete EVERY
          // record linked to THIS transactionId and recreate one per
          // distinct row type (same delete pattern as
          // handleDeleteTransaction: state filter +
          // markVehicleLogDeleted + safeDeleteDoc via deleteDocChecked).
          // No items (old-style / license) → the exact old
          // single-record update below.
          const linkedMaints = vehicleMaintenance.filter((m) => m.transactionId === editingTransaction.id);
          // [v7.6.49] Labor folds into the first group, same as the
          // create path below (single source of truth).
          const editRowGroups = applyLaborCostToRowGroups(
            sanitizedTx.items && sanitizedTx.items.length > 0
              ? groupServiceRowsByType(sanitizedTx.items, vehicleLinkData.serviceType || linkedMaint.serviceType || 'general_repair')
              : [],
            vehicleLinkData.laborCost,
          );
          if (editRowGroups.length > 0 && linkedMaints.length > 0) {
            const uid = user?.uid ? activeWorkspaceId || user.uid : null;
            setVehicleMaintenance((prev) => {
              const next = prev.filter((m) => m.transactionId !== editingTransaction.id);
              safeSetItem('ngwe_vehicle_maintenance', JSON.stringify(next));
              return next;
            });
            for (const old of linkedMaints) {
              markVehicleLogDeleted('vehicleMaintenance', old.id);
              if (uid) deleteDocChecked(doc(db, 'users', uid, 'vehicleMaintenance', old.id));
            }
            const recreated: VehicleMaintenance[] = editRowGroups.map((g) => ({
              id: generateEntityId('maint'),
              vehicleId: vehicleLinkData.vehicleId,
              vehicleName: linkedMaint.vehicleName,
              date: sanitizedTx.date,
              odometer: vehicleLinkData.odometer || linkedMaint.odometer,
              serviceType: g.serviceType,
              title: resolvePerTypeTitle(
                vehicleLinkData.maintTitle ?? vehicleLinkData.title ?? '',
                vehicleLinkData.serviceType || linkedMaint.serviceType || 'general_repair',
                g.serviceType,
                g.rows,
                sanitizedTx.note || '',
              ),
              cost: g.cost,
              // [v7.6.49] First group only (see the helper).
              ...(g.laborCost ? { laborCost: g.laborCost } : {}),
              sparePartBrand: vehicleLinkData.sparePartBrand || linkedMaint.sparePartBrand,
              workshopName: vehicleLinkData.workshopName || linkedMaint.workshopName,
              expectedLifespanKm: vehicleLinkData.expectedLifespanKm || linkedMaint.expectedLifespanKm,
              expectedLifespanDays: vehicleLinkData.expectedLifespanDays || linkedMaint.expectedLifespanDays,
              lastReplacedDate: sanitizedTx.date,
              lastReplacedOdometer: vehicleLinkData.odometer || linkedMaint.odometer,
              syncToExpense: true,
              transactionId: editingTransaction.id,
              walletId: sanitizedTx.walletId,
              note: sanitizedTx.note,
              userId: linkedMaint.userId,
              createdAt: Date.now(),
              updatedAt: Date.now(),
            }));
            setVehicleMaintenance((prev) => {
              const next = [...recreated, ...prev];
              safeSetItem('ngwe_vehicle_maintenance', JSON.stringify(next));
              return next;
            });
            if (uid) {
              for (const m of recreated) {
                persistDoc(doc(db, 'users', uid, 'vehicleMaintenance', m.id), { ...m, userId: uid }, { merge: true });
              }
            }
          } else {
          const updatedMaint: VehicleMaintenance = {
            ...linkedMaint,
            vehicleId: vehicleLinkData.vehicleId,
            date: sanitizedTx.date,
            odometer: vehicleLinkData.odometer || linkedMaint.odometer,
            serviceType: vehicleLinkData.serviceType || linkedMaint.serviceType,
            title: vehicleLinkData.title || linkedMaint.title,
            sparePartBrand: vehicleLinkData.sparePartBrand || linkedMaint.sparePartBrand,
            workshopName: vehicleLinkData.workshopName || linkedMaint.workshopName,
            expectedLifespanKm: vehicleLinkData.expectedLifespanKm || linkedMaint.expectedLifespanKm,
            expectedLifespanDays: vehicleLinkData.expectedLifespanDays || linkedMaint.expectedLifespanDays,
            cost: cleanAmount,
            walletId: sanitizedTx.walletId,
            note: sanitizedTx.note,
            updatedAt: Date.now(),
          };
          // [v7.6.49] The spread above would keep a STALE laborCost
          // when the user clears labor (cleanAmount already excludes
          // it). Set the new value, or drop the key entirely.
          if (vehicleLinkData.laborCost) {
            updatedMaint.laborCost = vehicleLinkData.laborCost;
          } else {
            delete updatedMaint.laborCost;
          }
          setVehicleMaintenance((prev) => {
            const next = prev.map((m) => (m.id === updatedMaint.id ? updatedMaint : m));
            safeSetItem('ngwe_vehicle_maintenance', JSON.stringify(next));
            return next;
          });
          if (user?.uid) {
            const uid = activeWorkspaceId || user.uid;
            persistDoc(doc(db, 'users', uid, 'vehicleMaintenance', updatedMaint.id), { ...updatedMaint, userId: uid }, { merge: true });
            // [v7.6.49] Clearing labor must actively delete the field
            // in Firestore too: merge writes omit the dropped key
            // (cleanForFirestore), so the old value would resurrect
            // on the next pull. Best-effort raw updateDoc +
            // deleteField(), same pattern as useVehicleHandlers.
            if ((linkedMaint.laborCost || 0) > 0 && !vehicleLinkData.laborCost) {
              updateDoc(doc(db, 'users', uid, 'vehicleMaintenance', updatedMaint.id), {
                laborCost: deleteField(),
              }).catch(() => {});
            }
          }
          // [v7.5.93] Edit-down-to-zero-rows: the single-record update
          // above keeps only the first linked record — delete any
          // SIBLING records from the earlier multi-row save so their
          // stale costs do not linger (same delete pattern as above).
          if (linkedMaints.length > 1) {
            const delUid = user?.uid ? activeWorkspaceId || user.uid : null;
            setVehicleMaintenance((prev) => {
              const next = prev.filter((m) => m.id === updatedMaint.id || m.transactionId !== editingTransaction.id);
              safeSetItem('ngwe_vehicle_maintenance', JSON.stringify(next));
              return next;
            });
            for (const old of linkedMaints) {
              if (old.id === updatedMaint.id) continue;
              markVehicleLogDeleted('vehicleMaintenance', old.id);
              if (delUid) deleteDocChecked(doc(db, 'users', delUid, 'vehicleMaintenance', old.id));
            }
          }
          }
        }
        if (linkedTire) {
          // [v7.5.55] C8c: a motorcycle edit updates frontPsi/rearPsi and
          // clears the 4-wheel fields; a car edit keeps the 4-wheel fields.
          const editVehicle = vehicles.find((v) => v.id === vehicleLinkData.vehicleId);
          const isBikeEdit = editVehicle?.type === 'motorcycle';
          const updatedTire: TirePressureLog = {
            ...linkedTire,
            vehicleId: vehicleLinkData.vehicleId,
            date: sanitizedTx.date,
            odometer: vehicleLinkData.odometer || linkedTire.odometer,
            frontPsi: isBikeEdit ? (vehicleLinkData.frontLeftPsi ?? linkedTire.frontPsi) : linkedTire.frontPsi,
            rearPsi: isBikeEdit ? (vehicleLinkData.rearLeftPsi ?? linkedTire.rearPsi) : linkedTire.rearPsi,
            frontLeftPsi: isBikeEdit ? undefined : (vehicleLinkData.frontLeftPsi ?? linkedTire.frontLeftPsi),
            frontRightPsi: isBikeEdit ? undefined : (vehicleLinkData.frontRightPsi ?? linkedTire.frontRightPsi),
            rearLeftPsi: isBikeEdit ? undefined : (vehicleLinkData.rearLeftPsi ?? linkedTire.rearLeftPsi),
            rearRightPsi: isBikeEdit ? undefined : (vehicleLinkData.rearRightPsi ?? linkedTire.rearRightPsi),
            cost: cleanAmount,
            walletId: sanitizedTx.walletId,
            note: sanitizedTx.note,
            updatedAt: Date.now(),
          };
          setTirePressureLogs((prev) => {
            const next = prev.map((t) => (t.id === updatedTire.id ? updatedTire : t));
            safeSetItem('ngwe_tire_logs', JSON.stringify(next));
            return next;
          });
          if (user?.uid) {
            const uid = activeWorkspaceId || user.uid;
            persistDoc(doc(db, 'users', uid, 'tirePressureLogs', updatedTire.id), { ...updatedTire, userId: uid }, { merge: true });
          }
        }

        // Recalculate vehicle's odometer on edit
        const targetVehicle = vehicles.find((v) => v.id === vehicleLinkData.vehicleId);
        if (targetVehicle) {
          const fLogs = linkedFuel ? fuelLogs.map(f => f.id === linkedFuel.id ? {...f, odometer: vehicleLinkData.odometer || f.odometer} : f) : fuelLogs;
          const mLogs = linkedMaint ? vehicleMaintenance.map(m => m.id === linkedMaint.id ? {...m, odometer: vehicleLinkData.odometer || m.odometer} : m) : vehicleMaintenance;
          const tLogs = linkedTire ? tirePressureLogs.map(t => t.id === linkedTire.id ? {...t, odometer: vehicleLinkData.odometer || t.odometer} : t) : tirePressureLogs;
          const odos = [
            ...fLogs.filter(f => f.vehicleId === vehicleLinkData.vehicleId).map(f => f.odometer || 0),
            ...mLogs.filter(m => m.vehicleId === vehicleLinkData.vehicleId).map(m => m.odometer || 0),
            ...tLogs.filter(t => t.vehicleId === vehicleLinkData.vehicleId).map(t => t.odometer || 0)
          ];
          // မှတ်တမ်းတစ်စောင်မှ မကျန်တော့ရင် မိုင်တာကို 0 ပြန်မချဘဲ အရင်အတိုင်း ထားပါတယ်
          if (odos.length > 0) {
            const newMax = Math.max(...odos);
            if (newMax !== targetVehicle.currentOdometer) {
              handleSaveVehicle({ ...targetVehicle, currentOdometer: newMax });
            }
          }
        }
      }

      setEditingTransaction(null);
      showToast(pick('ပြင်ဆင်ပြီးပါပြီ ✓', 'Updated successfully ✓', lang));
      // [v7.5.60 S2] Close only now that the edit has landed.
      setIsTxModalOpen(false);
      return true;
    }

    const targetWallet = computedWallets.find((w) => isWalletMatch(w, sanitizedTx.walletId));
    const perms = getCollaboratorPermissions(targetWallet, user?.email, user?.uid);
    const canAdd = sanitizedTx.type === 'income' ? perms.canAddIncome : perms.canAddExpense;
    if (!canAdd) {
      showToast(
        lang === 'my'
          ? `⚠️ ဤ Wallet ပိုင်ရှင်မှ ${sanitizedTx.type === 'income' ? 'ဝင်ငွေ' : 'ထွက်ငွေ'} အသစ်ထည့်သွင်းခွင့် ပိတ်ထားပါသည်`
          : 'Permission denied: wallet owner has disabled adding transactions'
      );
      return false;
    }

    if (plan === 'guest') {
      // [v7.5.55] Calendar-month re-check (same rule as handleOpenAddTx).
      if (countCalendarMonthTransactions(transactions) >= limits.maxTransactions) {
        const msg = pickTpl('Guest Mode တွင် ဒီလ အတွင်း မှတ်တမ်း ({0}) ခုသာ ထည့်သွင်းနိုင်ပါသည်။ Google Account ဖြင့် Sign in ပြုလုပ်ပါ', 'Guest Mode allows up to {0} transactions this month. Please Sign In with Google.', lang, limits.maxTransactions);
        if (onPromptGuestSignIn) {
          onPromptGuestSignIn(msg);
        } else {
          setIsAuthModalOpen(true);
        }
        // [v7.5.60 S2] Blocked: keep the modal open, typed data intact.
        return false;
      }
    }

    // [v7.5.68 S2] Free-plan calendar-month re-check at save time (same
    // rule as handleOpenAddTx): the limit can be reached after the modal
    // was opened (e.g. a record added on another device). Returning false
    // keeps the modal open with the typed entry intact, like the Guest
    // re-check above.
    if (plan === 'free' && countCalendarMonthTransactions(transactions) >= limits.maxTransactions) {
      setShowPremiumTxLimitNotice(true);
      setIsPremiumModalOpen(true);
      return false;
    }

    // Ensure vehicle linked transactions use dedicated cat_vehicle
    if (vehicleLinkData && vehicleLinkData.vehicleId && sanitizedTx.type === 'expense') {
      const vehicleCategory = categories.find(
        (c) =>
          c.id === 'cat_vehicle' ||
          c.id === 'cat_vehicle_management' ||
          c.name.includes('ယာဉ်စီမံ') ||
          (c.nameEn && c.nameEn.toLowerCase().includes('vehicle management'))
      );
      if (vehicleCategory && (sanitizedTx.category === 'cat_transport' || !sanitizedTx.category)) {
        sanitizedTx.category = vehicleCategory.id;
      }
    }

    // ==========================================
    // AUTO-CREATE PAIRED TRANSFER TRANSACTIONS
    // ==========================================
    const isTransferTx =
      sanitizedTx.isTransfer ||
      sanitizedTx.category === 'cat_transfer' ||
      sanitizedTx.subCategoryId === 'sub_tf_out' ||
      sanitizedTx.subCategoryId === 'sub_tf_in';

    if (
      isTransferTx &&
      sanitizedTx.transferToWalletId &&
      sanitizedTx.transferToWalletId !== sanitizedTx.walletId
    ) {
      const fromWalletId = sanitizedTx.type === 'expense' ? sanitizedTx.walletId : sanitizedTx.transferToWalletId;
      const toWalletId = sanitizedTx.type === 'expense' ? sanitizedTx.transferToWalletId : sanitizedTx.walletId;

      const fromW = computedWallets.find((w) => isWalletMatch(w, fromWalletId)) || wallets.find((w) => isWalletMatch(w, fromWalletId));
      const toW = computedWallets.find((w) => isWalletMatch(w, toWalletId)) || wallets.find((w) => isWalletMatch(w, toWalletId));

      const fromName = fromW ? (nameOf(fromW, lang)) : 'Wallet';
      const toName = toW ? (nameOf(toW, lang)) : 'Wallet';

      // [phase5] Cryptographic UUID v4 IDs prevent transfer-leg collisions.
      const outId = generateEntityId('tx_tf_out');
      const inId = generateEntityId('tx_tf_in');

      const outTx: Transaction = {
        id: outId,
        type: 'expense',
        amount: cleanAmount,
        category: 'cat_transfer',
        subCategoryId: 'sub_tf_out',
        date: sanitizedTx.date,
        note: sanitizedTx.note || `[ငွေလွှဲထွက်] ➔ ${toName}`,
        walletId: fromWalletId,
        isTransfer: true,
        transferType: 'transfer_out',
        transferToWalletId: toWalletId,
        transferPairId: inId,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        version: 1,
        lastEditedBy: user?.uid || 'guest',
        createdBy: user?.uid || undefined,
        createdByName: creatorName || undefined,
      };

      const inTx: Transaction = {
        id: inId,
        type: 'income',
        amount: cleanAmount,
        category: 'cat_transfer',
        subCategoryId: 'sub_tf_in',
        date: sanitizedTx.date,
        note: sanitizedTx.note || `[ငွေလွှဲဝင်] ⬅ ${fromName}`,
        walletId: toWalletId,
        isTransfer: true,
        transferType: 'transfer_in',
        transferToWalletId: fromWalletId,
        transferPairId: outId,
        createdAt: Date.now() + 1,
        updatedAt: Date.now() + 1,
        version: 1,
        lastEditedBy: user?.uid || 'guest',
        createdBy: user?.uid || undefined,
        createdByName: creatorName || undefined,
      };

      setTransactions((prev) => {
        const next = [outTx, inTx, ...prev];
        safeSetItem('ngwe_transactions', JSON.stringify(next));
        return next;
      });

      if (user?.uid) {
        const targetUid = activeWorkspaceId || user.uid;
        persistDoc(doc(db, 'users', targetUid, 'transactions', outId), {
          ...outTx,
          userId: targetUid,
        }, { merge: true });
        persistDoc(doc(db, 'users', targetUid, 'transactions', inId), {
          ...inTx,
          userId: targetUid,
        }, { merge: true });

        // [v7.5.56 A3/A6] Both legs go through the checked shared path
        // (post-transfer balances, recompute after). The success toast
        // below fires first, but a failed shared write toasts the real
        // error itself via the checked helper, so the user is never
        // left with only a false success.
        if (fromW && isSharedWallet(fromW)) {
          saveSharedTxChecked(fromW, outTx, (Number(fromW.balance) || 0) - cleanAmount).then((ok) => {
            if (!ok) showToast(sharedFailMsg);
          });
        }
        if (toW && isSharedWallet(toW)) {
          saveSharedTxChecked(toW, inTx, (Number(toW.balance) || 0) + cleanAmount).then((ok) => {
            if (!ok) showToast(sharedFailMsg);
          });
        }
      }

      showToast(pick('ငွေလွှဲပြောင်းမှု ထည့်သွင်းပြီးပါပြီ ✓', 'Transfer recorded successfully ✓', lang));
      // [v7.5.60 S2] Close only now that the transfer has landed.
      setIsTxModalOpen(false);
      return true;
    }

    // [v7.5.55] C8: a free 0-Ks tire-pressure check creates NO expense
    // transaction — only the tire log (syncToExpense false, no
    // transactionId). The + form bypasses the amount > 0 gate for this.
    if (vehicleLinkData?.logType === 'tire' && cleanAmount === 0) {
      const targetVehicle = vehicles.find((v) => v.id === vehicleLinkData.vehicleId);
      const vehicleName = formatVehicleDisplayName(targetVehicle);
      const odo = vehicleLinkData.odometer || targetVehicle?.currentOdometer || 0;
      const tireId = `tire_${Date.now()}`;
      const tireLog: TirePressureLog = {
        id: tireId,
        vehicleId: vehicleLinkData.vehicleId,
        vehicleName,
        date: sanitizedTx.date,
        odometer: odo,
        ...resolveTirePsi(vehicleLinkData, targetVehicle),
        cost: 0,
        syncToExpense: false,
        transactionId: undefined,
        walletId: sanitizedTx.walletId,
        note: sanitizedTx.note,
        userId: user?.uid || 'guest',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      setTirePressureLogs((prev) => {
        const next = [tireLog, ...prev];
        safeSetItem('ngwe_tire_logs', JSON.stringify(next));
        return next;
      });
      if (user?.uid) {
        const targetUid = activeWorkspaceId || user.uid;
        persistDoc(doc(db, 'users', targetUid, 'tirePressureLogs', tireId), {
          ...tireLog,
          userId: targetUid,
        }, { merge: true });
      }
      if (odo > 0 && targetVehicle && odo > (targetVehicle.currentOdometer || 0)) {
        handleSaveVehicle({ ...targetVehicle, currentOdometer: odo });
      }
      showToast(pick('လေချိန် စစ်ဆေးမှု မှတ်တမ်းတင်ပြီးပါပြီ ✓ (အခမဲ့ — ငွေစာရင်း မထည့်ပါ)', 'Tire pressure check recorded ✓ (free — no expense recorded)', lang));
      // [v7.5.60 S2] Close only now that the check has landed.
      setIsTxModalOpen(false);
      return true;
    }

    // [phase5] Cryptographic UUID v4 ID ensures collision-free transaction keys.
    const id = generateEntityId('tx');
    unmarkTxDeleted(id);
    const transaction: Transaction = {
      ...sanitizedTx,
      id,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      version: 1,
      lastEditedBy: user?.uid || 'guest',
      createdBy: user?.uid || undefined,
      createdByName: creatorName || undefined,
    };
    // [v7.6.13] Hand the created record to the caller before any
    // state/cloud write: the id is final here, and the caller (a
    // pot entry) must link to exactly this transaction.
    onCreated?.(transaction);

    setTransactions((prev) => {
      const next = [transaction, ...prev.filter((t) => t.id !== id)];
      safeSetItem('ngwe_transactions', JSON.stringify(next));
      return next;
    });

    if (user?.uid) {
      const targetUid = activeWorkspaceId || user.uid;
      persistDoc(doc(db, 'users', targetUid, 'transactions', id), {
        ...transaction,
        userId: targetUid,
      }, { merge: true });
    }

    // Cloud sync if target wallet is shared
    // [v7.5.56 A3/A6] Checked shared write (post-add balance, recompute
    // after); a failure toasts the real error via the helper.
    if (targetWallet && isSharedWallet(targetWallet)) {
      const isIncome = transaction.type === 'income';
      const newBal = (Number(targetWallet.balance) || 0) + (isIncome ? transaction.amount : -transaction.amount);
      saveSharedTxChecked(targetWallet, transaction, newBal).then((ok) => {
        if (!ok) showToast(sharedFailMsg);
      });
    }

    // ==========================================
    // AUTO-SYNC TO VEHICLE MANAGEMENT IF LINKED
    // ==========================================
    if (vehicleLinkData && vehicleLinkData.vehicleId && sanitizedTx.type === 'expense') {
      const targetVehicle = vehicles.find((v) => v.id === vehicleLinkData.vehicleId);
      const vehicleName = formatVehicleDisplayName(targetVehicle);
      const odo = vehicleLinkData.odometer || targetVehicle?.currentOdometer || 0;

      if (vehicleLinkData.logType === 'fuel') {
        const fuelId = `fuel_${Date.now()}`;
        const liters = vehicleLinkData.liters || 0;
        const pricePerLiter =
          vehicleLinkData.pricePerLiter || (liters > 0 ? Math.round(cleanAmount / liters) : 0);

        const vehicleLogs = fuelLogs
          .filter((l) => l.vehicleId === vehicleLinkData.vehicleId)
          .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
        const lastLog = vehicleLogs[0];

        let distanceSinceLast: number | undefined = undefined;
        let fuelEfficiency: number | undefined = undefined;
        let costPerDistance: number | undefined = undefined;

        if (lastLog && odo > lastLog.odometer && liters > 0) {
          distanceSinceLast = odo - lastLog.odometer;
          fuelEfficiency = Number((distanceSinceLast / liters).toFixed(2));
          costPerDistance = Number((cleanAmount / distanceSinceLast).toFixed(1));
        }

        const fuelLog: FuelLog = {
          id: fuelId,
          vehicleId: vehicleLinkData.vehicleId,
          vehicleName,
          date: sanitizedTx.date,
          odometer: odo,
          liters,
          pricePerLiter,
          totalCost: cleanAmount,
          isFullTank: vehicleLinkData.isFullTank ?? true,
          fuelType: vehicleLinkData.fuelType || targetVehicle?.fuelType || 'Octane 92',
          gasStation: vehicleLinkData.gasStation,
          syncToExpense: true,
          transactionId: id,
          walletId: sanitizedTx.walletId,
          note: sanitizedTx.note,
          distanceSinceLast,
          fuelEfficiency,
          costPerDistance,
          userId: user?.uid || 'guest',
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };

        setFuelLogs((prev) => {
          const next = [fuelLog, ...prev];
          safeSetItem('ngwe_fuel_logs', JSON.stringify(next));
          return next;
        });

        if (user?.uid) {
          const targetUid = activeWorkspaceId || user.uid;
          persistDoc(doc(db, 'users', targetUid, 'fuelLogs', fuelId), {
            ...fuelLog,
            userId: targetUid,
          }, { merge: true });
        }
      } else if (vehicleLinkData.logType === 'maintenance') {
        // [v7.5.93] Multi-row visit: one record per DISTINCT row service
        // type — each record's cost is ONLY that type's rows' sum, so the
        // records' costs add up to exactly the visit total (no double
        // count: calculateCostPerKm sums each record's cost once,
        // vehicleAnalytics.ts:304, and calculateMaintenanceLifespans
        // tracks the latest record PER service type,
        // vehicleAnalytics.ts:334-390). No items (old-style / license)
        // → the exact old single-record behavior below.
        const rowGroups = applyLaborCostToRowGroups(
          sanitizedTx.items && sanitizedTx.items.length > 0
            ? groupServiceRowsByType(sanitizedTx.items, vehicleLinkData.serviceType || 'general_repair')
            : [],
          vehicleLinkData.laborCost,
        );
        if (rowGroups.length > 0) {
          const newMaints: VehicleMaintenance[] = rowGroups.map((g) => ({
            id: generateEntityId('maint'),
            vehicleId: vehicleLinkData.vehicleId,
            vehicleName,
            date: sanitizedTx.date,
            odometer: odo,
            serviceType: g.serviceType,
            title: resolvePerTypeTitle(
              vehicleLinkData.maintTitle ?? vehicleLinkData.title ?? '',
              vehicleLinkData.serviceType || 'general_repair',
              g.serviceType,
              g.rows,
              sanitizedTx.note || '',
            ),
            cost: g.cost,
            // [v7.6.49] First group only (see the helper).
            ...(g.laborCost ? { laborCost: g.laborCost } : {}),
            sparePartBrand: vehicleLinkData.sparePartBrand,
            workshopName: vehicleLinkData.workshopName,
            expectedLifespanKm: vehicleLinkData.expectedLifespanKm,
            expectedLifespanDays: vehicleLinkData.expectedLifespanDays,
            lastReplacedDate: sanitizedTx.date,
            lastReplacedOdometer: odo,
            syncToExpense: true,
            transactionId: id,
            walletId: sanitizedTx.walletId,
            note: sanitizedTx.note,
            userId: user?.uid || 'guest',
            createdAt: Date.now(),
            updatedAt: Date.now(),
          }));

          setVehicleMaintenance((prev) => {
            const next = [...newMaints, ...prev];
            safeSetItem('ngwe_vehicle_maintenance', JSON.stringify(next));
            return next;
          });

          if (user?.uid) {
            const targetUid = activeWorkspaceId || user.uid;
            for (const m of newMaints) {
              persistDoc(doc(db, 'users', targetUid, 'vehicleMaintenance', m.id), {
                ...m,
                userId: targetUid,
              }, { merge: true });
            }
          }
        } else {
        const maintId = `maint_${Date.now()}`;
        const maint: VehicleMaintenance = {
          id: maintId,
          vehicleId: vehicleLinkData.vehicleId,
          vehicleName,
          date: sanitizedTx.date,
          odometer: odo,
          serviceType: vehicleLinkData.serviceType || 'general_repair',
          title: vehicleLinkData.title || sanitizedTx.note || (pick('ယာဉ်ပြုပြင်ထိန်းသိမ်းမှု', 'Vehicle Maintenance', lang)),
          cost: cleanAmount,
          // [v7.6.49] cleanAmount already includes labor (the modal
          // adds it to the visit total); store the split alongside.
          ...(vehicleLinkData.laborCost ? { laborCost: vehicleLinkData.laborCost } : {}),
          sparePartBrand: vehicleLinkData.sparePartBrand,
          workshopName: vehicleLinkData.workshopName,
          expectedLifespanKm: vehicleLinkData.expectedLifespanKm,
          expectedLifespanDays: vehicleLinkData.expectedLifespanDays,
          lastReplacedDate: sanitizedTx.date,
          lastReplacedOdometer: odo,
          syncToExpense: true,
          transactionId: id,
          walletId: sanitizedTx.walletId,
          note: sanitizedTx.note,
          userId: user?.uid || 'guest',
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };

        setVehicleMaintenance((prev) => {
          const next = [maint, ...prev];
          safeSetItem('ngwe_vehicle_maintenance', JSON.stringify(next));
          return next;
        });

        if (user?.uid) {
          const targetUid = activeWorkspaceId || user.uid;
          persistDoc(doc(db, 'users', targetUid, 'vehicleMaintenance', maintId), {
            ...maint,
            userId: targetUid,
          }, { merge: true });
        }
        }
      } else if (vehicleLinkData.logType === 'tire') {
        const tireId = `tire_${Date.now()}`;
        const tireLog: TirePressureLog = {
          id: tireId,
          vehicleId: vehicleLinkData.vehicleId,
          vehicleName,
          date: sanitizedTx.date,
          odometer: odo,
          ...resolveTirePsi(vehicleLinkData, targetVehicle),
          cost: cleanAmount,
          // [v7.5.55] C8b: syncToExpense is true only when an expense
          // transaction was actually created for this check. There is no
          // sync toggle in the + form, so the 0-cost check (handled in the
          // early branch above, syncToExpense false) is the false case.
          syncToExpense: cleanAmount > 0,
          transactionId: id,
          walletId: sanitizedTx.walletId,
          note: sanitizedTx.note,
          userId: user?.uid || 'guest',
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };

        setTirePressureLogs((prev) => {
          const next = [tireLog, ...prev];
          safeSetItem('ngwe_tire_logs', JSON.stringify(next));
          return next;
        });

        if (user?.uid) {
          const targetUid = activeWorkspaceId || user.uid;
          persistDoc(doc(db, 'users', targetUid, 'tirePressureLogs', tireId), {
            ...tireLog,
            userId: targetUid,
          }, { merge: true });
        }
      }

      // Automatically update vehicle's current odometer if new reading is higher
      if (odo > 0 && targetVehicle && odo > (targetVehicle.currentOdometer || 0)) {
        handleSaveVehicle({ ...targetVehicle, currentOdometer: odo });
      }

      showToast(
        pick('ငွေစာရင်းနှင့် ယာဉ်မှတ်တမ်း (Vehicle Log) သို့ တစ်ပြိုင်တည်း ထည့်သွင်းပြီးပါပြီ ✓', 'Transaction & Vehicle record synced successfully ✓', lang)
      );
      // [v7.5.60 S2] Close only now that the record has landed.
      setIsTxModalOpen(false);
      return true;
    }

    showToast(pick('မှတ်တမ်း အသစ်ထည့်သွင်းပြီးပါပြီ', 'Transaction added', lang));
    // [v7.5.60 S2] Close only now that the record has landed.
    setDuplicatingTransaction(null);
    setIsTxModalOpen(false);
    return true;
  };

  // [v7.6.64 repair] ONE deletion's full side effects, against
  // EXPLICIT current lists, returning the next lists (or null when
  // nothing was deleted: not found, or permission denied). State
  // setters are NOT called here — the caller applies the returned
  // lists, so the bulk handler below can thread the CURRENT list
  // per id instead of recomputing every next-state from the
  // hook's original `transactions` prop (the stale closure that
  // resurrected the first record of a bulk delete). Every side
  // effect of the old handleDeleteTransaction is preserved here
  // verbatim: permission gate before markTxDeleted, awaited cloud
  // delete (+ tombstone/queue), markTxDeleted + pair marker,
  // cloudTxIds cleanup, vehicle-log cleanup + odometer recalc.
  // With suppressToast every per-item toast is skipped; the bulk
  // caller shows ONE summary toast instead.
  const deleteOneTransaction = async (
    id: string,
    txList: Transaction[],
    fuelList: FuelLog[],
    maintList: VehicleMaintenance[],
    tireList: TirePressureLog[],
    opts: { suppressToast?: boolean } = {},
  ): Promise<{
    transactions: Transaction[];
    fuelLogs: FuelLog[];
    vehicleMaintenance: VehicleMaintenance[];
    tirePressureLogs: TirePressureLog[];
  } | null> => {
    // [v6.9-phase1a] Permission check MUST run before markTxDeleted.
    // Before: marker was set first, so even a blocked delete still
    // left a phantom deletion marker → cloud listener later refused
    // to re-add that tx, effectively hiding it locally.
    const txToDelete = txList.find((t) => t.id === id);
    if (!txToDelete) return null;

    const targetWallet = wallets.find((w) => isWalletMatch(w, txToDelete.walletId));
    // [v7.5.56 A2] Creator-or-owner gate for delete (legacy txs with no
    // createdBy fall back to the per-type permission check).
    if (!canActOnTx(targetWallet, txToDelete, txToDelete.type, 'delete')) {
      if (!opts.suppressToast) {
        showToast(
          lang === 'my'
            ? `⚠️ ဤ Wallet ပိုင်ရှင်မှ ${txToDelete.type === 'income' ? 'ဝင်ငွေ' : 'ထွက်ငွေ'} မှတ်တမ်းဖျက်ခွင့် ပိတ်ထားပါသည် (သို့မဟုတ် သင်ဖန်တီးထားသော မှတ်တမ်းမဟုတ်ပါ)`
            : 'Permission denied: wallet owner has disabled deleting transactions (or this is not a record you created)'
        );
      }
      return null;
    }

    // [v7.6.52] The cloud attempt below is awaited (as before), but
    // its result no longer decides whether the record disappears
    // locally: safeDeleteDoc now persists the delete task (+ tombstone)
    // BEFORE attempting, so a failed attempt leaves a durable,
    // retrying delete — never a silently kept record. The delete stays
    // UI-visible as pending until the server confirms it.
    const pairTxForDelete = txToDelete.transferPairId
      ? txList.find((t) => t.id === txToDelete.transferPairId)
      : undefined;
    const deleteOneTxFromCloud = async (tx: Transaction, wallet?: Wallet): Promise<boolean> => {
      if (!user?.uid) return true;
      const targetUid = activeWorkspaceId || user.uid;
      const personalOk = await safeDeleteDoc(doc(db, 'users', targetUid, 'transactions', tx.id));
      let ok = personalOk;
      if (wallet && isSharedWallet(wallet)) {
        const postBal = (Number(wallet.balance) || 0) - txEffect(tx);
        const sharedOk = await deleteSharedTxChecked(wallet, tx.id, postBal);
        if (!sharedOk) ok = false;
      }
      return ok;
    };
    const mainCloudOk = await deleteOneTxFromCloud(txToDelete, targetWallet);
    let pairCloudOk = true;
    if (pairTxForDelete) {
      const pairWallet = wallets.find((w) => isWalletMatch(w, pairTxForDelete.walletId));
      pairCloudOk = await deleteOneTxFromCloud(pairTxForDelete, pairWallet);
    }
    // Cloud work already started for the old scope is allowed to finish,
    // including both transfer legs. Never apply its local result after an
    // account or workspace switch, where a new record could reuse the id.
    if (liveDeleteScopeRef.current !== deleteScope) return null;
    if (!mainCloudOk || !pairCloudOk) {
      // The delete task is queued and will retry; say so plainly
      // instead of claiming the delete landed.
      if (!opts.suppressToast) {
        showToast(
          pick('⚠️ Cloud သို့ ဖျက်ရန် ပေးပို့ထားပါသည် — အတည်ပြုရန် ကျန်ရှိနေပါသည်။', '⚠️ Delete queued for Cloud — awaiting confirmation.', lang)
        );
      }
    }

    // Delete attempted (confirmed or queued for retry) — mark as deleted
    markTxDeleted(id);

    // 1. Calculate next state synchronously (including paired transfer if any)
    // from the CURRENT list passed in — never from the hook's prop.
    const pairId = txToDelete.transferPairId;
    const nextTransactions = nextTransactionsAfterDelete(txList, id);

    // 2. Clear from confirmed cloudTxIds and syncQueue
    setCloudTxIds((prev) => {
      if (liveDeleteScopeRef.current !== deleteScope) return prev;
      const next = new Set(prev);
      next.delete(id);
      if (pairId) next.delete(pairId);
      safeSetItem('ngwe_cloud_tx_ids', JSON.stringify(Array.from(next)));
      return next;
    });
    // [v7.6.52] The delete task stays in the queue until the server
    // confirms (REST success, 404, or listener/pull-observed absence).
    // Removing it here is what silently lost deletes before. The
    // REST-first attempt already ran inside safeDeleteDoc, so the old
    // parallel REST-verify block is gone with it.
    if (pairId) {
      markTxDeleted(pairId);
    }

    // Recalculate vehicle odometer if linked logs are deleted
    const linkedFuelDel = fuelList.find(f => f.transactionId === id);
    const linkedMaintDel = maintList.find(m => m.transactionId === id);
    const linkedTireDel = tireList.find(t => t.transactionId === id);
    const affectedVehicleId = linkedFuelDel?.vehicleId || linkedMaintDel?.vehicleId || linkedTireDel?.vehicleId;

    let nextFuel = fuelList;
    let nextMaint = maintList;
    let nextTire = tireList;

    if (linkedFuelDel) {
      nextFuel = fuelList.filter(f => f.id !== linkedFuelDel.id);
      markVehicleLogDeleted('fuelLogs', linkedFuelDel.id);
      if (user?.uid) deleteDocChecked(doc(db, 'users', activeWorkspaceId || user.uid, 'fuelLogs', linkedFuelDel.id));
    }
    if (linkedMaintDel) {
      nextMaint = maintList.filter(m => m.id !== linkedMaintDel.id);
      markVehicleLogDeleted('vehicleMaintenance', linkedMaintDel.id);
      if (user?.uid) deleteDocChecked(doc(db, 'users', activeWorkspaceId || user.uid, 'vehicleMaintenance', linkedMaintDel.id));
    }
    if (linkedTireDel) {
      nextTire = tireList.filter(t => t.id !== linkedTireDel.id);
      markVehicleLogDeleted('tirePressureLogs', linkedTireDel.id);
      if (user?.uid) deleteDocChecked(doc(db, 'users', activeWorkspaceId || user.uid, 'tirePressureLogs', linkedTireDel.id));
    }
    if (affectedVehicleId) {
      const targetVeh = vehicles.find(v => v.id === affectedVehicleId);
      if (targetVeh) {
        const odos = [
          ...nextFuel.filter(f => f.vehicleId === affectedVehicleId).map(f => f.odometer || 0),
          ...nextMaint.filter(m => m.vehicleId === affectedVehicleId).map(m => m.odometer || 0),
          ...nextTire.filter(t => t.vehicleId === affectedVehicleId).map(t => t.odometer || 0)
        ];
        // မှတ်တမ်းတစ်စောင်မှ မကျန်တော့ရင် မိုင်တာကို 0 ပြန်မချဘဲ အရင်အတိုင်း ထားပါတယ်
        if (odos.length > 0) {
          const newMax = Math.max(...odos);
          if (newMax !== targetVeh.currentOdometer) {
            handleSaveVehicle({ ...targetVeh, currentOdometer: newMax });
          }
        }
      }
    }

    if (!opts.suppressToast) {
      showToast(pick('မှတ်တမ်းကို ဖျက်လိုက်ပါပြီ', 'Transaction deleted', lang));
    }
    return {
      transactions: nextTransactions,
      fuelLogs: nextFuel,
      vehicleMaintenance: nextMaint,
      tirePressureLogs: nextTire,
    };
  };

  const scheduleDeleteBatch = (ids: string[], bulk: boolean) => {
    const currentTransactions = transactionsRef.current;
    const uniqueIds = [...new Set(ids)];
    const eligibleIds: string[] = [];
    let deniedCount = 0;
    for (const id of uniqueIds) {
      if (pendingDeleteIdsRef.current.has(id)) continue;
      const tx = currentTransactions.find((item) => item.id === id);
      if (!tx) continue;
      if (tx.transferPairId && pendingDeleteIdsRef.current.has(tx.transferPairId)) continue;
      const targetWallet = wallets.find((wallet) => isWalletMatch(wallet, tx.walletId));
      if (!canActOnTx(targetWallet, tx, tx.type, 'delete')) {
        deniedCount++;
        continue;
      }
      eligibleIds.push(id);
    }
    if (eligibleIds.length === 0) {
      if (!bulk && deniedCount > 0) {
        showToast(lang === 'my'
          ? '⚠️ Wallet ပိုင်ရှင်မှ ဤမှတ်တမ်းကို ဖျက်ခွင့် ပိတ်ထားပါသည် (သို့မဟုတ် သင်ဖန်တီးထားသော မှတ်တမ်းမဟုတ်ပါ)'
          : 'Permission denied: you cannot delete this transaction');
      }
      return;
    }

    const token = `delete_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const reservedIds = new Set(eligibleIds);
    eligibleIds.forEach((id) => {
      const transaction = currentTransactions.find((item) => item.id === id);
      if (transaction?.transferPairId) reservedIds.add(transaction.transferPairId);
    });
    reservedIds.forEach((id) => pendingDeleteIdsRef.current.add(id));
    reservedIds.forEach((id) => pendingDeleteTokensRef.current.set(id, token));
    const releaseReservations = () => {
      reservedIds.forEach((id) => {
        if (pendingDeleteTokensRef.current.get(id) !== token) return;
        pendingDeleteTokensRef.current.delete(id);
        pendingDeleteIdsRef.current.delete(id);
      });
    };
    const timer = setTimeout(async () => {
      pendingDeleteTimersRef.current.delete(token);
      let txs = transactionsRef.current;
      let fuels = fuelLogsRef.current;
      let maints = vehicleMaintenanceRef.current;
      let tires = tirePressureLogsRef.current;
      const removedTransactionIds = new Set<string>();
      const removedFuelIds = new Set<string>();
      const removedMaintenanceIds = new Set<string>();
      const removedTireIds = new Set<string>();
      let failed = 0;
      try {
        if (liveDeleteScopeRef.current !== deleteScope) return;
        for (const id of eligibleIds) {
          if (liveDeleteScopeRef.current !== deleteScope) return;
          // A selected transfer pair may already have been removed by its
          // first leg in this same batch.
          if (!txs.some((transaction) => transaction.id === id)) continue;
          try {
            const previousTxs = txs;
            const previousFuels = fuels;
            const previousMaints = maints;
            const previousTires = tires;
            const res = await deleteOneTransaction(id, txs, fuels, maints, tires, { suppressToast: bulk });
            if (liveDeleteScopeRef.current !== deleteScope) return;
            if (!res) {
              failed++;
              continue;
            }
            txs = res.transactions;
            fuels = res.fuelLogs;
            maints = res.vehicleMaintenance;
            tires = res.tirePressureLogs;
            const nextTxIds = new Set(txs.map((transaction) => transaction.id));
            previousTxs.forEach((transaction) => {
              if (!nextTxIds.has(transaction.id)) removedTransactionIds.add(transaction.id);
            });
            const nextFuelIds = new Set(fuels.map((log) => log.id));
            previousFuels.forEach((log) => { if (!nextFuelIds.has(log.id)) removedFuelIds.add(log.id); });
            const nextMaintenanceIds = new Set(maints.map((log) => log.id));
            previousMaints.forEach((log) => { if (!nextMaintenanceIds.has(log.id)) removedMaintenanceIds.add(log.id); });
            const nextTireIds = new Set(tires.map((log) => log.id));
            previousTires.forEach((log) => { if (!nextTireIds.has(log.id)) removedTireIds.add(log.id); });
          } catch {
            failed++;
          }
        }

        if (liveDeleteScopeRef.current !== deleteScope) return;

        // Merge only the ids this batch removed into the latest state. Two
        // undo windows can expire while cloud deletes overlap; replacing state
        // with either batch's old snapshot would restore the other's records.
        setTransactions((current) => {
          if (liveDeleteScopeRef.current !== deleteScope) return current;
          const next = removeDeletedIds(current, removedTransactionIds);
          transactionsRef.current = next;
          safeSetItem('ngwe_transactions', JSON.stringify(next));
          return next;
        });
        setFuelLogs((current) => {
          if (liveDeleteScopeRef.current !== deleteScope) return current;
          const next = removeDeletedIds(current, removedFuelIds);
          fuelLogsRef.current = next;
          return next;
        });
        setVehicleMaintenance((current) => {
          if (liveDeleteScopeRef.current !== deleteScope) return current;
          const next = removeDeletedIds(current, removedMaintenanceIds);
          vehicleMaintenanceRef.current = next;
          return next;
        });
        setTirePressureLogs((current) => {
          if (liveDeleteScopeRef.current !== deleteScope) return current;
          const next = removeDeletedIds(current, removedTireIds);
          tirePressureLogsRef.current = next;
          return next;
        });
        const deletedCount = removedTransactionIds.size;
        if (bulk && deletedCount > 0) {
          showToast(pickTpl('မှတ်တမ်း ({0}) ခု ဖျက်လိုက်ပါပြီ', 'Deleted ({0}) transactions', lang, deletedCount));
        }
        if (failed > 0) {
          showToast(pickTpl('ဖျက်ရန် ကြိုးစားမှု {0} ခု မပြီးမြောက်ပါ — ထပ်ကြိုးစားပါ။', '{0} deletion(s) could not finish — please try again.', lang, failed));
        }
      } finally {
        // Keep ids reserved until every async cloud delete in this batch ends.
        // The token check protects a newer batch, even if the user switches
        // away from this scope and then returns before this promise settles.
        releaseReservations();
      }
    }, 6000);
    pendingDeleteTimersRef.current.set(token, timer);

    const cancelDelete = () => {
      const pendingTimer = pendingDeleteTimersRef.current.get(token);
      if (!pendingTimer) return;
      clearTimeout(pendingTimer);
      pendingDeleteTimersRef.current.delete(token);
      releaseReservations();
      showToast(pick('ဖျက်ခြင်းကို ပယ်ဖျက်လိုက်ပါပြီ', 'Deletion cancelled', lang));
    };
    const message = bulk
      ? pickTpl('မှတ်တမ်း {0} ခုကို ၆ စက္ကန့်အတွင်း ဖျက်ပါမည်။ {1} ခုကို Undo လုပ်နိုင်သည်။', 'Deleting {0} records in 6 seconds. Undo is available for {1}.', lang, eligibleIds.length, eligibleIds.length)
      : pick('မှတ်တမ်းကို ၆ စက္ကန့်အတွင်း ဖျက်ပါမည်။', 'Transaction will be deleted in 6 seconds.', lang);
    showUndoToast(message, cancelDelete, 5800);
  };

  // Deletion is delayed for six seconds so Undo is still possible
  // before tombstones, cloud deletes, and linked-log cleanup begin.
  const handleDeleteTransaction = (id: string) => scheduleDeleteBatch([id], false);

  // Bulk deletion uses the same undo window and then threads the
  // current lists through each delete to avoid stale-state resurrection.
  const handleBulkDeleteTransactions = async (ids: string[]) => {
    scheduleDeleteBatch(ids, true);
  };

  return {
    handleOpenAddTx,
    handleOpenEditTx,
    handleOpenAddDebt,
    handleAddTransaction,
    handleDeleteTransaction,
    handleBulkDeleteTransactions,
  };
}
