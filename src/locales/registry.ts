import type { CoreLang, Lang, LocaleDefinition, LocaleDetectionResult } from './types';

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
    bcp47Prefixes: ['my', 'bur'],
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
    bcp47Prefixes: ['en'],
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
    bcp47Prefixes: ['th'],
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
    bcp47Prefixes: ['zh', 'cmn', 'yue', 'wuu'],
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

export const LANG_STORAGE_KEY = 'ngwe_lang';
export const LANG_MODE_STORAGE_KEY = 'ngwe_lang_mode';
export const LANG_PICKER_SEEN_KEY = 'ngwe_lang_picker_seen';

const MYANMAR_TIMEZONES = new Set(['asia/yangon', 'asia/rangoon']);

export function parseStoredLangRaw(raw: string | null | undefined): Lang | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (isRegisteredLang(trimmed)) return trimmed;
  try {
    const parsed = JSON.parse(trimmed);
    if (isRegisteredLang(parsed)) return parsed;
  } catch {
    // ignore malformed JSON
  }
  return null;
}

export function matchLocaleByBcp47(tag: string | null | undefined): Lang | null {
  if (!tag || typeof tag !== 'string') return null;
  const normalized = tag.trim().toLowerCase().replace(/_/g, '-');
  if (!normalized) return null;
  const primary = normalized.split('-')[0];

  for (const loc of getEnabledLocales()) {
    const prefixes = loc.bcp47Prefixes && loc.bcp47Prefixes.length > 0 ? loc.bcp47Prefixes : [loc.code];
    if (prefixes.some((p) => primary === p.toLowerCase() || normalized.startsWith(`${p.toLowerCase()}-`))) {
      return loc.code;
    }
  }
  return null;
}

export function isYangonTimezone(tz: string | null | undefined): boolean {
  if (!tz || typeof tz !== 'string') return false;
  return MYANMAR_TIMEZONES.has(tz.trim().toLowerCase());
}

export function readLangMode(): 'auto' | 'manual' {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(LANG_MODE_STORAGE_KEY);
      if (!raw) return 'auto';
      const parsed = raw.startsWith('"') ? JSON.parse(raw) : raw;
      return parsed === 'manual' ? 'manual' : 'auto';
    }
  } catch {
    // ignore
  }
  return 'auto';
}

export function writeLangMode(mode: 'auto' | 'manual'): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(LANG_MODE_STORAGE_KEY, JSON.stringify(mode));
    }
  } catch {
    // ignore
  }
}

/**
 * Resolves the user's language on first launch & boot without blocking onboarding:
 * 1. Explicit stored manual preference (`ngwe_lang` + `ngwe_lang_mode`)
 * 2. URL query `?lang=<code>` override
 * 3. Device / browser languages (`navigator.languages`, `navigator.language`, `Intl`)
 * 4. Myanmar-first timezone safeguard (`en*` device inside `Asia/Yangon` -> `'my'`)
 * 5. Safe fallback `'my'`
 */
export function detectDeviceLocale(opts?: {
  storedRaw?: string | null;
  storedMode?: 'auto' | 'manual' | null;
  search?: string;
  languages?: readonly string[];
  language?: string;
  timeZone?: string;
  ignoreStored?: boolean;
}): LocaleDetectionResult {
  const modeInput =
    opts?.storedMode !== undefined
      ? opts.storedMode
      : typeof window !== 'undefined' && window.localStorage
      ? (() => {
          try {
            const r = window.localStorage.getItem(LANG_MODE_STORAGE_KEY);
            if (!r) return null;
            const p = r.startsWith('"') ? JSON.parse(r) : r;
            return p === 'manual' ? ('manual' as const) : p === 'auto' ? ('auto' as const) : null;
          } catch {
            return null;
          }
        })()
      : null;

  const rawStored =
    opts?.storedRaw !== undefined
      ? opts.storedRaw
      : typeof window !== 'undefined' && window.localStorage
      ? (() => {
          try {
            return window.localStorage.getItem(LANG_STORAGE_KEY);
          } catch {
            return null;
          }
        })()
      : null;

  // URL ?lang= override takes immediate precedence over stored preference
  const searchStr =
    opts?.search !== undefined
      ? opts.search
      : typeof window !== 'undefined'
      ? window.location.search
      : '';
  if (searchStr) {
    try {
      const qLang = new URLSearchParams(searchStr).get('lang');
      if (isRegisteredLang(qLang)) {
        return { lang: qLang, source: 'url', mode: 'manual', matchedTag: qLang };
      }
    } catch {
      // ignore invalid query string
    }
  }

  // Preserve returning users' stored language (explicit 'manual' OR legacy existing install without mode key)
  if (!opts?.ignoreStored) {
    const storedLang = parseStoredLangRaw(rawStored);
    if (storedLang && modeInput !== 'auto') {
      return { lang: storedLang, source: 'stored', mode: modeInput ?? 'manual' };
    }
  }

  // Inspect OS/browser languages + Intl timezone
  const timeZone =
    opts?.timeZone !== undefined
      ? opts.timeZone
      : (() => {
          try {
            return Intl.DateTimeFormat().resolvedOptions().timeZone || '';
          } catch {
            return '';
          }
        })();

  const candidateTags: string[] = [];
  const hasInjectedNavigator =
    opts?.languages !== undefined || opts?.language !== undefined;
  const navLangs =
    opts?.languages !== undefined
      ? opts.languages
      : !hasInjectedNavigator && typeof navigator !== 'undefined' && Array.isArray(navigator.languages)
      ? navigator.languages
      : [];
  const navSingle =
    opts?.language !== undefined
      ? opts.language
      : !hasInjectedNavigator && typeof navigator !== 'undefined'
      ? navigator.language
      : '';
  for (const t of navLangs) {
    if (typeof t === 'string' && t.trim()) candidateTags.push(t.trim());
  }
  if (typeof navSingle === 'string' && navSingle.trim() && !candidateTags.includes(navSingle.trim())) {
    candidateTags.push(navSingle.trim());
  }
  if (!hasInjectedNavigator && candidateTags.length === 0) {
    try {
      const intlLoc = Intl.DateTimeFormat().resolvedOptions().locale;
      if (intlLoc) candidateTags.push(intlLoc);
    } catch {
      // ignore
    }
  }

  for (const tag of candidateTags) {
    const matched = matchLocaleByBcp47(tag);
    if (!matched) continue;
    if (matched !== 'en') {
      return { lang: matched, source: 'device', mode: 'auto', matchedTag: tag, timeZone };
    }
    // Myanmar-first safeguard for English-OS devices:
    // If Burmese appears in device preferred languages OR device timezone is Asia/Yangon, default to Burmese ('my').
    const hasBurmeseSecondary = candidateTags.some((t) => matchLocaleByBcp47(t) === 'my');
    if (hasBurmeseSecondary || isYangonTimezone(timeZone)) {
      return {
        lang: DEFAULT_CORE_LANG,
        source: 'timezone-my',
        mode: 'auto',
        matchedTag: tag,
        timeZone,
      };
    }
    return { lang: 'en', source: 'device', mode: 'auto', matchedTag: tag, timeZone };
  }

  return { lang: DEFAULT_CORE_LANG, source: 'default', mode: 'auto', timeZone };
}
