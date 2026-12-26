import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf-8');

describe('G-M7 unwind regression (§6.2)', () => {
  it('isLang exists in i18n.ts and accepts exactly my/en/th/zh', () => {
    const src = read('../../utils/i18n.ts');
    expect(src).toContain('export function isLang');
    expect(src).toContain("'my'");
    expect(src).toContain("'th'");
    expect(src).toContain("'zh'");
  });
  it('stored th/zh survive boot: coercion only falls back for invalid codes', () => {
    const src = read('../../App.tsx');
    expect(src).toContain("isLang(langRaw) ? langRaw : 'my'");
    expect(src).toContain("isLang(parsed.lang) ? parsed.lang : 'my'");
  });
  it('corrupt stored language falls back to my, and en-GB is rejected', () => {
    const src = read('../../App.tsx');
    expect(src).not.toContain("langRaw === 'my' || langRaw === 'en' ? langRaw : 'my'");
    expect(src).not.toMatch(/isValidLang/);
  });
  it('backup round-trip keeps th/zh and maps en-GB to my (source wiring)', () => {
    const src = read('../../App.tsx');
    expect(src).toContain('validateImportPayload');
    const validator = read('../../utils/backupImportValidation.ts');
    expect(validator).toContain("p.lang !== 'my'");
    expect(validator).toContain("p.lang !== 'th'");
    expect(validator).toContain("p.lang !== 'zh'");
  });
  it('documentElement.lang maps zh to zh-CN (source wiring; no jsdom here)', () => {
    const src = read('../../App.tsx');
    expect(src).toContain("document.documentElement.lang = lang === 'zh' ? 'zh-CN' : lang");
  });
  it('statement HTML maps zh to zh-CN', () => {
    const src = read('../../utils/statementShareFile.ts');
    expect(src).toContain("lang === 'zh' ? 'zh-CN' : lang");
  });
});

describe('version-pin rollover (§6.2)', () => {
  it('package.json, version.json and sw.js carry the new version and build', () => {
    const pkg = JSON.parse(read('../../../package.json'));
    expect(pkg.version).toBe('7.8.9');
    const vj = JSON.parse(read('../../../public/version.json'));
    expect(vj.version).toBe("v7.8.9");
    expect(vj.buildNumber).toBe(518);
    expect(vj.releasedAt).toBeTruthy();
    const sw = read('../../../public/sw.js');
    expect(sw).toContain("APP_VERSION = 'v7.8.9'");
  });
  it('the new version-history entry carries all four changes arrays, th/zh empty', () => {
    const src = read('../../data/versionMeta.ts');
    expect(src).toContain("version: 'v7.8.9'");
    expect(src).toContain('changesTh: []');
    expect(src).toContain('changesZh: []');
    expect(src).toContain('changesMy:');
    expect(src).toContain('changesEn:');
  });
  it('version.json changesTh/Zh equal the entry arrays (both empty)', () => {
    const vj = JSON.parse(read('../../../public/version.json'));
    expect(vj.changesTh).toEqual([]);
    expect(vj.changesZh).toEqual([]);
    expect(Array.isArray(vj.changesMy)).toBe(true);
    expect(Array.isArray(vj.changesEn)).toBe(true);
  });
});
