import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { safeGetItem, safeSetItem } from '../utils/storage';

export type ThemeMode = 'light' | 'dark';
export type DefaultStartTab = 'dashboard' | 'transactions' | 'reports';
export type QuickEntryDefaultType = 'expense' | 'income';

export interface PowerModulesConfig {
  vehicles: boolean;
  shops: boolean;
}

export type HelpTopicId =
  | 'overview'
  | 'quick_entry'
  | 'records'
  | 'debts'
  | 'wallets'
  | 'budget'
  | 'badges'
  | 'settings'
  | 'security'
  | 'vehicles'
  | 'shops';

interface PreferencesContextValue {
  hideBalances: boolean;
  setHideBalances: (hidden: boolean) => void;
  toggleHideBalances: () => void;
  themeMode: ThemeMode;
  setThemeMode: (mode: ThemeMode) => void;
  toggleThemeMode: () => void;
  powerModules: PowerModulesConfig;
  togglePowerModule: (key: keyof PowerModulesConfig) => void;
  setPowerModule: (key: keyof PowerModulesConfig, enabled: boolean) => void;
  syncPowerModulesFromExistingData: (counts: {
    vehicles: number;
    fuelLogs: number;
    shops: number;
  }) => void;
  helpOpen: boolean;
  helpTopic: HelpTopicId;
  setActiveTopicHint: (tab: string) => void;
  openHelp: (topic?: HelpTopicId) => void;
  closeHelp: () => void;
  tutorialOpen: boolean;
  hasSeenTutorial: boolean;
  openTutorial: () => void;
  closeTutorial: (markSeen?: boolean) => void;
  markTutorialSeen: () => void;
  dismissedTips: string[];
  isTipDismissed: (tipId: string) => boolean;
  dismissTip: (tipId: string) => void;
  resetOnboardingTips: () => void;
  defaultStartTab: DefaultStartTab;
  setDefaultStartTab: (tab: DefaultStartTab) => void;
  defaultQuickEntryType: QuickEntryDefaultType;
  setDefaultQuickEntryType: (t: QuickEntryDefaultType) => void;
  resetUiPreferences: () => void;
}

const HIDE_BALANCES_KEY = 'ngwe_hide_balances';
const THEME_MODE_KEY = 'ngwe_ui_mode';
const POWER_MODULES_KEY = 'ngwe_power_modules';
const TUTORIAL_SEEN_KEY = 'ngwe_tutorial_v8_seen';
const DISMISSED_TIPS_KEY = 'ngwe_dismissed_tips';
const DEFAULT_TAB_KEY = 'ngwe_default_tab';
const QUICK_ENTRY_DEFAULT_KEY = 'ngwe_quick_entry_default';

function readDefaultStartTab(): DefaultStartTab {
  try {
    const raw = safeGetItem(DEFAULT_TAB_KEY);
    if (!raw) return 'dashboard';
    const parsed = raw.startsWith('"') ? JSON.parse(raw) : raw;
    return parsed === 'transactions' || parsed === 'reports' ? parsed : 'dashboard';
  } catch {
    return 'dashboard';
  }
}

function readQuickEntryDefault(): QuickEntryDefaultType {
  try {
    const raw = safeGetItem(QUICK_ENTRY_DEFAULT_KEY);
    if (!raw) return 'expense';
    const parsed = raw.startsWith('"') ? JSON.parse(raw) : raw;
    return parsed === 'income' ? 'income' : 'expense';
  } catch {
    return 'expense';
  }
}

const DEFAULT_POWER_MODULES: PowerModulesConfig = {
  vehicles: false,
  shops: false,
};

function readBoolStorage(key: string, fallback: boolean): boolean {
  try {
    const raw = safeGetItem(key);
    if (raw === null) return fallback;
    return JSON.parse(raw) === true;
  } catch {
    return fallback;
  }
}

function readDismissedTips(): string[] {
  try {
    const raw = safeGetItem(DISMISSED_TIPS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function readThemeMode(): ThemeMode {
  try {
    const raw = safeGetItem(THEME_MODE_KEY);
    if (!raw) return 'light';
    const parsed = JSON.parse(raw);
    return parsed === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

function readPowerModules(): PowerModulesConfig {
  try {
    const raw = safeGetItem(POWER_MODULES_KEY);
    if (!raw) return DEFAULT_POWER_MODULES;
    const parsed = JSON.parse(raw);
    return {
      vehicles: Boolean(parsed?.vehicles),
      shops: Boolean(parsed?.shops),
    };
  } catch {
    return DEFAULT_POWER_MODULES;
  }
}

const PreferencesContext = createContext<PreferencesContextValue>({
  hideBalances: false,
  setHideBalances: () => {},
  toggleHideBalances: () => {},
  themeMode: 'light',
  setThemeMode: () => {},
  toggleThemeMode: () => {},
  powerModules: DEFAULT_POWER_MODULES,
  togglePowerModule: () => {},
  setPowerModule: () => {},
  syncPowerModulesFromExistingData: () => {},
  helpOpen: false,
  helpTopic: 'overview',
  setActiveTopicHint: () => {},
  openHelp: () => {},
  closeHelp: () => {},
  tutorialOpen: false,
  hasSeenTutorial: false,
  openTutorial: () => {},
  closeTutorial: () => {},
  markTutorialSeen: () => {},
  dismissedTips: [],
  isTipDismissed: () => false,
  dismissTip: () => {},
  resetOnboardingTips: () => {},
  defaultStartTab: 'dashboard',
  setDefaultStartTab: () => {},
  defaultQuickEntryType: 'expense',
  setDefaultQuickEntryType: () => {},
  resetUiPreferences: () => {},
});

export const PreferencesProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [hideBalances, setHideBalancesState] = useState<boolean>(() =>
    readBoolStorage(HIDE_BALANCES_KEY, false)
  );
  const [themeMode, setThemeModeState] = useState<ThemeMode>(readThemeMode);
  const [powerModules, setPowerModules] = useState<PowerModulesConfig>(readPowerModules);
  const [helpOpen, setHelpOpen] = useState(false);
  const [helpTopic, setHelpTopic] = useState<HelpTopicId>('overview');
  const [activeTabTopic, setActiveTabTopic] = useState<HelpTopicId>('overview');
  const [hasSeenTutorial, setHasSeenTutorial] = useState<boolean>(() =>
    readBoolStorage(TUTORIAL_SEEN_KEY, false)
  );
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const [dismissedTips, setDismissedTips] = useState<string[]>(readDismissedTips);
  const [defaultStartTab, setDefaultStartTabState] = useState<DefaultStartTab>(readDefaultStartTab);
  const [defaultQuickEntryType, setDefaultQuickEntryTypeState] =
    useState<QuickEntryDefaultType>(readQuickEntryDefault);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      if (themeMode === 'dark') {
        document.documentElement.setAttribute('data-theme', 'dark');
      } else {
        document.documentElement.removeAttribute('data-theme');
      }
    }
  }, [themeMode]);

  const setHideBalances = useCallback((hidden: boolean) => {
    setHideBalancesState(hidden);
    safeSetItem(HIDE_BALANCES_KEY, JSON.stringify(hidden));
  }, []);

  const toggleHideBalances = useCallback(() => {
    setHideBalancesState((prev) => {
      const next = !prev;
      safeSetItem(HIDE_BALANCES_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const setThemeMode = useCallback((mode: ThemeMode) => {
    setThemeModeState(mode);
    safeSetItem(THEME_MODE_KEY, JSON.stringify(mode));
  }, []);

  const toggleThemeMode = useCallback(() => {
    setThemeModeState((prev) => {
      const next: ThemeMode = prev === 'light' ? 'dark' : 'light';
      safeSetItem(THEME_MODE_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const setPowerModule = useCallback((key: keyof PowerModulesConfig, enabled: boolean) => {
    setPowerModules((prev) => {
      if (prev[key] === enabled) return prev;
      const next = { ...prev, [key]: enabled };
      safeSetItem(POWER_MODULES_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const togglePowerModule = useCallback((key: keyof PowerModulesConfig) => {
    setPowerModules((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      safeSetItem(POWER_MODULES_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  // Automatically enable optional vertical modules for returning power users who already own records in them
  const syncPowerModulesFromExistingData = useCallback(
    (counts: { vehicles: number; fuelLogs: number; shops: number }) => {
      try {
        if (safeGetItem(POWER_MODULES_KEY) !== null) return;
      } catch {}
      const shouldVehicles = counts.vehicles > 0 || counts.fuelLogs > 0;
      const shouldShops = counts.shops > 0;
      if (shouldVehicles || shouldShops) {
        const next: PowerModulesConfig = {
          vehicles: shouldVehicles,
          shops: shouldShops,
        };
        setPowerModules(next);
        safeSetItem(POWER_MODULES_KEY, JSON.stringify(next));
      }
    },
    []
  );

  const setActiveTopicHint = useCallback((tab: string) => {
    setActiveTabTopic(helpTopicForTab(tab));
  }, []);

  const openHelp = useCallback((topic?: HelpTopicId) => {
    setHelpTopic(topic ?? activeTabTopic);
    setHelpOpen(true);
  }, [activeTabTopic]);

  const closeHelp = useCallback(() => {
    setHelpOpen(false);
  }, []);

  const openTutorial = useCallback(() => {
    setTutorialOpen(true);
  }, []);

  const closeTutorial = useCallback((markSeen = true) => {
    setTutorialOpen(false);
    if (markSeen) {
      setHasSeenTutorial(true);
      safeSetItem(TUTORIAL_SEEN_KEY, 'true');
    }
  }, []);

  const markTutorialSeen = useCallback(() => {
    setHasSeenTutorial(true);
    safeSetItem(TUTORIAL_SEEN_KEY, 'true');
  }, []);

  const isTipDismissed = useCallback(
    (tipId: string) => dismissedTips.includes(tipId),
    [dismissedTips]
  );

  const dismissTip = useCallback((tipId: string) => {
    setDismissedTips((prev) => {
      if (prev.includes(tipId)) return prev;
      const next = [...prev, tipId];
      safeSetItem(DISMISSED_TIPS_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const resetOnboardingTips = useCallback(() => {
    setDismissedTips([]);
    safeSetItem(DISMISSED_TIPS_KEY, JSON.stringify([]));
  }, []);

  const setDefaultStartTab = useCallback((tab: DefaultStartTab) => {
    setDefaultStartTabState(tab);
    safeSetItem(DEFAULT_TAB_KEY, JSON.stringify(tab));
  }, []);

  const setDefaultQuickEntryType = useCallback((nextType: QuickEntryDefaultType) => {
    setDefaultQuickEntryTypeState(nextType);
    safeSetItem(QUICK_ENTRY_DEFAULT_KEY, JSON.stringify(nextType));
  }, []);

  const resetUiPreferences = useCallback(() => {
    setThemeModeState('light');
    safeSetItem(THEME_MODE_KEY, JSON.stringify('light'));
    setHideBalancesState(false);
    safeSetItem(HIDE_BALANCES_KEY, JSON.stringify(false));
    setPowerModules(DEFAULT_POWER_MODULES);
    safeSetItem(POWER_MODULES_KEY, JSON.stringify(DEFAULT_POWER_MODULES));
    setDefaultStartTabState('dashboard');
    safeSetItem(DEFAULT_TAB_KEY, JSON.stringify('dashboard'));
    setDefaultQuickEntryTypeState('expense');
    safeSetItem(QUICK_ENTRY_DEFAULT_KEY, JSON.stringify('expense'));
  }, []);

  return (
    <PreferencesContext.Provider
      value={{
        hideBalances,
        setHideBalances,
        toggleHideBalances,
        themeMode,
        setThemeMode,
        toggleThemeMode,
        powerModules,
        togglePowerModule,
        setPowerModule,
        syncPowerModulesFromExistingData,
        helpOpen,
        helpTopic,
        setActiveTopicHint,
        openHelp,
        closeHelp,
        tutorialOpen,
        hasSeenTutorial,
        openTutorial,
        closeTutorial,
        markTutorialSeen,
        dismissedTips,
        isTipDismissed,
        dismissTip,
        resetOnboardingTips,
        defaultStartTab,
        setDefaultStartTab,
        defaultQuickEntryType,
        setDefaultQuickEntryType,
        resetUiPreferences,
      }}
    >
      {children}
    </PreferencesContext.Provider>
  );
};

export function usePreferences(): PreferencesContextValue {
  return useContext(PreferencesContext);
}

export function helpTopicForTab(activeTab: string): HelpTopicId {
  switch (activeTab) {
    case 'transactions':
      return 'records';
    case 'debts':
      return 'debts';
    case 'wallets':
      return 'wallets';
    case 'budget':
    case 'budgets':
    case 'reports':
    case 'analytics':
    case 'compare':
      return 'budget';
    case 'vehicles':
      return 'vehicles';
    case 'shops':
      return 'shops';
    case 'badges':
      return 'badges';
    case 'settings':
      return 'settings';
    default:
      return 'overview';
  }
}
