import { campaignParameter, linkAttribution } from '../../shared/adReporting.js';
import { getAdminDb } from './firebaseAdmin.js';

export const validEventId = id => typeof id === 'string' && id.length > 0 && id.length <= 150 &&
  id !== '.' && id !== '..' && !/^__.*__$/.test(id) && !/[\\/\u0000-\u001f]/.test(id);

export function trackedLinkAttribution(query) {
  const params = new URLSearchParams();
  for (const key of [campaignParameter, 'utm_source', 'utm_medium']) {
    const value = query[key];
    if (Array.isArray(value)) {
      for (const item of value) params.append(key, item);
    } else if (value !== undefined) {
      params.append(key, value);
    }
  }
  return linkAttribution(params) || undefined;
}

export function isTrackingLinkActive(catalog, { campaignId, share }) {
  return campaignId !== undefined
    ? Object.hasOwn(catalog?.campaigns ?? {}, campaignId)
    : catalog?.disabledShares?.[share] !== true;
}

export async function canOpenTrackedLink(eventId, attribution, getDb = getAdminDb) {
  if (!validEventId(eventId)) return false;
  const catalog = await getDb().collection('ad_reports').doc(eventId).get();
  return isTrackingLinkActive(catalog.data(), attribution);
}

export function sendUnavailableLink(res, status = 410) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  return res.status(status).send('الرابط غير متاح · Link unavailable');
}

export async function deleteArchivedAdReport(eventId, getDb = getAdminDb) {
  if (!validEventId(eventId)) throw new Error('INVALID_ARCHIVED_EVENT_ID');
  const db = getDb();
  if ((await db.collection('events').doc(eventId).get()).exists) {
    throw new Error('ARCHIVED_EVENT_STILL_EXISTS');
  }
  // Firestore document deletion alone leaves the daily subcollection behind.
  await db.recursiveDelete(db.collection('ad_reports').doc(eventId));
}
