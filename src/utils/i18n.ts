// =============================================================
// i18n facade — backed by modular `src/locales/` registry & packs
// Core bundled languages: Burmese ('my') + English ('en')
// Extensible lazy packs: Thai ('th'), Chinese ('zh'), or any new locale
// registered in `src/locales/registry.ts`.
// =============================================================

import {
  DEFAULT_CORE_LANG,
  detectDeviceLocale,
  enMessages,
  getEnabledLocales,
  getHtmlLang,
  getLocaleFlagMap,
  getLocaleMeta,
  isRegisteredLang,
  myMessages,
  readLangMode,
  translateLocaleKey,
  writeLangMode,
  type Lang,
  type LocaleDetectionResult,
  type LocaleDetectionSource,
} from '../locales';
import { thMessages } from '../locales/packs/th';
import { zhMessages } from '../locales/packs/zh';

export type { Lang, LocaleDetectionResult, LocaleDetectionSource };

export const SUPPORTED_LANGS: { code: Lang; labelEn: string; nativeLabel: string }[] =
  getEnabledLocales().map(({ code, labelEn, nativeLabel }) => ({
    code,
    labelEn,
    nativeLabel,
  }));

export function isLang(v: unknown): v is Lang {
  return isRegisteredLang(v);
}

export const DEFAULT_LANG: Lang = DEFAULT_CORE_LANG;

export {
  detectDeviceLocale,
  getHtmlLang,
  getLocaleFlagMap,
  getLocaleMeta,
  readLangMode,
  writeLangMode,
};

function buildLegacySection<K extends keyof typeof myMessages>(section: K) {
  const out: Record<string, { my: string; en: string; th?: string; zh?: string }> = {};
  const mySec = myMessages[section] as Record<string, string>;
  const enSec = enMessages[section] as Record<string, string>;
  const thSec = (thMessages[section] || {}) as Record<string, string>;
  const zhSec = (zhMessages[section] || {}) as Record<string, string>;
  for (const key of Object.keys(mySec)) {
    out[key] = {
      my: mySec[key],
      en: enSec[key],
      th: thSec[key],
      zh: zhSec[key],
    };
  }
  return out;
}

export const translations = {
  toast: buildLegacySection('toast'),
  loading: buildLegacySection('loading'),
  errors: buildLegacySection('errors'),
} as const;

/**
 * Translate a dot-path key into the current language via modular locale packs.
 * Falls back to English cleanly and supports optional `{0}`..`{n}` interpolation.
 */
export function t(path: string, lang: Lang, ...args: unknown[]): string {
  return translateLocaleKey(path, lang, ...args);
}
