// Language-agnostic phrase, template, and record-field translation helpers.
// Core languages ('my' and 'en') render directly; extensible locale packs
// (e.g. 'th', 'zh', or future locales in `src/locales/registry.ts`) load
// lazily on demand and resolve via `getLoadedLocalePack(lang)`.
import {
  getLoadedLocalePack,
  getLocaleMeta,
  loadLocalePack,
  setLoadedLocalePack,
  subscribeLocalePacksReady,
} from '../locales';
import type { Lang } from './i18n';
import type { DeepPartial, LocaleMessages } from '../locales/types';

type PairMap = ReadonlyMap<string, readonly [string, string]>;
type TemplateMap = ReadonlyMap<string, { readonly th: string; readonly zh: string }>;

const keyOf = (my: string, en: string): string => my + '\u0000' + en;

export function seedLocaleTablesForTest(
  pairs: PairMap,
  templates: TemplateMap,
  messages: { th: DeepPartial<LocaleMessages>; zh: DeepPartial<LocaleMessages> },
): void {
  const thPairs = new Map<string, string>();
  const zhPairs = new Map<string, string>();
  for (const [k, tuple] of pairs.entries()) {
    if (tuple[0]) thPairs.set(k, tuple[0]);
    if (tuple[1]) zhPairs.set(k, tuple[1]);
  }
  const thTemplates = new Map<string, string>();
  const zhTemplates = new Map<string, string>();
  for (const [k, row] of templates.entries()) {
    if (row.th) thTemplates.set(k, row.th);
    if (row.zh) zhTemplates.set(k, row.zh);
  }
  setLoadedLocalePack('th', { code: 'th', messages: messages.th, pairs: thPairs, templates: thTemplates });
  setLoadedLocalePack('zh', { code: 'zh', messages: messages.zh, pairs: zhPairs, templates: zhTemplates });
}

export function subscribeLocaleTablesReady(listener: () => void): () => void {
  return subscribeLocalePacksReady(listener);
}

export async function ensureLocaleTablesLoaded(lang?: Lang): Promise<boolean> {
  return loadLocalePack(lang);
}

function missing(kind: string, my: string, en: string): void {
  if (typeof console !== 'undefined' && typeof import.meta !== 'undefined' && (import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV) {
    console.warn('[i18n84] missing ' + kind + ' entry for pair: ' + JSON.stringify([my, en]));
  }
}

export function pick(my: string, en: string, lang: Lang): string {
  if (lang === 'my') return my;
  if (lang === 'en') return en;
  const pack = getLoadedLocalePack(lang);
  const hit = pack?.pairs.get(keyOf(my, en));
  if (hit) return hit;
  if (pack) missing('pair', my, en);
  const fallback = getLocaleMeta(lang).fallbackCode;
  return fallback === 'my' ? my : en;
}

export function pickTpl(myTpl: string, enTpl: string, lang: Lang, ...args: unknown[]): string {
  let tpl: string;
  if (lang === 'my') tpl = myTpl;
  else if (lang === 'en') tpl = enTpl;
  else {
    const pack = getLoadedLocalePack(lang);
    const hit = pack?.templates.get(keyOf(myTpl, enTpl));
    if (hit) tpl = hit;
    else {
      if (pack) missing('template', myTpl, enTpl);
      const fallback = getLocaleMeta(lang).fallbackCode;
      tpl = fallback === 'my' ? myTpl : enTpl;
    }
  }
  return tpl.replace(/\{(\d+)\}/g, (_m: string, n: string) => {
    const v = args[Number(n)];
    return v === undefined || v === null ? '' : String(v);
  });
}

export type NameFields = {
  name: string;
  nameEn?: string;
  nameTh?: string;
  nameZh?: string;
};

export function nameOf(item: NameFields, lang: Lang): string {
  if (lang === 'my') return item.name;
  if (lang === 'en') return item.nameEn || item.name;
  if (lang === 'th') return item.nameTh || item.nameEn || item.name;
  return item.nameZh || item.nameEn || item.name;
}

export type LabelFields = {
  labelMy: string;
  labelEn: string;
  labelTh?: string;
  labelZh?: string;
};

export function labelOf(item: LabelFields, lang: Lang): string {
  if (lang === 'my') return item.labelMy;
  if (lang === 'en') return item.labelEn;
  if (lang === 'th') return item.labelTh || item.labelEn;
  return item.labelZh || item.labelEn;
}

export type DictFields = {
  my: string;
  en: string;
  th?: string;
  zh?: string;
};

export function textOf(item: DictFields, lang: Lang): string {
  if (lang === 'my') return item.my;
  if (lang === 'en') return item.en;
  if (lang === 'th') return item.th || item.en;
  return item.zh || item.en;
}

export type ChangesFields = {
  changesMy?: string[];
  changesEn?: string[];
  changesTh?: string[];
  changesZh?: string[];
};

export function changesOf(item: ChangesFields, lang: Lang): string[] {
  if (lang === 'my') return item.changesMy ?? [];
  if (lang === 'en') return item.changesEn ?? [];
  if (lang === 'th') {
    if (item.changesTh && item.changesTh.length > 0) return item.changesTh;
    return item.changesEn ?? item.changesMy ?? [];
  }
  if (item.changesZh && item.changesZh.length > 0) return item.changesZh;
  return item.changesEn ?? item.changesMy ?? [];
}
