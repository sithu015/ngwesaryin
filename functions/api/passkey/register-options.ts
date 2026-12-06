import { generateRegistrationOptions } from '@simplewebauthn/server';
import type { AuthenticatorTransport } from '@simplewebauthn/server';
import {
  hasFirebaseAdminConfig,
  jsonResponse,
  PasskeyEnv,
  readBearerToken,
  resolvePasskeyOriginAndRpId,
  signChallengeToken,
} from '../../_passkeyConfig';
import { firestoreListCollection, verifyFirebaseIdToken } from '../../_firebaseAdminRest';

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

    const idToken = readBearerToken(request);
    const verifiedUser = idToken ? await verifyFirebaseIdToken(idToken, env) : null;
    if (!verifiedUser) {
      return jsonResponse({ error: 'UNAUTHORIZED' }, 401);
    }

    const existingDocs = await firestoreListCollection(env, `users/${verifiedUser.uid}/passkeys`);
    const excludeCredentials = existingDocs
      .map((d) => ({
        id: String(d.data.credId || d.id),
        transports: Array.isArray(d.data.transports)
          ? (d.data.transports as AuthenticatorTransport[])
          : undefined,
      }))
      .filter((c) => Boolean(c.id));

    const options = await generateRegistrationOptions({
      rpName: originCfg.rpName,
      rpID: originCfg.rpID,
      userName: verifiedUser.email || verifiedUser.uid,
      userID: new TextEncoder().encode(verifiedUser.uid),
      userDisplayName: verifiedUser.name || verifiedUser.email || 'NgweSarYin User',
      timeout: 60000,
      attestationType: 'none',
      excludeCredentials,
      authenticatorSelection: {
        residentKey: 'required',
        userVerification: 'preferred',
      },
    });

    const now = Date.now();
    const challengeToken = await signChallengeToken(env.PASSKEY_CHALLENGE_SECRET, {
      challenge: options.challenge,
      purpose: 'register',
      rpID: originCfg.rpID,
      origin: originCfg.origin,
      uid: verifiedUser.uid,
      iat: now,
      exp: now + 5 * 60 * 1000,
    });

    return jsonResponse({ options, challengeToken });
  } catch (err: any) {
    return jsonResponse({ error: 'REGISTER_OPTIONS_FAILED', message: err?.message || 'Internal error' }, 500);
  }
};
