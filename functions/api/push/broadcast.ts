import { jsonResponse, readBearerToken } from '../../_passkeyConfig';
import {
  firestoreDeleteDoc,
  firestoreListCollectionAll,
  isServerAdminUser,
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

    const adminOk = await isServerAdminUser(env, verified);
    if (!adminOk) {
      return jsonResponse({ error: 'FORBIDDEN_ADMIN_ONLY' }, 403);
    }

    const body = (await request.json().catch(() => null)) as {
      title?: string;
      content?: string;
      messageId?: string;
    } | null;

    const title = String(body?.title || '').trim().slice(0, 120);
    const content = String(body?.content || '').trim().slice(0, 320);
    if (!title || !content) {
      return jsonResponse({ error: 'MISSING_BROADCAST_CONTENT' }, 400);
    }

    const allSubs = await firestoreListCollectionAll(env, 'pushIndex');
    let sent = 0;
    let failed = 0;
    let purged = 0;

    for (const sub of allSubs) {
      const endpoint = String(sub.data.endpoint || '');
      const p256dh = String(sub.data.p256dh || '');
      const auth = String(sub.data.auth || '');
      const uid = String(sub.data.uid || sub.data.userId || '');
      if (!endpoint || !p256dh || !auth) continue;

      const res = await sendWebPushMessage(
        env,
        { endpoint, keys: { p256dh, auth } },
        {
          title: `📢 ${title}`,
          body: content,
          url: '/?open=notifications',
          openNotifications: true,
          tag: body?.messageId ? `ngwe-broadcast-${body.messageId}` : `ngwe-broadcast-${Date.now()}`,
        },
        'high',
      );
      if (res.ok) {
        sent++;
      } else {
        failed++;
        if (res.gone) {
          purged++;
          await firestoreDeleteDoc(env, `pushIndex/${sub.id}`).catch(() => {});
          if (uid) {
            await firestoreDeleteDoc(env, `users/${uid}/pushSubscriptions/${sub.id}`).catch(() => {});
          }
        }
      }
    }

    return jsonResponse({ total: allSubs.length, sent, failed, purged });
  } catch (err: any) {
    return jsonResponse({ error: 'BROADCAST_PUSH_FAILED', message: err?.message || 'Internal error' }, 500);
  }
};
