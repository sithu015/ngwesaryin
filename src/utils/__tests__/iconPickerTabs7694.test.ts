// [v7.6.94] Icon picker tabs: Live / Color / Black & white.
// Real-helper tests (PICKER_TABS + initialIconPickerTab are imported
// from CategoriesView) plus source pins for the tab bar, the
// conditional render, the lazy boundary and the verbatim family
// blocks. Source reads normalise CRLF and backslashes (Windows).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  PICKER_TABS,
  initialIconPickerTab,
} from '../../components/CategoriesView';
import { labelOf } from '../i18nText';
import {
  CURRENT_APP_VERSION,
  CURRENT_BUILD_NUMBER,
  VERSION_HISTORY,
} from '../../data/versionHistory';

function normalizeTestPath(p: string): string {
  return p.replace(/\\/g, '/');
}

function readSrc(rel: string): string {
  return readFileSync(new URL(normalizeTestPath(rel), import.meta.url), 'utf8').replace(/\r\n/g, '\n');
}

const VERSION_JSON = JSON.parse(
  readFileSync(new URL('../../../public/version.json', import.meta.url), 'utf8'),
);

function pickerSlice(): string {
  const src = readSrc('../../components/CategoriesView.tsx');
  return src.slice(
    src.indexOf('export function IconPickerGrid'),
    src.indexOf('export const CategoriesView'),
  );
}

// [v7.7.31] The 3 icon groups (live/color/mono) are restored
// exactly as v7.6.94; initial tab derives from the value family.
describe('initial tab derivation (v7.7.31 restored)', () => {
  it('anim opens live, pic/empty opens color, Lucide opens mono', () => {
    expect(initialIconPickerTab('anim:heart')).toBe('live');
    expect(initialIconPickerTab('pic:food')).toBe('color');
    expect(initialIconPickerTab('')).toBe('color');
    expect(initialIconPickerTab('Tag')).toBe('mono');
    expect(initialIconPickerTab('Coffee')).toBe('mono');
  });
});

describe('picker tabs (v7.7.31 restored)', () => {
  it('has exactly three tabs: live, color, mono', () => {
    expect(PICKER_TABS.map((t) => t.key)).toEqual(['live', 'color', 'mono']);
  });
  it('renders the v7.6.94 labels in Burmese', () => {
    expect(PICKER_TABS.map((t) => t.labelMy)).toEqual(['လှုပ်ရှားသော', 'အရောင်', 'အဖြူအမည်း']);
    for (const tab of PICKER_TABS) {
      for (const lang of ['my', 'en', 'th', 'zh'] as const) {
        expect(labelOf(tab, lang).trim().length).toBeGreaterThan(0);
      }
    }
  });
  it('no tab label is blank and none is called "sticker"', () => {
    for (const tab of PICKER_TABS) {
      for (const lang of ['my', 'en', 'th', 'zh'] as const) {
        const label = labelOf(tab, lang);
        expect(label.trim().length).toBeGreaterThan(0);
        expect(label.toLowerCase()).not.toContain('sticker');
      }
    }
  });
});

describe('picker render (source pins, Motion Phase B)', () => {
  it('labels come from labelOf inline fields, with no new pick() pair', () => {
    const src = readSrc('../../components/CategoriesView.tsx');
    expect(src).toContain('export const PICKER_TABS');
    const tabsBlock = src.slice(src.indexOf('export const PICKER_TABS'), src.indexOf('];', src.indexOf('export const PICKER_TABS')) + 2);
    expect(tabsBlock).not.toContain('pick(');
    expect(src.match(/labelMy: 'လှုပ်ရှားသော'/g)).toHaveLength(1);
  });
  it('tab bar with all three groups restored (v7.7.31)', () => {
    const src = readSrc('../../components/CategoriesView.tsx');
    expect(src).toContain('role="tablist"');
    expect(src).toContain('CATEGORY_ICON_GROUPS.map');
    expect(src).toContain('PICTORIAL_ICON_GROUPS');
    expect(src).toContain('AnimatedPickerSection');
  });
  it('the Mono block keeps Lucide selection verbatim', () => {
    const picker = pickerSlice();
    expect(picker).toContain('onChange(iconName)');
    expect(picker).toContain('<CategoryIcon name={iconName} className="w-4 h-4" />');
  });
  it('all call sites share the one picker; no second tab bar exists', () => {
    const src = readSrc('../../components/CategoriesView.tsx');
    expect(src.match(/<IconPickerGrid/g)).toHaveLength(4); // [v7.7.48] + the in-form sub picker
    const modal = readSrc('../../components/CategoryPickerModal.tsx');
    expect(modal).toContain("import { IconPickerGrid } from './CategoriesView';");
    expect(modal.match(/<IconPickerGrid/g)).toHaveLength(1);
    expect(modal).not.toContain('role="tablist"');
  });
  it('nothing in the picker is named "sticker"', () => {
    const src = readSrc('../../components/CategoriesView.tsx');
    expect(src.toLowerCase()).not.toContain('sticker');
  });
  it('Windows backslash paths normalise to slash paths', () => {
    expect(normalizeTestPath('src\\components\\CategoriesView.tsx')).toBe('src/components/CategoriesView.tsx');
    expect(normalizeTestPath('src\\utils\\__tests__\\iconPickerTabs7694.test.ts')).toBe('src/utils/__tests__/iconPickerTabs7694.test.ts');
  });
});

describe('version pins (v7.6.97)', () => {
  it('constants, version.json and the top history entry agree, with no Admin strings', () => {
    expect(CURRENT_APP_VERSION).toBe('v7.8.9');
    expect(CURRENT_BUILD_NUMBER).toBe(518);
    expect(VERSION_JSON.version).toBe('v7.8.9');
    expect(VERSION_JSON.buildNumber).toBe(518);
    const top = VERSION_HISTORY[0];
    expect(top.version).toBe('v7.8.9');
    expect(top.buildNumber).toBe(518);
    expect(top.changesMy).toHaveLength(3);
    expect(top.changesEn).toHaveLength(3);
    expect(top.changesTh).toEqual([]);
    expect(top.changesZh).toEqual([]);
    expect(VERSION_JSON.changesMy).toEqual(top.changesMy);
    expect(VERSION_JSON.changesEn).toEqual(top.changesEn);
    expect(top.changesMy.join(' ')).not.toContain('Admin');
    expect(top.changesEn.join(' ')).not.toContain('Admin');
  });
});
