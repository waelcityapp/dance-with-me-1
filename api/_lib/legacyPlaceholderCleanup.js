// Temporary, explicitly requested maintenance of the old deletion placeholders.
const refNumber = value => /^\d+$/.test(String(value)) && Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : 0;
const oldFields = ['titleAr', 'titleEn', 'descriptionAr', 'descriptionEn', 'mediaUrl', 'thumbnailUrl', 'receiptImage', 'receiptUrl', 'previousMediaUrl'];
const hasValue = value => value != null && value !== '' && (!Array.isArray(value) || value.length > 0);

// Exact owner-approved batch from the verified December 2 plan. Temporary.
export const approvedLegacyBatch = [["ev-1783687999882",1003,null,0,1],["ev-1783688174793",1004,null,0,0],["ev-1784012511035",1008,null,0,1],["ev-1784376810971",1009,null,0,0],["ev-1784761583496",1012,null,0,1],["ev-1785673506880",1015,"sub_1785669741309",0,1],["ev-1786810049330",1018,null,0,0],["ev-1788139174833",1019,null,1,0],["ev-1788167747656",1020,null,1,0],["ev-1788176767193",1021,null,1,0],["ev-1788176994974",1022,"sub_1788176872121",1,0],["ev-adm-1785430485178",1014,null,0,2]];
export function matchesApprovedLegacyIds(ids) {
  return Array.isArray(ids) && ids.length === approvedLegacyBatch.length &&
    new Set(ids).size === ids.length && approvedLegacyBatch.every(([id]) => ids.includes(id));
}
function matchesApprovedLegacyPlan(result) {
  return result.referenceFloor >= 3881 && result.notifications === 4 && result.profiles === 4 &&
    matchesApprovedLegacyIds(result.planned.map(item => item.id)) &&
    approvedLegacyBatch.every(([id,reference,retainedSubmissionId,notifications,profiles]) => {
      const item = result.planned.find(row => row.id === id);
      return item && item.reference === reference && item.retainedSubmissionId === retainedSubmissionId &&
        item.notifications === notifications && item.profiles === profiles;
    });
}

export async function legacyPlaceholderCleanup(db, ids, { apply = false, requireApprovedPlan = false } = {}) {
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 20 || new Set(ids).size !== ids.length ||
      ids.some(id => typeof id !== 'string' || !/^ev-(?:adm-)?\d+$/.test(id))) throw new Error('INVALID_LEGACY_SELECTION');
  return db.runTransaction(async tx => {
    const events = db.collection('events'), submissions = db.collection('ad_submissions');
    const sequence = db.collection('event_reference_state');
    const query = (name, field, value, op = '==') => tx.get(db.collection(name).where(field, op, value));
    const [selected, allEvents, reservations] = await Promise.all([
      tx.getAll(...ids.map(id => events.doc(id))),
      tx.get(events.select('eventRef')), tx.get(sequence.select('eventRef', 'lastReference')),
    ]);
    const maximum = Math.max(1000, ...allEvents.docs.map(d => refNumber(d.get('eventRef'))),
      ...reservations.docs.map(d => Math.max(refNumber(d.get('lastReference')), refNumber(d.get('eventRef')))));
    const planned = [], blocked = [], noticeDocs = new Map(), profiles = new Map();
    for (const doc of selected) {
      const event = doc.data() || {}, id = doc.id, reference = refNumber(event.eventRef);
      const hold = reason => blocked.push({ id, reference: reference || null, reason });
      if (!doc.exists || event.isEmpty !== true || !reference || oldFields.some(key => hasValue(event[key])) ||
          hasValue(event.retiredMediaUrls) || hasValue(event.retiredReceiptUrls) || hasValue(event.adSubmissionId) ||
          hasValue(event.archiveSubmissionId) || hasValue(event.renewalRequestId) || event.adPurgeStarted ||
          event.adMediaPolicyVersion != null || event.lifecycleVersion != null) { hold('NOT_VERIFIED_LEGACY_PLACEHOLDER'); continue; }
      const refs = [reference, String(reference)];
      const report = db.collection('ad_reports').doc(id);
      const [sameRef, direct, outer, nested, bookings, tickets, changes, changeTarget, limits, rules, refRules,
        reportRoot, days, notices, targeted, likes, booked, directSub] = await Promise.all([
        tx.get(events.where('eventRef', 'in', refs)), tx.get(submissions.where('eventData.id', '==', id)),
        tx.get(submissions.where('eventRef', 'in', refs)), tx.get(submissions.where('eventData.eventRef', 'in', refs)),
        query('bookings','eventId',id), query('booking_ticket_scopes','eventId',id),
        query('ad_change_requests','eventId',id), query('ad_change_requests','targetId',id),
        query('ad_change_rate_limits','targetId',id), query('marketer_rules','targetId',id), query('marketer_rules','targetReference',refs,'in'),
        tx.get(report), tx.get(report.collection('days').limit(1)),
        query('notifications','relatedEventId',id), query('notifications','targetEventId',id),
        query('users','likedEventIds',id,'array-contains'), query('users','bookedEventIds',id,'array-contains'),
        tx.get(submissions.doc(id)),
      ]);
      if (sameRef.docs.length !== 1 || sameRef.docs[0].id !== id) { hold('DUPLICATE_REFERENCE'); continue; }
      if (directSub.exists || !direct.empty) { hold('DIRECT_SUBMISSION_LINK'); continue; }
      if (!bookings.empty || !tickets.empty || !changes.empty || !changeTarget.empty || !limits.empty || !rules.empty ||
          !refRules.empty || reportRoot.exists || !days.empty) { hold('PROTECTED_DEPENDENCIES'); continue; }
      const claims = [...new Map([...outer.docs, ...nested.docs].map(d => [d.id,d])).values()];
      if (claims.length > 1) { hold('COMPETING_SUBMISSIONS'); continue; }
      let retainedSubmissionId = null;
      if (claims.length === 1) {
        const sub = claims[0], data = sub.data(), recorded = data.eventData?.id;
        if (!event.creatorId || data.advertiserId !== event.creatorId || !['approved','archived'].includes(data.status) ||
            refNumber(data.eventRef) !== reference || (data.eventData?.eventRef != null && refNumber(data.eventData.eventRef) !== reference) ||
            typeof recorded !== 'string' || !/^[A-Za-z0-9_-]{1,150}$/.test(recorded) || recorded === id ||
            data.renewalRequest || data.mediaChangeRequest || data.rejectionPurgeStarted) { hold('SUBMISSION_OWNERSHIP_UNVERIFIED'); continue; }
        const [recordedEvent, canonical, archive, otherClaims] = await Promise.all([
          tx.get(events.doc(recorded)), tx.get(events.where('adSubmissionId','==',sub.id)),
          tx.get(events.where('archiveSubmissionId','==',sub.id)), tx.get(submissions.where('eventData.id','==',recorded)),
        ]);
        if (recordedEvent.exists || !canonical.empty || !archive.empty || otherClaims.docs.some(d => d.id !== sub.id)) { hold('OTHER_PUBLICATION_EXISTS'); continue; }
        retainedSubmissionId = sub.id;
      }
      const linkedNotices = [...new Map([...notices.docs,...targeted.docs].map(d => [d.ref.path,d])).values()];
      if (linkedNotices.some(n => ['relatedEventId','targetEventId'].some(key => hasValue(n.get(key)) && n.get(key) !== id))) { hold('NOTIFICATION_LINK_CONFLICT'); continue; }
      // Parent deletion does not remove subcollections; refuse unknown nested data.
      if (typeof doc.ref.listCollections !== 'function' || (await doc.ref.listCollections()).length || (await report.listCollections()).length) { hold('NESTED_RECORDS_REQUIRE_REVIEW'); continue; }
      const linkedProfiles = [...new Map([...likes.docs,...booked.docs].map(d => [d.ref.path,d])).values()];
      for (const profile of linkedProfiles) {
        if (!profiles.has(profile.ref.path)) profiles.set(profile.ref.path,{doc:profile, ids:new Set()});
        profiles.get(profile.ref.path).ids.add(id);
      }
      for (const notice of linkedNotices) noticeDocs.set(notice.ref.path,notice);
      planned.push({ id, reference, retainedSubmissionId, notifications: linkedNotices.length, profiles: linkedProfiles.length });
    }
    const result = { readOnly: !apply, planned, blocked, referenceFloor: maximum, notifications: noticeDocs.size, profiles: profiles.size };
    // One atomic batch: never partially delete a selection that has a blocker.
    if (!apply || blocked.length) return { ...result, applied: false };
    if (requireApprovedPlan && !matchesApprovedLegacyPlan(result)) return { ...result, applied: false, error: 'APPROVED_PLAN_CHANGED' };
    if (planned.length + noticeDocs.size + profiles.size + 1 > 400) return { ...result, applied:false, error:'WRITE_LIMIT' };
    tx.set(sequence.doc('counter'), { lastReference: maximum }, { merge:true });
    for (const notice of noticeDocs.values()) tx.delete(notice.ref);
    for (const {doc, ids: removed} of profiles.values()) {
      const patch = {};
      for (const key of ['likedEventIds','bookedEventIds']) {
        const values = doc.get(key);
        if (Array.isArray(values) && values.some(value => removed.has(value))) patch[key] = values.filter(value => !removed.has(value));
      }
      if (Object.keys(patch).length) tx.update(doc.ref,patch);
    }
    for (const item of planned) tx.delete(events.doc(item.id));
    return { ...result, applied: true };
  });
}
