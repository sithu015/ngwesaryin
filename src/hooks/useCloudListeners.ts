import { useState, useEffect, useRef } from 'react';
import type { Dispatch, SetStateAction, MutableRefObject } from 'react';
import { doc, collection, onSnapshot } from 'firebase/firestore';
import {
  db,
  safeSetDoc,
  safeDeleteDoc,
  handleFirestoreError,
  OperationType,
  isQuotaExhausted,
} from '../lib/firebase';
import { safeGetItem, safeSetItem } from '../utils/storage';
import { syncQueue } from '../lib/syncQueue';
import { areArraysEqual } from '../utils/syncGuards';
import { detectConflicts } from '../utils/conflictResolver';
import { mergeById, mergeByKey, pruneConfirmedMissing } from '../utils/mergeById';
import {
  markTxDeleted,
  unmarkTxDeleted,
  isTxDeleted,
  markWalletDeleted,
  isWalletDeleted,
  markVehicleLogDeleted,
  unmarkVehicleLogDeleted,
  isVehicleLogDeleted,
  getTombstonedTxIds,
  setTombstonedTxIds,
  type VehicleLogKind,
} from '../utils/deletedMarkers';
import type {
  BudgetConfig,
  Category,
  Debt,
  FuelLog,
  PlanType,
  ShopContact,
  Transaction,
  TirePressureLog,
  Vehicle,
  VehicleMaintenance,
  Wallet,
} from '../types';

import { INITIAL_WALLETS } from '../data/initialData';
import { flushOfflineMutationsV2, pgHydrateLedgerState, usePgCloud } from '../lib/postgresSyncBridge';

interface UseCloudListenersParams {
  user: { uid: string } | null;
  activeWorkspaceId: string | null | undefined;
  activeTab: string;
  plan: PlanType;
  // Snapshot values (read only at mount-time; used only in initial-empty sync)
  transactions: Transaction[];
  debts: Debt[];
  computedWallets: Wallet[];
  categories: Category[];
  budgets: BudgetConfig[];
  shops: ShopContact[];
  vehicles: Vehicle[];
  fuelLogs: FuelLog[];
  vehicleMaintenance: VehicleMaintenance[];
  tirePressureLogs: TirePressureLog[];
  // Setters
  setTransactions: Dispatch<SetStateAction<Transaction[]>>;
  setWallets: Dispatch<SetStateAction<Wallet[]>>;
  setDebts: Dispatch<SetStateAction<Debt[]>>;
  setCategories: Dispatch<SetStateAction<Category[]>>;
  setBudgets: Dispatch<SetStateAction<BudgetConfig[]>>;
  setShops: Dispatch<SetStateAction<ShopContact[]>>;
  setVehicles: Dispatch<SetStateAction<Vehicle[]>>;
  setFuelLogs: Dispatch<SetStateAction<FuelLog[]>>;
  setVehicleMaintenance: Dispatch<SetStateAction<VehicleMaintenance[]>>;
  setTirePressureLogs: Dispatch<SetStateAction<TirePressureLog[]>>;
  setCloudTxIds: Dispatch<SetStateAction<Set<string>>>;
  // Auth context
  syncDataToCloud: (...args: any[]) => Promise<boolean>;
  // Refs shared with App.tsx (owned there, used here)
  debtLocalWriteRef: MutableRefObject<Map<string, number>>;
  walletsLatestRef: MutableRefObject<Wallet[]>;
}

/**
 * Cloud listeners — extracted from App.tsx (Phase 8 refactor).
 * Subscribes to 10 Firestore collections (staggered by 200ms).
 */
/**
 * Reconcile a local list with a cloud snapshot for vehicles / vehicle logs.
 *
 * The old code only ever *added* cloud docs to the local list, so a log
 * deleted on another device — or a log whose cloud delete had failed —
 * stayed local forever, and its odometer came back with it.
 *
 * Rules:
 * - Cloud docs marked deleted on this device are never re-merged.
 * - A local doc that was previously seen in cloud (confirmed) and is now
 *   missing from a *server* snapshot was deleted elsewhere → drop it.
 * - Local docs never seen in cloud (e.g. guest / offline-created logs)
 *   and docs with a pending sync-queue upsert are always kept, so an
 *   empty or cached snapshot can never wipe unsynced data.
 */
function reconcileCloudList<T extends { id: string }>(
  prevLocal: T[],
  cloudDocs: T[],
  kind: VehicleLogKind | 'vehicles',
  confirmed: Set<string>,
  isFromCache: boolean
): T[] {
  const cloudIds = new Set<string>();
  cloudDocs.forEach((d) => {
    if (d && d.id) {
      cloudIds.add(d.id);
      confirmed.add(d.id);
    }
  });

  const isLogKind = kind !== 'vehicles';
  const filteredCloud = cloudDocs.filter((d) => {
    if (!d || !d.id) return false;
    if (isLogKind && isVehicleLogDeleted(kind as VehicleLogKind, d.id)) return false;
    return true;
  });
  // A cloud doc that exists again was re-created — clear any stale marker.
  if (isLogKind) {
    filteredCloud.forEach((d) => unmarkVehicleLogDeleted(kind as VehicleLogKind, d.id));
  }

  const map = new Map<string, T>();
  prevLocal.forEach((item) => {
    if (!item || !item.id) return;
    const inCloud = cloudIds.has(item.id);
    const wasConfirmed = confirmed.has(item.id) && !inCloud;
    const pending = syncQueue.isEntityPending(kind as any, item.id);
    if (inCloud || !wasConfirmed || pending) {
      map.set(item.id, item);
    } else if (!isFromCache && isLogKind) {
      // Confirmed before, gone from the server snapshot → deleted elsewhere.
      markVehicleLogDeleted(kind as VehicleLogKind, item.id);
    }
    // Otherwise (confirmed + missing from a cached snapshot): keep it by
    // *not* dropping — handled by the `!wasConfirmed` check above only
    // when it was never confirmed; for a cached snapshot we must not drop
    // confirmed docs, so re-add them here.
    if (!inCloud && wasConfirmed && isFromCache) {
      map.set(item.id, item);
    }
  });
  filteredCloud.forEach((d) => {
    if (d && d.id) map.set(d.id, { ...map.get(d.id), ...d } as T);
  });
  return Array.from(map.values());
}

export function useCloudListeners({
  user,
  activeWorkspaceId,
  activeTab,
  plan,
  transactions,
  debts,
  computedWallets,
  categories,
  budgets,
  shops,
  vehicles,
  fuelLogs,
  vehicleMaintenance,
  tirePressureLogs,
  setTransactions,
  setWallets,
  setDebts,
  setCategories,
  setBudgets,
  setShops,
  setVehicles,
  setFuelLogs,
  setVehicleMaintenance,
  setTirePressureLogs,
  setCloudTxIds,
  syncDataToCloud,
  debtLocalWriteRef,
  walletsLatestRef,
}: UseCloudListenersParams) {
  // NOTE: isCloudLoaded, hasInitialSyncedRef, isRemoteUpdateRef are declared
  //       inside the extracted block (below). Only walletPushRequestedRef
  //       lived outside the block in App.tsx — declare it here.
  const walletPushRequestedRef = useRef<Set<string>>(new Set());

  // Live Real-Time Firestore Synchronization for personal / active workspace
  const [isCloudLoaded, setIsCloudLoaded] = useState(false);
  const hasInitialSyncedRef = useRef(false);
  const isRemoteUpdateRef = useRef(false);
  // Ids ever seen in a cloud snapshot, per collection — used by
  // reconcileCloudList to tell "deleted elsewhere" apart from
  // "never synced yet" (guest / offline logs must never be dropped).
  const confirmedIdsRef = useRef<Record<string, Set<string>>>({
    vehicles: new Set<string>(),
    fuelLogs: new Set<string>(),
    vehicleMaintenance: new Set<string>(),
    tirePressureLogs: new Set<string>(),
    // [v7.6.56] Same confirmed-ids idea for the five collections
    // below, which never pruned at all (F7) — wallets, debts,
    // categories, budgets and shops deleted on another client came
    // back after a reload.
    wallets: new Set<string>(),
    debts: new Set<string>(),
    categories: new Set<string>(),
    budgets: new Set<string>(),
    shops: new Set<string>(),
  });
  // [v7.5.56 C] Personal-transactions listener must NOT drop
  // shared-only transactions (finding 6). Same confirmed-ids idea as
  // reconcileCloudList, plus a separate shared set unioned into the
  // rebuild below: a tx is dropped only when it was confirmed in a
  // SERVER personal snapshot before and is now missing from one.
  const confirmedTxIdsRef = useRef<Set<string>>(new Set<string>());
  const sharedTxsRef = useRef<Map<string, Transaction>>(new Map());
  // The snapshot callback closes over mount-time props — keep a fresh
  // wallet list for the shared-wallet check (same pattern as App's
  // walletsLatestRef).
  const computedWalletsRef = useRef<Wallet[]>(computedWallets);
  computedWalletsRef.current = computedWallets;
  // [v7.0.5] Vehicle listeners are always active — lazy gate removed.
  // Previously, vehicles only loaded when user visited the Vehicles tab,
  // which broke fuel/service entry forms that need the vehicle list upfront.
  void activeTab; // keep API param used

  useEffect(() => {
    hasInitialSyncedRef.current = false;
    confirmedTxIdsRef.current = new Set<string>();
    sharedTxsRef.current = new Map<string, Transaction>();
    walletPushRequestedRef.current = new Set<string>();
    confirmedIdsRef.current = {
      vehicles: new Set<string>(),
      fuelLogs: new Set<string>(),
      vehicleMaintenance: new Set<string>(),
      tirePressureLogs: new Set<string>(),
      wallets: new Set<string>(),
      debts: new Set<string>(),
      categories: new Set<string>(),
      budgets: new Set<string>(),
      shops: new Set<string>(),
    };

    if (!user) {
      setIsCloudLoaded(false);
      return;
    }

    if (usePgCloud()) {
      let cancelled = false;
      const runPgHydrate = async () => {
        try {
          const { state } = await pgHydrateLedgerState(user.uid, activeWorkspaceId);
          if (cancelled) return;
          isRemoteUpdateRef.current = true;
          if (Array.isArray(state.wallets) && state.wallets.length > 0) {
            setWallets(state.wallets);
          }
          if (Array.isArray(state.transactions)) {
            setTransactions(state.transactions);
            const nextIds = new Set(state.transactions.map((t: any) => t.id));
            confirmedTxIdsRef.current = nextIds;
            setCloudTxIds(nextIds);
          }
          if (Array.isArray(state.debts)) setDebts(state.debts);
          if (Array.isArray(state.categories) && state.categories.length > 0) setCategories(state.categories);
          if (Array.isArray(state.budgets)) setBudgets(state.budgets);
          if (Array.isArray(state.shops)) setShops(state.shops);
          if (Array.isArray(state.vehicles)) setVehicles(state.vehicles);
          if (Array.isArray(state.fuelLogs)) setFuelLogs(state.fuelLogs);
          if (Array.isArray(state.vehicleMaintenance)) setVehicleMaintenance(state.vehicleMaintenance);
          if (Array.isArray(state.tirePressureLogs)) setTirePressureLogs(state.tirePressureLogs);
          if (Array.isArray(state.savingsPots) && typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('ngwe:pg-savings-hydrated', { detail: state.savingsPots }));
          }
          setIsCloudLoaded(true);
        } catch (err) {
          console.warn('[useCloudListeners] PG hydrate notice:', err);
          if (!cancelled) setIsCloudLoaded(true);
        }
      };

      void runPgHydrate();
      const onOnline = () => {
        void flushOfflineMutationsV2(activeWorkspaceId || user.uid).then(() => runPgHydrate());
      };
      const onSyncReq = () => {
        void runPgHydrate();
      };
      window.addEventListener('online', onOnline);
      window.addEventListener('ngwe:pg-sync-request', onSyncReq);
      return () => {
        cancelled = true;
        window.removeEventListener('online', onOnline);
        window.removeEventListener('ngwe:pg-sync-request', onSyncReq);
      };
    }

    const targetUid = activeWorkspaceId || user.uid;

    const unsubscribers: (() => void)[] = [];
    const timers: NodeJS.Timeout[] = [];

    // 1. Transactions
      timers.push(setTimeout(() => {
        unsubscribers.push(onSnapshot(collection(db, 'users', targetUid, 'transactions'), { includeMetadataChanges: true }, (snap) => {
          isRemoteUpdateRef.current = true;
          const deletedIds: string[] = [];
          snap.docChanges().forEach((change) => {
            if (change.type === 'removed') {
              deletedIds.push(change.doc.id);
              markTxDeleted(change.doc.id);
            }
          });

          const confirmedServerTxIds = new Set<string>();
          const confirmedServerTxs: Transaction[] = [];
          const localPendingTxs: Transaction[] = [];

          let savedConfirmedIds = new Set<string>();
          try {
            const saved = safeGetItem('ngwe_cloud_tx_ids');
            if (saved) savedConfirmedIds = new Set<string>(JSON.parse(saved));
          } catch {}

          snap.forEach((d) => {
            const t = { id: d.id, ...d.data() } as Transaction;
            // [v7.5.56 C] Record every id seen in a SERVER snapshot so
            // the merge below can tell "deleted elsewhere" from "never
            // in the personal collection" (shared-only / unsynced txs).
            if (!snap.metadata.fromCache && t && t.id) confirmedTxIdsRef.current.add(t.id);
            // [v7.0.6 SAFE] remap deprecated custom category on read
            if (t && t.category === 'cat_custom_1789797767607') t.category = 'cat_vehicle';
            if (t && t.id && !deletedIds.includes(t.id) && !isTxDeleted(t.id) && !syncQueue.isDeleteBlocked('transactions', t.id)) {
              const isPendingInQueue = syncQueue.isEntityPending('transactions', t.id);
              const isConfirmed = (!d.metadata.hasPendingWrites || savedConfirmedIds.has(t.id)) && !isPendingInQueue;

              if (isConfirmed) {
                confirmedServerTxIds.add(t.id);
                // [v7.6.52] Never clear the marker while a delete is
                // outstanding: a server sighting that raced an
                // in-flight delete must not resurrect the record.
                if (!syncQueue.isEntityPendingDelete('transactions', t.id) && !syncQueue.isEntityInDeadLetter('transactions', t.id)) {
                  unmarkTxDeleted(t.id);
                }
                confirmedServerTxs.push(t);
              } else {
                localPendingTxs.push(t);
              }
            }
          });

          setCloudTxIds(confirmedServerTxIds);
          safeSetItem('ngwe_cloud_tx_ids', JSON.stringify(Array.from(confirmedServerTxIds)));

          setTransactions((prevLocal) => {
            detectConflicts('transactions', prevLocal, confirmedServerTxs, user?.uid);
            // [v7.5.56 C] Refresh the separate shared set from local
            // state: txs whose wallet is shared live outside the
            // personal collection, so the personal snapshot never
            // contains them — they must be unioned back in, not dropped.
            const sharedWalletIds = new Set<string>();
            computedWalletsRef.current.forEach((w) => {
              if (w.isSharedFromOther || (w.sharedWith?.length || 0) > 0) {
                sharedWalletIds.add(w.id);
                if (w.sharedDocId) {
                  sharedWalletIds.add(w.sharedDocId);
                  sharedWalletIds.add(`shared_${w.sharedDocId}`);
                }
                if (w.originalId) sharedWalletIds.add(w.originalId);
              }
            });
            const prevIds = new Set(prevLocal.map((t) => t.id));
            prevLocal.forEach((t) => {
              if (!t || !t.id) return;
              if (deletedIds.includes(t.id) || isTxDeleted(t.id)) {
                sharedTxsRef.current.delete(t.id);
                return;
              }
              if (sharedWalletIds.has(t.walletId)) sharedTxsRef.current.set(t.id, t);
            });
            // Prune shared-set entries that left local state (deleted
            // elsewhere via the App shared listener) — otherwise the
            // union below would resurrect them.
            Array.from(sharedTxsRef.current.keys()).forEach((sid) => {
              if (!prevIds.has(sid)) sharedTxsRef.current.delete(sid);
            });

            const map = new Map<string, Transaction>();
            confirmedServerTxs.forEach((cloudTx) => {
              if (cloudTx && cloudTx.id && !deletedIds.includes(cloudTx.id)) {
                // Note: cloud data is authoritative for confirmed items
                if (!syncQueue.isEntityPending('transactions', cloudTx.id)) {
                  map.set(cloudTx.id, cloudTx);
                } else {
                  const localTx = prevLocal.find(t => t.id === cloudTx.id);
                  map.set(cloudTx.id, localTx || cloudTx);
                }
              }
            });

            localPendingTxs.forEach((t) => {
              if (t && t.id && !map.has(t.id) && !isTxDeleted(t.id) && !deletedIds.includes(t.id)) {
                map.set(t.id, t);
              }
            });

            prevLocal.forEach((t) => {
              if (!t || !t.id) return;
              if (deletedIds.includes(t.id)) return;
              if (isTxDeleted(t.id)) return;
              if (syncQueue.isDeleteBlocked('transactions', t.id)) return;
              if (map.has(t.id)) return;
              const isPendingUpsert = syncQueue
                .getQueue()
                .some((q) => q.entityType === 'transactions' && q.entityId === t.id && q.operation === 'upsert');
              if (isPendingUpsert) {
                map.set(t.id, t);
                return;
              }
              // [v7.5.56 C] Drop a local tx ONLY when it was confirmed
              // in a server snapshot before and is now missing from a
              // server snapshot (deleted elsewhere). A tx never seen in
              // the personal collection — a shared-only tx (finding 6)
              // or an unsynced local tx — is always kept. A cached
              // snapshot never drops anything.
              const wasConfirmed = confirmedTxIdsRef.current.has(t.id);
              const confirmedMissing =
                wasConfirmed && !confirmedServerTxIds.has(t.id) && !snap.metadata.fromCache;
              if (!confirmedMissing) {
                map.set(t.id, t);
              } else if (!(t.walletId && t.walletId.startsWith('shared_'))) {
                // [v7.6.52] The delete elsewhere is confirmed: the
                // local delete task must not retry a delete that
                // already landed. (The REST executor also confirms
                // via 404; this is the listener's copy.)
                syncQueue.remove('transactions', t.id);
                unmarkTxDeleted(t.id);
              }
            });

            // [v7.5.56 C] Union the separate shared set with the
            // personal set (cloud wins on id collision — confirmed txs
            // were already put in the map above).
            sharedTxsRef.current.forEach((t, sid) => {
              if (t && t.id && !map.has(sid) && !isTxDeleted(sid) && !deletedIds.includes(sid) && !syncQueue.isDeleteBlocked('transactions', sid)) {
                map.set(sid, t);
              }
            });

            const merged = Array.from(map.values()).sort(
              (a, b) => new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime()
            );
            if (areArraysEqual(prevLocal, merged)) return prevLocal;
            safeSetItem('ngwe_transactions', JSON.stringify(merged));
            return merged;
          });

          if (snap.empty && !isCloudLoaded && !hasInitialSyncedRef.current) {
            hasInitialSyncedRef.current = true;
            const savedTxs = safeGetItem('ngwe_transactions');
            if (savedTxs && savedTxs !== '[]') {
              const ownWallets = computedWallets.filter((w) => !w.isSharedFromOther && !w.id.startsWith('shared_'));
              syncDataToCloud(transactions, debts, ownWallets, categories, budgets, plan, undefined, shops, vehicles, fuelLogs, vehicleMaintenance, tirePressureLogs);
            }
          }
          setIsCloudLoaded(true);
        }, (err) => handleFirestoreError(err, OperationType.LIST, `users/${targetUid}/transactions`)));
      }, 0));

      // [v7.6.52] Tombstone listener: ids deleted on ANY device.
      // Learning a tombstone prunes the local record at once and
      // refreshes the local tombstone cache, so a later push or
      // reconcile on this device cannot resurrect it.
      timers.push(setTimeout(() => {
        unsubscribers.push(onSnapshot(collection(db, 'users', targetUid, 'tombstones'), (snap) => {
          const ids = snap.docs.map((d) => d.id);
          if (ids.length === 0) return;
          setTombstonedTxIds([...new Set([...getTombstonedTxIds(), ...ids])]);
          ids.forEach((id) => markTxDeleted(id));
          setTransactions((prev) => {
            const pruned = prev.filter((t) => t && t.id && !ids.includes(t.id));
            if (pruned.length !== prev.length) {
              ids.forEach((id) => sharedTxsRef.current.delete(id));
              safeSetItem('ngwe_transactions', JSON.stringify(pruned));
              return pruned;
            }
            return prev;
          });
        }, (err) => handleFirestoreError(err, OperationType.LIST, `users/${targetUid}/tombstones`)));
      }, 0));

      // 2. Wallets
      timers.push(setTimeout(() => {
        unsubscribers.push(onSnapshot(collection(db, 'users', targetUid, 'wallets'), (snap) => {
          isRemoteUpdateRef.current = true;
          const deletedWalletIds: string[] = [];
          snap.docChanges().forEach((change) => {
            if (change.type === 'removed') {
              deletedWalletIds.push(change.doc.id);
              markWalletDeleted(change.doc.id);
            } else if (change.doc.id.startsWith('shared_') || change.doc.data()?.isSharedFromOther) {
              safeDeleteDoc(doc(db, 'users', targetUid, 'wallets', change.doc.id)).catch(() => null);
            }
          });

          // [v7.6.56] Record every server-snapshot id as confirmed
          // and keep the RAW snapshot id set: a sighting proves
          // presence even when the doc is filtered out of the merge.
          const walletSnapshotIds = new Set(snap.docs.map((d) => d.id));
          if (!snap.metadata.fromCache) {
            snap.docs.forEach((d) => { if (d.id) confirmedIdsRef.current.wallets.add(d.id); });
          }
          const isConfirmedMissingWallet = (id: string) => !snap.metadata.fromCache && confirmedIdsRef.current.wallets.has(id) && !walletSnapshotIds.has(id);

          const cloudWallets = snap.docs
            .map((d) => ({ id: d.id, ...d.data() } as Wallet))
            .filter((w) => w && w.id && !w.id.startsWith('shared_') && !w.isSharedFromOther && !deletedWalletIds.includes(w.id) && !syncQueue.isDeleteBlocked('wallets', w.id));

          const unpushedWallets: Wallet[] = [];
          walletsLatestRef.current.forEach((w) => {
            if (w && w.id && !w.isSharedFromOther && !w.id.startsWith('shared_') && !isWalletDeleted(w.id) && !deletedWalletIds.includes(w.id) && !syncQueue.isDeleteBlocked('wallets', w.id)) {
              if (!cloudWallets.some((cw) => cw.id === w.id) && !isConfirmedMissingWallet(w.id)) {
                const pushKey = `${targetUid}:${w.id}`;
                if (!walletPushRequestedRef.current.has(pushKey)) {
                  walletPushRequestedRef.current.add(pushKey);
                  unpushedWallets.push(w);
                }
              }
            }
          });

          if (unpushedWallets.length > 0 && targetUid && !isQuotaExhausted()) {
            unpushedWallets.forEach((w) => {
              safeSetDoc(doc(db, 'users', targetUid, 'wallets', w.id), { ...w, userId: targetUid }, { merge: true }).catch(() => {});
            });
          }

          setWallets((prevLocal) => {
            detectConflicts('wallets', prevLocal, cloudWallets, user?.uid);
            // [v7.6.56] Prune wallets deleted elsewhere (reload hole)
            // BEFORE the merge — shared wallets and wallets with
            // outstanding work are never pruned.
            const prunedPrev = pruneConfirmedMissing(prevLocal, walletSnapshotIds, confirmedIdsRef.current.wallets, (w) => w.id, (w) => Boolean(w.isSharedFromOther) || w.id.startsWith('shared_') || syncQueue.isEntityPending('wallets', w.id) || syncQueue.isEntityInDeadLetter('wallets', w.id), snap.metadata.fromCache);
            const merged = mergeById(prunedPrev, cloudWallets);
            const sharedFromOther = prevLocal.filter((w) => (w.isSharedFromOther || w.id.startsWith('shared_')) && !deletedWalletIds.includes(w.id));
            const finalWallets = [...merged, ...sharedFromOther];
            if (finalWallets.length === 0) return INITIAL_WALLETS;
            if (areArraysEqual(prevLocal, finalWallets)) return prevLocal;
            safeSetItem('ngwe_wallets', JSON.stringify(finalWallets));
            return finalWallets;
          });
        }, (err) => handleFirestoreError(err, OperationType.LIST, `users/${targetUid}/wallets`)));
      }, 200));

      // 3. Debts
      timers.push(setTimeout(() => {
        unsubscribers.push(onSnapshot(collection(db, 'users', targetUid, 'debts'), (snap) => {
          isRemoteUpdateRef.current = true;
          // [v7.6.56] Confirmed-ids recording for the prune below.
          const debtSnapshotIds = new Set(snap.docs.map((d) => d.id));
          if (!snap.metadata.fromCache) {
            snap.docs.forEach((d) => { if (d.id) confirmedIdsRef.current.debts.add(d.id); });
          }
          const cloudDebts = snap.docs.map((d) => ({ id: d.id, ...d.data() } as Debt));
          setDebts((prevLocal) => {
            // [v7.6.56] Prune debts deleted elsewhere (reload hole)
            // BEFORE the merge — debts with outstanding work are
            // never pruned.
            const prunedPrev = pruneConfirmedMissing(prevLocal, debtSnapshotIds, confirmedIdsRef.current.debts, (d) => d.id, (d) => syncQueue.isEntityPending('debts', d.id) || syncQueue.isEntityInDeadLetter('debts', d.id), snap.metadata.fromCache);
            // [v6.3.3] Skip cloud entries for IDs we just wrote locally (cloud lag protection)
            const now = Date.now();
            const filtered = cloudDebts.filter((d) => {
              const ts = debtLocalWriteRef.current.get(d.id);
              return !(ts && (now - ts) < 20000) && !syncQueue.isDeleteBlocked('debts', d.id);
            });
            // GC expired entries
            Array.from(debtLocalWriteRef.current.entries()).forEach(([id, ts]) => {
              if (now - ts > 20000) debtLocalWriteRef.current.delete(id);
            });
            detectConflicts('debts', prunedPrev, filtered, user?.uid);
            const merged = mergeById(prunedPrev, filtered);
            if (areArraysEqual(prevLocal, merged)) return prevLocal;
            safeSetItem('ngwe_debts', JSON.stringify(merged));
            return merged;
          });
        }, (err) => handleFirestoreError(err, OperationType.LIST, `users/${targetUid}/debts`)));
      }, 400));

      // 4. Categories
      timers.push(setTimeout(() => {
        unsubscribers.push(onSnapshot(collection(db, 'users', targetUid, 'categories'), (snap) => {
          isRemoteUpdateRef.current = true;
          // [v7.6.56] Confirmed-ids recording for the prune below.
          const categorySnapshotIds = new Set(snap.docs.map((d) => d.id));
          if (!snap.metadata.fromCache) {
            snap.docs.forEach((d) => { if (d.id) confirmedIdsRef.current.categories.add(d.id); });
          }
          // [v7.0.6 SAFE] filter out deprecated custom category from cloud
          const cloudCats = snap.docs
            .map((d) => ({ id: d.id, ...d.data() } as Category))
            .filter((c) => c.id !== 'cat_custom_1789797767607' && !syncQueue.isDeleteBlocked('categories', c.id));
          setCategories((prevLocal) => {
            detectConflicts('categories', prevLocal, cloudCats, user?.uid);
            // [v7.6.56] Prune categories deleted elsewhere (reload
            // hole) BEFORE the merge.
            const prunedPrev = pruneConfirmedMissing(prevLocal, categorySnapshotIds, confirmedIdsRef.current.categories, (c) => c.id, (c) => syncQueue.isEntityPending('categories', c.id) || syncQueue.isEntityInDeadLetter('categories', c.id), snap.metadata.fromCache);
            const merged = mergeById(prunedPrev, cloudCats);
            if (areArraysEqual(prevLocal, merged)) return prevLocal;
            safeSetItem('ngwe_categories', JSON.stringify(merged));
            return merged;
          });
        }, (err) => handleFirestoreError(err, OperationType.LIST, `users/${targetUid}/categories`)));
      }, 600));

      // 5. Budgets
      timers.push(setTimeout(() => {
        unsubscribers.push(onSnapshot(collection(db, 'users', targetUid, 'budgets'), (snap) => {
          isRemoteUpdateRef.current = true;
          // [v7.6.56] Confirmed-ids recording for the prune below —
          // budgets merge by categoryId, so record both the doc id
          // and the categoryId as confirmed keys.
          const budgetSnapshotKeys = new Set<string>();
          snap.docs.forEach((d) => {
            budgetSnapshotKeys.add(d.id);
            const catId = (d.data() as { categoryId?: string } | undefined)?.categoryId;
            if (catId) budgetSnapshotKeys.add(catId);
          });
          if (!snap.metadata.fromCache) {
            budgetSnapshotKeys.forEach((k) => confirmedIdsRef.current.budgets.add(k));
          }
          const cloudBudgets = snap.docs.map((d) => ({ id: d.id, ...d.data() } as unknown as BudgetConfig)).filter((b) => !syncQueue.isDeleteBlocked('budgets', b.id));
          setBudgets((prevLocal) => {
            detectConflicts('budgets', prevLocal, cloudBudgets, user?.uid);
            // [v7.6.56] Prune budgets deleted elsewhere (reload hole)
            // BEFORE the mergeByKey — keyed by categoryId.
            const prunedPrev = pruneConfirmedMissing(prevLocal, budgetSnapshotKeys, confirmedIdsRef.current.budgets, (b) => b.categoryId || b.id, (b) => syncQueue.isEntityPending('budgets', b.categoryId || b.id) || syncQueue.isEntityInDeadLetter('budgets', b.categoryId || b.id), snap.metadata.fromCache);
            const merged = mergeByKey(prunedPrev, cloudBudgets);
            if (areArraysEqual(prevLocal, merged)) return prevLocal;
            safeSetItem('ngwe_budgets', JSON.stringify(merged));
            return merged;
          });
        }, (err) => handleFirestoreError(err, OperationType.LIST, `users/${targetUid}/budgets`)));
      }, 800));

      // 6. Shops
      timers.push(setTimeout(() => {
        unsubscribers.push(onSnapshot(collection(db, 'users', targetUid, 'shops'), (snap) => {
          isRemoteUpdateRef.current = true;
          // [v7.6.56] Confirmed-ids recording for the prune below.
          const shopSnapshotIds = new Set(snap.docs.map((d) => d.id));
          if (!snap.metadata.fromCache) {
            snap.docs.forEach((d) => { if (d.id) confirmedIdsRef.current.shops.add(d.id); });
          }
          const cloudShops = snap.docs.map((d) => ({ id: d.id, ...d.data() } as ShopContact)).filter((x) => !syncQueue.isDeleteBlocked('shops', x.id));
          setShops((prevLocal) => {
            detectConflicts('shops', prevLocal, cloudShops, user?.uid);
            const map = new Map<string, ShopContact>();
            // [v7.6.56] Prune shops deleted elsewhere (reload hole)
            // BEFORE the merge — shops with outstanding work are
            // never pruned.
            const prunedPrev = pruneConfirmedMissing(prevLocal, shopSnapshotIds, confirmedIdsRef.current.shops, (s) => s.id, (s) => syncQueue.isEntityPending('shops', s.id) || syncQueue.isEntityInDeadLetter('shops', s.id), snap.metadata.fromCache);
            prunedPrev.forEach((s) => { if (s && s.id) map.set(s.id, s); });
            cloudShops.forEach((s) => { if (s && s.id) map.set(s.id, { ...map.get(s.id), ...s }); });
            const merged = Array.from(map.values());
            if (areArraysEqual(prevLocal, merged)) return prevLocal;
            safeSetItem('ngwe_shops', JSON.stringify(merged));
            return merged;
          });
        }, (err) => handleFirestoreError(err, OperationType.LIST, `users/${targetUid}/shops`)));
      }, 1000));

    return () => {
      timers.forEach(clearTimeout);
      unsubscribers.forEach(unsub => unsub());
    };
  }, [user?.uid, activeWorkspaceId]);

  // [v7.0.5] Vehicle listeners — always active.
  useEffect(() => {
    if (!user || usePgCloud()) return;

    const targetUid = activeWorkspaceId || user.uid;
    const unsubscribers: (() => void)[] = [];
    const timers: NodeJS.Timeout[] = [];

      // 7. Vehicles
      timers.push(setTimeout(() => {
        unsubscribers.push(onSnapshot(collection(db, 'users', targetUid, 'vehicles'), { includeMetadataChanges: true }, (snap) => {
          isRemoteUpdateRef.current = true;
          const cloudVehicles = snap.docs.map((d) => ({ id: d.id, ...d.data() } as Vehicle)).filter((v) => !syncQueue.isDeleteBlocked('vehicles', v.id));
          setVehicles((prevLocal) => {
            detectConflicts('vehicles', prevLocal, cloudVehicles, user?.uid);
            const merged = reconcileCloudList(prevLocal, cloudVehicles, 'vehicles', confirmedIdsRef.current.vehicles, snap.metadata.fromCache);
            if (areArraysEqual(prevLocal, merged)) return prevLocal;
            safeSetItem('ngwe_vehicles', JSON.stringify(merged));
            return merged;
          });
        }, (err) => handleFirestoreError(err, OperationType.LIST, `users/${targetUid}/vehicles`)));
      }, 1200));

      // 8. Fuel Logs
      timers.push(setTimeout(() => {
        unsubscribers.push(onSnapshot(collection(db, 'users', targetUid, 'fuelLogs'), { includeMetadataChanges: true }, (snap) => {
          isRemoteUpdateRef.current = true;
          const cloudLogs = snap.docs.map((d) => ({ id: d.id, ...d.data() } as FuelLog)).filter((f) => !syncQueue.isDeleteBlocked('fuelLogs', f.id));
          setFuelLogs((prevLocal) => {
            detectConflicts('fuelLogs', prevLocal, cloudLogs, user?.uid);
            const merged = reconcileCloudList(prevLocal, cloudLogs, 'fuelLogs', confirmedIdsRef.current.fuelLogs, snap.metadata.fromCache);
            if (areArraysEqual(prevLocal, merged)) return prevLocal;
            safeSetItem('ngwe_fuel_logs', JSON.stringify(merged));
            return merged;
          });
        }, (err) => handleFirestoreError(err, OperationType.LIST, `users/${targetUid}/fuelLogs`)));
      }, 1400));

      // 9. Maintenance
      timers.push(setTimeout(() => {
        unsubscribers.push(onSnapshot(collection(db, 'users', targetUid, 'vehicleMaintenance'), { includeMetadataChanges: true }, (snap) => {
          isRemoteUpdateRef.current = true;
          const cloudMaint = snap.docs.map((d) => ({ id: d.id, ...d.data() } as VehicleMaintenance)).filter((m) => !syncQueue.isDeleteBlocked('vehicleMaintenance', m.id));
          setVehicleMaintenance((prevLocal) => {
            detectConflicts('vehicleMaintenance', prevLocal, cloudMaint, user?.uid);
            const merged = reconcileCloudList(prevLocal, cloudMaint, 'vehicleMaintenance', confirmedIdsRef.current.vehicleMaintenance, snap.metadata.fromCache);
            if (areArraysEqual(prevLocal, merged)) return prevLocal;
            safeSetItem('ngwe_vehicle_maintenance', JSON.stringify(merged));
            return merged;
          });
        }, (err) => handleFirestoreError(err, OperationType.LIST, `users/${targetUid}/vehicleMaintenance`)));
      }, 1600));

      // 10. Tires
      timers.push(setTimeout(() => {
        unsubscribers.push(onSnapshot(collection(db, 'users', targetUid, 'tirePressureLogs'), { includeMetadataChanges: true }, (snap) => {
          isRemoteUpdateRef.current = true;
          const cloudTires = snap.docs.map((d) => ({ id: d.id, ...d.data() } as TirePressureLog)).filter((t) => !syncQueue.isDeleteBlocked('tirePressureLogs', t.id));
          setTirePressureLogs((prevLocal) => {
            detectConflicts('tirePressureLogs', prevLocal, cloudTires, user?.uid);
            const merged = reconcileCloudList(prevLocal, cloudTires, 'tirePressureLogs', confirmedIdsRef.current.tirePressureLogs, snap.metadata.fromCache);
            if (areArraysEqual(prevLocal, merged)) return prevLocal;
            safeSetItem('ngwe_tire_logs', JSON.stringify(merged));
            return merged;
          });
        }, (err) => handleFirestoreError(err, OperationType.LIST, `users/${targetUid}/tirePressureLogs`)));
      }, 1800));
    return () => {
      timers.forEach(clearTimeout);
      unsubscribers.forEach(unsub => unsub());
    };
  }, [user?.uid, activeWorkspaceId]);


  return { isCloudLoaded };
}
