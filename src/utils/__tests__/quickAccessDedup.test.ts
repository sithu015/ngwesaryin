import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const DASH_SRC = readFileSync(
  new URL('../../components/Dashboard.tsx', import.meta.url),
  'utf8',
);
const APP_SRC = readFileSync(
  new URL('../../App.tsx', import.meta.url),
  'utf8',
);

describe('Mobile Quick Access vs Bottom Floating Bar deduplication', () => {
  it('shows Budget in Quick Access only when Shops occupies the bottom floating bar, avoiding duplicate Budget on mobile', () => {
    expect(APP_SRC).toContain("handleBottomTabSelect('budget')");
    expect(DASH_SRC).toMatch(
      /powerModules\.shops\s*\?\s*\(\s*<button[^>]*onClick=\{\(\)\s*=>\s*onSelectTab\('budget'\)\}/,
    );
    expect(DASH_SRC).toContain("onSelectTab('categories')");
    expect(DASH_SRC).toContain("t('nav.categories', lang)");
  });
});
