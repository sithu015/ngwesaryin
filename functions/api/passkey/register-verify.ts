import { verifyRegistrationResponse } from '@simplewebauthn/server';
import type { RegistrationResponseJSON } from '@simplewebauthn/server';
import {
  base64UrlEncode,
  hasFirebaseAdminConfig,
  jsonResponse,
  PasskeyEnv,
  readBearerToken,
  resolvePasskeyOriginAndRpId,
  sha256Hex,
  verifyChallengeToken,
} from '../../_passkeyConfig';
import { firestoreSetDoc, verifyFirebaseIdToken } from '../../_firebaseAdminRest';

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

    const body = (await request.json().catch(() => null)) as {
      response?: RegistrationResponseJSON;
      challengeToken?: string;
      deviceLabel?: string;
    } | null;

    if (!body?.response || !body?.challengeToken) {
      return jsonResponse({ error: 'INVALID_PAYLOAD' }, 400);
    }

    const challengePayload = await verifyChallengeToken(
      env.PASSKEY_CHALLENGE_SECRET,
      body.challengeToken,
      'register',
      originCfg.rpID,
      originCfg.origin,
      verifiedUser.uid,
    );
    if (!challengePayload) {
      return jsonResponse({ error: 'CHALLENGE_EXPIRED_OR_INVALID' }, 400);
    }

    const verification = await verifyRegistrationResponse({
      response: body.response,
      expectedChallenge: challengePayload.challenge,
      expectedOrigin: originCfg.origin,
      expectedRPID: originCfg.rpID,
      requireUserVerification: false,
    });

    if (!verification.verified || !verification.registrationInfo) {
      return jsonResponse({ error: 'ATTESTATION_VERIFICATION_FAILED' }, 400);
    }

    const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;
    const credId = credential.id;
    const credIdHash = await sha256Hex(credId);
    const publicKeyBase64 = base64UrlEncode(credential.publicKey);
    const transports = Array.isArray(credential.transports) ? credential.transports : [];
    const nowIso = new Date().toISOString();
    const safeLabel =
      typeof body.deviceLabel === 'string' && body.deviceLabel.trim()
        ? body.deviceLabel.trim().slice(0, 80)
        : 'Passkey Device';

    const userPasskeyDoc = {
      credId,
      credIdHash,
      uid: verifiedUser.uid,
      deviceLabel: safeLabel,
      credentialDeviceType,
      credentialBackedUp: Boolean(credentialBackedUp),
      transports,
      createdAt: nowIso,
      updatedAt: nowIso,
      lastUsedAt: nowIso,
    };

    await firestoreSetDoc(env, `users/${verifiedUser.uid}/passkeys/${credId}`, userPasskeyDoc);
    await firestoreSetDoc(env, `passkeyIndex/${credIdHash}`, {
      credIdHash,
      credId,
      uid: verifiedUser.uid,
      publicKeyBase64,
      counter: credential.counter,
      transports,
      rpID: originCfg.rpID,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    return jsonResponse({ verified: true, passkey: userPasskeyDoc });
  } catch (err: any) {
    return jsonResponse({ error: 'REGISTER_VERIFY_FAILED', message: err?.message || 'Verification failed' }, 400);
  }
};
