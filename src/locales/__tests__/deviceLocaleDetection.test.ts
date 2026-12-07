import { describe, expect, it } from 'vitest';
import {
  detectDeviceLocale,
  isYangonTimezone,
  matchLocaleByBcp47,
  parseStoredLangRaw,
} from '../registry';

describe('Myanmar-first OS & timezone language detection', () => {
  it('matches BCP-47 tags against registered enabled locales', () => {
    expect(matchLocaleByBcp47('my')).toBe('my');
    expect(matchLocaleByBcp47('my-MM')).toBe('my');
    expect(matchLocaleByBcp47('bur')).toBe('my');
    expect(matchLocaleByBcp47('en-US')).toBe('en');
    expect(matchLocaleByBcp47('en-GB')).toBe('en');
    expect(matchLocaleByBcp47('th-TH')).toBe('th');
    expect(matchLocaleByBcp47('zh-CN')).toBe('zh');
    expect(matchLocaleByBcp47('zh_Hans_SG')).toBe('zh');
    expect(matchLocaleByBcp47('fr-FR')).toBeNull();
    expect(matchLocaleByBcp47('')).toBeNull();
  });

  it('recognizes Myanmar timezones case-insensitively', () => {
    expect(isYangonTimezone('Asia/Yangon')).toBe(true);
    expect(isYangonTimezone('Asia/Rangoon')).toBe(true);
    expect(isYangonTimezone('asia/yangon')).toBe(true);
    expect(isYangonTimezone('America/New_York')).toBe(false);
    expect(isYangonTimezone('Asia/Bangkok')).toBe(false);
  });

  it('parses both JSON-encoded and legacy raw stored language values', () => {
    expect(parseStoredLangRaw('"en"')).toBe('en');
    expect(parseStoredLangRaw('th')).toBe('th');
    expect(parseStoredLangRaw('"zh"')).toBe('zh');
    expect(parseStoredLangRaw('"fr"')).toBeNull();
    expect(parseStoredLangRaw(null)).toBeNull();
  });

  it('prefers manual stored preference above OS detection unless ignoreStored is set', () => {
    const manual = detectDeviceLocale({
      storedRaw: '"en"',
      storedMode: 'manual',
      languages: ['th-TH'],
      timeZone: 'Asia/Bangkok',
    });
    expect(manual.lang).toBe('en');
    expect(manual.source).toBe('stored');

    // Legacy user without ngwe_lang_mode keeps their saved choice
    const legacy = detectDeviceLocale({
      storedRaw: '"zh"',
      storedMode: null,
      languages: ['en-US'],
      timeZone: 'Asia/Yangon',
    });
    expect(legacy.lang).toBe('zh');
    expect(legacy.source).toBe('stored');

    // Resetting to auto ignores stored value and picks OS/timezone
    const resetAuto = detectDeviceLocale({
      storedRaw: '"zh"',
      storedMode: 'manual',
      ignoreStored: true,
      languages: ['en-US'],
      timeZone: 'Asia/Yangon',
    });
    expect(resetAuto.lang).toBe('my');
    expect(resetAuto.source).toBe('timezone-my');
  });

  it('honors URL ?lang= query override cleanly even over manual stored choice', () => {
    const res = detectDeviceLocale({
      storedRaw: '"my"',
      storedMode: 'manual',
      search: '?lang=th',
      languages: ['en-US'],
      timeZone: 'Asia/Yangon',
    });
    expect(res.lang).toBe('th');
    expect(res.source).toBe('url');
  });

  it('uses Myanmar-first timezone rule when device OS is English inside Asia/Yangon', () => {
    const yangonEn = detectDeviceLocale({
      storedRaw: null,
      storedMode: null,
      search: '',
      languages: ['en-US', 'en'],
      timeZone: 'Asia/Yangon',
    });
    expect(yangonEn.lang).toBe('my');
    expect(yangonEn.source).toBe('timezone-my');
    expect(yangonEn.mode).toBe('auto');

    // Outside Myanmar timezone with English-only OS selects English
    const nycEn = detectDeviceLocale({
      storedRaw: null,
      storedMode: null,
      search: '',
      languages: ['en-US'],
      timeZone: 'America/New_York',
    });
    expect(nycEn.lang).toBe('en');
    expect(nycEn.source).toBe('device');

    // English primary + Burmese secondary language picks Burmese anywhere
    const bilingual = detectDeviceLocale({
      storedRaw: null,
      storedMode: null,
      search: '',
      languages: ['en-US', 'my-MM'],
      timeZone: 'Asia/Singapore',
    });
    expect(bilingual.lang).toBe('my');
    expect(bilingual.source).toBe('timezone-my');
  });

  it('selects Thai or Chinese directly from OS languages even inside Asia/Yangon, and falls back to my for unknown locales', () => {
    const thRes = detectDeviceLocale({
      storedRaw: null,
      storedMode: null,
      search: '',
      languages: ['th-TH'],
      timeZone: 'Asia/Yangon',
    });
    expect(thRes.lang).toBe('th');
    expect(thRes.source).toBe('device');

    const zhRes = detectDeviceLocale({
      storedRaw: null,
      storedMode: null,
      search: '',
      languages: ['zh-CN'],
      timeZone: 'Asia/Shanghai',
    });
    expect(zhRes.lang).toBe('zh');
    expect(zhRes.source).toBe('device');

    const fallbackRes = detectDeviceLocale({
      storedRaw: null,
      storedMode: null,
      search: '',
      languages: ['fr-FR'],
      timeZone: 'Europe/Paris',
    });
    expect(fallbackRes.lang).toBe('my');
    expect(fallbackRes.source).toBe('default');
  });
});
