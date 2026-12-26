// [v7.6.97] Bar pinning root fix: no non-visible overflow on html/body,
// the header is fixed with a matching-height spacer, and the bottom bar
// is byte-unchanged. These pins FAIL on the v7.6.96 tree (sticky header
// + html overflow-x: clip + translateZ bar-pin rules) and PASS on the
// fixed tree. Sources are read via new URL(..., import.meta.url): the
// only path handling is normalizeTestPath, which is itself pinned
// against a Windows backslash path below.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  CURRENT_APP_VERSION,
  CURRENT_BUILD_NUMBER,
  VERSION_HISTORY,
} from '../../data/versionHistory';

function normalizeTestPath(p: string): string {
  return p.replace(/\\/g, '/');
}
function src(rel: string): string {
  return readFileSync(new URL(normalizeTestPath(rel), import.meta.url), 'utf8').replace(/\r\n/g, '\n');
}
function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}
function ruleBody(css: string, selector: string): string | null {
  const m = new RegExp(selector.replace('.', '\\.') + '\\s*\\{([^}]*)\\}').exec(css);
  return m ? m[1] : null;
}

const CSS = stripComments(src('../../index.css'));
const NAVBAR = src('../../components/Navbar.tsx');
const APP = src('../../App.tsx');

describe('root overflow hazard removed (v7.6.97)', () => {
  it('index.css has no non-visible overflow on html or body', () => {
    expect(CSS).not.toContain('overflow-x: clip');
    expect(CSS).not.toContain('overflow: clip');
    // No standalone html/body rule may set any overflow.
    expect(/(^|[}\n])\s*(html|body)\s*\{[^}]*overflow\s*:/.test(CSS)).toBe(false);
    // The combined html/body/#root rule carries sizing only, no overflow.
    const combined = /html,\s*body,\s*#root\s*\{([^}]*)\}/.exec(CSS);
    expect(combined).not.toBeNull();
    expect(combined![1]).not.toContain('overflow');
  });
  it('no JS writes a permanent overflow onto the document element', () => {
    for (const file of [NAVBAR, APP, src('../../components/Sidebar.tsx'), src('../../components/TransactionModal.tsx'), src('../../components/vehicles/AddMaintenanceModal.tsx')]) {
      expect(file).not.toContain('document.documentElement.style.overflow');
    }
  });
  it('the only body overflow writes are temporary modal/drawer scroll locks that restore', () => {
    // Each lock site sets hidden while open AND restores '' on close.
    for (const file of [src('../../components/Sidebar.tsx'), src('../../components/TransactionModal.tsx'), src('../../components/vehicles/AddMaintenanceModal.tsx')]) {
      expect(file).toContain("document.body.style.overflow = 'hidden'");
      expect(file).toContain("document.body.style.overflow = ''");
    }
    expect(APP).not.toContain("document.body.style.overflow = 'hidden'");
    expect(NAVBAR).not.toContain("document.body.style.overflow = 'hidden'");
  });
  it('bar-pin classes are empty hooks: no position/transform rule remains in them', () => {
    expect(CSS).toContain('.bar-pin-top');
    expect(CSS).toContain('.bar-pin-bottom');
    const top = ruleBody(CSS, '.bar-pin-top');
    const bottom = ruleBody(CSS, '.bar-pin-bottom');
    expect(top).not.toBeNull();
    expect(bottom).not.toBeNull();
    for (const body of [top!, bottom!]) {
      expect(body).not.toContain('position');
      expect(body).not.toContain('transform');
      expect(body).not.toContain('translateZ');
    }
    expect(CSS).not.toContain('-webkit-sticky');
  });
  it('the WebKit root-overflow reason is recorded, with no stale blur claim', () => {
    const raw = src('../../index.css');
    expect(raw).toContain('WebKit Bug 160953');
    expect(raw).not.toContain('overflow-x: clip lives on html');
    expect(NAVBAR).not.toContain('the blur');
  });
});

describe('fixed header + spacer (v7.6.97)', () => {
  it('Navbar is fixed top-0 left-0 right-0 with z-50/bg-white/border/shadow unchanged', () => {
    expect(NAVBAR).toContain('fixed top-0 left-0 right-0 z-50 bg-white border-b border-slate-200/80 shadow-xs bar-pin-top pt-[env(safe-area-inset-top)]');
    expect(NAVBAR).not.toContain('sticky top-0');
  });
  it('the shell spacer reserves exactly the measured header height, before the banners', () => {
    // Measured in the harness, identical in MY/EN/TH/ZH at 360/390/768/1280:
    // 57px below sm, 73px at sm+ (header inner h-14/sm:h-18 + 1px border).
    // Explicit px: with Tailwind's border-box sizing, h-14 + border-b
    // would total 56px, 1px short of the header.
    expect(APP).toContain('<div aria-hidden="true" className="h-[calc(57px+env(safe-area-inset-top))] sm:h-[calc(73px+env(safe-area-inset-top))] shrink-0" />');
    // The spacer tracks the header's inner height classes + border.
    expect(NAVBAR).toContain('h-14 sm:h-18');
    // Spacer first in the shell, before the banners that sit above the
    // Navbar in flow — a fixed header would otherwise cover them.
    const spacerAt = APP.indexOf('aria-hidden="true" className="h-[calc(57px+env(safe-area-inset-top))]');
    const bannerAt = APP.indexOf('<QuotaExceededNotificationBanner');
    const navbarAt = APP.indexOf('<Navbar');
    expect(spacerAt).toBeGreaterThan(0);
    expect(bannerAt).toBeGreaterThan(spacerAt);
    expect(navbarAt).toBeGreaterThan(bannerAt);
  });
  it('main keeps its own padding untouched (the spacer, not main, carries the offset)', () => {
    // [v7.7.4] the wrapper fills the screen width (no 1440 cap) and carries the
    // left rail; main itself is full-width inside it, padding untouched.
    expect(APP).toContain('<div className="flex-1 w-full flex items-start">');
    expect(APP).toContain('<main className="flex-1 w-full mx-auto px-4 sm:px-6 lg:px-8 py-4" onTouchStart={handleMainTouchStart} onTouchEnd={handleMainTouchEnd}>');
  });
});

describe('bottom bar byte-unchanged (v7.6.97)', () => {
  it('the bottom-bar element keeps its exact fixed positioning and styling', () => {
    const line = 'fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-40 w-[94%] max-w-md bar-pin-bottom';
    expect(APP).toContain(line);
    expect(APP.split('bar-pin-bottom').length - 1).toBe(1);
  });
});

describe('version agreement (v7.6.97)', () => {
  it('package, version.json, sw.js stamp and history agree: 7.7.6 / build 420', () => {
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
    expect(top.changesTh).toEqual([]);
    expect(top.changesZh).toEqual([]);
    expect(JSON.stringify(top)).not.toContain('Admin');
  });
  it('the demoted v7.6.96 entry keeps its bullets verbatim at index 5', () => {
    const prev = VERSION_HISTORY[101];
    expect(prev.version).toBe('v7.7.2');
    expect(prev.buildNumber).toBe(416);
    expect(prev.releaseDate).toBe('2026-12-14');
    expect(prev.titleEn).toBe('Cleanup fixes — PIN, wallet-delete warning and the Back button');
    expect(prev.changesMy).toHaveLength(8);
    expect(prev.changesEn).toHaveLength(8);
    expect(prev.changesMy[0]).toContain('Guest PIN');
    expect(prev.changesTh).toEqual([]);
    expect(prev.changesZh).toEqual([]);
    expect(JSON.stringify(prev)).not.toContain('Admin');
  });
});

describe('Windows paths (v7.6.97)', () => {
  it('backslash paths normalise to slash paths', () => {
    expect(normalizeTestPath('src\\components\\Navbar.tsx')).toBe('src/components/Navbar.tsx');
    expect(normalizeTestPath('src\\index.css')).toBe('src/index.css');
  });
});
