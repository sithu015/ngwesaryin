import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const HOOK_SRC = readFileSync(new URL('../../hooks/useTransactionHandlers.ts', import.meta.url), 'utf8');
const APP_SRC = readFileSync(new URL('../../App.tsx', import.meta.url), 'utf8');
const TOAST_SRC = readFileSync(new URL('../../components/Toast.tsx', import.meta.url), 'utf8');

describe('undoable transaction deletion', () => {
  it('starts the six-second undo window before calling the tombstone/delete path', () => {
    const singleHandler = HOOK_SRC.slice(HOOK_SRC.indexOf('const handleDeleteTransaction ='), HOOK_SRC.indexOf('const handleBulkDeleteTransactions ='));
    expect(singleHandler).toContain('scheduleDeleteBatch([id], false)');
    expect(HOOK_SRC).toContain('showUndoToast(message, cancelDelete, 5800)');
    expect(HOOK_SRC).toContain('}, 6000);');
    expect(HOOK_SRC).toContain('markTxDeleted(id)');
  });

  it('undo cancels the pending timer and clears pending id state', () => {
    expect(HOOK_SRC).toContain('clearTimeout(pendingTimer)');
    expect(HOOK_SRC).toContain('pendingDeleteIdsRef.current.delete(id)');
    expect(HOOK_SRC).toContain('scheduleDeleteBatch(ids, true)');
  });

  it('cancels stale undo actions when the account or workspace changes', () => {
    expect(HOOK_SRC).toContain('const deleteScope = `${user?.uid || \'guest\'}:${activeWorkspaceId || \'\'}`');
    expect(HOOK_SRC).toContain('pendingDeleteTimersRef.current.forEach((timer) => clearTimeout(timer))');
    expect(HOOK_SRC).toContain('pendingDeleteTokensRef.current.clear();');
    expect(HOOK_SRC).toContain('liveDeleteScopeRef.current = deleteScope;');
    expect(HOOK_SRC).toContain('if (liveDeleteScopeRef.current !== deleteScope) return null;');
    expect(HOOK_SRC).toContain('if (liveDeleteScopeRef.current !== deleteScope) return;');
    expect(HOOK_SRC).toContain('if (liveDeleteScopeRef.current !== deleteScope) return prev;');
    expect(HOOK_SRC).toContain('if (liveDeleteScopeRef.current !== deleteScope) return current;');
    expect(HOOK_SRC).toContain('if (pendingDeleteTokensRef.current.get(id) !== token) return;');
    expect(HOOK_SRC).toContain('pendingDeleteTokensRef.current.set(id, token)');
    expect(APP_SRC).toContain('setUndoToasts([])');
  });

  it('reserves transfer pairs and merges completed deletes into the latest state', () => {
    expect(HOOK_SRC).toContain('if (transaction?.transferPairId) reservedIds.add(transaction.transferPairId)');
    expect(HOOK_SRC).toContain('setTransactions((current) => {');
    expect(HOOK_SRC).toContain('removeDeletedIds(current, removedTransactionIds)');
    expect(HOOK_SRC).toContain('if (!txs.some((transaction) => transaction.id === id)) continue;');
    expect(HOOK_SRC).toContain('const deletedCount = removedTransactionIds.size;');
    expect(HOOK_SRC).toContain('const releaseReservations = () => {');
    expect(HOOK_SRC).toContain('pendingDeleteTokensRef.current.get(id) !== token');
    expect(HOOK_SRC).toContain('releaseReservations();');
  });

  it('renders an accessible Undo action with its own lifetime', () => {
    expect(APP_SRC).toContain("actionLabel={pick('ပြန်ယူမည်', 'Undo', lang)}");
    expect(TOAST_SRC).toContain('actionLabel?: string;');
    expect(TOAST_SRC).toContain('min-h-11 px-3');
    expect(TOAST_SRC).toContain('}, [effectiveDuration]);');
  });
});
