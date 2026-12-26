// [v7.6.72] iOS standalone print fix — share/save the statement as
// one self-contained HTML file. The file MUST carry exactly the
// figures the overlay shows (same StatementPrintView, serialised),
// user-controlled strings must be HTML-escaped, and the overlay
// button matrix must be: blocked env → Share primary, NO Print
// button; unblocked env → Print present, Share absent.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  buildStatementHtml,
  statementFileName,
  shareOrDownloadStatementFile,
} from '../statementShareFile';
import { buildStatementData } from '../statementData';
import { formatMMK } from '../formatters';
import type { Category, Transaction } from '../../types';
import { VERSION_HISTORY } from '../../data/versionHistory';

const PREVIEW_SRC = readFileSync(
  new URL('../../components/StatementPrintPreview.tsx', import.meta.url),
  'utf8',
);
const PRINT_VIEW_SRC = readFileSync(
  new URL('../../components/StatementPrintView.tsx', import.meta.url),
  'utf8',
);
const SHARE_FILE_SRC = readFileSync(
  new URL('../statementShareFile.ts', import.meta.url),
  'utf8',
);

const CATEGORIES: Category[] = [
  {
    id: 'cat_food',
    name: 'အစားအသောက်',
    nameEn: 'Food',
    type: 'expense',
    icon: 'Utensils',
    color: '#f00',
    subCategories: [{ id: 'sub_snack', name: 'သွားရည်စာ', nameEn: 'Snacks' }],
  },
  {
    id: 'cat_shopping',
    name: 'ဈေးဝယ်',
    nameEn: 'Shopping',
    type: 'expense',
    icon: 'ShoppingBag',
    color: '#00f',
    subCategories: [],
  },
  {
    id: 'cat_salary',
    name: 'လစာ',
    nameEn: 'Salary',
    type: 'income',
    icon: 'Banknote',
    color: '#0a0',
    subCategories: [],
  },
];

function tx(partial: Partial<Transaction> & { id: string }): Transaction {
  return {
    type: 'expense',
    amount: 0,
    category: 'cat_food',
    walletId: 'w1',
    date: '2026-11-10',
    ...partial,
  } as Transaction;
}

function fixtureData() {
  return buildStatementData({
    transactions: [
      tx({ id: 'a', amount: 300, category: 'cat_food', subCategoryId: 'sub_snack', note: 'Lunch note' }),
      tx({ id: 'b', amount: 100, category: 'cat_shopping' }),
      tx({ id: 'c', type: 'income', amount: 500, category: 'cat_salary' }),
    ],
    categories: CATEGORIES,
    convertAmount: (_t, amount) => amount,
    start: '2026-11-01',
    end: '2026-11-30',
    lang: 'my',
  });
}

const SCOPE_LABEL = 'Wallets: 2 included';
const FILTER_LABEL = 'No filters applied';

describe('statementFileName (v7.6.72)', () => {
  it('uses both bounds when present', () => {
    expect(statementFileName({ start: '2026-11-01', end: '2026-11-30' })).toBe(
      'ngwesaryin-statement-20261101-20261130.html',
    );
  });

  it('uses a single bound alone, and all-time when unbounded', () => {
    expect(statementFileName({ start: '2026-11-01', end: null })).toBe(
      'ngwesaryin-statement-20261101.html',
    );
    expect(statementFileName({ start: null, end: '2026-11-30' })).toBe(
      'ngwesaryin-statement-20261130.html',
    );
    expect(statementFileName({ start: null, end: null })).toBe(
      'ngwesaryin-statement-all-time.html',
    );
  });

  it('is filesystem-safe (no slashes, spaces, or colons)', () => {
    const name = statementFileName({ start: '2026-11-01', end: '2026-11-30' });
    expect(name).not.toMatch(/[/\\ :]/);
  });
});

describe('server import (v7.6.72 regression)', () => {
  it('uses the BROWSER build — the plain react-dom/server import is the node build and crashes the app at startup', () => {
    expect(SHARE_FILE_SRC).toContain("from 'react-dom/server.browser'");
    expect(SHARE_FILE_SRC).not.toContain("from 'react-dom/server'");
    expect(SHARE_FILE_SRC).toContain('vite.config.ts aliases');
  });
});

describe('buildStatementHtml (v7.6.72)', () => {
  it('is a complete standalone document', () => {
    const html = buildStatementHtml(fixtureData(), 'my', SCOPE_LABEL, FILTER_LABEL);
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain('<html lang="my">');
    expect(html).toContain('<meta charset="utf-8">');
    expect(html).toContain('<meta name="viewport"');
    expect(html).toContain('<title>စာရင်းရှင်းတမ်း — NgweSarYin</title>');
    expect(html).toContain('<style>');
    expect(html.trimEnd().endsWith('</html>')).toBe(true);
  });

  it('carries exactly the overlay figures: totals, scope label, and every entry', () => {
    const data = fixtureData();
    const html = buildStatementHtml(data, 'my', SCOPE_LABEL, FILTER_LABEL);
    // Totals as the overlay formats them.
    expect(html).toContain(formatMMK(data.income));
    expect(html).toContain(formatMMK(data.expense));
    expect(html).toContain(formatMMK(data.balance));
    expect(html).toContain(SCOPE_LABEL);
    // Every detail entry, with its label and amount.
    for (const row of data.details) {
      expect(html).toContain(row.label);
      expect(html).toContain(formatMMK(row.amount));
    }
    // Category names and the note label.
    expect(html).toContain('အစားအသောက်');
    expect(html).toContain('Lunch note');
    expect(data.details).toHaveLength(3);
  });

  it('uses the English document lang + title in English mode', () => {
    const html = buildStatementHtml(fixtureData(), 'en', SCOPE_LABEL, FILTER_LABEL);
    expect(html).toContain('<html lang="en">');
    expect(html).toContain('<title>Statement — NgweSarYin</title>');
    expect(html).toContain(SCOPE_LABEL);
  });

  it('HTML-escapes user-controlled strings — no raw markup can break out', () => {
    const evil = buildStatementData({
      transactions: [
        tx({ id: 'x', amount: 10, category: 'cat_food', note: '<script>alert(1)</script>' }),
      ],
      categories: CATEGORIES,
      convertAmount: (_t, amount) => amount,
      start: null,
      end: null,
      lang: 'my',
    });
    const html = buildStatementHtml(evil, 'my', 'Scope <b>bold</b> & "quoted"', FILTER_LABEL);
    expect(html).not.toContain('<script>alert');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('Scope &lt;b&gt;bold&lt;/b&gt;');
  });

  it('every .stmt-* class the print view uses has a rule in the embedded CSS', () => {
    const used = new Set<string>();
    for (const m of PRINT_VIEW_SRC.matchAll(/stmt-[a-z-]+/g)) used.add(m[0]);
    const html = buildStatementHtml(fixtureData(), 'my', SCOPE_LABEL, FILTER_LABEL);
    const style = html.slice(html.indexOf('<style>') + 7, html.indexOf('</style>'));
    expect(style).toContain('.stmt {');
    expect(used.size).toBeGreaterThan(10);
    for (const cls of used) {
      expect(style, `missing CSS rule for .${cls}`).toContain(`.${cls}`);
    }
    // The frozen CSS is a copy of the app rules, not a second live path.
    expect(SHARE_FILE_SRC).toContain('Frozen copy of the .stmt rules');
  });
});

describe('shareOrDownloadStatementFile branches (v7.6.72)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  function fakeDownload() {
    const anchor = {
      href: '',
      download: '',
      clicked: false,
      removed: false,
      click() { this.clicked = true; },
      remove() { this.removed = true; },
    };
    const doc = {
      createElement: vi.fn(() => anchor),
      body: { appendChild: vi.fn() },
    };
    const urls = { created: [] as string[], revoked: [] as string[] };
    const urlObj = {
      createObjectURL: vi.fn(() => {
        urls.created.push('blob:fake');
        return 'blob:fake';
      }),
      revokeObjectURL: vi.fn((u: string) => { urls.revoked.push(u); }),
    };
    return { anchor, doc, urls, urlObj };
  }

  it('shares via navigator.share when canShare accepts the file', async () => {
    const shared: { files: File[]; title?: string }[] = [];
    const nav = {
      canShare: vi.fn(() => true),
      share: vi.fn(async (d: { files: File[]; title?: string }) => { shared.push(d); }),
    };
    const data = fixtureData();
    const result = await shareOrDownloadStatementFile(
      { data, lang: 'my', walletScopeLabel: SCOPE_LABEL, filterScopeLabel: FILTER_LABEL },
      { navigatorObj: nav, documentObj: null, urlObj: null, fileCtor: null },
    );
    expect(result).toBe('shared');
    expect(nav.canShare).toHaveBeenCalledTimes(1);
    expect(shared).toHaveLength(1);
    const file = shared[0].files[0];
    expect(file.name).toBe('ngwesaryin-statement-20261101-20261130.html');
    expect(file.type).toBe('text/html');
    expect(shared[0].title).toBe('စာရင်းရှင်းတမ်း — NgweSarYin');
    const text = await file.text();
    expect(text).toContain(formatMMK(data.income));
    expect(text).toContain(SCOPE_LABEL);
  });

  it('falls back to an anchor download when canShare is false', async () => {
    vi.useFakeTimers();
    const dl = fakeDownload();
    const nav = { canShare: vi.fn(() => false), share: vi.fn() };
    const result = await shareOrDownloadStatementFile(
      { data: fixtureData(), lang: 'en', walletScopeLabel: SCOPE_LABEL, filterScopeLabel: FILTER_LABEL },
      { navigatorObj: nav, documentObj: dl.doc, urlObj: dl.urlObj },
    );
    expect(result).toBe('downloaded');
    expect(nav.share).not.toHaveBeenCalled();
    expect(dl.anchor.href).toBe('blob:fake');
    expect(dl.anchor.download).toBe('ngwesaryin-statement-20261101-20261130.html');
    expect(dl.anchor.clicked).toBe(true);
    expect(dl.urlObj.revokeObjectURL).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(dl.urlObj.revokeObjectURL).toHaveBeenCalledWith('blob:fake');
  });

  it('falls back to download when the share API is absent entirely', async () => {
    const dl = fakeDownload();
    const result = await shareOrDownloadStatementFile(
      { data: fixtureData(), lang: 'my', walletScopeLabel: SCOPE_LABEL, filterScopeLabel: FILTER_LABEL },
      { navigatorObj: {}, documentObj: dl.doc, urlObj: dl.urlObj },
    );
    expect(result).toBe('downloaded');
    expect(dl.anchor.clicked).toBe(true);
  });

  it('a share() rejection propagates (the overlay shows a visible error, never silent)', async () => {
    const nav = {
      canShare: vi.fn(() => true),
      share: vi.fn(async () => { throw new Error('AbortError'); }),
    };
    const dl = fakeDownload();
    await expect(
      shareOrDownloadStatementFile(
        { data: fixtureData(), lang: 'my', walletScopeLabel: SCOPE_LABEL, filterScopeLabel: FILTER_LABEL },
        { navigatorObj: nav, documentObj: dl.doc, urlObj: dl.urlObj },
      ),
    ).rejects.toThrow('AbortError');
    expect(dl.anchor.clicked).toBe(false);
  });
});

describe('preview overlay button matrix (v7.6.72)', () => {
  it('the overlay reads the blocked environment itself, with no new props', () => {
    expect(PREVIEW_SRC).toContain('isPrintBlockedEnvironment(readPrintEnvironment())');
    expect(PREVIEW_SRC).toContain('import {');
    expect(PREVIEW_SRC).not.toContain('printBlocked:');
    expect(PREVIEW_SRC).not.toContain('isBlocked');
  });

  it('blocked branch: Share primary present, Print button absent from that branch', () => {
    expect(PREVIEW_SRC).toContain('data-statement-share');
    expect(PREVIEW_SRC).toContain('Share / Save file');
    expect(PREVIEW_SRC).toContain('မျှဝေမည် / သိမ်းမည်');
    expect(PREVIEW_SRC).toContain('shareOrDownloadStatementFile');
    // The overlay itself never calls window.print in CODE (the
    // header comments explain the history): AnalyticsView owns it.
    const codeLines = PREVIEW_SRC.split('\n').filter(
      (l) => !l.trim().startsWith('//'),
    ).join('\n');
    expect(codeLines).not.toContain('window.print');
    // The share branch comes first in the blocked ternary, before the
    // Print branch — the Print label lives only in the else branch.
    const shareIdx = PREVIEW_SRC.indexOf('data-statement-share');
    const printIdx = PREVIEW_SRC.indexOf('data-statement-print');
    expect(shareIdx).toBeGreaterThan(-1);
    expect(printIdx).toBeGreaterThan(shareIdx);
    const between = PREVIEW_SRC.slice(shareIdx, printIdx);
    expect(between).not.toContain('Print လုပ်မည်');
  });

  it('unblocked branch: Print present with the exact old behaviour, Share absent', () => {
    expect(PREVIEW_SRC).toContain('data-statement-print');
    expect(PREVIEW_SRC).toContain('Print လုပ်မည်');
    expect(PREVIEW_SRC).toContain('onClick={onPrint}');
  });

  it('browser link and close stay, and a share failure has a visible alert', () => {
    expect(PREVIEW_SRC).toContain('Browser မှာ ဖွင့်မည်');
    expect(PREVIEW_SRC).toContain('Open in browser');
    expect(PREVIEW_SRC).toContain('statementPreviewUrl()');
    expect(PREVIEW_SRC).toContain('role="alert"');
    expect(PREVIEW_SRC).toContain('ဖိုင်ကို မျှဝေ/သိမ်း၍ မရပါ');
    expect(PREVIEW_SRC).toContain('Could not share or save the file');
  });
});

describe('print changelog (v7.6.72)', () => {
  it('the 72 entry describes the iPhone print fix as its seventh change', () => {
    // [v7.7.0] The 72 entry moved to [28]; its seventh change is unchanged.
    const entry = VERSION_HISTORY[132];
    expect(entry.changesMy).toHaveLength(7);
    expect(entry.changesEn).toHaveLength(7);
    expect(entry.changesMy[6]).toContain('iPhone');
    expect(entry.changesMy[6]).toContain('Print');
    expect(entry.changesEn[6]).toContain('iPhone');
    expect(entry.changesEn[6]).toContain('file');
  });
});
