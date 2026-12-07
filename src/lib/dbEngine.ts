/**
 * Database Engine Selector (PostgreSQL Primary Ledger vs Legacy Firestore)
 * Defaults to PostgreSQL ('postgres') on dev.ngwesaryin.cc.cd, ngwesaryin-dev.pages.dev,
 * and localhost dev environments unless explicitly overridden via VITE_DB_ENGINE=firestore.
 */

export type DbEngineMode = 'postgres' | 'firestore';

const POSTGRES_FIRST_HOSTS = new Set([
  'dev.ngwesaryin.cc.cd',
  'ngwesaryin-dev.pages.dev',
  'localhost',
  '127.0.0.1',
]);

export function resolveDbEngine(opts?: { envMode?: string; hostname?: string }): DbEngineMode {
  const explicit = (
    opts?.envMode ??
    (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_DB_ENGINE) ??
    ''
  )
    .toString()
    .trim()
    .toLowerCase();

  if (explicit === 'firestore') return 'firestore';
  if (explicit === 'postgres') return 'postgres';

  const host = (
    opts?.hostname ??
    (typeof window !== 'undefined' ? window.location?.hostname : '') ??
    ''
  )
    .trim()
    .toLowerCase();

  if (host && (POSTGRES_FIRST_HOSTS.has(host) || host.endsWith('.ngwesaryin-dev.pages.dev'))) {
    return 'postgres';
  }
  return 'firestore';
}

export function isPostgresEngine(): boolean {
  return resolveDbEngine() === 'postgres';
}
