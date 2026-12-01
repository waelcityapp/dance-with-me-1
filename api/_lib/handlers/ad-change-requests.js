import { getAdminDb, verifyRequestUser } from '../firebaseAdmin.js';

import { isAdExpired } from '../../../shared/eventExpiry.js';

const MAX_REQUESTS_PER_DAY = 4;

function reply(res, status, body) { return res.status(status).json(body); }
function safeId(value, field) {
  const clean = String(value || '').trim();
  if (!clean || clean.length > 140 || /[\\/]/.test(clean)) throw new Error(`INVALID_${field}`);
  return clean;
}
function cairoDayKey(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(date);
}
function isAdminProfile(decoded, profile) {
  const owner = String(process.env.ADMIN_EMAIL || 'waelvts@gmail.com').trim().toLowerCase();
  return (String(decoded.email || '').trim().toLowerCase() === owner && decoded.email_verified === true)
    || profile?.isAdmin === true;
}
const adContentFields = ['titleAr', 'titleEn', 'descriptionAr', 'descriptionEn', 'category', 'subcategory', 'styles', 'searchKeywords', 'mediaUrl', 'mediaType', 'thumbnailUrl'];

function pickFields(data, fields) {
  return Object.fromEntries(fields.filter(key => data && Object.hasOwn(data, key)).map(key => [key, data[key]]));
}

function safeProposedData(data) {
  const change = pickFields(data, [...adContentFields, 'contentLangMode']);
  const event = data.eventData;
  const eventChange = pickFields(event, [...adContentFields, 'priceAr', 'priceEn', 'eventDate', 'eventStartTime']);
  const location = pickFields(event?.location, ['nameAr', 'nameEn']);
  const contact = pickFields(event?.contact, ['organizerName', 'phone', 'whatsapp']);
  if (Object.keys(location).length) eventChange.location = location;
  if (Object.keys(contact).length) eventChange.contact = contact;
  if (Object.keys(eventChange).length) change.eventData = eventChange;
  return change;
}

export async function removeExpiredAd(firestore, targetId, ownerId, now = Date.now()) {
  const adRef = firestore.collection('ad_submissions').doc(targetId);
  return firestore.runTransaction(async (tx) => {
    const ad = (await tx.get(adRef)).data();
    if (!ad) throw new Error('AD_NOT_FOUND');
    if (ad.advertiserId !== ownerId) throw new Error('FORBIDDEN');
    if (ad.removedFromAdvertiserAt) return ad.removedFromAdvertiserAt;

    // Older submissions can lack an expiry timestamp. Read the linked event,
    // using its recorded owner and expiry rather than the editable submission copy.
    if (!isAdExpired(ad, null, now)) {
      if (ad.status !== 'approved') throw new Error('AD_NOT_EXPIRED');
      const events = firestore.collection('events');
      const eventId = safeId(ad.eventData?.id || targetId, 'EVENT_ID');
      const candidate = (await tx.get(events.doc(eventId))).data();
      let event = candidate?.creatorId === ownerId ? candidate : undefined;
      if (!event && Number.isSafeInteger(ad.eventRef)) {
        const matches = await tx.get(events.where('eventRef', '==', ad.eventRef));
        event = matches.docs.map(doc => doc.data()).find(item => item.creatorId === ownerId);
      }
      if (!isAdExpired(ad, event, now)) throw new Error('AD_NOT_EXPIRED');
    }

    const removedFromAdvertiserAt = new Date(now).toISOString();
    tx.update(adRef, { removedFromAdvertiserAt });
    return removedFromAdvertiserAt;
  });
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return reply(res, 405, { error: 'METHOD_NOT_ALLOWED' });
  try {
    const actor = await verifyRequestUser(req);
    const firestore = getAdminDb();
    const action = String(req.body?.action || 'create');

    if (action === 'remove-expired') {
      const targetId = safeId(req.body?.targetId, 'TARGET_ID');
      const removedFromAdvertiserAt = await removeExpiredAd(firestore, targetId, actor.uid);
      return reply(res, 200, { ok: true, removedFromAdvertiserAt });
    }

    if (action === 'list' || action === 'review') {
      const actorProfile = await firestore.collection('users').doc(actor.uid).get();
      if (!isAdminProfile(actor, actorProfile.data() || {})) return reply(res, 403, { error: 'ADMIN_REQUIRED' });
    }

    if (action === 'list') {
      res.setHeader('Cache-Control', 'private, no-store');
      const snapshot = await firestore.collection('ad_change_requests').get();
      const items = snapshot.docs.map(item => ({ ...item.data(), id: item.id }));
      items.sort((a, b) => (Date.parse(b.submittedAt || '') || 0) - (Date.parse(a.submittedAt || '') || 0));
      return reply(res, 200, { items });
    }

    if (action === 'review') {
      const requestId = safeId(req.body?.requestId, 'REQUEST_ID');
      const decision = String(req.body?.decision || '');
      if (!['approve', 'reject'].includes(decision)) return reply(res, 400, { error: 'INVALID_DECISION' });
      const requestRef = firestore.collection('ad_change_requests').doc(requestId);
      const result = await firestore.runTransaction(async (tx) => {
        const requestSnapshot = await tx.get(requestRef);
        if (!requestSnapshot.exists) throw new Error('CHANGE_REQUEST_NOT_FOUND');
        const request = requestSnapshot.data() || {};
        if (request.status !== 'pending') throw new Error('CHANGE_REQUEST_ALREADY_REVIEWED');
        const now = new Date().toISOString();
        const review = { status: decision === 'approve' ? 'approved' : 'rejected', reviewedAt: now, reviewedBy: actor.uid, reviewNote: String(req.body?.reviewNote || '').slice(0, 1000) };
        if (decision === 'reject') {
          tx.set(requestRef, review, { merge: true });
          return { eventId: null };
        }
        const adRef = firestore.collection('ad_submissions').doc(request.targetId);
        const adSnapshot = await tx.get(adRef);
        if (!adSnapshot.exists) throw new Error('AD_NOT_FOUND');
        const currentAd = adSnapshot.data() || {};
        if (currentAd.advertiserId !== request.advertiserId) throw new Error('FORBIDDEN');
        if (currentAd.removedFromAdvertiserAt) throw new Error('AD_REMOVED');
        const change = safeProposedData(request.proposedData || {});
        const nextAd = { ...change, reviewedAt: now };
        if (request.requestType === 'renew') nextAd.renewalCount = Number(currentAd.renewalCount || 0) + 1;
        if (request.requestType === 'archive') {
          nextAd.status = 'archived';
          nextAd.archivedAt = now;
        }
        if (['renew', 'republish', 'reactivate'].includes(request.requestType)) {
          nextAd.status = 'approved';
          nextAd.archivedAt = null;
        }
        const eventId = String(currentAd.eventData?.id || '').trim();
        const eventRef = eventId ? firestore.collection('events').doc(eventId) : null;
        const event = eventRef ? (await tx.get(eventRef)).data() : null;
        if (eventRef && !event && request.requestType !== 'archive') throw new Error('AD_NOT_FOUND');
        if (event?.archivePurgeStarted) throw new Error('AD_REMOVED');
        if (event && (event.archiveSubmissionId ? event.archiveSubmissionId !== adRef.id
          : (!currentAd.advertiserId || event.creatorId !== currentAd.advertiserId || event.eventRef !== currentAd.eventRef))) {
          throw new Error('FORBIDDEN');
        }
        const resumesAd = ['renew', 'republish', 'reactivate'].includes(request.requestType);
        if (resumesAd && event) {
          const days = Number(currentAd.pricing?.days);
          if (event.isArchived) throw new Error('RENEWAL_WINDOW_CLOSED');
          nextAd.expiresAt = new Date(Date.parse(now) + (Number.isInteger(days) && days > 0 && days <= 365 ? days : 30) * 86400000).toISOString();
        }
        tx.set(adRef, nextAd, { merge: true });
        if (eventId) {
          const eventChange = change.eventData || {};
          const eventNumber = currentAd.eventRef || currentAd.eventData?.eventRef;
          tx.set(eventRef, {
            ...eventChange,
            ...(request.requestType === 'archive' ? {
              status: 'archived', archivedAt: now, isArchived: true, isPaused: true, seoIndexable: false,
            } : {}),
            ...(resumesAd && event ? {
              status: 'approved', archivedAt: null, isArchived: false, isPaused: false, seoIndexable: true,
              archiveExpiresAt: nextAd.expiresAt, lifecycleDueAt: nextAd.expiresAt, isExpiredBy15DaysRule: false,
            } : {}),
            ...(!event ? { id: eventId, ...(eventNumber == null ? {} : { eventRef: eventNumber }) } : {}),
          }, { merge: true });
        }
        tx.set(requestRef, review, { merge: true });
        return { eventId: eventId || null };
      });
      return reply(res, 200, { ok: true, ...result });
    }

    const targetId = safeId(req.body?.targetId, 'TARGET_ID');
    const requestType = String(req.body?.requestType || '');
    if (!['edit', 'renew', 'republish', 'reactivate', 'archive'].includes(requestType)) {
      return reply(res, 400, { error: 'INVALID_REQUEST_TYPE' });
    }
    if (!req.body?.proposedData || typeof req.body.proposedData !== 'object' || Array.isArray(req.body.proposedData)) {
      return reply(res, 400, { error: 'INVALID_PROPOSED_DATA' });
    }

    const adRef = firestore.collection('ad_submissions').doc(targetId);
    const day = cairoDayKey();
    const limitRef = firestore.collection('ad_change_rate_limits').doc(`${actor.uid}_${targetId}_${day}`);
    const requestRef = firestore.collection('ad_change_requests').doc();

    const result = await firestore.runTransaction(async (tx) => {
      const [adSnapshot, limitSnapshot] = await Promise.all([tx.get(adRef), tx.get(limitRef)]);
      if (!adSnapshot.exists) throw new Error('AD_NOT_FOUND');
      if (adSnapshot.data()?.advertiserId !== actor.uid) throw new Error('FORBIDDEN');
      const ad = adSnapshot.data();
      if (ad?.removedFromAdvertiserAt) throw new Error('AD_REMOVED');
      if (ad?.eventData?.id) {
        const event = (await tx.get(firestore.collection('events').doc(safeId(ad.eventData.id, 'EVENT_ID')))).data();
        if (!event || event.archivePurgeStarted) throw new Error('AD_REMOVED');
        if (event.isArchived && ['renew', 'republish', 'reactivate'].includes(requestType)) throw new Error('RENEWAL_WINDOW_CLOSED');
      }
      const used = Number(limitSnapshot.data()?.count || 0);
      if (used >= MAX_REQUESTS_PER_DAY) throw new Error('DAILY_CHANGE_LIMIT_REACHED');

      const now = new Date().toISOString();
      const changeRequest = {
        id: requestRef.id,
        advertiserId: actor.uid,
        targetId,
        requestType,
        status: 'pending',
        proposedData: req.body.proposedData,
        submittedAt: now,
        dayKey: day,
      };
      tx.set(requestRef, changeRequest);
      tx.set(limitRef, { advertiserId: actor.uid, targetId, dayKey: day, count: used + 1, updatedAt: now }, { merge: true });
      return { id: requestRef.id, remainingToday: MAX_REQUESTS_PER_DAY - used - 1 };
    });

    return reply(res, 200, { ok: true, ...result });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'UNKNOWN_ERROR';
    const status = message === 'UNAUTHENTICATED' ? 401
      : message === 'FORBIDDEN' ? 403
      : message === 'DAILY_CHANGE_LIMIT_REACHED' ? 429
      : ['AD_NOT_FOUND', 'CHANGE_REQUEST_NOT_FOUND'].includes(message) ? 404
      : ['AD_NOT_EXPIRED', 'AD_REMOVED', 'CHANGE_REQUEST_ALREADY_REVIEWED', 'RENEWAL_WINDOW_CLOSED'].includes(message) ? 409
      : String(error?.code || '').startsWith('auth/') ? 401
      : message.startsWith('INVALID_') ? 400 : 500;
    return reply(res, status, { error: message });
  }
}

