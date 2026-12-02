import { randomUUID } from 'node:crypto';
import { admin, getAdminDb, verifyRequestUser } from '../firebaseAdmin.js';
import { validEventId } from '../adTrackingLinks.js';
import {
  adExpiryDetails, adLifecycleVersion, adSubmissionId, dateMillis, dayMs, getAdLifecycle, isPublishedAd, linkedAdSubmission, verifiedAdExpiry,
} from '../../../shared/eventExpiry.js';
import { eventForAdSubmission, pendingAdRenewal } from '../adRenewal.js';
import { assetReferencePaths, cloudinarySettings, destroyLifecycleAsset, isOwnedAsset, loadAssetReferences, parseCloudinaryAsset } from '../lifecycleMedia.js';

const batchLimit = 20;
const legacyPageSize = 40;
const retryMs = 60 * 60 * 1000;
const leaseMs = 40 * 60 * 1000;
const iso = value => new Date(value).toISOString();
const documentId = admin.firestore.FieldPath.documentId();

async function findSubmission(db, snapshot) {
  const event = snapshot.data();
  const submissions = db.collection('ad_submissions');
  const candidates = await submissions.where('eventData.id', '==', snapshot.id).get();
  const verified = candidates.docs.filter(doc => linkedAdSubmission(event, snapshot.id, doc.data(), doc.id));
  if (verified.length > 1) throw new Error('AMBIGUOUS_AD_SUBMISSION');
  const linkedId = adSubmissionId(event);
  if (linkedId && !validEventId(linkedId)) throw new Error('INVALID_AD_SUBMISSION_ID');

  let submission = linkedId ? await submissions.doc(linkedId).get() : verified[0];
  if (!submission?.exists && !linkedId && /^\d+$/.test(String(event.eventRef ?? '')) && event.creatorId) {
    const matches = await submissions.where('eventRef', 'in', [String(event.eventRef), Number(event.eventRef)]).get();
    const linked = matches.docs.filter(doc => linkedAdSubmission(event, snapshot.id, doc.data(), doc.id));
    if (linked.length > 1) throw new Error('AMBIGUOUS_AD_SUBMISSION');
    submission = linked[0];
    if (submission) {
      const publications = await db.collection('events').where('eventRef', 'in', [String(event.eventRef), Number(event.eventRef)]).get();
      if (publications.docs.filter(doc => !doc.get('isEmpty') && linkedAdSubmission(doc.data(), doc.id, submission.data(), submission.id)).length !== 1) {
        throw new Error('AMBIGUOUS_AD_PUBLICATION');
      }
    }
  }
  if (!submission?.exists) {
    if (linkedId || candidates.size) throw new Error('LINKED_AD_SUBMISSION_MISSING');
    if (event.createdSource !== 'admin') throw new Error('AD_PUBLICATION_OR_LINK_UNVERIFIED');
    return null;
  }
  if (!linkedAdSubmission(event, snapshot.id, submission.data(), submission.id)
    || (verified.length && verified[0].id !== submission.id)) {
    throw new Error('AD_SUBMISSION_OWNERSHIP_UNVERIFIED');
  }
  return submission;
}

async function getRelatedRecords(db, eventId, submissionId) {
  const collection = (name, field, value) => db.collection(name).where(field, '==', value).get();
  const legacyBookingId = submissionId && submissionId !== eventId
    && !(await db.collection('events').doc(submissionId).get()).exists ? submissionId : null;
  const users = db.collection('users');
  const [bookings, historicalBookings, ticketScopes, changes, rateLimits, notifications, targetedNotifications, eventRules, likes, patronLinks] = await Promise.all([
    collection('bookings', 'eventId', eventId),
    legacyBookingId ? collection('bookings', 'eventId', legacyBookingId) : null,
    collection('booking_ticket_scopes', 'eventId', eventId),
    submissionId ? collection('ad_change_requests', 'targetId', submissionId) : null,
    submissionId ? collection('ad_change_rate_limits', 'targetId', submissionId) : null,
    collection('notifications', 'relatedEventId', eventId),
    collection('notifications', 'targetEventId', eventId),
    collection('marketer_rules', 'targetId', eventId),
    users.where('likedEventIds', 'array-contains', eventId).select('likedEventIds').get(),
    users.where('bookedEventIds', 'array-contains', eventId).select('bookedEventIds').get(),
  ]);
  const scopedRules = eventRules.docs.filter(doc => doc.get('scope') === 'event');
  const linkedBookings = [...bookings.docs, ...(historicalBookings?.docs || [])];
  const related = [...linkedBookings, ...ticketScopes.docs, ...(changes?.docs || []), ...(rateLimits?.docs || []),
    ...notifications.docs, ...targetedNotifications.docs, ...scopedRules];
  return {
    bookings: linkedBookings,
    changes: changes?.docs || [],
    records: [...new Map(related.map(doc => [doc.ref.path, doc])).values()],
    linkedProfiles: [...new Map([...likes.docs, ...patronLinks.docs].map(doc => [doc.ref.path, doc.ref])).values()],
  };
}

function candidatesForMedia(event, submission, related) {
  const files = [];
  const add = (record, owner, trusted = false) => {
    if (!record) return;
    for (const field of ['mediaUrl', 'thumbnailUrl', 'previousMediaUrl', 'receiptImage', 'receiptUrl']) {
      if (record[field]) files.push({ url: record[field], owner, trusted, scope: field.startsWith('receipt') ? 'ad-receipt' : 'ad' });
    }
    if (Array.isArray(record.retiredMediaUrls)) {
      for (const url of record.retiredMediaUrls) files.push({ url, owner, trusted, scope: 'ad' });
    }
    if (Array.isArray(record.retiredReceiptUrls)) {
      for (const url of record.retiredReceiptUrls) files.push({ url, owner, trusted: false, scope: 'ad-receipt' });
    }
  };
  add(event, event.creatorId, true);
  const sub = submission?.data();
  add(sub, sub?.advertiserId);
  add(sub?.eventData, sub?.advertiserId);
  for (const change of related.changes) {
    const record = change.data();
    add(record.proposedData, record.advertiserId);
    add(record.proposedData?.eventData, record.advertiserId);
  }
  for (const booking of related.bookings) {
    const { receiptImage, receiptUrl, userId } = booking.data();
    for (const url of [receiptImage, receiptUrl]) {
      if (url) files.push({ url, owner: userId, trusted: false, scope: 'booking-receipt' });
    }
  }
  return files;
}

export async function resolvePurgeMedia(files, allowedPaths, getReferences, config) {
  const known = new Map();
  for (const file of files) {
    const asset = parseCloudinaryAsset(file.url, config.cloudName);
    if (asset.kind === 'inline' || asset.kind === 'protected' || asset.kind === 'none') continue;
    if (asset.kind === 'external' && file.scope === 'ad') continue;
    if (asset.kind !== 'cloudinary') throw new Error('AD_ASSET_OWNERSHIP_UNVERIFIED');
    const owned = isOwnedAsset(asset, file.scope, file.owner, config.secret);
    const trusted = file.trusted && file.scope === 'ad'
      && (!asset.publicId.startsWith('cityeve-managed/') || asset.publicId.startsWith('cityeve-managed/ad/'));
    const previous = known.get(asset.key);
    known.set(asset.key, { asset, verified: owned || trusted || previous?.verified === true });
  }
  if (!known.size) return [];
  const index = await getReferences();
  for (const { asset, verified } of known.values()) {
    if (!verified) throw new Error('AD_ASSET_OWNERSHIP_UNVERIFIED');
    if ([...assetReferencePaths(index, asset)].some(path => !allowedPaths.has(path))) throw new Error('AD_ASSET_SHARED');
  }
  return [...known.values()].map(item => item.asset);
}

async function planPurge(db, eventSnapshot, submission, now, getReferences, config) {
  const event = eventSnapshot.data();
  const related = await getRelatedRecords(db, eventSnapshot.id, submission?.id);
  for (const booking of related.bookings) {
    const data = booking.data();
    const eventAt = dateMillis(data.eventDate) || dateMillis(event.eventDate) || 0;
    if (!eventAt || eventAt + dayMs > now) throw new Error('BOOKING_RETENTION_NOT_MET');
    if (data.commissionStatus === 'pending' && data.commissionLedgerId) throw new Error('BOOKING_COMMISSION_PENDING');
  }
  const allowedPaths = new Set([eventSnapshot, submission, ...related.records].filter(Boolean).map(item => item.ref.path));
  const files = candidatesForMedia(event, submission, related);
  const media = await resolvePurgeMedia(files, allowedPaths, getReferences, config);
  return { ...related, media };
}

async function processEvent(db, snapshot, options) {
  const { now, getReferences, config, removeMedia } = options;
  const existing = snapshot.data();
  if (existing.isEmpty) return 'placeholder';
  if (!isPublishedAd(existing)) return 'unpublished';
  if (now < dateMillis(existing.lifecycleLeaseUntil)) return 'busy';

  // A current, published ad whose due date has not moved needs no dependent-document reads.
  const explicit = verifiedAdExpiry(existing);
  if (existing.lifecycleVersion === adLifecycleVersion && !existing.renewalRequestId && explicit > now) return 'active';

  const submission = await findSubmission(db, snapshot);
  const token = randomUUID();
  const result = await db.runTransaction(async tx => {
    const [fresh, currentSubmission] = await tx.getAll(snapshot.ref, ...(submission ? [submission.ref] : []));
    if (!fresh.exists) return 'gone';
    const event = fresh.data();
    if (!isPublishedAd(event) || adSubmissionId(event) !== adSubmissionId(existing)
      || event.creatorId !== existing.creatorId || event.eventRef !== existing.eventRef
      || (submission && !linkedAdSubmission(event, fresh.id, currentSubmission?.data(), submission.id))) return 'changed';

    const expiry = verifiedAdExpiry(event, fresh.id, currentSubmission?.data(), currentSubmission?.id);
    const state = getAdLifecycle(expiry, now);
    if (state.phase === 'unknown') {
      tx.update(fresh.ref, {
        lifecycleDueAt: iso(now + 7 * dayMs), lifecycleIssue: adExpiryDetails(event).issue ?? 'AD_SUBMISSION_OWNERSHIP_UNVERIFIED',
      });
      return 'unverified';
    }

    const pending = await pendingAdRenewal(tx, db, fresh, currentSubmission, expiry);
    const policy = {
      lifecycleVersion: adLifecycleVersion, lifecycleIssue: null,
      ...(currentSubmission ? { adSubmissionId: currentSubmission.id } : {}),
    };
    if (pending) {
      if (pending.imported) tx.create(pending.ref, pending.data);
      tx.update(fresh.ref, { ...policy, lifecycleDueAt: null, renewalRequestId: pending.ref.id });
      return 'reviewPending';
    }

    if (state.phase !== 'purge') {
      tx.update(fresh.ref, { ...policy, lifecycleDueAt: iso(state.deadline), renewalRequestId: null });
      return state.phase;
    }
    if (now < dateMillis(event.lifecycleLeaseUntil)) return 'busy';
    tx.update(fresh.ref, {
      ...policy, renewalRequestId: null, adPurgeStarted: true, lifecycleLeaseUntil: iso(now + leaseMs),
      lifecycleToken: token, lifecycleDueAt: iso(now + leaseMs), seoIndexable: false,
    });
    return { snapshot: fresh, submission: currentSubmission };
  });
  if (typeof result === 'string') return result;

  try {
    const related = await planPurge(db, result.snapshot, result.submission, now, getReferences, config);
    // Keep the roots until every media operation has succeeded. Provider "not found" is idempotent.
    for (const asset of related.media) await removeMedia(asset, config);
    await db.recursiveDelete(db.collection('ad_reports').doc(snapshot.id));
    for (const doc of related.records) await doc.ref.delete();
    const removeLink = admin.firestore.FieldValue.arrayRemove(snapshot.id);
    for (const profile of related.linkedProfiles) {
      await profile.update({ likedEventIds: removeLink, bookedEventIds: removeLink }).catch(error => {
        if (error.code !== 5 && error.code !== 'not-found') throw error;
      });
    }
    await db.runTransaction(async tx => {
      const fresh = await tx.get(snapshot.ref);
      if (fresh.get('lifecycleToken') !== token || getAdLifecycle(verifiedAdExpiry(fresh.data()), now).phase !== 'purge') {
        throw new Error('AD_PURGE_LEASE_LOST');
      }
      if (result.submission) tx.delete(result.submission.ref);
      tx.delete(snapshot.ref);
    });
    return 'purged';
  } catch (error) {
    console.warn('Ad lifecycle retry:', snapshot.id, error.code ?? error.message);
    await db.runTransaction(async tx => {
      const fresh = await tx.get(snapshot.ref);
      if (fresh.get('lifecycleToken') === token) tx.update(snapshot.ref, {
        lifecycleLeaseUntil: null, lifecycleDueAt: iso(now + retryMs), lifecycleIssue: error.code ?? error.message,
      });
    });
    return 'failed';
  }
}

function pageFrom(query, cursor, size) {
  const ordered = query.orderBy(documentId);
  return (cursor ? ordered.startAfter(cursor) : ordered).limit(size).get();
}

export async function runAdLifecycle(db, { now, config, removeMedia, getIndexes = loadAssetReferences }) {
  const stateRef = db.collection('ad_lifecycle_state').doc('discovery');
  const saved = await stateRef.get();
  const migrating = saved.get('version') !== adLifecycleVersion || saved.get('done') !== true;
  const cursor = saved.get('version') === adLifecycleVersion ? saved.get('cursor') : null;
  const events = db.collection('events');
  const [due, legacy] = await Promise.all([
    events.where('lifecycleDueAt', '<=', iso(now)).orderBy('lifecycleDueAt').limit(batchLimit).get(),
    migrating ? pageFrom(events, cursor, legacyPageSize) : null,
  ]);
  const work = new Map(due.docs.map(doc => [doc.id, doc]));
  legacy?.docs.filter(doc => doc.get('lifecycleVersion') !== adLifecycleVersion).forEach(doc => work.set(doc.id, doc));
  let index;
  const getReferences = () => index ??= getIndexes(db, config.cloudName);
  const results = {};
  for (const snapshot of work.values()) {
    let outcome;
    try {
      outcome = await processEvent(db, snapshot, { now, config, removeMedia, getReferences });
    } catch (error) {
      console.warn('Ad lifecycle record skipped:', snapshot.id, error.code ?? error.message);
      outcome = 'failed';
      await snapshot.ref.update({
        lifecycleDueAt: iso(now + retryMs), lifecycleIssue: error.code ?? error.message,
      }, { lastUpdateTime: snapshot.updateTime }).catch(() => undefined);
    }
    results[outcome] = (results[outcome] || 0) + 1;
  }
  if (legacy) await stateRef.set({
    version: adLifecycleVersion, done: legacy.size < legacyPageSize,
    cursor: legacy.size === legacyPageSize ? legacy.docs.at(-1).id : null,
  }, { merge: true });
  return { checked: work.size, ...results, ranAt: iso(now) };
}

export async function inventoryAds(db, cursor, now, config = cloudinarySettings()) {
  if (cursor?.startsWith('submissions:')) {
    const start = cursor.slice('submissions:'.length);
    const page = await pageFrom(db.collection('ad_submissions'), start, batchLimit);
    const items = [];
    for (const doc of page.docs) {
      const ad = doc.data();
      if (!['approved', 'archived'].includes(ad.status) && !ad.renewalRequest && !ad.eventData?.id) continue;
      const event = await db.runTransaction(tx => eventForAdSubmission(tx, db, doc), { readOnly: true });
      if (!event) {
        const claimedId = ad.eventData?.id;
        const claimed = validEventId(claimedId) ? await db.collection('events').doc(claimedId).get() : null;
        const issue = claimed ? claimed.exists ? 'PUBLICATION_LINK_CONFLICT' : 'RECORDED_PUBLICATION_MISSING'
          : ad.eventRef != null ? 'REFERENCE_WITHOUT_VERIFIED_PUBLICATION' : 'NO_PUBLICATION_IDENTIFIER';
        items.push({ submissionId: doc.id, reference: ad.eventRef, titleAr: ad.titleAr, titleEn: ad.titleEn,
          publicationId: claimedId, phase: 'unpublished', issue,
          resolution: claimed?.exists ? 'VERIFY_EVENT_ID_AND_OWNERSHIP' : 'REVIEW_ORPHAN_AND_VERIFY_PAYMENTS_MEDIA_AND_HISTORICAL_LINKS' });
      }
    }
    return { items, nextCursor: page.size === batchLimit ? `submissions:${page.docs.at(-1).id}` : null, readOnly: true };
  }
  const events = await pageFrom(db.collection('events'), cursor, batchLimit);
  const items = [];
  let index;
  const getReferences = () => index ??= loadAssetReferences(db, config.cloudName);
  for (const doc of events.docs) {
    if (doc.get('isEmpty') || verifiedAdExpiry(doc.data()) > now) continue;
    items.push(await inspectPublication(db, doc, now, config, getReferences));
  }
  return { items, nextCursor: events.size === batchLimit ? events.docs.at(-1).id : 'submissions:', readOnly: true };
}

async function inspectPublication(db, doc, now, config, getReferences) {
  const data = doc.data();
  const dates = adExpiryDetails(data);
  const state = getAdLifecycle(dates.expiresAt, now);
  const entry = { id: doc.id, reference: data.eventRef, titleAr: data.titleAr, titleEn: data.titleEn,
    adType: data.adType, lifecycleIssue: data.lifecycleIssue,
    phase: isPublishedAd(data) ? state.phase : 'unpublished',
    expiry: Number.isFinite(dates.expiresAt) ? iso(dates.expiresAt) : undefined,
    deadline: state.deadline ? iso(state.deadline) : undefined,
    publicationEnd: Number.isFinite(dates.publicationEnd) ? iso(dates.publicationEnd) : undefined,
    eventEnd: Number.isFinite(dates.eventEnd) ? iso(dates.eventEnd) : undefined,
  };
  if (entry.phase === 'unpublished' || entry.phase === 'active') return entry;
  try {
    const sub = await findSubmission(db, doc);
    Object.assign(entry, { submissionId: sub?.id, invoiceNumber: sub?.get('invoiceNumber') });
    if (state.phase === 'unknown') entry.issue = dates.issue ?? 'AD_SUBMISSION_OWNERSHIP_UNVERIFIED';
    if (state.phase === 'purge' || data.renewalRequestId) {
      const pending = await db.runTransaction(tx => pendingAdRenewal(tx, db, doc, sub, dates.expiresAt), { readOnly: true });
      if (pending) {
        entry.phase = 'reviewPending';
        entry.resolution = pending.data.renewalDetails === true ? 'COMPLETE_ADMIN_REVIEW' : 'LEGACY_RENEWAL_NEEDS_DETAILS_OR_DECISION';
      } else if (state.phase === 'purge') {
        const related = await planPurge(db, doc, sub, now, getReferences, config);
        Object.assign(entry, { eligible: true, bookings: related.bookings.length, changeRequests: related.changes.length,
          profileLinks: related.linkedProfiles.length, media: related.media.length });
      }
    }
  } catch (error) {
    entry.issue = error.code ?? error.message;
  }
  if (entry.issue) entry.resolution = entry.issue === dates.issue ? 'VERIFY_ORIGINAL_PUBLICATION_AND_EVENT_DATES'
    : 'VERIFY_PUBLICATION_LINK_AND_DEPENDENCIES';
  return entry;
}

export async function auditAdReference(db, reference, now = Date.now(), config = cloudinarySettings()) {
  const values = [reference, String(reference)];
  const events = db.collection('events');
  const submissions = db.collection('ad_submissions');
  const [published, requests, nested] = await Promise.all([
    events.where('eventRef', 'in', values).get(), submissions.where('eventRef', 'in', values).get(),
    submissions.where('eventData.eventRef', 'in', values).get(),
  ]);
  const matchingRequests = [...new Map([...requests.docs, ...nested.docs].map(doc => [doc.id, doc])).values()];
  const entry = doc => ({ id: doc.id, titleAr: doc.get('titleAr'), titleEn: doc.get('titleEn'), reference: doc.get('eventRef') });
  const eventIds = new Set(published.docs.map(doc => doc.id));
  const requestDetails = await Promise.all(matchingRequests.map(async doc => {
    const event = await db.runTransaction(tx => eventForAdSubmission(tx, db, doc), { readOnly: true });
    if (event) eventIds.add(event.id);
    return { ...entry(doc), requestStatus: doc.get('status'), recordedEventId: doc.get('eventData.id'), verifiedEventId: event?.id };
  }));
  const dependencies = await Promise.all([...eventIds].map(async eventId => {
    const [bookings, report, eventRules] = await Promise.all([
      db.collection('bookings').where('eventId', '==', eventId).count().get(), db.collection('ad_reports').doc(eventId).get(),
      db.collection('marketer_rules').where('targetId', '==', eventId).count().get(),
    ]);
    return { eventId, bookings: bookings.data().count, adReport: report.exists, marketingRules: eventRules.data().count };
  }));
  let index;
  const getReferences = () => index ??= loadAssetReferences(db, config.cloudName);
  const eligibility = await Promise.all(published.docs.map(doc => inspectPublication(db, doc, now, config, getReferences)));
  const referenceRules = await db.collection('marketer_rules').where('targetReference', 'in', values).count().get();
  return { readOnly: true, reference, events: published.docs.map(entry), submissions: requestDetails, dependencies,
    eligibility, marketingRulesByReference: referenceRules.data().count };
}

export function createAdCleanupHandler({
  getDb = getAdminDb,
  verifyUser = verifyRequestUser,
  canWrite = () => process.env.VERCEL_ENV === 'production' && process.env.AD_LIFECYCLE_PURGE_ENABLED === 'true',
  clock = Date.now,
  removeMedia = destroyLifecycleAsset,
  getMediaConfig = cloudinarySettings,
} = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'private, no-store');
    try {
      if (req.method === 'GET') {
        const secret = process.env.CRON_SECRET;
        if (!secret || req.headers.authorization !== `Bearer ${secret}`) return res.status(401).json({ success: false, error: 'Unauthorized' });
        if (!canWrite()) return res.status(503).json({ success: false, error: 'AD_PURGE_DISABLED' });
        const results = await runAdLifecycle(getDb(), { now: clock(), config: getMediaConfig(), removeMedia });
        return res.status(results.failed ? 503 : 200).json({ success: !results.failed, ...results });
      }
      if (req.method !== 'POST') return res.status(405).json({ success: false, error: 'Method not allowed' });
      const actor = await verifyUser(req);
      const db = getDb();
      const actorProfile = await db.collection('users').doc(actor.uid).get();
      const owner = String(process.env.ADMIN_EMAIL || 'waelvts@gmail.com').toLowerCase();
      if (!(actor.email_verified === true && String(actor.email).toLowerCase() === owner) && actorProfile.get('isAdmin') !== true) {
        return res.status(403).json({ success: false, error: 'ADMIN_REQUIRED' });
      }
      const { action, cursor, reference } = req.body || {};
      if (action === 'audit-reference' && Number.isSafeInteger(reference) && reference > 0) {
        return res.status(200).json(await auditAdReference(db, reference, clock(), getMediaConfig()));
      }
      if (action !== 'inventory' || (cursor && !validEventId(cursor))) return res.status(400).json({ error: 'INVALID_ACTION' });
      return res.status(200).json(await inventoryAds(db, cursor, clock(), getMediaConfig()));
    } catch (error) {
      if (error.message === 'UNAUTHENTICATED' || String(error.code).startsWith('auth/')) {
        return res.status(401).json({ success: false, error: 'UNAUTHENTICATED' });
      }
      console.error('Ad lifecycle error:', error.code ?? error.message);
      return res.status(503).json({ success: false, error: 'AD_LIFECYCLE_UNAVAILABLE' });
    }
  };
}

export default createAdCleanupHandler();
