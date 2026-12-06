import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { safeGetItem, safeSetItem } from '../utils/storage';

export type ThemeMode = 'light' | 'dark';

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
}

const HIDE_BALANCES_KEY = 'ngwe_hide_balances';
const THEME_MODE_KEY = 'ngwe_ui_mode';
const POWER_MODULES_KEY = 'ngwe_power_modules';
const TUTORIAL_SEEN_KEY = 'ngwe_tutorial_v8_seen';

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
    default:
      return 'overview';
  }
}
