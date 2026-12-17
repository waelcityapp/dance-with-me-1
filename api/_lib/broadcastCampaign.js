import { createHash } from 'node:crypto';
import { adLocales, resolveEventLanguage } from '../../shared/adLanguage.js';
import { eventAlertId, generalAlertId } from '../../shared/publicNotifications.js';

const hash = text => createHash('sha256').update(text).digest('hex');
const keyPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const recentWindow = 15 * 60000;
const types = ['system', 'new_party', 'course_alert', 'trip', 'expiry_warning'];
const clean = value => typeof value === 'string' ? value.trim() : '';
const view = ({ fingerprint, ...safe }) => safe;

// Only the server can access the journal. No subscription endpoints or member data.
export async function campaign(db, input, { preview, enabled, count, deliver }) {
  const suffix = preview ? '_preview' : '';
  const logs = db.collection('push_campaigns' + suffix);
  const { action, eventId, id } = input;
  if (action === 'history') {
    let query = logs.orderBy('created', 'desc');
    if (Number.isSafeInteger(input.before)) query = query.startAfter(input.before);
    const page = await query.limit(25).get();
    return { preview, items: page.docs.map(doc => view(doc.data())) };
  }
  if (eventId !== undefined && (typeof eventId !== 'string' || !eventId || eventId.length > 150 || /[\/\\]/.test(eventId))) return { error: 'INVALID_EVENT' };
  const guard = db.collection('push_campaign_guards' + suffix).doc(hash(eventId ? 'ad:' + eventId : 'general'));
  if (action === 'inspect') {
    const [last, active] = await Promise.all([guard.get(), count()]);
    return { preview, active, enabled, last: last.data() || null };
  }
  if (typeof id !== 'string' || !keyPattern.test(id)) return { error: 'BAD_KEY' };
  const log = logs.doc(id);
  if (action === 'status') {
    const found = await log.get();
    return found.exists ? { record: view(found.data()) } : { error: 'NOT_FOUND' };
  }
  if (action !== 'send' || typeof input.mobile !== 'boolean' || (eventId && !input.mobile)) return { error: 'INVALID_REQUEST' };
  const type = eventId ? 'new_party' : input.type;
  if (!types.includes(type)) return { error: 'INVALID_TYPE' };
  const { mobile } = input;
  const fields = Object.fromEntries(['titleAr','titleEn','bodyAr','bodyEn'].map(k => [k, clean(input[k])]));
  const fingerprint = hash(JSON.stringify([eventId, input.edition, type, mobile, fields]));
  const created = Date.now();
  const tag = eventId ? eventAlertId() : generalAlertId();
  // The transaction may be replayed by Firestore. Never send push inside it.
  const claim = await db.runTransaction(async tx => {
    const existing = await tx.get(log);
    if (existing.exists) return existing.get('fingerprint') === fingerprint
      ? { record: view(existing.data()) } : { error: 'KEY_CONFLICT' };
    if (mobile && !enabled) return { error: 'PUSH_DISABLED' };
    const last = (await tx.get(guard)).data();
    if (last && created - last.created < recentWindow) {
      if (last.state === 'sending') return { error: 'BUSY', last };
      if (input.confirmPrevious !== last.id) return { error: 'RECENT', last };
    }
    const event = eventId && (await tx.get(db.collection('events').doc(eventId))).data();
    if (eventId && (!event || (preview ? event.previewEdition || event.edition : event.edition) !== input.edition))
      return { error: 'AD_CHANGED' };
    const languages = event ? adLocales(event) : ['ar','en'];
    const { titleAr, titleEn, bodyAr, bodyEn } = fields;
    for (const key of Object.keys(fields)) {
      if (!languages.includes(key.slice(-2).toLowerCase())) {
        if (fields[key]) return { error: 'AD_CHANGED' };
      } else if (!fields[key] || fields[key].length > 240) return { error: 'INVALID_TEXT' };
    }
    const notice = {
      id: tag, publicAnnouncement: true, type, titleAr, titleEn, messageAr: bodyAr, messageEn: bodyEn,
      date: new Date(created).toISOString(), read: false, managedPush: true,
      ...(event ? { targetEventId: eventId, contentLangMode: resolveEventLanguage(event).mode || 'both' } : {}),
    };
    const state = mobile ? 'sending' : 'complete';
    const record = {
      id, created, state, mobile, preview, eventId: eventId || null, eventRef: event?.eventRef ?? null,
      titleAr, titleEn, tag, result: null,
    };
    tx.create(log, { ...record, fingerprint });
    tx.set(guard, { id, created, state });
    // Preview shares the production Firestore project. Never insert into the public feed there.
    if (!preview) tx.create(db.collection('notifications').doc(tag), notice);
    return { record, dispatch: mobile, event: event || null };
  });
  if (!claim.dispatch) return { record: claim.record, error: claim.error, last: claim.last };
  let result = null;
  try {
    result = await deliver({ ...fields, tag, eventId,
      image: claim.event?.mediaType === 'video' ? claim.event.thumbnailUrl : claim.event?.mediaUrl }, claim.event);
  } catch {
    // A provider may already have accepted part of the batch. Do not replay it.
  }
  const state = result ? 'complete' : 'unknown';
  await db.runTransaction(async tx => {
    const last = await tx.get(guard);
    tx.update(log, { state, result });
    if (last.get('id') === id) tx.update(guard, { state });
  });
  return { record: { ...claim.record, state, result } };
}
