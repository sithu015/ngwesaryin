import {
  hasFirebaseAdminConfig,
  jsonResponse,
  PasskeyEnv,
  readBearerToken,
  sha256Hex,
} from '../../_passkeyConfig';
import {
  firestoreDeleteDoc,
  firestoreGetDoc,
  firestoreListCollection,
  verifyFirebaseIdToken,
} from '../../_firebaseAdminRest';

export const onRequestPost = async (context: {
  request: Request;
  env: PasskeyEnv;
}): Promise<Response> => {
  try {
    const { request, env } = context;
    if (!hasFirebaseAdminConfig(env)) {
      return jsonResponse({ error: 'SERVER_NOT_CONFIGURED' }, 500);
    }

    const idToken = readBearerToken(request);
    const verifiedUser = idToken ? await verifyFirebaseIdToken(idToken, env) : null;
    if (!verifiedUser) {
      return jsonResponse({ error: 'UNAUTHORIZED' }, 401);
    }

    const body = (await request.json().catch(() => ({}))) as {
      credId?: string;
      all?: boolean;
    } | null;

    if (body?.all) {
      const docs = await firestoreListCollection(env, `users/${verifiedUser.uid}/passkeys`);
      for (const d of docs) {
        const credId = String(d.data.credId || d.id);
        const hash = String(d.data.credIdHash || (await sha256Hex(credId)));
        await firestoreDeleteDoc(env, `users/${verifiedUser.uid}/passkeys/${credId}`);
        await firestoreDeleteDoc(env, `passkeyIndex/${hash}`);
      }
      return jsonResponse({ revokedCount: docs.length });
    }

    const credId = typeof body?.credId === 'string' ? body.credId.trim() : '';
    if (!credId) {
      return jsonResponse({ error: 'CREDENTIAL_ID_REQUIRED' }, 400);
    }

    const hash = await sha256Hex(credId);
    const indexDoc = await firestoreGetDoc(env, `passkeyIndex/${hash}`);
    if (indexDoc && indexDoc.uid && indexDoc.uid !== verifiedUser.uid) {
      return jsonResponse({ error: 'FORBIDDEN' }, 403);
    }

    await firestoreDeleteDoc(env, `users/${verifiedUser.uid}/passkeys/${credId}`);
    await firestoreDeleteDoc(env, `passkeyIndex/${hash}`);
    return jsonResponse({ revoked: true, credId });
  } catch (err: any) {
    return jsonResponse({ error: 'REVOKE_FAILED', message: err?.message || 'Revoke failed' }, 500);
  }
};
