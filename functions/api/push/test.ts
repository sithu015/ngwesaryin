import { jsonResponse, readBearerToken, sha256Hex } from '../../_passkeyConfig';
import {
  firestoreDeleteDoc,
  firestoreGetDoc,
  firestoreListCollection,
  verifyFirebaseIdToken,
} from '../../_firebaseAdminRest';
import { isPushServerConfigured, type PushEnv } from '../../_pushConfig';
import { sendWebPushMessage } from '../../_webPush';

export const onRequestPost = async (context: {
  request: Request;
  env: PushEnv;
}): Promise<Response> => {
  try {
    const { request, env } = context;
    if (!isPushServerConfigured(env)) {
      return jsonResponse({ error: 'PUSH_SERVER_NOT_CONFIGURED' }, 503);
    }

    const idToken = readBearerToken(request);
    const verified = idToken ? await verifyFirebaseIdToken(idToken, env) : null;
    if (!verified) {
      return jsonResponse({ error: 'UNAUTHORIZED' }, 401);
    }

    const body = (await request.json().catch(() => ({}))) as {
      endpoint?: string;
      lang?: 'my' | 'en';
    } | null;

    let subs: Array<{ id: string; data: Record<string, any> }> = [];
    if (body?.endpoint) {
      const subId = (await sha256Hex(`${verified.uid}:${String(body.endpoint).trim()}`)).slice(0, 40);
      const docData = await firestoreGetDoc(env, `users/${verified.uid}/pushSubscriptions/${subId}`);
      if (docData) subs = [{ id: subId, data: docData }];
    }
    if (subs.length === 0) {
      subs = await firestoreListCollection(env, `users/${verified.uid}/pushSubscriptions`);
    }
    if (subs.length === 0) {
      return jsonResponse({ error: 'NO_ACTIVE_PUSH_SUBSCRIPTION' }, 404);
    }

    const lang = body?.lang === 'en' ? 'en' : 'my';
    let sent = 0;
    let failed = 0;
    let purged = 0;
    const statuses: number[] = [];

    for (const sub of subs) {
      const endpoint = String(sub.data.endpoint || '');
      const p256dh = String(sub.data.p256dh || '');
      const auth = String(sub.data.auth || '');
      if (!endpoint || !p256dh || !auth) continue;

      const result = await sendWebPushMessage(
        env,
        { endpoint, keys: { p256dh, auth } },
        {
          title: lang === 'my' ? 'ငွေစာရင်း — Background Push စမ်းသပ်ချက်' : 'NgweSarYin — Background Push Test',
          body:
            lang === 'my'
              ? 'App ပိတ်ထားချိန်တွင်လည်း ဤကဲ့သို့ သတိပေးချက်များ လက်ခံရရှိပါမည်။'
              : 'Your device can now receive alerts even when the app is closed.',
          url: '/?open=notifications',
          openNotifications: true,
          tag: `ngwe-test-${Date.now()}`,
        },
        'high',
      );
      statuses.push(result.status);
      if (result.ok) {
        sent++;
      } else {
        failed++;
        if (result.gone) {
          purged++;
          await firestoreDeleteDoc(env, `users/${verified.uid}/pushSubscriptions/${sub.id}`).catch(() => {});
          await firestoreDeleteDoc(env, `pushIndex/${sub.id}`).catch(() => {});
        }
      }
    }

    if (sent === 0) {
      return jsonResponse({ error: "PUSH_DELIVERY_FAILED", sent, failed, purged, statuses }, 422);
    }
    return jsonResponse({ sent, failed, purged, statuses }, 200);
  } catch (err: any) {
    return jsonResponse({ error: 'PUSH_TEST_FAILED', message: err?.message || 'Internal error' }, 500);
  }
};
