import { describe, expect, it } from 'vitest';
import { parseExportHistory, prependExportHistory, type ExportHistoryEntry } from '../exportHistory';

describe('local export history', () => {
  it('ignores malformed storage and invalid entries', () => {
    expect(parseExportHistory('{bad')).toEqual([]);
    expect(parseExportHistory(JSON.stringify([
      { kind: 'secret', exportedAt: '2026-01-01T00:00:00.000Z' },
      { kind: 'json', exportedAt: 'yesterday' },
      { kind: 'csv', exportedAt: '2026-12-12T00:00:00.000Z' },
    ]))).toEqual([{ kind: 'csv', exportedAt: '2026-12-12T00:00:00.000Z' }]);
  });

  it('keeps the newest ten entries first without mutating the prior history', () => {
    const history: ExportHistoryEntry[] = Array.from({ length: 10 }, (_, index) => ({
      kind: 'json',
      exportedAt: new Date(Date.UTC(2026, 0, index + 1)).toISOString(),
    }));
    const next = prependExportHistory(history, { kind: 'e2ee', exportedAt: '2026-12-12T00:00:00.000Z' });
    expect(next).toHaveLength(10);
    expect(next[0].kind).toBe('e2ee');
    expect(next[1]).toEqual(history[0]);
    expect(history).toHaveLength(10);
  });
});
