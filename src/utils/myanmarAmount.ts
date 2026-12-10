import type { Lang } from './i18n';
import { toMyanmarDigits } from './myanmarDigits';

export type SmartUnitSubStyle = 'decimal' | 'split';
export type SmartUnitMode = 'off' | SmartUnitSubStyle;
export type SmartNumeralStyle = 'latin' | 'myanmar';

export interface SmartAmountFormatOptions {
  lang?: Lang;
  /** 'decimal' -> e.g. "၄.၅ သောင်း"; 'split' -> e.g. "၄ သောင်း ၅ ထောင်" */
  subStyle?: SmartUnitSubStyle;
  /** 'myanmar' -> ၀-၉, 'latin' -> 0-9 */
  numerals?: SmartNumeralStyle;
  /** Optional max decimal digits override in decimal mode */
  maxDecimals?: number;
  /** Optional unit for 100..999 MMK in 'my': 'kyat' (default) or 'hundred' ("ရာ") */
  subThousandUnit?: 'kyat' | 'hundred';
}

export const SMART_UNIT_MODE_KEY = 'ngwe_smart_units';
export const SMART_NUMERAL_STYLE_KEY = 'ngwe_smart_numerals';

const isValidSmartUnitMode = (v: unknown): v is SmartUnitMode =>
  v === 'off' || v === 'decimal' || v === 'split';

const isValidSmartNumeralStyle = (v: unknown): v is SmartNumeralStyle =>
  v === 'latin' || v === 'myanmar';

function readStoredPreference<T extends string>(
  key: string,
  validator: (v: unknown) => v is T,
  fallback: T,
): T {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    let parsed: unknown = raw;
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = raw;
    }
    return validator(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function writeStoredPreference(key: string, value: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, value);
    }
  } catch {
    // Storage unavailable (private mode) — in-memory state still applies
  }
}

let __smartUnitMode: SmartUnitMode = readStoredPreference(
  SMART_UNIT_MODE_KEY,
  isValidSmartUnitMode,
  'off',
);
let __smartNumeralStyle: SmartNumeralStyle = readStoredPreference(
  SMART_NUMERAL_STYLE_KEY,
  isValidSmartNumeralStyle,
  'latin',
);

export const getSmartUnitMode = (): SmartUnitMode => __smartUnitMode;

export const setSmartUnitMode = (mode: SmartUnitMode): void => {
  if (!isValidSmartUnitMode(mode)) return;
  __smartUnitMode = mode;
  writeStoredPreference(SMART_UNIT_MODE_KEY, mode);
};

export const resetSmartUnitMode = (): void => {
  __smartUnitMode = 'off';
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(SMART_UNIT_MODE_KEY);
    }
  } catch {
    // ignore
  }
};

export const getSmartNumeralStyle = (): SmartNumeralStyle => __smartNumeralStyle;

export const setSmartNumeralStyle = (style: SmartNumeralStyle): void => {
  if (!isValidSmartNumeralStyle(style)) return;
  __smartNumeralStyle = style;
  writeStoredPreference(SMART_NUMERAL_STYLE_KEY, style);
};

export const resetSmartNumeralStyle = (): void => {
  __smartNumeralStyle = 'latin';
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(SMART_NUMERAL_STYLE_KEY);
    }
  } catch {
    // ignore
  }
};

interface UnitTier {
  threshold: number;
  divisor: number;
  defaultDecimals: number;
  suffix: string;
}

interface LocaleUnitSpec {
  kyatSuffix: string;
  hundredSuffix?: string;
  tiers: readonly UnitTier[];
}

const LOCALE_UNIT_SPECS: Record<Lang, LocaleUnitSpec> = {
  my: {
    kyatSuffix: ' ကျပ်',
    hundredSuffix: ' ရာ',
    tiers: [
      { threshold: 100_000, divisor: 100_000, defaultDecimals: 5, suffix: ' သိန်း' },
      { threshold: 10_000, divisor: 10_000, defaultDecimals: 4, suffix: ' သောင်း' },
      { threshold: 1_000, divisor: 1_000, defaultDecimals: 3, suffix: ' ထောင်' },
    ],
  },
  en: {
    kyatSuffix: ' MMK',
    tiers: [
      { threshold: 100_000, divisor: 100_000, defaultDecimals: 5, suffix: ' L' },
      { threshold: 1_000, divisor: 1_000, defaultDecimals: 3, suffix: ' K' },
    ],
  },
  th: {
    kyatSuffix: ' จ๊าด',
    tiers: [
      { threshold: 100_000, divisor: 100_000, defaultDecimals: 5, suffix: ' แสน' },
      { threshold: 10_000, divisor: 10_000, defaultDecimals: 4, suffix: ' หมื่น' },
      { threshold: 1_000, divisor: 1_000, defaultDecimals: 3, suffix: ' พัน' },
    ],
  },
  zh: {
    kyatSuffix: ' 缅元',
    tiers: [
      { threshold: 10_000, divisor: 10_000, defaultDecimals: 4, suffix: ' 万' },
      { threshold: 1_000, divisor: 1_000, defaultDecimals: 3, suffix: ' 千' },
    ],
  },
};

function applyNumerals(text: string, numerals: SmartNumeralStyle): string {
  return numerals === 'myanmar' ? toMyanmarDigits(text) : text;
}

function formatDecimalTier(
  roundedAbs: number,
  spec: LocaleUnitSpec,
  maxDecimals?: number,
  subThousandUnit: 'kyat' | 'hundred' = 'kyat',
): string {
  for (const tier of spec.tiers) {
    if (roundedAbs >= tier.threshold) {
      const decimals = maxDecimals ?? tier.defaultDecimals;
      const val = Number((roundedAbs / tier.divisor).toFixed(decimals)).toString();
      return `${val}${tier.suffix}`;
    }
  }
  if (subThousandUnit === 'hundred' && spec.hundredSuffix && roundedAbs >= 100) {
    const decimals = maxDecimals ?? 2;
    const val = Number((roundedAbs / 100).toFixed(decimals)).toString();
    return `${val}${spec.hundredSuffix}`;
  }
  return `${roundedAbs}${spec.kyatSuffix}`;
}

function formatSplitTiers(
  roundedAbs: number,
  spec: LocaleUnitSpec,
  subThousandUnit: 'kyat' | 'hundred' = 'kyat',
): string {
  let rem = roundedAbs;
  const parts: string[] = [];

  for (const tier of spec.tiers) {
    if (rem >= tier.divisor) {
      const count = Math.floor(rem / tier.divisor);
      rem %= tier.divisor;
      parts.push(`${count}${tier.suffix}`);
    }
  }

  if (rem > 0) {
    if (subThousandUnit === 'hundred' && spec.hundredSuffix && rem >= 100) {
      const hundreds = Math.floor(rem / 100);
      rem %= 100;
      parts.push(`${hundreds}${spec.hundredSuffix}`);
    }
    if (rem > 0) {
      parts.push(`${rem}${spec.kyatSuffix}`);
    }
  }

  return parts.length > 0 ? parts.join(' ') : `0${spec.kyatSuffix}`;
}

/**
 * Formats an MMK amount using the hierarchical unit fallback:
 *   >= 100,000 -> သိန်း
 *   10,000 - 99,999 -> သောင်း
 *   1,000 - 9,999 -> ထောင်
 *   < 1,000 -> ကျပ် (or optional ရာ for 100..999)
 */
export function formatSmartMyanmarAmount(
  amount: number,
  options: SmartAmountFormatOptions = {},
): string {
  if (!Number.isFinite(amount)) return '—';

  const lang: Lang = options.lang ?? 'my';
  const subStyle: SmartUnitSubStyle = options.subStyle ?? 'decimal';
  const numerals: SmartNumeralStyle = options.numerals ?? (lang === 'my' ? 'myanmar' : 'latin');
  const subThousandUnit = options.subThousandUnit ?? 'kyat';
  const spec = LOCALE_UNIT_SPECS[lang] ?? LOCALE_UNIT_SPECS.my;

  const roundedAbs = Math.round(Math.abs(amount));
  if (roundedAbs === 0) {
    return applyNumerals(`0${spec.kyatSuffix}`, numerals);
  }

  const sign = amount < 0 ? '-' : '';
  const body =
    subStyle === 'split'
      ? formatSplitTiers(roundedAbs, spec, subThousandUnit)
      : formatDecimalTier(roundedAbs, spec, options.maxDecimals, subThousandUnit);

  return applyNumerals(`${sign}${body}`, numerals);
}
