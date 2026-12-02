import { getAdminDb, verifyRequestUser } from '../firebaseAdmin.js';

import {
  adLifecycleVersion, adRenewalDeadline, canRequestAdRenewal, dateMillis, dayMs, isAdPurgeLocked, isPublishedAd, scheduledEventEnd, verifiedAdExpiry,
} from '../../../shared/eventExpiry.js';
import { eventForAdSubmission, isRenewalRequest, pendingAdRenewal, validPendingRenewal } from '../adRenewal.js';
import { reserveEventReference } from '../adReferences.js';
import { validEventId } from '../adTrackingLinks.js';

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
  const eventChange = pickFields(event, [...adContentFields, 'priceAr', 'priceEn', 'eventDate', 'eventStartTime', 'eventEndDate', 'eventEndTime']);
  const location = pickFields(event?.location, ['nameAr', 'nameEn']);
  const contact = pickFields(event?.contact, ['organizerName', 'phone', 'whatsapp']);
  if (Object.keys(location).length) eventChange.location = location;
  if (Object.keys(contact).length) eventChange.contact = contact;
  if (Object.keys(eventChange).length) change.eventData = eventChange;
  return change;
}

function approvedDuration(event, ad) {
  const explicit = Number(event.adDurationDays);
  const historical = (dateMillis(event.archiveExpiresAt) - dateMillis(event.uploadDate)) / dayMs;
  const requested = Number(ad.pricing?.days);
  return [explicit, historical, requested].find(days => Number.isInteger(days) && days >= 1 && days <= 365) || 30;
}

async function reviewRequest(db, requestId, decision, actor, reviewNote, clock) {
  const ref = db.collection('ad_change_requests').doc(requestId);
  return db.runTransaction(async tx => {
    const snapshot = await tx.get(ref);
    if (!snapshot.exists) throw new Error('CHANGE_REQUEST_NOT_FOUND');
    const request = snapshot.data();
    if (request.status !== 'pending') throw new Error('CHANGE_REQUEST_ALREADY_REVIEWED');
    const now = clock();
    const review = {
      status: decision === 'approve' ? 'approved' : 'rejected', reviewedAt: new Date(now).toISOString(),
      reviewedBy: actor.uid, reviewNote: String(reviewNote || '').slice(0, 1000),
    };

    if (request.requestType === 'edit' && decision === 'reject') {
      tx.update(ref, review);
      return { eventId: null };
    }
    if (request.requestType !== 'edit' && !isRenewalRequest(request.requestType)) throw new Error('INVALID_REQUEST_TYPE');

    const submission = await tx.get(db.collection('ad_submissions').doc(request.targetId));
    if (!submission.exists) throw new Error('AD_NOT_FOUND');
    const ad = submission.data();
    if (ad.advertiserId !== request.advertiserId) throw new Error('FORBIDDEN');
    const published = await eventForAdSubmission(tx, db, submission);
    const event = published?.data();
    if (isAdPurgeLocked(event)) throw new Error('AD_REMOVED');

    if (request.requestType === 'edit') {
      if (!event && ad.eventData?.id) throw new Error('AD_NOT_FOUND');
      const change = safeProposedData(request.proposedData || {});
      const nextMedia = change.eventData?.mediaUrl;
      const eventChanges = change.eventData || {};
      if (event && nextMedia && nextMedia !== event.mediaUrl) {
        eventChanges.retiredMediaUrls = [...new Set([...(event.retiredMediaUrls || []),
          ...[event.mediaUrl, event.thumbnailUrl].filter(Boolean)])];
      }
      tx.set(submission.ref, { ...change, reviewedAt: review.reviewedAt }, { merge: true });
      if (published && Object.keys(eventChanges).length) {
        const scheduleChanged = ['eventDate', 'eventStartTime', 'eventEndDate', 'eventEndTime']
          .some(key => Object.hasOwn(eventChanges, key) && eventChanges[key] !== event[key]);
        if (scheduleChanged) {
          if (event.renewalRequestId) throw new Error('AD_RENEWAL_PENDING');
          const expiry = verifiedAdExpiry({ ...event, ...eventChanges });
          if (!Number.isFinite(expiry)) throw new Error('INVALID_AD_EXPIRY');
          if (event.lifecycleVersion === adLifecycleVersion) eventChanges.lifecycleDueAt = new Date(adRenewalDeadline(expiry)).toISOString();
        }
        tx.set(published.ref, eventChanges, { merge: true });
      }
      tx.update(ref, review);
      return { eventId: published?.id || null };
    }

    const expiry = verifiedAdExpiry(event, published?.id, ad, submission.id);
    const valid = isPublishedAd(event) && validPendingRenewal(request, published?.id, submission, expiry);
    const pending = valid ? await pendingAdRenewal(tx, db, published, submission, expiry) : null;
    if (!valid || pending?.ref.id !== ref.id) {
      if (decision === 'approve') throw new Error('INVALID_RENEWAL_REQUEST');
      if (event?.renewalRequestId === ref.id && Number.isFinite(expiry)) {
        tx.update(published.ref, {
          renewalRequestId: null, lifecycleDueAt: new Date(adRenewalDeadline(expiry)).toISOString(),
        });
      }
      tx.update(ref, review);
      return { eventId: null };
    }

    if (decision === 'approve') {
      const days = approvedDuration(event, ad);
      const expiresAt = new Date(now + days * dayMs).toISOString();
      if (scheduledEventEnd(event) <= now) throw new Error('EVENT_ALREADY_ENDED');
      const newExpiry = verifiedAdExpiry({ ...event, adExpiresAt: expiresAt });
      if (!Number.isFinite(newExpiry) || newExpiry <= now) throw new Error('INVALID_AD_EXPIRY');
      tx.update(published.ref, {
        adExpiresAt: expiresAt, adDurationDays: days, adSubmissionId: submission.id,
        lifecycleVersion: adLifecycleVersion, lifecycleDueAt: new Date(adRenewalDeadline(newExpiry)).toISOString(),
        lifecycleIssue: null, renewalRequestId: null, status: 'approved',
        isPaused: event.isArchived ? false : Boolean(event.isPaused),
        isArchived: false, archivedAt: null, isExpiredBy15DaysRule: false, seoIndexable: true,
      });
      tx.update(submission.ref, {
        status: 'approved', expiresAt, reviewedAt: review.reviewedAt, userRead: false,
        renewalRequest: false, archivedAt: null, removedFromAdvertiserAt: null,
        renewalCount: (Number(ad.renewalCount) || 0) + (request.legacySubmission ? 0 : 1),
      });
    } else {
      tx.update(published.ref, {
        renewalRequestId: null, lifecycleDueAt: new Date(adRenewalDeadline(expiry)).toISOString(),
      });
      if (ad.renewalRequest === true) tx.update(submission.ref, { status: 'approved', renewalRequest: false });
    }
    tx.update(ref, review);
    return { eventId: published.id };
  });
}

async function createRequest(db, targetId, requestType, proposedData, actor, clock) {
  const adRef = db.collection('ad_submissions').doc(targetId);
  const requestRef = db.collection('ad_change_requests').doc();
  return db.runTransaction(async tx => {
    const submission = await tx.get(adRef);
    if (!submission.exists) throw new Error('AD_NOT_FOUND');
    const ad = submission.data();
    if (ad.advertiserId !== actor.uid) throw new Error('FORBIDDEN');
    const published = await eventForAdSubmission(tx, db, submission);
    const event = published?.data();
    if (isAdPurgeLocked(event)) throw new Error('AD_REMOVED');

    if (requestType === 'renew') {
      const expiry = verifiedAdExpiry(event, published?.id, ad, submission.id);
      if (!isPublishedAd(event) || !canRequestAdRenewal(expiry, clock())) throw new Error('RENEWAL_WINDOW_CLOSED');
      const existing = await pendingAdRenewal(tx, db, published, submission, expiry);
      const now = clock();
      if (!canRequestAdRenewal(expiry, now)) throw new Error('RENEWAL_WINDOW_CLOSED');
      if (existing) {
        if (existing.imported) tx.create(existing.ref, existing.data);
        if (event.renewalRequestId !== existing.ref.id) tx.update(published.ref, {
          renewalRequestId: existing.ref.id, lifecycleDueAt: null, lifecycleVersion: adLifecycleVersion,
        });
        return { id: existing.ref.id, alreadyPending: true };
      }
      const submittedAt = new Date(now).toISOString();
      tx.create(requestRef, {
        id: requestRef.id, advertiserId: actor.uid, targetId, eventId: published.id,
        requestType, status: 'pending', submittedAt, proposedData: {},
        renewalDeadline: new Date(adRenewalDeadline(expiry)).toISOString(), lifecycleVersion: adLifecycleVersion,
      });
      tx.update(published.ref, {
        renewalRequestId: requestRef.id, lifecycleDueAt: null, lifecycleVersion: adLifecycleVersion,
      });
      return { id: requestRef.id, alreadyPending: false };
    }

    if (ad.eventData?.id && !event) throw new Error('AD_NOT_FOUND');
    const now = new Date(clock());
    const day = cairoDayKey(now);
    const limitRef = db.collection('ad_change_rate_limits').doc(`${actor.uid}_${targetId}_${day}`);
    const used = Number((await tx.get(limitRef)).get('count') || 0);
    if (used >= MAX_REQUESTS_PER_DAY) throw new Error('DAILY_CHANGE_LIMIT_REACHED');
    const submittedAt = now.toISOString();
    tx.set(requestRef, {
      id: requestRef.id, advertiserId: actor.uid, targetId, requestType, status: 'pending',
      proposedData, submittedAt, dayKey: day,
    });
    tx.set(limitRef, { advertiserId: actor.uid, targetId, dayKey: day, count: used + 1, updatedAt: submittedAt }, { merge: true });
    return { id: requestRef.id, remainingToday: MAX_REQUESTS_PER_DAY - used - 1 };
  });
}

export function createAdChangeRequestsHandler({ getDb = getAdminDb, verifyUser = verifyRequestUser, clock = Date.now } = {}) {
  return async function handler(req, res) {
    if (req.method !== 'POST') return reply(res, 405, { error: 'METHOD_NOT_ALLOWED' });
    try {
      const actor = await verifyUser(req);
      const db = getDb();
      const { action = 'create', targetId, requestType, proposedData, requestId, decision, reviewNote } = req.body || {};
      if (action === 'list' || action === 'review' || action === 'reserve-reference') {
        const actorProfile = await db.collection('users').doc(actor.uid).get();
        if (!isAdminProfile(actor, actorProfile.data() || {})) return reply(res, 403, { error: 'ADMIN_REQUIRED' });
      }
      if (action === 'reserve-reference') {
        const eventId = req.body?.eventId;
        if (!validEventId(eventId)) throw new Error('INVALID_EVENT_ID');
        return reply(res, 200, { eventRef: await reserveEventReference(db, eventId) });
      }
      if (action === 'list') {
        res.setHeader('Cache-Control', 'private, no-store');
        const snapshot = await db.collection('ad_change_requests').get();
        const items = snapshot.docs.map(item => ({ ...item.data(), id: item.id }))
          .filter(request => request.requestType === 'edit' || isRenewalRequest(request.requestType));
        items.sort((a, b) => dateMillis(b.submittedAt) - dateMillis(a.submittedAt));
        return reply(res, 200, { items });
      }
      if (action === 'review') {
        if (!['approve', 'reject'].includes(decision)) return reply(res, 400, { error: 'INVALID_DECISION' });
        return reply(res, 200, { ok: true, ...await reviewRequest(db, safeId(requestId, 'REQUEST_ID'), decision, actor, reviewNote, clock) });
      }
      if (action !== 'create') return reply(res, 400, { error: 'INVALID_ACTION' });
      if (!['edit', 'renew'].includes(requestType)) return reply(res, 400, { error: 'INVALID_REQUEST_TYPE' });
      if (requestType === 'edit' && (!proposedData || typeof proposedData !== 'object' || Array.isArray(proposedData))) {
        return reply(res, 400, { error: 'INVALID_PROPOSED_DATA' });
      }
      return reply(res, 200, { ok: true, ...await createRequest(db, safeId(targetId, 'TARGET_ID'), requestType, proposedData, actor, clock) });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'UNKNOWN_ERROR';
      const status = message === 'UNAUTHENTICATED' || String(error?.code || '').startsWith('auth/') ? 401
        : message === 'FORBIDDEN' ? 403
        : message === 'DAILY_CHANGE_LIMIT_REACHED' ? 429
        : ['AD_NOT_FOUND', 'CHANGE_REQUEST_NOT_FOUND'].includes(message) ? 404
        : ['AD_REMOVED', 'CHANGE_REQUEST_ALREADY_REVIEWED', 'RENEWAL_WINDOW_CLOSED', 'INVALID_RENEWAL_REQUEST', 'EVENT_ALREADY_ENDED', 'AD_RENEWAL_PENDING'].includes(message) ? 409
        : message.startsWith('INVALID_') ? 400 : 500;
      return reply(res, status, { error: message });
    }
  };
}

export default createAdChangeRequestsHandler();
