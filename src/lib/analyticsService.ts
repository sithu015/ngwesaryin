import { collection, doc, getDoc, query, orderBy, limit, onSnapshot, setDoc, deleteDoc, getCountFromServer } from 'firebase/firestore';
import { db, isQuotaExhausted, safeDeleteDoc } from './firebase';
import { VisitorDoc } from '../types';
import { safeGetItem, safeSetItem, safeRemoveItem } from '../utils/storage';
import { generateEntityId } from '../utils/identity';
import { isPostgresEngine } from './dbEngine';
import { apiRequest, getInMemoryAccessToken } from './postgresApiClient';

const VISITOR_ID_KEY = 'ngwe_visitor_id';
const SESSION_LOGGED_KEY = 'ngwe_session_logged';

/**
 * Convert ISO 2-letter Country Code to Flag Emoji (e.g. "MM" -> "🇲🇲")
 */
export function getCountryFlag(countryCode: string): string {
  if (!countryCode || countryCode.length !== 2) return '🌐';
  const codePoints = countryCode
    .toUpperCase()
    .split('')
    .map((char) => 127397 + char.charCodeAt(0));
  return String.fromCodePoint(...codePoints);
}

/**
 * Infer Country & City from TimeZone if API fails
 */
function inferGeoFromTimeZone(): { country: string; countryCode: string; city: string } {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    if (tz.includes('Yangon') || tz.includes('Rangoon')) {
      return { country: 'Myanmar', countryCode: 'MM', city: 'Yangon' };
    } else if (tz.includes('Bangkok')) {
      return { country: 'Thailand', countryCode: 'TH', city: 'Bangkok' };
    } else if (tz.includes('Singapore')) {
      return { country: 'Singapore', countryCode: 'SG', city: 'Singapore' };
    } else if (tz.includes('Tokyo')) {
      return { country: 'Japan', countryCode: 'JP', city: 'Tokyo' };
    } else if (tz.includes('Kuala_Lumpur')) {
      return { country: 'Malaysia', countryCode: 'MY', city: 'Kuala Lumpur' };
    } else if (tz.includes('Seoul')) {
      return { country: 'South Korea', countryCode: 'KR', city: 'Seoul' };
    } else if (tz.includes('London')) {
      return { country: 'United Kingdom', countryCode: 'GB', city: 'London' };
    } else if (tz.includes('America')) {
      return { country: 'United States', countryCode: 'US', city: 'United States' };
    }
  } catch {
    // Ignore
  }
  return { country: 'Myanmar', countryCode: 'MM', city: 'Yangon' }; // Default for Ngwe Manager primary user base
}

/**
 * Infer Country & City from local device TimeZone (privacy-safe: avoids leaking client IP to third-party geo APIs).
 */
async function fetchGeoLocation(): Promise<{
  country: string;
  countryCode: string;
  city: string;
  ip?: string;
  geoInferred?: boolean;
}> {
  return fetchGeoLocationFallback();
}

function fetchGeoLocationFallback() {
  const inferred = inferGeoFromTimeZone();
  return {
    country: inferred.country,
    countryCode: inferred.countryCode,
    city: inferred.city,
    geoInferred: true,
  };
}

/**
 * Detect Device & Browser (includes iPadOS touch Macintosh & Android tablets)
 */
function getDeviceAndBrowserInfo(): {
  device: 'mobile' | 'desktop' | 'tablet';
  browser: string;
} {
  const ua = (navigator.userAgent || '').toLowerCase();
  const isTouchMac =
    typeof navigator !== 'undefined' &&
    /macintosh/.test(ua) &&
    (navigator.maxTouchPoints || 0) > 1;
  const isAndroidTablet = ua.includes('android') && !ua.includes('mobile');
  let device: 'mobile' | 'desktop' | 'tablet' = 'desktop';

  if (/ipad|tablet|playbook|silk/i.test(ua) || isTouchMac || isAndroidTablet) {
    device = 'tablet';
  } else if (/mobile|iphone|android|ipod/i.test(ua)) {
    device = 'mobile';
  }

  let browser = 'Unknown';
  if (ua.includes('edg') || ua.includes('edge')) browser = 'Edge';
  else if (ua.includes('opr') || ua.includes('opera')) browser = 'Opera';
  else if (ua.includes('chrome')) browser = 'Chrome';
  else if (ua.includes('safari')) browser = 'Safari';
  else if (ua.includes('firefox')) browser = 'Firefox';

  return { device, browser };
}

/**
 * Track Visitor & Guest Session
 */
export async function trackVisitorSession(user?: {
  uid: string;
  displayName?: string | null;
  email?: string | null;
} | null): Promise<void> {
  // If Firestore daily write quota is currently exhausted, do not attempt tracking
  if (isQuotaExhausted()) {
    return;
  }

  try {
    const isMember = Boolean(user?.uid);
    let targetDocId: string;

    if (isMember) {
      // 1. Registered member is ALWAYS tracked by their permanent account UID with u_ prefix
      targetDocId = `u_${user!.uid}`;

      // Clean up previous anonymous guest ID silently if this device previously had one
      const previousGuestId = safeGetItem(VISITOR_ID_KEY);
      if (previousGuestId && previousGuestId !== targetDocId) {
        if (!isPostgresEngine() && (previousGuestId.startsWith('v_') || previousGuestId.startsWith('g_'))) {
          deleteDoc(doc(db, 'visitors', previousGuestId)).catch(() => {});
        }
        safeRemoveItem(VISITOR_ID_KEY);
      }

      // Also clean up any legacy raw-UID visitor doc (without u_ prefix) silently
      if (!isPostgresEngine() && user!.uid && user!.uid !== targetDocId) {
        deleteDoc(doc(db, 'visitors', user!.uid)).catch(() => {});
      }
    } else {
      // 2. Anonymous Guest Visitor - MUST strictly start with v_
      let guestId = safeGetItem(VISITOR_ID_KEY);
      if (!guestId || !guestId.startsWith('v_')) {
        guestId = generateEntityId('v');
        safeSetItem(VISITOR_ID_KEY, guestId);
      }
      targetDocId = guestId;
    }

    const sessionLogged = sessionStorage.getItem(`${SESSION_LOGGED_KEY}_${targetDocId}`);
    const isNewSession = !sessionLogged;

    if (isNewSession) {
      sessionStorage.setItem(`${SESSION_LOGGED_KEY}_${targetDocId}`, 'true');
    }

    // PostgreSQL first-party visitor telemetry path (bypasses Firestore when postgres engine active)
    if (isPostgresEngine()) {
      if (!isNewSession) return;
      const geo = await fetchGeoLocation();
      const { device, browser } = getDeviceAndBrowserInfo();
      const hasToken = Boolean(getInMemoryAccessToken());
      await apiRequest('/public/visitors', {
        method: 'POST',
        skipAuth: !hasToken,
        retryOn401: false,
        body: JSON.stringify({
          id: targetDocId,
          isGuest: !isMember,
          userName: isMember
            ? user!.displayName || user!.email?.split('@')[0] || 'Member'
            : 'Guest Visitor',
          country: geo.country || 'Myanmar',
          countryCode: geo.countryCode || 'MM',
          city: geo.city || 'Yangon',
          device,
          browser,
          geoInferred: !!geo.geoInferred,
        }),
      }).catch(() => {});
      return;
    }

    // Fetch Geo & Device Details
    const geo = await fetchGeoLocation();
    const { device, browser } = getDeviceAndBrowserInfo();
    const now = Date.now();

    const docRef = doc(db, 'visitors', targetDocId);
    let prevData: VisitorDoc | null = null;

    try {
      const snapshot = await getDoc(docRef);
      if (snapshot.exists()) {
        prevData = snapshot.data() as VisitorDoc;
      }
    } catch {
      // Continue even if getDoc fails
    }

    const prevCount = prevData?.visitCount || 0;
    const lastActive = prevData?.lastActiveAt || 0;
    const isStale = Date.now() - lastActive > 5 * 60 * 1000; // 5 minutes buffer

    if (!isNewSession && !isStale && prevData) {
      // Already tracked recently, skip writing to save daily Firestore write units
      return;
    }

    const newVisitCount = isNewSession ? prevCount + 1 : Math.max(1, prevCount);

    if (isMember) {
      // MEMBER PAYLOAD - Guaranteed isGuest: false, permanent user account data
      const payload: Record<string, any> = {
        id: targetDocId,
        isGuest: false,
        userId: user!.uid,
        userEmail: user!.email || prevData?.userEmail || '',
        userName: user!.displayName || user!.email?.split('@')[0] || prevData?.userName || 'Member',
        country: geo.country || prevData?.country || 'Myanmar',
        countryCode: geo.countryCode || prevData?.countryCode || 'MM',
        city: geo.city || prevData?.city || 'Yangon',
        // [v7.5.64 C-10] Carry the inference flag so the Admin Panel can
        // mark this row as estimated and keep it out of the country chart.
        geoInferred: !!geo.geoInferred,
        device,
        browser,
        visitCount: newVisitCount,
        lastActiveAt: now,
      };

      if (geo.ip) payload.ip = geo.ip;
      if (!prevData?.firstSeenAt) payload.firstSeenAt = now;

      await setDoc(docRef, payload, { merge: true }).catch(() => {});
    } else {
      // GUEST PAYLOAD - Pure anonymous guest
      // Safety check: Never overwrite an existing member record or non-guest ID with guest data!
      if (!targetDocId.startsWith('v_') || prevData?.userId || prevData?.userEmail || prevData?.id?.startsWith('u_') || prevData?.isGuest === false) {
        const freshGuestId = generateEntityId('v');
        safeSetItem(VISITOR_ID_KEY, freshGuestId);
        const freshDocRef = doc(db, 'visitors', freshGuestId);
        const guestPayload: Record<string, any> = {
          id: freshGuestId,
          isGuest: true,
          userName: 'Guest Visitor',
          country: geo.country || 'Myanmar',
          countryCode: geo.countryCode || 'MM',
          city: geo.city || 'Yangon',
          geoInferred: !!geo.geoInferred,
          device,
          browser,
          visitCount: 1,
          firstSeenAt: now,
          lastActiveAt: now,
        };
        if (geo.ip) guestPayload.ip = geo.ip;
        await setDoc(freshDocRef, guestPayload).catch(() => {});
        return;
      }

      const payload: Record<string, any> = {
        id: targetDocId,
        isGuest: true,
        userName: 'Guest Visitor',
        country: geo.country || prevData?.country || 'Myanmar',
        countryCode: geo.countryCode || prevData?.countryCode || 'MM',
        city: geo.city || prevData?.city || 'Yangon',
        // [v7.5.64 C-10] Carry the inference flag (see member payload).
        geoInferred: !!geo.geoInferred,
        device,
        browser,
        visitCount: newVisitCount,
        lastActiveAt: now,
      };

      if (geo.ip) payload.ip = geo.ip;
      if (!prevData?.firstSeenAt) payload.firstSeenAt = now;

      await setDoc(docRef, payload, { merge: true }).catch(() => {});
    }
  } catch (error) {
    // Visitor telemetry errors are non-critical and handled silently
  }
}

/**
 * Delete a visitor record from Firestore (Admin only)
 */
export async function deleteVisitorDoc(visitorId: string): Promise<boolean> {
  return await safeDeleteDoc(doc(db, 'visitors', visitorId));
}

/**
 * Real-time listener for Admin to fetch all visitors
 */
// [v7.5.55 E18] On error the caller gets onError instead of an empty
// list that looked like "zero visitors". The query is capped at the
// latest 500 visitors (limit(500) below).
export function subscribeVisitors(
  onUpdate: (visitors: VisitorDoc[]) => void,
  onError?: (err: unknown) => void
): () => void {
  try {
    const q = query(collection(db, 'visitors'), orderBy('lastActiveAt', 'desc'), limit(500));
    return onSnapshot(
      q,
      (snapshot) => {
        const list: VisitorDoc[] = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<VisitorDoc, 'id'>),
        }));
        onUpdate(list);
      },
      (err) => {
        console.warn('Error subscribing to visitors:', err);
        if (onError) onError(err);
        // Do NOT call onUpdate([]) here: an empty list would be read
        // as "zero visitors" with full confidence.
      }
    );
  } catch (err) {
    if (onError) onError(err);
    return () => {};
  }
}

/**
 * [v7.5.65] True total visitor count via a Firestore aggregate count
 * query. The visitors listener (subscribeVisitors) is capped at the
 * latest 500 docs, so the headline "total visitors" number must come
 * from here — never from the capped list. Throws on error; the caller
 * (Admin Panel) catches and falls back to the deduped list count.
 * No rules change needed: visitors `allow get, list: if isAdmin()`
 * already covers aggregate count queries for a signed-in admin.
 */
export async function getVisitorsTotalCount(): Promise<number> {
  if (isPostgresEngine() && getInMemoryAccessToken()) {
    const overview = await apiRequest<{ visitorsTotal?: number }>('/admin/overview', { method: 'GET' });
    return Number(overview?.visitorsTotal || 0);
  }
  const snapshot = await getCountFromServer(collection(db, 'visitors'));
  return snapshot.data().count;
}


