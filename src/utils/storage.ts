export const safeGetItem = (key: string): string | null => {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(key);
    }
    return null;
  } catch (e) {
    return null;
  }
};

export const safeSetItem = (key: string, value: string): void => {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, value);
    }
  } catch (e) {}
};

export const safeRemoveItem = (key: string): void => {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(key);
    }
  } catch (e) {}
};


// ═══════════════════════════════════════════════════════════════
// [v6.11.0 S4] User-scoped storage
// ───────────────────────────────────────────────────────────────
// Keys starting with 'ngwe_' are per-user EXCEPT the small set of
// device-global keys below. Before setStorageScope() runs, scoped
// keys return null and writes are silently dropped — this prevents
// leaking one user's data into another user's session.
// ═══════════════════════════════════════════════════════════════

const __DEVICE_GLOBAL_KEYS = new Set<string>([
  'ngwe_guest_mode',
  'ngwe_lang',
  'ngwe_lang_mode',         // device vs manual language choice
  'ngwe_lang_picker_seen',  // [v7.4.1] first-launch flag
  'ngwe_amount_display',    // [v7.5.99] display preference, like ngwe_lang
  'ngwe_smart_units',       // smart hierarchical units ('off' | 'decimal' | 'split')
  'ngwe_smart_numerals',    // smart unit numeral format ('latin' | 'myanmar')
  'ngwe_ui_mode',
  'ngwe_hide_balances',
  'ngwe_tutorial_v8_seen',
  'ngwe_dismissed_tips',
  'ngwe_default_tab',
  'ngwe_quick_entry_default',
]);

export const STORAGE_SCOPE_CHANGED_EVENT = 'ngwe:storage-scope-changed';

const __LAST_SCOPE_KEY   = '__ngwe_last_scope';
const __MIGRATION_MARKER = '__ngwe_mig_v610_owner';

let __storageScope: string | null = null;

// [v7.6.81] Node-safe load: savingsPots.ts now imports safeGetItem,
// so this module is evaluated in node test contexts where `localStorage`
// does not exist. The raw bindings become inert stubs there (every
// consumer already guards with try/catch or a window check); in the
// browser the bindings are exactly as before.
const __hasLocalStorage = typeof localStorage !== 'undefined';
const __rawGet = __hasLocalStorage
  ? localStorage.getItem.bind(localStorage)
  : (_key: string): string | null => null;
const __rawSet = __hasLocalStorage
  ? localStorage.setItem.bind(localStorage)
  : (_key: string, _value: string): void => {};
const __rawRemove = __hasLocalStorage
  ? localStorage.removeItem.bind(localStorage)
  : (_key: string): void => {};
const __rawKey = __hasLocalStorage
  ? localStorage.key.bind(localStorage)
  : (_index: number): string | null => null;

// Restore last-known scope immediately, so initial reads (before
// Firebase auth resolves) see the correct user's data.
try {
  const saved = __rawGet(__LAST_SCOPE_KEY);
  if (saved) __storageScope = saved;
} catch { /* ignore */ }

function __isScoped(key: string): boolean {
  return key.startsWith('ngwe_') && !__DEVICE_GLOBAL_KEYS.has(key);
}

function __scopedKey(key: string): string | null {
  if (!__isScoped(key)) return key;
  if (!__storageScope) return null;
  return '_u_' + __storageScope + '_' + key;
}

try {
  (localStorage as any).getItem = function (key: string): string | null {
    const k = __scopedKey(key);
    if (k === null) return null;
    return __rawGet(k);
  };
  (localStorage as any).setItem = function (key: string, value: string): void {
    const k = __scopedKey(key);
    if (k === null) return;
    __rawSet(k, value);
  };
  (localStorage as any).removeItem = function (key: string): void {
    const k = __scopedKey(key);
    if (k === null) return;
    __rawRemove(k);
  };
} catch (e) {
  console.warn('[S4] Failed to patch localStorage — scoping disabled.', e);
}

function __enumerateLegacyKeys(): string[] {
  const out: string[] = [];
  try {
    const len = localStorage.length;
    for (let i = 0; i < len; i++) {
      const k = __rawKey(i);
      if (!k) continue;
      if (k.startsWith('_u_')) continue;
      if (!__isScoped(k)) continue;
      out.push(k);
    }
  } catch { /* ignore */ }
  return out;
}

function __migrateLegacyKeysOnce(scope: string): void {
  try {
    const prev = __rawGet(__MIGRATION_MARKER);
    if (prev === scope) return;
    if (prev && prev !== scope) return;
    const legacy = __enumerateLegacyKeys();
    let moved = 0;
    for (const key of legacy) {
      const oldVal = __rawGet(key);
      if (oldVal === null) continue;
      const newKey = '_u_' + scope + '_' + key;
      if (__rawGet(newKey) === null) {
        __rawSet(newKey, oldVal);
        moved++;
      }
      __rawRemove(key);
    }
    __rawSet(__MIGRATION_MARKER, scope);
    if (moved > 0) {
      console.log('[S4] Migrated ' + moved + ' legacy key(s) into scope "' + scope + '"');
    }
  } catch (e) {
    console.warn('[S4] Migration failed:', e);
  }
}

const __PIN_LEGACY_KEYS = ['ngwe_pin', 'ngwe_pin_salt', 'ngwe_pin_settings'] as const;

function __migrateLegacyPinKeysOnce(scope: string): void {
  try {
    for (const key of __PIN_LEGACY_KEYS) {
      const oldVal = __rawGet(key);
      if (oldVal === null) continue;
      const newKey = '_u_' + scope + '_' + key;
      if (__rawGet(newKey) === null) {
        __rawSet(newKey, oldVal);
      }
      __rawRemove(key);
    }
  } catch { /* ignore */ }
}

export function readActiveScope(): string | null {
  return __storageScope;
}

export function readScopedRawItem(scope: string, key: string): string | null {
  try {
    return __rawGet('_u_' + scope + '_' + key);
  } catch {
    return null;
  }
}

export function writeScopedRawItem(scope: string, key: string, value: string): void {
  try {
    __rawSet('_u_' + scope + '_' + key, value);
  } catch { /* ignore */ }
}

export function removeScopedRawItem(scope: string, key: string): void {
  try {
    __rawRemove('_u_' + scope + '_' + key);
  } catch { /* ignore */ }
}

export function enumerateScopedKeys(scope: string): string[] {
  const prefix = '_u_' + scope + '_';
  const out: string[] = [];
  try {
    const len = localStorage.length;
    for (let i = 0; i < len; i++) {
      const k = __rawKey(i);
      if (k && k.startsWith(prefix)) {
        out.push(k.slice(prefix.length));
      }
    }
  } catch { /* ignore */ }
  return out;
}

/**
 * Set the active storage scope. Called by AuthContext whenever the
 * Firebase auth state resolves or changes.
 *
 * Updates the active prefix, migrates any legacy keys into the scope,
 * and broadcasts STORAGE_SCOPE_CHANGED_EVENT so React hooks and
 * singletons re-hydrate in place without a destructive page reload.
 */
export function setStorageScope(scope: string | null): void {
  const prev = __storageScope;
  if (scope === prev) return;

  __storageScope = scope;
  try {
    if (scope) __rawSet(__LAST_SCOPE_KEY, scope);
    else       __rawRemove(__LAST_SCOPE_KEY);
  } catch { /* ignore */ }

  if (scope) {
    __migrateLegacyKeysOnce(scope);
    __migrateLegacyPinKeysOnce(scope);
  }

  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(
      new CustomEvent(STORAGE_SCOPE_CHANGED_EVENT, {
        detail: { prevScope: prev, nextScope: scope },
      })
    );
  } catch { /* ignore */ }
}
