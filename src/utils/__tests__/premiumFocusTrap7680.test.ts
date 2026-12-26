// [v7.6.80] Premium dialog focus trap: while the dialog is
// open, keyboard focus must stay inside it. Before this version
// PremiumModal had no focus management at all — no role, no
// aria-modal, no initial focus, no Tab wrap, no focus restore —
// so Tab/Shift+Tab walked straight out to background controls.
// The fix is local to PremiumModal.tsx, with zero visual change:
// dialog semantics + a ref on the overlay root, and one useEffect
// on isOpen that saves the opener, focuses the first focusable
// element, wraps Tab at both ends, and restores focus on close
// only if focus is still inside (or was lost with the dialog).
// EXPLICITLY NOT built: Escape-to-close, overlay-click-to-close,
// any other dialog, any tabIndex/styling change, literal `inert`
// on the background (needs a second-file App.tsx change — an open
// parent decision, flagged in the builder report).
// Source-text assertions (the repo pattern: vitest node env, no
// test renderer). Behaviour is verified by the W2 CDP re-probe
// (MY+EN x 390/361, all tabs). Sources are read via
// new URL(..., import.meta.url): NO path comparisons, so no
// Windows separator risk. The backslash-path unit case below pins
// the separator normaliser.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  VERSION_HISTORY,
  CURRENT_APP_VERSION,
  CURRENT_BUILD_NUMBER,
} from '../../data/versionHistory';

const MODAL_SRC = readFileSync(
  new URL('../../components/PremiumModal.tsx', import.meta.url),
  'utf8',
);
const VERSION_JSON = JSON.parse(
  readFileSync(new URL('../../../public/version.json', import.meta.url), 'utf8'),
);

function normalizePathSeparators(p: string): string {
  return p.replace(/\\/g, '/');
}

/** The overlay root line: the div carrying `fixed inset-0 z-50`. */
function overlayLine(): string {
  const lines = MODAL_SRC.split('\n');
  const idx = lines.findIndex((l) => l.includes('fixed inset-0 z-50'));
  expect(idx).toBeGreaterThan(-1);
  return lines[idx];
}

/** The focus-trap effect: the useEffect block that mentions the
 * Tab key, from its `useEffect` to the closing `}, [isOpen]);`. */
function trapEffect(): string {
  const marker = "if (e.key !== 'Tab') return;";
  const keyIdx = MODAL_SRC.indexOf(marker);
  expect(keyIdx).toBeGreaterThan(-1);
  const start = MODAL_SRC.lastIndexOf('useEffect(() => {', keyIdx);
  expect(start).toBeGreaterThan(-1);
  const end = MODAL_SRC.indexOf('}, [isOpen]);', keyIdx);
  expect(end).toBeGreaterThan(keyIdx);
  return MODAL_SRC.slice(start, end);
}

describe('Premium dialog focus trap (v7.6.80) — dialog semantics', () => {
  it('useRef is imported and a dialog ref is declared', () => {
    expect(MODAL_SRC).toContain(
      'import React, { useState, useEffect, useRef } from \'react\';',
    );
    expect(MODAL_SRC).toContain('const dialogRef = useRef<HTMLDivElement>(null);');
  });

  it('the overlay root carries role, aria-modal, aria-label and the ref, with the class string unchanged', () => {
    const line = overlayLine();
    expect(line).toContain('ref={dialogRef}');
    expect(line).toContain('role="dialog"');
    expect(line).toContain('aria-modal="true"');
    expect(line).toContain(
      "aria-label={pick('ငွေစာရင်း Premium ဝန်ဆောင်မှု', 'NgweSarYin Premium Membership', lang)}",
    );
    // Byte-identical class list: zero visual change.
    expect(line).toContain(
      'className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto overflow-x-hidden animate-fadeIn"',
    );
    // Backdrop click stays a no-op: no click handler on the root.
    expect(line).not.toContain('onClick');
  });

  it('the aria-label reuses the already-rendered heading text, no new copy', () => {
    expect(MODAL_SRC).toContain(
      "{pick('ငွေစာရင်း Premium ဝန်ဆောင်မှု', 'NgweSarYin Premium Membership', lang)}",
    );
  });
});

describe('Premium dialog focus trap (v7.6.80) — trap effect', () => {
  it('one effect on isOpen saves the opener and focuses the first focusable element', () => {
    const effect = trapEffect();
    expect(effect).toContain('const previouslyFocused = document.activeElement');
    expect(effect).toContain('dialogRef.current');
    expect(effect).toContain('getFocusable()');
    expect(effect).toContain('.focus()');
  });

  it('the keydown handler wraps Tab at both ends and ignores other keys', () => {
    const effect = trapEffect();
    expect(effect).toContain("if (e.key !== 'Tab') return;");
    expect(effect).toContain('addEventListener(\'keydown\'');
    // Standard focusable selector, visible only.
    expect(effect).toContain('a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])');
    expect(effect).toContain('getClientRects().length');
    // Shift+Tab on first -> last; Tab on last -> first.
    expect(effect).toContain('e.shiftKey && document.activeElement === first');
    expect(effect).toContain('!e.shiftKey && document.activeElement === last');
    expect(effect).toContain('e.preventDefault();');
    expect(effect).toContain('last.focus();');
    expect(effect).toContain('first.focus();');
  });

  it('cleanup removes the listener and restores focus only when focus was not moved elsewhere', () => {
    const effect = trapEffect();
    expect(effect).toContain("removeEventListener('keydown'");
    // Guarded restore: the saved element is focused only when
    // focus is still inside the dialog or was lost with it (BODY
    // after unmount) — never yanked from a live outside element.
    expect(effect).toContain('dialog.contains(document.activeElement)');
    expect(effect).toContain('document.activeElement === document.body');
    expect(effect).toContain('previouslyFocused?.focus?.()');
  });

  it('the trap effect sits next to the existing contact-info effect and runs on isOpen', () => {
    expect(MODAL_SRC).toContain('fetchContactInfo()');
    // The version comment heads the effect (above its useEffect
    // line, so outside the trapEffect slice): it must precede the
    // effect, and the effect must close on [isOpen].
    const commentIdx = MODAL_SRC.indexOf('[v7.6.80] Focus trap');
    expect(commentIdx).toBeGreaterThan(-1);
    expect(commentIdx).toBeLessThan(MODAL_SRC.indexOf("if (e.key !== 'Tab') return;"));
    expect(trapEffect()).toContain('dialogRef.current');
  });
});

describe('Premium dialog focus trap (v7.6.80) — explicitly excluded', () => {
  it('no Escape-to-close handler exists', () => {
    expect(MODAL_SRC).not.toContain('Escape');
  });

  it('no literal inert, no tabIndex change, no autoFocus', () => {
    expect(MODAL_SRC).not.toContain('inert');
    expect(MODAL_SRC).not.toContain('tabIndex');
    expect(MODAL_SRC).not.toContain('autoFocus');
  });

  it('path separators are normalised (backslash-path unit case)', () => {
    expect(
      normalizePathSeparators(
        'D:\\Ngwesaryin\\src\\components\\PremiumModal.tsx',
      ),
    ).toBe('D:/Ngwesaryin/src/components/PremiumModal.tsx');
    expect(
      normalizePathSeparators('/home/user/ngwesaryin/src/components/PremiumModal.tsx'),
    ).toBe('/home/user/ngwesaryin/src/components/PremiumModal.tsx');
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
