// [v7.7.76] P0 data-safety fixes AM-01..AM-06 (UI review
// 2026-12-20). Behaviour first: the pure decisions in
// utils/dataSafety are exercised directly, then the component
// wiring is pinned so a refactor cannot quietly unwire a guard.
// Windows: source reads normalise CRLF; backslash path case below.
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  planDirectPushConfirmation, conflictKeepMineOutcome, queueClearPlan,
  seedDebtWalletId, debtCurrencyChangeBlocked, createSyncLatch,
  buildFullBackupPayload,
} from '../dataSafety';
import { validateImportPayload } from '../backupImportValidation';

const read = (rel: string) =>
  readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

describe('AM-02 partial direct push confirms succeededIds only', () => {
  it('subset succeeded: only the subset is confirmed, remainder named', () => {
    const plan = planDirectPushConfirmation(['a', 'b', 'c', 'd', 'e'], ['a', 'c']);
    expect(plan.confirmedIds).toEqual(['a', 'c']);
    expect(plan.remainderIds).toEqual(['b', 'd', 'e']);
    expect(plan.complete).toBe(false);
  });
  it('all succeeded is complete; none succeeded confirms nothing', () => {
    expect(planDirectPushConfirmation(['a', 'b'], ['b', 'a']).complete).toBe(true);
    const none = planDirectPushConfirmation(['a', 'b'], []);
    expect(none.confirmedIds).toEqual([]);
    expect(none.remainderIds).toEqual(['a', 'b']);
  });
  it('unattempted and duplicate ids never leak into the confirmation', () => {
    const plan = planDirectPushConfirmation(['a', 'a', 'b', ''], ['a', 'a', 'zzz']);
    expect(plan.confirmedIds).toEqual(['a']);
    expect(plan.remainderIds).toEqual(['b']);
  });
  it('both tracker sites use succeededIds; attempted-all confirmation is gone', () => {
    const src = read('../../components/DatabaseSyncTrackerModal.tsx');
    expect(src.split('planDirectPushConfirmation(restPushable.map((t) => t.id), httpRes.succeededIds)').length - 1).toBe(2);
    expect(src).not.toContain('onUpdateCloudTxIds?.(restPushable.map((t) => t.id))');
    expect(src).not.toContain('const confirmedIds = restPushable.map');
    // A partial result can no longer read as success anywhere.
    expect(src).toContain('still unconfirmed');
    expect(src).toContain('syncQueue.getFailedItems().length + pushRemainder');
  });
});

describe('AM-03 conflict keep-mine succeeds only on server confirmation', () => {
  const base = { entityType: 'transactions', entityId: 't1' };
  it('dead-lettered restore is NOT success even though it left the queue', () => {
    expect(conflictKeepMineOutcome({ ...base, succeededEntityIds: [], inDeadLetter: true, stillPending: false }))
      .toBe('dead-letter');
  });
  it('not in succeededEntityIds and nowhere visible is unconfirmed, never success', () => {
    expect(conflictKeepMineOutcome({ ...base, succeededEntityIds: [], inDeadLetter: false, stillPending: false }))
      .toBe('unconfirmed');
    expect(conflictKeepMineOutcome({ ...base, succeededEntityIds: [], inDeadLetter: false, stillPending: true }))
      .toBe('pending');
  });
  it('only the exact entity in succeededEntityIds succeeds', () => {
    expect(conflictKeepMineOutcome({ ...base, succeededEntityIds: [{ entityType: 'transactions', entityId: 't1' }], inDeadLetter: false, stillPending: false }))
      .toBe('success');
    expect(conflictKeepMineOutcome({ ...base, succeededEntityIds: [{ entityType: 'debts', entityId: 't1' }, { entityType: 'transactions', entityId: 't2' }], inDeadLetter: false, stillPending: true }))
      .toBe('pending');
  });
  it('the banner marks resolved only on success and checks dead-letter', () => {
    const src = read('../../components/ConflictBanner.tsx');
    expect(src).toContain("if (outcome === 'success') {");
    expect(src).toContain('syncQueue.isEntityInDeadLetter(');
    expect(src).not.toContain('||\n        !syncQueue.isEntityPending');
    const resolvedAt = src.indexOf('markResolved(c.id)');
    expect(src.slice(0, resolvedAt)).toContain("outcome === 'success'");
  });
});

describe('AM-01 queue clear always needs a confirm naming the count', () => {
  const items = [{ targetUid: 'u1' }, { targetUid: 'u1' }, { targetUid: 'u2' }];
  it('counts only the target account; any pending work requires confirm', () => {
    expect(queueClearPlan(items, 'u1')).toEqual({ count: 2, requiresConfirm: true });
    expect(queueClearPlan(items, 'nobody')).toEqual({ count: 0, requiresConfirm: false });
    expect(queueClearPlan([], 'u1').requiresConfirm).toBe(false);
  });
  it('no target uid counts every queue honestly (clearQueue() wipes all)', () => {
    expect(queueClearPlan(items)).toEqual({ count: 3, requiresConfirm: true });
  });
  it('both surfaces clear only from the danger hold-to-confirm', () => {
    for (const f of ['../../components/DatabaseSyncTrackerModal.tsx', '../../components/SyncHealthModal.tsx']) {
      const src = read(f);
      expect(src).toContain('holdToConfirm');
      expect(src).toContain('clearPlan.count');
      expect(src.split('syncQueue.clearQueue(').length - 1).toBe(1);
      const clearAt = src.indexOf('syncQueue.clearQueue(');
      expect(src.slice(Math.max(0, clearAt - 200), clearAt)).toContain('confirmClearQueue');
      expect(src).toContain('if (clearPlan.requiresConfirm) setClearQueueConfirmOpen(true);');
    }
  });
});

describe('AM-04 one full-backup builder for JSON and encrypted export', () => {
  const parts = {
    transactions: [{ id: 't1', type: 'expense', amount: 100, date: '2026-12-20', category: 'food' }],
    debts: [], wallets: [{ id: 'cash', balance: 0 }], categories: [], budgets: [],
    shops: [], vehicles: [], fuelLogs: [{ id: 'f1' }], vehicleMaintenance: [{ id: 'm1' }],
    tirePressureLogs: [{ id: 'tp1' }], savingsTargets: {}, deletedMarkers: {},
    journalEntries: [{ id: 'j1' }], savingsPots: [], customUnits: ['ပိဿာ'],
    customGasStations: ['Denko'], dailySpendingLimit: 50000, plan: 'premium', lang: 'my',
  };
  it('payload carries fuel, maintenance, tire, journal and every extra', () => {
    const keys = Object.keys(buildFullBackupPayload(parts));
    expect(keys).toEqual([
      'transactions', 'debts', 'wallets', 'categories', 'budgets', 'shops',
      'vehicles', 'fuelLogs', 'vehicleMaintenance', 'tirePressureLogs',
      'savingsTargets', 'deletedMarkers', 'journalEntries', 'savingsPots',
      'customUnits', 'customGasStations', 'dailySpendingLimit', 'plan', 'lang',
    ]);
    const data = buildFullBackupPayload(parts) as typeof parts;
    expect(data.fuelLogs).toEqual([{ id: 'f1' }]);
    expect(data.journalEntries).toEqual([{ id: 'j1' }]);
    expect(data.dailySpendingLimit).toBe(50000);
    // The import validator accepts the full payload as-is.
    expect(validateImportPayload(JSON.parse(JSON.stringify(data))).valid).toBe(true);
  });
  it('an OLD encrypted-backup shape (seven collections) still imports', () => {
    const oldShape = {
      transactions: parts.transactions, debts: [], wallets: parts.wallets,
      categories: [], budgets: [], vehicles: [], shops: [],
      exportedAt: '2026-12-01T00:00:00.000Z',
    };
    expect(validateImportPayload(oldShape).valid).toBe(true);
  });
  it('JSON, encrypted and pre-delete backups all go through the one builder', () => {
    const app = read('../../App.tsx');
    expect(app.split('buildAppFullBackup(').length - 1).toBeGreaterThanOrEqual(3);
    expect(app).toContain('onBuildFullBackup={collectFullBackupForExport}');
    const dm = read('../../components/DataManagementView.tsx');
    expect(dm).toContain('const full = await onBuildFullBackup();');
    expect(dm).not.toContain('{ transactions, debts, wallets, categories, budgets, vehicles, shops, exportedAt');
    // Decrypted payload still rides the same import path.
    expect(dm).toContain('onImportJson({ target: { files: dt.files');
  });
});

describe('AM-05 debt edit seeds its own wallet, never the global pick', () => {
  it('pick B + debt in A opens on A; new debt opens on B', () => {
    expect(seedDebtWalletId({ editingWalletId: 'A', initialWalletId: 'B', walletIds: ['A', 'B'] })).toBe('A');
    expect(seedDebtWalletId({ editingWalletId: null, initialWalletId: 'B', walletIds: ['A', 'B'] })).toBe('B');
  });
  it('deleted own wallet keeps its id; invalid pick falls back for new debts', () => {
    expect(seedDebtWalletId({ editingWalletId: 'gone', initialWalletId: 'B', walletIds: ['A', 'B'] })).toBe('gone');
    expect(seedDebtWalletId({ initialWalletId: 'nope', walletIds: ['A', 'B'] })).toBe('A');
    expect(seedDebtWalletId({ walletIds: [] })).toBe('cash');
  });
  it('different-currency move on edit is blocked; same currency and new debts pass', () => {
    expect(debtCurrencyChangeBlocked({ isEditing: true, originalCurrency: 'MMK', selectedCurrency: 'USD' })).toBe(true);
    expect(debtCurrencyChangeBlocked({ isEditing: true, originalCurrency: 'USD', selectedCurrency: 'usd' })).toBe(false);
    expect(debtCurrencyChangeBlocked({ isEditing: true, originalCurrency: undefined, selectedCurrency: undefined })).toBe(false);
    expect(debtCurrencyChangeBlocked({ isEditing: false, originalCurrency: 'MMK', selectedCurrency: 'USD' })).toBe(false);
  });
  it('the modal wires the seed and the block, currency follows the debt wallet', () => {
    const src = read('../../components/DebtModal.tsx');
    expect(src).toContain('editingWalletId: editingDebt.walletId');
    expect(src).not.toContain('pickedWalletId ||\n          (wallets.some((w) => w.id === editingDebt.walletId)');
    expect(src).toContain('debtCurrencyChangeBlocked({');
    expect(src).toContain("const currencyCode = selectedWallet?.currency || editingDebt?.currency || 'MMK';");
    // New debts still follow the pick exactly as before.
    expect(src).toContain("setWalletId(pickedWalletId || wallets[0]?.id || 'cash');");
  });
});

describe('AM-06 synchronous latch runs a guarded mutation once', () => {
  it('double invocation in the same tick: mutation runs exactly once', async () => {
    const latch = createSyncLatch();
    const mutation = vi.fn(async () => { await Promise.resolve(); });
    const confirm = async () => {
      if (!latch.tryAcquire()) return;
      try { await mutation(); } finally { latch.release(); }
    };
    await Promise.all([confirm(), confirm(), confirm()]);
    expect(mutation).toHaveBeenCalledTimes(1);
    expect(latch.held).toBe(false);
    await confirm(); // released in finally: a later action still works
    expect(mutation).toHaveBeenCalledTimes(2);
  });
  it('a thrown mutation still releases the latch', async () => {
    const latch = createSyncLatch();
    const confirm = async () => {
      if (!latch.tryAcquire()) return 'blocked';
      try { throw new Error('boom'); } catch { return 'failed'; } finally { latch.release(); }
    };
    expect(await confirm()).toBe('failed');
    expect(latch.held).toBe(false);
  });
  it('the step-up handler acquires at entry and releases in finally', () => {
    const src = read('../../components/AdminPanel.tsx');
    const at = src.indexOf('const confirmStepUp');
    const block = src.slice(at, src.indexOf('}, [pendingAction, stepUpPassword]);', at));
    expect(block).toContain('if (!stepUpLatchRef.current.tryAcquire()) return;');
    expect(block.indexOf('tryAcquire')).toBeLessThan(block.indexOf('apiIssueStepUp'));
    expect(block).toContain('stepUpLatchRef.current.release();');
  });
});

describe('version and Windows shapes', () => {
  it('Windows paths normalise separators; version 7.7.86 / 495', () => {
    const norm = (p: string) => p.replace(/\\/g, '/');
    expect(norm('D:\\app\\src\\utils\\dataSafety.ts').endsWith('utils/dataSafety.ts')).toBe(true);
    expect(norm('src\\components\\DebtModal.tsx')).toBe('src/components/DebtModal.tsx');
    const v = JSON.parse(read('../../../public/version.json'));
    expect(v.version).toBe('v7.8.8');
    expect(v.buildNumber).toBe(517);
    expect(v.changesMy).toHaveLength(3);
    expect(v.changesEn).toHaveLength(3);
    expect(JSON.stringify([v.changesMy, v.changesEn]).toLowerCase()).not.toContain('admin');
    expect(read('../../../public/sw.js')).toContain("const APP_VERSION = 'v7.8.8';");
  });
});
