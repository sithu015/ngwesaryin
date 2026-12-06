import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SNAPSHOT_PATH = path.join(ROOT, '.dev-db-snapshot', 'firestore-snapshot.json');
const CONFIG_PATH = path.join(ROOT, 'firebase-applet-config.json');

const FIRESTORE_HOST = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8181').replace(/^https?:\/\//, '');
const AUTH_HOST = (process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099').replace(/^https?:\/\//, '');

async function waitForPort(url, label, timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.status < 500) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`${label} did not become ready within ${timeoutMs}ms (${url})`);
}

async function main() {
  if (!fs.existsSync(SNAPSHOT_PATH)) {
    throw new Error(`Snapshot file missing: ${SNAPSHOT_PATH}`);
  }
  const fbCfg = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
  const projectId = fbCfg.projectId || 'ngwesaryin';
  const dbId = fbCfg.firestoreDatabaseId || '(default)';
  const snapshot = JSON.parse(fs.readFileSync(SNAPSHOT_PATH, 'utf8'));
  const docs = Array.isArray(snapshot.documents) ? snapshot.documents : [];

  await waitForPort(`http://${FIRESTORE_HOST}/`, 'Firestore Emulator');
  await waitForPort(`http://${AUTH_HOST}/`, 'Auth Emulator');

  const fsBase = `http://${FIRESTORE_HOST}/v1/projects/${projectId}/databases/${dbId}/documents`;
  let okCount = 0;
  let failCount = 0;

  const CONCURRENCY = 25;
  for (let i = 0; i < docs.length; i += CONCURRENCY) {
    const chunk = docs.slice(i, i + CONCURRENCY);
    await Promise.all(
      chunk.map(async (doc) => {
        const cleanPath = String(doc.path || '').replace(/^\/+/, '');
        if (!cleanPath) return;
        const encoded = cleanPath.split('/').map((s) => encodeURIComponent(s)).join('/');
        try {
          const res = await fetch(`${fsBase}/${encoded}`, {
            method: 'PATCH',
            headers: {
              Authorization: 'Bearer owner',
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ fields: doc.fields || {} }),
          });
          if (res.ok) okCount++;
          else failCount++;
        } catch {
          failCount++;
        }
      }),
    );
  }

  // Seed Firebase Auth Emulator accounts matching cloned /users/{uid} docs
  // plus a ready-to-use local dev user (dev@ngwesaryin.local / DevPassword123!)
  const authBase = `http://${AUTH_HOST}/identitytoolkit.googleapis.com/v1/projects/${projectId}/accounts`;
  const userDocs = docs.filter((d) => /^users\/[^/]+$/.test(d.path));
  let authSeeded = 0;

  for (const uDoc of userDocs) {
    const uid = uDoc.path.split('/')[1];
    const email = uDoc.fields?.email?.stringValue || `${uid}@dev.ngwesaryin.local`;
    const displayName = uDoc.fields?.displayName?.stringValue || 'Cloned User';
    try {
      const r = await fetch(authBase, {
        method: 'POST',
        headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          localId: uid,
          email,
          displayName,
          emailVerified: true,
          password: 'DevPassword123!',
        }),
      });
      if (r.ok) authSeeded++;
    } catch {}
  }

  try {
    const devRes = await fetch(authBase, {
      method: 'POST',
      headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        localId: 'dev-local-tester',
        email: 'dev@ngwesaryin.local',
        displayName: 'Local Dev Tester',
        emailVerified: true,
        password: 'DevPassword123!',
      }),
    });
    if (!devRes.ok) {
      console.warn('Dev auth account seed warning:', devRes.status, await devRes.text());
    }
    await fetch(`${fsBase}/users/dev-local-tester`, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fields: {
          userId: { stringValue: 'dev-local-tester' },
          email: { stringValue: 'dev@ngwesaryin.local' },
          displayName: { stringValue: 'Local Dev Tester' },
          plan: { stringValue: 'premium' },
          updatedAt: { stringValue: new Date().toISOString() },
        },
      }),
    });
  } catch {}

  console.log(
    JSON.stringify({
      firestoreSeeded: okCount,
      firestoreFailed: failCount,
      authAccountsSeeded: authSeeded + 1,
      devLoginEmail: 'dev@ngwesaryin.local',
      devLoginPassword: 'DevPassword123!',
    }),
  );
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
