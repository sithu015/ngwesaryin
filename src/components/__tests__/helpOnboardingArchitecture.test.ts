import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { helpTopicForTab } from '../../context/PreferencesContext';

const ROOT = new URL('../../../', import.meta.url);
const readSrc = (rel: string) => readFileSync(new URL(rel, ROOT), 'utf8');

describe('Help, Guide, Tips & Tutorial architecture (Phase 10)', () => {
  it('routes every core tab cleanly to its dedicated contextual help topic including settings', () => {
    expect(helpTopicForTab('dashboard')).toBe('overview');
    expect(helpTopicForTab('transactions')).toBe('records');
    expect(helpTopicForTab('wallets')).toBe('wallets');
    expect(helpTopicForTab('debts')).toBe('debts');
    expect(helpTopicForTab('budget')).toBe('budget');
    expect(helpTopicForTab('reports')).toBe('budget');
    expect(helpTopicForTab('badges')).toBe('badges');
    expect(helpTopicForTab('settings')).toBe('settings');
    expect(helpTopicForTab('vehicles')).toBe('vehicles');
    expect(helpTopicForTab('shops')).toBe('shops');
  });

  it('keeps returning/daily users free from uninvited beginner tutorial popups & onboarding banners', () => {
    const appSrc = readSrc('src/App.tsx');
    expect(appSrc).toContain('if (loading || (!user && !isGuestSession)) return;');
    expect(appSrc).toContain('const hasExistingHistory =');
    expect(appSrc).toContain('transactions.length > 0 || debts.length > 0 || budgets.length > 0;');
    expect(appSrc).toContain('markTutorialSeen();');

    const onboardingSrc = readSrc('src/components/help/FirstStepsOnboardingCard.tsx');
    expect(onboardingSrc).toContain('transactionsCount >= 3');
    expect(onboardingSrc).toContain("isTipDismissed('dashboard_onboarding')");
    expect(onboardingSrc).toContain("dismissTip('dashboard_onboarding')");

    const dashSrc = readSrc('src/components/Dashboard.tsx');
    expect(dashSrc).toContain('<FirstStepsOnboardingCard');
    expect(dashSrc).toContain('transactions.length < 3 &&');
  });

  it('uses dismissible SmartDismissibleTip for inline feature hints and exposes replay in Advanced Settings', () => {
    for (const rel of [
      'src/components/WalletsView.tsx',
      'src/components/BudgetModal.tsx',
      'src/components/CategorySpendingTrendLineChart.tsx',
      'src/components/ItemPriceAnalyticsView.tsx',
    ]) {
      expect(readSrc(rel)).toContain('<SmartDismissibleTip');
    }

    const advSrc = readSrc('src/components/settings/AdvancedSettingsSection.tsx');
    expect(advSrc).toContain('id="settings-replay-tour-tips"');
    expect(advSrc).toContain('resetOnboardingTips()');
    expect(advSrc).toContain('openTutorial()');

    const storageSrc = readSrc('src/utils/storage.ts');
    expect(storageSrc).toContain("'ngwe_dismissed_tips'");
  });

  it('keeps Help, Tutorial, and User Guide factual with zero impossible or stale promises', () => {
    const tutorialSrc = readSrc('src/components/SpotlightTutorialModal.tsx');
    const helpSrc = readSrc('src/components/ContextualHelpSheet.tsx');
    const guideSrc = readSrc('src/components/UserGuideModal.tsx');

    expect(tutorialSrc).not.toContain('အလိုအလျောက် ကာကွယ်ပေးပါမည်');
    expect(tutorialSrc).toContain('၂ မိနစ်');

    expect(helpSrc).toContain("id: 'settings'");
    expect(helpSrc).not.toContain('switching away masks the screen automatically');
    expect(helpSrc).not.toContain('Everything works offline too');

    expect(guideSrc).not.toContain('Works 100% offline');
    expect(guideSrc).not.toContain('AI Studio preview iframe');
    expect(guideSrc).not.toContain('gold coin button');
    expect(guideSrc).toContain('Privacy Curtain');
  });
});
