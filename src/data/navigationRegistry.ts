export type NavigationGroup = 'daily' | 'setup' | 'vehicles' | 'shops';
export interface NavigationItemDefinition {
  id: string;
  labelKey: string;
  group: NavigationGroup;
  count?: 'transactions' | 'wallets' | 'debts' | 'badges' | 'vehicles' | 'shopReminders';
}

/** The canonical application navigation order and module visibility. */
export const NAVIGATION_REGISTRY: readonly NavigationItemDefinition[] = [
  { id: 'dashboard', labelKey: 'nav.home', group: 'daily' },
  { id: 'transactions', labelKey: 'nav.records', group: 'daily', count: 'transactions' },
  { id: 'budget', labelKey: 'nav.budget', group: 'daily' },
  { id: 'reports', labelKey: 'nav.reports', group: 'daily' },
  { id: 'wallets', labelKey: 'nav.wallets', group: 'daily', count: 'wallets' },
  { id: 'debts', labelKey: 'nav.debts', group: 'daily', count: 'debts' },
  { id: 'badges', labelKey: 'nav.badges', group: 'daily', count: 'badges' },
  { id: 'categories', labelKey: 'nav.categories', group: 'setup' },
  { id: 'data_management', labelKey: 'nav.backupAndData', group: 'setup' },
  { id: 'settings', labelKey: 'nav.settings', group: 'setup' },
  { id: 'education', labelKey: 'nav.learn', group: 'setup' },
  { id: 'feedback', labelKey: 'nav.feedback', group: 'setup' },
  { id: 'plans', labelKey: 'nav.plans', group: 'setup' },
  { id: 'vehicles', labelKey: 'nav.vehicles', group: 'vehicles', count: 'vehicles' },
  { id: 'shops', labelKey: 'nav.shops', group: 'shops', count: 'shopReminders' },
  { id: 'compare', labelKey: 'nav.compare', group: 'shops' },
] as const;
