import assert from 'node:assert/strict';
import { createPublicKey, generateKeyPairSync, randomUUID } from 'node:crypto';
import { buildDoubleEntryLines } from './routes/ledger.js';
import {
  aesGcmDecrypt,
  aesGcmEncrypt,
  computeMerkleRoot,
  hashSecretArgon2id,
  sha256Hex,
  signPayloadEd25519,
  toNumeric4,
  verifyPayloadEd25519,
  verifySecretArgon2id,
} from './crypto/envelope.js';

const API_BASE = process.env.E2E_API_BASE || 'https://db4me.cc.cd/ngwe-api';
const REST_BASE = process.env.E2E_REST_BASE || 'https://db4me.cc.cd/rest/v1';

function sumMicroUnits(vals: string[]): bigint {
  return vals.reduce((acc, v) => {
    const clean = toNumeric4(v);
    const neg = clean.startsWith('-');
    const [whole, frac = '0000'] = (neg ? clean.slice(1) : clean).split('.');
    const micro = BigInt(whole) * 10000n + BigInt((frac + '0000').slice(0, 4));
    return acc + (neg ? -micro : micro);
  }, 0n);
}

async function runUnitChecks() {
  console.log('[unit] Testing toNumeric4 fixed-point normalization...');
  assert.equal(toNumeric4('1000000.125'), '1000000.1250');
  assert.equal(toNumeric4('0.1'), '0.1000');
  assert.equal(toNumeric4('-42.5'), '-42.5000');
  assert.equal(toNumeric4(null), '0.0000');

  console.log('[unit] Testing Double-Entry balance invariants (Debit == Credit)...');
  const cases: Array<Parameters<typeof buildDoubleEntryLines>[0]> = [
    { type: 'income', amount: 250000, category: 'salary', walletId: 'cash', currencyCode: 'MMK' },
    { type: 'expense', amount: 12500.75, category: 'food', walletId: 'cash', currencyCode: 'MMK' },
    {
      type: 'expense',
      amount: 10000,
      category: 'shopping',
      walletId: 'cash',
      currencyCode: 'MMK',
      splits: [
        { category: 'food', amount: 3333.33 },
        { category: 'transport', amount: 3333.33 },
      ],
    },
    { type: 'expense', amount: 50000, category: 'transfer', walletId: 'cash', currencyCode: 'MMK', isTransfer: true },
    { type: 'income', amount: 50000, category: 'transfer', walletId: 'bank', currencyCode: 'MMK', isTransfer: true },
    { type: 'income', amount: 7500, category: 'cat_reconcile', walletId: 'cash', currencyCode: 'MMK', isReconcile: true },
    { type: 'expense', amount: 2500, category: 'cat_reconcile', walletId: 'cash', currencyCode: 'MMK', isReconcile: true },
  ];

  for (const tc of cases) {
    const lines = buildDoubleEntryLines(tc);
    assert.ok(lines.length >= 2, 'Double entry must generate at least 2 lines');
    const totalDebit = sumMicroUnits(lines.map((l) => l.debit));
    const totalCredit = sumMicroUnits(lines.map((l) => l.credit));
    assert.equal(totalDebit, totalCredit, `Imbalanced entry for ${JSON.stringify(tc)}`);
    assert.ok(totalDebit > 0n, 'Non-zero ledger movement required');
  }

  console.log('[unit] Testing Merkle Tree + Ed25519 signature verification...');
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const root = computeMerkleRoot([sha256Hex('tx1'), sha256Hex('tx2'), sha256Hex('tx3')]);
  assert.equal(root.length, 64);
  const sig = signPayloadEd25519(root, privateKey);
  assert.equal(verifyPayloadEd25519(root, sig, publicKey), true);
  assert.equal(verifyPayloadEd25519(`${root}_tampered`, sig, publicKey), false);

  console.log('[unit] Testing AES-256-GCM envelope & OWASP Argon2id...');
  const key = Buffer.alloc(32, 0xab);
  const enc = aesGcmEncrypt(key, 'Sensitive Financial Note မြန်မာ');
  assert.equal(aesGcmDecrypt(key, enc.ciphertext, enc.ivTag), 'Sensitive Financial Note မြန်မာ');
  const wrongKey = Buffer.alloc(32, 0xcd);
  assert.throws(() => aesGcmDecrypt(wrongKey, enc.ciphertext, enc.ivTag));

  const hash = await hashSecretArgon2id('TestSecret#2026!');
  assert.ok(hash.startsWith('$argon2id$'));
  assert.equal(await verifySecretArgon2id(hash, 'TestSecret#2026!'), true);
  assert.equal(await verifySecretArgon2id(hash, 'WrongSecret'), false);
  console.log('[unit] All crypto & double-entry unit assertions PASSED!');
}

function extractRefreshCookiePair(res: Response): string {
  const hdrs = res.headers as unknown as { getSetCookie?: () => string[] };
  const cookies = typeof hdrs.getSetCookie === 'function' ? hdrs.getSetCookie() : [];
  const raw = cookies.find((c) => c.startsWith('ngwe_refresh=')) || res.headers.get('set-cookie') || '';
  assert.ok(raw.includes('ngwe_refresh='), 'Missing ngwe_refresh Set-Cookie');
  assert.ok(/HttpOnly/i.test(raw), 'Refresh cookie must be HttpOnly');
  assert.ok(/SameSite=Strict/i.test(raw), 'Refresh cookie must be SameSite=Strict');
  return raw.split(';')[0];
}

async function runLiveE2E() {
  console.log(`[e2e] Checking API health at ${API_BASE}/health...`);
  const healthRes = await fetch(`${API_BASE}/health`);
  assert.equal(healthRes.status, 200);
  const healthJson = (await healthRes.json()) as any;
  assert.equal(healthJson.ok, true);
  assert.equal(healthJson.db, 'up');
  assert.equal(healthJson.redis, 'up');

  console.log(`[e2e] Verifying PostgREST lockdown at ${REST_BASE}/accounts...`);
  const postgrestRes = await fetch(`${REST_BASE}/accounts`, { headers: { Accept: 'application/json' } });
  assert.equal(postgrestRes.status, 401, 'PostgREST anon must be blocked with 401');

  const email = 'qa-ledger-e2e@ngwesaryin.test';
  const password = 'QaStrongPassword#2026!';

  let loginRes = await fetch(`${API_BASE}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, displayName: 'QA Ledger E2E', preferredLang: 'my' }),
  });

  if (loginRes.status === 409) {
    loginRes = await fetch(`${API_BASE}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
  }
  assert.ok(loginRes.status === 200 || loginRes.status === 201, `Auth failed: ${loginRes.status}`);
  const loginJson = (await loginRes.json()) as any;
  assert.ok(loginJson.accessToken, 'Expected Ed25519 accessToken');
  const cookie1 = extractRefreshCookiePair(loginRes);

  console.log('[e2e] Verifying single-use Refresh Token rotation & Reuse Family Revocation...');
  const rotRes = await fetch(`${API_BASE}/auth/refresh`, {
    method: 'POST',
    headers: { Cookie: cookie1 },
  });
  assert.equal(rotRes.status, 200, 'First refresh rotation must succeed');
  const rotJson = (await rotRes.json()) as any;
  assert.ok(rotJson.accessToken);
  const cookie2 = extractRefreshCookiePair(rotRes);
  assert.notEqual(cookie1, cookie2, 'Rotated refresh token must differ');

  // Replay stale Cookie 1 -> MUST detect reuse and revoke entire family!
  const reuseRes = await fetch(`${API_BASE}/auth/refresh`, {
    method: 'POST',
    headers: { Cookie: cookie1 },
  });
  assert.equal(reuseRes.status, 401, 'Replaying stale refresh token must fail with 401');
  const reuseJson = (await reuseRes.json()) as any;
  assert.equal(reuseJson.error, 'REFRESH_TOKEN_REUSE_DETECTED');

  // Cookie 2 must now ALSO fail because the entire family was revoked!
  const revokedRes = await fetch(`${API_BASE}/auth/refresh`, {
    method: 'POST',
    headers: { Cookie: cookie2 },
  });
  assert.equal(revokedRes.status, 401, 'Current cookie in compromised family must also be rejected');

  // Fresh login for ledger verification
  const freshLogin = await fetch(`${API_BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(freshLogin.status, 200);
  const { accessToken } = (await freshLogin.json()) as { accessToken: string };
  const authHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${accessToken}`,
  };

  console.log('[e2e] Testing Idempotency Key deduplication & Append-Only Double-Entry Ledger...');
  const walletId = 'qa_wallet_mmk';
  const wRes = await fetch(`${API_BASE}/domains/wallets`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ id: walletId, name: 'QA Wallet', currency: 'MMK', exchangeRate: 1, initialBalance: 0 }),
  });
  assert.equal(wRes.status, 200);

  const tbBeforeRes = await fetch(`${API_BASE}/ledger/trial-balance`, { headers: authHeaders });
  assert.equal(tbBeforeRes.status, 200, 'trial-balance must return 200');
  const tbBefore = (await tbBeforeRes.json()) as any;
  const startBal = Number(tbBefore.wallets.find((w: any) => w.wallet_id === walletId)?.ledger_computed_balance || 0);

  const txId = `qa_tx_${Date.now()}`;
  const idemKey = randomUUID();
  const txPayload = {
    id: txId,
    type: 'expense',
    amount: 5000,
    category: 'cat_expense_food',
    walletId,
    currency: 'MMK',
    date: '2026-12-07',
    note: 'Encrypted E2E Test Lunch',
  };

  const post1 = await fetch(`${API_BASE}/ledger/transactions`, {
    method: 'POST',
    headers: { ...authHeaders, 'X-Idempotency-Key': idemKey },
    body: JSON.stringify(txPayload),
  });
  assert.equal(post1.status, 201);

  // Replay exact same UUID X-Idempotency-Key -> MUST replay cleanly (200) without double-debiting wallet!
  const post2 = await fetch(`${API_BASE}/ledger/transactions`, {
    method: 'POST',
    headers: { ...authHeaders, 'X-Idempotency-Key': idemKey },
    body: JSON.stringify(txPayload),
  });
  assert.equal(post2.status, 200);

  const stateRes = await fetch(`${API_BASE}/ledger/state`, { headers: authHeaders });
  assert.equal(stateRes.status, 200, '/ledger/state must succeed via v_active_journal_entries');
  const stateJson = (await stateRes.json()) as any;
  const createdStateTx = (stateJson.transactions || []).find((t: any) => t.id === txId);
  assert.ok(createdStateTx, 'Posted transaction must appear in active ledger state');
  assert.equal(createdStateTx.note, 'Encrypted E2E Test Lunch', 'DEK encrypted note must decrypt cleanly');

  const tbAfterPost = (await (await fetch(`${API_BASE}/ledger/trial-balance`, { headers: authHeaders })).json()) as any;
  assert.equal(tbAfterPost.balanced, true);
  const balAfterPost = Number(tbAfterPost.wallets.find((w: any) => w.wallet_id === walletId)?.ledger_computed_balance || 0);
  assert.equal(balAfterPost, startBal - 5000, 'Wallet must be debited ONCE despite idempotent retry');

  // Edit via PUT (append-only reverse + replace without passing date to verify date preservation)
  const putRes = await fetch(`${API_BASE}/ledger/transactions/${txId}`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify({ amount: 12000, note: 'Edited Lunch' }),
  });
  assert.equal(putRes.status, 200);
  const putJson = (await putRes.json()) as any;
  assert.ok(putJson.id && putJson.id !== txId, 'Edit must issue replacement entry ID');

  const tbAfterPut = (await (await fetch(`${API_BASE}/ledger/trial-balance`, { headers: authHeaders })).json()) as any;
  assert.equal(tbAfterPut.balanced, true);
  const balAfterPut = Number(tbAfterPut.wallets.find((w: any) => w.wallet_id === walletId)?.ledger_computed_balance || 0);
  assert.equal(balAfterPut, startBal - 12000, 'Reversing + replacement entry must reflect net -12000');

  // Delete via DELETE (append-only void + reversal -> net movement returns to 0!)
  const delRes = await fetch(`${API_BASE}/ledger/transactions/${txId}`, {
    method: 'DELETE',
    headers: authHeaders,
  });
  assert.equal(delRes.status, 200);

  const tbAfterDel = (await (await fetch(`${API_BASE}/ledger/trial-balance`, { headers: authHeaders })).json()) as any;
  assert.equal(tbAfterDel.balanced, true);
  const balAfterDel = Number(tbAfterDel.wallets.find((w: any) => w.wallet_id === walletId)?.ledger_computed_balance || 0);
  assert.equal(balAfterDel, startBal, 'Void reversal must restore exact starting wallet balance');

  console.log('[e2e] Verifying Ed25519 Merkle Anchoring & Statement Signature Verification...');
  const anchorRes = await fetch(`${API_BASE}/ledger/merkle/anchor`, {
    method: 'POST',
    headers: authHeaders,
  });
  assert.equal(anchorRes.status, 200);
  const anchorJson = (await anchorRes.json()) as any;
  assert.equal(anchorJson.empty, false);
  const pubKeyObj = createPublicKey(anchorJson.publicKeyPem);
  const batchDateStr = String(anchorJson.batch.batch_date).slice(0, 10);
  const expectedPayload = `NGWESARYIN_MERKLE_V1|${anchorJson.batch.owner_scope || ''}`;
  // Construct exact canonical payload matching /merkle/anchor
  const stateMe = (await (await fetch(`${API_BASE}/auth/me`, { headers: authHeaders })).json()) as any;
  const uid = stateMe.user.uid;
  const canonicalMerklePayload = `NGWESARYIN_MERKLE_V1|${uid}|${batchDateStr}|${anchorJson.batch.entry_count}|${anchorJson.batch.merkle_root}`;
  void expectedPayload;
  assert.equal(
    verifyPayloadEd25519(canonicalMerklePayload, anchorJson.batch.ed25519_signature, pubKeyObj),
    true,
    'Ed25519 Merkle batch signature must verify cryptographically',
  );

  // Also test Ed25519 CSV Export Seal
  const digest = sha256Hex('id,amount\ntx1,1000\n');
  const exportSignRes = await fetch(`${API_BASE}/ledger/export/sign`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ kind: 'csv', sha256: digest, recordCount: 1 }),
  });
  assert.equal(exportSignRes.status, 200);
  const exportSignJson = (await exportSignRes.json()) as any;
  assert.equal(
    verifyPayloadEd25519(exportSignJson.payload, exportSignJson.signature, createPublicKey(exportSignJson.publicKeyPem)),
    true,
  );

  console.log('[e2e] ALL LIVE HTTPS + POSTGRES + REDIS + CRYPTO E2E CHECKS PASSED!');
}

async function main() {
  await runUnitChecks();
  await runLiveE2E();
}

main().catch((err) => {
  console.error('[verifyBackendE2E] FAILED:', err);
  process.exit(1);
});
