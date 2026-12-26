// [v7.6.66] This worker script MUST change bytes on every release:
// browsers detect a service-worker update ONLY by byte-comparing
// this file with the installed copy. From v7.6.34 to v7.6.65 the
// CACHE_NAME below stayed frozen at one value and this file was
// byte-identical across releases, so reg.update() never found a
// new worker and the in-app Update could never complete — the
// phone stayed on the old build forever, and the fallback plain
// reload re-served the cached old shell. APP_VERSION is bumped
// with every release (same commit as versionHistory.ts and
// version.json); swVersionStamp7666.test.ts fails the build if
// the release version advances without this file changing.
// [phase3.1] Service Worker byte bump so PWA clients refresh Phase 3.1 chunks atomically.
// [phase4] Service Worker byte bump so PWA clients refresh Phase 4 lazy chunks & dialogs atomically.
// [phase5] Service Worker byte bump so PWA clients refresh Phase 5 unified identity & UUID v4 chunks atomically.
// [phase5.1] Service Worker byte bump & /__/auth/* passthrough for first-party ngwesaryin authDomain.
// [phase5.2] Service Worker byte bump so PWA clients refresh deleteAccount tombstones cleanup.
// [phase5.3] Service Worker byte bump for 90-day account deletion policy, solo shared workspace delete, and reactivation flow.
// [phase6] Service Worker byte bump & /api/ passkey passthrough for WebAuthn login + save-login persistence.
// [phase6.1] Service Worker byte bump so passive Conditional UI keeps Passkey/Google buttons enabled.
// [phase6.2] Service Worker byte bump so iOS Safari ignores cross-origin/extension Script error.
// [phase6.3] Service Worker byte bump: batched precache & non-blocking Google Fonts for iOS Standalone PWA.
// [phase7] Service Worker Web Push (push, notificationclick, pushsubscriptionchange) & badge support.
// [v7.6.89] Service Worker byte bump for the savings-pot, sub-category, fill-details and merge-all release.
// [v7.6.92] Service Worker byte bump for the statement Smart Filters release.
// [v7.6.94] Service Worker byte bump for the icon picker tabs release.
// [v7.6.96] Service Worker byte bump for the entry-form savings-pot picker and reconcile direction pill release.
// [v7.6.97] Service Worker byte bump for the bar pinning root fix release.
// [v7.7.0] Service Worker byte bump for the Smart Calendar overlays and opt-in Daily Notes release.
// [v7.7.2] Service Worker byte bump for the cleanup release (auth honesty, wallet-delete warning, back button, single-language labels).
// [phase8] Unwrapped Passkey errors, stale asset prune, and modular localization.
// [phase9-phase10] SettingsView 4-tab hub, auto locale, role-separated onboarding & help.
// [phase12-phase14] Royal Violet & Gold design system, Smart Myanmar Units, Flow UX upgrades & /privacy passthrough.
// [v7.7.3] Service Worker byte bump for the big-screen column layout.
// [v7.7.3+pg-prod] Service Worker byte bump so PWA clients refresh PostgreSQL 17.6 + AES-256-GCM IndexedDB vault chunks atomically.
// [v7.7.5] Service Worker byte bump for WiseFlow batch 2.
// [v7.7.5+debt-motion-a] Service Worker byte bump so PWA clients refresh Debt Receivable/Payable sync fix & Motion UI Phase A chunks atomically.
// [v7.7.5+motion-b-icons] Service Worker byte bump so PWA clients refresh Motion UI Phase B bottom nav, mascot icons & hold-to-confirm chunks atomically.
// [v7.7.5+e2e-fix] Service Worker byte bump: debt type wire mapping, nav pill measure, FAB radial portal, category tile contrast, badges doll on mobile.
// [v7.7.11] Service Worker byte bump for calendar/day-journal update.
// [v7.7.12] Offline fix: precache EVERY chunk (i18nTables and
// versionHistory were excluded, so a first load before the
// worker controlled the page left them uncached and offline
// boot died on a 408); a manifest/icon failure no longer kills
// the whole install (offline shell must survive one bad asset).
// [v7.7.14] Offline/VPN fix: precache is per-asset with timeouts.
// Only the entry shell (index.html + the JS/CSS it references) is
// install-critical; every other asset is best-effort with one
// retry, so one failed/hanging file can no longer kill the whole
// install and leave the app with no offline mode. Navigation is
// cache-first ignoring the query string, so shortcut/tab URLs
// open from cache instead of hanging on a blocked network.
// [v7.7.68] Ordered ledger queue & proactive auth lock release bump.
// [v7.7.69] Pinned bars & automatic sync release bump.
// [v7.7.71] Foreign wallet ownership fix release bump.
// [v7.7.72] Journal/planner auto-refresh + journal token race release bump.
// [v7.7.73] Planner calendar + Smart Calendar plans release bump.
// [v7.7.77] Naga picture on its chip, cells arrow only release bump.
// [v7.7.78] Pyit-taing-htaung beside safe-to-spend release bump.
// [v7.7.79] Synced only when the cloud confirms release bump.
// [v7.7.80] Calm snow caps and calendar month themes release bump.
// [v7.7.81] Snow caps attached to the cards, no scroll jitter release bump.
// [v7.7.82] Whole-calendar month theme, clean cells release bump.
// [v7.7.83] Offline delete flushes on reconnect, honest cached pull release bump.
// [v7.7.84] Visible calendar background shading release bump.
// [v7.7.85] Twelve creative calendar months release bump.
// [v7.7.87] SEO canonical/robots/sitemap release bump.
// [v7.7.88] Snow option B release bump.
// [v7.7.89] Persistent picture cache, no broken icons release bump.
// [v7.7.92] Sync residual: dead-letter coalesce, stamp-after-live, honest pull state release bump.
// [v7.7.93] Idempotency double-middleware fix release bump.
// [v7.7.94] Shared wallet adder name release bump.
// [v7.7.98] Thai/Chinese template format fix release bump.
const APP_VERSION = 'v7.8.8';
const CACHE_NAME = 'ngwesaryin-live-' + APP_VERSION;
// [v7.6.34] ATOMIC GENERATIONS — bump CACHE_NAME on EVERY release.
// A new worker activates only after it has precached the COMPLETE
// build (index.html + every hashed JS/CSS asset it references). The
// previous generation keeps serving until then, so a new deploy
// plus a slow/offline load can never leave a newer index.html
// cached with its chunks missing. The old worker did exactly
// that: network-first with a 1.5s timeout cached whatever
// index.html arrived, then answered HTTP 408 for the new chunk
// whose fetch timed out — the app never booted, and the poisoned
// pairing persisted in the cache (loading screen forever, even
// fully offline).

// [v7.7.89] PERSISTENT PICTURE CACHE — the blue-'?' fix. The atomic
// generations above are right for CODE, but activate used to delete
// every older cache whole, and the category pictures lived in the
// generation cache: only ~23 core icons are precached, the other
// ~440 (subcategory pictures, 463 files / 3.3 MB in all) and the
// mascots were runtime-cached on first sight — so EVERY update
// wiped every picture the phone had already downloaded. Four
// updates in about a day (85, 86, 87, 88), then a slow phone
// connection: the re-fetches failed or hung, the static branch
// answered a synthetic 404, and the bare <img> tags showed iOS's
// blue '?' all over Records. The files on both hosts were fine
// the whole time; the phone had been made to throw its copies away.
//
// Pictures and fonts are unhashed and stable, so they do not belong
// to a code generation at all: /icons/, /mascots/ and /fonts/ live
// in this one cache, which activate always KEEPS, after first
// migrating any such entries out of the old generations (so a
// phone updating from v7.7.88 keeps the pictures it already has).
// Calendar month art needs none of this — it is embedded in its
// lazy JS chunks, precached with the code. Branding (/icon.svg,
// the PWA PNGs) deliberately stays per-generation so a new app
// icon can never be masked by this cache. RULE: if a picture or
// font file is ever redrawn under the SAME filename, bump the -v1
// suffix here in that release, or phones will keep the old art.
const ICON_CACHE_NAME = 'ngwesaryin-icons-v1';
const PERSISTENT_PREFIXES = ['/icons/', '/mascots/', '/fonts/'];

function isPersistentAsset(pathname) {
  return PERSISTENT_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

// The UI retries a failed picture with a ?ngweRetry=N query
// (PictorialImg.tsx). The cache key is always the bare file URL,
// so retries hit the same entry and can never pollute the cache
// with one duplicate per attempt.
function persistentCacheKey(url) {
  return url.origin + url.pathname;
}

// [v7.7.89] Copy every persistent picture/font out of the older
// generation caches before activate deletes them. Best-effort per
// entry and per cache: a migration failure must never block the
// new worker from activating (the runtime cache refills online,
// and the UI shows a glyph tile meanwhile, never a broken mark).
// An entry already in the persistent cache is never overwritten.
async function migratePersistentAssets() {
  const iconCache = await caches.open(ICON_CACHE_NAME);
  const have = new Set();
  for (const req of await iconCache.keys()) {
    try { have.add(new URL(req.url).pathname); } catch (e) { /* ignore */ }
  }
  for (const name of await caches.keys()) {
    if (name === ICON_CACHE_NAME) continue;
    try {
      const old = await caches.open(name);
      for (const req of await old.keys()) {
        try {
          const url = new URL(req.url);
          if (!isPersistentAsset(url.pathname) || have.has(url.pathname)) continue;
          const res = await old.match(req);
          if (res) {
            await iconCache.put(persistentCacheKey(url), res);
            have.add(url.pathname);
          }
        } catch (e) { /* one bad entry never stops the rest */ }
      }
    } catch (e) { /* one bad cache never stops the rest */ }
  }
}

const PRECACHE_ASSETS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/icon.svg',
  '/apple-touch-icon.png',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png',
  // [v7.6.63] Self-hosted Padauk for the Records balance card —
  // precached so the card renders offline on first sight.
  '/fonts/padauk-regular.woff2',
  '/fonts/padauk-bold.woff2',
  // [v7.6.64] Self-hosted Pyidaungsu for the Records balance card —
  // precached so the card renders offline on first sight.
  '/fonts/pyidaungsu-regular.woff2',
  '/fonts/pyidaungsu-bold.woff2',
  // Core category icons precached on install; remaining subcategory
  // icons are cached on demand (Cache-First) on first display so mobile
  // installs do not fetch 463 files up front.
  '/icons/salary.webp',
  '/icons/business.webp',
  '/icons/freelance.webp',
  '/icons/bonus.webp',
  '/icons/investment.webp',
  '/icons/income-other.webp',
  '/icons/transfer.webp',
  '/icons/reconcile.webp',
  '/icons/food.webp',
  '/icons/transport.webp',
  '/icons/vehicle.webp',
  '/icons/utilities.webp',
  '/icons/shopping.webp',
  '/icons/health.webp',
  '/icons/charity.webp',
  '/icons/entertainment.webp',
  '/icons/expense-other.webp',
  // [v7.7.42] Journal topic Colour pictures (health/charity above).
  '/icons/notebook.webp',
  '/icons/computer.webp',
  '/icons/photo-frame.webp',
  '/icons/oil-lamp.webp',
  '/icons/airplane.webp',
  '/icons/coins.webp',
];

// [v7.7.14] Every install fetch is time-bounded. A blocked
// connection usually HANGS instead of failing, so an unbounded
// fetch/addAll left the worker stuck in "installing" forever and
// offline mode never activated.
function fetchWithTimeout(url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(url, { cache: 'no-store', signal: controller.signal })
    .finally(() => clearTimeout(timer));
}

self.addEventListener('install', (event) => {
  // Do NOT skipWaiting() up front: this generation must be
  // complete before it can take over. Any failure rejects the
  // install, and the previous worker (with its complete cache)
  // keeps serving the previous build.
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const res = await fetchWithTimeout('/index.html', 10000);
      if (!res || !res.ok) {
        throw new Error('Precache: index.html fetch failed');
      }
      // [v7.7.12] Clone BEFORE reading the body: res.text() disturbs
      // it, so the old res.clone() at cache.put below threw a
      // TypeError and EVERY fresh install rejected — the worker
      // never activated, offline mode never existed, and the app
      // needed live network (VPN) on every open.
      const htmlRes = res.clone();
      const html = await res.text();
      const urls = new Set(PRECACHE_ASSETS);
      const entryUrls = new Set(['/index.html']);
      // Every hashed asset this build's index.html references.
      const re = /(?:src|href)="([^"]+)"/g;
      let m;
      while ((m = re.exec(html)) !== null) {
        const raw = m[1];
        if (!raw.startsWith('/')) continue;
        const p = raw.split('?')[0].split('#')[0];
        if (p.startsWith('/assets/') && (p.endsWith('.js') || p.endsWith('.css'))) {
          urls.add(p);
          entryUrls.add(p);
        }
      }
      urls.add('/index.html');
      // [v7.6.34] The build-time asset manifest covers EVERY chunk,
      // including lazy views: the app mounts all tab views (hidden)
      // on boot, so every lazy chunk is imported on every boot.
      // index.html alone only references the entry chunks — without
      // the manifest, a lazy chunk never visited online would 408
      // offline and trip the ErrorBoundary on boot.
      // [v7.7.12] Manifest is best-effort: if it cannot be fetched
      // (blocked/slow host), still precache the entry shell from
      // index.html instead of failing the whole install and
      // leaving the app with no offline mode at all.
      try {
        const manifestRes = await fetchWithTimeout('/asset-manifest.json', 6000);
        if (manifestRes && manifestRes.ok) {
          const manifest = await manifestRes.json();
          if (Array.isArray(manifest)) {
            manifest.forEach((name) => {
              if (
                typeof name === 'string' &&
                (name.endsWith('.js') || name.endsWith('.css'))
              ) {
                // [v7.7.12] No chunk exclusions: i18nTables and
                // versionHistory are imported on boot paths, so
                // excluding them broke offline boot.
                urls.add('/' + name.replace(/^\//, ''));
              }
            });
          }
        }
      } catch (e) { /* entry shell below still precaches */ }
      // [v7.7.14] Per-asset precache with timeouts, replacing the
      // atomic addAll batches: one failed or hanging asset used to
      // reject the WHOLE install (and delete the partial cache),
      // leaving no offline shell at all. Now only the entry shell
      // (index.html + the JS/CSS it references) is install-critical
      // — without it the cached page cannot boot, so its failure
      // still fails the install and the previous generation keeps
      // serving. Everything else (lazy chunks, fonts, manifest,
      // PWA images, icons) is best-effort with one retry; a miss
      // is filled by the runtime cache on the next online visit.
      const allUrls = [...urls];
      // [v7.7.89] Pictures and fonts precache into the PERSISTENT
      // cache, not this generation: the next update must not wipe
      // them, and a file the phone already holds is not fetched
      // again at all.
      const priorityUrls = allUrls.filter((u) => !isPersistentAsset(u));
      const iconUrls = allUrls.filter((u) => isPersistentAsset(u));
      const iconCache = await caches.open(ICON_CACHE_NAME);
      const BATCH_SIZE = 16;
      async function precacheOne(url, targetCache) {
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const assetRes = await fetchWithTimeout(url, 12000);
            if (assetRes && assetRes.ok) {
              await (targetCache || cache).put(url, assetRes);
              return true;
            }
          } catch (e) { /* retry once, then give up on this asset */ }
        }
        return false;
      }
      let precacheMisses = 0;
      for (let i = 0; i < priorityUrls.length; i += BATCH_SIZE) {
        const batch = priorityUrls.slice(i, i + BATCH_SIZE);
        // [v7.7.89] Arrow, never batch.map(precacheOne): map would
        // pass the index as targetCache and every asset after the
        // first would fail to precache (caught by the real-worker
        // test, iconsPersistent7789).
        const results = await Promise.all(batch.map((u) => precacheOne(u)));
        batch.forEach((url, idx) => {
          if (results[idx]) return;
          precacheMisses += 1;
          if (entryUrls.has(url)) {
            throw new Error('Precache: entry asset failed: ' + url);
          }
        });
      }
      // Icons are best-effort per file: one missing icon
      // on a host must not kill the offline shell install.
      // [v7.7.89] Already-downloaded pictures are skipped outright,
      // so an update on a slow connection fetches no picture twice.
      for (const iconUrl of iconUrls) {
        if (await iconCache.match(iconUrl)) continue;
        if (!(await precacheOne(iconUrl, iconCache))) precacheMisses += 1;
      }
      if (precacheMisses > 0) {
        console.warn('Precache: ' + precacheMisses +
          ' non-entry asset(s) skipped; runtime cache will fill them online.');
      }
      await Promise.all([
        cache.put('/index.html', htmlRes),
        fetchWithTimeout('/', 8000)
          .then((rootRes) => (rootRes && rootRes.ok ? cache.put('/', rootRes) : undefined))
          .catch(() => {}),
      ]);
      const existingKeys = await cache.keys();
      await Promise.all(
        existingKeys
          .filter((req) => {
            try {
              const p = new URL(req.url).pathname;
              return p.startsWith('/assets/') && !urls.has(p);
            } catch {
              return false;
            }
          })
          .map((req) => cache.delete(req)),
      );
      await self.skipWaiting();
    })().catch(async (err) => {
      console.warn('Precache failed — keeping the previous build:', err);
      // Drop any partial cache this failed install created, so no
      // half-cached generation lingers under this cache name.
      try { await caches.delete(CACHE_NAME); } catch {}
      throw err;
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    // [v7.7.89] Rescue the pictures/fonts out of the old
    // generations FIRST, then delete only the old CODE caches.
    // The persistent picture cache is kept across every update —
    // deleting it here was the whole blue-'?' bug.
    migratePersistentAssets()
      .catch(() => { /* best-effort: never block activation */ })
      .then(() => caches.keys())
      .then((cacheNames) => {
        return Promise.all(
          cacheNames
            .filter((name) => name !== CACHE_NAME && name !== ICON_CACHE_NAME)
            .map((name) => {
              console.log('Clearing old service worker cache:', name);
              return caches.delete(name);
            })
        );
      })
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;

  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  // [v7.6.51] Skip non-http(s) requests (e.g. chrome-extension://
  // requests from browser extensions): the Cache API rejects them
  // and cache.put throws an uncaught TypeError. Let them pass
  // through to the network untouched (no respondWith).
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return;
  }

  // Skip Firebase Auth, Firestore and GCP Cloud live sync calls
  if (
    url.hostname.includes('firestore.googleapis.com') ||
    url.hostname.includes('identitytoolkit.googleapis.com') ||
    url.hostname.includes('firebase') ||
    url.hostname.includes('google')
  ) {
    return;
  }

  // [v7.5.69] Never intercept the version check - /version.json must
  // always reach the network. The Cache-First branch below turns ANY
  // fetch failure into a synthetic 404, and iOS can hang the SW
  // fetch past the app's 5s timeout, so the check reported
  // "HTTP 404" (Android) / "Network timeout (5s)" (iOS) even with a
  // good connection. Returning here (no respondWith) lets the
  // browser fetch it directly from the server.
  if (url.pathname === '/version.json') {
    return;
  }

  // [phase13.2] Never intercept standalone public legal pages (/privacy, /privacy.html).
  if (url.pathname === '/privacy' || url.pathname === '/privacy.html') {
    return;
  }

  // [phase5.1] Never intercept Firebase first-party auth/init proxy routes (/__/auth/*, /__/firebase/*).
  if (url.pathname.startsWith('/__/') || url.pathname.startsWith('/api/')) {
    return;
  }

  // [v7.6.34] Cache-first for the app shell. The active generation
  // is complete by construction (see install), so the cached
  // index.html and its chunks always match. The fetch handler
  // NEVER overwrites the cached index.html: a new build arrives
  // only through a new worker generation, never through a stray
  // network response. A cache miss fetches from the network and
  // caches the result for hashed assets only (immutable by
  // content hash); HTML is never re-cached here.
  const isCodeOrHtml =
    request.mode === 'navigate' ||
    url.pathname.endsWith('.html') ||
    url.pathname.endsWith('.js') ||
    url.pathname.endsWith('.ts') ||
    url.pathname.endsWith('.tsx') ||
    url.pathname.endsWith('.css') ||
    url.pathname.startsWith('/src/') ||
    url.pathname.startsWith('/assets/');
  const isHtml =
    request.mode === 'navigate' ||
    url.pathname === '/' ||
    url.pathname.endsWith('.html');

  if (isCodeOrHtml) {
    event.respondWith(
      // [v7.7.14] Navigations match the cached shell ignoring the
      // query string (/?action=add-expense, /?tab=..., /?_updated=):
      // an exact-URL miss used to go to the network first and hang
      // there on a blocked connection despite a complete cache.
      caches.match(request, isHtml ? { ignoreSearch: true } : undefined).then((cachedResponse) => {
        if (cachedResponse) {
          return cachedResponse;
        }
        return fetch(request)
          .then((networkResponse) => {
            if (
              networkResponse &&
              networkResponse.status === 200 &&
              !isHtml &&
              url.origin === self.location.origin
            ) {
              const responseClone = networkResponse.clone();
              caches.open(CACHE_NAME).then((cache) => {
                cache.put(request, responseClone);
              }).catch(() => {});
            }
            return networkResponse;
          })
          .catch(() => {
            // Fallback to index.html for SPA routing
            if (request.mode === 'navigate') {
              return caches.match('/index.html').then((indexResponse) => {
                if (indexResponse) return indexResponse;
                return new Response('Network error and no cache available', {
                  status: 408,
                  headers: { 'Content-Type': 'text/plain' },
                });
              });
            }
            return new Response('Network error and no cache available', {
              status: 408,
              headers: { 'Content-Type': 'text/plain' },
            });
          });
      })
    );
    return;
  }

  // [v7.7.89] Persistent pictures and fonts: cache-first in the
  // cache no update deletes, keyed by the bare file URL (the UI's
  // retry query is normalised away). A miss is fetched with a
  // bounded wait and ONE retry — a hanging connection used to
  // leave the <img> blank or broken for that mount — and a good
  // response is kept for good. A real non-OK answer (a genuinely
  // missing file) is returned as it is, never cached; the UI then
  // shows its glyph tile and retries on its own backoff.
  if (url.origin === self.location.origin && isPersistentAsset(url.pathname)) {
    const key = persistentCacheKey(url);
    event.respondWith(
      caches.open(ICON_CACHE_NAME).then(async (iconCache) => {
        const cached = await iconCache.match(key);
        if (cached) return cached;
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const networkResponse = await fetchWithTimeout(request.url, 7000);
            if (networkResponse && networkResponse.status === 200) {
              await iconCache.put(key, networkResponse.clone()).catch(() => {});
              return networkResponse;
            }
            if (networkResponse && networkResponse.status < 500) {
              return networkResponse;
            }
          } catch (e) { /* timeout or offline: one retry, then 404 */ }
        }
        return new Response('Offline resource not available', {
          status: 404,
          headers: { 'Content-Type': 'text/plain' },
        });
      })
    );
    return;
  }

  // Cache-First for static assets (images, fonts, icons)
  event.respondWith(
    caches.match(request).then((cachedResponse) => {
      if (cachedResponse) {
        return cachedResponse;
      }
      return fetch(request).then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200) {
          const responseClone = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(request, responseClone);
          });
        }
        return networkResponse;
      }).catch(() => {
        return new Response('Offline resource not available', {
          status: 404,
          headers: { 'Content-Type': 'text/plain' },
        });
      });
    })
  );
});

// [phase7] Web Push Notification handlers (closed-app & background delivery)
self.addEventListener('push', (event) => {
  let payload = {};
  try {
    if (event.data) {
      payload = event.data.json();
    }
  } catch {
    try {
      payload = { body: event.data ? event.data.text() : '' };
    } catch {
      payload = {};
    }
  }

  const title = payload.title || 'NgweSarYin';
  const body = payload.body || '';
  const tag = payload.tag || undefined;
  const actionTab = payload.actionTab || undefined;
  const openNotifications = Boolean(payload.openNotifications);
  const url = payload.url || (openNotifications ? '/?open=notifications' : actionTab ? `/?tab=${encodeURIComponent(actionTab)}` : '/');
  const badgeCount = typeof payload.badgeCount === 'number' ? payload.badgeCount : undefined;

  const showPromise = self.registration.showNotification(title, {
    body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag,
    renotify: Boolean(tag),
    requireInteraction: Boolean(payload.requireInteraction),
    data: { url, actionTab, openNotifications },
  });

  const badgePromise =
    badgeCount !== undefined && self.navigator && typeof self.navigator.setAppBadge === 'function'
      ? self.navigator.setAppBadge(badgeCount).catch(() => {})
      : Promise.resolve();

  const notifyClientsPromise = self.clients
    .matchAll({ type: 'window', includeUncontrolled: true })
    .then((clientList) => {
      for (const client of clientList) {
        client.postMessage({
          type: 'NGWE_PUSH_RECEIVED',
          payload: { title, body, actionTab, openNotifications, badgeCount },
        });
      }
    })
    .catch(() => {});

  event.waitUntil(Promise.all([showPromise, badgePromise, notifyClientsPromise]));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = (event.notification && event.notification.data) || {};
  const targetPath = data.url || '/';

  const clearBadgePromise =
    self.navigator && typeof self.navigator.clearAppBadge === 'function'
      ? self.navigator.clearAppBadge().catch(() => {})
      : Promise.resolve();

  const openPromise = self.clients
    .matchAll({ type: 'window', includeUncontrolled: true })
    .then((clientList) => {
      for (const client of clientList) {
        if (client.url && new URL(client.url).origin === self.location.origin) {
          client.postMessage({
            type: 'NGWE_PUSH_OPEN',
            actionTab: data.actionTab || null,
            openNotifications: Boolean(data.openNotifications) || !data.actionTab,
          });
          if (typeof client.focus === 'function') return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetPath);
      }
      return undefined;
    })
    .catch(() => {});

  event.waitUntil(Promise.all([clearBadgePromise, openPromise]));
});

self.addEventListener('pushsubscriptionchange', (event) => {
  const msgPromise = self.clients
    .matchAll({ type: 'window', includeUncontrolled: true })
    .then((clientList) => {
      for (const client of clientList) {
        client.postMessage({ type: 'NGWE_PUSH_SUBSCRIPTION_CHANGED' });
      }
    })
    .catch(() => {});
  event.waitUntil(msgPromise);
});
