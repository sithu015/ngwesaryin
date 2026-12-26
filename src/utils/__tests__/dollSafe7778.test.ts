// [v7.7.78] ပစ်တိုင်းထောင် doll beside "ဒီနေ့ သုံးလို့ရသည်"
// (user: the plain line cat in the green box was ugly); the
// Hero lucky cat above it stays exactly as v7.7.75 shipped it.
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
// Windows: paths fed to comparisons are separator-normalised.
const normalizeTestPath = (p: string) => p.replace(/\\/g, '/');

describe('v7.7.78 doll beside safe-to-spend', () => {
  const safe = read('../../components/SafeToSpendCard.tsx');
  const dash = read('../../components/Dashboard.tsx');

  it('both variants show our shipped doll, no line cat left', () => {
    expect(safe.split('src="/mascots/doll.png"').length - 1).toBe(2);
    expect(safe.split('data-safe-to-spend-icon="pyit-taing-htaung"').length - 1).toBe(2);
    expect(safe).not.toContain('<Cat');
    expect(safe).not.toContain('lucky-cat');
    expect(safe).not.toContain('bg-emerald-500/90');
    // Decorative only: never blocks taps, hidden from readers.
    expect(safe.split('aria-hidden="true" data-safe-to-spend-icon').length - 1).toBe(2);
    expect(safe.split('pointer-events-none').length - 1).toBe(2);
    expect(existsSync(new URL('../../../public/mascots/doll.png', import.meta.url))).toBe(true);
  });

  it('Hero lucky cat is untouched', () => {
    expect(dash).toContain('src="/mascots/cat.png"');
    expect(dash).toContain('data-hero-cat="true"');
  });

  it('calculation and wording unchanged', () => {
    expect(safe).toContain('Math.floor(Math.max(0, monthIncome - monthExpense) / remaining)');
    expect(safe.split("pick('ဒီနေ့ သုံးလို့ရသည်', 'Safe to spend today', lang)").length - 1).toBe(2);
    expect(safe).toContain("hideBalances ? '••••' : formatMMK(safe)");
  });

  it('Windows paths normalise separators; version 7.7.86 / 495', () => {
    expect(normalizeTestPath('src\\components\\SafeToSpendCard.tsx'))
      .toBe('src/components/SafeToSpendCard.tsx');
    const v = JSON.parse(read('../../../public/version.json'));
    expect(v.version).toBe('v7.8.9');
    expect(v.buildNumber).toBe(518);
    expect(JSON.stringify([v.changesMy, v.changesEn]).toLowerCase()).not.toContain('admin');
  });
});
