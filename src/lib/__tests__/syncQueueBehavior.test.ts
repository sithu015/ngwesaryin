import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const STORAGE_KEY = 'ngwe_transactional_sync_queue';
const UID = 'user_queue_1';

const transport = vi.hoisted(() => ({
  executeSyncTask: vi.fn(),
}));

vi.mock('../syncTransport', () => ({
  executeSyncTask: (...args: unknown[]) => transport.executeSyncTask(...args),
}));

function installBrowser(onLine: boolean) {
  const store = new Map<string, string>();
  store.set('__ngwe_last_scope', UID);
  const storage = {
    get length() {
      return store.size;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
    removeItem(key: string) {
      store.delete(key);
    },
    clear() {
      store.clear();
    },
  };
  const listeners = new Map<string, Array<() => void>>();
  const windowStub = {
    localStorage: storage,
    navigator: { onLine, standalone: false },
    dispatchEvent: () => true,
    addEventListener: (type: string, handler: () => void) => {
      const list = listeners.get(type) || [];
      list.push(handler);
      listeners.set(type, list);
    },
    removeEventListener: () => {},
    matchMedia: () => ({
      matches: false,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
    }),
  };
  vi.stubGlobal('localStorage', storage);
  vi.stubGlobal('navigator', windowStub.navigator);
  vi.stubGlobal('window', windowStub);
  vi.stubGlobal('document', {
    addEventListener: () => {},
    removeEventListener: () => {},
    visibilityState: 'visible',
  });
  return { store, storage, listeners, windowStub };
}

let queueInstances: Array<{ timer?: unknown }> = [];
// timer is private on SyncQueueManager; tests only clear it so the interval cannot leak.

async function loadQueue(onLine: boolean) {
  vi.resetModules();
  const browser = installBrowser(onLine);
  const storageMod = await import('../../utils/storage');
  storageMod.setStorageScope(UID);
  const queueMod = await import('../syncQueue');
  queueInstances.push(queueMod.syncQueue as unknown as { timer?: unknown });
  return { queue: queueMod.syncQueue, ...browser };
}

beforeEach(() => {
  transport.executeSyncTask.mockReset();
  transport.executeSyncTask.mockResolvedValue({ outcome: 'confirmed' });
});

afterEach(async () => {
  await new Promise((resolve) => setTimeout(resolve, 60));
  for (const queue of queueInstances) {
    try {
      if (queue.timer) clearInterval(queue.timer as ReturnType<typeof setInterval>);
    } catch {
      /* timer already cleared */
    }
  }
  queueInstances = [];
  vi.unstubAllGlobals();
});

describe('sync queue behavior', () => {
  it('persists an enqueued upsert so a reload can see it', async () => {
    const { queue, storage } = await loadQueue(false);
    queue.enqueue('transactions', 'tx_persist', 'upsert', UID, { amount: 1500, type: 'expense' });
    const saved = JSON.parse(storage.getItem(STORAGE_KEY) || '[]');
    expect(saved).toHaveLength(1);
    expect(saved[0].entityId).toBe('tx_persist');
    expect(saved[0].operation).toBe('upsert');
    expect(queue.getQueue()[0]?.status).toBe('pending');
  });

  it('leaves the queue untouched while the device is offline', async () => {
    const { queue } = await loadQueue(false);
    queue.enqueue('transactions', 'tx_offline', 'upsert', UID, { amount: 10, type: 'income' });
    const result = await queue.processQueue();
    expect(result.succeeded).toBe(0);
    expect(transport.executeSyncTask).not.toHaveBeenCalled();
    expect(queue.getQueue()).toHaveLength(1);
    expect(queue.getQueue()[0]?.entityId).toBe('tx_offline');
  });

  it('flushes a pending task when the browser comes back online', async () => {
    const { queue, listeners, windowStub } = await loadQueue(false);
    queue.enqueue('transactions', 'tx_online', 'upsert', UID, { amount: 25, type: 'expense' });
    windowStub.navigator.onLine = true;
    (navigator as { onLine: boolean }).onLine = true;
    for (const handler of listeners.get('online') || []) handler();
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(transport.executeSyncTask).toHaveBeenCalledTimes(1);
    expect(queue.getQueue()).toHaveLength(0);
  });

  it('keeps a pending delete when a later upsert targets the same id', async () => {
    const { queue, storage } = await loadQueue(false);
    queue.enqueue('transactions', 'tx_del', 'delete', UID);
    const dropped = queue.enqueue('transactions', 'tx_del', 'upsert', UID, { amount: 99, type: 'income' });
    expect(dropped).toBe('');
    const items = queue.getQueue();
    expect(items).toHaveLength(1);
    expect(items[0]?.operation).toBe('delete');
    expect(items[0]?.entityId).toBe('tx_del');
    const saved = JSON.parse(storage.getItem(STORAGE_KEY) || '[]');
    expect(saved[0].operation).toBe('delete');
  });

  it('reloads the queue for the new storage scope', async () => {
    const { queue, storage } = await loadQueue(false);
    queue.enqueue('transactions', 'tx_old', 'upsert', UID, { amount: 5, type: 'expense' });
    storage.setItem(
      STORAGE_KEY,
      JSON.stringify([
        {
          id: 'task_new',
          entityType: 'transactions',
          entityId: 'tx_new_scope',
          operation: 'upsert',
          targetUid: 'user_queue_2',
          timestamp: Date.now(),
          retryCount: 0,
          status: 'pending',
        },
      ]),
    );
    queue.reloadForScope();
    expect(queue.getQueue().map((item) => item.entityId)).toEqual(['tx_new_scope']);
  });

  it('does not write an in-flight result over the queue after the scope changes', async () => {
    const { queue, storage } = await loadQueue(true);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    transport.executeSyncTask.mockImplementation(async () => {
      await gate;
      return { outcome: 'confirmed' };
    });
    queue.enqueue('transactions', 'tx_inflight', 'upsert', UID, { amount: 8, type: 'expense' });
    const processing = queue.processQueue();
    await new Promise((resolve) => setTimeout(resolve, 20));
    storage.setItem(STORAGE_KEY, JSON.stringify([]));
    queue.reloadForScope();
    release();
    await processing;
    expect(queue.getQueue()).toEqual([]);
    expect(JSON.parse(storage.getItem(STORAGE_KEY) || '[]')).toEqual([]);
  });
});
