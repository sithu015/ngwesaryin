export type ExportKind = 'json' | 'csv' | 'xlsx' | 'e2ee';
export interface ExportHistoryEntry {
  kind: ExportKind;
  exportedAt: string;
}

export const EXPORT_HISTORY_STORAGE_KEY = 'ngwe_export_history_v1';
const EXPORT_HISTORY_EVENT = 'ngwe:export-history-changed';
const VALID_KINDS = new Set<ExportKind>(['json', 'csv', 'xlsx', 'e2ee']);

export function parseExportHistory(raw: string | null): ExportHistoryEntry[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry): entry is ExportHistoryEntry =>
      !!entry && typeof entry === 'object' &&
      VALID_KINDS.has((entry as ExportHistoryEntry).kind) &&
      typeof (entry as ExportHistoryEntry).exportedAt === 'string' &&
      Number.isFinite(Date.parse((entry as ExportHistoryEntry).exportedAt)),
    ).slice(0, 10);
  } catch {
    return [];
  }
}

export function prependExportHistory(
  history: ExportHistoryEntry[],
  entry: ExportHistoryEntry,
): ExportHistoryEntry[] {
  return [entry, ...history].slice(0, 10);
}

export function readExportHistory(): ExportHistoryEntry[] {
  try {
    return typeof localStorage === 'undefined'
      ? []
      : parseExportHistory(localStorage.getItem(EXPORT_HISTORY_STORAGE_KEY));
  } catch {
    return [];
  }
}

export function recordExportHistory(kind: ExportKind, exportedAt = new Date().toISOString()): ExportHistoryEntry[] {
  const next = prependExportHistory(readExportHistory(), { kind, exportedAt });
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(EXPORT_HISTORY_STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    // Export succeeded even if this optional local history cannot be stored.
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(EXPORT_HISTORY_EVENT));
  return next;
}

export function subscribeExportHistory(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const onStorage = (event: StorageEvent) => {
    if (event.key === EXPORT_HISTORY_STORAGE_KEY) listener();
  };
  window.addEventListener(EXPORT_HISTORY_EVENT, listener);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(EXPORT_HISTORY_EVENT, listener);
    window.removeEventListener('storage', onStorage);
  };
}
