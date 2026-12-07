import React, { useEffect, useRef, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { isPostgresEngine } from '../lib/dbEngine';
import { apiFetchLedgerState } from '../lib/postgresApiClient';
import { pgAddSavingsContribution, pgUpsertSavingsPot, usePgCloud } from '../lib/postgresSyncBridge';
import { db, safeSetDoc } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { safeGetItem, safeSetItem } from '../utils/storage';
import {
  SAVINGS_POTS_STORAGE_KEY,
  SAVINGS_POTS_CLOUD_FIELD,
  SavingsPot,
  SavingsPotContribution,
  SavingsPotValidationError,
  buildPotTransferTransaction,
  getPotProgress,
  getSavedAmount,
  newSavingsPotContributionId,
  newSavingsPotId,
  sanitizeSavingsPots,
  summarizeActivePots,
  todayLocalDateString,
  validateSavingsPotEntry,
  validateSavingsPotInput,
} from '../utils/savingsPots';
import type { Category, Transaction, Wallet } from '../types';
import { formatMMK, formatLakhs } from '../utils/formatters';
import { parseMyanmarNumber } from '../utils/myanmarDigits';
import { PiggyBank, Plus, Pencil, Trash2, Archive, ChevronDown, ChevronUp, X, CheckCircle2 } from 'lucide-react';
import { HeadingInfoButton, useHeadingInfo } from './HeadingInfo';
import type { Lang } from '../utils/i18n';
import { nameOf, pick, pickTpl } from '../utils/i18nText';

interface SavingsPotsProps {
  lang: Lang;
  // [v7.6.13] Wallet-transfer wiring (ALL optional): when the
  // caller passes the same wallet list the record-entry form uses plus
  // the creation callback, an entry form gains a wallet picker —
  // picking a wallet ALSO creates the matching real transaction
  // through the existing creation path. When any of the three is
  // missing, the picker is hidden and entries stay exactly as in
  // v7.6.09 (tracking-only). The component itself never writes a
  // transaction or a wallet: creation happens only inside the
  // callback, which returns the created transaction's id (or null
  // when the creation was blocked, in which case the entry is not
  // saved at all).
  wallets?: Wallet[];
  categories?: Category[];
  onCreatePotTransfer?: (tx: Omit<Transaction, 'id' | 'createdAt'>) => string | null;
}

// [v7.6.09] Named savings pots — tracking ONLY by default. Pots are
// open to everyone on local data: unlike MonthlySavingsTarget there
// is NO lock here, because a pot with no wallet picked never
// touches real money — it only records progress toward a named
// goal. [v7.6.13] Picking a wallet on an entry is the one exception:
// the entry ALSO creates a real transaction (see the props above),
// so that wallet's balance really changes. Persistence mirrors
// MonthlySavingsTarget: local storage for everyone + the `savingsPots`
// field on the user document (merge:true) for signed-in users. No
// rules change is needed (see savingsPots.ts).

function loadLocalPots(): SavingsPot[] {
  try {
    const raw = safeGetItem(SAVINGS_POTS_STORAGE_KEY);
    if (raw === null) return [];
    return sanitizeSavingsPots(JSON.parse(raw));
  } catch {
    return [];
  }
}

export const SavingsPots: React.FC<SavingsPotsProps> = ({ lang, wallets, categories, onCreatePotTransfer }) => {
  const { user } = useAuth();
  // [v7.6.13] The wallet picker exists only when the caller wired
  // all three transfer props; otherwise this section is exactly
  // the v7.6.09 tracking-only UI.
  const canTransfer = wallets !== undefined && wallets.length > 0 && onCreatePotTransfer !== undefined;
  const [pots, setPots] = useState<SavingsPot[]>(loadLocalPots);
  // [v7.6.64] Heading explanation behind an info icon.
  const savingsPotsInfo = useHeadingInfo();
  // Whether a local value was already stored when this component
  // mounted (a stored local value wins over the cloud value, exactly
  // like the month-specific key in MonthlySavingsTarget).
  const hadLocalRef = useRef<boolean>(safeGetItem(SAVINGS_POTS_STORAGE_KEY) !== null);
  const [cloudState, setCloudState] = useState<'local' | 'loading' | 'synced' | 'error'>('local');
  const cloudReadyRef = useRef(false);

  const [showCreate, setShowCreate] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createTarget, setCreateTarget] = useState('');
  const [createError, setCreateError] = useState<SavingsPotValidationError | null>(null);

  const [editingPotId, setEditingPotId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editTarget, setEditTarget] = useState('');
  const [editError, setEditError] = useState<SavingsPotValidationError | null>(null);

  const [entryPotId, setEntryPotId] = useState<string | null>(null);
  const [entryType, setEntryType] = useState<'in' | 'out'>('in');
  const [entryAmount, setEntryAmount] = useState('');
  const [entryNote, setEntryNote] = useState('');
  const [entryDate, setEntryDate] = useState(todayLocalDateString());
  // [v7.6.13] '' = no wallet picked = tracking-only entry, exactly
  // as in v7.6.09. A picked wallet id ALSO creates the transaction.
  const [entryWalletId, setEntryWalletId] = useState('');
  const [entryError, setEntryError] = useState<SavingsPotValidationError | null>(null);

  const walletNameFor = (walletId: string): string | undefined => {
    const w = wallets?.find((x) => x.id === walletId);
    if (!w) return undefined;
    return nameOf(w, lang);
  };

  const [expandedHistory, setExpandedHistory] = useState<Record<string, boolean>>({});
  const [showArchived, setShowArchived] = useState(false);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => void;
  } | null>(null);

  const errorText = (code: SavingsPotValidationError): string => {
    if (code === 'name-required') return pick('အိုးအမည်ကို ရိုက်ထည့်ပါ', 'Enter a pot name', lang);
    if (code === 'target-invalid') return pick('ပန်းတိုင်ပမာဏသည် ၀ ထက် ကြီးရပါမည်', 'Target must be greater than 0', lang);
    if (code === 'amount-invalid') return pick('ပမာဏသည် ၀ ထက် ကြီးရပါမည်', 'Amount must be greater than 0', lang);
    if (code === 'transfer-failed') return pick('ပိုက်ဆံအိတ်မှတ်တမ်း ထည့်သွင်း၍ မရပါ — ထပ်ကြိုးစားပါ', 'Could not record the wallet transaction — please try again', lang);
    return pick('စုပြီးသားထက် ပိုထုတ်၍ မရပါ', 'Cannot withdraw more than the saved amount', lang);
  };

  const persist = (next: SavingsPot[]) => {
    setPots(next);
    safeSetItem(SAVINGS_POTS_STORAGE_KEY, JSON.stringify(next));
    if (usePgCloud()) {
      for (const pot of next) {
        void pgUpsertSavingsPot(pot);
      }
      return;
    }
    if (user && cloudReadyRef.current) {
      safeSetDoc(doc(db, 'users', user.uid), { [SAVINGS_POTS_CLOUD_FIELD]: next }, { merge: true }).catch(() => {});
    }
  };

  useEffect(() => {
    if (!isPostgresEngine() || !user) {
      if (!user) {
        cloudReadyRef.current = true;
        setCloudState('local');
        return;
      }
      let cancelled = false;
      setCloudState('loading');
      getDoc(doc(db, 'users', user.uid))
        .then((snap) => {
          if (cancelled) return;
          const data = snap.exists() ? (snap.data() as Record<string, unknown>) : {};
          const cloudValue = data[SAVINGS_POTS_CLOUD_FIELD];
          if (Array.isArray(cloudValue)) {
            const cloudPots = sanitizeSavingsPots(cloudValue);
            if (!hadLocalRef.current) {
              setPots(cloudPots);
              safeSetItem(SAVINGS_POTS_STORAGE_KEY, JSON.stringify(cloudPots));
            }
          } else {
            const local = loadLocalPots();
            if (local.length > 0) {
              safeSetDoc(doc(db, 'users', user.uid), { [SAVINGS_POTS_CLOUD_FIELD]: local }, { merge: true }).catch(() => {});
            }
          }
          cloudReadyRef.current = true;
          setCloudState('synced');
        })
        .catch(() => {
          if (cancelled) return;
          cloudReadyRef.current = true;
          setCloudState('error');
        });
      return () => {
        cancelled = true;
      };
    }

    let cancelled = false;
    const onHydrated = (ev: Event) => {
      const detail = (ev as CustomEvent).detail;
      if (Array.isArray(detail) && !cancelled) {
        const clean = sanitizeSavingsPots(detail);
        setPots(clean);
        safeSetItem(SAVINGS_POTS_STORAGE_KEY, JSON.stringify(clean));
        cloudReadyRef.current = true;
        setCloudState('synced');
      }
    };
    window.addEventListener('ngwe:pg-savings-hydrated', onHydrated);
    if (usePgCloud()) {
      setCloudState('loading');
      apiFetchLedgerState()
        .then((st) => {
          if (cancelled) return;
          if (Array.isArray(st.savingsPots)) {
            const clean = sanitizeSavingsPots(st.savingsPots);
            setPots(clean);
            safeSetItem(SAVINGS_POTS_STORAGE_KEY, JSON.stringify(clean));
          }
          cloudReadyRef.current = true;
          setCloudState('synced');
        })
        .catch(() => {
          if (!cancelled) {
            cloudReadyRef.current = true;
            setCloudState('error');
          }
        });
    }
    return () => {
      cancelled = true;
      window.removeEventListener('ngwe:pg-savings-hydrated', onHydrated);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const handleCreate = () => {
    const target = parseMyanmarNumber(createTarget);
    const err = validateSavingsPotInput(createName, target);
    if (err) {
      setCreateError(err);
      return;
    }
    const pot: SavingsPot = {
      id: newSavingsPotId(),
      name: createName.trim(),
      targetAmount: target,
      createdAt: Date.now(),
      contributions: [],
    };
    persist([pot, ...pots]);
    setCreateName('');
    setCreateTarget('');
    setCreateError(null);
    setShowCreate(false);
  };

  const openEdit = (pot: SavingsPot) => {
    setEditingPotId(pot.id);
    setEditName(pot.name);
    setEditTarget(String(pot.targetAmount));
    setEditError(null);
    setEntryPotId(null);
  };

  const handleSaveEdit = (pot: SavingsPot) => {
    const target = parseMyanmarNumber(editTarget);
    const err = validateSavingsPotInput(editName, target);
    if (err) {
      setEditError(err);
      return;
    }
    persist(pots.map((p) => (p.id === pot.id ? { ...p, name: editName.trim(), targetAmount: target } : p)));
    setEditingPotId(null);
    setEditError(null);
  };

  const openEntry = (pot: SavingsPot, type: 'in' | 'out') => {
    setEntryPotId(pot.id);
    setEntryType(type);
    setEntryAmount('');
    setEntryNote('');
    setEntryDate(todayLocalDateString());
    setEntryWalletId('');
    setEntryError(null);
    setEditingPotId(null);
  };

  const handleSaveEntry = (pot: SavingsPot) => {
    const amount = parseMyanmarNumber(entryAmount);
    const err = validateSavingsPotEntry(amount, entryType, getSavedAmount(pot));
    if (err) {
      setEntryError(err);
      return;
    }
    const entryDateValue = entryDate !== '' ? entryDate : todayLocalDateString();
    // [v7.6.13] Wallet picked → create the real transaction FIRST,
    // through the existing creation path (the callback). A blocked
    // creation returns null: the pot entry is NOT saved, so the pot
    // can never claim money that never moved. The transaction id
    // links the two records; deleting the pot later never deletes
    // the transaction. No wallet picked → the v7.6.09 entry below,
    // unchanged.
    let linkedWalletId: string | undefined;
    let linkedTransactionId: string | undefined;
    if (canTransfer && entryWalletId !== '' && onCreatePotTransfer) {
      const createdId = onCreatePotTransfer(
        buildPotTransferTransaction({
          potId: pot.id,
          potName: pot.name,
          entryType,
          amount,
          walletId: entryWalletId,
          date: entryDateValue,
          note: entryNote,
          categories: categories ?? [],
        }),
      );
      if (!createdId) {
        setEntryError('transfer-failed');
        return;
      }
      linkedWalletId = entryWalletId;
      linkedTransactionId = createdId;
    }
    const contribution: SavingsPotContribution = {
      id: newSavingsPotContributionId(),
      amount,
      type: entryType,
      ...(entryNote.trim() !== '' ? { note: entryNote.trim() } : {}),
      date: entryDateValue,
    };
    if (linkedWalletId !== undefined && linkedTransactionId !== undefined) {
      contribution.walletId = linkedWalletId;
      contribution.transactionId = linkedTransactionId;
    }
    persist(
      pots.map((p) =>
        p.id === pot.id ? { ...p, contributions: [...p.contributions, contribution] } : p,
      ),
    );
    if (usePgCloud()) {
      void pgAddSavingsContribution(pot.id, contribution).catch(() => {});
    }
    setEntryPotId(null);
    setEntryError(null);
  };

  const handleArchiveToggle = (pot: SavingsPot) => {
    persist(
      pots.map((p) => {
        if (p.id !== pot.id) return p;
        const next = { ...p };
        if (next.archived === true) delete next.archived;
        else next.archived = true;
        return next;
      }),
    );
  };

  const handleDelete = (pot: SavingsPot) => {
    setConfirmState({
      title: pick('စုငွေအိုးကို ဖျက်မည်လား။', 'Delete this savings pot?', lang),
      message:
        pickTpl('"{0}" အိုးနှင့် ၎င်း၏ ထည့်သွင်း/ထုတ်ယူမှတ်တမ်းများ အားလုံးကို ဖျက်ပစ်မည် — ပိုက်ဆံအိတ်လက်ကျန်ကို မထိပါ။', 'The "{0}" pot and all of its contribution history will be deleted — wallet balances are untouched.', lang, pot.name),
      confirmLabel: pick('ဖျက်မည်', 'Delete', lang),
      onConfirm: () => persist(pots.filter((p) => p.id !== pot.id)),
    });
  };

  const activePots = pots.filter((p) => p.archived !== true);
  const archivedPots = pots.filter((p) => p.archived === true);
  const summary = summarizeActivePots(pots);

  const renderPotCard = (pot: SavingsPot) => {
    const progress = getPotProgress(pot);
    const isEditing = editingPotId === pot.id;
    const isEntering = entryPotId === pot.id;
    const historyOpen = expandedHistory[pot.id] === true;
    return (
      <div key={pot.id} data-pot-id={pot.id} data-pot-name={pot.name} className="rounded-2xl border border-slate-200 bg-white p-3.5 space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h4 className="font-bold text-sm text-slate-900 truncate">{pot.name}</h4>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {pick('ပန်းတိုင်', 'Target', lang)}: <span title={formatMMK(pot.targetAmount)}>{formatLakhs(pot.targetAmount, lang)}</span>
              {' · '}
              {pick('စုပြီးသား', 'Saved', lang)}: <span title={formatMMK(progress.saved)}>{formatLakhs(progress.saved, lang)}</span>
            </p>
          </div>
          {progress.complete && (
            <span className="shrink-0 inline-flex items-center gap-1 text-[11px] font-extrabold px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {pick('ပြည့်စုံပြီ', 'Complete', lang)}
            </span>
          )}
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-500">
              {pick('လိုသေးသည်', 'Remaining', lang)}: <span className="font-bold text-slate-800" title={formatMMK(progress.remaining)}>{formatLakhs(progress.remaining, lang)}</span>
            </span>
            <span className="font-bold text-slate-900">
              {progress.clampedPercent}%{' '}
              <span className="text-[11px] font-normal text-slate-500" title={`${formatMMK(progress.saved)} / ${formatMMK(pot.targetAmount)}`}>
                ({formatLakhs(progress.saved, lang)} / {formatLakhs(pot.targetAmount, lang)})
              </span>
            </span>
          </div>
          <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden border border-slate-200/60">
            <div
              className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-400 transition-all duration-500"
              style={{ width: `${progress.clampedPercent}%` }}
            />
          </div>
        </div>

        {isEditing ? (
          <div className="space-y-2 rounded-xl bg-slate-50 border border-slate-200 p-3">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-600">{pick('အိုးအမည်', 'Pot name', lang)}</label>
              <input
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm font-semibold text-slate-900 focus:outline-none focus:border-emerald-500"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-600">{pick('ပန်းတိုင်ပမာဏ (MMK)', 'Target amount (MMK)', lang)}</label>
              <input
                type="text"
                inputMode="decimal"
                value={editTarget}
                onChange={(e) => setEditTarget(e.target.value)}
                className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm font-semibold text-slate-900 focus:outline-none focus:border-emerald-500"
              />
            </div>
            {editError && <p className="text-xs font-semibold text-rose-600">{errorText(editError)}</p>}
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingPotId(null)}
                className="min-h-11 px-4 py-2 rounded-xl text-xs font-medium text-slate-600 hover:bg-slate-100 border border-slate-300 cursor-pointer"
              >
                {pick('မလုပ်တော့ပါ', 'Cancel', lang)}
              </button>
              <button
                type="button"
                onClick={() => handleSaveEdit(pot)}
                className="min-h-11 px-4 py-2 rounded-xl text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 cursor-pointer"
              >
                {pick('သိမ်းမည်', 'Save', lang)}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-pot-action="add"
              onClick={() => openEntry(pot, 'in')}
              className="min-h-11 px-3.5 py-2 rounded-xl text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 cursor-pointer"
            >
              {pick('ထည့်မည်', 'Add', lang)}
            </button>
            <button
              type="button"
              data-pot-action="withdraw"
              onClick={() => openEntry(pot, 'out')}
              className="min-h-11 px-3.5 py-2 rounded-xl text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-300 cursor-pointer"
            >
              {pick('ထုတ်မည်', 'Withdraw', lang)}
            </button>
            <button
              type="button"
              data-pot-action="edit"
              onClick={() => openEdit(pot)}
              className="min-h-11 inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 border border-slate-200 cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" />
              {pick('ပြင်မည်', 'Edit', lang)}
            </button>
            <button
              type="button"
              data-pot-action="archive"
              onClick={() => handleArchiveToggle(pot)}
              className="min-h-11 inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 border border-slate-200 cursor-pointer"
            >
              <Archive className="w-3.5 h-3.5" />
              {pot.archived === true ? (pick('ပြန်ဖော်မည်', 'Restore', lang)) : (pick('သိမ်းထားမည်', 'Archive', lang))}
            </button>
            <button
              type="button"
              data-pot-action="delete"
              onClick={() => handleDelete(pot)}
              className="min-h-11 inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold text-rose-600 hover:bg-rose-50 border border-rose-200 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {pick('ဖျက်မည်', 'Delete', lang)}
            </button>
          </div>
        )}

        {isEntering && (
          <div className="space-y-2 rounded-xl bg-slate-50 border border-slate-200 p-3">
            <div className="flex items-center gap-1 bg-white p-1 rounded-xl border border-slate-200 self-start text-xs font-bold w-fit">
              <button
                type="button"
                onClick={() => setEntryType('in')}
                className={`px-3 py-1.5 rounded-lg cursor-pointer ${entryType === 'in' ? 'bg-emerald-600 text-white' : 'text-slate-500'}`}
              >
                {pick('ထည့်မည်', 'Add', lang)}
              </button>
              <button
                type="button"
                onClick={() => setEntryType('out')}
                className={`px-3 py-1.5 rounded-lg cursor-pointer ${entryType === 'out' ? 'bg-slate-800 text-white' : 'text-slate-500'}`}
              >
                {pick('ထုတ်မည်', 'Withdraw', lang)}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1.5 min-w-0">
                <label className="text-xs font-semibold text-slate-600">{pick('ပမာဏ (MMK)', 'Amount (MMK)', lang)}</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={entryAmount}
                  onChange={(e) => setEntryAmount(e.target.value)}
                  placeholder="0"
                  className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm font-bold text-slate-900 focus:outline-none focus:border-emerald-500"
                />
              </div>
              <div className="space-y-1.5 min-w-0">
                <label className="text-xs font-semibold text-slate-600">{pick('ရက်စွဲ', 'Date', lang)}</label>
                <input
                  type="date"
                  value={entryDate}
                  onChange={(e) => setEntryDate(e.target.value)}
                  className="w-full min-w-0 bg-white border border-slate-300 rounded-xl px-2 py-2 text-[13px] font-semibold text-slate-900 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-600">{pick('မှတ်ချက် (မဖြစ်မနေ မဟုတ်)', 'Note (optional)', lang)}</label>
              <input
                type="text"
                value={entryNote}
                onChange={(e) => setEntryNote(e.target.value)}
                className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm text-slate-900 focus:outline-none focus:border-emerald-500"
              />
            </div>
            {canTransfer && (
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-600">{pick('ပိုက်ဆံအိတ်', 'Wallet', lang)}</label>
                <select
                  data-pot-wallet-select
                  value={entryWalletId}
                  onChange={(e) => setEntryWalletId(e.target.value)}
                  className="w-full min-h-11 bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm font-semibold text-slate-900 focus:outline-none focus:border-emerald-500"
                >
                  <option value="">
                    {pick('ပိုက်ဆံအိတ် မရွေး (ခြေရာခံခြင်းသာ)', 'No wallet (tracking only)', lang)}
                  </option>
                  {wallets?.map((w) => (
                    <option key={w.id} value={w.id}>
                      {nameOf(w, lang)}
                    </option>
                  ))}
                </select>
                {entryWalletId !== '' && (
                  <p data-pot-transfer-notice className="text-xs font-semibold text-amber-700">
                    {entryType === 'in'
                      ? (pick('ပိုက်ဆံအိတ်ထဲက တကယ် လျော့မည်', 'The wallet balance will really decrease.', lang))
                      : (pick('ပိုက်ဆံအိတ်ထဲ တကယ် တိုးမည်', 'The wallet balance will really increase.', lang))}
                  </p>
                )}
              </div>
            )}
            {entryError && <p className="text-xs font-semibold text-rose-600">{errorText(entryError)}</p>}
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEntryPotId(null)}
                className="min-h-11 px-4 py-2 rounded-xl text-xs font-medium text-slate-600 hover:bg-slate-100 border border-slate-300 cursor-pointer"
              >
                {pick('မလုပ်တော့ပါ', 'Cancel', lang)}
              </button>
              <button
                type="button"
                onClick={() => handleSaveEntry(pot)}
                className="min-h-11 px-4 py-2 rounded-xl text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 cursor-pointer"
              >
                {pick('သိမ်းမည်', 'Save', lang)}
              </button>
            </div>
          </div>
        )}

        <div>
          <button
            type="button"
            data-pot-action="history"
            onClick={() => setExpandedHistory((prev) => ({ ...prev, [pot.id]: !historyOpen }))}
            className="inline-flex items-center gap-1 text-xs font-bold text-slate-600 hover:text-slate-900 cursor-pointer min-h-11 px-1"
          >
            {historyOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            {pickTpl('မှတ်တမ်း ({0})', 'History ({0})', lang, pot.contributions.length)}
          </button>
          {historyOpen && (
            <div className="mt-1 space-y-1.5">
              {pot.contributions.length === 0 ? (
                <p className="text-xs text-slate-400 py-1">{pick('မှတ်တမ်း မရှိသေးပါ', 'No entries yet', lang)}</p>
              ) : (
                [...pot.contributions].reverse().map((c) => (
                  <div key={c.id} className="flex items-center justify-between gap-2 text-xs bg-slate-50 border border-slate-100 rounded-lg px-3 py-2">
                    <div className="min-w-0">
                      <span className="text-slate-500">{c.date}</span>
                      {c.note && <span className="text-slate-700 truncate"> · {c.note}</span>}
                      {c.walletId && walletNameFor(c.walletId) && (
                        <span data-pot-entry-wallet className="text-slate-500"> · {walletNameFor(c.walletId)}</span>
                      )}
                    </div>
                    <span
                      className={`font-bold shrink-0 ${c.type === 'in' ? 'text-emerald-600' : 'text-rose-600'}`}
                      title={formatMMK(c.amount)}
                    >
                      {c.type === 'in' ? '+' : '−'}
                      {formatLakhs(c.amount, lang)}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div id="savings-pots-section" className="rounded-2xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0 border border-emerald-200">
            <PiggyBank className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1">
              <h3 className="font-bold text-sm text-slate-900">{pick('စုငွေအိုး', 'Savings Pots', lang)}</h3>
              {/* [v7.6.64] Heading explanation behind an info icon. */}
              <HeadingInfoButton info={savingsPotsInfo} lang={lang} />
            </div>
            {savingsPotsInfo.open && (
            <p className="text-[11px] text-slate-500 leading-snug">
              {pick('စုငွေအိုးက တိုးတက်မှုကို ခြေရာခံခြင်းသာ — ပိုက်ဆံအိတ်လက်ကျန်ကို မထိပါ', 'Savings pots track progress only — wallet balances are untouched.', lang)}
            </p>
            )}
          </div>
        </div>
        <button
          type="button"
          id="savings-pot-create-btn"
          onClick={() => {
            setShowCreate((v) => !v);
            setCreateError(null);
          }}
          className="shrink-0 min-h-11 inline-flex items-center gap-1 px-3.5 py-2 rounded-xl text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          {pick('အိုးအသစ် ဖန်တီးမည်', 'New pot', lang)}
        </button>
      </div>

      {pots.length > 0 && (
        <p className="text-xs text-slate-600">
          {pickTpl('အိုး {0} ခု · စုပြီးသား {1} / ပန်းတိုင် {2}', '{0} pot{3} · saved {1} / target {2}', lang, summary.potCount, formatLakhs(summary.totalSaved, lang), formatLakhs(summary.totalTarget, lang), summary.potCount === 1 ? '' : 's')}
        </p>
      )}

      {showCreate && (
        <div className="space-y-1.5 rounded-2xl border border-slate-200 bg-white p-3.5">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-600">{pick('အိုးအမည်', 'Pot name', lang)}</label>
            <input
              type="text"
              id="savings-pot-name-input"
              value={createName}
              onChange={(e) => setCreateName(e.target.value)}
              placeholder={pick('ဥပမာ — ဆိုင်ကယ် အသစ်', 'e.g. New motorbike', lang)}
              className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm font-semibold text-slate-900 focus:outline-none focus:border-emerald-500"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-600">{pick('ပန်းတိုင်ပမာဏ (MMK)', 'Target amount (MMK)', lang)}</label>
            <input
              type="text"
              id="savings-pot-target-input"
              inputMode="decimal"
              value={createTarget}
              onChange={(e) => setCreateTarget(e.target.value)}
              placeholder="0"
              className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm font-semibold text-slate-900 focus:outline-none focus:border-emerald-500"
            />
          </div>
          {createError && <p className="text-xs font-semibold text-rose-600">{errorText(createError)}</p>}
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="min-h-11 px-4 py-2 rounded-xl text-xs font-medium text-slate-600 hover:bg-slate-100 border border-slate-300 cursor-pointer"
            >
              {pick('မလုပ်တော့ပါ', 'Cancel', lang)}
            </button>
            <button
              type="button"
              id="savings-pot-save-btn"
              onClick={handleCreate}
              className="min-h-11 px-4 py-2 rounded-xl text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 cursor-pointer"
            >
              {pick('ဖန်တီးမည်', 'Create pot', lang)}
            </button>
          </div>
        </div>
      )}

      {activePots.length === 0 && archivedPots.length === 0 ? (
        <p className="text-xs text-slate-500 py-2 text-center">
          {pick('စုငွေအိုး မရှိသေးပါ — အိုးအသစ် ဖန်တီးပြီး ပန်းတိုင်ထားစုပါ', 'No savings pots yet — create a pot and start saving toward a goal.', lang)}
        </p>
      ) : (
        <div className="space-y-3">{activePots.map(renderPotCard)}</div>
      )}

      {archivedPots.length > 0 && (
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => setShowArchived((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-bold text-slate-600 hover:text-slate-900 cursor-pointer min-h-11 px-1"
          >
            {showArchived ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            {pickTpl('သိမ်းထားသော အိုးများ ({0})', 'Archived pots ({0})', lang, archivedPots.length)}
          </button>
          {showArchived && <div className="space-y-3 opacity-90">{archivedPots.map(renderPotCard)}</div>}
        </div>
      )}

      <div className="text-[10px] font-semibold text-slate-400 pt-0.5">
        {cloudState === 'synced'
          ? (pick('☁️ Cloud Sync ပြုလုပ် — စက်တိုင်း တူညီမည်', '☁️ Cloud synced — same on every device', lang))
          : cloudState === 'loading'
          ? (pick('☁️ Cloud နှင့် ချိတ်ဆက်နေသည်...', '☁️ Syncing with cloud...', lang))
          : cloudState === 'error'
          ? (pick('⚠️ Cloud နှင့် ချိတ်ဆက်၍ မရပါ — ဒီစက်မှာသာ သက်ရောက်သည်', '⚠️ Cloud unreachable — applies on this device only', lang))
          : (pick('📱 ဒီစက်မှာသာ သက်ရောက်သည်', '📱 Applies on this device only', lang))}
      </div>

      {/* App-styled delete confirm (same pattern as DebtsView). */}
      {confirmState && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-3xl shadow-xl border border-slate-200 p-6 space-y-4">
            <h3 className="font-bold text-base text-slate-900">{confirmState.title}</h3>
            <p className="text-sm text-slate-600 whitespace-pre-line leading-relaxed">{confirmState.message}</p>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmState(null)}
                className="px-4 py-2.5 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold text-sm cursor-pointer"
              >
                {pick('မလုပ်တော့ပါ', 'Cancel', lang)}
              </button>
              <button
                type="button"
                onClick={() => {
                  const action = confirmState.onConfirm;
                  setConfirmState(null);
                  action();
                }}
                className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-sm cursor-pointer"
              >
                {confirmState.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
