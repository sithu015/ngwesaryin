import { generateAuthenticationOptions } from '@simplewebauthn/server';
import type { AuthenticatorTransport } from '@simplewebauthn/server';
import {
  jsonResponse,
  PasskeyEnv,
  PasskeyPurpose,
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
    if (!env.PASSKEY_CHALLENGE_SECRET) {
      return jsonResponse({ error: 'SERVER_NOT_CONFIGURED' }, 500);
    }

    const originCfg = resolvePasskeyOriginAndRpId(request.url, request.headers.get('origin'), env);
    if (!('rpID' in originCfg)) {
      return jsonResponse({ error: originCfg.error, message: originCfg.message }, 400);
    }

    const body = (await request.json().catch(() => ({}))) as { purpose?: PasskeyPurpose } | null;
    const purpose: PasskeyPurpose = body?.purpose === 'reauth' ? 'reauth' : 'login';

    let verifiedUid: string | undefined;
    let allowCredentials:
      | Array<{ id: string; transports?: AuthenticatorTransport[] }>
      | undefined;

    if (purpose === 'reauth') {
      const idToken = readBearerToken(request);
      const verifiedUser = idToken ? await verifyFirebaseIdToken(idToken, env) : null;
      if (!verifiedUser) {
        return jsonResponse({ error: 'UNAUTHORIZED' }, 401);
      }
      verifiedUid = verifiedUser.uid;
      const userPasskeys = await firestoreListCollection(env, `users/${verifiedUid}/passkeys`);
      allowCredentials = userPasskeys
        .map((d) => ({
          id: String(d.data.credId || d.id),
          transports: Array.isArray(d.data.transports)
            ? (d.data.transports as AuthenticatorTransport[])
            : undefined,
        }))
        .filter((c) => Boolean(c.id));
    }

    const options = await generateAuthenticationOptions({
      rpID: originCfg.rpID,
      allowCredentials,
      timeout: 60000,
      userVerification: 'preferred',
    });

    const now = Date.now();
    const challengeToken = await signChallengeToken(env.PASSKEY_CHALLENGE_SECRET, {
      challenge: options.challenge,
      purpose,
      rpID: originCfg.rpID,
      origin: originCfg.origin,
      ...(verifiedUid ? { uid: verifiedUid } : {}),
      iat: now,
      exp: now + 5 * 60 * 1000,
    });

    return jsonResponse({ options, challengeToken });
  } catch (err: any) {
    return jsonResponse({ error: 'LOGIN_OPTIONS_FAILED', message: err?.message || 'Internal error' }, 500);
  }
};
