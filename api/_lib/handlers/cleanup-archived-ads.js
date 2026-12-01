import { randomUUID } from 'node:crypto';
import { admin, getAdminDb, verifyRequestUser } from '../firebaseAdmin.js';
import { validEventId } from '../adTrackingLinks.js';
import { archiveRetentionDays, dateMillis, dayMs, getAdLifecycle, legacyEventExpiry } from '../../../shared/eventExpiry.js';
import { assetReferencePaths, cloudinarySettings, destroyLifecycleAsset, isOwnedAsset, loadAssetReferences, parseCloudinaryAsset } from '../lifecycleMedia.js';

const batchLimit = 20;
const legacyPageSize = 40;
const retryMs = 60 * 60 * 1000;
const leaseMs = 40 * 60 * 1000;
const iso = value => new Date(value).toISOString();
const documentId = admin.firestore.FieldPath.documentId();

export function renewalGraceDays(value) {
  return /^\d{1,2}$/.test(String(value ?? '')) && Number(value) >= 1 && Number(value) <= 30 ? Number(value) : null;
}

async function findSubmission(db, snapshot) {
  const event = snapshot.data();
  const submissions = db.collection('ad_submissions');
  const candidates = await submissions.where('eventData.id', '==', snapshot.id).limit(2).get();
  if (candidates.size > 1) throw new Error('AMBIGUOUS_AD_SUBMISSION');
  if (event.archiveSubmissionId && !validEventId(event.archiveSubmissionId)) throw new Error('INVALID_AD_SUBMISSION_ID');

  let submission = event.archiveSubmissionId ? await submissions.doc(event.archiveSubmissionId).get() : candidates.docs[0];
  if (!submission?.exists && Number.isSafeInteger(event.eventRef) && event.creatorId) {
    const matches = await submissions.where('eventRef', '==', event.eventRef).limit(3).get();
    if (matches.size > 1) throw new Error('AMBIGUOUS_AD_SUBMISSION');
    submission = matches.docs[0] || submission;
  }
  if (!submission?.exists) {
    if (event.archiveSubmissionId || candidates.size) throw new Error('LINKED_AD_SUBMISSION_MISSING');
    return null;
  }
  const record = submission.data();
  if ((event.creatorId && record.advertiserId !== event.creatorId)
    || (record.eventData?.id && record.eventData.id !== snapshot.id)
    || (event.archiveSubmissionId && event.archiveSubmissionId !== submission.id)
    || (candidates.size && candidates.docs[0].id !== submission.id)
    || (!event.archiveSubmissionId && (!event.creatorId || event.eventRef !== record.eventRef))) {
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

function hasPendingReview(submission, state, event, days) {
  const pending = submission?.data();
  return pending?.status === 'pending' && (pending.renewalRequest || pending.mediaChangeRequest)
    && dateMillis(pending.submittedAt) <= (dateMillis(event.archiveExpiresAt) + days * dayMs)
    && !event.archivePurgeStarted && ['archive', 'purge'].includes(state.phase);
}

function verifiedLegacyExpiry(event, submission) {
  if (event.archiveExpiresAt || !event.eventDate || !submission) return NaN;
  if (event.isEmpty || !['approved', 'archived'].includes(submission.get('status'))) return NaN;
  if (!event.archiveSubmissionId && event.createdSource !== 'approved_submission' && event.createdSource !== 'admin') {
    return NaN;
  }
  const oldDeadline = legacyEventExpiry(event.eventDate);
  const claimedDeadline = dateMillis(submission.get('expiresAt'));
  return claimedDeadline > oldDeadline ? NaN : oldDeadline;
}

async function processEvent(db, snapshot, options) {
  const { now, days, getReferences, config, removeMedia } = options;
  const existing = snapshot.data();
  if (existing.isEmpty) return 'placeholder';
  const priorState = getAdLifecycle(existing, days, now);
  if (priorState.phase === 'unknown') {
    const linked = await findSubmission(db, snapshot);
    const deadline = verifiedLegacyExpiry(existing, linked);
    if (!Number.isFinite(deadline)) return 'unverified';
    return db.runTransaction(async tx => {
      const [fresh, sub] = await tx.getAll(snapshot.ref, linked.ref);
      if (!fresh.exists || !sub.exists || fresh.get('archiveSubmissionId') !== existing.archiveSubmissionId
        || fresh.get('creatorId') !== existing.creatorId || fresh.get('eventRef') !== existing.eventRef
        || sub.get('advertiserId') !== linked.get('advertiserId') || sub.get('eventData.id') !== linked.get('eventData.id')) return 'changed';
      const newExpiry = verifiedLegacyExpiry(fresh.data(), sub);
      if (!Number.isFinite(newExpiry)) return 'changed';
      tx.update(fresh.ref, { archiveExpiresAt: iso(newExpiry), lifecycleDueAt: iso(newExpiry) });
      return 'discovered';
    });
  }
  if (['active', 'renewal', 'archived'].includes(priorState.phase)) {
    // A transaction prevents discovery from overwriting the next run set by a concurrent renewal.
    await db.runTransaction(async tx => {
      const current = await tx.get(snapshot.ref);
      if (!current.exists) return;
      const state = getAdLifecycle(current.data(), days, now);
      if (state.phase === priorState.phase && current.get('lifecycleDueAt') !== iso(state.dueAt)) {
        tx.update(snapshot.ref, { lifecycleDueAt: iso(state.dueAt) });
      }
    });
    return priorState.phase;
  }

  if (priorState.phase === 'purge' && !Number.isFinite(dateMillis(existing.archiveExpiresAt))
    && legacyEventExpiry(existing.eventDate) > now) return 'unverified';
  const submission = await findSubmission(db, snapshot);
  if (priorState.phase === 'purge' && now < dateMillis(existing.lifecycleLeaseUntil)) return 'busy';
  const token = randomUUID();
  const result = await db.runTransaction(async tx => {
    const refs = [snapshot.ref, ...(submission ? [submission.ref] : [])];
    const [fresh, currentSubmission] = await tx.getAll(...refs);
    if (!fresh.exists) return 'gone';
    const event = fresh.data();
    if (event.archiveSubmissionId !== existing.archiveSubmissionId
      || event.creatorId !== existing.creatorId || event.eventRef !== existing.eventRef
      || (submission && (!currentSubmission?.exists || currentSubmission.get('advertiserId') !== submission.get('advertiserId')
        || currentSubmission.get('eventData.id') !== submission.get('eventData.id')))) return 'changed';
    const state = getAdLifecycle(event, days, now);
    const renewalRequests = currentSubmission && ['archive', 'purge'].includes(state.phase) && !event.archivePurgeStarted
      ? await tx.get(db.collection('ad_change_requests').where('targetId', '==', currentSubmission.id))
      : null;
    const renewalDeadline = dateMillis(event.archiveExpiresAt) + days * dayMs;
    const waitingForRenewal = renewalRequests?.docs.some(doc => {
      const request = doc.data();
      return request.status === 'pending' && ['renew', 'republish', 'reactivate'].includes(request.requestType)
        && request.advertiserId === currentSubmission.get('advertiserId') && dateMillis(request.submittedAt) <= renewalDeadline;
    });
    if (waitingForRenewal || hasPendingReview(currentSubmission, state, event, days)) {
      tx.update(fresh.ref, { lifecycleDueAt: iso(now + retryMs) });
      return 'reviewPending';
    }
    if (state.phase === 'archive') {
      const archivedAt = iso(state.dueAt);
      tx.update(fresh.ref, {
        isPaused: true, isArchived: true, seoIndexable: false,
        archivedAt, lifecycleDueAt: iso(state.dueAt + archiveRetentionDays * dayMs),
      });
      if (currentSubmission) tx.update(currentSubmission.ref, { status: 'archived', archivedAt });
      return 'archived';
    }
    if (state.phase !== 'purge' || now < dateMillis(event.lifecycleLeaseUntil)
      || (!Number.isFinite(dateMillis(event.archiveExpiresAt)) && legacyEventExpiry(event.eventDate) > now)) return 'changed';
    tx.update(fresh.ref, {
      archivePurgeStarted: true, lifecycleLeaseUntil: iso(now + leaseMs), lifecycleToken: token,
      lifecycleDueAt: iso(now + leaseMs), isPaused: true, isArchived: true, seoIndexable: false,
    });
    return { event, submission: currentSubmission };
  });
  if (typeof result === 'string') return result;

  try {
    const related = await getRelatedRecords(db, snapshot.id, result.submission?.id);
    for (const booking of related.bookings) {
      const data = booking.data();
      const eventAt = Math.max(dateMillis(data.eventDate) || 0, dateMillis(result.event.eventDate) || 0);
      if (!eventAt || eventAt + dayMs > now) throw new Error('BOOKING_RETENTION_NOT_MET');
      if (data.commissionStatus === 'pending' && data.commissionLedgerId) throw new Error('BOOKING_COMMISSION_PENDING');
    }
    const allowedPaths = new Set([snapshot, result.submission, ...related.records].filter(Boolean).map(item => item.ref.path));
    const files = candidatesForMedia(result.event, result.submission, related);
    const removable = await resolvePurgeMedia(files, allowedPaths, getReferences, config);
    // Keep the references until every media operation has succeeded. Provider "not found" is idempotent.
    for (const asset of removable) await removeMedia(asset, config);
    await db.recursiveDelete(db.collection('ad_reports').doc(snapshot.id));
    for (const doc of related.records) await doc.ref.delete();
    await db.runTransaction(async tx => {
      const fresh = await tx.get(snapshot.ref);
      if (fresh.get('lifecycleToken') !== token || getAdLifecycle(fresh.data(), days, now).phase !== 'purge') {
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

export async function runAdLifecycle(db, { now, days, config, removeMedia, getIndexes = loadAssetReferences }) {
  const stateRef = db.collection('ad_lifecycle_state').doc('discovery');
  const saved = await stateRef.get();
  const cursor = saved.get('cursor') || null;
  const events = db.collection('events');
  const [due, legacy] = await Promise.all([
    events.where('lifecycleDueAt', '<=', iso(now)).orderBy('lifecycleDueAt').limit(batchLimit).get(),
    pageFrom(events, cursor, legacyPageSize),
  ]);
  const work = new Map(due.docs.map(doc => [doc.id, doc]));
  legacy.docs.filter(doc => !doc.get('lifecycleDueAt')).forEach(doc => work.set(doc.id, doc));
  let index;
  const getReferences = () => index ??= getIndexes(db, config.cloudName);
  const results = {};
  for (const snapshot of work.values()) {
    let outcome;
    try {
      outcome = await processEvent(db, snapshot, { now, days, config, removeMedia, getReferences });
    } catch (error) {
      console.warn('Ad lifecycle record skipped:', snapshot.id, error.code ?? error.message);
      outcome = 'failed';
      await snapshot.ref.update({
        lifecycleDueAt: iso(now + retryMs), lifecycleIssue: error.code ?? error.message,
      }, { lastUpdateTime: snapshot.updateTime }).catch(() => undefined);
    }
    results[outcome] = (results[outcome] || 0) + 1;
  }
  await stateRef.set({ cursor: legacy.size === legacyPageSize ? legacy.docs.at(-1).id : null }, { merge: true });
  return { checked: work.size, ...results, ranAt: iso(now) };
}

export async function inventoryAds(db, cursor, days, now) {
  const events = await pageFrom(db.collection('events'), cursor, batchLimit);
  const items = [];
  for (const doc of events.docs) {
    const data = doc.data();
    if (data.isEmpty) continue;
    let lifecycle = getAdLifecycle(data, days, now);
    if (lifecycle.phase === 'active') continue;
    let linked;
    let issue = data.lifecycleIssue;
    if (lifecycle.phase === 'unknown') {
      try {
        linked = await findSubmission(db, doc);
        const expiry = verifiedLegacyExpiry(data, linked);
        if (Number.isFinite(expiry)) lifecycle = getAdLifecycle({ ...data, archiveExpiresAt: iso(expiry) }, days, now);
        else issue ||= 'EXPIRY_OR_LINK_UNVERIFIED';
      } catch (error) {
        issue = error.code ?? error.message;
      }
    }
    const entry = {
      id: doc.id, reference: data.eventRef, titleAr: data.titleAr, titleEn: data.titleEn, adType: data.adType,
      expiry: data.archiveExpiresAt, archiveDate: data.archivedAt, phase: lifecycle.phase,
      dueAt: lifecycle.dueAt ? iso(lifecycle.dueAt) : undefined, issue,
    };
    if (['purge', 'archive'].includes(lifecycle.phase)) {
      try {
        const sub = linked || await findSubmission(db, doc);
        const related = await getRelatedRecords(db, doc.id, sub?.id);
        Object.assign(entry, { submissionId: sub?.id, invoiceNumber: sub?.get('invoiceNumber'),
          bookings: related.bookings.length, changeRequests: related.changes.length,
          media: new Set(candidatesForMedia(data, sub, related).map(file => file.url)).size,
          pendingReview: hasPendingReview(sub, lifecycle, data, days) });
      } catch (error) {
        entry.issue = error.code ?? error.message;
      }
    }
    items.push(entry);
  }
  return { items, nextCursor: events.size === batchLimit ? events.docs.at(-1).id : null, graceDays: days, readOnly: true };
}

export function createArchiveCleanupHandler({
  getDb = getAdminDb,
  verifyUser = verifyRequestUser,
  canWrite = () => process.env.VERCEL_ENV === 'production' && process.env.ARCHIVE_PURGE_ENABLED === 'true',
  getGrace = () => renewalGraceDays(process.env.AD_LIFECYCLE_RENEWAL_GRACE_DAYS),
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
        const days = getGrace();
        if (!canWrite() || days === null) return res.status(503).json({ success: false, error: 'ARCHIVE_WRITES_DISABLED' });
        const results = await runAdLifecycle(getDb(), { now: clock(), days, config: getMediaConfig(), removeMedia });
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
      const now = clock();
      const days = getGrace();
      if (req.body?.action === 'inventory') {
        const { cursor, graceDays } = req.body;
        if (cursor && !validEventId(cursor)) return res.status(400).json({ error: 'INVALID_CURSOR' });
        const proposed = days ?? renewalGraceDays(graceDays);
        if (proposed === null) return res.status(400).json({ error: 'RENEWAL_GRACE_REQUIRED' });
        return res.status(200).json(await inventoryAds(db, cursor, proposed, now));
      }
      const { submissionId, eventId: requestedEventId } = req.body || {};
      if (req.body?.action !== 'queue' || (!validEventId(submissionId) && !validEventId(requestedEventId))) {
        return res.status(400).json({ error: 'INVALID_ACTION' });
      }
      if (!canWrite() || days === null) return res.status(503).json({ success: false, error: 'ARCHIVE_WRITES_DISABLED' });
      const submission = submissionId ? await db.collection('ad_submissions').doc(submissionId).get() : null;
      const eventId = submission ? submission.get('eventData.id') : requestedEventId;
      if (!validEventId(eventId)) return res.status(409).json({ error: 'LINKED_AD_NOT_FOUND' });
      const event = await db.collection('events').doc(eventId).get();
      const match = event.exists && await findSubmission(db, event);
      if (!event.exists || (submission && match?.id !== submission.id) || getAdLifecycle(event.data(), days, now).phase !== 'purge'
        || (!Number.isFinite(dateMillis(event.get('archiveExpiresAt'))) && legacyEventExpiry(event.get('eventDate')) > now)) {
        return res.status(409).json({ error: 'AD_NOT_ELIGIBLE_FOR_PURGE' });
      }
      // The scheduled worker will re-check eligibility and ownership before any deletion.
      await db.runTransaction(async tx => {
        const latest = await tx.get(event.ref);
        if (latest.exists && getAdLifecycle(latest.data(), days, now).phase === 'purge') tx.update(event.ref, { lifecycleDueAt: iso(now) });
      });
      return res.status(202).json({ success: true, queued: true });
    } catch (error) {
      if (error.message === 'UNAUTHENTICATED' || String(error.code).startsWith('auth/')) {
        return res.status(401).json({ success: false, error: 'UNAUTHENTICATED' });
      }
      console.error('Ad lifecycle error:', error.code ?? error.message);
      return res.status(503).json({ success: false, error: 'AD_LIFECYCLE_UNAVAILABLE' });
    }
  };
}

export default createArchiveCleanupHandler();
