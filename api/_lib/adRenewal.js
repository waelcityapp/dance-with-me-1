import {
  adLifecycleVersion, adRenewalDeadline, canRequestAdRenewal, dateMillis, isAdPurgeLocked, linkedAdSubmission,
} from '../../shared/eventExpiry.js';

export const isRenewalRequest = type => ['renew', 'republish', 'reactivate'].includes(type);

export function validPendingRenewal(request, eventId, submission, expiry) {
  if (!request || !submission || !isRenewalRequest(request.requestType) || request.status !== 'pending') return false;
  return request.targetId === submission.id && request.advertiserId === submission.get('advertiserId')
    && (!request.eventId || request.eventId === eventId)
    && ((request.lifecycleVersion !== 3 && request.lifecycleVersion !== adLifecycleVersion) || dateMillis(request.renewalDeadline) === adRenewalDeadline(expiry))
    && canRequestAdRenewal(expiry, dateMillis(request.submittedAt));
}

export async function pendingAdRenewal(tx, db, eventSnapshot, submission, expiry) {
  if (!submission) return null;
  const event = eventSnapshot.data();
  if (!event || isAdPurgeLocked(event)) return null;
  const requests = db.collection('ad_change_requests');
  if (event.renewalRequestId) {
    const pending = await tx.get(requests.doc(event.renewalRequestId));
    return validPendingRenewal(pending.data(), eventSnapshot.id, submission, expiry)
      ? { ref: pending.ref, data: pending.data() } : null;
  }
  if (event.lifecycleVersion === adLifecycleVersion) return null;

  // Only the legacy pass needs this query; new requests are referenced directly from the published ad.
  const historic = await tx.get(requests.where('targetId', '==', submission.id));
  const previous = historic.docs
    .filter(doc => validPendingRenewal(doc.data(), eventSnapshot.id, submission, expiry))
    .sort((a, b) => dateMillis(a.get('submittedAt')) - dateMillis(b.get('submittedAt')))[0];
  if (previous) return { ref: previous.ref, data: previous.data() };

  // The old client wrote its own timestamp. Use Firestore's commit time as independent evidence.
  const committed = dateMillis(submission.updateTime);
  if (submission.get('status') !== 'pending' || submission.get('renewalRequest') !== true
    || !canRequestAdRenewal(expiry, committed)
    || !canRequestAdRenewal(expiry, dateMillis(submission.get('submittedAt')))) return null;
  const ref = requests.doc();
  return { ref, imported: true, data: {
    id: ref.id, targetId: submission.id, eventId: eventSnapshot.id, advertiserId: submission.get('advertiserId'),
    requestType: 'renew', status: 'pending', submittedAt: new Date(committed).toISOString(),
    renewalDeadline: new Date(adRenewalDeadline(expiry)).toISOString(), legacySubmission: true, proposedData: {},
  } };
}

export async function eventForAdSubmission(tx, db, submission) {
  const request = submission.data();
  if (!request) return null;
  const events = db.collection('events');
  const id = request.eventData?.id || submission.id;
  if (typeof id !== 'string' || id.includes('/') || id.includes('\\')) return null;
  const direct = await tx.get(events.doc(id));
  if (direct.exists) return linkedAdSubmission(direct.data(), direct.id, request, submission.id) ? direct : null;
  if (!request.eventData?.id) {
    const [current, legacy] = await Promise.all([
      tx.get(events.where('adSubmissionId', '==', submission.id).limit(2)),
      tx.get(events.where('archiveSubmissionId', '==', submission.id).limit(2)),
    ]);
    const exact = [...new Map([...current.docs, ...legacy.docs].map(doc => [doc.id, doc])).values()]
      .filter(doc => linkedAdSubmission(doc.data(), doc.id, request, submission.id));
    if (exact.length) return exact.length === 1 ? exact[0] : null;
  }
  if (request.eventData?.id || !/^\d+$/.test(String(request.eventRef ?? ''))) return null;
  const refs = [String(request.eventRef), Number(request.eventRef)];
  const [matches, otherRequests] = await Promise.all([
    tx.get(events.where('eventRef', 'in', refs)), tx.get(db.collection('ad_submissions').where('eventRef', 'in', refs)),
  ]);
  const linked = matches.docs.filter(doc => linkedAdSubmission(doc.data(), doc.id, request, submission.id));
  const [event] = linked;
  if (linked.length !== 1 || otherRequests.docs.some(doc => doc.id !== submission.id && linkedAdSubmission(event.data(), event.id, doc.data(), doc.id))) return null;
  return event;
}
