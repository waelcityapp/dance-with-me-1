import { rejectionDeadline } from '../../../shared/adRejection.js';
import { randomUUID } from 'node:crypto';
import { admin, getAdminDb, verifyRequestUser } from '../firebaseAdmin.js';
import { validEventId } from '../adTrackingLinks.js';
import {
  adExpiryDetails, adLifecycleVersion, adSubmissionId, advertiserAdAction, dateMillis, dayMs, getAdLifecycle, getPublishedAdState, isPublishedAd, linkedAdSubmission, verifiedAdExpiry,
} from '../../../shared/eventExpiry.js';
import { eventForAdSubmission, pendingAdRenewal } from '../adRenewal.js';
import { isExclusiveAd } from '../renewalProposal.js';
import { assetReferencePaths, cloudinarySettings, destroyLifecycleAsset, isAdBoundMedia, isOwnedAdMedia, isOwnedAsset, loadAssetReferences, parseCloudinaryAsset } from '../lifecycleMedia.js';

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
  if (!submission?.exists && !linkedId && /^\d+$/.test(String(event.eventRef ?? ''))) {
    const refs = [String(event.eventRef), Number(event.eventRef)];
    const [outer, nested] = await Promise.all([
      submissions.where('eventRef', 'in', refs).get(), submissions.where('eventData.eventRef', 'in', refs).get(),
    ]);
    const related = [...new Map([...outer.docs, ...nested.docs].map(doc => [doc.id, doc])).values()];
    const linked = related.filter(doc => linkedAdSubmission(event, snapshot.id,
      { ...doc.data(), eventRef: doc.get('eventRef') ?? doc.get('eventData.eventRef') }, doc.id));
    if (related.length && linked.length === 0) throw new Error('AD_PUBLICATION_OR_LINK_UNVERIFIED');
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
    const detached = await submissions.doc(snapshot.id).get();
    if (detached.exists || event.renewalRequestId) throw new Error('AD_PUBLICATION_OR_LINK_UNVERIFIED');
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
  const [bookings, historicalBookings, ticketScopes, changes, eventChanges, rateLimits, notifications, targetedNotifications, eventRules, likes, patronLinks] = await Promise.all([
    collection('bookings', 'eventId', eventId),
    legacyBookingId ? collection('bookings', 'eventId', legacyBookingId) : null,
    collection('booking_ticket_scopes', 'eventId', eventId),
    submissionId ? collection('ad_change_requests', 'targetId', submissionId) : null,
    collection('ad_change_requests', 'eventId', eventId),
    submissionId ? collection('ad_change_rate_limits', 'targetId', submissionId) : null,
    collection('notifications', 'relatedEventId', eventId),
    collection('notifications', 'targetEventId', eventId),
    collection('marketer_rules', 'targetId', eventId),
    users.where('likedEventIds', 'array-contains', eventId).select('likedEventIds').get(),
    users.where('bookedEventIds', 'array-contains', eventId).select('bookedEventIds').get(),
  ]);
  const scopedRules = eventRules.docs.filter(doc => doc.get('scope') === 'event');
  const linkedBookings = [...bookings.docs, ...(historicalBookings?.docs || [])];
  const allChanges = [...new Map([...(changes?.docs || []), ...eventChanges.docs].map(doc => [doc.id, doc])).values()];
  if (allChanges.some(change => change.get('status') === 'pending' && change.get('targetId') !== submissionId)) {
    throw new Error('PENDING_RENEWAL_LINK_UNVERIFIED');
  }
  const related = [...linkedBookings, ...ticketScopes.docs, ...allChanges, ...(rateLimits?.docs || []),
    ...notifications.docs, ...targetedNotifications.docs, ...scopedRules];
  return {
    bookings: linkedBookings,
    changes: allChanges,
    records: [...new Map(related.map(doc => [doc.ref.path, doc])).values()],
    linkedProfiles: [...new Map([...likes.docs, ...patronLinks.docs].map(doc => [doc.ref.path, doc.ref])).values()],
  };
}

function candidatesForMedia(event, submission, related) {
  const files = [];
  const adId = submission?.id || adSubmissionId(event) || event?.id;
  const add = (record, owner, strict = false) => {
    if (!record) return;
    for (const field of ['mediaUrl', 'thumbnailUrl', 'previousMediaUrl', 'receiptImage', 'receiptUrl']) {
      if (record[field]) files.push({ url: record[field], owner, adId, strict, scope: field.startsWith('receipt') ? 'ad-receipt' : 'ad' });
    }
    if (Array.isArray(record.retiredMediaUrls)) {
      for (const url of record.retiredMediaUrls) files.push({ url, owner, adId, scope: 'ad' });
    }
    if (Array.isArray(record.retiredReceiptUrls)) {
      for (const url of record.retiredReceiptUrls) files.push({ url, owner, adId, scope: 'ad-receipt' });
    }
  };
  add(event, event?.creatorId, event?.adMediaPolicyVersion === 2);
  const sub = submission?.data();
  const strictAd = event?.adMediaPolicyVersion === 2 || sub?.adMediaPolicyVersion === 2;
  add(sub, sub?.advertiserId, sub?.adMediaPolicyVersion === 2);
  add(sub?.eventData, sub?.advertiserId, sub?.adMediaPolicyVersion === 2);
  for (const change of related.changes) {
    const record = change.data();
    add(record.proposedData, record.advertiserId);
    add(record.proposedData?.eventData, record.advertiserId);
  }
  for (const booking of related.bookings) {
    const { receiptImage, receiptUrl, userId } = booking.data();
    for (const url of [receiptImage, receiptUrl]) {
      if (url) files.push({ url, owner: userId, strict: strictAd, scope: 'booking-receipt' });
    }
  }
  return files;
}

export async function resolvePurgeMedia(files, allowedPaths, getReferences, config) {
  const known = new Map();
  const skipped = [];
  const skip = (asset, reason, strict, scope) => {
    if (strict) throw new Error(reason);
    skipped.push({ asset: asset?.key, scope, reason });
  };
  for (const file of files) {
    const asset = parseCloudinaryAsset(file.url, config.cloudName);
    const strict = file.strict === true || isAdBoundMedia(asset) || String(file.url).includes('/cityeve-managed/v2/');
    if (asset.kind === 'none' || (asset.kind === 'inline' && !strict)) continue;
    if (asset.kind !== 'cloudinary') {
      const reason = asset.kind === 'protected' ? 'AD_ASSET_PROTECTED'
        : asset.kind === 'external' ? 'AD_ASSET_EXTERNAL' : 'AD_ASSET_OWNERSHIP_UNVERIFIED';
      skip(asset, reason, strict, file.scope);
      continue;
    }
    const owned = isAdBoundMedia(asset)
      ? isOwnedAdMedia(asset, file.scope, file.adId, config.secret)
      : (!strict || file.scope === 'booking-receipt') && isOwnedAsset(asset, file.scope, file.owner, config.secret);
    const previous = known.get(asset.key);
    known.set(asset.key, { asset, strict: strict || previous?.strict === true, owned: owned || previous?.owned === true });
  }
  const candidates = [];
  for (const { asset, strict, owned } of known.values()) {
    if (!owned) skip(asset, 'AD_ASSET_OWNERSHIP_UNVERIFIED', strict);
    else candidates.push({ asset, strict });
  }
  if (candidates.length === 0) return { media: [], skipped };
  let index;
  try {
    index = await getReferences();
  } catch {
    for (const { asset, strict } of candidates) skip(asset, 'AD_ASSET_REFERENCES_UNAVAILABLE', strict);
    return { media: [], skipped };
  }
  const media = [];
  for (const candidate of candidates) {
    if ([...assetReferencePaths(index, candidate.asset)].some(path => !allowedPaths.has(path))) {
      skip(candidate.asset, 'AD_ASSET_SHARED', candidate.strict);
    } else media.push(candidate);
  }
  return { media, skipped };
}

async function removePurgeMedia(plan, config, removeMedia) {
  const removed = [];
  const skipped = [...plan.skipped];
  for (const { asset, strict } of plan.media) {
    try {
      await removeMedia(asset, config);
      removed.push(asset.key);
    } catch (error) {
      if (strict) throw error;
      skipped.push({ asset: asset.key, reason: 'AD_ASSET_PROVIDER_UNAVAILABLE' });
    }
  }
  return { removed, skipped };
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
  const files = candidatesForMedia({ ...event, id: eventSnapshot.id }, submission, related);
  return { ...related, ...await resolvePurgeMedia(files, allowedPaths, getReferences, config) };
}

async function processEvent(db, snapshot, options) {
  const { now, getReferences, config, removeMedia, ownerDiscard } = options;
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
    const ownerRequested = ownerDiscard ?? event.ownerDiscardRequested;
    const ownerEligible = Boolean(ownerRequested && currentSubmission && currentSubmission.id === ownerRequested.submissionId
      && currentSubmission.get('advertiserId') === ownerRequested.uid && !isExclusiveAd(event)
      && Number.isFinite(expiry) && expiry <= now
      && advertiserAdAction(currentSubmission.data(), event, now) === 'discard');
    if (ownerDiscard && !ownerEligible) return 'changed';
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
      if (ownerDiscard) return 'reviewPending';
      if (pending.imported) tx.create(pending.ref, pending.data);
      tx.update(fresh.ref, { ...policy, lifecycleDueAt: null, renewalRequestId: pending.ref.id });
      return 'reviewPending';
    }

    if (state.phase !== 'purge' && !ownerEligible) {
      tx.update(fresh.ref, { ...policy, lifecycleDueAt: iso(state.deadline), renewalRequestId: null });
      return state.phase;
    }
    if (now < dateMillis(event.lifecycleLeaseUntil)) return 'busy';
    tx.update(fresh.ref, {
      ...policy, renewalRequestId: null, adPurgeStarted: true, lifecycleLeaseUntil: iso(now + leaseMs),
      lifecycleToken: token, lifecycleDueAt: iso(now + leaseMs), seoIndexable: false,
      ...(ownerEligible ? { ownerDiscardRequested: ownerRequested } : {}),
    });
    return { snapshot: fresh, submission: currentSubmission, ownerEligible };
  });
  if (typeof result === 'string') return result;

  try {
    const related = await planPurge(db, result.snapshot, result.submission, now, getReferences, config);
    const media = await removePurgeMedia(related, config, removeMedia);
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
      const expiry = verifiedAdExpiry(fresh.data());
      if (fresh.get('lifecycleToken') !== token
        || !(result.ownerEligible ? Number.isFinite(expiry) && expiry <= now : getAdLifecycle(expiry, now).phase === 'purge')) {
        throw new Error('AD_PURGE_LEASE_LOST');
      }
      if (result.submission) tx.delete(result.submission.ref);
      tx.delete(snapshot.ref);
    });
    const report = { id: snapshot.id, reference: result.snapshot.get('eventRef'), ...media };
    console.info('Ad lifecycle removed:', JSON.stringify(report));
    return { outcome: 'purged', report };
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

async function orphanPlan(tx, db, snapshot, kind, now, immediate = false, diagnostics = {}) {
  const blocked = (reason, detail = {}) => { Object.assign(diagnostics, { reason, ...detail }); return null; };
  if (!snapshot.exists) return blocked('SUBMISSION_MISSING');
  const data = snapshot.data();
  const submission = kind === 'ad_submissions';
  const legacyRejected = submission && data.status === 'rejected' && data.rejectionPolicyVersion !== 1 && data.adMediaPolicyVersion !== 2;
  const rejected = submission && data.status === 'rejected' && (legacyRejected || !data.mediaChangeRequest);
  const pendingDiscard = submission && ['pending', 'approved', 'archived'].includes(data.status)
    && (immediate || data.rejectionPurgeStarted);
  const userDiscard = rejected || pendingDiscard;
  if (!(submission ? ['approved', 'archived', 'rejected'] : ['approved', 'rejected']).includes(data.status) && !pendingDiscard) return blocked('STATUS_NOT_ELIGIBLE');
  if ((!legacyRejected && (data.renewalRequest || data.renewalDetails || data.mediaChangeRequest)) || (!userDiscard && data.adMediaPolicyVersion === 2)) return blocked('REVIEW_FLAGS_PRESENT');
  if (submission && data.status === 'rejected' && !rejected) return blocked('MEDIA_REVIEW_NOT_ELIGIBLE');
  const dates = [snapshot.updateTime, data.reviewedAt, data.expiresAt, data.submittedAt].map(dateMillis).filter(Number.isFinite);
  if (userDiscard ? !immediate && !data.rejectionPurgeStarted && !(rejectionDeadline(data) <= now) : dates.length === 0 || Math.max(...dates) + 15 * dayMs > now) return blocked('DELETION_DEADLINE_NOT_REACHED_OR_UNKNOWN');
  const claimed = submission ? data.eventData?.id : data.eventId;
  const detachedApproved = submission && ['approved', 'archived'].includes(data.status) && Boolean(claimed);
  const references = [...new Set([data.eventRef, data.eventData?.eventRef]
    .filter(value => /^\d+$/.test(String(value))).flatMap(value => [String(value), Number(value)]))];
  if ((claimed != null && !validEventId(claimed)) || (!claimed && !references.length && !userDiscard)) return blocked('INVALID_PUBLICATION_IDENTITY');

  const events = db.collection('events');
  const id = submission ? snapshot.id : data.targetId;
  if (!validEventId(id)) return blocked('INVALID_SUBMISSION_ID');
  if (!submission && (await tx.get(db.collection('ad_submissions').doc(id))).exists) return blocked('PARENT_SUBMISSION_EXISTS');
  const possibleEvents = [...new Set([id, claimed, ...(submission ? ['ev-ad-' + id] : [])].filter(Boolean))];
  const [direct, canonical, legacy, referenced] = await Promise.all([
    tx.getAll(...possibleEvents.map(eventId => events.doc(eventId))),
    tx.get(events.where('adSubmissionId', '==', id).limit(1)),
    tx.get(events.where('archiveSubmissionId', '==', id).limit(1)),
    references.length ? tx.get(events.where('eventRef', 'in', references).limit(1)) : null,
  ]);
  const publicationIds = [...new Set([...direct.filter(event => event.exists), ...canonical.docs, ...legacy.docs, ...(referenced?.docs || [])].map(doc => doc.id))];
  if (publicationIds.length) return blocked('PUBLICATION_RECORD_EXISTS', { publicationIds });

  // Reconcile detached legacy records only when the recorded publication identity is exclusive.
  // Existing publications and uncertain or financial relationships remain protected.
  const reportIds = [];
  if (legacyRejected || detachedApproved) {
    const submissions = db.collection('ad_submissions');
    const [claims, outer, nested] = await Promise.all([
      claimed ? tx.get(submissions.where('eventData.id', '==', claimed)) : null,
      references.length ? tx.get(submissions.where('eventRef', 'in', references)) : null,
      references.length ? tx.get(submissions.where('eventData.eventRef', 'in', references)) : null,
    ]);
    const competing = [...new Set([...(claims?.docs || []), ...(outer?.docs || []), ...(nested?.docs || [])]
      .filter(doc => doc.id !== snapshot.id).map(doc => doc.id))];
    if (competing.length) return blocked('COMPETING_LEGACY_REQUESTS', { competing });
  }
  for (const eventId of possibleEvents) {
    const [bookings, report, reportDays, rules, tickets] = await Promise.all([
      tx.get(db.collection('bookings').where('eventId', '==', eventId).limit(1)),
      tx.get(db.collection('ad_reports').doc(eventId)),
      tx.get(db.collection('ad_reports').doc(eventId).collection('days').limit(1)),
      tx.get(db.collection('marketer_rules').where('targetId', '==', eventId).limit(1)),
      tx.get(db.collection('booking_ticket_scopes').where('eventId', '==', eventId).limit(1)),
    ]);
    if (!bookings.empty || !rules.empty || !tickets.empty) return blocked('HISTORICAL_FINANCIAL_OR_TICKET_DEPENDENCIES', {
      eventId, bookings: !bookings.empty, marketingRules: !rules.empty, ticketScopes: !tickets.empty,
    });
    if (report.exists || !reportDays.empty) {
      if (!legacyRejected || !claimed || eventId !== claimed) return blocked('HISTORICAL_REPORT_REQUIRES_RECONCILIATION', { eventId });
      reportIds.push(eventId);
    }
  }
  if (references.length && !(await tx.get(db.collection('marketer_rules').where('targetReference', 'in', references).limit(1))).empty) return blocked('REFERENCE_MARKETING_RULE_EXISTS');
  const [changes, limits, notices] = submission ? await Promise.all([
    tx.get(db.collection('ad_change_requests').where('targetId', '==', id)),
    tx.get(db.collection('ad_change_rate_limits').where('targetId', '==', id)),
    tx.get(db.collection('notifications').where('relatedEventId', '==', snapshot.id)),
  ]) : [null, null, null];
  // Old change requests may have only a publication ID, not the submission ID.
  // Never infer ownership from a publication ID alone: a conflicting target or
  // missing owner on a historical-only match blocks deletion.
  const historicalChanges = (legacyRejected || detachedApproved) && claimed ? await Promise.all(possibleEvents.map(eventId =>
    tx.get(db.collection('ad_change_requests').where('eventId', '==', eventId)))) : [];
  const directChangePaths = new Set((changes?.docs ?? []).map(doc => doc.ref.path));
  const allChanges = [...new Map([...(changes?.docs ?? []), ...historicalChanges.flatMap(query => query.docs)]
    .map(doc => [doc.ref.path, doc])).values()];
  if (allChanges.some(change => {
    const target = change.get('targetId');
    const owner = change.get('advertiserId');
    return (target != null && target !== id)
      || (owner != null && owner !== data.advertiserId)
      || (!directChangePaths.has(change.ref.path) && (!owner || owner !== data.advertiserId));
  })) return blocked('HISTORICAL_CHANGE_OWNERSHIP_UNVERIFIED', { changeIds: allChanges.map(doc => doc.id) });
  // The pre-checkout client created renewal-count-only requests without an event ID.
  // A verified detached rejected submission cannot have a valid pending renewal.
  // Do not discard a modern checkout, an unknown proposal or an ambiguous owner.
  const obsoleteLegacyRenewal = change => {
    const request = change.data();
    const proposal = request.proposedData;
    const submitted = dateMillis(request.submittedAt);
    return legacyRejected && request.status === 'pending' && request.requestType === 'renew'
      && request.targetId === id && Boolean(data.advertiserId) && request.advertiserId === data.advertiserId
      && request.eventId == null && request.lifecycleVersion == null && request.renewalDeadline == null
      && request.renewalDetails == null && request.legacySubmission == null
      && Number.isFinite(submitted) && submitted <= now
      && proposal && typeof proposal === 'object' && !Array.isArray(proposal)
      && Object.keys(proposal).length === 1 && Number.isSafeInteger(proposal.renewalCount) && proposal.renewalCount > 0;
  };
  if (allChanges.some(change => (!['approved', 'rejected'].includes(change.get('status'))
    && !(userDiscard && (immediate || data.rejectionPurgeStarted) && change.get('status') === 'pending'
      && change.get('requestType') === 'edit' && change.get('advertiserId') === data.advertiserId)
    && !obsoleteLegacyRenewal(change))
    || (change.get('eventId') && !possibleEvents.includes(change.get('eventId'))))) return blocked('UNRESOLVED_CHANGE_REQUEST', { changeIds: allChanges.map(doc => doc.id) });
  const additionalNotices = (legacyRejected || detachedApproved) && claimed ? await Promise.all([
    tx.get(db.collection('notifications').where('relatedEventId', '==', claimed)),
    tx.get(db.collection('notifications').where('targetEventId', '==', claimed)),
  ]) : [];
  if (detachedApproved) {
    // Refuse deletion if historical profile links or financial records still need reconciliation.
    const protectedLinks = await Promise.all(possibleEvents.flatMap(eventId => [
      tx.get(db.collection('users').where('likedEventIds', 'array-contains', eventId).limit(1)),
      tx.get(db.collection('users').where('bookedEventIds', 'array-contains', eventId).limit(1)),
      tx.get(db.collection('marketer_ledger').where('eventId', '==', eventId).limit(1)),
    ]));
    if (protectedLinks.some(query => !query.empty)) return blocked('HISTORICAL_LINKS_REQUIRE_REVIEW');
    const relatedNotices = [...(notices?.docs ?? []), ...additionalNotices.flatMap(query => query.docs)];
    if (relatedNotices.some(doc => ['relatedEventId','targetEventId'].some(key => doc.get(key) && !possibleEvents.includes(doc.get(key))))) return blocked('NOTIFICATION_LINK_CONFLICT');
  }
  const records = [snapshot, ...allChanges, ...(limits?.docs ?? []), ...(notices?.docs ?? []),
    ...additionalNotices.flatMap(query => query.docs)];
  Object.assign(diagnostics, { reason: null, reportIds, records: records.length, legacyRejected });
  return {
    changes: submission ? allChanges : [snapshot],
    records: [...new Map(records.map(doc => [doc.ref.path, doc])).values()],
    reportIds,
  };
}

async function sweepOrphans(db, { now, config, removeMedia, getReferences, dryRun = false, start }) {
  const state = db.collection('ad_lifecycle_state').doc('orphans');
  const saved = dryRun ? null : (await state.get()).data();
  if (saved?.nextAt && saved.nextAt > now) return { checked: 0, removed: [], failed: 0 };
  const cursor = start ?? saved?.cursor;
  const kind = cursor?.startsWith('changes:') ? 'ad_change_requests' : 'ad_submissions';
  const after = cursor?.split(':').slice(1).join(':');
  const page = await pageFrom(db.collection(kind), after, batchLimit);
  const removed = [];
  let failed = 0;
  for (const item of page.docs) {
    try {
      if (!dryRun && kind === 'ad_submissions' && item.get('status') === 'rejected') {
        const deadline = rejectionDeadline(item.data());
        if (Number.isFinite(deadline) && !item.get('rejectionDueAt')) {
          await db.runTransaction(async tx => {
            const current = await tx.get(item.ref);
            const data = current.data();
            if (data?.status === 'rejected' && !data.rejectionDueAt && Number.isFinite(rejectionDeadline(data))) {
              tx.update(item.ref, { rejectionDueAt: iso(rejectionDeadline(data)) });
            }
          });
        }
        continue;
      }
      const planned = await db.runTransaction(async tx => {
        const fresh = await tx.get(item.ref);
        return fresh.get('rejectionPurgeStarted') ? null : orphanPlan(tx, db, fresh, kind, now);
      }, { readOnly: true });
      if (!planned) continue;
      const allowedPaths = new Set(planned.records.map(doc => doc.ref.path));
      const proposal = await resolvePurgeMedia(candidatesForMedia(null, kind === 'ad_submissions' ? item : null, {
        bookings: [], changes: planned.changes,
      }), allowedPaths, getReferences, config);
      if (proposal.media.some(file => file.strict) && !(dryRun && kind === 'ad_submissions' && item.get('status') === 'rejected')) throw new Error('ORPHAN_HAS_NEW_MEDIA');
      const entry = { id: item.id, collection: kind, reference: item.get('eventRef'),
        ...(dryRun ? { eligible: true, media: proposal.media.length, skipped: proposal.skipped } : {}) };
      if (!dryRun) {
        await db.runTransaction(async tx => {
          const current = await orphanPlan(tx, db, await tx.get(item.ref), kind, now);
          if (current?.records[0].get('rejectionPurgeStarted') || !current || current.records.length !== allowedPaths.size || current.records.some(doc => !allowedPaths.has(doc.ref.path))) {
            throw new Error('ORPHAN_CHANGED');
          }
          for (const record of current.records) tx.delete(record.ref);
        });
        Object.assign(entry, await removePurgeMedia(proposal, config, removeMedia));
        console.info('Ad orphan removed:', JSON.stringify(entry));
      }
      removed.push(entry);
    } catch (error) {
      failed++;
      console.warn('Ad orphan retained:', item.id, error.code ?? error.message);
    }
  }
  const label = kind === 'ad_submissions' ? 'submissions' : 'changes';
  const nextCursor = page.size === batchLimit ? `${label}:${page.docs.at(-1).id}` : label === 'submissions' ? 'changes:' : null;
  if (!dryRun) await state.set({ cursor: nextCursor, nextAt: nextCursor ? null : now + 7 * dayMs }, { merge: true });
  return { checked: page.size, removed, failed, nextCursor };
}

async function discoverLegacyRejections(db) {
  const state = db.collection('ad_lifecycle_state').doc('rejectionDiscovery');
  const previous = (await state.get()).data();
  if (previous?.version === 2 && previous?.done === true) return;
  const page = await pageFrom(db.collection('ad_submissions').where('status', '==', 'rejected'), previous?.version === 2 ? previous.cursor : null, legacyPageSize);
  for (const item of page.docs) {
    if (item.get('rejectionDueAt') || !Number.isFinite(rejectionDeadline(item.data()))) continue;
    await db.runTransaction(async tx => {
      const fresh = await tx.get(item.ref);
      const ad = fresh.data();
      if (ad?.status === 'rejected' && !ad.rejectionDueAt && Number.isFinite(rejectionDeadline(ad))) {
        tx.update(item.ref, { rejectionDueAt: iso(rejectionDeadline(ad)) });
      }
    });
  }
  await state.set({ version: 2, done: page.size < legacyPageSize, cursor: page.size === legacyPageSize ? page.docs.at(-1).id : null });
}

export async function sweepRejectedSubmissions(db, { now, config, removeMedia, getReferences, submissionId, advertiserId, rejectedOnly, manualGuard }) {
  const submissions = db.collection('ad_submissions');
  const manual = submissionId !== undefined;
  if (!manual) await discoverLegacyRejections(db);
  const due = manual ? [await submissions.doc(submissionId).get()]
    : (await submissions.where('rejectionDueAt', '<=', iso(now)).orderBy('rejectionDueAt').limit(batchLimit).get()).docs;
  const removed = [];
  let failed = 0;
  for (const item of due) {
    const token = randomUUID();
    try {
      const locked = await db.runTransaction(async tx => {
        const fresh = await tx.get(item.ref);
        const ad = fresh.data();
        if (!ad || (ad.status !== 'rejected' && !(manual || ad.rejectionPurgeStarted))) return null;
        if (manual && (ad.advertiserId !== advertiserId || (rejectedOnly && ad.status !== 'rejected') || (manualGuard && !manualGuard(ad)))) return null;
        if ((ad.rejectionPurgeStarted || !manual) && !(dateMillis(ad.rejectionDueAt) <= now)) return null;
        const diagnostic = {};
        const plan = await orphanPlan(tx, db, fresh, 'ad_submissions', now, manual, diagnostic);
        if (!plan) {
          console.info('Ad discard blocked:', item.id, JSON.stringify(diagnostic));
          if (!manual) tx.update(item.ref, { rejectionDueAt: iso(now + 7 * dayMs) });
          return null;
        }
        tx.update(item.ref, { rejectionPurgeStarted: true, rejectionPurgeToken: token, rejectionDueAt: iso(now + leaseMs) });
        return { snapshot: fresh, plan };
      });
      if (!locked) continue;
      const allowed = new Set(locked.plan.records.map(doc => doc.ref.path));
      const media = await resolvePurgeMedia(candidatesForMedia(null, locked.snapshot, { bookings: [], changes: locked.plan.changes }), allowed, getReferences, config);
      const result = await removePurgeMedia(media, config, removeMedia);
      for (const reportId of locked.plan.reportIds || []) await db.recursiveDelete(db.collection('ad_reports').doc(reportId));
      await db.runTransaction(async tx => {
        const fresh = await tx.get(item.ref);
        if (fresh.get('rejectionPurgeToken') !== token || fresh.get('status') !== locked.snapshot.get('status')
          || (manual && (fresh.get('advertiserId') !== advertiserId || (manualGuard && !manualGuard(fresh.data()))))) {
          throw new Error('REJECTION_PURGE_LEASE_LOST');
        }
        const current = await orphanPlan(tx, db, fresh, 'ad_submissions', now, manual);
        if (!current || current.records.length !== allowed.size || current.records.some(doc => !allowed.has(doc.ref.path))) throw new Error('REJECTION_PURGE_CHANGED');
        for (const doc of current.records) tx.delete(doc.ref);
      });
      removed.push({ id: item.id, ...result });
    } catch (error) {
      failed++;
      console.warn('Rejected ad cleanup retry:', item.id, error.code ?? error.message);
      await db.runTransaction(async tx => {
        const fresh = await tx.get(item.ref);
        if (fresh.exists && fresh.get('rejectionPurgeToken') === token) tx.update(item.ref, { rejectionDueAt: iso(now + retryMs) });
      }).catch(() => undefined);
    }
  }
  return { checked: due.length, removed, failed };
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
  const details = [];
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
    if (outcome.report) details.push(outcome.report);
    const status = outcome.outcome || outcome;
    results[status] = (results[status] || 0) + 1;
  }
  if (legacy) await stateRef.set({
    version: adLifecycleVersion, done: legacy.size < legacyPageSize,
    cursor: legacy.size === legacyPageSize ? legacy.docs.at(-1).id : null,
  }, { merge: true });
  const orphans = await sweepOrphans(db, { now, config, removeMedia, getReferences });
  const rejections = await sweepRejectedSubmissions(db, { now, config, removeMedia, getReferences });
  return { checked: work.size, ...results, details, orphans, rejections, ranAt: iso(now) };
}

// Administrative diagnostic only. Every root document is scanned, including
// active ads, unpublished ads, placeholder records and pending change requests.
// Do not run the deletion pipeline, load media or write any lifecycle fields.
const scanCollections = ['events', 'ad_submissions', 'ad_change_requests'];
const scanPageSize = 10;

function parseScanCursor(cursor) {
  if (cursor == null) return { index: 0, after: '' };
  if (typeof cursor !== 'string') throw new Error('INVALID_SCAN_CURSOR');
  const separator = cursor.indexOf(':');
  const index = scanCollections.indexOf(cursor.slice(0, separator));
  const after = cursor.slice(separator + 1);
  if (separator < 0 || index < 0 || after.length > 1500 || after === '.' || after === '..' || /[\\/\u0000-\u001f]/.test(after)) throw new Error('INVALID_SCAN_CURSOR');
  return { index, after };
}

export async function scanAdLifecyclePage(db, cursor, now) {
  const { index, after } = parseScanCursor(cursor);
  const collection = scanCollections[index];
  const page = await pageFrom(db.collection(collection), after, scanPageSize);
  const items = [];
  for (const doc of page.docs) {
    const data = doc.data();
    const issues = [];
    const entry = { collection, id: doc.id, reference: data.eventRef ?? data.eventData?.eventRef ?? null,
      status: data.status ?? null, title: data.titleAr || data.titleEn || data.eventData?.titleAr || data.eventData?.titleEn || null, issues };
    try {
      if (collection === 'events') {
        entry.placeholder = data.isEmpty === true;
        entry.published = isPublishedAd(data);
        entry.claimedSubmissionId = adSubmissionId(data) ?? null;
        if (entry.placeholder) {
          // Fail closed if an obsolete deletion marker ever returns. Do not recreate the legacy workflow.
          issues.push('UNEXPECTED_LEGACY_PLACEHOLDER');
        } else {
          const details = adExpiryDetails(data);
          entry.expiry = Number.isFinite(details.expiresAt) ? iso(details.expiresAt) : null;
          entry.phase = entry.published ? getAdLifecycle(details.expiresAt, now).phase : 'unpublished';
          if (!entry.expiry) issues.push(details.issue || 'UNKNOWN_AD_EXPIRY');
          if (data.adSubmissionId && data.archiveSubmissionId && data.adSubmissionId !== data.archiveSubmissionId) issues.push('CONFLICTING_SUBMISSION_LINKS');
          if (data.renewalRequestId) entry.pendingRenewalId = data.renewalRequestId;
          const linked = await findSubmission(db, doc);
          entry.verifiedSubmissionId = linked?.id ?? null;
          if (linked && !entry.published) issues.push('LINKED_UNPUBLISHED_RECORD');
        }
      } else if (collection === 'ad_submissions') {
        entry.recordedEventId = data.eventData?.id ?? null;
        entry.reviewFlags = { renewal: Boolean(data.renewalRequest), media: Boolean(data.mediaChangeRequest) };
        const diagnostic = {};
        const linked = await db.runTransaction(async tx => {
          const fresh = await tx.get(doc.ref);
          if (!fresh.exists) throw new Error('RECORD_CHANGED_DURING_SCAN');
          const publication = await eventForAdSubmission(tx, db, fresh);
          if (!publication) await orphanPlan(tx, db, fresh, collection, now, true, diagnostic);
          return publication;
        }, { readOnly: true });
        entry.verifiedEventId = linked?.id ?? null;
        entry.cleanupDiagnostic = linked ? { reason: 'VERIFIED_PUBLICATION' } : diagnostic;
        if (linked) {
          const expiry = verifiedAdExpiry(linked.data(), linked.id, data, doc.id);
          entry.expiry = Number.isFinite(expiry) ? iso(expiry) : null;
          if (!entry.expiry) issues.push('UNKNOWN_AD_EXPIRY');
          if (!isPublishedAd(linked.data())) issues.push('LINKED_UNPUBLISHED_RECORD');
        } else {
          if (entry.recordedEventId || entry.reference != null || ['approved', 'archived'].includes(data.status)) issues.push('PUBLICATION_NOT_VERIFIED');
          if (diagnostic.reason) issues.push(diagnostic.reason);
          const candidateIds = [...new Set([entry.recordedEventId, ...(diagnostic.publicationIds || [])].filter(validEventId))];
          entry.candidates = await Promise.all(candidateIds.map(async eventId => {
            const candidate = await db.collection('events').doc(eventId).get();
            const event = candidate.data() || {};
            return { eventId, exists: candidate.exists, placeholder: event.isEmpty === true,
              published: candidate.exists && isPublishedAd(event), reference: event.eventRef ?? null,
              linkedSubmissionId: adSubmissionId(event) ?? null,
              ownerMatches: Boolean(data.advertiserId && event.creatorId === data.advertiserId),
              hasOwner: Boolean(event.creatorId), recordedIdMatches: entry.recordedEventId === eventId };
          }));
        }
        if (entry.reviewFlags.renewal) issues.push('RENEWAL_REVIEW_FLAG');
        if (entry.reviewFlags.media) issues.push('MEDIA_REVIEW_FLAG');
      } else {
        entry.requestType = data.requestType ?? null;
        entry.targetId = data.targetId ?? null;
        entry.eventId = data.eventId ?? null;
        entry.submittedAt = Number.isFinite(dateMillis(data.submittedAt)) ? iso(dateMillis(data.submittedAt)) : null;
        entry.renewalDetails = data.renewalDetails === true;
        const target = validEventId(data.targetId) ? await db.collection('ad_submissions').doc(data.targetId).get() : null;
        entry.targetStatus = target?.get('status') ?? null;
        entry.ownerMatches = Boolean(target?.exists && data.advertiserId && target.get('advertiserId') === data.advertiserId);
        if (!target?.exists) issues.push('CHANGE_TARGET_MISSING');
        else if (!entry.ownerMatches) issues.push('CHANGE_OWNER_UNVERIFIED');
        if (data.eventId != null) {
          const event = validEventId(data.eventId) ? await db.collection('events').doc(data.eventId).get() : null;
          if (!event?.exists) issues.push('CHANGE_PUBLICATION_MISSING');
          else if (target?.exists && !linkedAdSubmission(event.data(), event.id, target.data(), target.id)) issues.push('CHANGE_PUBLICATION_CONFLICT');
        }
        if (data.status === 'pending') {
          issues.push('PENDING_CHANGE_REQUEST');
          if (!entry.submittedAt) issues.push('CHANGE_DATE_UNKNOWN');
          if (entry.targetStatus === 'rejected') issues.push('PENDING_CHANGE_ON_REJECTED_AD');
        }
      }
    } catch (error) {
      entry.inspectionError = String(error.code || error.message || 'SCAN_FAILED');
      issues.push('INSPECTION_FAILED');
    }
    items.push(entry);
  }
  const nextCursor = page.size === scanPageSize ? collection + ':' + page.docs.at(-1).id
    : scanCollections[index + 1] ? scanCollections[index + 1] + ':' : null;
  return { readOnly: true, collection, scanned: page.size, items, nextCursor };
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
          profileLinks: related.linkedProfiles.length, media: related.media.length, mediaSkipped: related.skipped });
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
    const diagnostic = {};
    const event = await db.runTransaction(async tx => {
      const linked = await eventForAdSubmission(tx, db, doc);
      if (!linked) await orphanPlan(tx, db, doc, 'ad_submissions', now, true, diagnostic);
      return linked;
    }, { readOnly: true });
    if (event) eventIds.add(event.id);
    for (const id of [doc.id, doc.get('eventData.id'), 'ev-ad-' + doc.id]) if (validEventId(id)) eventIds.add(id);
    return { ...entry(doc), requestStatus: doc.get('status'), recordedEventId: doc.get('eventData.id'), verifiedEventId: event?.id,
      reviewFlags: { renewalRequest: Boolean(doc.get('renewalRequest')), mediaChangeRequest: Boolean(doc.get('mediaChangeRequest')) },
      cleanupDiagnostic: event ? { reason: 'VERIFIED_PUBLICATION' } : diagnostic };
  }));
  const dependencies = await Promise.all([...eventIds].map(async eventId => {
    const [publication, bookings, report, reportDays, eventRules, tickets, changes] = await Promise.all([
      events.doc(eventId).get(), db.collection('bookings').where('eventId', '==', eventId).count().get(), db.collection('ad_reports').doc(eventId).get(),
      db.collection('ad_reports').doc(eventId).collection('days').count().get(),
      db.collection('marketer_rules').where('targetId', '==', eventId).count().get(),
      db.collection('booking_ticket_scopes').where('eventId', '==', eventId).count().get(),
      db.collection('ad_change_requests').where('eventId', '==', eventId).count().get(),
    ]);
    return { eventId, publicationExists: publication.exists, placeholder: publication.get('isEmpty') === true,
      bookings: bookings.data().count, adReport: report.exists, reportDays: reportDays.data().count,
      marketingRules: eventRules.data().count, ticketScopes: tickets.data().count, changeRequests: changes.data().count };
  }));
  let index;
  const getReferences = () => index ??= loadAssetReferences(db, config.cloudName);
  const eligibility = await Promise.all(published.docs.map(doc => inspectPublication(db, doc, now, config, getReferences)));
  const referenceRules = await db.collection('marketer_rules').where('targetReference', 'in', values).count().get();
  return { readOnly: true, reference, events: published.docs.map(entry), submissions: requestDetails, dependencies,
    eligibility, marketingRulesByReference: referenceRules.data().count };
}

// Temporary maintenance for the three owner-approved historical records.
const detachedMaintenance = [
  { id: 'sub_1785669741309', reference: 1015, recorded: 'ev_vip_1785673506879', status: 'archived', former: 'ev-1785673506880' },
  { id: 'sub_1788176872121', reference: 1022, recorded: 'ev_free_1788176994974', status: 'approved', former: 'ev-1788176994974' },
];
const repairMaintenance = { id: 'sub-adm-1795360243041', eventId: 'ev-adm-1795360242334', reference: 3878 };
const sameRef = (value, reference) => String(value ?? '') === String(reference);
const detachedGuard = (data, item, owner) => Boolean(data && data.advertiserId && data.advertiserId === owner
  && data.status === item.status && sameRef(data.eventRef, item.reference) && data.eventData?.id === item.recorded
  && (data.eventData?.eventRef == null || sameRef(data.eventData.eventRef, item.reference))
  && !data.renewalRequest && !data.renewalDetails && !data.mediaChangeRequest);

async function inspectDetachedMaintenance(tx, db, item, now) {
  const snapshot = await tx.get(db.collection('ad_submissions').doc(item.id));
  if (!snapshot.exists) return { reference:item.reference, id:item.id, state:'done' };
  const data = snapshot.data(), diagnostic = {};
  const blocked = reason => ({ reference:item.reference, id:item.id, state:'blocked', reason });
  if (!detachedGuard(data,item,data.advertiserId)) return blocked('REQUEST_IDENTITY_CHANGED');
  if ((await tx.get(db.collection('events').doc(item.former))).exists) return blocked('FORMER_PUBLICATION_EXISTS');
  if (data.rejectionPurgeStarted && !(dateMillis(data.rejectionDueAt) <= now)) return blocked('PURGE_ALREADY_RUNNING');
  if (typeof snapshot.ref.listCollections !== 'function' || (await snapshot.ref.listCollections()).length) return blocked('NESTED_RECORDS_REQUIRE_REVIEW');
  const plan = await orphanPlan(tx, db, snapshot, 'ad_submissions', now, true, diagnostic);
  if (!plan) return blocked(diagnostic.reason || 'ORPHAN_UNVERIFIED');
  return { reference:item.reference, id:item.id, state:'ready', records:plan.records.length };
}

async function inspectAdminPublicationRepair(tx, db, actor, apply) {
  const {id,eventId,reference} = repairMaintenance;
  const result = { reference, id, eventId };
  const blocked = reason => ({ ...result, state:'blocked', reason });
  const events=db.collection('events'), submissions=db.collection('ad_submissions');
  const [event,sub] = await tx.getAll(events.doc(eventId),submissions.doc(id));
  if (!event.exists && !sub.exists) return {...result,state:'done'};
  const e=event.data(), s=sub.data(), nested=s?.eventData;
  if (!e || !s || !nested || s.advertiserId !== actor.uid || nested.id !== eventId || s.status !== 'approved'
      || !sameRef(e.eventRef,reference) || !sameRef(s.eventRef,reference) ||
      (nested.eventRef != null && !sameRef(nested.eventRef,reference))) return blocked('ADMIN_REQUEST_IDENTITY_UNVERIFIED');
  if ([e.creatorId,nested.creatorId].some(value => value && value !== actor.uid) ||
      [e.adSubmissionId,e.archiveSubmissionId,nested.adSubmissionId,nested.archiveSubmissionId].some(value => value && value !== id)) return blocked('OWNERSHIP_OR_LINK_CONFLICT');
  if (e.creatorId===actor.uid && e.adSubmissionId===id && linkedAdSubmission(e,eventId,s,id)) return {...result,state:'done'};
  if (e.isEmpty || !isPublishedAd(e) || e.adPurgeStarted || e.renewalRequestId || s.rejectionPurgeStarted ||
      s.renewalRequest || s.renewalDetails || s.mediaChangeRequest) return blocked('ACTIVE_REVIEW_OR_PURGE');
  const adminOrigin = e.createdSource === 'admin' || e.createdByAdmin === true || nested.createdSource === 'admin' || nested.createdByAdmin === true;
  const titleMatches = ['titleAr','titleEn'].some(key => typeof e[key] === 'string' && e[key].trim() && e[key] === (nested[key] || s[key]));
  const mediaMatches = typeof e.mediaUrl === 'string' && e.mediaUrl.length > 0 && e.mediaUrl === (nested.mediaUrl || s.mediaUrl);
  if (!adminOrigin || s.invoiceNumber !== 'DWM-ADM-484246' || !titleMatches || !mediaMatches) return blocked('ADMIN_CREATION_EVIDENCE_MISSING');
  const refs=[reference,String(reference)];
  const [sameEvents,outer,inner,claims,canonical,archive,changes,changeTarget] = await Promise.all([
    tx.get(events.where('eventRef','in',refs)), tx.get(submissions.where('eventRef','in',refs)),
    tx.get(submissions.where('eventData.eventRef','in',refs)),tx.get(submissions.where('eventData.id','==',eventId)),
    tx.get(events.where('adSubmissionId','==',id)),tx.get(events.where('archiveSubmissionId','==',id)),
    tx.get(db.collection('ad_change_requests').where('eventId','==',eventId)),
    tx.get(db.collection('ad_change_requests').where('targetId','==',id)),
  ]);
  if (sameEvents.docs.length !== 1 || sameEvents.docs[0].id !== eventId ||
      [...outer.docs,...inner.docs,...claims.docs].some(doc=>doc.id!==id) ||
      [...canonical.docs,...archive.docs].some(doc=>doc.id!==eventId) ||
      !changes.empty || !changeTarget.empty) return blocked('COMPETING_PUBLICATION_OR_REVIEW');
  const patch={creatorId:actor.uid,adSubmissionId:id};
  if (!linkedAdSubmission({...e,...patch},eventId,s,id)) return blocked('REPAIR_VALIDATION_FAILED');
  if (apply) {
    tx.update(event.ref,patch);
    tx.update(sub.ref,{eventData:{...nested,...patch}});
  }
  return {...result,state:apply?'done':'ready', repaired:apply};
}

export function createAdCleanupHandler({
  getDb = getAdminDb,
  verifyUser = verifyRequestUser,
  canWrite = () => process.env.VERCEL_ENV === 'production' && process.env.AD_LIFECYCLE_PURGE_ENABLED === 'true',
  allowHistoricalMaintenance = () => process.env.VERCEL_ENV === 'preview' && process.env.VERCEL_GIT_COMMIT_REF === 'ai-studio-cityeve',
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
        if (req.query?.dryRun === '1') {
          const cursor = req.query.cursor;
          if (cursor && !validEventId(cursor)) return res.status(400).json({ error: 'INVALID_CURSOR' });
          const db = getDb();
          const config = getMediaConfig();
          if (cursor?.startsWith('submissions:') || cursor?.startsWith('changes:')) {
            let index;
            const orphans = await sweepOrphans(db, { now: clock(), config, dryRun: true, start: cursor,
              getReferences: () => index ??= loadAssetReferences(db, config.cloudName) });
            return res.status(200).json({ readOnly: true, items: orphans.removed, nextCursor: orphans.nextCursor, failed: orphans.failed });
          }
          return res.status(200).json(await inventoryAds(db, cursor, clock(), config));
        }
        if (!canWrite()) return res.status(503).json({ success: false, error: 'AD_PURGE_DISABLED' });
        const results = await runAdLifecycle(getDb(), { now: clock(), config: getMediaConfig(), removeMedia });
        const failed = Boolean(results.failed || results.orphans.failed || results.rejections.failed);
        return res.status(failed ? 503 : 200).json({ success: !failed, ...results });
      }
      if (req.method !== 'POST') return res.status(405).json({ success: false, error: 'Method not allowed' });
      const actor = await verifyUser(req);
      const db = getDb();
      if (req.body?.action === 'set-advertiser-pause') {
        const { submissionId, paused } = req.body;
        if (!validEventId(submissionId) || typeof paused !== 'boolean') return res.status(400).json({ error: 'INVALID_AD_ACTION' });
        if (!canWrite()) return res.status(503).json({ error: 'AD_PURGE_DISABLED' });
        const updated = await db.runTransaction(async tx => {
          const submission = await tx.get(db.collection('ad_submissions').doc(submissionId));
          if (submission.get('advertiserId') !== actor.uid) return false;
          const publication = await eventForAdSubmission(tx, db, submission);
          const event = publication?.data();
          if (!event || isExclusiveAd(event) || (event.creatorId && event.creatorId !== actor.uid)) return false;
          const now = clock();
          if (getPublishedAdState({ ...event, advertiserPausedAt: null }, now) !== 'active') return false;
          if (Boolean(event.advertiserPausedAt) !== paused) {
            tx.update(publication.ref, { advertiserPausedAt: paused ? iso(now) : null });
          }
          return true;
        });
        return updated ? res.status(200).json({ success: true }) : res.status(409).json({ error: 'AD_PAUSE_UNAVAILABLE' });
      }
      if (['discard-unpublished-ad', 'discard-rejected-ad'].includes(req.body?.action)) {
        const { submissionId } = req.body;
        if (!validEventId(submissionId)) return res.status(400).json({ error: 'INVALID_SUBMISSION_ID' });
        if (!canWrite()) return res.status(503).json({ error: 'AD_PURGE_DISABLED' });
        const config = getMediaConfig();
        let references;
        const getReferences = () => references ??= loadAssetReferences(db, config.cloudName);
        if (req.body.action === 'discard-unpublished-ad') {
          const publication = await db.runTransaction(async tx => {
            const submission = await tx.get(db.collection('ad_submissions').doc(submissionId));
            return submission.get('advertiserId') === actor.uid ? eventForAdSubmission(tx, db, submission) : null;
          }, { readOnly: true });
          if (publication) {
            const outcome = await processEvent(db, publication, { now: clock(), config, removeMedia, getReferences,
              ownerDiscard: { submissionId, uid: actor.uid } });
            if (outcome === 'failed') return res.status(503).json({ error: 'AD_LIFECYCLE_UNAVAILABLE' });
            if (!outcome.report) return res.status(409).json({ error: 'AD_DISCARD_UNVERIFIED' });
            return res.status(200).json({ success: true, skipped: outcome.report.skipped.length });
          }
        }
        const result = await sweepRejectedSubmissions(db, { now: clock(), config, removeMedia,
          getReferences, submissionId, advertiserId: actor.uid, rejectedOnly: req.body.action === 'discard-rejected-ad' });
        if (result.failed) return res.status(503).json({ error: 'AD_LIFECYCLE_UNAVAILABLE' });
        if (!result.removed.length) return res.status(409).json({ error: 'AD_DISCARD_UNVERIFIED' });
        return res.status(200).json({ success: true, skipped: result.removed[0].skipped.length });
      }
      const actorProfile = await db.collection('users').doc(actor.uid).get();
      const owner = String(process.env.ADMIN_EMAIL || 'waelvts@gmail.com').toLowerCase();
      if (!(actor.email_verified === true && String(actor.email).toLowerCase() === owner) && actorProfile.get('isAdmin') !== true) {
        return res.status(403).json({ success: false, error: 'ADMIN_REQUIRED' });
      }
      const { action, cursor, reference } = req.body || {};
      if (action === 'audit-reference' && Number.isSafeInteger(reference) && reference > 0) {
        return res.status(200).json(await auditAdReference(db, reference, clock(), getMediaConfig()));
      }
      if (action === 'plan-approved-ad-maintenance' || action === 'apply-approved-ad-maintenance') {
        const ownerVerified = actor.email_verified === true && String(actor.email).toLowerCase() === owner;
        if (!ownerVerified || !allowHistoricalMaintenance()) return res.status(403).json({error:'MAINTENANCE_NOT_AUTHORIZED'});
        const apply = action === 'apply-approved-ad-maintenance';
        const selected = req.body.reference;
        if (apply && (req.body.confirmation !== 'APPLY_APPROVED_AD_MAINTENANCE' || ![1015,1022,3878].includes(selected))) return res.status(400).json({error:'INVALID_MAINTENANCE_ACTION'});
        if (!apply) {
          const rows = await db.runTransaction(async tx => {
            const detached = await Promise.all(detachedMaintenance.map(item=>inspectDetachedMaintenance(tx,db,item,clock())));
            const repair = await inspectAdminPublicationRepair(tx,db,actor,false);
            return [...detached,repair];
          },{readOnly:true});
          return res.status(200).json({readOnly:true,rows});
        }
        if (selected === 3878) {
          const row = await db.runTransaction(tx=>inspectAdminPublicationRepair(tx,db,actor,true));
          return res.status(row.state==='blocked'?409:200).json({row});
        }
        const item = detachedMaintenance.find(row=>row.reference===selected);
        const plan = await db.runTransaction(tx=>inspectDetachedMaintenance(tx,db,item,clock()),{readOnly:true});
        if (plan.state !== 'ready') return res.status(plan.state==='done'?200:409).json({row:plan});
        const submission = await db.collection('ad_submissions').doc(item.id).get();
        const advertiserId = submission.get('advertiserId');
        if (!detachedGuard(submission.data(),item,advertiserId)) return res.status(409).json({error:'REQUEST_IDENTITY_CHANGED'});
        const config = getMediaConfig();
        let references;
        const result = await sweepRejectedSubmissions(db,{now:clock(),config,removeMedia,
          getReferences:()=>references??=loadAssetReferences(db,config.cloudName),submissionId:item.id,advertiserId,
          manualGuard:data=>detachedGuard(data,item,advertiserId)});
        if (result.failed || !result.removed.length) return res.status(409).json({error:'DETACHED_CLEANUP_NOT_CONFIRMED'});
        return res.status(200).json({row:{reference:selected,id:item.id,state:'done',skippedMedia:result.removed[0].skipped.length}});
      }
      if (action === 'scan-all-ads') {
        try { parseScanCursor(cursor); } catch { return res.status(400).json({ error: 'INVALID_SCAN_CURSOR' }); }
        return res.status(200).json(await scanAdLifecyclePage(db, cursor, clock()));
      }
      if (action !== 'inventory' || (cursor && !validEventId(cursor))) return res.status(400).json({ error: 'INVALID_ACTION' });
      return res.status(200).json(await inventoryAds(db, cursor, clock(), getMediaConfig()));
    } catch (error) {
      if (req.body?.action === 'discard-unpublished-ad' && ['AD_PUBLICATION_OR_LINK_UNVERIFIED', 'AD_SUBMISSION_OWNERSHIP_UNVERIFIED',
        'AMBIGUOUS_AD_SUBMISSION', 'AMBIGUOUS_AD_PUBLICATION', 'LINKED_AD_SUBMISSION_MISSING'].includes(error.message)) {
        return res.status(409).json({ error: 'AD_DISCARD_UNVERIFIED' });
      }
      if (error.message === 'UNAUTHENTICATED' || String(error.code).startsWith('auth/')) {
        return res.status(401).json({ success: false, error: 'UNAUTHENTICATED' });
      }
      console.error('Ad lifecycle error:', error.code ?? error.message);
      return res.status(503).json({ success: false, error: 'AD_LIFECYCLE_UNAVAILABLE' });
    }
  };
}

export default createAdCleanupHandler();
