import type { CoreLang, Lang, LocaleDefinition } from './types';

/**
 * Single source of truth for supported locales.
 *
 * - Core languages (`my`, `en`) are always bundled and strictly paired via
 *   TypeScript (`src/locales/my.ts` and `src/locales/en.ts`).
 * - To REMOVE/DISABLE a language (e.g. `th` or `zh`): set `enabled: false` or
 *   remove its entry below.
 * - To ADD a new language (e.g. `ja`, `ko`): create `src/locales/packs/<code>.ts`,
 *   add its code to `OptionalLang` in `src/locales/types.ts`, and append its
 *   metadata + `loadPack` entry here.
 */
export const LOCALE_REGISTRY: readonly LocaleDefinition<Lang>[] = [
  {
    code: 'my',
    enabled: true,
    flag: '🇲🇲',
    labelEn: 'Burmese',
    nativeLabel: 'မြန်မာ',
    htmlLang: 'my',
    intlLocale: 'my-MM',
    fallbackCode: 'en',
    isCore: true,
  },
  {
    code: 'en',
    enabled: true,
    flag: '🇬🇧',
    labelEn: 'English',
    nativeLabel: 'English',
    htmlLang: 'en',
    intlLocale: 'en-GB',
    fallbackCode: 'en',
    isCore: true,
  },
  {
    code: 'th',
    enabled: true,
    flag: '🇹🇭',
    labelEn: 'Thai',
    nativeLabel: 'ไทย',
    htmlLang: 'th',
    intlLocale: 'th-TH',
    fallbackCode: 'en',
    isCore: false,
    loadPack: () => import('./packs/th').then((m) => m.loadThPack()),
  },
  {
    code: 'zh',
    enabled: true,
    flag: '🇨🇳',
    labelEn: 'Chinese',
    nativeLabel: '中文',
    htmlLang: 'zh-CN',
    intlLocale: 'zh-CN',
    fallbackCode: 'en',
    isCore: false,
    loadPack: () => import('./packs/zh').then((m) => m.loadZhPack()),
  },
];

export const DEFAULT_CORE_LANG: CoreLang = 'my';
export const FALLBACK_CORE_LANG: CoreLang = 'en';

export function getEnabledLocales(): LocaleDefinition<Lang>[] {
  return LOCALE_REGISTRY.filter((l) => l.enabled);
}

export function getEnabledLocaleCodes(): Lang[] {
  return getEnabledLocales().map((l) => l.code);
}

export function isRegisteredLang(value: unknown): value is Lang {
  if (typeof value !== 'string') return false;
  return LOCALE_REGISTRY.some((l) => l.enabled && l.code === value);
}

export function getLocaleMeta(code: Lang): LocaleDefinition<Lang> {
  return (
    LOCALE_REGISTRY.find((l) => l.code === code) ||
    LOCALE_REGISTRY.find((l) => l.code === DEFAULT_CORE_LANG)!
  );
}

export function getHtmlLang(code: Lang): string {
  return getLocaleMeta(code).htmlLang;
}

export function getLocaleFlagMap(): Record<Lang, string> {
  const map = {} as Record<Lang, string>;
  for (const loc of LOCALE_REGISTRY) {
    map[loc.code] = loc.flag;
  }
  return map;
}
