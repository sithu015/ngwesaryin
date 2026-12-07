import { enMessages } from './en';
import { myMessages } from './my';
import { FALLBACK_CORE_LANG, getLocaleMeta } from './registry';
import type { CoreLang, DeepPartial, Lang, LocaleMessages, LocalePackData } from './types';

export * from './types';
export * from './registry';
export { myMessages } from './my';
export { enMessages } from './en';

export const CORE_MESSAGES: Record<CoreLang, LocaleMessages> = {
  my: myMessages,
  en: enMessages,
};

const loadedPacks = new Map<Lang, LocalePackData>();
const loadingPromises = new Map<Lang, Promise<boolean>>();
const readyListeners = new Set<() => void>();

export function subscribeLocalePacksReady(listener: () => void): () => void {
  readyListeners.add(listener);
  return () => {
    readyListeners.delete(listener);
  };
}

function notifyPackReady(): void {
  readyListeners.forEach((cb) => {
    try {
      cb();
    } catch {}
  });
}

export function setLoadedLocalePack(code: Lang, pack: LocalePackData): void {
  loadedPacks.set(code, pack);
}

export function getLoadedLocalePack(code: Lang): LocalePackData | undefined {
  return loadedPacks.get(code);
}

export async function loadLocalePack(lang?: Lang): Promise<boolean> {
  if (!lang || lang === 'my' || lang === 'en') return true;
  if (loadedPacks.has(lang)) return true;

  const existing = loadingPromises.get(lang);
  if (existing) return existing;

  const meta = getLocaleMeta(lang);
  if (!meta.enabled || !meta.loadPack) return true;

  const promise = meta
    .loadPack()
    .then((pack) => {
      loadedPacks.set(lang, pack);
      notifyPackReady();
      return true;
    })
    .catch(() => false);

  loadingPromises.set(lang, promise);
  return promise;
}

function lookupPath(root: unknown, parts: string[]): string | undefined {
  let cur: unknown = root;
  for (const part of parts) {
    if (cur && typeof cur === 'object' && part in (cur as Record<string, unknown>)) {
      cur = (cur as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return typeof cur === 'string' && cur.length > 0 ? cur : undefined;
}

/**
 * Resolves a structured key from core (`my`/`en`) or loaded optional locale packs,
 * falling back to English cleanly and formatting `{0}`..`{n}` arguments when given.
 */
export function translateLocaleKey(path: string, lang: Lang, ...args: unknown[]): string {
  const parts = path.split('.');
  let raw: string | undefined;

  if (lang === 'my' || lang === 'en') {
    raw = lookupPath(CORE_MESSAGES[lang], parts);
  } else {
    const pack = loadedPacks.get(lang);
    raw = lookupPath(pack?.messages as DeepPartial<LocaleMessages> | undefined, parts);
    if (!raw) {
      const fb = getLocaleMeta(lang).fallbackCode || FALLBACK_CORE_LANG;
      raw = lookupPath(CORE_MESSAGES[fb], parts);
    }
  }

  if (!raw) {
    raw = lookupPath(CORE_MESSAGES[FALLBACK_CORE_LANG], parts);
  }
  if (!raw) {
    if (typeof console !== 'undefined') console.warn('[i18n] Missing key: ' + path);
    return path;
  }

  if (args.length === 0) return raw;
  return raw.replace(/\{(\d+)\}/g, (_m: string, n: string) => {
    const v = args[Number(n)];
    return v === undefined || v === null ? '' : String(v);
  });
}
