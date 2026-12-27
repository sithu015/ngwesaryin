import { generateKeyPairSync, randomBytes } from 'node:crypto';

function ensureKeys() {
  if (!process.env.ED25519_PRIVATE_KEY_B64 || !process.env.ED25519_PUBLIC_KEY_B64) {
    const { privateKey, publicKey } = generateKeyPairSync('ed25519');
    process.env.ED25519_PRIVATE_KEY_B64 = Buffer.from(
      privateKey.export({ type: 'pkcs8', format: 'pem' }),
    ).toString('base64');
    process.env.ED25519_PUBLIC_KEY_B64 = Buffer.from(
      publicKey.export({ type: 'spki', format: 'pem' }),
    ).toString('base64');
  }
  if (!process.env.KEK_V1_HEX) process.env.KEK_V1_HEX = randomBytes(32).toString('hex');
  if (!process.env.BLIND_INDEX_PEPPER_HEX) {
    process.env.BLIND_INDEX_PEPPER_HEX = randomBytes(32).toString('hex');
  }
}

ensureKeys();

if (!process.env.DATABASE_URL) {
  process.env.DATABASE_URL = 'postgresql://ngwe_test:ngwe_test@127.0.0.1:5432/ngwe_ci_main';
}
if (!process.env.REDIS_URL) process.env.REDIS_URL = 'redis://127.0.0.1:6379';
process.env.COOKIE_SECURE = 'false';
process.env.NODE_ENV = 'test';
