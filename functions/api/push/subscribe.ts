import {
  base64UrlDecode,
  jsonResponse,
  readBearerToken,
  sha256Hex,
} from '../../_passkeyConfig';
import { firestoreSetDoc, verifyFirebaseIdToken } from '../../_firebaseAdminRest';
import { isValidPushEndpoint, type PushEnv } from '../../_pushConfig';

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

    const body = (await request.json().catch(() => null)) as {
      subscription?: { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
      lang?: 'my' | 'en';
      utcOffsetMinutes?: number;
      dailyReminderEnabled?: boolean;
      dailyReminderHour?: number;
      dailyReminderMinute?: number;
      skipIfLoggedToday?: boolean;
      deviceLabel?: string;
    } | null;

    const endpoint = String(body?.subscription?.endpoint || '').trim();
    const p256dh = String(body?.subscription?.keys?.p256dh || '').trim();
    const auth = String(body?.subscription?.keys?.auth || '').trim();

    if (!isValidPushEndpoint(endpoint)) {
      return jsonResponse({ error: 'INVALID_ENDPOINT' }, 400);
    }

    try {
      const pubBytes = base64UrlDecode(p256dh);
      const authBytes = base64UrlDecode(auth);
      if (pubBytes.length !== 65 || pubBytes[0] !== 0x04 || authBytes.length !== 16) {
        return jsonResponse({ error: 'INVALID_SUBSCRIPTION_KEYS' }, 400);
      }
    } catch {
      return jsonResponse({ error: 'INVALID_SUBSCRIPTION_KEYS' }, 400);
    }

    const subId = (await sha256Hex(`${verified.uid}:${endpoint}`)).slice(0, 40);
    const nowIso = new Date().toISOString();
    const lang: 'my' | 'en' = body?.lang === 'en' ? 'en' : 'my';
    const utcOffsetMinutes = Number.isFinite(Number(body?.utcOffsetMinutes))
      ? Math.max(-720, Math.min(840, Math.trunc(Number(body?.utcOffsetMinutes))))
      : 390;
    const dailyReminderHour = Number.isFinite(Number(body?.dailyReminderHour))
      ? Math.max(0, Math.min(23, Math.trunc(Number(body?.dailyReminderHour))))
      : 21;
    const dailyReminderMinute = Number.isFinite(Number(body?.dailyReminderMinute))
      ? Math.max(0, Math.min(59, Math.trunc(Number(body?.dailyReminderMinute))))
      : 0;

    const commonRecord = {
      id: subId,
      userId: verified.uid,
      endpoint,
      p256dh,
      auth,
      lang,
      utcOffsetMinutes,
      dailyReminderEnabled: body?.dailyReminderEnabled !== false,
      dailyReminderHour,
      dailyReminderMinute,
      skipIfLoggedToday: body?.skipIfLoggedToday !== false,
      deviceLabel: String(body?.deviceLabel || 'Web Device').slice(0, 80),
      updatedAt: nowIso,
    };

    await firestoreSetDoc(env, `users/${verified.uid}/pushSubscriptions/${subId}`, {
      ...commonRecord,
      createdAt: nowIso,
    });
    await firestoreSetDoc(env, `pushIndex/${subId}`, {
      ...commonRecord,
      uid: verified.uid,
      createdAt: nowIso,
    });

    return jsonResponse({ subscribed: true, id: subId });
  } catch (err: any) {
    return jsonResponse({ error: 'SUBSCRIBE_FAILED', message: err?.message || 'Internal error' }, 500);
  }
};
