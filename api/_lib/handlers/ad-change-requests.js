import { refreshAfterChange } from '../viewState.js';
import { submissionCopy, editionPatch } from '../../../shared/adEdition.js';
import { bookingPatch } from '../../../shared/approvalBooking.js';
import { notifyAdmins } from './admin-alerts.js';
import { createHash } from 'node:crypto';
import { adTextFields, normalizeAdContent, resolveEventLanguage, resolveSubmissionLanguage, submissionAdContent } from '../../../shared/adLanguage.js';
import { canResubmitRejectedAd, adResubmissionCount, rejectionGraceDays } from '../../../shared/adRejection.js';
import { isOwnedAdMedia, parseCloudinaryAsset } from '../lifecycleMedia.js';
import { admin, getAdminDb, isAdminProfile, verifyRequestUser } from '../firebaseAdmin.js';

import {
  adLifecycleVersion, adRenewalDeadline, canRequestAdRenewal, dateMillis, dayMs, hasValidSubmissionEnd, hasAdPublicationIdentity, isAdPurgeLocked, isPublishedAd, verifiedAdExpiry,
} from '../../../shared/eventExpiry.js';
import { eventForAdSubmission, isRenewalRequest, pendingAdRenewal, validPendingRenewal } from '../adRenewal.js';
import { reserveEventReference } from '../adReferences.js';
import { validEventId } from '../adTrackingLinks.js';
import { cloudinarySettings } from '../lifecycleMedia.js';
import { isExclusiveAd } from '../../../shared/adPricing.js';
import { renewalExpiry, scheduleChanged, validateRenewalProposal } from '../renewalProposal.js';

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
const adContentFields = ['titleAr', 'titleEn', 'descriptionAr', 'descriptionEn', 'category', 'subcategory', 'styles', 'searchKeywords', 'mediaUrl', 'mediaType', 'thumbnailUrl'];

function pickFields(data, fields) {
  return Object.fromEntries(fields.filter(key => data && Object.hasOwn(data, key)).map(key => [key, data[key]]));
}

function safeProposedData(data) {
  const change = pickFields(data, [...adContentFields, 'contentLangMode']);
  const event = data.eventData;
  const eventChange = pickFields(event, [...adContentFields, 'contentLangMode', 'priceAr', 'priceEn', 'eventDate', 'eventStartTime', 'eventEndDate', 'eventEndTime']);
  const location = pickFields(event?.location, ['nameAr', 'nameEn']);
  const contact = pickFields(event?.contact, ['organizerName', 'phone', 'whatsapp']);
  if (Object.keys(location).length) eventChange.location = location;
  if (Object.keys(contact).length) eventChange.contact = contact;
  if (Object.keys(eventChange).length) change.eventData = eventChange;
  return change;
}

function contentFingerprint(record) {
  const fields = ['contentLangMode', ...adTextFields];
  const serialized = JSON.stringify(fields.map(field => record?.[field] ?? null));
  return createHash('sha256').update(serialized).digest('hex');
}

function validatedEdit(data, ad, event) {
  const change = safeProposedData(data);
  const fields = [...adTextFields, 'contentLangMode'];
  const content = { ...pickFields(change, fields), ...pickFields(change.eventData, fields) };
  if (Object.hasOwn(change, 'contentLangMode') && Object.hasOwn(change.eventData || {}, 'contentLangMode')
    && change.contentLangMode !== change.eventData.contentLangMode) throw new Error('INVALID_AD_LANGUAGE');
  if (!Object.keys(content).length) return change;
  const mode = Object.hasOwn(content, 'contentLangMode') ? content.contentLangMode
    : event ? resolveEventLanguage(event, ad).mode : resolveSubmissionLanguage(ad).mode;
  const normalized = normalizeAdContent(mode, { ...ad, ...ad.eventData, ...event, ...content });
  return { ...change, ...normalized, eventData: { ...change.eventData, ...normalized } };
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
    if (ad.rejectionPurgeStarted) throw new Error('AD_REMOVED');
    if (ad.advertiserId !== request.advertiserId) throw new Error('FORBIDDEN');
    const published = await eventForAdSubmission(tx, db, submission);
    const event = published?.data();
    if (isAdPurgeLocked(event)) throw new Error('AD_REMOVED');

    if (request.requestType === 'edit') {
      if (!event && ad.eventData?.id) throw new Error('AD_NOT_FOUND');
      if (request.contentBaseline && request.contentBaseline !== contentFingerprint(event || ad.eventData || ad)) {
        throw new Error('AD_CONTENT_CHANGED');
      }
      const change = validatedEdit(request.proposedData || {}, ad, event);
      const nextMedia = change.eventData?.mediaUrl;
      const eventChanges = change.eventData || {};
      if (event?.renewalRequestId && Object.hasOwn(eventChanges, 'contentLangMode')) throw new Error('AD_RENEWAL_PENDING');
      if (event && nextMedia && nextMedia !== event.mediaUrl) {
        eventChanges.retiredMediaUrls = [...new Set([...(event.retiredMediaUrls || []),
          ...[event.mediaUrl, event.thumbnailUrl].filter(Boolean)])];
      }
      if (event && change.eventData) Object.assign(eventChanges, bookingPatch({ ...event, ...eventChanges }));
      if (published && change.eventData) Object.assign(eventChanges, editionPatch(event, eventChanges, process.env.VERCEL_ENV === 'preview'));
      tx.set(submission.ref, { ...change, ...(change.eventData ? { eventData: submissionCopy(eventChanges) } : {}), reviewedAt: review.reviewedAt }, { merge: true });
      if (published && Object.keys(eventChanges).length) {
        const scheduleChanged = ['eventDate', 'eventStartTime', 'eventEndDate', 'eventEndTime']
          .some(key => Object.hasOwn(eventChanges, key) && eventChanges[key] !== event[key]);
        if (scheduleChanged) {
          if (event.renewalRequestId) throw new Error('AD_RENEWAL_PENDING');
          const expiry = verifiedAdExpiry({ ...event, ...eventChanges });
          if (!Number.isFinite(expiry)) throw new Error('INVALID_AD_EXPIRY');
          if (event.lifecycleVersion === adLifecycleVersion) eventChanges.lifecycleDueAt = new Date(expiry).toISOString();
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
          renewalRequestId: null, renewalFormSubmitted: false, lifecycleDueAt: new Date(adRenewalDeadline(expiry)).toISOString(),
        });
      }
      tx.update(ref, review);
      return { eventId: null };
    }

    if (decision === 'approve') {
      if (isExclusiveAd(event)) throw new Error('EXCLUSIVE_AD_ADMIN_ONLY');
      if (request.renewalDetails !== true) throw new Error('RENEWAL_DETAILS_REQUIRED');
      const data = request.proposedData;
      const content = submissionAdContent(data, data.contentLangMode ?? null);
      const proposal = { ...data, ...content, eventData: { ...data.eventData, ...content } };
      const days = proposal.pricing.days;
      const { expiresAt, nextExpiry } = renewalExpiry(event, proposal.eventData, days, now);
      const newOccurrence = scheduleChanged(event, proposal.eventData);
      const retiredMediaUrls = [...new Set([...(event.retiredMediaUrls || []),
        ...[event.mediaUrl, event.thumbnailUrl].filter(url => url && ![proposal.mediaUrl, proposal.thumbnailUrl].includes(url)),
      ])];
      const publishedChanges = {
        ...proposal.eventData,
        showBookingButton: !newOccurrence && proposal.adType !== 'free' && event.showBookingButton === true,
        showViewsCount: false,
        showViewsCountToAdvertiser: event.showViewsCountToAdvertiser === true,
        ...(!newOccurrence ? pickFields(event, ['eventDate', 'eventStartTime', 'eventEndDate', 'eventEndTime', 'endDate']) : {}),
        adExpiresAt: expiresAt, adDurationDays: days, adSubmissionId: submission.id,
        lifecycleVersion: adLifecycleVersion, lifecycleDueAt: new Date(nextExpiry).toISOString(),
        lifecycleIssue: null, renewalRequestId: null, renewalFormSubmitted: false, status: 'approved',
        ...(newOccurrence ? { bookingOccurrenceId: ref.id, adminBookingPrice: null,
          bookingOriginalPrice: 0, offerDate: '', offerTime: '', offerEndsAt: 0 } : {}),
        price: '', ticketPrice: '', bookingSubtextAr: '', bookingSubtextEn: '',
        isFeatured: proposal.adType === 'vip', retiredMediaUrls,
        isPaused: event.isArchived ? false : Boolean(event.isPaused),
        seoIndexable: true,
      };
      const obsolete = ['archiveSubmissionId', 'archiveExpiresAt', 'archivePurgeStarted', 'isArchived', 'archivedAt', 'isExpiredBy15DaysRule'];
      const remove = admin.firestore.FieldValue.delete();
      Object.assign(publishedChanges, bookingPatch({ ...event, ...publishedChanges }));
      Object.assign(publishedChanges, editionPatch(event, publishedChanges, process.env.VERCEL_ENV === 'preview', true));
      const nextEvent = { ...event, ...publishedChanges, id: published.id };
      for (const key of obsolete) delete nextEvent[key];
      tx.update(published.ref, { ...publishedChanges, ...Object.fromEntries(obsolete.map(key => [key, remove])) });
      const retiredReceiptUrls = [...new Set([...(ad.retiredReceiptUrls || []),
        ...[ad.receiptImage, ad.receiptUrl].filter(url => url && url !== proposal.receiptImage),
      ])];
      tx.update(submission.ref, {
        ...proposal, eventData: submissionCopy(nextEvent), receiptUrl: '', retiredReceiptUrls,
        status: 'approved', expiresAt, reviewedAt: review.reviewedAt, userRead: false,
        renewalRequest: remove, archivedAt: remove, removedFromAdvertiserAt: remove, deletionRequestedAt: remove,
        renewalCount: (Number(ad.renewalCount) || 0) + 1,
      });
    } else {
      tx.update(published.ref, {
        renewalRequestId: null, renewalFormSubmitted: false, lifecycleDueAt: new Date(adRenewalDeadline(expiry)).toISOString(),
      });
      if (ad.renewalRequest === true) tx.update(submission.ref, { status: 'approved', renewalRequest: false });
    }
    tx.update(ref, review);
    return { eventId: published.id };
  });
}

async function createRequest(db, targetId, requestType, proposedData, actor, clock, getMediaConfig) {
  const adRef = db.collection('ad_submissions').doc(targetId);
  const requestRef = db.collection('ad_change_requests').doc();
  return db.runTransaction(async tx => {
    const submission = await tx.get(adRef);
    if (!submission.exists) throw new Error('AD_NOT_FOUND');
    const ad = submission.data();
    if (ad.advertiserId !== actor.uid) throw new Error('FORBIDDEN');
    if (ad.rejectionPurgeStarted) throw new Error('AD_REMOVED');
    if (ad.status === 'rejected' && ad.rejectionPolicyVersion === 1) throw new Error('AD_RESUBMISSION_CLOSED');
    const published = await eventForAdSubmission(tx, db, submission);
    const event = published?.data();
    if (isAdPurgeLocked(event)) throw new Error('AD_REMOVED');

    if (requestType === 'renew') {
      const expiry = verifiedAdExpiry(event, published?.id, ad, submission.id);
      if (!isPublishedAd(event) || !canRequestAdRenewal(expiry, clock())) throw new Error('RENEWAL_WINDOW_CLOSED');
      if (isExclusiveAd(event)) throw new Error('EXCLUSIVE_AD_ADMIN_ONLY');
      const existing = await pendingAdRenewal(tx, db, published, submission, expiry);
      const pricing = existing?.data.renewalDetails !== true ? await tx.get(db.collection('app_config').doc('pricing')) : null;
      const now = clock();
      if (!canRequestAdRenewal(expiry, now)) throw new Error('RENEWAL_WINDOW_CLOSED');
      if (existing?.data.renewalDetails === true) return { id: existing.ref.id, alreadyPending: true };
      const proposal = validateRenewalProposal(proposedData, event, submission.id, pricing?.data(), getMediaConfig(), now);
      if (proposal.receiptImage && [ad.receiptImage, ad.receiptUrl, ...(ad.retiredReceiptUrls || [])].includes(proposal.receiptImage)) {
        throw new Error('INVALID_RENEWAL_RECEIPT');
      }
      const target = existing?.ref || requestRef;
      const submittedAt = new Date(now).toISOString();
      if (proposal.adType === 'free') {
        const limit = db.collection('ad_change_rate_limits').doc(`free-renewal-${actor.uid}`);
        const [recent, submissions] = await Promise.all([
          tx.get(limit), tx.get(db.collection('ad_submissions').where('advertiserId', '==', actor.uid)
            .select('submittedAt', 'adType', 'status')),
        ]);
        const cutoff = now - 7 * dayMs;
        if (dateMillis(recent.get('submittedAt')) > cutoff || submissions.docs.some(item => item.id !== submission.id
          && item.get('adType') === 'free' && item.get('status') !== 'rejected' && dateMillis(item.get('submittedAt')) > cutoff)) {
          throw new Error('FREE_RENEWAL_LIMIT');
        }
        if (!canRequestAdRenewal(expiry, clock())) throw new Error('RENEWAL_WINDOW_CLOSED');
        tx.set(limit, { advertiserId: actor.uid, targetId, submittedAt });
      }
      const reviewData = {
        id: target.id, advertiserId: actor.uid, targetId, eventId: published.id,
        requestType, status: 'pending', submittedAt, proposedData: proposal, renewalDetails: true,
        renewalDeadline: new Date(adRenewalDeadline(expiry)).toISOString(), lifecycleVersion: adLifecycleVersion,
      };
      if (existing && !existing.imported) tx.update(target, reviewData);
      else tx.create(target, reviewData);
      const expired = process.env.VERCEL_ENV !== 'preview' && !event.editionExpired
        ? { ...editionPatch(event, {}, false, true), editionExpired: true } : {};
      tx.update(published.ref, {
        ...expired, renewalRequestId: target.id, renewalFormSubmitted: true, lifecycleDueAt: null, lifecycleVersion: adLifecycleVersion,
      });
      return { id: target.id, alreadyPending: false };
    }

    if (ad.eventData?.id && !event) throw new Error('AD_NOT_FOUND');
    const now = new Date(clock());
    const day = cairoDayKey(now);
    const limitRef = db.collection('ad_change_rate_limits').doc(`${actor.uid}_${targetId}_${day}`);
    const used = Number((await tx.get(limitRef)).get('count') || 0);
    if (used >= MAX_REQUESTS_PER_DAY) throw new Error('DAILY_CHANGE_LIMIT_REACHED');
    const submittedAt = now.toISOString();
    const edit = validatedEdit(proposedData, ad, event);
    tx.set(requestRef, {
      id: requestRef.id, advertiserId: actor.uid, targetId, requestType, status: 'pending',
      proposedData: edit, submittedAt, dayKey: day,
      ...(edit.contentLangMode ? { contentBaseline: contentFingerprint(event || ad.eventData || ad) } : {}),
    });
    tx.set(limitRef, { advertiserId: actor.uid, targetId, dayKey: day, count: used + 1, updatedAt: submittedAt }, { merge: true });
    return { id: requestRef.id, remainingToday: MAX_REQUESTS_PER_DAY - used - 1 };
  });
}

async function assertUnpublishedRequest(tx, db, snap) {
  if (hasAdPublicationIdentity(snap.data())) throw new Error('INVALID_REJECTION_TARGET');
  const events = db.collection('events');
  const [direct, canonical, legacy] = await Promise.all([
    tx.getAll(events.doc(snap.id), events.doc('ev-ad-' + snap.id)),
    tx.get(events.where('adSubmissionId', '==', snap.id).limit(1)),
    tx.get(events.where('archiveSubmissionId', '==', snap.id).limit(1)),
  ]);
  if (direct.some(doc => doc.exists) || !canonical.empty || !legacy.empty) throw new Error('INVALID_REJECTION_TARGET');
}

async function rejectSubmission(db, targetId, expectedSubmittedAt, reason, final, clock) {
  if (typeof final !== 'boolean' || (!final && (typeof reason !== 'string' || !reason.trim() || reason.trim().length > 1000))) throw new Error('INVALID_REJECTION_REASON');
  const ref = db.collection('ad_submissions').doc(targetId);
  return db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const ad = snap.data();
    if (!ad || ad.rejectionPurgeStarted || ad.status !== 'pending' || ad.submittedAt !== expectedSubmittedAt || ad.renewalRequest || ad.mediaChangeRequest) throw new Error('AD_SUBMISSION_ALREADY_REVIEWED');
    await assertUnpublishedRequest(tx, db, snap);
    const now = clock();
    const rejectedAt = new Date(now).toISOString();
    const note = final ? '' : reason.trim();
    tx.update(ref, { status: 'rejected', userRead: false, reviewedAt: rejectedAt, rejectedAt,
      rejectionPolicyVersion: 1, rejectionReason: note, rejectionFinal: final,
      rejectionPurgeStarted: false, rejectionDueAt: new Date(now + rejectionGraceDays * dayMs).toISOString() });
    if (ad.advertiserId) {
      const notification = db.collection('notifications').doc();
      tx.create(notification, { id: notification.id, userId: ad.advertiserId, relatedEventId: targetId, type: 'system',
        titleAr: 'تم رفض إعلانك', titleEn: 'Your ad was rejected',
        messageAr: note ? 'تم رفض إعلانك. راجع حسابك لمعرفة السبب.' : 'تم رفض إعلانك.',
        messageEn: note ? 'Your ad was rejected. Check your account for the reason.' : 'Your ad was rejected.',
        date: rejectedAt, read: false });
    }
    return { id: targetId };
  });
}

async function resubmitRejected(db, targetId, input, actor, clock, getMediaConfig) {
  const ref = db.collection('ad_submissions').doc(targetId);
  return db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const ad = snap.data();
    if (!ad || ad.advertiserId !== actor.uid) throw new Error('FORBIDDEN');
    if (!canResubmitRejectedAd(ad, clock())) throw new Error('AD_RESUBMISSION_CLOSED');
    await assertUnpublishedRequest(tx, db, snap);
    const proposed = safeProposedData(input || {});
    const content = [...adTextFields, 'mediaUrl', 'mediaType'];
    const data = pickFields(proposed, content);
    const changes = pickFields(proposed.eventData, [...content, 'priceAr', 'priceEn', 'eventDate', 'eventStartTime', 'eventEndDate', 'eventEndTime']);
    for (const [key, value] of Object.entries({ ...data, ...changes })) {
      if (typeof value !== 'string' || value.length > (key === 'mediaUrl' ? 1500 : 4000)) throw new Error('INVALID_RESUBMISSION_CONTENT');
    }
    for (const values of [proposed.eventData?.location, proposed.eventData?.contact]) {
      for (const value of Object.values(values || {})) {
        if (typeof value !== 'string' || value.length > 500) throw new Error('INVALID_RESUBMISSION_CONTENT');
      }
    }
    const mode = Object.hasOwn(proposed, 'contentLangMode') ? proposed.contentLangMode
      : resolveSubmissionLanguage(ad).mode;
    if (Object.hasOwn(proposed.eventData || {}, 'contentLangMode')
      && proposed.eventData.contentLangMode !== mode) throw new Error('INVALID_AD_LANGUAGE');
    const localized = normalizeAdContent(mode, { ...ad, ...ad.eventData, ...data, ...changes });
    const eventData = { ...(ad.eventData || {}), ...changes, ...localized,
      ...(proposed.eventData?.location ? { location: { ...(ad.eventData?.location || {}), ...proposed.eventData.location } } : {}),
      ...(proposed.eventData?.contact ? { contact: { ...(ad.eventData?.contact || {}), ...proposed.eventData.contact } } : {}),
    };
    if (!hasValidSubmissionEnd(eventData, clock())) throw new Error('INVALID_AD_END_DATE');
    const mediaUrl = data.mediaUrl || ad.mediaUrl;
    const mediaType = data.mediaType || ad.mediaType;
    if (!['image', 'video'].includes(mediaType) || (ad.adType === 'free' && mediaType !== 'image') || !mediaUrl) throw new Error('INVALID_AD_MEDIA');
    if (mediaUrl !== ad.mediaUrl || mediaType !== ad.mediaType) {
      const config = getMediaConfig();
      const asset = parseCloudinaryAsset(mediaUrl, config.cloudName);
      if (asset.type !== mediaType || !isOwnedAdMedia(asset, 'ad', targetId, config)) throw new Error('INVALID_AD_MEDIA');
    }
    const oldMedia = [ad.mediaUrl, ad.thumbnailUrl, ad.eventData?.mediaUrl, ad.eventData?.thumbnailUrl];
    const thumbnailUrl = mediaType === 'image' ? mediaUrl : mediaUrl === ad.mediaUrl ? ad.thumbnailUrl || '' : mediaUrl.replace(/\\.[^./?#]+(?=[?#]|$)/, '.jpg');
    const retiredMediaUrls = [...new Set([...(ad.retiredMediaUrls || []), ...oldMedia.filter(url => url && url !== mediaUrl && url !== thumbnailUrl)])];
    const updated = { ...data, ...localized, mediaUrl, mediaType, thumbnailUrl, retiredMediaUrls,
      eventData: { ...eventData, mediaUrl, mediaType, thumbnailUrl },
      status: 'pending', submittedAt: new Date(clock()).toISOString(), resubmissionCount: adResubmissionCount(ad) + 1,
      rejectionDueAt: null, userRead: true };
    if (!canResubmitRejectedAd(ad, clock())) throw new Error('AD_RESUBMISSION_CLOSED');
    tx.update(ref, updated);
    return { id: targetId };
  });
}

export function createAdChangeRequestsHandler({ getDb = getAdminDb, verifyUser = verifyRequestUser, clock = Date.now, getMediaConfig = cloudinarySettings } = {}) {
  return async function handler(req, res) {
    if (req.method !== 'POST') return reply(res, 405, { error: 'METHOD_NOT_ALLOWED' });
    try {
      const actor = await verifyUser(req);
      const db = getDb();
      const { action = 'create', targetId, requestType, proposedData, requestId, decision, reviewNote } = req.body || {};
      if (action === 'list' || action === 'review' || action === 'reserve-reference' || action === 'reject-submission') {
        const actorProfile = await db.collection('users').doc(actor.uid).get();
        if (!isAdminProfile(actor, actorProfile.data() || {})) return reply(res, 403, { error: 'ADMIN_REQUIRED' });
      }
      if (action === 'reject-submission') return reply(res, 200, { ok: true, ...await rejectSubmission(db, safeId(targetId, 'TARGET_ID'), req.body.expectedSubmittedAt, req.body.reason, req.body.final, clock) });
      if (action === 'resubmit-rejected') return reply(res, 200, { ok: true, ...await resubmitRejected(db, safeId(targetId, 'TARGET_ID'), proposedData, actor, clock, getMediaConfig) });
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
        const review = await reviewRequest(db, safeId(requestId, 'REQUEST_ID'), decision, actor, reviewNote, clock);
        if (review.eventId) await refreshAfterChange(db, review.eventId);
        return reply(res, 200, { ok: true, ...review });
      }
      if (action !== 'create') return reply(res, 400, { error: 'INVALID_ACTION' });
      if (!['edit', 'renew'].includes(requestType)) return reply(res, 400, { error: 'INVALID_REQUEST_TYPE' });
      if (requestType === 'edit' && (!proposedData || typeof proposedData !== 'object' || Array.isArray(proposedData))) {
        return reply(res, 400, { error: 'INVALID_PROPOSED_DATA' });
      }
      const created = await createRequest(db, safeId(targetId, 'TARGET_ID'), requestType, proposedData, actor, clock, getMediaConfig);
      if (requestType === 'edit') await notifyAdmins(db, 'change', created.id, actor.uid).catch(() => console.warn('Edit alert unavailable'));
      return reply(res, 200, { ok: true, ...created });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'UNKNOWN_ERROR';
      const status = message === 'UNAUTHENTICATED' || String(error?.code || '').startsWith('auth/') ? 401
        : ['FORBIDDEN', 'EXCLUSIVE_AD_ADMIN_ONLY'].includes(message) ? 403
        : ['DAILY_CHANGE_LIMIT_REACHED', 'FREE_RENEWAL_LIMIT'].includes(message) ? 429
        : ['AD_NOT_FOUND', 'CHANGE_REQUEST_NOT_FOUND'].includes(message) ? 404
        : ['AD_REMOVED', 'AD_CONTENT_CHANGED', 'CHANGE_REQUEST_ALREADY_REVIEWED', 'RENEWAL_WINDOW_CLOSED', 'INVALID_RENEWAL_REQUEST', 'RENEWAL_DETAILS_REQUIRED', 'RENEWAL_PRICE_CHANGED', 'AD_RENEWAL_PENDING', 'AD_RESUBMISSION_CLOSED', 'AD_SUBMISSION_ALREADY_REVIEWED'].includes(message) ? 409
        : message.startsWith('INVALID_') ? 400 : 500;
      return reply(res, status, { error: message });
    }
  };
}

export default createAdChangeRequestsHandler();
