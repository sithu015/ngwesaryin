import React, { useState } from 'react';
import { Plus, ArrowUpRight, ArrowDownLeft, Phone, Clock, AlertTriangle, CreditCard, Trash2, Lock, ChevronDown, ChevronUp, Pencil } from 'lucide-react';
import { JadeEmptyStateArt } from './icons/JadeReserveIcons';
import { Debt, PlanType, Wallet } from '../types';
import { formatMMK, formatLakhs, formatShortDate, isOverdue } from '../utils/formatters';
import { buildWalletMap, getMatchingWalletIds } from '../utils/walletBalance';
import { getPickedWallets, getSingleSelectedWalletId } from '../utils/walletSelectionLabel';
import { convertToMMK, formatCurrency } from '../utils/currency';
import { useAuth } from '../context/AuthContext';
import { usePreferences } from '../context/PreferencesContext';
import { HeadingInfoButton, useHeadingInfo } from './HeadingInfo';
import type { Lang } from '../utils/i18n';
import { labelOf, nameOf, pick, pickTpl } from '../utils/i18nText';

interface DebtsViewProps {
  debts: Debt[];
  wallets: Wallet[];
  plan: PlanType;
  maxFreeDebts: number;
  lang: Lang;
  onAddDebt: () => void;
  onRecordRepayment: (debt: Debt) => void;
  onDeleteDebt: (id: string) => void;
  onDeleteRepayment?: (debtId: string, repaymentId: string) => void;
  onEditRepayment?: (debt: Debt, repayment: { id: string; amount: number; date: string; walletId: string; note?: string }) => void;
  onToggleStatus: (id: string) => void;
  // [v7.5.55 D28] Edit a debt (App wiring: onEditDebt opens DebtModal in
  // edit mode with onUpdate={handleUpdateDebt}).
  onEditDebt?: (debt: Debt) => void;
  onOpenUpgradeModal: () => void;
  // [v7.6.69] ONE global wallet pick held by App: the filter chips
  // read the same triple every view uses and write single picks
  // back (null = reset all views). A multi-wallet pick made
  // elsewhere narrows this list too; the chips show the single
  // pick, or All when the pick is not exactly one wallet.
  selectedWalletIds: string[];
  selectedWallet: string;
  onPickSingleWallet: (walletId: string | null) => void;
}

export const DebtsView: React.FC<DebtsViewProps> = ({
  debts,
  wallets,
  plan,
  maxFreeDebts,
  lang,
  onAddDebt,
  onRecordRepayment,
  onDeleteDebt,
  onDeleteRepayment,
  onEditRepayment,
  onToggleStatus,
  onEditDebt,
  onOpenUpgradeModal,
  selectedWalletIds,
  selectedWallet,
  onPickSingleWallet,
}) => {
  const [activeTab, setActiveTab] = useState<'all' | 'receivable' | 'payable' | 'settled'>('all');
  // [v7.6.64] Heading explanations behind info icons (one state per
  // heading; opening one never opens another).
  const debtsHeaderInfo = useHeadingInfo();
  const receivableInfo = useHeadingInfo();
  const payableInfo = useHeadingInfo();
  const [expandedDebtId, setExpandedDebtId] = useState<string | null>(null);
  // [v7.5.60 S-47] App-styled confirm modal state (replaces native
  // window.confirm). The message keeps the exact amounts, like before.
  const [confirmState, setConfirmState] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => void;
  } | null>(null);

  const { user } = useAuth();
  const { hideBalances } = usePreferences();

  // [v7.5.60 M-12] Shared debts are read-only for collaborators (same
  // rule as the handlers' canMutateSharedDebt): only the wallet owner
  // or the debt's creator may mutate one. Everyone else sees the card
  // with a read-only badge and no edit/delete/repay/settle buttons.
  const canMutateDebt = (debt: Debt): boolean => {
    const w = walletMap.get(debt.walletId);
    const isShared = !!w && (!!w.isSharedFromOther || (w.sharedWith?.length || 0) > 0);
    if (!isShared) return true;
    if (!w || !w.isSharedFromOther || !w.ownerUid || w.ownerUid === user?.uid) return true;
    if (debt.createdBy && user?.uid && debt.createdBy !== user.uid) return false;
    return true;
  };
  const sharedDebtBadgeName = (debt: Debt): string => {
    if (debt.createdByName && debt.createdByName.trim()) return debt.createdByName.trim();
    const w = walletMap.get(debt.walletId);
    const owner = (w?.ownerName || '').trim();
    if (owner && owner.toLowerCase() !== 'partner') return owner;
    const email = (w?.ownerEmail || '').trim();
    if (email) return email.split('@')[0];
    return pick('ပိုင်ရှင်', 'the owner', lang);
  };

  const walletMap = buildWalletMap(wallets);

  // [v7.6.69] Filter from the global pick: the chips show the
  // exactly-one pick (or All); a multi-wallet pick made elsewhere
  // narrows the list to those wallets (debt's wallet or any
  // repayment wallet in the set). No pick = all debts.
  const selectedWalletFilter = getSingleSelectedWalletId(selectedWalletIds, selectedWallet) ?? 'all';
  const pickedWalletIds = React.useMemo(() => {
    const picked = getPickedWallets(wallets, selectedWalletIds, selectedWallet);
    return picked ? getMatchingWalletIds(picked) : null;
  }, [wallets, selectedWalletIds, selectedWallet]);

  // Filter debts by selected wallet
  const walletFilteredDebts = React.useMemo(() => {
    if (!pickedWalletIds) return debts;
    return debts.filter((d) => pickedWalletIds.has(d.walletId) || d.repayments?.some((r) => pickedWalletIds.has(r.walletId)));
  }, [debts, pickedWalletIds]);

  const activeDebts = walletFilteredDebts.filter((d) => d.status === 'active');
  const settledDebts = walletFilteredDebts.filter((d) => d.status === 'settled');

  // [v7.5.55 D12] Convert using the DEBT's currency (explicit Debt.currency,
  // else its wallet's currency). The wallet's pinned rate only applies when
  // it is the same currency; otherwise the default rate for the currency is used.
  const debtCurrency = (d: Debt) => {
    const w = walletMap.get(d.walletId);
    return d.currency || w?.currency || 'MMK';
  };
  const convertDebtAmountToMMK = (d: Debt, amount: number) => {
    const w = walletMap.get(d.walletId);
    const cur = debtCurrency(d);
    const rate = w && (w.currency || 'MMK') === cur ? w.exchangeRate : undefined;
    return convertToMMK(amount, cur, rate);
  };
  const convertDebtToMMK = (d: Debt) => {
    const remaining = Math.max(0, d.totalAmount - d.paidAmount);
    return convertDebtAmountToMMK(d, remaining);
  };

  // Calculations
  const totalReceivable = activeDebts
    .filter((d) => d.type === 'receivable')
    .reduce((sum, d) => sum + convertDebtToMMK(d), 0);

  const totalPayable = activeDebts
    .filter((d) => d.type === 'payable')
    .reduce((sum, d) => sum + convertDebtToMMK(d), 0);

  // Filter list
  const filteredDebts = walletFilteredDebts.filter((d) => {
    if (activeTab === 'settled') return d.status === 'settled';
    if (d.status === 'settled' && activeTab !== 'all') return false;
    if (activeTab === 'receivable') return d.type === 'receivable' && d.status === 'active';
    if (activeTab === 'payable') return d.type === 'payable' && d.status === 'active';
    return true;
  });

  const isAtLimit = plan !== 'premium' && activeDebts.length >= maxFreeDebts;

  const toggleExpand = (id: string) => {
    setExpandedDebtId(expandedDebtId === id ? null : id);
  };

  // [v7.5.55 D32] Overdue debts first, then earliest due date, then newest.
  const sortedFilteredDebts = React.useMemo(() => {
    return [...filteredDebts].sort((a, b) => {
      const aOver = a.status === 'active' && isOverdue(a.dueDate);
      const bOver = b.status === 'active' && isOverdue(b.dueDate);
      if (aOver !== bOver) return aOver ? -1 : 1;
      const aDue = a.dueDate || '9999-99-99';
      const bDue = b.dueDate || '9999-99-99';
      if (aDue !== bDue) return aDue < bDue ? -1 : 1;
      return (b.createdAt || 0) - (a.createdAt || 0);
    });
  }, [filteredDebts]);

  // [v7.5.55 D32] Same person with several debts, grouped with a per-person
  // remaining total (group order follows the sorted list).
  const personGroups = React.useMemo(() => {
    const groups: { key: string; personName: string; debts: Debt[]; totalRemainingMMK: number }[] = [];
    const byKey = new Map<string, (typeof groups)[number]>();
    sortedFilteredDebts.forEach((d) => {
      const key = d.personName.trim().toLowerCase();
      let g = byKey.get(key);
      if (!g) {
        g = { key, personName: d.personName, debts: [], totalRemainingMMK: 0 };
        byKey.set(key, g);
        groups.push(g);
      }
      g.debts.push(d);
      g.totalRemainingMMK += convertDebtToMMK(d);
    });
    return groups;
  }, [sortedFilteredDebts]);

  // [v7.5.55 D5] Mark Settled / Reopen must be confirmed with the EXACT
  // amount and what it will do to real money — one tap used to invent a
  // repayment for the whole remaining balance plus a wallet transaction.
  const handleToggleClick = (debt: Debt) => {
    const cur = debtCurrency(debt);
    if (debt.status === 'active') {
      const remaining = Math.max(0, debt.totalAmount - debt.paidAmount);
      if (remaining <= 0) {
        onToggleStatus(debt.id);
        return;
      }
      const direction = debt.type === 'receivable'
        ? (pick('ငွေပြန်ဝင်လာမည် (ဝင်ငွေ)', 'money will come IN (income)', lang))
        : (pick('ငွေထွက်သွားမည် (ထွက်ငွေ)', 'money will go OUT (expense)', lang));
      setConfirmState({
        title: pick('အကြွေးကြေပြီဟု သတ်မှတ်မလား?', 'Mark debt as settled?', lang),
        message: lang === 'my'
          ? `“${debt.personName}” ၏ အကြွေးကို ကြေပြီဟု သတ်မှတ်မလား?\n\nကျန်ငွေ: ${formatCurrency(remaining, cur)}\nဤလုပ်ဆောင်ချက်သည် ကျန်ငွေ ${formatCurrency(remaining, cur)} အတွက် ငွေဆပ်မှတ်တမ်း တစ်ခု အလိုအလျောက် ဖန်တီးပြီး ပိုက်ဆံအိတ်တွင် ${direction} အဖြစ် တကယ့် ငွေစာရင်း (transaction) တစ်ခု ထည့်သွင်းပါမည်။`
          : `Mark "${debt.personName}"'s debt as settled?\n\nRemaining: ${formatCurrency(remaining, cur)}\nThis will create a repayment record for ${formatCurrency(remaining, cur)} and book a REAL wallet transaction (${direction}).`,
        confirmLabel: pick('ကြေပြီဟု သတ်မှတ်မည်', 'Mark Settled', lang),
        onConfirm: () => onToggleStatus(debt.id),
      });
      return;
    }
    // Reopen
    const settlementReps = (debt.repayments || []).filter((r) => r.id.startsWith('rep_settle_'));
    if (settlementReps.length > 0) {
      setConfirmState({
        title: pick('အကြွေးကို ပြန်ဖွင့်မလား?', 'Reopen this debt?', lang),
        message: lang === 'my'
          ? `“${debt.personName}” ၏ အကြွေးကို ပြန်ဖွင့်မလား?\n\nအလိုအလျောက် ကျေဇယား ငွေဆပ်မှတ်တမ်း (${settlementReps.length} ခု) နှင့် ၎င်း၏ တွဲဖက် ငွေစာရင်းများကို ဖျက်ပါမည်။`
          : `Reopen "${debt.personName}"'s debt?\n\nThe auto-settlement repayment (${settlementReps.length} record(s)) and its linked wallet transaction(s) will be deleted.`,
        confirmLabel: pick('ပြန်ဖွင့်မည်', 'Reopen', lang),
        onConfirm: () => onToggleStatus(debt.id),
      });
      return;
    }
    // Naturally settled: the handler removes the most recent repayment(s)
    // until paid < total — name exactly which records that deletes.
    const sorted = [...(debt.repayments || [])].sort((a, b) =>
      (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0));
    // Same basis as the handler: paid is the sum of the repayment records.
    let paid = (debt.repayments || []).reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
    const toRemove: typeof sorted = [];
    for (const r of sorted) {
      if (paid < debt.totalAmount) break;
      toRemove.push(r);
      paid -= Number(r.amount) || 0;
    }
    if (toRemove.length === 0) {
      onToggleStatus(debt.id);
      return;
    }
    const desc = toRemove
      .map((r) => `${formatCurrency(r.amount, cur)} (${formatShortDate(r.date)})`)
      .join(', ');
    setConfirmState({
      title: pick('အကြွေးကို ပြန်ဖွင့်မလား?', 'Reopen this debt?', lang),
      message: lang === 'my'
        ? `“${debt.personName}” ၏ အကြွေးကို ပြန်ဖွင့်မလား?\n\nဤအကြွေးသည် ပုံမှန် ငွေဆပ်မှုများဖြင့် ကြေခဲ့ခြင်း ဖြစ်ပါသည်။ ပြန်ဖွင့်ရန် နောက်ဆုံး ငွေဆပ်မှတ်တမ်း(များ) ကို ဖျက်ရပါမည်:\n${desc}\n\nထို မှတ်တမ်းများနှင့် ၎င်းတို့၏ တွဲဖက် ငွေစာရင်း (wallet transaction) များကို ဖျက်ပါမည်။`
        : `Reopen "${debt.personName}"'s debt?\n\nThis debt was settled by ordinary repayments. To reopen it the most recent repayment(s) must be removed:\n${desc}\n\nThose records and their linked wallet transactions will be deleted.`,
      confirmLabel: pick('ပြန်ဖွင့်မည်', 'Reopen', lang),
      onConfirm: () => onToggleStatus(debt.id),
    });
  };

  return (
    <div className="space-y-3">
      {/* [v7.6.42] space-y-3 — gaps only, no content change. */}
      {/* Top Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200/80 shadow-xs">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              {pick('အကြွေး စာရင်းများ (ပေးရန် / ရရန်)', 'Debt & Loan Manager', lang)}
            </h1>
            <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
              {activeDebts.length} {pick('ခု လက်ကျန်', 'active', lang)}
            </span>
            {/* [v7.5.60 S-43] Usage is ALWAYS visible, not only at the
                limit — "အကြွေး ၃/၅ ခု" like the budget quota chip. */}
            <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200" title={pick('အကြွေး ကန့်သတ်ချက် အသုံးပြုမှု', 'Debt limit usage', lang)}>
              {plan === 'premium' || maxFreeDebts <= 0
                ? (pickTpl('အကြွေး {0} ခု', '{0} debts', lang, activeDebts.length))
                : (pickTpl('အကြွေး {0}/{1} ခု', 'Debts {0}/{1}', lang, activeDebts.length, maxFreeDebts))}
            </span>
            {/* [v7.6.64] Heading explanation behind an info icon. */}
            <HeadingInfoButton info={debtsHeaderInfo} lang={lang} />
          </div>
          {debtsHeaderInfo.open && (
          <p className="text-xs sm:text-sm text-slate-500 mt-1 font-normal">
            {pick('သူများဆီက ရရန်ရှိငွေနှင့် သူများကို ပြန်ပေးရန်ရှိငွေများကို အကြေဆပ်သည်အထိ မှတ်တမ်းတင်ပါ', 'Track loans, customer credits, and personal debts with installment tracking', lang)}
          </p>
          )}
        </div>

        <button
          id="debt-add-btn"
          onClick={() => {
            if (isAtLimit) {
              onOpenUpgradeModal();
            } else {
              onAddDebt();
            }
          }}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold text-white bg-amber-600 hover:bg-amber-700 shadow-xs active:scale-95 transition-all cursor-pointer self-start md:self-auto"
        >
          <Plus className="w-4 h-4 text-white stroke-[2.5]" />
          <span>{pick('+ အကြွေးသစ်မှတ်မည်', '+ Add Debt / Loan', lang)}</span>
        </button>
      </div>

      {/* Limit Notice if Free and close to limit */}
      {isAtLimit && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs sm:text-sm text-amber-900 font-medium min-w-0">
            <Lock className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              {pickTpl('Free Plan တွင် အကြွေးစာရင်း အများဆုံး {0} ခုသာ မှတ်တမ်းတင်နိုင်ပါသည်။ အကန့်အသတ်မဲ့ သုံးရန် Premium သို့ အဆင့်မြှင့်ပါ။', 'You reached the Free Plan limit of {0} active debt records. Upgrade to Premium for unlimited tracking.', lang, maxFreeDebts)}
            </span>
          </div>
          <button
            onClick={onOpenUpgradeModal}
            className="px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-600 text-white hover:bg-amber-700 whitespace-nowrap"
          >
            {pick('အဆင့်မြှင့်မည်', 'Upgrade', lang)}
          </button>
        </div>
      )}

      {/* Wallet Filter Selector Bar */}
      <div className="bg-white p-3.5 rounded-2xl border border-slate-200/80 shadow-xs space-y-1.5">
        <div className="flex items-center justify-between">
          <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
            <CreditCard className="w-4 h-4 text-amber-600" />
            <span>{pick('အကောင့်အလိုက် အကြွေးကြည့်ရန် (Filter Debts by Wallet):', 'Filter Debts by Wallet:', lang)}</span>
          </label>
          {selectedWalletFilter !== 'all' && (
            <button
              type="button"
              onClick={() => onPickSingleWallet(null)}
              className="text-xs font-semibold text-amber-700 hover:underline cursor-pointer"
            >
              {pick('အကောင့် အားလုံးပြပါ', 'Show All Wallets', lang)}
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <button
            type="button"
            onClick={() => onPickSingleWallet(null)}
            className={`px-3 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              selectedWalletFilter === 'all'
                ? 'bg-amber-600 text-white shadow-xs'
                : 'bg-slate-100 hover:bg-slate-200/80 text-slate-700 border border-slate-200'
            }`}
          >
            🌐 {pick('အကောင့် အားလုံး (All Wallets)', 'All Wallets', lang)}
          </button>

          {wallets.map((w) => {
            const isSelected = selectedWalletFilter === w.id;
            const walletDebts = debts.filter((d) => d.status === 'active' && (d.walletId === w.id || d.repayments?.some((r) => r.walletId === w.id)));
            return (
              <button
                key={w.id}
                type="button"
                onClick={() => onPickSingleWallet(w.id)}
                className={`px-3 py-2.5 rounded-xl text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
                  isSelected
                    ? 'bg-amber-600 text-white shadow-xs'
                    : 'bg-white hover:bg-slate-100 text-slate-700 border border-slate-200'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full"
                  style={{ backgroundColor: w.color || '#F59E0B' }}
                />
                <span>{nameOf(w, lang)}</span>
                {walletDebts.length > 0 && (
                  <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
                    isSelected ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-900'
                  }`}>
                    {walletDebts.length}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* KPI Cards: Receivable vs Payable */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {/* Receivable (ရရန်ရှိ) */}
        <div className="bg-white p-3.5 rounded-2xl border border-slate-200/80 shadow-xs hover:border-slate-300 transition-all">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center border border-emerald-100">
                <ArrowDownLeft className="w-5 h-5 stroke-[2.5]" />
              </div>
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-emerald-800">
                  {pick('သူများဆီက ရရန်ရှိငွေ (Receivable)', 'Money Owed to You', lang)}
                </h3>
                {receivableInfo.open && (
                <p className="text-[11px] text-slate-400 font-normal">
                  {pick('ငွေချေးထားခြင်း၊ ပစ္စည်းအကြွေးရရန်', 'Loans you gave / sales credits', lang)}
                </p>
                )}
              </div>
            </div>
            {/* [v7.6.64] Heading explanation behind an info icon. */}
            <HeadingInfoButton info={receivableInfo} lang={lang} />
          </div>
          <div className="mt-4">
            {/* [v7.5.60 S-40] DISPLAY in lakhs (input stays full kyat);
                the exact kyat value is the title tooltip. */}
            <div className="text-2xl sm:text-3xl font-bold text-emerald-700 tracking-tight" title={hideBalances ? undefined : formatMMK(totalReceivable)}>
              {hideBalances ? '••••' : formatLakhs(totalReceivable, lang)}
            </div>
            <div className="text-xs text-slate-500 mt-1 font-medium">
              {activeDebts.filter((d) => d.type === 'receivable').length}{' '}
              {pick('ဦး ဆီမှ ပြန်ရရန်ရှိသည်', 'active receivables', lang)}
            </div>
          </div>
        </div>

        {/* Payable (ပေးရန်ရှိ) */}
        <div className="bg-white p-3.5 rounded-2xl border border-slate-200/80 shadow-xs hover:border-slate-300 transition-all">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-700 flex items-center justify-center border border-rose-100">
                <ArrowUpRight className="w-5 h-5 stroke-[2.5]" />
              </div>
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-rose-800">
                  {pick('သူများကို ပေးရန်ရှိငွေ (Payable)', 'Debts You Owe', lang)}
                </h3>
                {payableInfo.open && (
                <p className="text-[11px] text-slate-400 font-normal">
                  {pick('ချေးငှားထားငွေ၊ ဝယ်ယူထားသည့်အကြွေး', 'Money you borrowed / bills owed', lang)}
                </p>
                )}
              </div>
            </div>
            {/* [v7.6.64] Heading explanation behind an info icon. */}
            <HeadingInfoButton info={payableInfo} lang={lang} />
          </div>
          <div className="mt-4">
            {/* [v7.5.60 S-40] DISPLAY in lakhs (input stays full kyat);
                the exact kyat value is the title tooltip. */}
            <div className="text-2xl sm:text-3xl font-bold text-rose-700 tracking-tight" title={hideBalances ? undefined : formatMMK(totalPayable)}>
              {hideBalances ? '••••' : formatLakhs(totalPayable, lang)}
            </div>
            <div className="text-xs text-slate-500 mt-1 font-medium">
              {activeDebts.filter((d) => d.type === 'payable').length}{' '}
              {pick('ဦး အား ပြန်ဆပ်ရန်ရှိသည်', 'active payables', lang)}
            </div>
          </div>
        </div>
      </div>

      {/* Tabs Filter (All / Receivable / Payable / Settled) - Responsive Wrap */}
      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 border-b border-slate-200 pb-2">
        {[
          // [v7.5.55 D22] Was debts.length (unfiltered) while the list, the
          // header badge, the KPIs and the limit check all use the
          // wallet-filtered lists.
          { id: 'all', labelMy: 'အားလုံး', labelEn: 'All Debts', count: walletFilteredDebts.length },
          {
            id: 'receivable',
            labelMy: 'ရရန်ရှိ (သူများဆီက)',
            labelEn: 'Receivables',
            count: activeDebts.filter((d) => d.type === 'receivable').length,
            color: 'emerald',
          },
          {
            id: 'payable',
            labelMy: 'ပေးရန်ရှိ (သူများကို)',
            labelEn: 'Payables',
            count: activeDebts.filter((d) => d.type === 'payable').length,
            color: 'rose',
          },
          {
            id: 'settled',
            labelMy: 'အကြွေးကြေပြီး (ဆပ်ပြီး)',
            labelEn: 'Settled',
            count: settledDebts.length,
          },
        ].map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-2.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer active:scale-95 ${
                isActive
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              <span>{labelOf(tab, lang)}</span>
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] ${
                  isActive ? 'bg-slate-700 text-white' : 'bg-slate-200 text-slate-700'
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Debts List */}
      <div className="space-y-3">
        {filteredDebts.length === 0 ? (
          <div className="bg-white p-4 text-center rounded-2xl border border-slate-200 text-slate-400 space-y-2">
            <JadeEmptyStateArt variant="debts" className="w-20 h-20 mx-auto" />
            <p className="text-sm font-medium text-slate-600">
              {pick('ဤကဏ္ဍတွင် အကြွေးမှတ်တမ်း မရှိသေးပါ', 'No debt records in this category.', lang)}
            </p>
            <p className="text-xs text-slate-400">
              {pick('အကြွေးသစ်မှတ်တမ်းတင်ရန် "+ အကြွေးသစ်မှတ်မည်" ကို နှိပ်ပါ', 'Click "+ Add Debt / Loan" to create one.', lang)}
            </p>
          </div>
        ) : (
          personGroups.map((group) => (
            <div key={group.key} className="space-y-4">
              {/* [v7.5.55 D32] Per-person group header (only when one person
                  has several debts in the current filter). */}
              {group.debts.length > 1 && (
                <div className="flex items-center justify-between gap-2 px-1 pt-1">
                  <span className="text-xs font-bold text-slate-700 min-w-0 truncate">
                    👤 {group.personName} · {group.debts.length} {pick('ခု', 'debts', lang)}
                  </span>
                  <span className="text-xs font-bold text-slate-500 shrink-0" title={hideBalances ? undefined : formatMMK(group.totalRemainingMMK)}>
                    {pick('စုစုပေါင်း ကျန်ငွေ:', 'Total remaining:', lang)} {hideBalances ? '••••' : formatLakhs(group.totalRemainingMMK, lang)}
                  </span>
                </div>
              )}
              {group.debts.map((debt) => {
            const remaining = Math.max(0, debt.totalAmount - debt.paidAmount);
            const percentPaid = Math.min(100, Math.round((debt.paidAmount / debt.totalAmount) * 100));
            const overdue = debt.status === 'active' && isOverdue(debt.dueDate);
            const isReceivable = debt.type === 'receivable';
            const isExpanded = expandedDebtId === debt.id;
            const wallet = walletMap.get(debt.walletId);
            // [v7.5.60 M-12] Read-only for collaborators on a shared debt.
            const readOnlyShared = !canMutateDebt(debt);

            return (
              <div
                key={debt.id}
                className={`bg-white rounded-2xl border transition-all shadow-xs overflow-hidden ${
                  debt.status === 'settled'
                    ? 'border-slate-200 opacity-80'
                    : overdue
                    ? 'border-rose-300 ring-1 ring-rose-200'
                    : isReceivable
                    ? 'border-emerald-200/80 hover:border-emerald-300'
                    : 'border-rose-200/80 hover:border-rose-300'
                }`}
              >
                {/* Header Row */}
                <div className="p-3.5 sm:p-4">
                  <div className="flex items-center justify-between gap-3">
                    {/* Left: Person & Consolidated Info */}
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div
                        className={`w-11 h-11 rounded-xl flex items-center justify-center text-white font-bold text-sm shrink-0 shadow-xs ${
                          debt.status === 'settled'
                            ? 'bg-slate-400'
                            : isReceivable
                            ? 'bg-emerald-600'
                            : 'bg-rose-600'
                        }`}
                      >
                        {debt.personName.slice(0, 1)}
                      </div>

                      <div className="min-w-0 flex-1 space-y-0.5">
                        {/* Line 1: Important Info (Person Name & Due Date) */}
                        <div className="flex items-center justify-between gap-2 min-w-0">
                          <div className="flex items-center gap-2 min-w-0">
                            <h3 className="font-bold text-sm sm:text-base text-slate-900 truncate">{debt.personName}</h3>
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                                debt.status === 'settled'
                                  ? 'bg-slate-100 text-slate-700'
                                  : isReceivable
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-rose-100 text-rose-800'
                              }`}
                            >
                              {debt.status === 'settled'
                                ? (pick('✓ အကြွေးကြေပြီ', '✓ Settled', lang))
                                : isReceivable
                                ? (pick('ရရန်ရှိ', 'Receivable', lang))
                                : (pick('ပေးရန်ရှိ', 'Payable', lang))}
                            </span>
                            {overdue && (
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-500 text-white animate-pulse flex items-center gap-0.5 shrink-0">
                                <AlertTriangle className="w-3 h-3" />
                                {pick('ရက်လွန်', 'Overdue', lang)}
                              </span>
                            )}
                          </div>

                          {debt.dueDate && (
                            <span className={`text-[11px] font-mono shrink-0 flex items-center gap-1 ${overdue ? 'text-rose-600 font-bold' : 'text-slate-400'}`}>
                              <Clock className="w-3 h-3" />
                              {formatShortDate(debt.dueDate)}
                            </span>
                          )}
                        </div>

                        {/* Line 2: Amount & Start date (phone moved to its
                            own line below — [v7.5.60 N-15] it was truncated
                            mid-number on a 390px phone). Amounts DISPLAY
                            in lakhs; exact kyat is the title tooltip. */}
                        <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 min-w-0 text-xs text-slate-500">
                            <span
                              className={`font-mono font-bold text-sm sm:text-base shrink-0 ${
                                debt.status === 'settled'
                                  ? 'text-slate-700'
                                  : isReceivable
                                  ? 'text-emerald-700'
                                  : 'text-rose-700'
                              }`}
                              title={hideBalances ? undefined : formatMMK(convertDebtAmountToMMK(debt, debt.status === 'settled' ? debt.totalAmount : remaining))}
                            >
                              {hideBalances ? '••••' : formatLakhs(convertDebtAmountToMMK(debt, debt.status === 'settled' ? debt.totalAmount : remaining), lang)}
                            </span>
                            <span className="text-slate-300">•</span>
                            <span
                              className="text-slate-600 text-[11px] font-mono shrink-0 whitespace-nowrap flex items-center gap-0.5"
                              title={pick('အကြွေးစတင်သည့်ရက်စွဲ', 'Start date', lang)}
                            >
                              📅 {pick('စတင်:', 'Since:', lang)} {formatShortDate(debt.startDate)}
                            </span>
                          </div>

                          <div className="text-[11px] text-slate-400 font-mono shrink-0" title={hideBalances ? undefined : formatMMK(convertDebtAmountToMMK(debt, debt.totalAmount))}>
                            {pick('မူလ:', 'Total:', lang)} {hideBalances ? '••••' : formatLakhs(convertDebtAmountToMMK(debt, debt.totalAmount), lang)}
                          </div>
                        </div>

                        {/* [v7.5.60 N-15] Phone on its own line so the full
                            number is always visible on a phone. */}
                        {debt.phone && (
                          <div className="mt-1">
                            <a href={`tel:${debt.phone}`} className="text-indigo-600 text-[11px] font-mono hover:underline inline-flex items-center gap-1">
                              <Phone className="w-3 h-3" /> {debt.phone}
                            </a>
                          </div>
                        )}

                        {/* [v7.5.60 M-12] Shared read-only badge + creator. */}
                        {readOnlyShared && (
                          <div className="mt-1.5">
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-full border border-indigo-200">
                              🤝 {sharedDebtBadgeName(debt)} {pick('မှ မျှဝေထားသည် — ဖတ်ရန်သာ', 'shared this — read-only', lang)}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Note if present */}
                  {debt.note && (
                    <div className="mt-3 p-2.5 rounded-lg bg-slate-50 text-xs text-slate-600 border border-slate-100 italic break-words">
                      "{debt.note}"
                    </div>
                  )}

                  {/* Progress Bar */}
                  <div className="mt-3 space-y-1">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span title={hideBalances ? undefined : formatMMK(convertDebtAmountToMMK(debt, debt.paidAmount))}>
                        {pick('ဆပ်ပြီးငွေ:', 'Paid:', lang)} {hideBalances ? '••••' : formatLakhs(convertDebtAmountToMMK(debt, debt.paidAmount), lang)} ({percentPaid}%)
                      </span>
                      <span title={hideBalances ? undefined : formatMMK(convertDebtAmountToMMK(debt, remaining))}>
                        {pick('ကျန်ငွေ:', 'Left:', lang)} {hideBalances ? '••••' : formatLakhs(convertDebtAmountToMMK(debt, remaining), lang)}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${
                          debt.status === 'settled'
                            ? 'bg-slate-400'
                            : isReceivable
                            ? 'bg-emerald-500'
                            : 'bg-rose-500'
                        }`}
                        style={{ width: `${percentPaid}%` }}
                      />
                    </div>
                  </div>

                  {/* Action Buttons Row */}
                  <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between flex-wrap gap-2">
                    {/* Toggle Repayment History */}
                    <button
                      onClick={() => toggleExpand(debt.id)}
                      className="text-xs font-semibold text-slate-600 hover:text-slate-900 flex items-center gap-1 py-1"
                    >
                      <span>
                        {pickTpl('ငွေဆပ်မှတ်တမ်း ({0})', 'Repayment History ({0})', lang, debt.repayments.length)}
                      </span>
                      {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    </button>

                    <div className="flex items-center gap-2">
                      {/* [v7.5.60 M-12] Read-only shared debt: no repay /
                          edit / settle / delete buttons at all. */}
                      {debt.status === 'active' && !readOnlyShared && (
                        <button
                          onClick={() => onRecordRepayment(debt)}
                          className="inline-flex items-center gap-1 px-3 py-2.5 rounded-lg text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 transition-colors shadow-2xs"
                        >
                          <CreditCard className="w-3.5 h-3.5" />
                          <span>
                            {isReceivable
                              ? (pick('+ ငွေပြန်လက်ခံမည်', '+ Receive Payment', lang))
                              : (pick('+ ငွေဆပ်မည်', '+ Make Payment', lang))}
                          </span>
                        </button>
                      )}

                      {/* [v7.5.55 D28] Edit the debt itself (person, amount,
                          type, dates, wallet, note). */}
                      {onEditDebt && !readOnlyShared && (
                        <button
                          onClick={() => onEditDebt(debt)}
                          className="min-w-9 min-h-9 p-2.5 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors flex items-center justify-center"
                          title={pick('အကြွေး ပြင်ဆင်မည်', 'Edit debt', lang)}
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                      )}

                      {/* Mark Settled Toggle */}
                      {!readOnlyShared && (
                      <button
                        onClick={() => handleToggleClick(debt)}
                        className={`px-2.5 py-2.5 rounded-lg text-xs font-semibold border transition-colors ${
                          debt.status === 'settled'
                            ? 'text-slate-600 border-slate-200 hover:bg-slate-100'
                            : 'text-emerald-700 bg-emerald-50 border-emerald-200 hover:bg-emerald-100'
                        }`}
                        title="Toggle Settled Status"
                      >
                        {debt.status === 'settled'
                          ? (pick('မဆပ်ရသေးအဖြစ်ပြောင်း', 'Reopen', lang))
                          : (pick('အကြွေးကြေပြီ', 'Mark Settled', lang))}
                      </button>
                      )}

                      {/* Delete Debt */}
                      {!readOnlyShared && (
                      <button
                        onClick={() => {
                          setConfirmState({
                            title: pick('အကြွေးမှတ်တမ်း ဖျက်မလား?', 'Delete this debt record?', lang),
                            message: pickTpl('“{0}” ၏ အကြွေးမှတ်တမ်းနှင့် ၎င်း၏ တွဲဖက် ငွေစာရင်း ({1} ခု ငွေဆပ်မှတ်တမ်း အပါအဝင်) ကို ဖျက်ရန် သေချာပါသလား?', 'Delete "{0}"\'s debt record and its linked wallet transactions (including {1} repayment record(s))?', lang, debt.personName, debt.repayments.length),
                            confirmLabel: pick('ဖျက်မည်', 'Delete', lang),
                            onConfirm: () => onDeleteDebt(debt.id),
                          });
                        }}
                        className="min-w-9 min-h-9 p-2.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors flex items-center justify-center"
                        title="Delete record"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Expanded Repayment History Accordion */}
                {isExpanded && (
                  <div className="bg-slate-50/90 border-t border-slate-200/80 p-3.5 space-y-2">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      {pick('အရစ်ကျ ပြန်ဆပ်ထားသော မှတ်တမ်းများ', 'Installment Repayment History', lang)}
                    </h4>

                    {debt.repayments.length === 0 ? (
                      <p className="text-xs text-slate-400 py-2">
                        {pick('ငွေဆပ်မှတ်တမ်း မရှိသေးပါ။ "+ ငွေဆပ်မှတ်မည်" ဖြင့် ထည့်သွင်းနိုင်ပါသည်။', 'No repayments recorded yet. Click "+ Record Payment".', lang)}
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {debt.repayments.map((rep) => {
                          const repWallet = walletMap.get(rep.walletId);
                          return (
                            <div
                              key={rep.id}
                              className="flex flex-wrap items-center justify-between gap-y-1 p-2.5 rounded-xl bg-white border border-slate-200/70 text-xs"
                            >
                              {/* [v7.5.95 W2] flex-auto (base = content) +
                                  no min-w-0: the row wraps instead of
                                  squeezing — the shrink-0 date can never be
                                  overlapped, and the right group drops to a
                                  second line (ml-auto) instead of being
                                  pushed off-screen. The note still
                                  truncates (min-w-0 on the note span). */}
                              <div className="flex items-center gap-2 flex-auto">
                                <div className={`w-2 h-2 rounded-full shrink-0 ${isReceivable ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                                <div className="min-w-0 flex items-center">
                                  <span className="font-semibold text-slate-900 shrink-0 whitespace-nowrap">{formatShortDate(rep.date)}</span>
                                  {rep.note && (
                                    <span className="text-slate-500 ml-2 italic min-w-0 truncate">"{rep.note}"</span>
                                  )}
                                </div>
                              </div>

                              <div className="flex items-center gap-3 shrink-0 ml-auto">
                                <span className="text-slate-500 truncate min-w-0 max-w-[90px]">
                                  {repWallet
                                    ? (nameOf(repWallet, lang))
                                    : (pick('ဖျက်လိုက်သော ပိုက်ဆံအိတ်', 'Deleted wallet', lang))}
                                </span>
                                <span
                                  className={`font-bold whitespace-nowrap shrink-0 ${isReceivable ? 'text-emerald-700' : 'text-rose-700'}`}
                                  title={!hideBalances && debtCurrency(debt) === 'MMK' ? formatMMK(rep.amount) : undefined}
                                >
                                  {hideBalances ? '••••' : `${isReceivable ? '+' : '-'}${debtCurrency(debt) === 'MMK' ? formatLakhs(rep.amount, lang) : formatCurrency(rep.amount, debtCurrency(debt))}`}
                                </span>
                                <div className="flex items-center gap-1">
                                  {rep.transactionId && (
                                    <span
                                      className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 border border-slate-200 shrink-0"
                                      title={pickTpl('တွဲဖက်ငွေစာရင်း ID: {0}', 'Linked transaction ID: {0}', lang, rep.transactionId)}
                                    >
                                      🔗 #{rep.transactionId.slice(-6)}
                                    </span>
                                  )}
                                  {onEditRepayment && !readOnlyShared && (
                                    <button
                                      type="button"
                                      onClick={() => onEditRepayment(debt, rep)}
                                      className="min-w-9 min-h-9 p-2.5 text-slate-400 hover:text-emerald-600 rounded hover:bg-slate-100 transition-colors cursor-pointer flex items-center justify-center"
                                      title={pick('ငွေဆပ်မှတ်တမ်း ပြင်ဆင်မည်', 'Edit repayment', lang)}
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                  {onDeleteRepayment && !readOnlyShared && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setConfirmState({
                                          title: pick('ငွေဆပ်မှတ်တမ်း ဖျက်မလား?', 'Delete this repayment record?', lang),
                                          message: pickTpl('“{0}” ၏ {1} ရက်စွဲ ငွေဆပ်မှတ်တမ်း ({2}) နှင့် ၎င်း၏ တွဲဖက် ငွေစာရင်းကို ဖျက်ရန် သေချာပါသလား။', 'Delete the repayment of {2} on {1} for "{0}" and its linked wallet transaction?', lang, debt.personName, formatShortDate(rep.date), formatCurrency(rep.amount, debtCurrency(debt))),
                                          confirmLabel: pick('ဖျက်မည်', 'Delete', lang),
                                          onConfirm: () => onDeleteRepayment(debt.id, rep.id),
                                        });
                                      }}
                                      className="min-w-9 min-h-9 p-2.5 text-slate-400 hover:text-rose-600 rounded hover:bg-slate-100 transition-colors cursor-pointer flex items-center justify-center"
                                      title={pick('ငွေဆပ်မှတ်တမ်းဖျက်မည်', 'Delete repayment', lang)}
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
              })}
            </div>
          ))
        )}
      </div>

      {/* [v7.5.60 S-47] App-styled confirm modal (replaces window.confirm). */}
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
