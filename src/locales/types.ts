/**
 * Core localization type contracts.
 * `my` (Burmese) and `en` (English) are bundled core languages typed strictly
 * against `LocaleMessages` so neither language can ever drift or miss a key.
 * Optional/extensible languages (such as `th`, `zh`, or future `ja`/`ko`)
 * live under `src/locales/packs/<code >.ts` and register in `registry.ts`.
 */

export type CoreLang = 'my' | 'en';
export type OptionalLang = 'th' | 'zh';
export type Lang = CoreLang | OptionalLang;

export type LocaleDetectionSource = 'stored' | 'url' | 'device' | 'timezone-my' | 'default';

export interface LocaleDetectionResult {
  lang: Lang;
  source: LocaleDetectionSource;
  mode: 'auto' | 'manual';
  matchedTag?: string;
  timeZone?: string;
}

export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends Record<string, unknown> ? DeepPartial<T[K]> : T[K];
};

export interface LocaleMessages {
  toast: {
    allDataCleared: string;
    backupSaved: string;
    backupRestored: string;
    deleteCancelled: string;
    guestMode: string;
    freePlanActive: string;
    pinSet: string;
  };
  loading: {
    appStarting: string;
    component: string;
  };
  errors: {
    fileRead: string;
  };
  common: {
    close: string;
    cancel: string;
    save: string;
    upgrade: string;
    install: string;
    guest: string;
    lock: string;
    lockedBadge: string;
    online: string;
    offline: string;
    version: string;
    languageTitle: string;
    chooseLanguageHint: string;
    languageLabel: string;
    closeMenu: string;
    accountSettings: string;
    retry: string;
    refresh: string;
  };
  nav: {
    dailyEssentials: string;
    extraModules: string;
    setupAndMore: string;
    customize: string;
    home: string;
    records: string;
    budget: string;
    reports: string;
    wallets: string;
    debts: string;
    badges: string;
    categories: string;
    backupAndData: string;
    learn: string;
    feedback: string;
    plans: string;
    vehicles: string;
    shops: string;
    compare: string;
    newRecord: string;
    help: string;
    tour: string;
    settings: string;
  };
  settings: {
    pageTitle: string;
    pageSubtitle: string;
    resetToAuto: string;
    detectedAutoBadge: string;
    manualOverrideBadge: string;
    firstVisitNotice: string;
    firstVisitSwitch: string;
    firstVisitOk: string;
    openFullSettings: string;
    openFullSettingsDesc: string;
    tabs: {
      general: string;
      customize: string;
      config: string;
      advanced: string;
    };
    general: {
      title: string;
      languageTitle: string;
      languageDescAuto: string;
      languageDescManual: string;
      useDeviceLanguage: string;
      notificationsTitle: string;
      notificationsDesc: string;
      securityTitle: string;
      securityDesc: string;
      pinActive: string;
      pinInactive: string;
      manageAccountSecurity: string;
    };
    customize: {
      title: string;
      themeTitle: string;
      themeDesc: string;
      themeLightDesc: string;
      themeDarkDesc: string;
      privacyTitle: string;
      privacyDesc: string;
      logoTitle: string;
      logoDesc: string;
      logoMoneyBag: string;
      logoMoneyBagDesc: string;
      logoGoldIngot: string;
      logoGoldIngotDesc: string;
      logoPixiu: string;
      logoPixiuDesc: string;
      modulesTitle: string;
      modulesDesc: string;
      vehiclesModule: string;
      vehiclesModuleDesc: string;
      shopsModule: string;
      shopsModuleDesc: string;
      workflowTitle: string;
      startupScreenLabel: string;
      startupScreenDesc: string;
      quickEntryTypeLabel: string;
    };
    config: {
      title: string;
      amountFormatTitle: string;
      amountFormatDesc: string;
      dailyLimitTitle: string;
      dailyLimitDesc: string;
      dailyLimitSaved: string;
      dailyLimitInvalid: string;
      setupShortcutsTitle: string;
      setupShortcutsDesc: string;
      manageWallets: string;
      manageWalletsDesc: string;
      manageCategories: string;
      manageCategoriesDesc: string;
      manageBudgets: string;
      manageBudgetsDesc: string;
    };
    advanced: {
      title: string;
      diagnosticsTitle: string;
      diagnosticsDesc: string;
      syncHealth: string;
      syncHealthDesc: string;
      syncQueue: string;
      syncQueueDesc: string;
      quotaDashboard: string;
      quotaDashboardDesc: string;
      dataBackupTitle: string;
      dataBackupDesc: string;
      openBackupView: string;
      cacheTitle: string;
      cacheDesc: string;
      refreshUiCache: string;
      infoLegalTitle: string;
      resetPreferences: string;
      resetPreferencesDesc: string;
      resetPreferencesDone: string;
    };
  };
  privacy: {
    hideAll: string;
    showAll: string;
    hideShort: string;
    hiddenShort: string;
    shieldActive: string;
  };
  theme: {
    dark: string;
    light: string;
    switchToDark: string;
    switchToLight: string;
  };
  quickEntry: {
    moreDetailsExpense: string;
    moreDetailsIncome: string;
    shoppingList: string;
  };
  feedback: {
    appReview: string;
    featureRequest: string;
    bugReport: string;
    general: string;
  };
  account: {
    localBackupTitle: string;
    exportToFile: string;
    importFromFile: string;
    adminCenter: string;
    signInOrUpgrade: string;
    languageSection: string;
  };
  sync: {
    queueAndFailed: string;
    trackerTitle: string;
    push: string;
    pull: string;
    retryAndVerify: string;
    quotaDashboardTitle: string;
    conflictResolution: string;
  };
  wallet: {
    rateLive: string;
    rateCached: string;
    rateDefault: string;
  };
}

export interface LocaleCalendar {
  monthsFull: readonly string[];
  monthsShort: readonly string[];
  monthsShortAlt?: readonly string[];
  weekdaysFull: readonly string[];
  weekdaysMedium?: readonly string[];
  weekdaysShort: readonly string[];
  weekdaysShortAlt?: readonly string[];
  scopeLabels: Readonly<Record<string, string>>;
}

export interface LocalePackData {
  code: string;
  messages?: DeepPartial<LocaleMessages>;
  pairs: ReadonlyMap<string, string>;
  templates: ReadonlyMap<string, string>;
}

export interface LocaleDefinition<Code extends string = Lang> {
  code: Code;
  enabled: boolean;
  flag: string;
  labelEn: string;
  nativeLabel: string;
  htmlLang: string;
  intlLocale: string;
  fallbackCode?: CoreLang;
  isCore?: boolean;
  bcp47Prefixes?: readonly string[];
  loadPack?: () => Promise<LocalePackData>;
}
