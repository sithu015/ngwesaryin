const DEFAULT_OFFICIAL_APP_URL = 'https://dev.ngwesaryin.cc.cd';

function trimTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

/**
 * Canonical public URL for NgweSarYin (configurable at build time via
 * VITE_OFFICIAL_APP_URL, defaulting to the primary custom domain).
 */
export function getOfficialAppUrl(): string {
  const configured =
    typeof import.meta !== 'undefined' &&
    import.meta.env &&
    typeof import.meta.env.VITE_OFFICIAL_APP_URL === 'string'
      ? import.meta.env.VITE_OFFICIAL_APP_URL.trim()
      : '';

  if (configured && /^https?:\/\//i.test(configured)) {
    return trimTrailingSlash(configured);
  }
  return DEFAULT_OFFICIAL_APP_URL;
}

/**
 * Current runtime URL when running on a non-local origin (supports both
 * custom domains and Pages previews), falling back to the official URL.
 */
export function getRuntimeAppUrl(): string {
  if (
    typeof window !== 'undefined' &&
    window.location?.origin &&
    !window.location.origin.includes('localhost') &&
    !window.location.origin.includes('127.0.0.1')
  ) {
    return trimTrailingSlash(window.location.origin);
  }
  return getOfficialAppUrl();
}
