import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { db, safeUpdateDoc } from '../lib/firebase';
import type {
  Category,
  FuelLog,
  PublicShop,
  ShopContact,
  Transaction,
  TransactionItem,
  VehicleMaintenance,
} from '../types';
import type { Lang } from '../utils/i18n';
import { pick, pickTpl } from '../utils/i18nText';
import {
  isShopNameNeedingDetails,
  loadShopDetailDismissedKeys,
  normalizeShopName,
  pruneShopDetailReminders,
  SHOP_DETAILS_SAVED_EVENT,
  type ShopDetailsSavedDetail,
  useShopDetailReminders,
} from '../utils/shopDetailsReminders';
import {
  applyResolvedMenuUpdate,
  buildGlobalMenuSections,
  buildMenuPromptRows,
  collectLatestItemsByShop,
  computeMenuDiff,
  deriveGlobalMenuPending,
  resolveMenuShop,
  resolveMenuShopById,
  shouldOfferMenuUpdate,
  stashedMenuWaitNames,
  updateStashedCandidateForSavedShop,
  type MenuUpdateRow,
  type GlobalMenuSection,
  type ResolvedMenuShop,
  type ShopMenuStore,
  type StashedMenuCandidate,
} from '../utils/shopMenuUpdate';
import type { GlobalMenuApplySelection } from '../components/GlobalMenuUpdatePromptModal';
import { getAllItemSuggestions } from '../utils/itemIntelligence';
import { submitShopPriceAlert } from '../utils/shopPriceAlerts';
import type { ToastType } from '../components/Toast';

export type MenuPromptState =
  | {
      shopId: string;
      shopName: string;
      isPublic: boolean;
      shop: ShopContact | PublicShop;
      rows: MenuUpdateRow[];
    }
  | {
      global: true;
      sections: GlobalMenuSection[];
      checkedCount: number;
      upToDateCount: number;
      skippedPublicCount: number;
    }
  | null;

interface UseShopMenuPromptsParams {
  shops: ShopContact[];
  publicShops: { id: string; name: string }[];
  publicShopsFull: PublicShop[];
  transactions: Transaction[];
  categories: Category[];
  vehicleMaintenance: VehicleMaintenance[];
  fuelLogs: FuelLog[];
  user: { uid?: string; email?: string | null; displayName?: string | null } | null;
  lang: Lang;
  activeTab: string;
  handleUpdateShop: (shop: ShopContact) => Promise<boolean>;
  showToast: (msg: string, type?: ToastType) => void;
}

export function useShopMenuPrompts({
  shops,
  publicShops,
  publicShopsFull,
  transactions,
  categories,
  vehicleMaintenance,
  fuelLogs,
  user,
  lang,
  activeTab,
  handleUpdateShop,
  showToast,
}: UseShopMenuPromptsParams) {
  const shopDetailReminders = useShopDetailReminders();
  const [shopDetailsPromptName, setShopDetailsPromptName] = useState<string | null>(null);

  useEffect(() => {
    pruneShopDetailReminders([...shops, ...publicShopsFull]);
  }, [shops, publicShopsFull]);

  const [menuPrompt, setMenuPrompt] = useState<MenuPromptState>(null);
  const [menuPromptError, setMenuPromptError] = useState<string | null>(null);
  const [isApplyingMenuUpdate, setIsApplyingMenuUpdate] = useState(false);

  const pendingDetailsNamesRef = useRef<string[]>([]);
  const menuCandidatePendingRef = useRef(false);
  const menuPromptOpenRef = useRef(false);
  const globalMenuBuildRef = useRef(false);
  const detailsPromptOpenRef = useRef(false);
  const stashedMenuCandidatesRef = useRef<StashedMenuCandidate[]>([]);
  const menuCandidateQueueRef = useRef<StashedMenuCandidate[]>([]);
  const menuQueueDrainingRef = useRef(false);
  const menuQueueDrainRequestedRef = useRef(false);
  const [stashedCandidateSeq, setStashedCandidateSeq] = useState(0);

  const fetchPublicMenuShop = useCallback(async (shopId: string): Promise<PublicShop | null> => {
    const snap = await getDoc(doc(db, 'public_shops', shopId));
    if (!snap.exists()) return null;
    return { id: snap.id, ...(snap.data() as Omit<PublicShop, 'id'>) } as PublicShop;
  }, []);

  const showStashedMenuWaitToast = (names: string[]) => {
    if (names.length === 0) return;
    if (names.length === 1) {
      showToast(
        pickTpl('{0} ဆိုင်ရဲ့ Menu Update က စောင့်နေပါတယ် — ဆိုင်အသေးစိတ် ဖြည့်ပြီးမှ Update လုပ်လို့ရပါမယ်။', 'Menu update for {0} is waiting — fill in the shop details to update it.', lang, names[0]),
        'warning',
      );
    } else {
      showToast(
        pickTpl('{0} ဆိုင်တွေရဲ့ Menu Update က စောင့်နေပါတယ် — ဆိုင်အသေးစိတ် ဖြည့်ပြီးမှ Update လုပ်လို့ရပါမယ်။', 'Menu updates for {1} are waiting — fill in the shop details to update them.', lang, names.join('၊ '), names.join(', ')),
        'warning',
      );
    }
  };

  const flushPendingShopDetails = () => {
    while (pendingDetailsNamesRef.current.length > 0) {
      const name = pendingDetailsNamesRef.current.shift()!;
      if (isShopNameNeedingDetails(name, shops, publicShopsFull, loadShopDetailDismissedKeys())) {
        detailsPromptOpenRef.current = true;
        setShopDetailsPromptName(name);
        return;
      }
    }
  };

  const handleShopNeedsDetails = (name: string) => {
    const key = normalizeShopName(name);
    if (!key) return;
    if (menuCandidatePendingRef.current || menuPromptOpenRef.current || detailsPromptOpenRef.current) {
      const queued = pendingDetailsNamesRef.current;
      if (!queued.some((n) => normalizeShopName(n) === key)) queued.push(name.trim());
    } else {
      detailsPromptOpenRef.current = true;
      setShopDetailsPromptName(name);
    }
  };

  type MenuPromptOutcome = 'opened' | 'unresolved' | 'nodiff';
  const openMenuPrompt = async (candidate: StashedMenuCandidate): Promise<MenuPromptOutcome> => {
    const key = normalizeShopName(candidate.shopName);
    if (!key || !candidate.items || candidate.items.length === 0) return 'nodiff';
    let resolved: ResolvedMenuShop | null = null;
    if (candidate.shopId) {
      resolved =
        (await resolveMenuShopById(candidate.shopId, true, shops, fetchPublicMenuShop)) ??
        (await resolveMenuShopById(candidate.shopId, false, shops, fetchPublicMenuShop));
    }
    if (!resolved) {
      resolved = await resolveMenuShop(candidate.shopName, publicShops, shops, fetchPublicMenuShop);
    }
    if (!resolved) return 'unresolved';
    const rows = buildMenuPromptRows(candidate.items, resolved, !!user);
    if (!rows) return 'nodiff';
    setMenuPromptError(null);
    setMenuPrompt({
      shopId: resolved.shop.id,
      shopName: resolved.shop.name,
      isPublic: resolved.isPublic,
      shop: resolved.shop as ShopContact | PublicShop,
      rows,
    });
    menuPromptOpenRef.current = true;
    stashedMenuCandidatesRef.current = stashedMenuCandidatesRef.current.filter(
      (c) => normalizeShopName(c.shopName) !== key,
    );
    return 'opened';
  };

  const stashMenuCandidate = (candidate: StashedMenuCandidate) => {
    const key = normalizeShopName(candidate.shopName);
    stashedMenuCandidatesRef.current = [
      ...stashedMenuCandidatesRef.current.filter((c) => normalizeShopName(c.shopName) !== key),
      candidate,
    ];
  };

  const drainMenuQueue = () => {
    if (menuPromptOpenRef.current) return;
    if (menuQueueDrainingRef.current) {
      menuQueueDrainRequestedRef.current = true;
      return;
    }
    menuQueueDrainingRef.current = true;
    (async () => {
      try {
        for (;;) {
          if (menuPromptOpenRef.current) return;
          const candidate = menuCandidateQueueRef.current.shift();
          if (!candidate) return;
          menuCandidatePendingRef.current = true;
          const outcome = await openMenuPrompt(candidate);
          if (outcome === 'opened') return;
          if (outcome === 'unresolved') {
            stashMenuCandidate(candidate);
            showStashedMenuWaitToast(
              stashedMenuWaitNames(
                stashedMenuCandidatesRef.current.map((c) => c.shopName),
                loadShopDetailDismissedKeys(),
              ),
            );
          }
        }
      } finally {
        menuQueueDrainingRef.current = false;
        if (!menuPromptOpenRef.current) {
          menuCandidatePendingRef.current = false;
          flushPendingShopDetails();
        }
        if (menuQueueDrainRequestedRef.current) {
          menuQueueDrainRequestedRef.current = false;
          drainMenuQueue();
        }
      }
    })();
  };

  const handleShopMenuUpdateCandidates = (candidates: { shopName: string; items: TransactionItem[] }[]) => {
    menuCandidatePendingRef.current = true;
    for (const c of candidates) {
      const key = normalizeShopName(c.shopName);
      if (!key || !c.items || c.items.length === 0) continue;
      menuCandidateQueueRef.current.push({ shopName: c.shopName.trim(), items: c.items });
    }
    drainMenuQueue();
  };

  useEffect(() => {
    const stashes = stashedMenuCandidatesRef.current;
    if (stashes.length === 0) return;
    if (menuPromptOpenRef.current) return;
    if (shopDetailsPromptName) return;
    if (menuCandidateQueueRef.current.length > 0 || menuQueueDrainingRef.current) return;
    let cancelled = false;
    (async () => {
      menuCandidatePendingRef.current = true;
      try {
        for (const stashed of [...stashes]) {
          if (cancelled) return;
          const outcome = await openMenuPrompt(stashed);
          if (cancelled) return;
          if (outcome === 'opened') return;
        }
      } finally {
        if (!cancelled && !menuPromptOpenRef.current) {
          menuCandidatePendingRef.current = false;
          flushPendingShopDetails();
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shops, publicShops, shopDetailsPromptName, activeTab, stashedCandidateSeq]);

  useEffect(() => {
    const onShopDetailsSaved = (e: Event) => {
      const detail = (e as CustomEvent<ShopDetailsSavedDetail>).detail;
      if (!detail) return;
      const stashes = stashedMenuCandidatesRef.current;
      if (stashes.length === 0) return;
      let changed = false;
      const next = stashes.map((stashed) => {
        const rewritten = updateStashedCandidateForSavedShop(stashed, {
          oldName: detail.oldName,
          savedName: detail.savedName,
          shopId: detail.shopId,
          promptName: shopDetailsPromptName,
        });
        if (rewritten !== stashed) changed = true;
        return rewritten;
      });
      if (changed) {
        stashedMenuCandidatesRef.current = next;
        setStashedCandidateSeq((s) => s + 1);
      }
    };
    window.addEventListener(SHOP_DETAILS_SAVED_EVENT, onShopDetailsSaved);
    return () => window.removeEventListener(SHOP_DETAILS_SAVED_EVENT, onShopDetailsSaved);
  }, [shopDetailsPromptName]);

  const buildMenuPromptStore = (): ShopMenuStore => ({
    updatePublicShopItems: async (shopId, items) =>
      safeUpdateDoc(doc(db, 'public_shops', shopId), { items }),
    updatePrivateShopItems: async (s, items) =>
      handleUpdateShop({
        ...(s as ShopContact),
        items: items as ShopContact['items'],
      }),
  });

  const handleMenuPromptApply = async (selectedRows: MenuUpdateRow[]) => {
    if (!menuPrompt || 'global' in menuPrompt) return;
    setIsApplyingMenuUpdate(true);
    setMenuPromptError(null);
    try {
      const contributorName = user
        ? user.email || user.displayName || 'အသုံးပြုသူ'
        : pick('ဧည့်သည်', 'Guest', lang);
      const fresh =
        (await resolveMenuShopById(menuPrompt.shopId, menuPrompt.isPublic, shops, fetchPublicMenuShop)) ??
        (await resolveMenuShop(menuPrompt.shopName, publicShops, shops, fetchPublicMenuShop));
      if (!fresh) {
        setMenuPromptError(
          pick('ဆိုင်ကို ရှာမတွေ့တော့ပါ — ရွှေ့လိုက်ပြီ ဒါမှမဟုတ် ဖျက်လိုက်ပြီ ဖြစ်နိုင်ပါတယ်။', 'Shop not found anymore — it may have been moved or deleted.', lang),
        );
        return;
      }
      const store: ShopMenuStore = buildMenuPromptStore();
      const result = await applyResolvedMenuUpdate(fresh, selectedRows, contributorName, store);
      if (result === 'failed') {
        setMenuPromptError(
          pick('Menu Update မအောင်မြင်ပါ — ထပ်ကြိုးစားပေးပါ', 'Menu update failed — please try again', lang),
        );
        return;
      }
      for (const row of selectedRows) {
        if (!row.isLargeDiff) continue;
        submitShopPriceAlert({
          shopId: fresh.shop.id,
          shopName: fresh.shop.name,
          itemName: row.itemName,
          unit: row.unit,
          oldPrice: row.oldPrice ?? 0,
          newPrice: row.newPrice,
        })
          .then((res) => {
            if (res !== 'submitted') {
              console.warn('[shopMenuUpdate] price alert not submitted for', row.itemName);
            }
          })
          .catch((err) => console.warn('[shopMenuUpdate] price alert failed:', err));
      }
      showToast(
        pick('ဆိုင်ရဲ့ Menu ကို ဈေးနှုန်း အသစ် တင်ပေးပြီးပါပြီ ✓', 'Shop menu updated with the new prices ✓', lang),
      );
      setMenuPrompt(null);
      menuPromptOpenRef.current = false;
      menuCandidatePendingRef.current = false;
      drainMenuQueue();
    } finally {
      setIsApplyingMenuUpdate(false);
    }
  };

  const handleMenuPromptSkip = () => {
    setMenuPrompt(null);
    setMenuPromptError(null);
    menuPromptOpenRef.current = false;
    menuCandidatePendingRef.current = false;
    drainMenuQueue();
  };

  const handleReapplyShopMenu = async (shop: ShopContact | PublicShop, isPublic: boolean) => {
    const resolved =
      (await resolveMenuShopById(shop.id, isPublic, shops, fetchPublicMenuShop)) ??
      (await resolveMenuShop(shop.name, publicShops, shops, fetchPublicMenuShop));
    if (!resolved) {
      showToast(
        pick('ဆိုင်ကို ရှာမတွေ့ပါ — ရွှေ့လိုက်ပြီ ဒါမှမဟုတ် ဖျက်လိုက်ပြီ ဖြစ်နိုင်ပါတယ်။', 'Shop not found — it may have been moved or deleted.', lang),
        'error',
      );
      return;
    }
    const suggestions = getAllItemSuggestions(transactions, categories);
    const shopKey = normalizeShopName(resolved.shop.name);
    const latestByShop = collectLatestItemsByShop(transactions, suggestions, vehicleMaintenance, fuelLogs);
    const shopEntry = latestByShop.get(shopKey);
    const items = shopEntry ? [...shopEntry.latest.values()] : [];
    if (items.length === 0) {
      showToast(
        pick('ဤဆိုင်မှာ ဝယ်ခဲ့သည့် မှတ်တမ်း မရှိသေးပါ။', 'No purchase history for this shop yet.', lang),
        'error',
      );
      return;
    }
    const diff = computeMenuDiff(resolved.shop.items || [], items);
    if (diff.length === 0) {
      showToast(
        pick('ဆိုင်ရဲ့ Menu က ဈေးနှုန်း အသစ်နဲ့ ကိုက်ညီနေပါပြီ ✓', 'This shop menu is already up to date ✓', lang),
      );
      return;
    }
    if (
      !shouldOfferMenuUpdate({
        hasItems: true,
        shopResolved: true,
        isPublic: resolved.isPublic,
        isSignedIn: !!user,
        hasDiff: true,
      })
    ) {
      showToast(
        pick('အများပြင် ဆိုင်ရဲ့ Menu ကို အကောင့်ဝင်ပြီးမှ ပြန် Update လုပ်နိုင်ပါတယ်။', 'Sign in to update a public shop menu.', lang),
        'error',
      );
      return;
    }
    menuCandidatePendingRef.current = true;
    menuCandidateQueueRef.current.push({
      shopName: resolved.shop.name,
      shopId: resolved.shop.id,
      items,
    });
    drainMenuQueue();
  };

  const globalMenuPendingState = useMemo(
    () =>
      deriveGlobalMenuPending({
        transactions,
        suggestions: getAllItemSuggestions(transactions, categories),
        privateShops: shops,
        publicShopNames: publicShops.map((s) => s.name),
        isSignedIn: !!user,
        maintenanceLogs: vehicleMaintenance,
        fuelLogs,
      }),
    [transactions, categories, shops, publicShops, user, vehicleMaintenance, fuelLogs],
  );

  const handleReapplyAllShopMenus = async () => {
    if (globalMenuBuildRef.current) return;
    if (menuPromptOpenRef.current) {
      showToast(
        pick('Menu prompt တစ်ခု ဖွင့်ထားပါတယ် — အဲဒါကို အရင်ပြီးမှ ပြန်နှိပ်ပါ။', 'A menu prompt is already open — finish it first, then try again.', lang),
        'error',
      );
      return;
    }
    globalMenuBuildRef.current = true;
    try {
      const suggestions = getAllItemSuggestions(transactions, categories);
      const latestByShop = collectLatestItemsByShop(transactions, suggestions, vehicleMaintenance, fuelLogs);
      if (latestByShop.size === 0) {
        showToast(
          pick('ဝယ်ခဲ့သည့် မှတ်တမ်း မရှိသေးပါ။', 'No purchase history yet.', lang),
          'error',
        );
        return;
      }
      const entries: { resolved: ResolvedMenuShop; items: TransactionItem[] }[] = [];
      for (const entry of latestByShop.values()) {
        const items = [...entry.latest.values()];
        if (items.length === 0) continue;
        const resolved = await resolveMenuShop(entry.displayName, publicShops, shops, fetchPublicMenuShop);
        if (!resolved) continue;
        entries.push({ resolved, items });
      }
      const built = buildGlobalMenuSections(entries, !!user);
      if (menuPromptOpenRef.current) {
        showToast(
          pick('Menu prompt တစ်ခု ဖွင့်သွားပါပြီ — အဲဒါကို အရင်ပြီးမှ ပြန်နှိပ်ပါ။', 'A menu prompt just opened — finish it first, then try again.', lang),
          'error',
        );
        return;
      }
      if (built.sections.length === 0) {
        if (built.skippedPublicCount > 0 && built.upToDateCount === 0 && built.checkedCount > 0) {
          showToast(
            pick('အများပြင် ဆိုင်တွေရဲ့ Menu ကို အကောင့်ဝင်ပြီးမှ ပြန် Update လုပ်နိုင်ပါတယ်။', 'Sign in to update public shop menus.', lang),
            'error',
          );
        } else {
          showToast(
            pick('ဆိုင်အားလုံးရဲ့ Menu က ဈေးနှုန်း အသစ်နဲ့ ကိုက်ညီနေပါပြီ ✓', 'All shop menus are already up to date ✓', lang),
          );
        }
        return;
      }
      setMenuPromptError(null);
      setMenuPrompt({
        global: true,
        sections: built.sections,
        checkedCount: built.checkedCount,
        upToDateCount: built.upToDateCount,
        skippedPublicCount: built.skippedPublicCount,
      });
      menuPromptOpenRef.current = true;
    } finally {
      globalMenuBuildRef.current = false;
    }
  };

  const handleGlobalMenuPromptApply = async (selected: GlobalMenuApplySelection[]) => {
    if (!menuPrompt || !('global' in menuPrompt)) return;
    const openSections = menuPrompt.sections;
    setIsApplyingMenuUpdate(true);
    setMenuPromptError(null);
    try {
      const contributorName = user
        ? user.email || user.displayName || 'အသုံးပြုသူ'
        : pick('ဧည့်သည်', 'Guest', lang);
      const store: ShopMenuStore = buildMenuPromptStore();
      const failures: string[] = [];
      const appliedIds = new Set<string>();
      for (const section of selected) {
        if (section.rows.length === 0) continue;
        const fresh =
          (await resolveMenuShopById(section.shopId, section.isPublic, shops, fetchPublicMenuShop)) ??
          (await resolveMenuShop(section.shopName, publicShops, shops, fetchPublicMenuShop));
        if (!fresh) {
          failures.push(section.shopName);
          continue;
        }
        const result = await applyResolvedMenuUpdate(fresh, section.rows, contributorName, store);
        if (result !== 'applied') {
          failures.push(section.shopName);
          continue;
        }
        appliedIds.add(section.shopId);
        for (const row of section.rows) {
          if (!row.isLargeDiff) continue;
          submitShopPriceAlert({
            shopId: fresh.shop.id,
            shopName: fresh.shop.name,
            itemName: row.itemName,
            unit: row.unit,
            oldPrice: row.oldPrice ?? 0,
            newPrice: row.newPrice,
          })
            .then((res) => {
              if (res !== 'submitted') {
                console.warn('[shopMenuUpdate] price alert not submitted for', row.itemName);
              }
            })
            .catch((err) => console.warn('[shopMenuUpdate] price alert failed:', err));
        }
      }
      if (appliedIds.size > 0) {
        showToast(
          pickTpl('ဆိုင် {0} ဆိုင်ရဲ့ Menu ကို ဈေးနှုန်း အသစ် တင်ပေးပြီးပါပြီ ✓', 'Updated menus for {0} {1} ✓', lang, appliedIds.size, appliedIds.size === 1 ? 'shop' : 'shops'),
        );
      }
      if (failures.length > 0) {
        setMenuPromptError(
          pickTpl('ဆိုင်တွေကို Update လုပ်မရပါ — {0} — ထပ်ကြိုးစားပေးပါ၊ ဒါမှမဟုတ် မလုပ်တော့ ကို နှိပ်ပါ။', 'Could not update: {0} — please try again, or Skip.', lang, failures.join(', ')),
        );
        const remaining = openSections.filter((s) => !appliedIds.has(s.shopId));
        if (remaining.length > 0 && remaining.length !== openSections.length) {
          setMenuPrompt({
            global: true,
            sections: remaining,
            checkedCount: menuPrompt.checkedCount,
            upToDateCount: menuPrompt.upToDateCount,
            skippedPublicCount: menuPrompt.skippedPublicCount,
          });
        }
        return;
      }
      setMenuPrompt(null);
      menuPromptOpenRef.current = false;
      menuCandidatePendingRef.current = false;
      drainMenuQueue();
    } finally {
      setIsApplyingMenuUpdate(false);
    }
  };

  const handleGlobalMenuPromptSkip = () => {
    setMenuPrompt(null);
    setMenuPromptError(null);
    menuPromptOpenRef.current = false;
    menuCandidatePendingRef.current = false;
    drainMenuQueue();
  };

  return {
    shopDetailReminders,
    shopDetailsPromptName,
    setShopDetailsPromptName,
    menuPrompt,
    menuPromptError,
    isApplyingMenuUpdate,
    detailsPromptOpenRef,
    pendingDetailsNamesRef,
    stashedMenuCandidatesRef,
    menuCandidateQueueRef,
    showStashedMenuWaitToast,
    flushPendingShopDetails,
    handleShopNeedsDetails,
    handleShopMenuUpdateCandidates,
    handleMenuPromptApply,
    handleMenuPromptSkip,
    handleReapplyShopMenu,
    globalMenuPendingState,
    handleReapplyAllShopMenus,
    handleGlobalMenuPromptApply,
    handleGlobalMenuPromptSkip,
  };
}
