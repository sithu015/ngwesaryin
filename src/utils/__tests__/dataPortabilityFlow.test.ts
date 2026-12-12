import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const APP_SRC = readFileSync(new URL('../../App.tsx', import.meta.url), 'utf8');
const DATA_SRC = readFileSync(new URL('../../components/DataManagementView.tsx', import.meta.url), 'utf8');
const EXPORT_SRC = readFileSync(new URL('../exportHistory.ts', import.meta.url), 'utf8');

describe('backup and export history flow', () => {
  it('keeps a full JSON backup available without a Premium-only gate', () => {
    const exportHandler = APP_SRC.slice(APP_SRC.indexOf('const handleExportJson'), APP_SRC.indexOf('const handleImportJson'));
    expect(exportHandler).not.toContain("plan !== 'premium'");
    expect(exportHandler).toContain("recordExportHistory('json')");
    expect(DATA_SRC).toContain('id="btn-export-backup"');
    expect(DATA_SRC).toContain("'Full backup and restore'");
  });

  it('keeps CSV and Excel as Premium exports, grouped separately from backups', () => {
    expect(DATA_SRC).toContain("{plan === 'premium' && (");
    expect(DATA_SRC).toContain("'CSV and Excel exports'");
    expect(DATA_SRC).toContain("recordExportHistory('csv')");
    expect(DATA_SRC).toContain("recordExportHistory('xlsx')");
  });

  it('stores only a bounded local list of export types and timestamps', () => {
    expect(EXPORT_SRC).toContain("'ngwe_export_history_v1'");
    expect(EXPORT_SRC).toContain('.slice(0, 10)');
    expect(DATA_SRC).toContain('This history is stored on this device only.');
    expect(DATA_SRC).toContain('Recent export history');
  });
});
