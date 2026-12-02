import { cairoEventStart } from './eventStartTime.js';

const cairoDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit',
});

export const hourMs = 3600000;
export const dayMs = 24 * hourMs;
export const adRenewalDays = 15;
export const adLifecycleVersion = 2;

export function dateMillis(value) {
  if (typeof value?.toMillis === 'function') return value.toMillis();
  if (typeof value?.toDate === 'function') return value.toDate().getTime();
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'string' && value.trim()) return Date.parse(value);
  return typeof value === 'number' ? value : NaN;
}

export function isEventExpired(value, now = Date.now()) {
  const date = dateMillis(value);
  return Number.isFinite(date) && cairoDate.format(date) < cairoDate.format(now);
}

// Read the previous schema without using its archive timestamps or retention.
export const adSubmissionId = event => event?.adSubmissionId ?? event?.archiveSubmissionId;
export const recordedAdExpiry = event => event?.adExpiresAt ?? event?.archiveExpiresAt;
export const isAdPurgeLocked = event => Boolean(event?.adPurgeStarted || event?.archivePurgeStarted);

function publicationDateMillis(value) {
  if (typeof value === 'string') {
    const calendarDay = value.slice(0, 10);
    const midnight = Date.parse(`${calendarDay}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}(?:T.+)?$/.test(value) || !Number.isFinite(midnight)
      || new Date(midnight).toISOString().slice(0, 10) !== calendarDay) return NaN;
  }
  const date = dateMillis(value);
  return date > 0 && date <= 8640000000000000 - adRenewalDays * dayMs ? date : NaN;
}

export function linkedAdSubmission(event, eventId, request, requestId) {
  if (!event || !request || !eventId || !requestId) return false;
  if (request.eventData?.id && request.eventData.id !== eventId) return false;
  const owner = request.advertiserId;
  if (event.creatorId && event.creatorId !== owner) return false;
  const link = adSubmissionId(event);
  if (link) return link === requestId;
  const reference = String(event.eventRef ?? '');
  return Boolean(owner && event.creatorId === owner && /^\d+$/.test(reference) && reference === String(request.eventRef ?? ''));
}

// A verified legacy ad can use its original public event date. An archive date is never an expiry date.
export function legacyEventExpiry(value) {
  const date = publicationDateMillis(value);
  if (!Number.isFinite(date)) return NaN;
  const day = cairoDate.format(date);
  const midnight = Date.parse(`${day}T00:00:00Z`);
  if (!Number.isFinite(midnight)) return NaN;
  const nextDay = new Date(midnight + dayMs).toISOString().slice(0, 10);
  return Date.parse(cairoEventStart(nextDay, '00:00') || cairoEventStart(nextDay, '01:00'));
}

export function verifiedAdExpiry(event, eventId, request, requestId) {
  if (!event || event.isEmpty || (request && !linkedAdSubmission(event, eventId, request, requestId))) return NaN;
  const explicit = recordedAdExpiry(event);
  if (explicit != null && explicit !== '') return publicationDateMillis(explicit);
  if (!request) return NaN;
  if (!['approved', 'archived'].includes(request.status) && !(request.status === 'pending' && request.renewalRequest)) return NaN;
  const fallback = legacyEventExpiry(event.eventDate);
  return dateMillis(request.expiresAt) > fallback ? NaN : fallback;
}

export function isPublishedAdExpired(event, now = Date.now()) {
  if (!event) return false;
  if (isAdPurgeLocked(event)) return true;
  const expiry = publicationDateMillis(recordedAdExpiry(event));
  if (Number.isFinite(expiry)) return expiry <= now;
  return Boolean(event.isArchived || event.isExpiredBy15DaysRule || isEventExpired(event.eventDate, now));
}

export function adRenewalDeadline(expiry) {
  return expiry + adRenewalDays * dayMs;
}

export function getAdLifecycle(expiry, now = Date.now()) {
  if (!Number.isFinite(expiry)) return { phase: 'unknown' };
  const deadline = adRenewalDeadline(expiry);
  return { phase: now < expiry ? 'active' : now < deadline ? 'renewal' : 'purge', deadline };
}

export function canRequestAdRenewal(expiry, timestamp) {
  return getAdLifecycle(expiry, timestamp).phase === 'renewal';
}

// Local-only presentation. Round up so the label never reaches zero before the deadline.
export function formatRenewalCountdown(deadline, now, language) {
  const remaining = deadline - now;
  if (!Number.isFinite(remaining) || remaining <= 0) return '';
  const unit = remaining > dayMs ? 'day' : 'hour';
  return new Intl.NumberFormat(language === 'ar' ? 'ar-EG' : 'en', {
    style: 'unit', unit, unitDisplay: 'long',
  }).format(Math.ceil(remaining / (unit === 'day' ? dayMs : hourMs)));
}
