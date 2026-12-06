import { describe, it, expect } from 'vitest';
import { V8_STRINGS, trV8 } from '../v8Strings';

describe('V8 Localized Strings (my/en/th/zh)', () => {
  it('resolves every string entry across all four supported languages without empty values', () => {
    for (const group of Object.values(V8_STRINGS)) {
      for (const entry of Object.values(group)) {
        for (const lang of ['my', 'en', 'th', 'zh'] as const) {
          const rendered = trV8(entry, lang);
          expect(rendered).toBeTruthy();
          expect(rendered.trim().length).toBeGreaterThan(0);
        }
      }
    }
  });
});
