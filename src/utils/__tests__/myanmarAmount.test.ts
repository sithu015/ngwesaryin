import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

const store = new Map<string, string>();
const storageStub = {
  getItem: (k: string): string | null => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string): void => {
    store.set(k, String(v));
  },
  removeItem: (k: string): void => {
    store.delete(k);
  },
  clear: (): void => {
    store.clear();
  },
};
(globalThis as unknown as { localStorage: unknown }).localStorage = storageStub;

const loadSmartModule = async () => {
  vi.resetModules();
  return import('../myanmarAmount');
};

const loadFormatters = async () => {
  vi.resetModules();
  return import('../formatters');
};

beforeEach(() => {
  store.clear();
});

describe('formatSmartMyanmarAmount — fallback hierarchy (သိန်း > သောင်း > ထောင် > ကျပ်)', () => {
  it('formats >= 100,000 MMK in သိန်း (decimal & split, Myanmar & Latin numerals)', async () => {
    const { formatSmartMyanmarAmount } = await loadSmartModule();

    expect(formatSmartMyanmarAmount(100000, { lang: 'my', subStyle: 'decimal', numerals: 'myanmar' })).toBe('၁ သိန်း');
    expect(formatSmartMyanmarAmount(250000, { lang: 'my', subStyle: 'decimal', numerals: 'myanmar' })).toBe('၂.၅ သိန်း');
    expect(formatSmartMyanmarAmount(1507502, { lang: 'my', subStyle: 'decimal', numerals: 'latin' })).toBe('15.07502 သိန်း');

    expect(formatSmartMyanmarAmount(150000, { lang: 'my', subStyle: 'split', numerals: 'myanmar' })).toBe('၁ သိန်း ၅ သောင်း');
    expect(formatSmartMyanmarAmount(154000, { lang: 'my', subStyle: 'split', numerals: 'myanmar' })).toBe('၁ သိန်း ၅ သောင်း ၄ ထောင်');
    expect(formatSmartMyanmarAmount(105250, { lang: 'my', subStyle: 'split', numerals: 'latin' })).toBe('1 သိန်း 5 ထောင် 250 ကျပ်');
  });

  it('formats 10,000 - 99,999 MMK in သောင်း', async () => {
    const { formatSmartMyanmarAmount } = await loadSmartModule();

    expect(formatSmartMyanmarAmount(10000, { lang: 'my', subStyle: 'decimal', numerals: 'myanmar' })).toBe('၁ သောင်း');
    expect(formatSmartMyanmarAmount(45000, { lang: 'my', subStyle: 'decimal', numerals: 'myanmar' })).toBe('၄.၅ သောင်း');
    expect(formatSmartMyanmarAmount(99999, { lang: 'my', subStyle: 'decimal', numerals: 'latin' })).toBe('9.9999 သောင်း');

    expect(formatSmartMyanmarAmount(45000, { lang: 'my', subStyle: 'split', numerals: 'myanmar' })).toBe('၄ သောင်း ၅ ထောင်');
    expect(formatSmartMyanmarAmount(45200, { lang: 'my', subStyle: 'split', numerals: 'myanmar' })).toBe('၄ သောင်း ၅ ထောင် ၂၀၀ ကျပ်');
    expect(formatSmartMyanmarAmount(40000, { lang: 'my', subStyle: 'split', numerals: 'myanmar' })).toBe('၄ သောင်း');
  });

  it('formats 1,000 - 9,999 MMK in ထောင်', async () => {
    const { formatSmartMyanmarAmount } = await loadSmartModule();

    expect(formatSmartMyanmarAmount(1000, { lang: 'my', subStyle: 'decimal', numerals: 'myanmar' })).toBe('၁ ထောင်');
    expect(formatSmartMyanmarAmount(3500, { lang: 'my', subStyle: 'decimal', numerals: 'myanmar' })).toBe('၃.၅ ထောင်');
    expect(formatSmartMyanmarAmount(9999, { lang: 'my', subStyle: 'decimal', numerals: 'latin' })).toBe('9.999 ထောင်');

    expect(formatSmartMyanmarAmount(3500, { lang: 'my', subStyle: 'split', numerals: 'myanmar' })).toBe('၃ ထောင် ၅၀၀ ကျပ်');
    expect(formatSmartMyanmarAmount(3000, { lang: 'my', subStyle: 'split', numerals: 'myanmar' })).toBe('၃ ထောင်');
  });

  it('formats < 1,000 MMK directly in ကျပ် (and supports optional ရာ for 100..999)', async () => {
    const { formatSmartMyanmarAmount } = await loadSmartModule();

    expect(formatSmartMyanmarAmount(999, { lang: 'my', subStyle: 'decimal', numerals: 'myanmar' })).toBe('၉၉၉ ကျပ်');
    expect(formatSmartMyanmarAmount(500, { lang: 'my', subStyle: 'decimal', numerals: 'myanmar' })).toBe('၅၀၀ ကျပ်');
    expect(formatSmartMyanmarAmount(45, { lang: 'my', subStyle: 'split', numerals: 'latin' })).toBe('45 ကျပ်');

    expect(
      formatSmartMyanmarAmount(500, { lang: 'my', subStyle: 'decimal', numerals: 'myanmar', subThousandUnit: 'hundred' }),
    ).toBe('၅ ရာ');
    expect(
      formatSmartMyanmarAmount(550, { lang: 'my', subStyle: 'decimal', numerals: 'myanmar', subThousandUnit: 'hundred' }),
    ).toBe('၅.၅ ရာ');
    expect(
      formatSmartMyanmarAmount(50, { lang: 'my', subStyle: 'decimal', numerals: 'myanmar', subThousandUnit: 'hundred' }),
    ).toBe('၅၀ ကျပ်');
  });

  it('handles zero, negative expenses, fractional boundary rounding, and non-finite edge cases', async () => {
    const { formatSmartMyanmarAmount } = await loadSmartModule();

    expect(formatSmartMyanmarAmount(0, { lang: 'my', subStyle: 'decimal', numerals: 'myanmar' })).toBe('၀ ကျပ်');
    expect(formatSmartMyanmarAmount(-0, { lang: 'my', subStyle: 'decimal', numerals: 'myanmar' })).toBe('၀ ကျပ်');
    expect(formatSmartMyanmarAmount(-0.4, { lang: 'my', subStyle: 'decimal', numerals: 'myanmar' })).toBe('၀ ကျပ်');
    expect(formatSmartMyanmarAmount(999.6, { lang: 'my', subStyle: 'decimal', numerals: 'myanmar' })).toBe('၁ ထောင်');

    expect(formatSmartMyanmarAmount(-500, { lang: 'my', subStyle: 'decimal', numerals: 'myanmar' })).toBe('-၅၀၀ ကျပ်');
    expect(formatSmartMyanmarAmount(-3500, { lang: 'my', subStyle: 'decimal', numerals: 'myanmar' })).toBe('-၃.၅ ထောင်');
    expect(formatSmartMyanmarAmount(-45000, { lang: 'my', subStyle: 'decimal', numerals: 'myanmar' })).toBe('-၄.၅ သောင်း');
    expect(formatSmartMyanmarAmount(-45000, { lang: 'my', subStyle: 'split', numerals: 'myanmar' })).toBe('-၄ သောင်း ၅ ထောင်');
    expect(formatSmartMyanmarAmount(-250000, { lang: 'my', subStyle: 'decimal', numerals: 'latin' })).toBe('-2.5 သိန်း');

    expect(formatSmartMyanmarAmount(Number.NaN, { lang: 'my' })).toBe('—');
    expect(formatSmartMyanmarAmount(Infinity, { lang: 'my' })).toBe('—');
    expect(formatSmartMyanmarAmount(-Infinity, { lang: 'my' })).toBe('—');
  });

  it('formats cleanly across en, th, and zh locales', async () => {
    const { formatSmartMyanmarAmount } = await loadSmartModule();

    expect(formatSmartMyanmarAmount(250000, { lang: 'en', subStyle: 'decimal', numerals: 'latin' })).toBe('2.5 L');
    expect(formatSmartMyanmarAmount(45000, { lang: 'en', subStyle: 'decimal', numerals: 'latin' })).toBe('45 K');
    expect(formatSmartMyanmarAmount(3500, { lang: 'en', subStyle: 'decimal', numerals: 'latin' })).toBe('3.5 K');
    expect(formatSmartMyanmarAmount(500, { lang: 'en', subStyle: 'decimal', numerals: 'latin' })).toBe('500 MMK');
    expect(formatSmartMyanmarAmount(-45000, { lang: 'en', subStyle: 'split', numerals: 'latin' })).toBe('-45 K');
    expect(formatSmartMyanmarAmount(145000, { lang: 'en', subStyle: 'split', numerals: 'latin' })).toBe('1 L 45 K');

    expect(formatSmartMyanmarAmount(45000, { lang: 'th', subStyle: 'decimal', numerals: 'latin' })).toBe('4.5 หมื่น');
    expect(formatSmartMyanmarAmount(3500, { lang: 'th', subStyle: 'decimal', numerals: 'latin' })).toBe('3.5 พัน');

    expect(formatSmartMyanmarAmount(45000, { lang: 'zh', subStyle: 'decimal', numerals: 'latin' })).toBe('4.5 万');
    expect(formatSmartMyanmarAmount(3500, { lang: 'zh', subStyle: 'decimal', numerals: 'latin' })).toBe('3.5 千');
  });
});

describe('formatLakhs integration & persisted smart unit settings', () => {
  it('switches formatLakhs output dynamically when smartUnitMode & smartNumeralStyle are configured', async () => {
    const f = await loadFormatters();
    expect(f.getSmartUnitMode()).toBe('off');
    expect(f.formatLakhs(45000, 'my')).toBe('0.45 သိန်း');

    f.setSmartUnitMode('decimal');
    f.setSmartNumeralStyle('myanmar');
    expect(f.formatLakhs(45000, 'my')).toBe('၄.၅ သောင်း');
    expect(f.formatLakhs(3500, 'my')).toBe('၃.၅ ထောင်');
    expect(f.formatLakhs(500, 'my')).toBe('၅၀၀ ကျပ်');

    f.setSmartUnitMode('split');
    expect(f.formatLakhs(45000, 'my')).toBe('၄ သောင်း ၅ ထောင်');

    // Persisted across module reload
    const fresh = await loadFormatters();
    expect(fresh.getSmartUnitMode()).toBe('split');
    expect(fresh.getSmartNumeralStyle()).toBe('myanmar');
    expect(fresh.formatLakhs(45000, 'my')).toBe('၄ သောင်း ၅ ထောင်');

    // Full kyat mode still takes precedence over smart compact units
    fresh.setAmountDisplayMode('kyat');
    expect(fresh.formatLakhs(45000, 'my')).toBe('45,000 ကျပ်');
  });

  it('persists smart unit preferences in storage.ts and wires Settings UI in App/AmountDisplaySelector', () => {
    const storageSrc = readFileSync(new URL('../storage.ts', import.meta.url), 'utf8');
    const appSrc = readFileSync(new URL('../../App.tsx', import.meta.url), 'utf8');
    const selectorSrc = readFileSync(
      new URL('../../components/settings/AmountDisplaySelector.tsx', import.meta.url),
      'utf8',
    );
    expect(storageSrc).toContain("'ngwe_smart_units'");
    expect(storageSrc).toContain("'ngwe_smart_numerals'");
    expect(appSrc).toContain("usePersistedState<SmartUnitMode>('ngwe_smart_units', 'off'");
    expect(appSrc).toContain("usePersistedState<SmartNumeralStyle>('ngwe_smart_numerals', 'latin'");
    expect(selectorSrc).toContain('formatSmartMyanmarAmount');
  });
});
