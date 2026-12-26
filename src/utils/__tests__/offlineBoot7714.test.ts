// [v7.7.14] Offline/VPN boot: per-asset SW precache with timeouts,
// early SW registration, vault-hydration race, auth loading released
// before cloud profile sync, host-unreachable banner + alternate
// host. Pure-logic tests plus source-text pins (vitest node env, no
// test renderer). NO path comparisons: sources are read via
// new URL(..., import.meta.url); the one path-shaped case feeds
// Windows backslash paths into a normaliser directly.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { alternateHostUrl, shouldShowOfflineBanner } from '../hostReachability';
import {
  VERSION_HISTORY,
  CURRENT_APP_VERSION,
  CURRENT_BUILD_NUMBER,
} from '../../data/versionHistory';

const SW = readFileSync(new URL('../../../public/sw.js', import.meta.url), 'utf8');
const MAIN = readFileSync(new URL('../../main.tsx', import.meta.url), 'utf8');
const AUTH = readFileSync(
  new URL('../../context/AuthContext.tsx', import.meta.url),
  'utf8',
);
const APP = readFileSync(new URL('../../App.tsx', import.meta.url), 'utf8');
const STORAGE = readFileSync(new URL('../storage.ts', import.meta.url), 'utf8');
const PKG = JSON.parse(
  readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'),
);
const VJ = JSON.parse(
  readFileSync(new URL('../../../public/version.json', import.meta.url), 'utf8'),
);

describe('alternateHostUrl (v7.7.14)', () => {
  it('custom domain offers the pages.dev address', () => {
    expect(alternateHostUrl('www.ngwesaryin.cc.cd')).toBe(
      'https://ngwesaryin.pages.dev',
    );
    expect(alternateHostUrl('ngwesaryin.cc.cd')).toBe(
      'https://ngwesaryin.pages.dev',
    );
    expect(alternateHostUrl('app.ngwesaryin.cc.cd')).toBe(
      'https://ngwesaryin.pages.dev',
    );
  });
  it('pages.dev offers the custom domain', () => {
    expect(alternateHostUrl('ngwesaryin.pages.dev')).toBe(
      'https://www.ngwesaryin.cc.cd',
    );
  });
  it('no guidance link on local/preview hosts', () => {
    expect(alternateHostUrl('localhost')).toBeNull();
    expect(alternateHostUrl('127.0.0.1')).toBeNull();
    expect(alternateHostUrl('preview.example.com')).toBeNull();
    expect(alternateHostUrl('')).toBeNull();
    expect(alternateHostUrl(undefined)).toBeNull();
  });
});

describe('shouldShowOfflineBanner (v7.7.14)', () => {
  it('shows when offline', () => {
    expect(shouldShowOfflineBanner({ isOnline: false, hostUnreachable: false })).toBe(true);
  });
  it('shows when online but host unreachable (blocked-host case)', () => {
    expect(shouldShowOfflineBanner({ isOnline: true, hostUnreachable: true })).toBe(true);
  });
  it('hidden when online and host reachable', () => {
    expect(shouldShowOfflineBanner({ isOnline: true, hostUnreachable: false })).toBe(false);
  });
});

describe('service worker resilient precache (v7.7.14)', () => {
  it('no atomic addAll anywhere', () => {
    expect(SW).not.toContain('cache.addAll');
    expect(SW).not.toContain('.addAll(');
  });
  it('every install fetch is time-bounded', () => {
    expect(SW).toContain('function fetchWithTimeout(url, timeoutMs)');
    expect(SW).toContain("fetchWithTimeout('/index.html', 10000)");
    expect(SW).toContain("fetchWithTimeout('/asset-manifest.json', 6000)");
    expect(SW).toContain('fetchWithTimeout(url, 12000)');
    const install = SW.slice(
      SW.indexOf("addEventListener('install'"),
      SW.indexOf("addEventListener('activate'"),
    );
    // No unbounded fetch( in install except through the helper.
    expect(install).not.toMatch(/(^|[^a-zA-Z])fetch\(/);
  });
  it('only the entry shell is install-critical', () => {
    expect(SW).toContain('const entryUrls = new Set');
    expect(SW).toContain('entryUrls.add(p)');
    expect(SW).toContain("throw new Error('Precache: entry asset failed: ' + url)");
    expect(SW).toContain('precacheMisses');
  });
  it('per-asset precache retries once', () => {
    expect(SW).toContain('async function precacheOne(url, targetCache)'); // [v7.7.90] target = generation or persistent picture cache
    expect(SW).toContain('for (let attempt = 0; attempt < 2; attempt++)');
  });
  it('navigation matches cached shell ignoring query string', () => {
    expect(SW).toContain('{ ignoreSearch: true }');
  });
  it('version.json still bypasses the worker', () => {
    expect(SW).toContain("if (url.pathname === '/version.json')");
  });
  it('stamp matches the release', () => {
    expect(SW).toContain("const APP_VERSION = 'v7.8.9';");
  });
});

describe('boot never waits on network/IDB (v7.7.14)', () => {
  it('SW registers early, not on window load + 2.5s', () => {
    expect(MAIN).not.toContain("window.addEventListener('load'");
    expect(MAIN).not.toContain('}, 2500);');
    expect(MAIN).toContain('}, 500);');
    expect(MAIN).toContain(".register('/sw.js')");
  });
  it('vault hydration is raced against 1.5s before mount', () => {
    expect(MAIN).toContain('setTimeout(mountOnce, 1500)');
    expect(MAIN).toContain('hydrateEncryptedStorageVault()');
  });
  it('late vault hydration re-broadcasts the scope for re-read', () => {
    expect(STORAGE).toContain('[v7.7.14] main.tsx no longer waits');
    expect(STORAGE).toContain('STORAGE_SCOPE_CHANGED_EVENT');
  });
  it('auth releases loading before cloud profile sync', () => {
    const release = AUTH.indexOf('// [v7.7.14] Release the loading gate');
    const profileSync = AUTH.indexOf('Syncing profile...');
    expect(release).toBeGreaterThan(-1);
    expect(profileSync).toBeGreaterThan(release);
    const between = AUTH.slice(release, profileSync);
    expect(between).toContain('setLoading(false);');
  });
  it('host-unreachable banner wired from the version probe', () => {
    expect(APP).toContain('const [hostUnreachable, setHostUnreachable]');
    expect(APP).toContain('setHostUnreachable(true)');
    expect(APP).toContain('setHostUnreachable(false)');
    expect(APP).toContain('shouldShowOfflineBanner({ isOnline, hostUnreachable })');
    expect(APP).toContain('alternateHostUrl()');
    // Calm wording only — never blame the user's connection/VPN.
    expect(APP).not.toContain('check your internet');
    expect(APP).not.toContain('VPN ကို');
  });
});

describe('version agreement (v7.7.14)', () => {
  it('package, version.json, sw stamp and history agree: 7.7.14 / build 423', () => {
    expect(PKG.version).toBe('7.8.9');
    expect(CURRENT_APP_VERSION).toBe('v7.8.9');
    expect(CURRENT_BUILD_NUMBER).toBe(518);
    expect(VJ.version).toBe('v7.8.9');
    expect(VJ.buildNumber).toBe(518);
    expect(typeof VJ.releasedAt).toBe('string');
    expect(VJ.releasedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/);
    const top = VERSION_HISTORY[0];
    expect(top.version).toBe('v7.8.9');
    expect(top.buildNumber).toBe(518);
    expect(top.changesMy).toEqual(VJ.changesMy);
    expect(top.changesEn).toEqual(VJ.changesEn);
    expect(JSON.stringify(top)).not.toContain('Admin');
    expect(VERSION_HISTORY[96].version).toBe('v7.7.13');
    expect(VERSION_HISTORY[96].buildNumber).toBe(422);
  });
});

describe('Windows paths (v7.7.14)', () => {
  const normalizeTestPath = (p: string) => p.split('\\').join('/');
  it('backslash paths normalise to slash paths', () => {
    expect(normalizeTestPath('src\\utils\\hostReachability.ts')).toBe(
      'src/utils/hostReachability.ts',
    );
    expect(normalizeTestPath('public\\sw.js')).toBe('public/sw.js');
  });
});
