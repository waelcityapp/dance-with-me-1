import { randomUUID } from 'node:crypto';
import { admin, getAdminDb, verifyRequestUser } from '../firebaseAdmin.js';
import { validEventId } from '../adTrackingLinks.js';
import {
  adLifecycleVersion, adSubmissionId, dateMillis, dayMs, getAdLifecycle, linkedAdSubmission, recordedAdExpiry, verifiedAdExpiry,
} from '../../../shared/eventExpiry.js';
import { pendingAdRenewal } from '../adRenewal.js';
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
  const candidates = await submissions.where('eventData.id', '==', snapshot.id).limit(2).get();
  if (candidates.size > 1) throw new Error('AMBIGUOUS_AD_SUBMISSION');
  const linkedId = adSubmissionId(event);
  if (linkedId && !validEventId(linkedId)) throw new Error('INVALID_AD_SUBMISSION_ID');

  let submission = linkedId ? await submissions.doc(linkedId).get() : candidates.docs[0];
  if (!submission?.exists && !linkedId && /^\d+$/.test(String(event.eventRef ?? '')) && event.creatorId) {
    const matches = await submissions.where('eventRef', '==', event.eventRef).limit(2).get();
    if (matches.size > 1) throw new Error('AMBIGUOUS_AD_SUBMISSION');
    submission = matches.docs[0];
  }
  if (!submission?.exists) {
    if (linkedId || candidates.size) throw new Error('LINKED_AD_SUBMISSION_MISSING');
    return null;
  }
  if (!linkedAdSubmission(event, snapshot.id, submission.data(), submission.id)
    || (candidates.size && candidates.docs[0].id !== submission.id)) {
    throw new Error('AD_SUBMISSION_OWNERSHIP_UNVERIFIED');
  }
  return submission;
}

async function getRelatedRecords(db, eventId, submissionId) {
  const collection = (name, field, value) => db.collection(name).where(field, '==', value).get();
  const [bookings, changes, rateLimits, notifications, targetedNotifications, eventRules] = await Promise.all([
    collection('bookings', 'eventId', eventId),
    submissionId ? collection('ad_change_requests', 'targetId', submissionId) : null,
    submissionId ? collection('ad_change_rate_limits', 'targetId', submissionId) : null,
    collection('notifications', 'relatedEventId', eventId),
    collection('notifications', 'targetEventId', eventId),
    collection('marketer_rules', 'targetId', eventId),
  ]);
  const scopedRules = eventRules.docs.filter(doc => doc.get('scope') === 'event');
  const related = [...bookings.docs, ...(changes?.docs || []), ...(rateLimits?.docs || []),
    ...notifications.docs, ...targetedNotifications.docs, ...scopedRules];
  return {
    bookings: bookings.docs,
    changes: changes?.docs || [],
    records: [...new Map(related.map(doc => [doc.ref.path, doc])).values()],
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
    const eventAt = Math.max(dateMillis(data.eventDate) || 0, dateMillis(event.eventDate) || 0);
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
  if (now < dateMillis(existing.lifecycleLeaseUntil)) return 'busy';

  // A current, published ad whose due date has not moved needs no dependent-document reads.
  const explicit = dateMillis(recordedAdExpiry(existing));
  if (existing.lifecycleVersion === adLifecycleVersion && !existing.renewalRequestId && explicit > now) return 'active';

  const submission = await findSubmission(db, snapshot);
  const token = randomUUID();
  const result = await db.runTransaction(async tx => {
    const [fresh, currentSubmission] = await tx.getAll(snapshot.ref, ...(submission ? [submission.ref] : []));
    if (!fresh.exists) return 'gone';
    const event = fresh.data();
    if (adSubmissionId(event) !== adSubmissionId(existing)
      || event.creatorId !== existing.creatorId || event.eventRef !== existing.eventRef
      || (submission && !linkedAdSubmission(event, fresh.id, currentSubmission?.data(), submission.id))) return 'changed';

    const expiry = verifiedAdExpiry(event, fresh.id, currentSubmission?.data(), currentSubmission?.id);
    const state = getAdLifecycle(expiry, now);
    if (state.phase === 'unknown') {
      tx.update(fresh.ref, {
        lifecycleDueAt: iso(now + 7 * dayMs), lifecycleIssue: 'EXPIRY_OR_LINK_UNVERIFIED',
      });
      return 'unverified';
    }

    const pending = await pendingAdRenewal(tx, db, fresh, currentSubmission, expiry);
    const policy = {
      adExpiresAt: iso(expiry), lifecycleVersion: adLifecycleVersion, lifecycleIssue: null,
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
    await db.runTransaction(async tx => {
      const fresh = await tx.get(snapshot.ref);
      if (fresh.get('lifecycleToken') !== token || getAdLifecycle(dateMillis(recordedAdExpiry(fresh.data())), now).phase !== 'purge') {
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
  const events = await pageFrom(db.collection('events'), cursor, batchLimit);
  const items = [];
  let index;
  const getReferences = () => index ??= loadAssetReferences(db, config.cloudName);
  for (const doc of events.docs) {
    const data = doc.data();
    if (data.isEmpty || dateMillis(recordedAdExpiry(data)) > now) continue;
    const entry = { id: doc.id, reference: data.eventRef, titleAr: data.titleAr, titleEn: data.titleEn,
      adType: data.adType, lifecycleIssue: data.lifecycleIssue };
    try {
      const sub = await findSubmission(db, doc);
      const expiry = verifiedAdExpiry(data, doc.id, sub?.data(), sub?.id);
      const state = getAdLifecycle(expiry, now);
      if (state.phase === 'active') continue;
      Object.assign(entry, {
        phase: state.phase, expiry: Number.isFinite(expiry) ? iso(expiry) : undefined,
        deadline: state.deadline ? iso(state.deadline) : undefined,
        submissionId: sub?.id, invoiceNumber: sub?.get('invoiceNumber'),
      });
      if (state.phase === 'unknown') entry.issue = 'EXPIRY_OR_LINK_UNVERIFIED';
      if (state.phase === 'purge' || data.renewalRequestId) {
        const pending = await db.runTransaction(tx => pendingAdRenewal(tx, db, doc, sub, expiry), { readOnly: true });
        if (pending) entry.phase = 'reviewPending';
        else if (state.phase === 'purge') {
          const related = await planPurge(db, doc, sub, now, getReferences, config);
          Object.assign(entry, { eligible: true, bookings: related.bookings.length, changeRequests: related.changes.length, media: related.media.length });
        }
      }
    } catch (error) {
      entry.issue = error.code ?? error.message;
    }
    items.push(entry);
  }
  return { items, nextCursor: events.size === batchLimit ? events.docs.at(-1).id : null, readOnly: true };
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
      const { action, cursor } = req.body || {};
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
