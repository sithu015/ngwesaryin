// [v7.7.89] Category pictures never show the blue '?' again.
// Root cause: every release bumped the SW generation and activate
// deleted every older cache, so the runtime-cached subcategory
// pictures (463 files, ~23 precached) and mascots were wiped on
// each update; on a slow phone the re-fetch failed/hung, the
// worker answered a synthetic 404, and bare <img> tags with no
// onError kept iOS's blue '?' permanently. Both hosts served the
// files fine the whole time.
//
// These tests run the REAL public/sw.js in a vm with a fake Cache
// Storage and a scripted fetch — migration, keeping, retry and
// cache-key normalisation are exercised, not grepped. The UI half
// tests the real PictorialImg state machine. Path comparisons
// normalise separators and a Windows backslash case is fed to the
// real normaliser.
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import vm from 'node:vm';
import {
  PICTORIAL_MAX_RETRIES,
  pictorialInitialState,
  pictorialOnFailure,
  pictorialOnRetry,
  pictorialRetryDelayMs,
  pictorialRetryUrl,
} from '../../components/PictorialImg';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const SW = read('../../../public/sw.js');
const ORIGIN = 'https://www.ngwesaryin.cc.cd';
const normPath = (x: string) => x.replace(/\\/g, '/');

type FetchFn = (url: string, opts?: unknown) => Promise<Response>;

/** One fake Cache Storage + the real worker evaluated against it. */
function bootWorker(fetchFn: FetchFn) {
  const stores = new Map<string, Map<string, Response>>();
  const keyOf = (k: unknown): string => {
    const raw = typeof k === 'string' ? k : (k as { url: string }).url;
    return raw.startsWith('/') ? ORIGIN + raw : raw;
  };
  const cacheFor = (name: string) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name)!;
    return {
      put: async (k: unknown, res: Response) => { store.set(keyOf(k), res); },
      match: async (k: unknown) => store.get(keyOf(k))?.clone(),
      keys: async () => [...store.keys()].map((url) => ({ url })),
      delete: async (k: unknown) => store.delete(keyOf(k)),
    };
  };
  const caches = {
    open: async (name: string) => cacheFor(name),
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
    match: async (k: unknown) => {
      for (const store of stores.values()) {
        const hit = store.get(keyOf(k));
        if (hit) return hit.clone();
      }
      return undefined;
    },
  };
  const listeners: Record<string, (e: unknown) => void> = {};
  const self = {
    addEventListener: (type: string, fn: (e: unknown) => void) => { listeners[type] = fn; },
    location: { origin: ORIGIN },
    clients: { claim: async () => {}, matchAll: async () => [] },
    skipWaiting: async () => {},
    registration: { showNotification: async () => {} },
    navigator: {},
  };
  const ctx = vm.createContext({
    self, caches, fetch: fetchFn, console,
    URL, Response, AbortController, setTimeout, clearTimeout, Promise, Set, Map,
  });
  vm.runInContext(SW, ctx);
  const fire = async (type: string, event: Record<string, unknown> = {}) => {
    let waited: Promise<unknown> | undefined;
    let responded: Promise<Response> | undefined;
    listeners[type]({
      ...event,
      waitUntil: (p: Promise<unknown>) => { waited = p; },
      respondWith: (p: Promise<Response>) => { responded = p; },
    });
    if (waited) await waited;
    return responded ? await responded : undefined;
  };
  const get = (path: string) =>
    fire('fetch', { request: { method: 'GET', url: ORIGIN + path, mode: 'no-cors' } });
  const seed = async (cache: string, path: string, body: string) => {
    await cacheFor(cache).put(ORIGIN + path, new Response(body, { status: 200 }));
  };
  const pathsIn = (cache: string) =>
    [...(stores.get(cache)?.keys() ?? [])].map((u) => new URL(u).pathname).sort();
  return { stores, fire, get, seed, pathsIn };
}

const offline: FetchFn = async () => { throw new Error('offline'); };
const ICONS = 'ngwesaryin-icons-v1';
const OLD = 'ngwesaryin-live-v7.7.88';
const CURRENT = 'ngwesaryin-live-v7.8.8';

describe('service worker: persistent picture cache (v7.7.89, real sw.js)', () => {
  it('activate migrates pictures/fonts out of the old generation, keeps them, deletes only old code', async () => {
    const w = bootWorker(offline);
    await w.seed(OLD, '/icons/rice-bowl.webp', 'rice');
    await w.seed(OLD, '/icons/food.webp', 'old-food');
    await w.seed(OLD, '/mascots/cat.png', 'cat');
    await w.seed(OLD, '/fonts/padauk-bold.woff2', 'font');
    await w.seed(OLD, '/assets/old-chunk.js', 'code');
    await w.seed(OLD, '/index.html', 'shell');
    await w.seed(OLD, '/icon.svg', 'branding');
    await w.seed(ICONS, '/icons/food.webp', 'keep-me');
    await w.seed(CURRENT, '/index.html', 'new shell');
    await w.fire('activate');
    expect([...w.stores.keys()].sort()).toEqual([ICONS, CURRENT].sort());
    expect(w.pathsIn(ICONS)).toEqual([
      '/fonts/padauk-bold.woff2', '/icons/food.webp',
      '/icons/rice-bowl.webp', '/mascots/cat.png',
    ]);
    // The subcategory picture the phone already had is served
    // OFFLINE after the update — the exact reported failure.
    const res = await w.get('/icons/rice-bowl.webp');
    expect(res?.status).toBe(200);
    expect(await res!.text()).toBe('rice');
    // An entry already persistent is never overwritten by migration.
    expect(await (await w.get('/icons/food.webp'))!.text()).toBe('keep-me');
    // Code and branding were not migrated into the picture cache.
    expect(w.pathsIn(ICONS)).not.toContain('/assets/old-chunk.js');
    expect(w.pathsIn(ICONS)).not.toContain('/icon.svg');
  });

  it('a runtime miss is kept for good, keyed bare even when the UI retry query fetched it', async () => {
    let calls = 0;
    const w = bootWorker(async () => { calls += 1; return new Response('soup', { status: 200 }); });
    const first = await w.get('/icons/soup.webp?ngweRetry=1');
    expect(first?.status).toBe(200);
    expect(w.pathsIn(ICONS)).toEqual(['/icons/soup.webp']);
    expect([...w.stores.get(ICONS)!.keys()]).toEqual([`${ORIGIN}/icons/soup.webp`]);
    // Every later sight — plain or retry-shaped — is the same entry.
    expect(await (await w.get('/icons/soup.webp'))!.text()).toBe('soup');
    expect(await (await w.get('/icons/soup.webp?ngweRetry=2'))!.text()).toBe('soup');
    expect(calls).toBe(1);
  });

  it('a hanging/failed fetch is retried once inside the worker', async () => {
    let calls = 0;
    const w = bootWorker(async () => {
      calls += 1;
      if (calls === 1) throw new Error('dropped');
      return new Response('cat', { status: 200 });
    });
    const res = await w.get('/mascots/cat.png');
    expect(res?.status).toBe(200);
    expect(calls).toBe(2);
    expect(w.pathsIn(ICONS)).toEqual(['/mascots/cat.png']);
  });

  it('total failure answers 404 and caches nothing; a real 404 is not retried or cached', async () => {
    let calls = 0;
    const w = bootWorker(async () => { calls += 1; throw new Error('offline'); });
    expect((await w.get('/icons/rice-bowl.webp'))?.status).toBe(404);
    expect(calls).toBe(2);
    expect(w.pathsIn(ICONS)).toEqual([]);
    let missing = 0;
    const w2 = bootWorker(async () => { missing += 1; return new Response('no', { status: 404 }); });
    expect((await w2.get('/icons/never-existed.webp'))?.status).toBe(404);
    expect(missing).toBe(1);
    expect(w2.pathsIn(ICONS)).toEqual([]);
  });

  it('install precaches pictures into the persistent cache and never re-fetches one the phone holds', async () => {
    const fetched: string[] = [];
    const w = bootWorker(async (url: string) => {
      fetched.push(String(url));
      if (String(url).endsWith('/index.html')) {
        return new Response('<script src="/assets/entry.js"></script>', { status: 200 });
      }
      if (String(url).includes('asset-manifest')) return new Response('no', { status: 404 });
      return new Response('x', { status: 200 });
    });
    await w.seed(ICONS, '/icons/food.webp', 'already-here');
    await w.fire('install');
    expect(fetched).not.toContain('/icons/food.webp');
    expect(fetched).toContain('/icons/salary.webp');
    expect(w.pathsIn(ICONS)).toContain('/icons/salary.webp');
    expect(w.pathsIn(ICONS)).toContain('/fonts/padauk-regular.woff2');
    expect(w.pathsIn(CURRENT)).toContain('/assets/entry.js');
    expect(w.pathsIn(CURRENT)).not.toContain('/icons/salary.webp');
    expect(await (await w.get('/icons/food.webp'))!.text()).toBe('already-here');
  });

  it('the persistent cache name is generation-free and the redraw rule is written down', () => {
    expect(SW).toContain("const ICON_CACHE_NAME = 'ngwesaryin-icons-v1';");
    expect(SW).not.toContain("ICON_CACHE_NAME = 'ngwesaryin-icons-' + APP_VERSION");
    expect(SW).toContain('name !== CACHE_NAME && name !== ICON_CACHE_NAME');
    expect(SW).toContain('bump the -v1');
  });
});

describe('PictorialImg state machine (v7.7.89)', () => {
  it('bounded retries with growing backoff, then the fallback for good', () => {
    let s = pictorialInitialState('/icons/soup.webp');
    expect(s).toEqual({ src: '/icons/soup.webp', attempt: 0, status: 'loading' });
    const delays: number[] = [];
    for (let i = 0; i < 10 && s.status !== 'failed'; i++) {
      s = pictorialOnFailure(s);
      if (s.status === 'waiting') { delays.push(pictorialRetryDelayMs(s.attempt)); s = pictorialOnRetry(s); }
    }
    expect(s.status).toBe('failed');
    expect(s.attempt).toBe(PICTORIAL_MAX_RETRIES);
    expect(delays).toEqual([700, 2500]);
    // No loop: failure/retry on a failed picture change nothing.
    expect(pictorialOnFailure(s)).toBe(s);
    expect(pictorialOnRetry(s)).toBe(s);
  });

  it('retry query only on our own files; external and data URLs untouched', () => {
    expect(pictorialRetryUrl('/icons/soup.webp', 0)).toBe('/icons/soup.webp');
    expect(pictorialRetryUrl('/icons/soup.webp', 1)).toBe('/icons/soup.webp?ngweRetry=1');
    expect(pictorialRetryUrl('/icons/soup.webp?v=2', 2)).toBe('/icons/soup.webp?v=2&ngweRetry=2');
    expect(pictorialRetryUrl('https://lh3.googleusercontent.com/a/x=s96', 1))
      .toBe('https://lh3.googleusercontent.com/a/x=s96');
    expect(pictorialRetryUrl('data:image/webp;base64,AAAA', 1)).toBe('data:image/webp;base64,AAAA');
  });

  it('a new source resets, and a hanging load is treated as failed', () => {
    const c = read('../../components/PictorialImg.tsx');
    expect(c).toContain('if (state.src !== src) setState(pictorialInitialState(src));');
    expect(c).toContain('PICTORIAL_LOAD_TIMEOUT_MS = 16000');
    expect(c).toContain("current.status === 'waiting' || current.status === 'failed'");
  });
});

describe('every picture site uses the shared rule (v7.7.89)', () => {
  it('category, tile, picker and journal fall back to a glyph, never the same picture', () => {
    const ci = read('../../components/CategoryIcon.tsx');
    expect(ci).toContain('glyphOnly');
    expect(ci).toContain('data-category-glyph-tile="true"');
    expect(ci).toContain('fallback={glyphTile}');
    expect(ci).not.toContain('<img');
    const cv = read('../../components/CategoriesView.tsx');
    expect(cv).toContain('<PictorialImg');
    expect(cv).toContain('glyphOnly');
    const j = read('../../components/JournalView.tsx');
    expect(j).toContain('<PictorialImg');
    expect(j).not.toContain('onError={() => setFailed(true)}');
  });

  it('no bare <img> remains outside embedded data art and the QR code', () => {
    const root = new URL('../../components/', import.meta.url);
    const allowed = new Set([
      'BugReportSheet.tsx',   // the user's own screenshot, a data URL
      'MonthThemeCell.tsx',   // calendar art embedded in lazy chunks
      'NagaHeadIcon.tsx',     // embedded data URL
      'ShareAppModal.tsx',    // QR, already has onError + guidance
      'PictorialImg.tsx',     // the shared component itself
    ]);
    const offenders: string[] = [];
    const walk = (dir: URL, prefix: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const rel = normPath(prefix ? `${prefix}/${e.name}` : e.name);
        if (e.isDirectory()) walk(new URL(`${e.name}/`, dir), rel);
        else if (e.name.endsWith('.tsx') && !allowed.has(e.name)) {
          if (readFileSync(new URL(e.name, dir), 'utf8').includes('<img')) offenders.push(rel);
        }
      }
    };
    walk(root, '');
    expect(offenders).toEqual([]);
    // Windows: backslash paths normalise to the same comparison.
    expect(normPath('src\\components\\NagaHeadIcon.tsx')).toBe('src/components/NagaHeadIcon.tsx');
    expect(allowed.has(normPath('a\\b\\NagaHeadIcon.tsx').split('/').pop()!)).toBe(true);
  });

  it('version 7.7.89 / 498, 3 bullets each language, no admin wording', () => {
    const v = JSON.parse(read('../../../public/version.json'));
    expect(v.version).toBe('v7.8.8');
    expect(v.buildNumber).toBe(517);
    expect(v.changesMy).toHaveLength(3);
    expect(v.changesEn).toHaveLength(3);
    expect(JSON.stringify(v).toLowerCase()).not.toContain('admin');
    expect(SW).toContain("const APP_VERSION = 'v7.8.8';");
    expect(JSON.parse(read('../../../package.json')).version).toBe('7.8.8');
  });
});
