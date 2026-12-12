import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const readComp = (rel: string) =>
  readFileSync(join(__dirname, '..', '..', rel), 'utf8');

describe('Four-pillar Settings architecture & UX separation (phase9)', () => {
  it('provides SettingsView with all 4 categorized tabs', () => {
    const view = readComp('components/SettingsView.tsx');
    expect(view).toContain('id={`settings-tab-${tab.id}`}');
    expect(view).toContain("id: 'general'");
    expect(view).toContain("id: 'customize'");
    expect(view).toContain("id: 'config'");
    expect(view).toContain("id: 'advanced'");
    expect(view).toContain('<GeneralSettingsSection');
    expect(view).toContain('<CustomizationSection');
    expect(view).toContain('<ConfigurationSection');
    expect(view).toContain('<AdvancedSettingsSection');
  });

  it('wires Settings entry cleanly in both DesktopNavRail and Mobile Sidebar', () => {
    const rail = readComp('components/DesktopNavRail.tsx');
    const sidebar = readComp('components/Sidebar.tsx');
    const registry = readComp('data/navigationRegistry.ts');
    const app = readComp('App.tsx');

    expect(rail).toContain('NAVIGATION_REGISTRY');
    expect(sidebar).toContain('NAVIGATION_REGISTRY');
    expect(registry).toContain("id: 'settings', labelKey: 'nav.settings'");
    expect(app).toContain("activeTab === 'settings'");
    expect(app).toContain('<SettingsView');
  });

  it('removes blocking fullscreen firstLaunchPicker takeover and misplaced Clear All Data from Plans tab', () => {
    const app = readComp('App.tsx');
    expect(app).not.toContain('if (firstLaunchPicker)');
    expect(app).not.toContain('isFirstLaunch\n        />');
    expect(app).toContain('<FirstVisitLanguageNotice');
    expect(app).toContain('detectDeviceLocale()');
    expect(app).not.toContain('btn-plans-clear-all-data');
  });

  it('slims AccountModal to identity/account/cloud/security and links to SettingsView', () => {
    const account = readComp('components/AccountModal.tsx');
    expect(account).toContain('id="btn-account-open-settings"');
    expect(account).toContain("t('settings.openFullSettings', lang)");
    expect(account).not.toContain('id="toggle-daily-reminder"');
    expect(account).not.toContain('amountDisplayMode ===');
  });

  it('exposes Lucky Logo, Theme, Privacy, and Vehicles/Shops Power Modules in CustomizationSection for Mobile + Desktop', () => {
    const cust = readComp('components/settings/CustomizationSection.tsx');
    expect(cust).toContain('id={`settings-logo-${opt.id}`}');
    expect(cust).toContain("id: 'pixiu'");
    expect(cust).toContain("id: 'money_bag'");
    expect(cust).toContain("id: 'gold_ingot'");
    expect(cust).toContain('settings-module-vehicles');
    expect(cust).toContain('settings-module-shops');
    expect(cust).toContain('settings-starttab-');
  });

  it('tucks Sync Health, Queue Tracker, Quota Dashboard, Cache Refresh, and Danger Zone into AdvancedSettingsSection', () => {
    const adv = readComp('components/settings/AdvancedSettingsSection.tsx');
    expect(adv).toContain('settings-open-sync-health');
    expect(adv).toContain('settings-open-sync-tracker');
    expect(adv).toContain('settings-open-quota');
    expect(adv).toContain('settings-refresh-cache');
    expect(adv).toContain('settings-reset-ui-prefs');
    expect(adv).toContain('settings-clear-all-data');
  });
});
