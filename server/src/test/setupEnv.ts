import { generateKeyPairSync } from 'node:crypto';

function ensureEnv(name: string, value: string): void {
  if (!process.env[name]) process.env[name] = value;
}

ensureEnv('NODE_ENV', 'test');
ensureEnv('PORT', '8791');
ensureEnv('DATABASE_URL', 'postgresql://ngwe_test:ngwe_test@127.0.0.1:5432/ngwe_authz');
ensureEnv('REDIS_URL', 'redis://127.0.0.1:6379');
ensureEnv('KEK_V1_HEX', '11'.repeat(32));
ensureEnv('BLIND_INDEX_PEPPER_HEX', '22'.repeat(32));
ensureEnv('INTERNAL_PROXY_SECRET', '');
ensureEnv('PASSKEY_CHALLENGE_SECRET', 'test-passkey-challenge-secret');
ensureEnv('COOKIE_SECURE', 'false');
ensureEnv('ALLOWED_ORIGINS', 'http://localhost:3000');
ensureEnv('MASTER_ADMIN_EMAIL', 'master-admin@example.com');

if (!process.env.ED25519_PRIVATE_KEY_B64 || !process.env.ED25519_PUBLIC_KEY_B64) {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  process.env.ED25519_PRIVATE_KEY_B64 = Buffer.from(
    privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    'utf8',
  ).toString('base64');
  process.env.ED25519_PUBLIC_KEY_B64 = Buffer.from(
    publicKey.export({ type: 'spki', format: 'pem' }).toString(),
    'utf8',
  ).toString('base64');
}
