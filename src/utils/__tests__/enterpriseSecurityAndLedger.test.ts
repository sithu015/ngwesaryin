import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { resolveDbEngine } from '../../lib/dbEngine';
import { hasEncryptedVaultSupport } from '../../lib/localEncryptedStore';
import { isEncryptedStorageVaultActive } from '../../utils/storage';
import {
  decryptBackupWithPassphrase,
  encryptBackupWithPassphrase,
  sha256HexClient,
} from '../e2eeBackup';

const ROOT = resolve(__dirname, '../../..');
const readRel = (rel: string) => readFileSync(resolve(ROOT, rel), 'utf8');

describe('Enterprise Dual-Engine & Data Security Suite', () => {
  describe('resolveDbEngine routing', () => {
    it('routes production, preview, staging & local hosts to postgres by default', () => {
      expect(resolveDbEngine({ envMode: '', hostname: 'www.ngwesaryin.cc.cd' })).toBe('postgres');
      expect(resolveDbEngine({ envMode: '', hostname: 'ngwesaryin.cc.cd' })).toBe('postgres');
      expect(resolveDbEngine({ envMode: '', hostname: 'app.ngwesaryin.cc.cd' })).toBe('postgres');
      expect(resolveDbEngine({ envMode: '', hostname: 'ngwesaryin.pages.dev' })).toBe('postgres');
      expect(resolveDbEngine({ envMode: '', hostname: 'preview-99.ngwesaryin.pages.dev' })).toBe('postgres');
      expect(resolveDbEngine({ envMode: '', hostname: 'dev.ngwesaryin.cc.cd' })).toBe('postgres');
      expect(resolveDbEngine({ envMode: '', hostname: 'ngwesaryin-dev.pages.dev' })).toBe('postgres');
      expect(resolveDbEngine({ envMode: '', hostname: 'preview-123.ngwesaryin-dev.pages.dev' })).toBe('postgres');
      expect(resolveDbEngine({ envMode: '', hostname: 'localhost' })).toBe('postgres');
      expect(resolveDbEngine({ envMode: '', hostname: '127.0.0.1' })).toBe('postgres');
    });

    it('honors explicit VITE_DB_ENGINE overrides', () => {
      expect(resolveDbEngine({ envMode: 'firestore', hostname: 'www.ngwesaryin.cc.cd' })).toBe('firestore');
      expect(resolveDbEngine({ envMode: 'firestore', hostname: 'dev.ngwesaryin.cc.cd' })).toBe('firestore');
      expect(resolveDbEngine({ envMode: 'postgres', hostname: 'www.ngwesaryin.cc.cd' })).toBe('postgres');
    });
  });

  describe('E2EE Backup Cryptography (PBKDF2-310k + AES-256-GCM)', () => {
    it('encrypts, round-trips lossless financial payloads, and rejects wrong passphrase or tampered ciphertext', async () => {
      const samplePayload = {
        version: 'v7.6.86',
        exportedAt: '2026-12-07T00:00:00.000Z',
        wallets: [{ id: 'cash', name: 'Cash', currency: 'MMK', balance: 2310000 }],
        transactions: [
          { id: 'tx_1', type: 'expense', amount: 12500.5, category: 'food', date: '2026-12-07' },
        ],
      };

      const envelope = await encryptBackupWithPassphrase(samplePayload, 'Ngwe#2026!Strong');
      expect(envelope.format).toBe('ngwesaryin-e2ee-backup-v1');
      expect(envelope.kdf).toBe('PBKDF2-SHA256');
      expect(envelope.iterations).toBe(310000);
      expect(envelope.cipher).toBe('AES-256-GCM');
      expect(envelope.saltB64.length).toBeGreaterThan(10);
      expect(envelope.ivB64.length).toBeGreaterThan(10);
      expect(envelope.ciphertextB64).not.toContain('2310000');

      const restored = await decryptBackupWithPassphrase<typeof samplePayload>(envelope, 'Ngwe#2026!Strong');
      expect(restored).toEqual(samplePayload);

      await expect(decryptBackupWithPassphrase(envelope, 'WrongPassphrase!')).rejects.toThrow();

      // Flip a character inside ciphertextB64 to verify AES-GCM auth tag catches tampering
      const tampered = {
        ...envelope,
        ciphertextB64:
          (envelope.ciphertextB64[0] === 'A' ? 'B' : 'A') + envelope.ciphertextB64.slice(1),
      };
      await expect(decryptBackupWithPassphrase(tampered, 'Ngwe#2026!Strong')).rejects.toThrow();

      await expect(encryptBackupWithPassphrase(samplePayload, '123')).rejects.toThrow('PASSPHRASE_TOO_SHORT');
    }, 30000);

    it('computes exact SHA-256 digests for Merkle & export verification', async () => {
      expect(await sha256HexClient('')).toBe(
        'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
      );
      expect(await sha256HexClient('abc')).toBe(
        'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
      );
    });
  });

  describe('Database, Proxy, & Defense-in-Depth Architecture Invariants', () => {
    const schemaSql = readRel('server/sql/001_ngwesaryin_enterprise_schema.sql');
    const paritySql = readRel('server/sql/003_v772_parity.sql');
    const storageSrc = readRel('src/utils/storage.ts');
    const headersSrc = readRel('public/_headers');
    const apiClientSrc = readRel('src/lib/postgresApiClient.ts');
    const vaultSrc = readRel('src/lib/localEncryptedStore.ts');
    const syncTransportSrc = readRel('src/lib/syncTransport.ts');
    const analyticsSrc = readRel('src/lib/analyticsService.ts');

    it('enforces PostgreSQL Double-Entry, NUMERIC(19,4), Idempotency, Immutability & FORCE RLS', () => {
      const ddlOnly = schemaSql.replace(/--.*$/gm, '');
      expect(ddlOnly).toContain('NUMERIC(19, 4)');
      expect(ddlOnly).not.toMatch(/\bFLOAT\b|\bDOUBLE PRECISION\b|\bREAL\b/i);
      expect(ddlOnly).toContain('verify_journal_entry_balanced()');
      expect(ddlOnly).toContain('trg_balance_check');
      expect(ddlOnly).toContain('idempotency_key UUID NOT NULL');
      expect(ddlOnly).toContain('PRIMARY KEY (owner_id, idempotency_key)');
      expect(ddlOnly).toContain('FORCE ROW LEVEL SECURITY');
      expect(ddlOnly).toContain('REVOKE ALL ON SCHEMA security FROM PUBLIC, anon, authenticated');
      expect(ddlOnly).toContain('REVOKE ALL ON SCHEMA archive FROM PUBLIC, anon, authenticated');
    });

    it('secures first-party proxy, no-store cache headers, RAM-only JWTs, and WebCrypto IndexedDB vault', () => {
      expect(headersSrc).toMatch(/\/api\/v2\/\*\s+Cache-Control:\s*no-store/);

      expect(apiClientSrc).toContain('let memoryAccessToken: string | null = null;');
      expect(apiClientSrc).not.toContain('localStorage.setItem');
      expect(apiClientSrc).toContain('refreshAccessTokenSingleFlight');

      expect(vaultSrc).toContain('AES-GCM');
      expect(vaultSrc).toContain('false, // Non-extractable key inside IndexedDB!');
      expect(storageSrc).toContain('hydrateEncryptedStorageVault');
      expect(storageSrc).toContain('__rawRemove(fullKey)');
      expect(storageSrc).toContain('__vaultRamCache');
      expect(paritySql).toContain('public.daily_notes');
      expect(paritySql).toContain('ENABLE ROW LEVEL SECURITY');
      expect(syncTransportSrc).toContain('routeSetDocToPostgres');
      expect(analyticsSrc).toContain("'/public/visitors'");
      expect(hasEncryptedVaultSupport()).toBe(false);
      expect(isEncryptedStorageVaultActive()).toBe(false);
    });
  });
});
