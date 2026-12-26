import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { JOURNAL_COLORS, JOURNAL_MOODS, JOURNAL_TEMPLATES, journalColorOf, toggleColorInText } from '../journalInsights';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
// Windows: path comparisons must normalize separators first.
export const normPath = (p: string) => p.split('\\').join('/');
const CAL = read('../../components/SmartCalendarCard.tsx');
const ED = read('../../components/JournalEditorModal.tsx');
const JV = read('../../components/JournalView.tsx');
const DASH = read('../../components/Dashboard.tsx');
const SHOPS = read('../../components/ShopsView.tsx');
const CARD = read('../../components/shops/ShopCard.tsx');

describe('v7.7.40 compact bundle', () => {
  it('windows backslash paths normalize', () => {
    expect(normPath('D:\\repo\\src\\components\\Header.jsx')).toContain('components/Header.jsx');
    expect(normPath('src/components/Header.jsx')).toContain('components/Header.jsx');
  });
  it('calendar: one switching chip on toggles row, ရက်သတ္တပတ်, persistence kept', () => {
    expect(CAL).toContain('data-calendar-toggle-row');
    expect(CAL.split('data-calendar-view-toggle').length - 1).toBe(1);
    expect(CAL).toContain("pick('ရက်သတ္တပတ်', 'Week', lang)");
    expect(CAL).not.toContain("pick('အပတ်', 'Week', lang)");
    expect(CAL).toContain("calendarViewMode === 'week' ? 'month' : 'week'");
    expect(CAL).toContain('loadCalendarViewMode()');
    expect(CAL.indexOf('data-calendar-toggle-row')).toBeLessThan(CAL.indexOf('data-calendar-view-toggle'));
    expect(CAL.indexOf('data-calendar-view-toggle')).toBeLessThan(CAL.indexOf('Calendar Grid'));
  });
  it('journal topics: 8 topics, 4-col grid (2 rows)', () => {
    expect(JOURNAL_TEMPLATES).toHaveLength(8);
    expect(ED).toContain('grid grid-cols-4');
    expect(ED).toContain('journalAvailableTopics(text)');
  });
  it('journal filter is a dropdown, no h-scroll class anywhere in src UI', () => {
    expect(JV).toContain('data-journal-section-select');
    const offenders: string[] = [];
    const walk = (dir: URL) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        if (e.name === '__tests__') continue;
        const child = new URL(e.name + (e.isDirectory() ? '/' : ''), dir);
        if (e.isDirectory()) walk(child);
        else if (/\.(tsx?|css)$/.test(e.name)) {
          const t = readFileSync(child, 'utf8');
          // swipe-guard selectors in App/Analytics only name the class
          if (/className=.*overflow-x-(auto|scroll)/.test(t) || /containerClassName=.*overflow-x/.test(t))
            offenders.push(normPath(child.pathname));
        }
      }
    };
    walk(new URL('../../', import.meta.url));
    expect(offenders).toEqual([]);
  });
  it('quick links one row of 6', () => {
    expect(DASH).toContain('grid grid-cols-6 gap-1 pt-1');
    expect(DASH).toContain('data-quick-access-toggle');
  });
  it('mood slider compact, 5 steps unchanged', () => {
    expect(JOURNAL_MOODS.map((m) => m.id)).toEqual(['great', 'good', 'okay', 'low', 'bad']);
    expect(ED).toContain('data-journal-mood-track');
    expect(ED).toContain('h-2 -translate-y-1/2');
    expect(ED).toContain('h-11 w-full cursor-pointer');
  });
  it('one colour box in toolbar; markers round-trip old entries', () => {
    expect(ED.indexOf('data-journal-format-toolbar')).toBeLessThan(ED.indexOf('data-journal-color-picker'));
    expect(ED).toContain('data-journal-color-box');
    expect(JOURNAL_COLORS).toHaveLength(6);
    for (const c of JOURNAL_COLORS) {
      expect(journalColorOf({ text: `old note #color-${c.id}` })?.id).toBe(c.id);
      expect(journalColorOf({ text: toggleColorInText('x', c.id) })?.id).toBe(c.id);
    }
    expect(journalColorOf({ text: toggleColorInText('x #color-rose', null) })).toBeNull();
  });
  it('shops emerald, phone=KPay once, handlers kept', () => {
    expect(SHOPS).toContain('bg-emerald-700');
    expect(CARD).toContain('kpaySameAsPhone');
    expect(CARD).toContain('data-shop-kpay-same');
    expect(CARD).toContain('line-clamp-1');
    expect(CARD).toContain('tabular-nums');
    for (const h of ['onToggleVote(pub)', 'onOpenEdit(shop)', 'onDelete(shop.id, shop.name)', 'handleCopyText', 'setIsItemsExpanded'])
      expect(CARD).toContain(h);
    expect(SHOPS).toContain('id="shop-category-filter"');
    // 2 full cards WITH app bars: search row never wraps (Menu
    // button used to drop to its own row), card actions inline
    // with the price toggle at >=40px, no separate footer row.
    expect(SHOPS).toContain('w-[96px]') // v7.7.41 search widened;
    expect(CARD).toContain('data-shop-price-actions');
    expect(CARD).toContain('data-shop-card-actions');
    expect(CARD).not.toContain('CARD FOOTER ACTIONS');
    expect(CARD.split('min-h-[40px]').length - 1).toBe(16); // v7.7.41 compact actions 40px too
    expect(CARD).not.toContain('bg-violet-600');
    expect(SHOPS).not.toContain('bg-violet-600');
  });
  it('version 7.7.40/449, releasedAt untouched, no admin in changelog', () => {
    const v = JSON.parse(read('../../../public/version.json'));
    expect(v.version).toBe('v7.8.9'); expect(v.buildNumber).toBe(518);
    expect(v.releasedAt).toBe('2026-12-21T08:30:00.000Z');
    expect(JSON.stringify([v.changesMy, v.changesEn]).toLowerCase()).not.toContain('admin');
  });
});

import { extractJournalUserTags, setJournalUserTagsInText, filterJournalEntries } from '../journalInsights';
describe('v7.7.40 hashtag removal, no data loss', () => {
  it('old entry tags load, edit, save intact; inline #word searchable', () => {
    const old = 'နေ့လည်စာ မိသားစုနဲ့ #မိသားစု #travel';
    const lifted = extractJournalUserTags(old);
    expect(lifted.tags).toEqual(expect.arrayContaining(['မိသားစု', 'travel']));
    const saved = setJournalUserTagsInText(lifted.text + ' ပြင်ပြီး', lifted.tags);
    expect(extractJournalUserTags(saved).tags).toEqual(expect.arrayContaining(['မိသားစု', 'travel']));
    const e = { id: 'e1', userId: 'u', date: '2026-12-17', text: saved, createdAt: '', updatedAt: '', revision: 1 } as never;
    expect(filterJournalEntries([e], { tag: 'travel' })).toHaveLength(1);
    expect(ED).not.toContain('data-journal-tag-field');
    expect(ED).not.toContain('အမှတ်အသား အကွက်ထဲ');
    expect(ED).toContain('data-journal-date-row');
    expect(ED).toContain('data-journal-privacy-info');
  });
});
