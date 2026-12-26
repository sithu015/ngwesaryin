import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { JOURNAL_COLORS, journalColorOf, parseJournalMarkdown } from '../journalInsights';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const normPath = (p: string) => p.split('\\').join('/');
const ED = read('../../components/JournalEditorModal.tsx');
const JV = read('../../components/JournalView.tsx');
const RT = read('../../components/JournalRichText.tsx');

describe('v7.7.41 journal toolbar / palette / underline / colours', () => {
  it('windows backslash paths normalize', () => {
    expect(normPath('D:\\repo\\src\\components\\JournalEditorModal.tsx')).toContain('components/JournalEditorModal.tsx');
  });
  it('palette is IN FLOW square grid, never the absolute squeezed popover', () => {
    expect(ED).not.toContain('absolute left-0 top-12 z-30 grid grid-cols-3');
    expect(ED).toContain('data-journal-color-menu');
    expect(ED).toContain('grid grid-cols-6 gap-1');
    expect(ED).toContain('aspect-square w-full');
    expect(ED).toContain('ring-2 ring-slate-900');
    expect(ED).toContain('data-journal-toolbar-wrap');
    expect(ED).toContain("document.addEventListener('pointerdown'");
    // same 6 colours / markers as before
    expect(JOURNAL_COLORS.map((c) => c.id)).toEqual(['violet', 'rose', 'amber', 'emerald', 'sky', 'slate']);
    for (const c of JOURNAL_COLORS) expect(journalColorOf({ text: `old #color-${c.id}` })?.id).toBe(c.id);
  });
  it('toolbar one row: no flex-wrap, no h-scroll, 8 slots, more menu keeps the rest', () => {
    expect(ED).toContain('className="mb-1.5 flex gap-1" data-journal-format-toolbar');
    expect(ED).not.toContain('flex flex-wrap gap-1.5" data-journal-format-toolbar');
    expect(ED).not.toContain('overflow-x-auto');
    expect(ED).toContain("['bold', 'italic', 'underline', 'heading', 'list']");
    expect(ED).toContain('data-journal-more-menu');
    expect(ED).toContain('moreTools.map');
    // square, not circles
    expect(ED).toContain("const toolBtn = 'flex h-10 min-w-0 flex-1 items-center justify-center rounded-lg");
    for (const id of ['bold', 'italic', 'underline', 'heading', 'heading2', 'list', 'checklist', 'quote', 'link'])
      expect(ED).toContain(`id: '${id}'`);
  });
  it('underline parses, renders, and breaks nothing else', () => {
    const line = parseJournalMarkdown('a <u>under</u> **bold** *ital* [x](https://example.com) C++ a__b')[0];
    expect(line.spans.find((s) => s.underline)?.text).toBe('under');
    expect(line.spans.find((s) => s.bold)?.text).toBe('bold');
    expect(line.spans.find((s) => s.italic)?.text).toBe('ital');
    expect(line.spans.find((s) => s.href)?.href).toBe('https://example.com');
    expect(line.spans.map((s) => s.text).join('')).toContain('C++ a__b');
    // bold+underline together, Burmese, lists/headings still work
    expect(parseJournalMarkdown('<u>**ထူ**</u>')[0].spans[0]).toEqual({ text: 'ထူ', underline: true, bold: true });
    expect(parseJournalMarkdown('# <u>ခေါင်းစဉ်</u>')[0].kind).toBe('h1');
    expect(parseJournalMarkdown('- <u>အချက်</u>')[0].kind).toBe('li');
    expect(parseJournalMarkdown('- [ ] လုပ်စရာ')[0].kind).toBe('check');
    // old plain entry unchanged; stray <u> with no close stays text
    expect(parseJournalMarkdown('မိသားစုနဲ့ နေ့လည်စာ #travel')[0].spans).toEqual([{ text: 'မိသားစုနဲ့ နေ့လည်စာ #travel' }]);
    expect(parseJournalMarkdown('a <u> unclosed')[0].spans.map((s) => s.text).join('')).toBe('a <u> unclosed');
    expect(RT).toContain('data-journal-underline');
    expect(ED).toContain('`<u>${sel || placeholderWord}</u>`');
  });
  it('8 topics, 8 different colours, not all purple', () => {
    const tiles = [...JV.matchAll(/tile: '(bg-[a-z]+-\d+)'/g)].map((m) => m[1]);
    expect(tiles).toHaveLength(8);
    expect(new Set(tiles).size).toBe(8);
    expect(ED).toContain('JournalTopicIcon'); // [v7.7.43] Colour picture, tile is fallback only
    expect(ED).toContain('data-journal-topic-icon');
    expect(ED).not.toContain('bg-violet-600/10 text-violet-700');
  });
  it('version 7.7.41/450, releasedAt untouched, bullets, no admin', () => {
    const v = JSON.parse(read('../../../public/version.json'));
    expect(v.version).toBe('v7.8.8'); expect(v.buildNumber).toBe(517);
    expect(v.releasedAt).toBe('2026-12-21T08:30:00.000Z');
    expect(v.changesMy.length).toBe(v.changesEn.length);
    expect(JSON.stringify([v.changesMy, v.changesEn]).toLowerCase()).not.toContain('admin');
    expect(read('../../../public/sw.js')).toContain("const APP_VERSION = 'v7.8.8';");
  });
});
