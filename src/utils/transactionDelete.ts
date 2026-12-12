// [v7.6.64 repair] Pure next-state for one deletion: the record
// plus its paired transfer leg (when any), removed from the SAME
// input list. The old bulk loop recomputed each next-state from
// the hook's ORIGINAL list, so deleting [A, B] resurrected A —
// applying this per id over the CURRENT list (the bulk handler
// threads the returned list) can never do that. No storage,
// cloud or toast side effects here: those stay in the hook below.
import type { Transaction } from '../types';

export function nextTransactionsAfterDelete(
  transactions: Transaction[],
  id: string,
): Transaction[] {
  const tx = transactions.find((t) => t.id === id);
  const pairId = tx?.transferPairId;
  return transactions.filter((t) => t.id !== id && (!pairId || t.id !== pairId));
}

/**
 * Apply one delete batch's removals to the latest list without replacing
 * records added or changed while another batch was awaiting cloud work.
 */
export function removeDeletedIds<T extends { id: string }>(
  items: T[],
  idsToRemove: ReadonlySet<string>,
): T[] {
  return items.filter((item) => !idsToRemove.has(item.id));
}
