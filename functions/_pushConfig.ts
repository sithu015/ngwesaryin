import { hasFirebaseAdminConfig, type PasskeyEnv } from './_passkeyConfig';

export interface PushEnv extends PasskeyEnv {
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
  PUSH_CRON_SECRET?: string;
}

export const DEFAULT_VAPID_SUBJECT = 'https://www.ngwesaryin.cc.cd';

export function isPushServerConfigured(env: PushEnv): boolean {
  return Boolean(
    env.VAPID_PUBLIC_KEY?.trim() &&
      env.VAPID_PRIVATE_KEY?.trim() &&
      hasFirebaseAdminConfig(env),
  );
}

export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function isValidPushEndpoint(endpoint: string): boolean {
  if (!endpoint || endpoint.length < 10 || endpoint.length > 2048) return false;
  try {
    const parsed = new URL(endpoint);
    if (parsed.protocol === 'https:') return true;
    return (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    );
  } catch {
    return false;
  }
}
