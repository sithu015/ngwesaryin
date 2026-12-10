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
// [phase8] Service Worker byte bump for unwrapped Passkey errors, stale asset prune, and staging Google OAuth authDomain.
// [phase8.1] Service Worker byte bump for modular localization registry, my/en parity, and navigation harmonization.
// [phase9] Service Worker byte bump for OS/timezone auto language detection, 4-tab SettingsView, and P0/P1 UI/UX fixes.
// [phase9.1] Dark-mode gradient/teal/purple contrast fixes & URL ?lang= precedence.
// [phase9.2] Sync URL ?lang= and auto-detected locale cleanly before persisted state init.
// [phase10] Role-separated Help/Guide/Tips/Tutorial, daily-user maturity gating & factual copy audit.
// [phase11] PostgreSQL Double-Entry Ledger, Redis Ephemeral Session/Challenge & Tiered Defense-in-Depth.
// [phase11.1] Route sharedWalletRefs to PostgreSQL in dual-engine sessions & allow Cloudflare Insights CSP.
// [phase11.2] Zero-false-positive conflict resolution & end-user friendly ConflictBanner UI.
// [phase12] Jade Reserve color concept, fixed FortuneLogo SVG gradients & lively Duotone SVG icon suite.
// [phase12.1] Jade Reserve Dark Mode arbitrary-hex contrast fixes & Navbar logo dropdown overflow fix.
// [phase13] Smart Myanmar unit hierarchy (သိန်း > သောင်း > ထောင် > ကျပ်) & Supabase ES256 JWKS auth exchange.
// [phase13.1] Deduplicate mobile Quick Access vs bottom floating bar Budget shortcut.
// [phase13.2] Bypass Service Worker interception for standalone /privacy page.
// [phase13.3] Public OAuth landing homepage & unified NgweSarYin branding.
// [phase13.4] Primary domain dev.ngwesaryin.cc.cd & first-party /__/auth/handler.
const APP_VERSION = 'v7.6.85';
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
];

self.addEventListener('install', (event) => {
  // Do NOT skipWaiting() up front: this generation must be
  // complete before it can take over. Any failure rejects the
  // install, and the previous worker (with its complete cache)
  // keeps serving the previous build.
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const res = await fetch('/index.html', { cache: 'no-store' });
      if (!res || !res.ok) {
        throw new Error('Precache: index.html fetch failed');
      }
      const html = await res.text();
      const urls = new Set(PRECACHE_ASSETS);
      // Every hashed asset this build's index.html references.
      const re = /(?:src|href)="([^"]+)"/g;
      let m;
      while ((m = re.exec(html)) !== null) {
        const raw = m[1];
        if (!raw.startsWith('/')) continue;
        const p = raw.split('?')[0].split('#')[0];
        if (p.startsWith('/assets/') && (p.endsWith('.js') || p.endsWith('.css'))) {
          urls.add(p);
        }
      }
      urls.add('/index.html');
      // [v7.6.34] The build-time asset manifest covers EVERY chunk,
      // including lazy views: the app mounts all tab views (hidden)
      // on boot, so every lazy chunk is imported on every boot.
      // index.html alone only references the entry chunks — without
      // the manifest, a lazy chunk never visited online would 408
      // offline and trip the ErrorBoundary on boot.
      const manifestRes = await fetch('/asset-manifest.json', { cache: 'no-store' });
      if (!manifestRes || !manifestRes.ok) {
        throw new Error('Precache: asset-manifest.json fetch failed');
      }
      const manifest = await manifestRes.json();
      if (!Array.isArray(manifest)) {
        throw new Error('Precache: asset-manifest.json is not an array');
      }
      manifest.forEach((name) => {
        if (
          typeof name === 'string' &&
          (name.endsWith('.js') || name.endsWith('.css')) &&
          !name.includes('i18nTables') &&
          !name.includes('versionHistory')
        ) {
          urls.add('/' + name.replace(/^\//, ''));
        }
      });
      // addAll is all-or-nothing: one failed asset fails the whole
      // install, so a half-cached generation can never activate.
      const allUrls = [...urls];
      const priorityUrls = allUrls.filter((u) => !u.startsWith('/icons/'));
      const iconUrls = allUrls.filter((u) => u.startsWith('/icons/'));
      const BATCH_SIZE = 16;
      for (const list of [priorityUrls, iconUrls]) {
        for (let i = 0; i < list.length; i += BATCH_SIZE) {
          await cache.addAll(list.slice(i, i + BATCH_SIZE));
        }
      }
      await Promise.all([
        cache.put('/index.html', res.clone()),
        fetch('/', { cache: 'no-store' })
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
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames
          .filter((name) => name !== CACHE_NAME)
          .map((name) => {
            console.log('Clearing old service worker cache:', name);
            return caches.delete(name);
          })
      );
    }).then(() => self.clients.claim())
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
      caches.match(request).then((cachedResponse) => {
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
            openNotifications: Boolean(data.openNotifications),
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
