/**
 * Offline-First WebCrypto AES-256-GCM Encrypted IndexedDB Local Vault
 * - Replaces plaintext sensitive storage in localStorage (Tokens/Financial blobs stay out of unencrypted localStorage).
 * - Uses a non-extractable AES-256-GCM CryptoKey stored securely inside IndexedDB keystore.
 * - Also provides an idempotency-key-stamped offline mutation queue for seamless network recovery.
 */

const DB_NAME = 'ngwesaryin_vault_v2';
const DB_VERSION = 1;
const KEY_STORE = 'keystore';
const DATA_STORE = 'encrypted_blobs';
const QUEUE_STORE = 'offline_mutations';
const MASTER_KEY_ID = 'device_aes_gcm_key_v1';

export interface OfflineMutationRecord {
  id: string;
  idempotencyKey: string;
  scope: string;
  kind:
    | 'tx_create'
    | 'tx_update'
    | 'tx_delete'
    | 'wallet_save'
    | 'wallet_delete'
    | 'debt_save'
    | 'category_save'
    | 'budget_save'
    | 'shop_save'
    | 'vehicle_save';
  payload: any;
  createdAt: number;
  attempts: number;
  lastError?: string;
}

function hasIdbAndCrypto(): boolean {
  return (
    typeof indexedDB !== 'undefined' &&
    typeof crypto !== 'undefined' &&
    Boolean(crypto.subtle)
  );
}

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(KEY_STORE)) db.createObjectStore(KEY_STORE);
      if (!db.objectStoreNames.contains(DATA_STORE)) db.createObjectStore(DATA_STORE);
      if (!db.objectStoreNames.contains(QUEUE_STORE)) db.createObjectStore(QUEUE_STORE, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IDB_OPEN_FAILED'));
  });
}

async function getOrCreateDeviceCryptoKey(db: IDBDatabase): Promise<CryptoKey> {
  const existing = await new Promise<CryptoKey | null>((resolve) => {
    const tx = db.transaction(KEY_STORE, 'readonly');
    const req = tx.objectStore(KEY_STORE).get(MASTER_KEY_ID);
    req.onsuccess = () => resolve((req.result as CryptoKey) || null);
    req.onerror = () => resolve(null);
  });
  if (existing) return existing;

  const key = await crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    false, // Non-extractable key inside IndexedDB!
    ['encrypt', 'decrypt'],
  );
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(KEY_STORE, 'readwrite');
    tx.objectStore(KEY_STORE).put(key, MASTER_KEY_ID);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  return key;
}

export async function writeEncryptedVaultBlob<T>(key: string, data: T): Promise<boolean> {
  if (!hasIdbAndCrypto()) return false;
  try {
    const db = await openVaultDb();
    const cryptoKey = await getOrCreateDeviceCryptoKey(db);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encoded = new TextEncoder().encode(JSON.stringify(data));
    const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cryptoKey, encoded);
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(DATA_STORE, 'readwrite');
      tx.objectStore(DATA_STORE).put(
        {
          v: 2,
          alg: 'AES-256-GCM',
          iv: Array.from(iv),
          ct: Array.from(new Uint8Array(cipherBuf)),
          updatedAt: Date.now(),
        },
        key,
      );
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return true;
  } catch {
    return false;
  }
}

export async function readEncryptedVaultBlob<T>(key: string): Promise<T | null> {
  if (!hasIdbAndCrypto()) return null;
  try {
    const db = await openVaultDb();
    const cryptoKey = await getOrCreateDeviceCryptoKey(db);
    const record = await new Promise<{ iv: number[]; ct: number[] } | null>((resolve) => {
      const tx = db.transaction(DATA_STORE, 'readonly');
      const req = tx.objectStore(DATA_STORE).get(key);
      req.onsuccess = () => resolve((req.result as any) || null);
      req.onerror = () => resolve(null);
    });
    if (!record || !Array.isArray(record.iv) || !Array.isArray(record.ct)) return null;
    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(record.iv) },
      cryptoKey,
      new Uint8Array(record.ct),
    );
    return JSON.parse(new TextDecoder().decode(plainBuf)) as T;
  } catch {
    return null;
  }
}

export async function deleteEncryptedVaultBlob(key: string): Promise<void> {
  if (!hasIdbAndCrypto()) return;
  try {
    const db = await openVaultDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(DATA_STORE, 'readwrite');
      tx.objectStore(DATA_STORE).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
}

export async function enqueueOfflineMutationV2(
  mut: Omit<OfflineMutationRecord, 'id' | 'idempotencyKey' | 'createdAt' | 'attempts'> & {
    idempotencyKey?: string;
  },
): Promise<OfflineMutationRecord | null> {
  if (!hasIdbAndCrypto()) return null;
  try {
    const db = await openVaultDb();
    const uuid =
      typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const record: OfflineMutationRecord = {
      id: `mut_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      idempotencyKey: mut.idempotencyKey || uuid,
      scope: mut.scope,
      kind: mut.kind,
      payload: mut.payload,
      createdAt: Date.now(),
      attempts: 0,
    };
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(QUEUE_STORE, 'readwrite');
      tx.objectStore(QUEUE_STORE).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return record;
  } catch {
    return null;
  }
}

export async function listOfflineMutationsV2(scope?: string): Promise<OfflineMutationRecord[]> {
  if (!hasIdbAndCrypto()) return [];
  try {
    const db = await openVaultDb();
    const all = await new Promise<OfflineMutationRecord[]>((resolve) => {
      const tx = db.transaction(QUEUE_STORE, 'readonly');
      const req = tx.objectStore(QUEUE_STORE).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => resolve([]);
    });
    return all
      .filter((m) => !scope || m.scope === scope)
      .sort((a, b) => a.createdAt - b.createdAt);
  } catch {
    return [];
  }
}

export async function removeOfflineMutationV2(id: string): Promise<void> {
  if (!hasIdbAndCrypto()) return;
  try {
    const db = await openVaultDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(QUEUE_STORE, 'readwrite');
      tx.objectStore(QUEUE_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
}
