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
  loadPack?: () => Promise<LocalePackData>;
}
