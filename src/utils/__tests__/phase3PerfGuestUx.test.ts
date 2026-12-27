import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  CURRENT_APP_VERSION as META_VERSION,
  CURRENT_BUILD_NUMBER as META_BUILD,
  LATEST_VERSION_ENTRY,
} from '../../data/versionMeta';
import {
  CURRENT_APP_VERSION as HIST_VERSION,
  CURRENT_BUILD_NUMBER as HIST_BUILD,
  VERSION_HISTORY,
} from '../../data/versionHistory';
import { readFeedbacksCache } from '../../lib/feedbackService';

const ROOT = new URL('../../../', import.meta.url);
const readSrc = (rel: string) => readFileSync(new URL(rel, ROOT), 'utf8');

describe('Phase 3: Version Metadata Split & Bundle Slimming', () => {
  it('versionMeta and versionHistory share exact single-source-of-truth constants and top entry', () => {
    expect(META_VERSION).toBe(HIST_VERSION);
    expect(META_BUILD).toBe(HIST_BUILD);
    expect(LATEST_VERSION_ENTRY).toBe(VERSION_HISTORY[0]);
  });

  it('App, Sidebar, and AccountModal import lightweight versionMeta instead of 915KB versionHistory', () => {
    for (const file of ['src/App.tsx', 'src/components/Sidebar.tsx', 'src/components/AccountModal.tsx']) {
      const src = readSrc(file);
      expect(src).toContain("from './data/versionMeta'".replace('./data/', file.includes('components') ? '../data/' : './data/'));
      expect(src).not.toContain("data/versionHistory");
    }
  });

  it('VersionHistoryModal is lazy-loaded and only the active tab mounts', () => {
    const appSrc = readSrc('src/App.tsx');
    const modalSrc = readSrc('src/components/VersionHistoryModal.tsx');
    expect(appSrc).toContain("lazyWithRetry(() => import('./components/VersionHistoryModal')");
    expect(modalSrc).toContain("import('../data/versionHistory')");
    expect(appSrc).toContain("activeTab === 'feedback' &&");
    expect(appSrc).toContain("activeTab === 'shops' &&");
    expect(appSrc).toContain("activeTab === 'vehicles' &&");
    expect(appSrc).toContain("activeTab === 'settings' &&");
    expect(appSrc).not.toContain("? '' : 'hidden'");
    expect(appSrc).toContain('visitedTabs.shops');
    expect(appSrc).toContain("lazyWithRetry(() => import('./components/PlansTab')");
    expect(appSrc).toContain("lazyWithRetry(() => import('./components/JournalView')");
  });

  it('Thai and Chinese locale packs load only their own translation table', () => {
    const thPack = readSrc('src/locales/packs/th.ts');
    const zhPack = readSrc('src/locales/packs/zh.ts');
    expect(thPack).toContain("import('../../data/i18nTables.th')");
    expect(zhPack).toContain("import('../../data/i18nTables.zh')");
    expect(thPack).not.toContain("import('../../data/i18nTables')");
    expect(zhPack).not.toContain("import('../../data/i18nTables')");
    const i18nSrc = readSrc('src/utils/i18n.ts');
    const i18nTextSrc = readSrc('src/utils/i18nText.ts');
    expect(i18nSrc).not.toContain("locales/packs/th");
    expect(i18nSrc).not.toContain("locales/packs/zh");
    expect(i18nTextSrc).not.toContain("locales/packs/th");
    expect(i18nTextSrc).not.toContain("locales/packs/zh");
  });
});

describe('Phase 3: Guest Mode Feedbacks Permission Guard', () => {
  it('FeedbackView skips subscribeFeedbacks when signed out and falls back safely to cache', () => {
    const fvSrc = readSrc('src/components/FeedbackView.tsx');
    expect(fvSrc).toContain('if (!user?.uid) {');
    expect(fvSrc).toContain('setFeedbacks(readFeedbacksCache());');
    expect(readFeedbacksCache()).toEqual([]);
  });
});

describe('Phase 3: First-Login Modal Stacking & Myanmar Font Fallback', () => {
  it('does not auto-open VersionHistoryModal when savedVersion is null on brand-new launch', () => {
    const appSrc = readSrc('src/App.tsx');
    expect(appSrc).toContain('} else if (savedVersion) {');
    expect(appSrc).toContain('if (pwaPromptReady || (!user && !isGuestSession)) return;');
  });

  it('includes self-hosted Pyidaungsu and Padauk in body fallback and Tailwind --font-sans', () => {
    const cssSrc = readSrc('src/index.css');
    expect(cssSrc).toContain("--font-sans:");
    expect(cssSrc).toContain("'Pyidaungsu', 'Padauk', sans-serif");
  });

  it('closes auth modal on sign-in and avoids blocking loginWithEmail/Google on Firestore getDoc', () => {
    const appSrc = readSrc('src/App.tsx');
    const authSrc = readSrc('src/context/AuthContext.tsx');
    expect(appSrc).toContain('if (user && isAuthModalOpen) {');
    expect(authSrc).toContain('[phase3.1]');
  });

  it('keeps sw.js release stamp valid and bumped for Phase 3 chunk refresh', () => {
    const swSrc = readSrc('public/sw.js');
    expect(swSrc).toContain('[phase3.1]');
    expect(swSrc).toContain(`const APP_VERSION = '${META_VERSION}';`);
  });
});
