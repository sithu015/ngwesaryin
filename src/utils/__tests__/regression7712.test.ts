// [v7.7.13] Regression fix pins: wider side columns, calendar cell
// text in full, iOS bars pinned, fuller Daily Notes (calendar view,
// prompts, bookmarks, place, export, PIN lock) — all derived, no
// schema change. Sources read via new URL(..., import.meta.url);
// normalizeTestPath is pinned against Windows backslash paths.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  CURRENT_APP_VERSION,
  CURRENT_BUILD_NUMBER,
  VERSION_HISTORY,
} from '../../data/versionHistory';
import {
  centreWidthForViewport,
  leftRailPxForWidth,
  rightRailPxForWidth,
} from '../../lib/layoutBand';
import {
  buildJournalExportText,
  composeJournalText,
  filterJournalEntries,
  journalBodyText,
  journalCalendarMonth,
  journalIsBookmarked,
  journalPlaceOf,
  journalPromptForDate,
  journalStats,
  journalTagsOf,
  journalWordCount,
  toggleBookmarkInText,
} from '../journalInsights';
import type { JournalEntry } from '../../types';

function normalizeTestPath(p: string): string {
  return p.replace(/\\/g, '/');
}
function src(rel: string): string {
  return readFileSync(new URL(normalizeTestPath(rel), import.meta.url), 'utf8').replace(/\r\n/g, '\n');
}

const APP = src('../../App.tsx');
const NAVRAIL = src('../../components/DesktopNavRail.tsx');
const NAVBAR = src('../../components/Navbar.tsx');
const CALENDAR = src('../../components/SmartCalendarCard.tsx');
const RECORDS_CAL = src('../../components/RecordsCalendar.tsx');
const CSS = src('../../index.css');
const INDEX_HTML = src('../../../index.html');
const JOURNAL_VIEW = src('../../components/JournalView.tsx');
const DAY_JOURNAL = src('../../components/DayJournalCard.tsx');
const EDITOR = src('../../components/JournalEditorModal.tsx');

function entry(id: string, date: string, text: string): JournalEntry {
  return {
    id,
    userId: 'guest',
    date,
    text,
    createdAt: Date.parse(`${date}T07:00:00`),
    updatedAt: Date.parse(`${date}T07:00:00`),
    revision: 1,
  };
}

describe('wider side columns (v7.7.13)', () => {
  it('left rail grows 240 -> 280 -> 300, right rail 320 -> 480', () => {
    expect(leftRailPxForWidth(1024)).toBe(240);
    expect(leftRailPxForWidth(1440)).toBe(280);
    expect(leftRailPxForWidth(1600)).toBe(300);
    expect(leftRailPxForWidth(1920)).toBe(300);
    expect(rightRailPxForWidth(1024)).toBe(320);
    expect(rightRailPxForWidth(1280)).toBe(380);
    expect(rightRailPxForWidth(1440)).toBe(420);
    expect(rightRailPxForWidth(1600)).toBe(460);
    expect(rightRailPxForWidth(1920)).toBe(480);
  });
  it('centre stays flexible and phone/tablet are unchanged', () => {
    expect(centreWidthForViewport(390)).toBe(358);
    expect(centreWidthForViewport(768)).toBe(480);
    expect(centreWidthForViewport(1024)).toBe(380);
    expect(centreWidthForViewport(1440)).toBe(656);
    expect(centreWidthForViewport(1920)).toBe(1056);
  });
  it('shell classes carry the wider rails', () => {
    expect(NAVRAIL).toContain('w-60 min-[1440px]:w-[280px] min-[1600px]:w-[300px]');
    expect(APP).toContain('min-[1440px]:grid-cols-[minmax(0,1fr)_420px]');
    expect(APP).toContain('min-[1600px]:grid-cols-[minmax(0,1fr)_460px]');
    expect(APP).toContain('min-[1920px]:grid-cols-[minmax(0,1fr)_480px]');
  });
});

describe('calendar cell text in full (v7.7.13)', () => {
  it('no truncate/ellipsis anywhere in the dashboard calendar cells', () => {
    expect(CALENDAR).not.toContain('truncate');
    expect(CALENDAR).not.toContain('text-ellipsis');
    expect(CALENDAR).not.toContain('line-clamp');
  });
  it('cell text scales with the card and Myanmar lines keep glyph-safe leading', () => {
    expect(CALENDAR).toContain('@[400px]:text-[10.5px]');
    expect(CALENDAR).toContain('@[560px]:text-xs');
    expect(CALENDAR).toContain('leading-[1.55]');
    expect(CALENDAR).toContain('data-calendar-market-pill'); // v7.7.13: 8.5px wrap pill, full market names
    expect(CALENDAR).toContain('calendarOverlayCellClass');
  });
  it('records calendar amounts wrap in full instead of truncating', () => {
    expect(RECORDS_CAL).not.toContain('truncate max-w-full');
    expect(RECORDS_CAL).toContain('break-all');
  });
});

describe('iOS bars pinned (v7.7.13)', () => {
  it('viewport-fit=cover makes safe-area insets real on iOS', () => {
    expect(INDEX_HTML).toContain('viewport-fit=cover');
  });
  it('header pads for the notch and the spacer grows by the same inset', () => {
    expect(NAVBAR).toContain('bar-pin-top pt-[env(safe-area-inset-top)]');
    expect(APP).toContain('h-[calc(57px+env(safe-area-inset-top))]');
    expect(APP).toContain('sm:h-[calc(73px+env(safe-area-inset-top))]');
  });
  it('bottom bar keeps safe-area pinning and hides only while the keyboard is open', () => {
    expect(APP).toContain(
      'fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-40 w-[94%] max-w-md bar-pin-bottom md:hidden',
    );
    expect(APP).toContain('window.visualViewport');
    expect(APP).toContain("keyboardOpen ? 'invisible pointer-events-none' : ''");
  });
  it('no rubber-band overscroll, and still no root overflow (v7.6.97 stands)', () => {
    expect(CSS).toContain('overscroll-behavior-y: none');
    expect(CSS.replace(/\/\*[\s\S]*?\*\//g, '')).not.toContain('overflow-x: clip');
    expect(/(^|[}\n])\s*(html|body)\s*\{[^}]*overflow\s*:/.test(CSS.replace(/\/\*[\s\S]*?\*\//g, ''))).toBe(false);
  });
});

describe('fuller Daily Notes, derived only (v7.7.13)', () => {
  const entries = [
    entry('a', '2026-12-15', '📍 တောင်ကြီး\nဒီနေ့ ဈေးသွားခဲ့သည် #mood-good #fav'),
    entry('b', '2026-12-14', 'Yesterday #work'),
    entry('c', '2025-12-15', 'Last year'),
  ];
  it('bookmark is the reserved #fav tag, hidden from ordinary tags', () => {
    expect(journalIsBookmarked(entries[0])).toBe(true);
    expect(journalIsBookmarked(entries[1])).toBe(false);
    expect(journalTagsOf(entries[0])).toEqual([]);
    expect(journalIsBookmarked({ text: toggleBookmarkInText('hello') })).toBe(true);
    expect(journalIsBookmarked({ text: toggleBookmarkInText('hello #fav') })).toBe(false);
  });
  it('place is the reserved first line and round-trips through compose', () => {
    expect(journalPlaceOf(entries[0])).toBe('တောင်ကြီး');
    expect(journalBodyText(entries[0])).toBe('ဒီနေ့ ဈေးသွားခဲ့သည် #mood-good #fav');
    expect(journalPlaceOf(entries[1])).toBeNull();
    expect(composeJournalText('Home', 'body')).toBe('📍 Home\nbody');
    expect(composeJournalText('', 'body')).toBe('body');
    expect(composeJournalText('A\nB', 'body')).toBe('📍 A B\nbody');
  });
  it('prompts rotate deterministically by date, MY and EN present', () => {
    const p1 = journalPromptForDate('2026-12-15');
    const p2 = journalPromptForDate('2026-12-15');
    expect(p1).toEqual(p2);
    expect(p1.my.length).toBeGreaterThan(0);
    expect(p1.en.length).toBeGreaterThan(0);
    expect(journalPromptForDate('2026-12-16')).not.toEqual(p1);
  });
  it('calendar month grid carries counts and bookmarks', () => {
    const cells = journalCalendarMonth(entries, 2026, 11);
    expect(cells.length % 7).toBe(0);
    const day15 = cells.find((c) => c && c.date === '2026-12-15');
    expect(day15?.count).toBe(1);
    expect(day15?.bookmarked).toBe(true);
    const day14 = cells.find((c) => c && c.date === '2026-12-14');
    expect(day14?.count).toBe(1);
    expect(day14?.bookmarked).toBe(false);
  });
  it('stats, word count, filters and export are derived from loaded entries', () => {
    expect(journalStats(entries, '2026-12-15')).toEqual({
      totalEntries: 3,
      daysWritten: 3,
      thisMonthEntries: 2,
      bookmarked: 1,
    });
    expect(journalWordCount(entries[0].text)).toBeGreaterThan(0);
    expect(filterJournalEntries(entries, { bookmarkedOnly: true }).map((e) => e.id)).toEqual(['a']);
    expect(filterJournalEntries(entries, { date: '2026-12-14' }).map((e) => e.id)).toEqual(['b']);
    const text = buildJournalExportText(entries);
    expect(text).toContain('## 2025-12-15');
    expect(text.indexOf('## 2025-12-15')).toBeLessThan(text.indexOf('## 2026-12-15'));
  });
  it('journal surfaces wire calendar/prompt/bookmark/export/lock, off stays off', () => {
    expect(JOURNAL_VIEW).toContain('data-journal-calendar');
    expect(JOURNAL_VIEW).toContain('data-journal-prompt');
    expect(JOURNAL_VIEW).toContain('data-journal-export');
    expect(JOURNAL_VIEW).toContain('JournalLockGate');
    expect(DAY_JOURNAL).toContain('JournalLockGate');
    expect(EDITOR).toContain('data-journal-place-input');
    // Opt-in default OFF wiring is untouched: panel/list mount only
    // while journalEnabled (App), entries owner-scoped (useJournal).
    expect(APP).toContain('{journalEnabled && (');
    expect(APP).toContain('journalLocked');
  });
});

describe('offline shell (v7.7.13)', () => {
  const SW = src('../../../public/sw.js');
  const MAIN = src('../../main.tsx');
  it('precaches every chunk with no i18nTables/versionHistory exclusion', () => {
    expect(SW).not.toContain("!name.includes('i18nTables')");
    expect(SW).not.toContain("!name.includes('versionHistory')");
    expect(SW).toContain('asset-manifest.json');
  });
  it('one bad icon or manifest fetch cannot kill the offline install', () => {
    expect(SW).toContain('Icons are best-effort per file');
    expect(SW).toContain('Manifest is best-effort');
    expect(SW).not.toContain("throw new Error('Precache: asset-manifest.json fetch failed')");
  });
  it('clones index.html response BEFORE reading its body (install must not reject)', () => {
    const cloneAt = SW.indexOf('const htmlRes = res.clone();');
    const textAt = SW.indexOf('const html = await res.text();');
    expect(cloneAt).toBeGreaterThan(-1);
    expect(cloneAt).toBeLessThan(textAt);
    expect(SW).toContain("cache.put('/index.html', htmlRes)");
    expect(SW).not.toContain("cache.put('/index.html', res.clone())");
  });
  it('version.json still bypasses the service worker entirely', () => {
    expect(SW).toContain("if (url.pathname === '/version.json')");
  });
  it('blur viewport reset keeps viewport-fit=cover (safe-area stays real)', () => {
    expect(MAIN).toContain('width=device-width, initial-scale=1.0, viewport-fit=cover, interactive-widget=resizes-content');
  });
});

describe('version agreement (v7.7.14)', () => {
  it('package, version.json, sw.js stamp and history agree: 7.7.14 / build 423', () => {
    const PKG = JSON.parse(src('../../../package.json'));
    const VJ = JSON.parse(src('../../../public/version.json'));
    const SW = src('../../../public/sw.js');
    expect(PKG.version).toBe('7.8.8');
    expect(CURRENT_APP_VERSION).toBe('v7.8.8');
    expect(CURRENT_BUILD_NUMBER).toBe(517);
    expect(VJ.version).toBe('v7.8.8');
    expect(VJ.buildNumber).toBe(517);
    // releasedAt is per-machine dynamic: presence + valid ISO only.
    expect(typeof VJ.releasedAt).toBe('string');
    expect(VJ.releasedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/);
    expect(Number.isNaN(Date.parse(VJ.releasedAt))).toBe(false);
    expect(SW).toContain("const APP_VERSION = 'v7.8.8';");
    const top = VERSION_HISTORY[0];
    expect(top.version).toBe('v7.8.8');
    expect(top.buildNumber).toBe(517);
    expect(top.changesMy).toEqual(VJ.changesMy);
    expect(top.changesEn).toEqual(VJ.changesEn);
    expect(top.changesMy).toHaveLength(3);
    expect(top.changesEn).toHaveLength(3);
    expect(JSON.stringify(top)).not.toContain('Admin');
    const prev = VERSION_HISTORY[95];
    expect(prev.version).toBe('v7.7.13');
    expect(prev.buildNumber).toBe(422);
  });
});

describe('Windows paths (v7.7.13)', () => {
  it('backslash paths normalise to slash paths', () => {
    expect(normalizeTestPath('src\\components\\JournalView.tsx')).toBe(
      'src/components/JournalView.tsx',
    );
    expect(normalizeTestPath('src\\lib\\layoutBand.ts')).toBe('src/lib/layoutBand.ts');
  });
});
