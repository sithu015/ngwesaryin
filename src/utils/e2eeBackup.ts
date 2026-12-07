/**
 * Optional User-Controlled End-to-End Encrypted (E2EE) Backup Export & Restore
 * Uses WebCrypto PBKDF2-SHA256 (310,000 iterations) + AES-256-GCM authenticated encryption.
 * Also supports SHA-256 digest computation for Ed25519 digital statement signing.
 */

export interface E2EEBackupEnvelope {
  format: 'ngwesaryin-e2ee-backup-v1';
  kdf: 'PBKDF2-SHA256';
  iterations: 310000;
  cipher: 'AES-256-GCM';
  saltB64: string;
  ivB64: string;
  ciphertextB64: string;
  exportedAt: string;
}

function bytesToB64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function b64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

async function derivePassphraseAesKey(
  passphrase: string,
  salt: Uint8Array<ArrayBuffer>,
  usage: 'encrypt' | 'decrypt',
): Promise<CryptoKey> {
  const keyMat = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations: 310000,
      hash: 'SHA-256',
    },
    keyMat,
    { name: 'AES-GCM', length: 256 },
    false,
    [usage],
  );
}

export async function sha256HexClient(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function encryptBackupWithPassphrase(
  payload: unknown,
  passphrase: string,
): Promise<E2EEBackupEnvelope> {
  if (!passphrase || passphrase.length < 6) {
    throw new Error('PASSPHRASE_TOO_SHORT');
  }
  const salt = crypto.getRandomValues(new Uint8Array(16)) as Uint8Array<ArrayBuffer>;
  const iv = crypto.getRandomValues(new Uint8Array(12)) as Uint8Array<ArrayBuffer>;
  const aesKey = await derivePassphraseAesKey(passphrase, salt, 'encrypt');
  const plainBytes = new TextEncoder().encode(JSON.stringify(payload));
  const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, plainBytes);
  return {
    format: 'ngwesaryin-e2ee-backup-v1',
    kdf: 'PBKDF2-SHA256',
    iterations: 310000,
    cipher: 'AES-256-GCM',
    saltB64: bytesToB64(salt),
    ivB64: bytesToB64(iv),
    ciphertextB64: bytesToB64(new Uint8Array(cipherBuf)),
    exportedAt: new Date().toISOString(),
  };
}

export async function decryptBackupWithPassphrase<T = unknown>(
  envelope: E2EEBackupEnvelope,
  passphrase: string,
): Promise<T> {
  if (envelope?.format !== 'ngwesaryin-e2ee-backup-v1') {
    throw new Error('UNSUPPORTED_E2EE_FORMAT');
  }
  const salt = new Uint8Array(b64ToBytes(envelope.saltB64)) as Uint8Array<ArrayBuffer>;
  const iv = new Uint8Array(b64ToBytes(envelope.ivB64)) as Uint8Array<ArrayBuffer>;
  const ciphertext = new Uint8Array(b64ToBytes(envelope.ciphertextB64)) as Uint8Array<ArrayBuffer>;
  const aesKey = await derivePassphraseAesKey(passphrase, salt, 'decrypt');
  const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, aesKey, ciphertext);
  return JSON.parse(new TextDecoder().decode(plainBuf)) as T;
}
