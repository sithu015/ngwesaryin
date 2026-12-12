import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  LOCALE_REGISTRY,
  CORE_MESSAGES,
  myMessages,
  enMessages,
  loadLocalePack,
  getLoadedLocalePack,
  getEnabledLocales,
  getEnabledLocaleCodes,
  isRegisteredLang,
  getHtmlLang,
  getLocaleFlagMap,
  translateLocaleKey,
} from '../index';
import { SUPPORTED_LANGS, isLang, t, type Lang } from '../../utils/i18n';
import { pick, ensureLocaleTablesLoaded } from '../../utils/i18nText';
import {
  getMonthNames,
  getMonthShortNames,
  getMonthShortNamesAlt,
  getWeekdayNames,
  getWeekdayShortNames,
  getScopeLabels,
} from '../../utils/monthLabels';

function flattenLeaves(obj: Record<string, unknown>, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      Object.assign(out, flattenLeaves(v as Record<string, unknown>, key));
    } else {
      out[key] = String(v ?? '');
    }
  }
  return out;
}

describe('modular localization architecture & my/en parity', () => {
  it('enforces 100% key parity and non-empty strings between myMessages and enMessages', () => {
    const myFlat = flattenLeaves(myMessages as unknown as Record<string, unknown>);
    const enFlat = flattenLeaves(enMessages as unknown as Record<string, unknown>);

    expect(Object.keys(myFlat).sort()).toEqual(Object.keys(enFlat).sort());
    expect(CORE_MESSAGES.my).toBe(myMessages);
    expect(CORE_MESSAGES.en).toBe(enMessages);

    const burmeseCharRx = /[\u1000-\u109F]/;
    for (const [key, myVal] of Object.entries(myFlat)) {
      const enVal = enFlat[key];
      expect(myVal.trim().length, `empty my value for ${key}`).toBeGreaterThan(0);
      expect(enVal.trim().length, `empty en value for ${key}`).toBeGreaterThan(0);
      expect(myVal, `my value for ${key} must contain Burmese copy`).toMatch(burmeseCharRx);
      expect(myVal, `my/en unexpectedly identical for ${key}`).not.toBe(enVal);
    }
  });

  it('registers extensible locales in a single source of truth', () => {
    const codes = LOCALE_REGISTRY.map((l) => l.code);
    expect(new Set(codes).size).toBe(codes.length);
    expect(codes).toContain('my');
    expect(codes).toContain('en');

    const myMeta = LOCALE_REGISTRY.find((l) => l.code === 'my');
    const enMeta = LOCALE_REGISTRY.find((l) => l.code === 'en');
    expect(myMeta?.isCore).toBe(true);
    expect(myMeta?.enabled).toBe(true);
    expect(enMeta?.isCore).toBe(true);
    expect(enMeta?.enabled).toBe(true);

    expect(SUPPORTED_LANGS.map((l) => l.code)).toEqual(getEnabledLocaleCodes());
    expect(getEnabledLocales().every((l) => l.enabled)).toBe(true);

    expect(isRegisteredLang('my')).toBe(true);
    expect(isRegisteredLang('en')).toBe(true);
    expect(isLang('th')).toBe(true);
    expect(isLang('zh')).toBe(true);
    expect(isLang('fr')).toBe(false);
    expect(isLang('')).toBe(false);
    expect(isLang(null)).toBe(false);

    expect(getHtmlLang('my')).toBe('my');
    expect(getHtmlLang('en')).toBe('en');
    expect(getHtmlLang('zh')).toBe('zh-CN');
    expect(getHtmlLang('unknown' as Lang)).toBe('my');

    const flags = getLocaleFlagMap();
    for (const entry of LOCALE_REGISTRY) {
      expect(flags[entry.code]).toBe(entry.flag);
    }
  });

  it('lazy-loads optional locale packs (th/zh) and resolves both structured keys and pairs', async () => {
    await expect(loadLocalePack('th')).resolves.toBe(true);
    await expect(loadLocalePack('zh')).resolves.toBe(true);
    await expect(ensureLocaleTablesLoaded('th')).resolves.toBe(true);

    const thPack = getLoadedLocalePack('th');
    const zhPack = getLoadedLocalePack('zh');
    expect(thPack?.code).toBe('th');
    expect(zhPack?.code).toBe('zh');
    expect((thPack?.pairs.size ?? 0)).toBeGreaterThan(100);
    expect((zhPack?.pairs.size ?? 0)).toBeGreaterThan(100);

    expect(t('nav.reports', 'my')).toBe(myMessages.nav.reports);
    expect(t('nav.reports', 'en')).toBe(enMessages.nav.reports);
    expect(t('nav.reports', 'th')).toBe('รายงาน');
    expect(t('nav.reports', 'zh')).toBe('报告');

    expect(pick('ပိတ်မည်', 'Close', 'th')).toBe('ปิด');
    expect(pick('ပိတ်မည်', 'Close', 'zh')).toBe('关闭');
  });

  it('falls back cleanly to English when an unknown locale or key is requested', () => {
    const unknown = 'ja' as Lang;
    expect(translateLocaleKey('common.upgrade', unknown)).toBe(enMessages.common.upgrade);
    expect(pick('စမ်းသပ်', 'Test fallback', unknown)).toBe('Test fallback');

    expect(getMonthNames(unknown)).toEqual(getMonthNames('en'));
    expect(getMonthShortNames(unknown)).toEqual(getMonthShortNames('en'));
    expect(getMonthShortNamesAlt(unknown)).toEqual(getMonthShortNamesAlt('en'));
    expect(getWeekdayNames(unknown)).toEqual(getWeekdayNames('en'));
    expect(getWeekdayShortNames(unknown)).toEqual(getWeekdayShortNames('en'));
    expect(getScopeLabels(unknown)).toEqual(getScopeLabels('en'));
  });

  it('wires language switching and harmonized t() keys in DesktopNavRail, Sidebar, and AccountModal (while keeping Navbar free of onToggleLang)', () => {
    const root = join(__dirname, '..', '..');
    const railSrc = readFileSync(join(root, 'components', 'DesktopNavRail.tsx'), 'utf8');
    const sidebarSrc = readFileSync(join(root, 'components', 'Sidebar.tsx'), 'utf8');
    const navRegistrySrc = readFileSync(join(root, 'data', 'navigationRegistry.ts'), 'utf8');
    const accountSrc = readFileSync(join(root, 'components', 'AccountModal.tsx'), 'utf8');
    const navbarSrc = readFileSync(join(root, 'components', 'Navbar.tsx'), 'utf8');

    expect(railSrc).toContain('id="rail-lang-btn"');
    expect(railSrc).toContain('onToggleLang');
    expect(railSrc).toContain('NAVIGATION_REGISTRY');
    expect(railSrc).toContain('t(item.labelKey, lang)');
    expect(navRegistrySrc).toContain("id: 'dashboard', labelKey: 'nav.home'");
    expect(railSrc).toContain("t('privacy.");

    expect(sidebarSrc).toContain('NAVIGATION_REGISTRY');
    expect(navRegistrySrc).toContain("id: 'reports', labelKey: 'nav.reports'");
    expect(sidebarSrc).toContain("t('common.accountSettings'");
    expect(sidebarSrc).toContain("t('common.closeMenu'");

    expect(accountSrc).toContain('id="btn-account-language"');
    expect(accountSrc).toContain('onToggleLang');
    expect(accountSrc).toContain("t('account.languageSection'");
    expect(accountSrc).toContain("t('common.upgrade'");

    expect(navbarSrc).not.toContain('onToggleLang');
  });
});
