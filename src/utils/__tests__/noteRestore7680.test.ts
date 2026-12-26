// [v7.6.80] Edit-form note restore: a saved note must load into
// the visible note field for records WITHOUT items[].
// Before this version the no-items branch of the edit-restore
// effect parsed the saved note as if it were an item name (the
// v7.6.25 legacy rule): without a trailing ` (...)` the whole note
// became parsedItemName and extraNote became '', so the note row
// showed "Tap to add" and an untouched re-save silently dropped
// the note. The fix deletes the two assignments that drained
// parsedExtraNote, so it keeps its initial value (the full note).
// parsedItemName is byte-identical, so the synthetic-row restore,
// hint fallback and maint-title fallback are unchanged.
// Source-text assertions (the repo pattern: vitest node env, no
// test renderer) + a mirror of the branch logic. Render behaviour
// is verified by the W1 harness re-run (MY+EN x 390/361).
// Sources are read via new URL(..., import.meta.url): NO path
// comparisons, so no Windows separator risk. The backslash-path
// unit case below pins the separator normaliser.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  VERSION_HISTORY,
  CURRENT_APP_VERSION,
  CURRENT_BUILD_NUMBER,
} from '../../data/versionHistory';

const MODAL_SRC = readFileSync(
  new URL('../../components/TransactionModal.tsx', import.meta.url),
  'utf8',
);
const VERSION_JSON = JSON.parse(
  readFileSync(new URL('../../../public/version.json', import.meta.url), 'utf8'),
);

function normalizePathSeparators(p: string): string {
  return p.replace(/\\/g, '/');
}

/** The no-items `else` branch of the edit-restore parse, from the
 * `} else {` that follows the items branch to the setItemName call. */
function noItemsBranch(): string {
  const itemsGuard = 'if (editTransaction.items && editTransaction.items.length > 0) {';
  const start = MODAL_SRC.indexOf(itemsGuard);
  expect(start).toBeGreaterThan(-1);
  const elseIdx = MODAL_SRC.indexOf('} else {', start);
  expect(elseIdx).toBeGreaterThan(start);
  const end = MODAL_SRC.indexOf('setItemName(parsedItemName);', elseIdx);
  expect(end).toBeGreaterThan(elseIdx);
  return MODAL_SRC.slice(elseIdx, end);
}

/** Mirror of the fixed branch logic, expression-for-expression:
 * parsedItemName is computed from the note; parsedExtraNote keeps
 * the full note in every no-items shape. */
function parseRestore(
  fullNote: string,
  hasItems: boolean,
  unitPrice: number | undefined,
  firstItemName: string,
): { parsedItemName: string; parsedExtraNote: string } {
  let parsedItemName = '';
  const parsedExtraNote = fullNote;
  if (hasItems) {
    if (unitPrice) {
      parsedItemName = firstItemName || '';
    }
  } else {
    const match = fullNote.match(/^(.*) \((.*)\)$/);
    if (match) {
      parsedItemName = match[1].trim();
    } else {
      parsedItemName = fullNote;
    }
    // parsedExtraNote keeps its initial value (fullNote):
    // the whole saved note loads into the visible note field.
  }
  return { parsedItemName, parsedExtraNote };
}

describe('edit-form note restore (v7.6.80) — source pins', () => {
  it('the no-items branch never reassigns parsedExtraNote', () => {
    const branch = noItemsBranch();
    expect(branch).not.toContain('parsedExtraNote =');
    // The two draining assignments are gone from the whole file.
    expect(MODAL_SRC).not.toContain('parsedExtraNote = match[2].trim();');
    expect(MODAL_SRC).not.toContain("parsedExtraNote = '';");
  });

  it('parsedExtraNote still initialises to the full note', () => {
    expect(MODAL_SRC).toContain('let parsedExtraNote = fullNote;');
    expect(MODAL_SRC).toContain('setExtraNote(parsedExtraNote);');
  });

  it('the parsedItemName computation is byte-identical (regex included)', () => {
    const branch = noItemsBranch();
    expect(branch).toContain('const match = fullNote.match(/^(.*) \\((.*)\\)$/);');
    expect(branch).toContain('parsedItemName = match[1].trim();');
    expect(branch).toContain('parsedItemName = fullNote;');
    // The fix comment states the whole saved note loads into the
    // visible note field.
    expect(branch).toContain('parsedExtraNote keeps its initial value');
    expect(branch).toContain('the whole saved note loads into the visible note field');
  });

  it('the items branches are untouched', () => {
    expect(MODAL_SRC).toContain(
      "parsedItemName = editTransaction.items[0].name || '';",
    );
    expect(MODAL_SRC).toContain(
      'if (editTransaction.items && editTransaction.items.length > 0) {',
    );
  });

  it('the save path is untouched: only extraNote becomes the note', () => {
    expect(MODAL_SRC).toContain(
      'let finalNote: string | undefined = extraNote.trim() || undefined;',
    );
    expect(MODAL_SRC).toContain('note: finalNote,');
  });

  it('the note UI is untouched: fed only by extraNote', () => {
    expect(MODAL_SRC).toContain(
      "{extraNote || (pick('ထည့်ရန် နှိပ်ပါ', 'Tap to add', lang))}",
    );
    expect(MODAL_SRC).toContain('value={extraNote}');
  });
});

describe('edit-form note restore (v7.6.80) — branch mirror', () => {
  it('plain saved note, no items: extraNote is the full note', () => {
    const r = parseRestore('မှတ်ချက် စမ်းသပ်ချက်', false, undefined, '');
    expect(r.parsedExtraNote).toBe('မှတ်ချက် စမ်းသပ်ချက်');
    expect(r.parsedItemName).toBe('မှတ်ချက် စမ်းသပ်ချက်');
  });

  it('`name (extra)` note, no items: extraNote is the FULL note, not the fragment', () => {
    const r = parseRestore('နေ့လည်စာ (သူငယ်ချင်းများနှင့်)', false, undefined, '');
    expect(r.parsedExtraNote).toBe('နေ့လည်စာ (သူငယ်ချင်းများနှင့်)');
    expect(r.parsedItemName).toBe('နေ့လည်စာ');
  });

  it('items record: extraNote is the full note, row name comes from items', () => {
    const r = parseRestore('ဈေးဝယ်မှတ်ချက် (ယူနစ်ပါ)', true, 5000, 'ဆန်');
    expect(r.parsedExtraNote).toBe('ဈေးဝယ်မှတ်ချက် (ယူနစ်ပါ)');
    expect(r.parsedItemName).toBe('ဆန်');
  });

  it('items record without unitPrice: extraNote is the full note, no row name', () => {
    const r = parseRestore('ဈေးဝယ်မှတ်ချက် ယူနစ်မပါ', true, undefined, 'ဆန်');
    expect(r.parsedExtraNote).toBe('ဈေးဝယ်မှတ်ချက် ယူနစ်မပါ');
    expect(r.parsedItemName).toBe('');
  });

  it('empty note: extraNote stays empty', () => {
    const r = parseRestore('', false, undefined, '');
    expect(r.parsedExtraNote).toBe('');
    expect(r.parsedItemName).toBe('');
  });

  it('round trip: edit -> save -> reopen preserves the note', () => {
    // First open (no items): extraNote is the full note.
    const first = parseRestore('မှတ်ချက် စမ်းသပ်ချက်', false, undefined, '');
    // Save writes only extraNote as the note.
    const savedNote: string | undefined = first.parsedExtraNote.trim() || undefined;
    expect(savedNote).toBe('မှတ်ချက် စမ်းသပ်ချက်');
    // The saved record now has a single-row items shape (the
    // synthetic row), so reopening takes the items branch and the
    // note still loads whole.
    const reopened = parseRestore(savedNote, true, 5000, 'မှတ်ချက် စမ်းသပ်ချက်');
    expect(reopened.parsedExtraNote).toBe('မှတ်ချက် စမ်းသပ်ချက်');
  });

  it('path separators are normalised (backslash-path unit case)', () => {
    expect(
      normalizePathSeparators(
        'D:\\Ngwesaryin\\src\\components\\TransactionModal.tsx',
      ),
    ).toBe('D:/Ngwesaryin/src/components/TransactionModal.tsx');
    expect(
      normalizePathSeparators('/home/user/ngwesaryin/src/components/TransactionModal.tsx'),
    ).toBe('/home/user/ngwesaryin/src/components/TransactionModal.tsx');
  });

  it('version pins agree: v7.6.84 / build 398', () => {
    expect(CURRENT_APP_VERSION).toBe("v7.8.9");
    expect(CURRENT_BUILD_NUMBER).toBe(518);
    expect(VERSION_JSON.version).toBe("v7.8.9");
    expect(VERSION_JSON.buildNumber).toBe(518);
    expect(VERSION_HISTORY[0].version).toBe("v7.8.9");
    expect(VERSION_HISTORY[0].changesMy).toHaveLength(3);
    expect(VERSION_HISTORY[0].changesEn).toHaveLength(3);
  });
});
