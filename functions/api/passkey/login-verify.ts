import { verifyAuthenticationResponse } from '@simplewebauthn/server';
import type { AuthenticationResponseJSON, AuthenticatorTransport } from '@simplewebauthn/server';
import {
  base64UrlDecode,
  hasFirebaseAdminConfig,
  jsonResponse,
  PasskeyEnv,
  PasskeyPurpose,
  readBearerToken,
  resolvePasskeyOriginAndRpId,
  sha256Hex,
  verifyChallengeToken,
} from '../../_passkeyConfig';
import {
  createFirebaseCustomToken,
  firestoreGetDoc,
  firestoreSetDoc,
  verifyFirebaseIdToken,
} from '../../_firebaseAdminRest';

export const onRequestPost = async (context: {
  request: Request;
  env: PasskeyEnv;
}): Promise<Response> => {
  try {
    const { request, env } = context;
    if (!env.PASSKEY_CHALLENGE_SECRET || !hasFirebaseAdminConfig(env)) {
      return jsonResponse({ error: 'SERVER_NOT_CONFIGURED' }, 500);
    }

    const originCfg = resolvePasskeyOriginAndRpId(request.url, request.headers.get('origin'), env);
    if (!('rpID' in originCfg)) {
      return jsonResponse({ error: originCfg.error, message: originCfg.message }, 400);
    }

    const body = (await request.json().catch(() => null)) as {
      response?: AuthenticationResponseJSON;
      challengeToken?: string;
      purpose?: PasskeyPurpose;
    } | null;

    if (!body?.response || !body?.challengeToken || !body.response.id) {
      return jsonResponse({ error: 'INVALID_PAYLOAD' }, 400);
    }

    const purpose: PasskeyPurpose = body.purpose === 'reauth' ? 'reauth' : 'login';
    let expectedUid: string | undefined;
    if (purpose === 'reauth') {
      const idToken = readBearerToken(request);
      const verifiedUser = idToken ? await verifyFirebaseIdToken(idToken, env) : null;
      if (!verifiedUser) {
        return jsonResponse({ error: 'UNAUTHORIZED' }, 401);
      }
      expectedUid = verifiedUser.uid;
    }

    const challengePayload = await verifyChallengeToken(
      env.PASSKEY_CHALLENGE_SECRET,
      body.challengeToken,
      purpose,
      originCfg.rpID,
      originCfg.origin,
      expectedUid,
    );
    if (!challengePayload) {
      return jsonResponse({ error: 'CHALLENGE_EXPIRED_OR_INVALID' }, 400);
    }

    const credIdHash = await sha256Hex(body.response.id);
    const indexEntry = await firestoreGetDoc(env, `passkeyIndex/${credIdHash}`);
    if (!indexEntry || !indexEntry.uid || !indexEntry.publicKeyBase64) {
      return jsonResponse({ error: 'PASSKEY_NOT_FOUND' }, 404);
    }

    if (expectedUid && indexEntry.uid !== expectedUid) {
      return jsonResponse({ error: 'PASSKEY_UID_MISMATCH' }, 403);
    }

    const publicKeyBytes = base64UrlDecode(String(indexEntry.publicKeyBase64));
    const verification = await verifyAuthenticationResponse({
      response: body.response,
      expectedChallenge: challengePayload.challenge,
      expectedOrigin: originCfg.origin,
      expectedRPID: originCfg.rpID,
      requireUserVerification: false,
      credential: {
        id: String(indexEntry.credId || body.response.id),
        publicKey: new Uint8Array(publicKeyBytes),
        counter: Number(indexEntry.counter || 0),
        transports: Array.isArray(indexEntry.transports)
          ? (indexEntry.transports as AuthenticatorTransport[])
          : undefined,
      },
    });

    if (!verification.verified) {
      return jsonResponse({ error: 'ASSERTION_VERIFICATION_FAILED' }, 401);
    }

    const nowIso = new Date().toISOString();
    const uid = String(indexEntry.uid);
    const credId = String(indexEntry.credId || body.response.id);

    await firestoreSetDoc(
      env,
      `passkeyIndex/${credIdHash}`,
      {
        counter: verification.authenticationInfo.newCounter,
        updatedAt: nowIso,
      },
      ['counter', 'updatedAt'],
    );
    await firestoreSetDoc(
      env,
      `users/${uid}/passkeys/${credId}`,
      {
        lastUsedAt: nowIso,
        updatedAt: nowIso,
      },
      ['lastUsedAt', 'updatedAt'],
    ).catch(() => {});

    if (purpose === 'reauth') {
      return jsonResponse({ verified: true, reauthenticated: true, uid });
    }

    const customToken = await createFirebaseCustomToken(env, uid, { authMethod: 'passkey' });
    return jsonResponse({ verified: true, customToken, uid });
  } catch (err: any) {
    return jsonResponse({ error: 'LOGIN_VERIFY_FAILED', message: err?.message || 'Verification failed' }, 400);
  }
};
