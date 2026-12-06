import { jsonResponse, readBearerToken, sha256Hex } from '../../_passkeyConfig';
import {
  firestoreDeleteDoc,
  firestoreListCollection,
  verifyFirebaseIdToken,
} from '../../_firebaseAdminRest';
import type { PushEnv } from '../../_pushConfig';

export const onRequestPost = async (context: {
  request: Request;
  env: PushEnv;
}): Promise<Response> => {
  try {
    const { request, env } = context;
    const idToken = readBearerToken(request);
    const verified = idToken ? await verifyFirebaseIdToken(idToken, env) : null;
    if (!verified) {
      return jsonResponse({ error: 'UNAUTHORIZED' }, 401);
    }

    const body = (await request.json().catch(() => ({}))) as {
      endpoint?: string;
      id?: string;
      all?: boolean;
    } | null;

    if (body?.all) {
      const subs = await firestoreListCollection(env, `users/${verified.uid}/pushSubscriptions`);
      for (const s of subs) {
        await firestoreDeleteDoc(env, `users/${verified.uid}/pushSubscriptions/${s.id}`).catch(() => {});
        await firestoreDeleteDoc(env, `pushIndex/${s.id}`).catch(() => {});
      }
      return jsonResponse({ removed: subs.length });
    }

    let subId = String(body?.id || '').trim();
    const endpoint = String(body?.endpoint || '').trim();
    if (!subId && endpoint) {
      subId = (await sha256Hex(`${verified.uid}:${endpoint}`)).slice(0, 40);
    }
    if (!subId) {
      return jsonResponse({ error: 'MISSING_SUBSCRIPTION_ID' }, 400);
    }

    await firestoreDeleteDoc(env, `users/${verified.uid}/pushSubscriptions/${subId}`);
    await firestoreDeleteDoc(env, `pushIndex/${subId}`);
    return jsonResponse({ removed: 1, id: subId });
  } catch (err: any) {
    return jsonResponse({ error: 'UNSUBSCRIBE_FAILED', message: err?.message || 'Internal error' }, 500);
  }
};
