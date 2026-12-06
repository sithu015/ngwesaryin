import { ErrorBoundary } from './ErrorBoundary.tsx';
import { shouldIgnoreGlobalScriptError } from './utils/startupErrorGuard';
import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import { LazyMotion, domAnimation } from 'motion/react';
import App from './App.tsx';
import { AuthProvider } from './context/AuthContext.tsx';
import { PreferencesProvider } from './context/PreferencesContext.tsx';
import './index.css';

// Global error catcher for any unhandled startup errors
if (typeof window !== 'undefined') {
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    const msg = reason?.message || String(reason);
    if (
      msg.includes('resource-exhausted') ||
      msg.includes('Quota limit exceeded') ||
      reason?.code === 'resource-exhausted'
    ) {
      event.preventDefault();
      import('./lib/firebase')
        .then(({ pauseNetworkDueToQuota }) => {
          pauseNetworkDueToQuota();
        })
        .catch(() => {});
    }
  });

  window.addEventListener('error', (event) => {
    const msg = event.message || String(event.error);
    if (
      msg.includes('resource-exhausted') ||
      msg.includes('Quota limit exceeded')
    ) {
      event.preventDefault();
      import('./lib/firebase')
        .then(({ pauseNetworkDueToQuota }) => {
          pauseNetworkDueToQuota();
        })
        .catch(() => {});
      return;
    }
    if (
      shouldIgnoreGlobalScriptError({
        message: event.message,
        filename: event.filename,
        error: event.error,
        appMounted: Boolean((window as any).__ngweAppMounted),
        pageOrigin: window.location?.origin,
      })
    ) {
      return;
    }
    console.error('Global window error:', event.error || event.message);
    const root = document.getElementById('root');
    if (root && (!root.innerHTML || root.innerHTML.trim() === '')) {
      // [v7.5.60 G-S8] Startup fallback was English-only — show Myanmar
      // when the device language is Myanmar.
      const isMy = typeof navigator !== 'undefined' && (navigator.language || '').toLowerCase().startsWith('my');
      root.innerHTML = `<div style="padding: 24px; font-family: sans-serif; color: #dc2626; background: #fef2f2; border: 1px solid #fecaca; margin: 20px; border-radius: 12px; max-width: 600px; margin: 40px auto; text-align: center;">
        <h3 style="margin-top:0; font-size: 18px; font-weight: bold;">${isMy ? 'အက်ပ် စတင်ရာတွင် အမှားရှိပါသည်' : 'App Startup Error'}</h3>
        <p style="font-size: 14px; color: #475569;">${event.message || 'Error initializing application'}</p>
        <button onclick="window.location.reload()" style="margin-top: 12px; padding: 8px 16px; background: #059669; color: white; border: none; border-radius: 8px; font-weight: bold; cursor: pointer;">${isMy ? 'ပြန်ဖွင့်မည်' : 'Reload Application'}</button>
      </div>`;
    }
  });
}

// Register Service Worker with instant Auto-Update & Cache Refresh for Android / iOS
if (typeof window !== 'undefined' && 'serviceWorker' in navigator && !import.meta.env.DEV) {
  let refreshing = false;
  // [v7.6.73] A worker has taken over but the reload is owed: set
  // while the typing guard defers it, cleared when the reload
  // path runs. Re-checked on foreground return / online so the
  // user gets the update without waiting for focusout.
  let updatePending = false;
  // [v7.6.64] A controllerchange on a page that loaded with NO
  // controller (first install / after a fresh load) must NOT reload:
  // the page already has the freshest code from the network, and
  // reloading only produces the visible close/open cycle the user
  // reported. Only reload when a worker was already controlling
  // this page, i.e. a genuinely new worker just took over.
  const hadControllerAtLoad = !!navigator.serviceWorker.controller;
  // [v7.6.34] Never reload while the user is typing in a form: a
  // new worker taking over mid-entry would discard the unsaved
  // form. Wait for focus to leave the field, then reload once.
  // If focus never leaves, the update still applies on the next
  // visit (reg.update() runs on every load).
  // [v7.6.64] The deferral is no longer silent: the app is told the
  // update is ready so it can show the pending state (with a
  // Reload button the user taps after finishing typing) instead
  // of leaving the user staring at an unchanged screen.
  const reloadForUpdate = () => {
    if (refreshing) return;
    if (!hadControllerAtLoad) return;
    const el = document.activeElement as HTMLElement | null;
    const editing =
      !!el &&
      (el.tagName === 'INPUT' ||
        el.tagName === 'TEXTAREA' ||
        el.tagName === 'SELECT' ||
        el.isContentEditable);
    if (editing) {
      updatePending = true;
      window.dispatchEvent(new CustomEvent('ngwe:update-pending'));
      document.addEventListener('focusout', () => setTimeout(reloadForUpdate, 300), { once: true });
      return;
    }
    updatePending = false;
    refreshing = true;
    window.location.reload();
  };
  navigator.serviceWorker.addEventListener('controllerchange', reloadForUpdate);

  window.addEventListener('load', () => {
    setTimeout(() => {
    navigator.serviceWorker
      .register('/sw.js')
      .then((reg) => {
        console.log('ServiceWorker registered for offline mode:', reg.scope);

        // Check for updates on load
        reg.update().catch(() => {});

        // If a new worker is already waiting, tell it to skip waiting immediately
        if (reg.waiting) {
          reg.waiting.postMessage('SKIP_WAITING');
        }

        // When a new worker is discovered installing
        reg.addEventListener('updatefound', () => {
          const newWorker = reg.installing;
          if (newWorker) {
            newWorker.addEventListener('statechange', () => {
              if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
                newWorker.postMessage('SKIP_WAITING');
              }
            });
          }
        });
      })
      .catch((err) => {
        console.warn('ServiceWorker registration error:', err);
      });

    // Check for updates whenever user returns to the app from background
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        navigator.serviceWorker.getRegistration().then((reg) => {
          reg?.update().catch(() => {});
        });
        // [v7.6.73] UNVERIFIED on real devices: whether a
        // backgrounded mobile browser fires controllerchange /
        // reload while hidden, and whether iOS delivers
        // visibilitychange before the PWA is foregrounded. The
        // design degrades gracefully either way: reloadForUpdate
        // re-checks the active element, so a user who finished
        // typing gets the owed reload on foreground return.
        if (updatePending) reloadForUpdate();
      }
    });

    // [v7.6.73] Same re-check when connectivity returns.
    window.addEventListener('online', () => {
      navigator.serviceWorker.getRegistration().then((reg) => {
        reg?.update().catch(() => {});
      });
      if (updatePending) reloadForUpdate();
    });
    }, 2500);
  });
}   // ← ⭐ FIX: SW if ကို ဒီမှာ ပိတ်လိုက်ပြီ (အရင် ဖိုင်အဆုံးမှာ ရောက်နေခဲ့တယ်)

// Auto Zoom-Out & Viewport Reset when typing finishes (input blur)
if (typeof window !== 'undefined') {
  document.addEventListener(
    'blur',
    (e) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        // Small timeout to allow mobile keyboard to dismiss cleanly
        setTimeout(() => {
          // Reset horizontal scroll shift
          if (window.scrollX !== 0) {
            window.scrollTo({ left: 0, top: window.scrollY, behavior: 'smooth' });
          }

          // Force viewport scale normalization to 1.0 without disabling pinch-zoom accessibility
          const metaViewport = document.querySelector('meta[name="viewport"]');
          if (metaViewport) {
            metaViewport.setAttribute(
              'content',
              'width=device-width, initial-scale=1.0, interactive-widget=resizes-content'
            );
          }
        }, 120);
      }
    },
    true
  );
}

const rootElement = document.getElementById('root');
if (rootElement) {
  try {
    const root = createRoot(rootElement);
    root.render(
      <StrictMode>
        <ErrorBoundary>
          <LazyMotion features={domAnimation}>
            <AuthProvider>
              <PreferencesProvider>
                <App />
              </PreferencesProvider>
            </AuthProvider>
          </LazyMotion>
        </ErrorBoundary>
      </StrictMode>,
    );
    (window as any).__ngweAppMounted = true;
    if ((window as any).__ngweStartupErrorHandler) {
      window.removeEventListener('error', (window as any).__ngweStartupErrorHandler);
    }
  } catch (err: any) {
    console.error('Failed to createRoot:', err);
    if (rootElement) {
      rootElement.innerHTML = `<div style="padding: 24px; font-family: sans-serif; color: #dc2626; background: #fef2f2; border: 1px solid #fecaca; margin: 20px; border-radius: 12px; max-width: 600px; margin: 40px auto; text-align: center;">
        <h3 style="margin-top:0; font-size: 18px; font-weight: bold;">Rendering Error</h3>
        <p style="font-size: 14px; color: #475569;">${err?.message || 'Error mounting React root'}</p>
        <button onclick="window.location.reload()" style="margin-top: 12px; padding: 8px 16px; background: #059669; color: white; border: none; border-radius: 8px; font-weight: bold; cursor: pointer;">Reload Application</button>
      </div>`;
    }
  }
}