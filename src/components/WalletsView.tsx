import React, { useState, useMemo, useEffect } from 'react';
import { Plus, ArrowRightLeft, Lock, Edit2, Trash2, TrendingUp, Scale, UserPlus, Users, LogOut, Ban, ChevronDown, ChevronUp, Calculator, Crown, X } from 'lucide-react';
import { JadeWalletIcon, JadeEmptyStateArt } from './icons/JadeReserveIcons';
import { PlanType, Wallet, WalletPermissions, Transaction, Category } from '../types';
import { formatMMK, formatLakhs } from '../utils/formatters';
import {
  SUPPORTED_CURRENCIES,
  getCurrencyInfo,
  formatCurrency,
  convertToMMK,
} from '../utils/currency';
import { getSharedWalletDocId } from '../lib/sharedWalletService';
import { refreshExchangeRates } from '../lib/exchangeRates';
import { useExchangeRateSnapshot } from '../hooks/useExchangeRateSnapshot';
import { getCollaboratorPermissions, DEFAULT_WALLET_PERMISSIONS } from '../utils/permissions';
import { isWalletMatch, effectiveIncludeInTotals, isSharedWallet } from '../utils/walletBalance';
import { balanceToneClassLight } from '../utils/balanceTone'; // [v7.6.75 PENDING-A] Light-surface tone for the white card balance.
import { HeadingInfoButton, useHeadingInfo } from './HeadingInfo';
import { parseMyanmarNumber } from '../utils/myanmarDigits';
import { ShareWalletModal } from './ShareWalletModal';
import { WalletModal } from './WalletModal';
import { SmartDismissibleTip } from './help/SmartDismissibleTip';
import { useAuth } from '../context/AuthContext';
import { usePreferences } from '../context/PreferencesContext';
import type { Lang } from '../utils/i18n';
import { nameOf, pick, pickTpl } from '../utils/i18nText';
import { FxRateNotice } from './FxRateNotice';

interface WalletsViewProps {
  wallets: Wallet[];
  transactions?: Transaction[];
  // [v7.6.31] All global categories — forwarded to WalletModal for
  // the per-wallet visibility checklist. App owns this state.
  categories?: Category[];
  plan: PlanType;
  maxFreeWallets: number;
  lang: Lang;
  onAddWallet: (wallet: Omit<Wallet, 'id'>) => void;
  onUpdateWallet?: (wallet: Wallet, opts?: { adjustmentDate?: string; prevBalance?: number }) => boolean | void;
  onDeleteWallet: (id: string) => void;
  // [v7.5.60 M-10] Returns false when the transfer was refused (e.g.
  // insufficient balance / rolling limit) so the modal stays open with
  // the error instead of closing on a failed transfer.
  onTransferFunds: (fromWalletId: string, toWalletId: string, amount: number, note?: string) => Promise<boolean> | boolean | void;
  // [v7.6.69] The global wallet pick (App): the generic transfer
  // button opens with the PICKED wallet as the from-wallet. A
  // per-wallet transfer button passes its own wallet and wins.
  defaultTransferFromWalletId?: string;
  onOpenUpgradeModal: () => void;
  onOpenReconcileModal: (walletId?: string) => void;
  onAddTransaction?: (type?: 'income' | 'expense', walletId?: string) => void;
  // [v7.5.56] Return false when the share/unshare was refused or failed,
  // so the modal never shows a success state for it (void = legacy).
  onShareWallet?: (walletId: string, email: string) => Promise<boolean> | boolean | void;
  onUnshareWallet?: (walletId: string, email: string) => Promise<boolean> | boolean | void;
  onUpdatePermissions?: (walletId: string, email: string, permissions: WalletPermissions) => void;
  // [v7.5.56] Coordinator wires these from App: onTransferOwnership =
  // handleTransferOwnership, maxCollaborators = limits.maxCollaborators
  // (limits table, single source of truth), onOpenSignIn = opens the
  // auth modal for the ShareWalletModal guest gate.
  onTransferOwnership?: (wallet: Wallet, newOwnerEmail: string) => void;
  maxCollaborators?: number;
  onOpenSignIn?: () => void;
}

// Wallet glyphs render via JadeWalletIcon duotone SVG suite.

export const WalletsView: React.FC<WalletsViewProps> = ({
  wallets,
  transactions = [],
  categories = [],
  plan,
  maxFreeWallets,
  lang,
  onAddWallet,
  onUpdateWallet,
  onDeleteWallet,
  onTransferFunds,
  defaultTransferFromWalletId,
  onOpenUpgradeModal,
  onOpenReconcileModal,
  onAddTransaction,
  onShareWallet,
  onUnshareWallet,
  onUpdatePermissions,
  onTransferOwnership,
  maxCollaborators,
  onOpenSignIn,
}) => {
  // [v7.5.56] Cross-worker contract: updateSharedWalletScopeOverride is
  // exposed from AuthContext by another worker — the per-viewer Separate
  // toggle for shared wallets (never writes includeInTotals to the
  // shared doc).
  const { user, activeWorkspaceId, updateSharedWalletScopeOverride, sharedWalletScopeOverrides } = useAuth();
  const { hideBalances } = usePreferences();
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [isWalletModalOpen, setIsWalletModalOpen] = useState(false);
  const [walletToEdit, setWalletToEdit] = useState<Wallet | null>(null);
  const [selectedWalletForShare, setSelectedWalletForShare] = useState<Wallet | null>(null);
  const [showExchangeRatesPanel, setShowExchangeRatesPanel] = useState(false);
  // [v7.6.64] Heading explanation behind an info icon.
  const exchangeRatesInfo = useHeadingInfo();

  // Quick Currency Converter State
  const [calcAmount, setCalcAmount] = useState<string>('100');
  const [calcCurrency, setCalcCurrency] = useState<string>('USD');
  const [calcCustomRate, setCalcCustomRate] = useState<string>('');

  // [v7.5.0] Live exchange rate snapshot (from exchangeRates service).
  const ratesSnapshot = useExchangeRateSnapshot();
  const [isRefreshingRates, setIsRefreshingRates] = useState(false);

  // Transfer form states
  const [transferFrom, setTransferFrom] = useState(wallets[0]?.id || '');
  const [transferTo, setTransferTo] = useState(wallets[1]?.id || '');
  const [transferAmount, setTransferAmount] = useState('');
  const [transferNote, setTransferNote] = useState('');
  const [transferError, setTransferError] = useState('');
  // [v7.5.60 S-47] App-styled confirm modal for wallet delete / leave
  // (replaces the handler's window.confirm). `blocked` = the wallet
  // cannot be deleted at all (linked debts) — info only, no confirm.
  const [deleteConfirm, setDeleteConfirm] = useState<{
    wallet: Wallet;
    message: string;
    blocked?: boolean;
  } | null>(null);
  // [v7.5.60 S-47] Ownership transfer is a small modal with an email
  // input (replaces window.prompt + window.alert).
  const [transferOwnerWallet, setTransferOwnerWallet] = useState<Wallet | null>(null);
  const [transferOwnerEmail, setTransferOwnerEmail] = useState('');
  const [transferOwnerError, setTransferOwnerError] = useState('');

  const handleOpenTransferModal = (fromId?: string) => {
    // [v7.6.69] From-wallet precedence: the tapped wallet (an
    // explicit fromId), then the global pick, then the first
    // wallet. The to-wallet is always a DIFFERENT wallet (the
    // first wallet that is not the from-wallet).
    const pickedFrom =
      defaultTransferFromWalletId && wallets.some((w) => w.id === defaultTransferFromWalletId)
        ? defaultTransferFromWalletId
        : undefined;
    const validFrom = fromId && wallets.some((w) => w.id === fromId) ? fromId : pickedFrom || wallets[0]?.id || '';
    const otherWallets = wallets.filter((w) => w.id !== validFrom);
    const validTo = otherWallets[0]?.id || '';
    setTransferFrom(validFrom);
    setTransferTo(validTo);
    setTransferAmount('');
    setTransferNote('');
    setTransferError('');
    setShowTransferModal(true);
  };

  // Wallets Filter: All, Included in Totals, Excluded (Separate)
  const [walletFilter, setWalletFilter] = useState<'all' | 'included' | 'excluded'>('all');

  // Wallets categorization: included in totals vs excluded
  const includedWallets = useMemo(() => wallets.filter((w) => effectiveIncludeInTotals(w, sharedWalletScopeOverrides)), [wallets, sharedWalletScopeOverrides]);
  const excludedWallets = useMemo(() => wallets.filter((w) => !effectiveIncludeInTotals(w, sharedWalletScopeOverrides)), [wallets, sharedWalletScopeOverrides]);

  // Calculate total net assets for included wallets (converted to MMK)
  const totalIncludedMMK = useMemo(() => {
    return includedWallets.reduce((sum, w) => {
      const converted = convertToMMK(w.balance, w.currency, w.exchangeRate);
      return sum + converted;
    }, 0);
  }, [includedWallets, ratesSnapshot.updatedAt]);

  // Excluded total (MMK)
  const totalExcludedMMK = useMemo(() => {
    return excludedWallets.reduce((sum, w) => {
      const converted = convertToMMK(w.balance, w.currency, w.exchangeRate);
      return sum + converted;
    }, 0);
  }, [excludedWallets, ratesSnapshot.updatedAt]);

  // Grand total of all wallets combined (MMK)
  const grandTotalAllMMK = useMemo(() => {
    return wallets.reduce((sum, w) => {
      const converted = convertToMMK(w.balance, w.currency, w.exchangeRate);
      return sum + converted;
    }, 0);
  }, [wallets, ratesSnapshot.updatedAt]);

  const displayedWallets = useMemo(() => {
    if (walletFilter === 'included') return includedWallets;
    if (walletFilter === 'excluded') return excludedWallets;
    return wallets;
  }, [wallets, includedWallets, excludedWallets, walletFilter]);

  // [v7.5.56] Separate toggle is PER-USER for a shared wallet: it calls
  // updateSharedWalletScopeOverride and changes ONLY this viewer's scope.
  // It must never write includeInTotals to the shared doc and never
  // rewrite ownerUid. Only a personal (unshared) wallet goes through
  // onUpdateWallet.
  const handleToggleIncludeInTotals = async (wallet: Wallet, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    // [v7.5.68] Next state comes from the EFFECTIVE scope, not the raw
    // flag: with an override in place the raw flag is stale, and the
    // toggle would write the same value back (a visible no-op).
    const nextState = !effectiveIncludeInTotals(wallet, sharedWalletScopeOverrides);
    if (isSharedWallet(wallet)) {
      if (typeof updateSharedWalletScopeOverride === 'function' && user?.uid) {
        const sharedDocId = getSharedWalletDocId(wallet, user.uid);
        const ok = await updateSharedWalletScopeOverride(sharedDocId, nextState);
        if (!ok) {
          console.warn('[v7.5.56] scope override did not land for', sharedDocId);
        }
      } else {
        console.warn('[v7.5.56] updateSharedWalletScopeOverride is not available yet — Separate toggle skipped for shared wallet');
      }
      return;
    }
    if (onUpdateWallet) {
      onUpdateWallet({
        ...wallet,
        includeInTotals: nextState,
      });
    }
  };

  // [v7.5.60 S-47] Owner-only ownership transfer entry point (wallet
  // menu). Opens the small email-input modal — no window.prompt/alert.
  // The handler itself enforces member-only + confirms nothing (the
  // modal already asked); the loss-of-rights note is in the modal.
  const handleTransferOwnershipClick = (wallet: Wallet) => {
    if (!onTransferOwnership) return;
    setTransferOwnerWallet(wallet);
    setTransferOwnerEmail('');
    setTransferOwnerError('');
  };

  const handleTransferOwnershipSubmit = () => {
    if (!transferOwnerWallet || !onTransferOwnership) return;
    const email = transferOwnerEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      setTransferOwnerError(pick('မှန်ကန်သော Email လိပ်စာ ဖြစ်ရပါမည်', 'Please enter a valid email address', lang));
      return;
    }
    const wallet = transferOwnerWallet;
    setTransferOwnerWallet(null);
    setTransferOwnerEmail('');
    onTransferOwnership(wallet, email);
  };

  // [v7.5.60 S-47 + S-44] Delete/leave confirmation lives here (the
  // handler no longer asks). The message names the fallback wallet, the
  // transaction count, the shared warning AND the linked-debt count.
  // A wallet with linked debts cannot be deleted at all (the debts
  // would be orphaned) — the modal says so with no confirm button.
  const countLinkedDebts = (walletId: string): number => {
    try {
      const raw = localStorage.getItem('ngwe_debts');
      if (!raw) return 0;
      const list = JSON.parse(raw) as { walletId?: string }[];
      if (!Array.isArray(list)) return 0;
      return list.filter((d) => d && d.walletId === walletId).length;
    } catch {
      return 0;
    }
  };

  const requestDeleteWallet = (wallet: Wallet) => {
    if (wallet.isSharedFromOther || (activeWorkspaceId && activeWorkspaceId !== user?.uid)) {
      setDeleteConfirm({
        wallet,
        message: lang === 'my'
          ? `ဤ Shared Wallet (${wallet.name}) မှ ထွက်ခွာမည်မှာ သေချာပါသလား?\n(မှတ်ချက် — Shared Wallet ကို ပိုင်ရှင်သာ ဖျက်ပိုင်ခွင့်ရှိပြီး၊ ဖိတ်ခေါ်ခံထားရသူသည် ထွက်ခွာခြင်းသာ ပြုလုပ်နိုင်ပါသည်)`
          : `Are you sure you want to leave this shared wallet (${wallet.nameEn || wallet.name})?`,
      });
      return;
    }
    const ownWallets = wallets.filter((w) => !w.isSharedFromOther);
    if (ownWallets.length <= 1) {
      // The handler toasts the reason — no confirm to show.
      onDeleteWallet(wallet.id);
      return;
    }
    const fallbackWallet =
      ownWallets.find((w) => w.id !== wallet.id && w.isDefault) ||
      ownWallets.find((w) => w.id !== wallet.id);
    if (!fallbackWallet) {
      onDeleteWallet(wallet.id);
      return;
    }
    const linkedDebtCount = countLinkedDebts(wallet.id);
    if (linkedDebtCount > 0) {
      setDeleteConfirm({
        wallet,
        blocked: true,
        message: lang === 'my'
          ? `ဤအကောင့် (${wallet.name}) နှင့် ချိတ်ထားသော အကြွေး ${linkedDebtCount} ခု ရှိပါသည်။\nအကြွေးများကို အခြားအကောင့်သို့ ဦးစွာ ပြောင်းရွှေ့ပြီးမှ (သို့မဟုတ် အကြွေးများကို ဖျက်ပြီးမှ) ဤအကောင့်ကို ဖျက်နိုင်ပါသည် — မဟုတ်ပါက အကြွေးစာရင်းများ အချက်အလက် မှားကုန်ပါမည်။`
          : `This wallet (${wallet.nameEn || wallet.name}) has ${linkedDebtCount} linked debt(s).\nMove the debts to another wallet first (or delete them) — otherwise the debt records would point at a wallet that no longer exists.`,
      });
      return;
    }
    const isShared = Boolean(wallet.sharedWith && wallet.sharedWith.length > 0);
    const relatedTxCount = transactions.filter((t) => t.walletId === wallet.id).length;
    let msg = '';
    if (lang === 'my') {
      msg = `ဤအကောင့် (${wallet.name}) ကို ဖျက်ရန် သေချာပါသလား?`;
      if (isShared) {
        msg += `\n⚠️ ဤ Wallet ကို ပိုင်ရှင်မှ ဖျက်လိုက်ပါက မျှဝေထားသော သူများအားလုံးထံမှလည်း အပြီးတိုင် ပျက်သွားပါမည်။`;
      }
      if (relatedTxCount > 0) {
        msg += `\nရှိပြီးသား စာရင်းမှတ်တမ်း ${relatedTxCount} ခုကို '${fallbackWallet.name}' သို့ အလိုအလျောက် ပြောင်းရွှေ့ပေးပါမည်။`;
      }
    } else {
      msg = `Are you sure you want to delete this wallet (${wallet.nameEn || wallet.name})?`;
      if (isShared) {
        msg += `\n⚠️ Deleting as owner will remove it from all shared collaborators immediately.`;
      }
      if (relatedTxCount > 0) {
        msg += `\n${relatedTxCount} transactions will be reassigned to '${fallbackWallet.nameEn || fallbackWallet.name}'.`;
      }
    }
    setDeleteConfirm({ wallet, message: msg });
  };

  // [v7.5.56] Display name of the person a wallet is shared by — never
  // the literal 'Partner' placeholder the service used to fall back to.
  const sharedByLabel = (wallet: Wallet): string => {
    const name = (wallet.ownerName || '').trim();
    if (name && name.toLowerCase() !== 'partner') return name;
    const email = (wallet.ownerEmail || '').trim();
    if (email && email.toLowerCase() !== 'partner') return email;
    return pick('ပိုင်ရှင်', 'the owner', lang);
  };

  // Group balances by currency for breakdown pills
  const currencyBreakdown = useMemo(() => {
    const map: Record<string, { total: number; count: number; totalMMK: number }> = {};
    wallets.forEach((w) => {
      const code = (w.currency || 'MMK').toUpperCase();
      if (!map[code]) {
        map[code] = { total: 0, count: 0, totalMMK: 0 };
      }
      map[code].total += w.balance;
      map[code].count += 1;
      map[code].totalMMK += convertToMMK(w.balance, w.currency, w.exchangeRate);
    });
    return map;
  }, [wallets, ratesSnapshot.updatedAt]);

  const hasForeignCurrency = useMemo(() => {
    return wallets.some((w) => w.currency && w.currency !== 'MMK');
  }, [wallets]);

  // [v7.5.56] This-month flow: amounts are converted with the wallet's
  // currency/exchangeRate to MMK BEFORE summing, so a foreign-currency
  // wallet's flow is no longer mixed up with raw MMK figures. The map
  // stores MMK; the card converts back to the wallet's currency for
  // display (see the month-flow render below).
  const thisMonthStatsMap = useMemo(() => {
    const now = new Date();
    const prefix = String(now.getFullYear()) + '-' + String(now.getMonth() + 1).padStart(2, '0');
    const map: Record<string, { inflowMMK: number; outflowMMK: number }> = {};
    wallets.forEach((w) => { map[w.id] = { inflowMMK: 0, outflowMMK: 0 }; });

    transactions.forEach((t) => {
      if (!t.date || !t.date.startsWith(prefix)) return;
      const w = wallets.find((wal) => isWalletMatch(wal, t.walletId));
      if (!w) return;
      const amountMMK = convertToMMK(t.amount, w.currency, w.exchangeRate);
      if (t.type === 'income') map[w.id].inflowMMK += amountMMK;
      else if (t.type === 'expense') map[w.id].outflowMMK += amountMMK;
    });

    return map;
  }, [wallets, transactions]);

  // [v7.5.56] "Of which shared" — the included-total slice that belongs
  // to shared wallets, for the banner line below.
  const totalSharedIncludedMMK = useMemo(() => {
    return includedWallets
      .filter((w) => w.isSharedFromOther || (w.sharedWith && w.sharedWith.length > 0))
      .reduce((sum, w) => sum + convertToMMK(w.balance, w.currency, w.exchangeRate), 0);
  }, [includedWallets, ratesSnapshot.updatedAt]);
  const hasSharedWallets = useMemo(
    () => wallets.some((w) => w.isSharedFromOther || (w.sharedWith && w.sharedWith.length > 0)),
    [wallets]
  );

  // [v7.5.55] Wallet limit from the CURRENT plan's row (App passes
  // maxFreeWallets={limits.maxWallets}: guest 1, free 2). Guest is
  // limited too — previously only free was enforced here.
  const isAtLimit =
    (plan === 'free' || plan === 'guest') && wallets.filter((w) => !w.isSharedFromOther).length >= maxFreeWallets;

  const handleTransferSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseMyanmarNumber(transferAmount);
    if (!amt || amt <= 0) {
      setTransferError(pick('လွှဲပြောင်းမည့် ပမာဏ မှန်ကန်စွာ ထည့်ပါ (0 ထက် ကြီးရမည်)', 'Please enter a valid amount greater than 0', lang));
      return;
    }
    if (transferFrom === transferTo) {
      setTransferError(pick('ငွေထုတ်မည့် အကောင့်နှင့် ထည့်မည့် အကောင့် တူညီနေပါသည်', 'Source and destination wallets must be different', lang));
      return;
    }
    // [v7.5.60 M-10] Show the shortfall inline and keep the modal open
    // when the handler refuses (insufficient balance / rolling limit).
    const fromWallet = wallets.find((w) => isWalletMatch(w, transferFrom));
    const fromBalance = Number(fromWallet?.balance) || 0;
    if (amt > fromBalance) {
      const balanceText = (fromWallet?.currency || 'MMK') === 'MMK'
        ? formatLakhs(fromBalance, lang)
        : formatCurrency(fromBalance, fromWallet?.currency || 'MMK');
      setTransferError(pickTpl('လက်ကျန်ငွေ မလောက်ပါ — {0} တွင် လက်ကျန် {1} သာ ရှိပါသည်', 'Insufficient balance — only {1} available', lang, fromWallet ? (nameOf(fromWallet, lang)) : '', balanceText));
      return;
    }
    const result = await onTransferFunds(transferFrom, transferTo, amt, transferNote);
    if (result === false) return; // handler already toasted the reason
    setShowTransferModal(false);
    setTransferAmount('');
    setTransferNote('');
    setTransferError('');
  };

  // [v7.5.56] Transfer dropdown label — shared wallets are marked so
  // the user can tell them apart (finding 36).
  const transferOptionLabel = (w: Wallet): string => {
    const sharedTag = pick('မျှဝေထား', 'Shared', lang);
    const marker = w.isSharedFromOther
      ? `🤝 ${sharedTag} — `
      : w.sharedWith && w.sharedWith.length > 0
      ? `👥 ${sharedTag} — `
      : '';
    return `${marker}${w.name} (${formatCurrency(w.balance, w.currency)})`;
  };

  const handleOpenAddWallet = () => {
    // [v7.5.55] Free at the limit goes to the upgrade modal. Guest at the
    // limit still opens the modal — the App-level handler enforces the
    // guest limit with the sign-in prompt (this view has no auth opener).
    if (isAtLimit && plan === 'free') {
      onOpenUpgradeModal();
      return;
    }
    setWalletToEdit(null);
    setIsWalletModalOpen(true);
  };

  const handleOpenEditWallet = (wallet: Wallet) => {
    setWalletToEdit(wallet);
    setIsWalletModalOpen(true);
  };

  // [v7.6.84] Thread the wallet-edit date/prevBalance opts through
  // to the handler and return its boolean, so the modal stays open
  // when the plan-limit gate blocks a balance-changing save.
  const handleSaveWallet = (walletData: Omit<Wallet, 'id'> | Wallet, opts?: { adjustmentDate?: string; prevBalance?: number }) => {
    if ('id' in walletData && onUpdateWallet) {
      return onUpdateWallet(walletData as Wallet, opts);
    } else {
      onAddWallet(walletData as Omit<Wallet, 'id'>);
    }
  };

  // Mini Currency Converter calculation
  const calcRateNumber = useMemo(() => {
    if (calcCustomRate && parseFloat(calcCustomRate) > 0) {
      return parseFloat(calcCustomRate);
    }
    return getCurrencyInfo(calcCurrency).defaultRateToMMK;
  }, [calcCurrency, calcCustomRate, ratesSnapshot.updatedAt]);

  const calcResultMMK = useMemo(() => {
    const amt = parseFloat(calcAmount) || 0;
    return amt * calcRateNumber;
  }, [calcAmount, calcRateNumber]);

  return (
    <div className="space-y-3">
      {/* [v7.6.42] space-y-3 — re-measured after v7.6.40; gaps only. */}
      {/* Header — compact single row [v7.6.33] */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white px-3 py-2.5 sm:px-3.5 rounded-2xl border border-slate-200/80 shadow-xs">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <h1 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight">
            {pick('ပိုက်ဆံအိတ်များနှင့် ဘဏ်အကောင့်များ', 'Wallets & Bank Accounts', lang)}
          </h1>
          {/* [v7.5.60 S-43] Usage is ALWAYS visible, not only at the
              limit — "ပိုက်ဆံအိတ် ၁/၂ ခု" like the budget quota chip.
              Shared-from-other wallets don't count toward the limit. */}
          <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 whitespace-nowrap">
            {plan === 'premium'
              ? (pickTpl('ပိုက်ဆံအိတ် {0} ခု', '{0} wallets', lang, wallets.filter((w) => !w.isSharedFromOther).length))
              : (pickTpl('ပိုက်ဆံအိတ် {0}/{1} ခု', 'Wallets {0}/{1}', lang, wallets.filter((w) => !w.isSharedFromOther).length, maxFreeWallets))}
          </span>
        </div>

        <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
          {/* Exchange Rates Toggle */}
          <button
            type="button"
            onClick={() => setShowExchangeRatesPanel(!showExchangeRatesPanel)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold border transition-all cursor-pointer active:scale-95 shadow-2xs ${
              showExchangeRatesPanel
                ? 'bg-[#0B2620] text-white border-[#0B2620]'
                : 'bg-[#EAF0EC] hover:bg-emerald-100/80 text-[#0B2620] border-emerald-200'
            }`}
            title="Exchange Rates & Converter"
          >
            <TrendingUp className="w-4 h-4 text-inherit" />
            <span>{pick('ငွေလဲနှုန်းများ', 'Currency Rates', lang)}</span>
            {showExchangeRatesPanel ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>

          {/* [v7.5.60 N-16] Reconcile / Transfer live ONLY under the totals
              banner below (they were duplicated here and there) — the
              header keeps just Rates + Add Wallet. */}

          {/* Add Wallet Button */}
          <button
            onClick={handleOpenAddWallet}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold text-white bg-gradient-to-br from-[#0E342B] to-[#059669] hover:brightness-110 shadow-xs active:scale-95 transition-all cursor-pointer"
          >
            <Plus className="w-4 h-4 text-white stroke-[2.5]" />
            <span>{pick('အကောင့်သစ်', 'Add Wallet', lang)}</span>
            {isAtLimit && <Lock className="w-3 h-3 text-amber-200" />}
          </button>
        </div>
      </div>

      <FxRateNotice
        wallets={displayedWallets}
        snapshot={ratesSnapshot}
        lang={lang}
        refreshing={isRefreshingRates}
        onRefresh={async () => {
          setIsRefreshingRates(true);
          try { await refreshExchangeRates(true); } finally { setIsRefreshingRates(false); }
        }}
      />

      {isAtLimit && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs sm:text-sm text-amber-900 font-medium min-w-0">
            <Lock className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              {pickTpl('{0} တွင် ပိုက်ဆံအိတ် အများဆုံး {1} ခုသာ ထည့်သွင်းခွင့်ပြုထားသည်။ စိတ်ကြိုက်အကောင့်များ ထည့်သွင်းရန် Premium သို့ အဆင့်မြှင့်ပါ။', '{0} allows up to {1} wallets. Upgrade to Premium to create unlimited custom bank accounts and digital wallets.', lang, plan === 'guest' ? 'Guest Mode' : 'Free Plan', maxFreeWallets)}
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

      {/* Total Net Assets Banner */}
      <div className="bg-slate-900 p-3.5 sm:p-4 rounded-2xl text-white shadow-md border border-slate-800 relative overflow-hidden">
        <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs uppercase tracking-wider font-semibold text-emerald-400">
                {lang === 'my'
                  ? excludedWallets.length > 0
                    ? 'စုစုပေါင်းထဲ ရောထားသော လက်ကျန် (ကျပ်ဖြင့်)'
                    : 'စုစုပေါင်း ဘဏ္ဍာငွေ လက်ကျန် (ကျပ်ဖြင့်)'
                  : excludedWallets.length > 0
                  ? 'Total Assets (Included in Totals)'
                  : 'Total Net Assets (in MMK)'}
              </span>
              {hasForeignCurrency && (
                <span className="text-[10px] font-bold bg-emerald-500/20 text-emerald-300 px-2 py-0.5 rounded-full border border-emerald-500/30">
                  {pick('ငွေလဲနှုန်းဖြင့် တွက်ထားသည်', 'Converted at market rates', lang)}
                </span>
              )}
            </div>

            {/* [v7.5.60 S-40] DISPLAY in lakhs (input stays full kyat);
                the exact kyat value is the title tooltip.
                [v7.5.68 R8] leading loosened — same descender clipping as the Dashboard hero. */}
            <div className="text-3xl sm:text-4xl font-black mt-1 tracking-tight leading-[1.4]" title={hideBalances ? undefined : formatMMK(totalIncludedMMK)}>
              {hideBalances ? '••••' : formatLakhs(totalIncludedMMK, lang)}
            </div>

            {/* [v7.5.56] "Of which shared" line on the banner total. */}
            {hasSharedWallets && (
              <div className="mt-1 text-xs font-semibold text-emerald-300 flex items-center gap-1.5" title={hideBalances ? undefined : formatMMK(totalSharedIncludedMMK)}>
                <Users className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {pickTpl('ယင်းအထဲက မျှဝေထားသော အကောင့်: {0}', 'of which shared: {0}', lang, hideBalances ? '••••' : formatLakhs(totalSharedIncludedMMK, lang))}
                </span>
              </div>
            )}

            {/* If some wallets are excluded, show separate breakdown badge */}
            {excludedWallets.length > 0 && (
              <div className="mt-1.5 flex items-center gap-2 flex-wrap text-xs">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-amber-500/20 text-amber-300 border border-amber-500/30 font-semibold" title={hideBalances ? undefined : formatMMK(totalExcludedMMK)}>
                  <Ban className="w-3 h-3 shrink-0" />
                  <span>
                    {pickTpl('သီးသန့် (မရောပါ) {0} ခု: {1}', 'Excluded (Separate) {0} wallets: {1}', lang, excludedWallets.length, hideBalances ? '••••' : formatLakhs(totalExcludedMMK, lang))}
                  </span>
                </span>
                <span className="text-slate-400 text-[11px]" title={hideBalances ? undefined : formatMMK(grandTotalAllMMK)}>
                  {pickTpl('(အကောင့်အားလုံး စုစုပေါင်း: {0})', '(Combined All: {0})', lang, hideBalances ? '••••' : formatLakhs(grandTotalAllMMK, lang))}
                </span>
              </div>
            )}

            {/* Currency breakdown tags */}
            <div className="flex items-center gap-2 flex-wrap mt-2">
              {Object.entries(currencyBreakdown).map(([code, data]) => {
                const info = getCurrencyInfo(code);
                return (
                  <div
                    key={code}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white/10 backdrop-blur-xs text-xs font-semibold text-slate-200 border border-white/15"
                  >
                    <span>{info.flag}</span>
                    <span className="text-white font-bold" title={!hideBalances && code === 'MMK' ? formatMMK(data.total) : undefined}>
                      {hideBalances ? '••••' : code === 'MMK' ? formatLakhs(data.total, lang) : formatCurrency(data.total, code)}
                    </span>
                    {!hideBalances && code !== 'MMK' && (
                      <span className="text-[10px] text-emerald-300 opacity-90">
                        (≈ {(data.totalMMK / 1000000).toFixed(2)}M Ks)
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
            <button
              onClick={() => onOpenReconcileModal()}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-emerald-200 text-xs sm:text-sm font-semibold backdrop-blur-xs border border-emerald-400/30 transition-all cursor-pointer active:scale-95"
            >
              <Scale className="w-4 h-4 text-[#34D399]" />
              <span>{pick('စာရင်းညှိမည်', 'Reconcile', lang)}</span>
            </button>
            <button
              onClick={() => handleOpenTransferModal()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs sm:text-sm font-semibold backdrop-blur-xs border border-white/20 transition-all cursor-pointer active:scale-95"
            >
              <ArrowRightLeft className="w-4 h-4" />
              <span>{pick('ငွေလွှဲမည်', 'Transfer', lang)}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Expandable Exchange Rates & Quick Converter Panel */}
      {showExchangeRatesPanel && (
        <div className="bg-white rounded-2xl border border-emerald-200/80 shadow-sm p-3.5 space-y-2.5">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-[#EAF0EC] text-[#059669] flex items-center justify-center font-bold">
                <TrendingUp className="w-4 h-4" />
              </div>
              <div>
                <div className="flex items-center gap-1">
                  <h3 className="font-bold text-sm text-slate-900 min-w-0">
                    {pick('ငွေလဲနှုန်း တွက်ချက်စက်နှင့် ပေါက်ဈေးများ', 'Currency Exchange Rates & Quick Converter', lang)}
                  </h3>
                  {/* [v7.6.64] Heading explanation behind an info icon. */}
                  <HeadingInfoButton info={exchangeRatesInfo} lang={lang} />
                </div>
                {exchangeRatesInfo.open && (
                <p className="text-[11px] text-slate-500">
                  {pick('လက်ရှိ ခန့်မှန်း ပေါက်ဈေးများဖြစ်ပြီး Wallet တစ်ခုချင်းစီတွင် စိတ်ကြိုက် ပြင်ဆင်နိုင်ပါသည်', 'Estimated reference rates. Can be customized for each individual wallet.', lang)}
                </p>
                )}
              </div>
            </div>
            <button
              onClick={() => setShowExchangeRatesPanel(false)}
              aria-label={pick('ပိတ်မည်', 'Close', lang)}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Quick Converter Bar */}
          <div className="p-3.5 bg-[#F3F6F4] rounded-xl border border-[#DDE5E0] flex flex-col sm:flex-row items-center gap-3">
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <Calculator className="w-4 h-4 text-[#059669] shrink-0" />
              <span className="text-xs font-bold text-[#0B2620] whitespace-nowrap">
                {pick('ချက်ချင်း တွက်ရန်:', 'Quick Convert:', lang)}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 w-full flex-1">
              <div className="relative">
                <input
                  type="number"
                  value={calcAmount}
                  onChange={(e) => setCalcAmount(e.target.value)}
                  placeholder="100"
                  className="w-full p-2 bg-white border border-slate-300 rounded-lg text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <select
                  value={calcCurrency}
                  onChange={(e) => {
                    setCalcCurrency(e.target.value);
                    setCalcCustomRate('');
                  }}
                  className="w-full p-2 bg-white border border-slate-300 rounded-lg text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 cursor-pointer"
                >
                  {SUPPORTED_CURRENCIES.filter((c) => c.code !== 'MMK').map((curr) => (
                    <option key={curr.code} value={curr.code}>
                      {curr.flag} {curr.code} (1 = {curr.defaultRateToMMK.toLocaleString()} Ks)
                    </option>
                  ))}
                </select>
              </div>

              <div className="p-2 bg-emerald-600 text-white rounded-lg flex items-center justify-between font-bold text-xs shadow-2xs">
                <span>≈ {calcResultMMK.toLocaleString()} MMK</span>
                <span className="text-[10px] text-emerald-200">
                  (@ {calcRateNumber.toLocaleString()})
                </span>
              </div>
            </div>
          </div>

          {/* [v7.5.0] Rate source + last updated + refresh */}
          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 -mt-1 flex-wrap">
            <span className="flex items-center gap-1.5">
              {ratesSnapshot.source === 'live' ? (
                <>
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  <span className="font-semibold text-emerald-800">
                    {pick('ပေါက်ဈေး လက်ရှိ (Live)', 'Live rate', lang)}
                  </span>
                </>
              ) : ratesSnapshot.source === 'cache' ? (
                <>
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                  <span className="font-semibold text-amber-800">
                    {pick('Cache မှ ရယူထားသည်', 'From cache', lang)}
                  </span>
                </>
              ) : (
                <>
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                  <span>
                    {pick('Default တန်ဖိုးများ', 'Default rates', lang)}
                  </span>
                </>
              )}
              {ratesSnapshot.updatedAt > 0 && (
                <span className="text-slate-400">
                  · {new Date(ratesSnapshot.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              )}
            </span>
            <button
              type="button"
              onClick={async () => {
                setIsRefreshingRates(true);
                try { await refreshExchangeRates(true); } finally { setIsRefreshingRates(false); }
              }}
              disabled={isRefreshingRates}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 hover:text-emerald-900 disabled:opacity-50 cursor-pointer"
            >
              <TrendingUp className="w-3 h-3" />
              <span>{pick('ပေါက်ဈေး ပြန်ရယူမည်', 'Refresh rates', lang)}</span>
            </button>
          </div>

          {/* Popular Currencies Grid */}
          <div>
            <span className="text-xs font-bold text-slate-700 block mb-2">
              {pick('အသုံးများသော နိုင်ငံခြားငွေလဲနှုန်းများ (MMK):', 'Popular Reference Rates (in MMK):', lang)}
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-2">
              {SUPPORTED_CURRENCIES.filter((c) => c.code !== 'MMK').map((curr) => {
                const assignedWallets = wallets.filter((w) => w.currency === curr.code);
                return (
                  <div
                    key={curr.code}
                    className="p-2.5 rounded-xl border border-slate-200/80 bg-slate-50/60 hover:bg-slate-100/60 transition-colors space-y-1"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm">{curr.flag}</span>
                      <span className="text-xs font-black text-slate-900">{curr.code}</span>
                    </div>
                    <div className="text-xs font-bold text-[#0E342B]">
                      1 {curr.code} ≈ {curr.defaultRateToMMK.toLocaleString()} Ks
                    </div>
                    <div className="text-[10px] text-slate-500 truncate">
                      {assignedWallets.length > 0
                        ? `${assignedWallets.length} ${pick('အကောင့်ရှိ', 'wallets', lang)}`
                        : lang === 'my'
                        ? curr.name.split(' ')[0]
                        : curr.nameEn.split(' ')[0]}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Wallets Filter & Quick Stats (All, Included in Totals, Excluded)
          [v7.6.55] One non-wrapping row at 390px and 360px, MY + EN:
          equal flex-1 thirds, compact padding/text, no clipping. The
          📊/🚫 glyphs are dropped so the Burmese labels fit their
          thirds; labels, counts and active colours unchanged. */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-white p-3 sm:p-3.5 rounded-2xl border border-slate-200/80 shadow-2xs">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl w-full sm:w-fit flex-nowrap">
          <button
            type="button"
            onClick={() => setWalletFilter('all')}
            className={`flex-1 min-w-0 flex items-center justify-center whitespace-nowrap px-0.5 py-2.5 rounded-lg text-[10px] font-bold transition-all cursor-pointer ${
              walletFilter === 'all'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {pick('အကောင့်အားလုံး', 'All Wallets', lang)} ({wallets.length})
          </button>
          <button
            type="button"
            onClick={() => setWalletFilter('included')}
            className={`flex-1 min-w-0 px-0.5 py-2.5 rounded-lg text-[10px] font-bold transition-all cursor-pointer flex items-center justify-center whitespace-nowrap gap-0.5 ${
              walletFilter === 'included'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-emerald-700'
            }`}
          >
            <span>{pick('စုစုပေါင်းထဲ ရောမည်', 'In Totals', lang)}</span>
            <span className={`text-[10px] font-black px-0.5 py-0.2 rounded-full ${walletFilter === 'included' ? 'bg-white/20' : 'bg-slate-200 text-slate-700'}`}>
              {includedWallets.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setWalletFilter('excluded')}
            className={`flex-1 min-w-0 px-0.5 py-2.5 rounded-lg text-[10px] font-bold transition-all cursor-pointer flex items-center justify-center whitespace-nowrap gap-0.5 ${
              walletFilter === 'excluded'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <span>{pick('သီးသန့် မရောပါ', 'Separate', lang)}</span>
            <span className={`text-[10px] font-black px-0.5 py-0.2 rounded-full ${walletFilter === 'excluded' ? 'bg-white/20' : 'bg-slate-200 text-slate-700'}`}>
              {excludedWallets.length}
            </span>
          </button>
        </div>

        <SmartDismissibleTip
          tipId="wallet_totals_toggle"
          lang={lang}
          text={pick(
            'ကတ်ပေါ်ရှိ "ရောမည် / မရောပါ" ခလုတ်ကို နှိပ်၍ စုစုပေါင်းထဲ ထည့်/ထုတ် ပြောင်းလဲနိုင်ပါသည်',
            'Click "In Totals / Separate" on any card to toggle calculation inclusion',
            lang
          )}
        />
      </div>

      {/* Wallets Grid */}
      {displayedWallets.length === 0 ? (
        <div className="px-4 py-5 text-center bg-white rounded-3xl border border-dashed border-[#DDE5E0]">
          <JadeEmptyStateArt variant="wallets" className="w-20 h-20 mx-auto mb-2" />
          <p className="text-sm font-semibold text-slate-500">
            {walletFilter === 'excluded'
              ? (pick('စုစုပေါင်းထဲ မရောဘဲ သီးသန့်ထားသော အကောင့် မရှိသေးပါ', 'No wallets excluded from totals', lang))
              : (pick('အကောင့်များ မရှိသေးပါ', 'No wallets found', lang))}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {displayedWallets.map((wallet) => {
            const currInfo = getCurrencyInfo(wallet.currency || 'MMK');
            const isForeign = wallet.currency && wallet.currency !== 'MMK';
            const effectiveRate = wallet.exchangeRate || currInfo.defaultRateToMMK;
            const convertedBalance = convertToMMK(wallet.balance, wallet.currency, wallet.exchangeRate);
            // [v7.5.56] Collaborator rights on this wallet (owners get
            // full rights from the helper). Reconcile needs both add
            // rights (the adjustment can go either way); transfer-out
            // needs the expense add right. The include-in-totals toggle
            // is NOT gated here — since v7.5.56 it changes only the
            // viewer's own scope (per-user override), never the shared
            // doc, so every viewer may use it on their own view.
            const myPerms = getCollaboratorPermissions(wallet, user?.email, user?.uid);
            const canReconcile = myPerms.canAddIncome && myPerms.canAddExpense;
            const canTransferFrom = myPerms.canAddExpense;

            // [v7.5.68] Effective scope for THIS viewer: a shared wallet
            // honours the viewer's own override; otherwise the wallet's
            // includeInTotals. Without this the badge below never flipped
            // after a tap (the write path was already correct).
            const effectiveScope = effectiveIncludeInTotals(wallet, sharedWalletScopeOverrides);

            return (
              <div
                key={wallet.id}
                className="bg-white rounded-3xl p-3 border border-slate-200/80 shadow-xs hover:shadow-md transition-all flex flex-col justify-between group relative overflow-hidden"
              >
                {/* Colored Accent Top Strip */}
                <div
                  className="absolute top-0 left-0 right-0 h-1.5"
                  style={{ backgroundColor: wallet.color || '#6366F1' }}
                />

                {/* [v7.6.40] Row A: the wallet name moves UP into the
                    header row beside the icon and currency flag — the
                    stacked header / info blocks are gone. Badges flow
                    on the row directly beneath. Nothing is removed. */}
                <div>
                  <div className="flex items-start justify-between gap-3">
                    {/* Icon & Currency Flag */}
                    <div className="flex items-center gap-2 shrink-0">
                      <div
                        className="w-10 h-10 rounded-2xl flex items-center justify-center text-white shadow-xs"
                        style={{ backgroundColor: wallet.color || '#059669' }}
                      >
                        <JadeWalletIcon iconKey={wallet.icon} className="w-5 h-5 text-white" />
                      </div>
                      <span
                        className="px-2 py-0.5 rounded-full text-[10px] font-bold border"
                        style={{
                          backgroundColor: `${wallet.color || '#6366F1'}15`,
                          borderColor: `${wallet.color || '#6366F1'}30`,
                          color: wallet.color || '#6366F1',
                        }}
                      >
                        {currInfo.flag} {currInfo.code}
                      </span>
                    </div>

                    <h3 className="font-bold text-base text-slate-900 tracking-tight break-words min-w-0 flex-1">
                      {nameOf(wallet, lang)}
                    </h3>

                  </div>

                  {/* [v7.6.40] Badges + actions share one wrapping row under the header — the name keeps the full header width. */}
                  <div>
                    <div className="flex items-center gap-1.5 flex-wrap mt-1">
                      {wallet.isDefault && (
                        <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                          {pick('မူလအကောင့်', 'Primary', lang)}
                        </span>
                      )}

                      {/* Inclusion in Totals Toggle Badge */}
                      <button
                        type="button"
                        onClick={(e) => handleToggleIncludeInTotals(wallet, e)}
                        className={`inline-flex items-center gap-1.5 text-[10px] font-bold px-2.5 py-0.5 rounded-full border transition-all cursor-pointer active:scale-95 ${
                          effectiveScope
                            ? 'text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border-emerald-300 shadow-2xs'
                            : 'text-amber-900 bg-amber-50 hover:bg-amber-100 border-amber-300'
                        }`}
                        title={
                          effectiveScope
                            ? (pick('စုစုပေါင်းထဲ ရောပြမည် (နှိပ်၍ သီးသန့်ခွဲထားပါ)', 'Included in totals (Click to exclude)', lang))
                            : (pick('စုစုပေါင်းထဲ မရောပါ (နှိပ်၍ စုစုပေါင်းထဲ ရောပြပါ)', 'Excluded from totals (Click to include)', lang))
                        }
                      >
                        {effectiveScope ? (
                          <>
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                            <span>{pick('📊 စုစုပေါင်းထဲ ရောမည်', 'In Totals', lang).replace(/^📊\s*/u, '')}</span>
                          </>
                        ) : (
                          <>
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                            <span>{pick('🚫 စုစုပေါင်းထဲ မရောပါ', 'Separate', lang).replace(/^🚫\s*/u, '')}</span>
                          </>
                        )}
                      </button>

                      {wallet.isSharedFromOther && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-800 bg-[#EAF0EC] px-2 py-0.5 rounded-full border border-emerald-200">
                          <Users className="w-3 h-3 text-emerald-700 shrink-0" />
                          <span className="break-words">
                            {pickTpl('{0} မှ မျှဝေထားသည်', 'Shared by {0}', lang, sharedByLabel(wallet))}
                          </span>
                        </span>
                      )}

                      {!wallet.isSharedFromOther && wallet.sharedWith && wallet.sharedWith.length > 0 && (
                        <span
                          onClick={() => setSelectedWalletForShare(wallet)}
                          className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-800 bg-[#EAF0EC] hover:bg-emerald-100 px-2 py-0.5 rounded-full border border-emerald-200 cursor-pointer transition-colors"
                          title={pick('မျှဝေထားသော သူများနှင့် ခွင့်ပြုချက်များ', 'Shared users & permissions', lang)}
                        >
                          <Users className="w-3 h-3 text-emerald-700" />
                          <span>
                            {wallet.sharedWith.length} {pick('ဦးနှင့် မျှဝေထားသည်', 'shared', lang)}
                          </span>
                        </span>
                      )}
                      {/* Actions — at the end of the badges row, so the name keeps the full header width. */}
                      <div className="flex items-center gap-1 shrink-0 ml-auto">
                        {/* Collaborator: Only can leave the shared wallet. Cannot delete or edit. */}
                        {wallet.isSharedFromOther || (activeWorkspaceId && activeWorkspaceId !== user?.uid) ? (
                          <button
                            onClick={() => requestDeleteWallet(wallet)}
                            className="min-w-9 min-h-9 p-2.5 text-slate-400 hover:text-amber-600 rounded-lg hover:bg-amber-50 cursor-pointer transition-colors flex items-center justify-center"
                            title={pick('Shared Wallet မှ ထွက်ခွာမည် (Leave)', 'Leave Shared Wallet', lang)}
                          >
                            <LogOut className="w-4 h-4 text-amber-600" />
                          </button>
                        ) : (
                          /* Owner: Has full rights to Share, Edit, and Delete */
                          <>
                            {/* Share Wallet Button & Permissions Setup */}
                            <button
                              onClick={() => setSelectedWalletForShare(wallet)}
                              className={`min-w-9 min-h-9 p-2.5 rounded-lg cursor-pointer transition-colors flex items-center justify-center ${
                                wallet.sharedWith && wallet.sharedWith.length > 0
                                  ? 'text-emerald-700 bg-[#EAF0EC] hover:bg-emerald-100'
                                  : 'text-slate-400 hover:text-emerald-700 hover:bg-[#EAF0EC]'
                              }`}
                              title={pick('Wallet မျှဝေမည် နှင့် ခွင့်ပြုချက်များ သတ်မှတ်မည်', 'Share Wallet & Set Rights', lang)}
                            >
                              <UserPlus className="w-4 h-4" />
                            </button>

                            {/* Edit Wallet Modal Button */}
                            <button
                              onClick={() => handleOpenEditWallet(wallet)}
                              className="min-w-9 min-h-9 p-2.5 text-slate-400 hover:text-slate-800 rounded-lg hover:bg-slate-100 cursor-pointer transition-colors flex items-center justify-center"
                              title={pick('အကောင့် ပြင်ဆင်မည်', 'Edit Wallet', lang)}
                            >
                              <Edit2 className="w-4 h-4 text-slate-600" />
                            </button>

                            {/* Delete Wallet Button */}
                            <button
                              onClick={() => requestDeleteWallet(wallet)}
                              className="min-w-9 min-h-9 p-2.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 cursor-pointer transition-colors flex items-center justify-center"
                              title={
                                wallet.sharedWith && wallet.sharedWith.length > 0
                                  ? (pick('Shared Wallet အပြီးဖျက်မည်', 'Delete Shared Wallet', lang))
                                  : (pick('အကောင့် ဖျက်မည်', 'Delete Wallet', lang))
                              }
                            >
                              <Trash2 className="w-4 h-4 text-rose-500" />
                            </button>

                            {/* [v7.5.56] Transfer ownership — owner only, and
                                only for wallets shared with someone. */}
                            {wallet.sharedWith && wallet.sharedWith.length > 0 && onTransferOwnership && (
                              <button
                                onClick={() => handleTransferOwnershipClick(wallet)}
                                className="min-w-9 min-h-9 p-2.5 text-slate-400 hover:text-amber-600 rounded-lg hover:bg-amber-50 cursor-pointer transition-colors flex items-center justify-center"
                                title={pick('ပိုင်ဆိုင်မှု လွှဲပြောင်းမည်', 'Transfer ownership', lang)}
                              >
                                <Crown className="w-4 h-4 text-amber-600" />
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Collaborator Granted Permissions Badges */}
                  {wallet.isSharedFromOther && (() => {
                    const userPerms = getCollaboratorPermissions(wallet, user?.email, user?.uid);
                    const incList = [
                      userPerms.canAddIncome && (pick('ထည့်', 'Add', lang)),
                      userPerms.canEditIncome && (pick('ပြင်', 'Edit', lang)),
                      userPerms.canDeleteIncome && (pick('ဖျက်', 'Del', lang)),
                    ].filter(Boolean);
                    const expList = [
                      userPerms.canAddExpense && (pick('ထည့်', 'Add', lang)),
                      userPerms.canEditExpense && (pick('ပြင်', 'Edit', lang)),
                      userPerms.canDeleteExpense && (pick('ဖျက်', 'Del', lang)),
                    ].filter(Boolean);

                    return (
                      <div className="flex flex-wrap items-center gap-1.5 mt-2 pt-1.5 border-t border-slate-100 text-[10px]">
                        <span className="font-bold text-slate-500">
                          {pick('သင့်ခွင့်ပြုချက်:', 'Rights:', lang)}
                        </span>
                        <span className={`px-1.5 py-0.5 rounded-md font-semibold border ${
                          incList.length > 0
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : 'bg-slate-50 text-slate-400 border-slate-200'
                        }`}>
                          {pick('ဝင်ငွေ', 'Inc', lang)}: {incList.length > 0 ? incList.join('/') : (pick('မရပါ', 'None', lang))}
                        </span>
                        <span className={`px-1.5 py-0.5 rounded-md font-semibold border ${
                          expList.length > 0
                            ? 'bg-rose-50 text-rose-800 border-rose-200'
                            : 'bg-slate-50 text-slate-400 border-slate-200'
                        }`}>
                          {pick('ထွက်ငွေ', 'Exp', lang)}: {expList.length > 0 ? expList.join('/') : (pick('မရပါ', 'None', lang))}
                        </span>
                      </div>
                    );
                  })()}
                </div>

              {/* [v7.6.40] Balance & Rate — Row B: the balance, the
                  this-month flow, and Reconcile share ONE row. The
                  separate label row above the balance is gone — the
                  balance stays unmistakable (big bold number + the
                  currency flag in Row A). */}
              <div className="mt-2 pt-2 border-t border-slate-100">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  {/* Primary Balance in Wallet's Native Currency
                      [v7.5.60 S-40] MMK wallets DISPLAY in lakhs (input stays
                      full kyat); exact kyat is the title tooltip. Foreign
                      wallets keep their own currency format. */}
                  <div
                    className={`text-xl font-black tracking-tight leading-tight ${balanceToneClassLight(convertToMMK(wallet.balance, wallet.currency, wallet.exchangeRate))}`}
                    title={!hideBalances && (wallet.currency || 'MMK') === 'MMK' ? formatMMK(wallet.balance) : undefined}
                  >
                    {hideBalances
                      ? '••••'
                      : (wallet.currency || 'MMK') === 'MMK'
                        ? formatLakhs(wallet.balance, lang)
                        : formatCurrency(wallet.balance, wallet.currency)}
                  </div>

                {/* [v7.5.56] This-month flow (compact single line) —
                    stats are stored in MMK (converted before summing),
                    so convert back to the wallet's currency and render
                    in that currency, never MMK lakhs. */}
                {(() => {
                  const stats = thisMonthStatsMap[wallet.id];
                  if (!stats || (stats.inflowMMK === 0 && stats.outflowMMK === 0)) return null;
                  const code = (wallet.currency || 'MMK').toUpperCase();
                  const rate = code === 'MMK' ? 1 : (wallet.exchangeRate || getCurrencyInfo(code).defaultRateToMMK);
                  const toWalletCurrency = (mmk: number) => (code === 'MMK' ? mmk : mmk / rate);
                  const inflow = toWalletCurrency(stats.inflowMMK);
                  const outflow = toWalletCurrency(stats.outflowMMK);
                  const net = inflow - outflow;
                  // [v7.5.60 S-40] MMK flow figures DISPLAY in lakhs.
                  const fmtFlow = (v: number) =>
                    code === 'MMK' ? formatLakhs(v, lang) : formatCurrency(v, code);
                  return (
                    <>
                      <span className="text-slate-400 font-sans text-[10px]">
                        {pick('ဒီလ', 'This month', lang)}
                      </span>
                      {inflow > 0 && (
                        <span className="text-emerald-600 font-bold font-mono text-[11px]" title={!hideBalances && code === 'MMK' ? formatMMK(inflow) : undefined}>↗ {hideBalances ? '••••' : `+${fmtFlow(inflow)}`}</span>
                      )}
                      {outflow > 0 && (
                        <span className="text-rose-600 font-bold font-mono text-[11px]" title={!hideBalances && code === 'MMK' ? formatMMK(outflow) : undefined}>↘ {hideBalances ? '••••' : `-${fmtFlow(outflow)}`}</span>
                      )}
                      <span className={'font-bold font-mono text-[11px] ' + (net >= 0 ? 'text-emerald-700' : 'text-rose-700')} title={!hideBalances && code === 'MMK' ? formatMMK(net) : undefined}>
                        = {hideBalances ? '••••' : `${net >= 0 ? '+' : '-'}${fmtFlow(Math.abs(net))}`}
                      </span>
                    </>
                  );
                })()}
                  {/* [v7.5.56] Reconcile is hidden for collaborators
                      without both add rights (finding 28). */}
                  {canReconcile && (
                    <button
                      type="button"
                      onClick={() => onOpenReconcileModal(wallet.id)}
                      className="ml-auto shrink-0 text-[11px] font-semibold text-emerald-700 hover:text-emerald-900 flex items-center gap-1 cursor-pointer hover:underline"
                      title="Reconcile this wallet balance"
                    >
                      <Scale className="w-3 h-3 text-emerald-700" />
                      <span>{pick('စာရင်းညှိမည်', 'Reconcile', lang)}</span>
                    </button>
                  )}
                </div>

                {/* [v7.6.40] Converted MMK & exchange rate — an inline
                    line under Row B (was a grey pill box). Same text,
                    same values. */}
                {isForeign && (
                  <div className="mt-0.5 flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
                    <TrendingUp className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                    <span>1 {wallet.currency} = {effectiveRate.toLocaleString()} Ks</span>
                    <span className="text-slate-300">·</span>
                    <span className="font-bold text-emerald-700">
                      ≈ {convertedBalance.toLocaleString()} MMK
                    </span>
                  </div>
                )}

                {/* Quick Add Transaction to this Wallet Button */}
                {(() => {
                  const userPerms = getCollaboratorPermissions(wallet, user?.email, user?.uid);
                  const canAdd = !wallet.isSharedFromOther || userPerms.canAddIncome || userPerms.canAddExpense;
                  const defaultType = (wallet.isSharedFromOther && userPerms.canAddIncome && !userPerms.canAddExpense) ? 'income' : 'expense';

                  return (
                    <div className="pt-1">
                      {wallet.isSharedFromOther && !canAdd ? (
                        <div className="text-[11px] text-center text-slate-400 py-1 italic bg-slate-50 rounded-lg">
                          {pick('စာရင်းထည့်သွင်းခွင့် မရှိပါ (ဖတ်ခွင့်သာ)', 'Read-only access', lang)}
                        </div>
                      ) : (
                        <div className="grid grid-cols-5 gap-1.5">
                          <button
                            type="button"
                            onClick={() => onAddTransaction?.(defaultType, wallet.id)}
                            className={`col-span-3 py-2 px-2.5 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-98 border shadow-2xs truncate ${
                              wallet.isSharedFromOther
                                ? 'bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-300'
                                : 'bg-[#EAF0EC] hover:bg-emerald-100 text-[#0B2620] border-emerald-200/80'
                            }`}
                          >
                            <Plus className="w-3.5 h-3.5 stroke-[2.5] shrink-0" />
                            <span className="truncate">
                              {pick('မှတ်တမ်းသွင်း', 'Record', lang)}
                            </span>
                          </button>
                          {/* [v7.5.56] Transfer-from is disabled for
                              collaborators without the expense add right
                              (finding 28); the handler enforces it too. */}
                          <button
                            type="button"
                            onClick={() => handleOpenTransferModal(wallet.id)}
                            disabled={!canTransferFrom}
                            className={`col-span-2 py-2 px-2 rounded-xl text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 transition-all flex items-center justify-center gap-1 active:scale-98 shadow-2xs truncate ${
                              canTransferFrom ? 'cursor-pointer' : 'opacity-40 cursor-not-allowed'
                            }`}
                            title={
                              canTransferFrom
                                ? (pick('ဤအကောင့်မှ ငွေလွှဲမည်', 'Transfer from this wallet', lang))
                                : (pick('ငွေလွှဲထွက်ခွင့် မရှိပါ', 'No permission to transfer out', lang))
                            }
                          >
                            <ArrowRightLeft className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                            <span className="truncate">{pick('ငွေလွှဲ', 'Transfer', lang)}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            </div>
          );
        })}
      </div>
      )}

      {/* Transfer Funds Modal */}
      {showTransferModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-3xl shadow-xl border border-slate-200 p-6 space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="font-bold text-lg text-slate-900">
                {pick('အကောင့်များအကြား ငွေလွှဲပြောင်းခြင်း', 'Transfer Between Wallets', lang)}
              </h3>
              <button
                onClick={() => setShowTransferModal(false)}
                className="text-slate-400 hover:text-slate-700 font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleTransferSubmit} className="space-y-3 text-base sm:text-sm">
              <div>
                <label className="block text-slate-700 font-semibold mb-1">
                  {pick('ငွေထုတ်ယူမည့် အကောင့် (From):', 'From Wallet:', lang)}
                </label>
                <select
                  value={transferFrom}
                  onChange={(e) => {
                    const newFrom = e.target.value;
                    setTransferFrom(newFrom);
                    setTransferError('');
                    if (newFrom === transferTo) {
                      const fallback = wallets.find((w) => w.id !== newFrom);
                      if (fallback) setTransferTo(fallback.id);
                    }
                  }}
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-medium text-slate-900"
                >
                  {wallets.map((w) => (
                    <option key={w.id} value={w.id}>
                      {transferOptionLabel(w)}
                    </option>
                  ))}
                </select>
                {/* [v7.5.60 M-10] The source balance is always visible, so
                    an overdraw is caught before submitting. */}
                {(() => {
                  const fromW = wallets.find((w) => isWalletMatch(w, transferFrom));
                  if (!fromW) return null;
                  const cur = (fromW.currency || 'MMK').toUpperCase();
                  return (
                    <p className="text-[11px] font-bold text-slate-600 mt-1" title={cur === 'MMK' ? formatMMK(fromW.balance) : undefined}>
                      {pick('လက်ကျန်ငွေ:', 'Available balance:', lang)}{' '}
                      {cur === 'MMK' ? formatLakhs(fromW.balance, lang) : formatCurrency(fromW.balance, fromW.currency)}
                    </p>
                  );
                })()}
              </div>

              <div>
                <label className="block text-slate-700 font-semibold mb-1">
                  {pick('ငွေထည့်သွင်းမည့် အကောင့် (To):', 'To Wallet:', lang)}
                </label>
                <select
                  value={transferTo}
                  onChange={(e) => setTransferTo(e.target.value)}
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-medium text-slate-900"
                >
                  {wallets
                    .filter((w) => w.id !== transferFrom)
                    .map((w) => (
                      <option key={w.id} value={w.id}>
                        {transferOptionLabel(w)}
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="block text-slate-700 font-semibold mb-1">
                  {pick('လွှဲပြောင်းမည့် ပမာဏ:', 'Transfer Amount:', lang)}
                </label>
                <input
                  type="number"
                  step="any"
                  required
                  placeholder="50000"
                  value={transferAmount}
                  onChange={(e) => setTransferAmount(e.target.value)}
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-900"
                />
              </div>

              <div>
                <label className="block text-slate-700 font-semibold mb-1">
                  {pick('မှတ်ချက် (ရွေးချယ်ရန်):', 'Note (Optional):', lang)}
                </label>
                <input
                  type="text"
                  placeholder={pick('ဥပမာ - KPay မှ ငွေသားထုတ်ယူခြင်း', 'e.g. Bank to Cash ATM', lang)}
                  value={transferNote}
                  onChange={(e) => setTransferNote(e.target.value)}
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl"
                />
              </div>

              {transferError && (
                <p className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                  ⚠️ {transferError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowTransferModal(false)}
                  className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-medium"
                >
                  {pick('မလုပ်တော့ပါ', 'Cancel', lang)}
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
                >
                  {pick('ငွေလွှဲမည်', 'Confirm Transfer', lang)}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add / Edit Wallet Modal */}
      <WalletModal
        isOpen={isWalletModalOpen}
        onClose={() => {
          setIsWalletModalOpen(false);
          setWalletToEdit(null);
        }}
        walletToEdit={walletToEdit}
        onSaveWallet={handleSaveWallet}
        lang={lang}
        categories={categories}
      />

      {/* Share Wallet Modal */}
      <ShareWalletModal
        wallet={selectedWalletForShare}
        isOpen={Boolean(selectedWalletForShare)}
        onClose={() => setSelectedWalletForShare(null)}
        // [v7.5.56] Result-aware wrappers — the modal's local snapshot is
        // only updated when the handler reports success, so a refused or
        // failed invite/unshare never shows up as done here.
        onShareWallet={async (walletId, email) => {
          const result = onShareWallet ? await onShareWallet(walletId, email) : undefined;
          if (result === false) return false;
          if (selectedWalletForShare) {
            const updatedList = [...(selectedWalletForShare.sharedWith || []), email];
            setSelectedWalletForShare({
              ...selectedWalletForShare,
              sharedWith: updatedList,
              collaboratorPermissions: {
                ...(selectedWalletForShare.collaboratorPermissions || {}),
                [email.toLowerCase()]: DEFAULT_WALLET_PERMISSIONS,
              },
            });
          }
          return true;
        }}
        onUnshareWallet={async (walletId, email) => {
          const result = onUnshareWallet ? await onUnshareWallet(walletId, email) : undefined;
          if (result === false) return false;
          if (selectedWalletForShare) {
            const updatedList = (selectedWalletForShare.sharedWith || []).filter((e) => e.toLowerCase() !== email.toLowerCase());
            const updatedPerms = { ...(selectedWalletForShare.collaboratorPermissions || {}) };
            for (const key of Object.keys(updatedPerms)) {
              if (key.trim().toLowerCase() === email.toLowerCase()) delete updatedPerms[key];
            }
            setSelectedWalletForShare({ ...selectedWalletForShare, sharedWith: updatedList, collaboratorPermissions: updatedPerms });
          }
          return true;
        }}
        onUpdatePermissions={(walletId, email, permissions) => {
          if (onUpdatePermissions) {
            onUpdatePermissions(walletId, email, permissions);
          }
          if (selectedWalletForShare) {
            setSelectedWalletForShare({
              ...selectedWalletForShare,
              collaboratorPermissions: {
                ...(selectedWalletForShare.collaboratorPermissions || {}),
                [email.toLowerCase()]: permissions,
              },
            });
          }
        }}
        plan={plan}
        lang={lang}
        currentUserEmail={user?.email ?? null}
        maxCollaborators={maxCollaborators}
        onOpenSignIn={onOpenSignIn}
      />

      {/* [v7.5.60 S-47] App-styled delete / leave confirm (replaces
          window.confirm). Blocked = linked debts exist: info only. */}
      {deleteConfirm && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-3xl shadow-xl border border-slate-200 p-6 space-y-4">
            <h3 className="font-bold text-base text-slate-900">
              {deleteConfirm.blocked
                ? (pick('ဤအကောင့်ကို ဖျက်၍ မရပါ', 'This wallet cannot be deleted', lang))
                : (pick('အကောင့် ဖျက်မလား?', 'Delete this wallet?', lang))}
            </h3>
            <p className="text-sm text-slate-600 whitespace-pre-line leading-relaxed">{deleteConfirm.message}</p>
            <div className="flex items-center justify-end gap-2 pt-1">
              {deleteConfirm.blocked ? (
                <button
                  type="button"
                  onClick={() => setDeleteConfirm(null)}
                  className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-sm cursor-pointer"
                >
                  {pick('နားလည်ပါပြီ', 'Understood', lang)}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setDeleteConfirm(null)}
                    className="px-4 py-2.5 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold text-sm cursor-pointer"
                  >
                    {pick('မလုပ်တော့ပါ', 'Cancel', lang)}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const w = deleteConfirm.wallet;
                      setDeleteConfirm(null);
                      onDeleteWallet(w.id);
                    }}
                    className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-sm cursor-pointer"
                  >
                    {deleteConfirm.wallet.isSharedFromOther
                      ? (pick('ထွက်ခွာမည်', 'Leave', lang))
                      : (pick('ဖျက်မည်', 'Delete', lang))}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* [v7.5.60 S-47] Ownership transfer modal with an email input
          (replaces window.prompt + window.alert). */}
      {transferOwnerWallet && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-3xl shadow-xl border border-slate-200 p-6 space-y-4">
            <h3 className="font-bold text-base text-slate-900">
              {pick('ပိုင်ဆိုင်မှု လွှဲပြောင်းမည်', 'Transfer ownership', lang)}
            </h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              {pickTpl('“{0}” ၏ ပိုင်ဆိုင်မှုကို လွှဲပြောင်းမည့် အဖွဲ့ဝင်၏ Email ကို ထည့်ပါ။ (ဤ Wallet ၏ လက်ရှိ အဖွဲ့ဝင် ဖြစ်ရပါမည်)', 'Enter the email of the member to transfer ownership of "{1}" to. (They must already be a member of this wallet.)', lang, transferOwnerWallet.name, transferOwnerWallet.nameEn || transferOwnerWallet.name)}
            </p>
            <p className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
              {pick('⚠️ လွှဲပြောင်းပြီးနောက် သင်သည် ပိုင်ရှင် မဟုတ်တော့ပါ။ Wallet ကို ဖျက်ခြင်း/မျှဝေခြင်း လုပ်ပိုင်ခွင့်များသည် ပိုင်ရှင်အသစ်ထံသို့ ရောက်သွားပါမည်။', '⚠️ After the transfer you will no longer be the owner. Delete/share rights move to the new owner.', lang)}
            </p>
            <div>
              <input
                type="email"
                autoFocus
                placeholder="member@gmail.com"
                value={transferOwnerEmail}
                onChange={(e) => { setTransferOwnerEmail(e.target.value); setTransferOwnerError(''); }}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleTransferOwnershipSubmit(); } }}
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-base text-slate-900"
              />
              {transferOwnerError && (
                <p className="text-xs font-semibold text-rose-700 mt-1.5">⚠️ {transferOwnerError}</p>
              )}
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => { setTransferOwnerWallet(null); setTransferOwnerEmail(''); setTransferOwnerError(''); }}
                className="px-4 py-2.5 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold text-sm cursor-pointer"
              >
                {pick('မလုပ်တော့ပါ', 'Cancel', lang)}
              </button>
              <button
                type="button"
                onClick={handleTransferOwnershipSubmit}
                className="px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-sm cursor-pointer"
              >
                {pick('ပိုင်ဆိုင်မှု လွှဲပြောင်းမည်', 'Transfer Ownership', lang)}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
