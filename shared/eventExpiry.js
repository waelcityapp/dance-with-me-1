import { cairoEventStart } from './eventStartTime.js';

const cairoDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit',
});

export const hourMs = 3600000;
export const dayMs = 24 * hourMs;
export const adRenewalDays = 15;
export const adLifecycleVersion = 3;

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

export function isValidMediaUrl(value) {
  const url = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return url.length >= 3 && !url.startsWith('blob:') && !['undefined', 'null', 'none', 'empty'].includes(url);
}

function publicationDateMillis(value) {
  if (typeof value === 'string') {
    const calendarDay = value.slice(0, 10);
    const midnight = Date.parse(`${calendarDay}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}(?:T.+(?:Z|[+-]\d{2}:\d{2}))?$/.test(value) || !Number.isFinite(midnight)
      || new Date(midnight).toISOString().slice(0, 10) !== calendarDay) return NaN;
  }
  const date = dateMillis(value);
  return date > 0 && date <= 8640000000000000 - adRenewalDays * dayMs ? date : NaN;
}

// Publication identity is written only when the actual publication is committed.
export function hasAdPublicationIdentity(request) {
  return request?.eventRef != null || request?.eventData?.id != null || request?.eventData?.eventRef != null
    || request?.eventData?.adSubmissionId != null || request?.eventData?.archiveSubmissionId != null;
}

export function sameAdPublicationIdentity(before, after) {
  const identity = request => [request?.eventRef, request?.eventData?.id, request?.eventData?.eventRef,
    request?.eventData?.adSubmissionId, request?.eventData?.archiveSubmissionId].map(value => value ?? null);
  return identity(before).every((value, index) => value === identity(after)[index]);
}

export function linkedAdSubmission(event, eventId, request, requestId) {
  if (!event || !request || !eventId || !requestId) return false;
  if (request.eventData?.id && request.eventData.id !== eventId) return false;
  const owner = request.advertiserId;
  if (event.creatorId && event.creatorId !== owner) return false;
  const link = adSubmissionId(event);
  if (link) return link === requestId;
  if (request.eventData?.id === eventId) return Boolean(owner && event.creatorId === owner);
  if (!['approved', 'archived'].includes(request.status) && !request.renewalRequest && !request.mediaChangeRequest) return false;
  const reference = String(event.eventRef ?? '');
  return Boolean(owner && event.creatorId === owner && /^\d+$/.test(reference) && reference === String(request.eventRef ?? request.eventData?.eventRef ?? ''));
}

export function findLinkedPublishedAd(events, request, submissions = []) {
  const linked = events.filter(event => !event.isEmpty && linkedAdSubmission(event, event.id, request, request?.id));
  const exact = linked.filter(event => adSubmissionId(event) === request.id || event.id === request.eventData?.id);
  if (exact.length) return exact.length === 1 ? exact[0] : undefined;
  const [legacy] = linked;
  if (linked.length !== 1 || submissions.some(other => other.id !== request.id && linkedAdSubmission(legacy, legacy.id, other, other.id))) return undefined;
  return legacy;
}

// A date-only schedule has day precision in Cairo. A start time is never an end time.
export function legacyEventExpiry(value) {
  const date = publicationDateMillis(value);
  if (!Number.isFinite(date)) return NaN;
  const day = cairoDate.format(date);
  const midnight = Date.parse(`${day}T00:00:00Z`);
  if (!Number.isFinite(midnight)) return NaN;
  const nextDay = new Date(midnight + dayMs).toISOString().slice(0, 10);
  return Date.parse(cairoEventStart(nextDay, '00:00') || cairoEventStart(nextDay, '01:00'));
}

const hasValue = value => value != null && value !== '';
const cairoDay = value => {
  const instant = publicationDateMillis(value);
  return Number.isFinite(instant) ? cairoDate.format(instant) : '';
};

export function recordedEventDate(event) {
  const value = event?.eventDate;
  if (event?.createdSource === 'approved_submission' && !event.eventStartTime && !event.eventEndDate
    && !event.endDate && !event.eventEndTime && typeof value === 'string' && /T(?!00:00:00(?:\.000)?Z$)/.test(value)
    && publicationDateMillis(value) === publicationDateMillis(recordedAdExpiry(event))) return '';
  if (typeof value === 'string') return value;
  const timestamp = publicationDateMillis(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : '';

}

export function scheduledEventEnd(event) {
  const end = event?.eventEndDate || event?.endDate;
  if (hasValue(event?.eventEndTime)) return Date.parse(cairoEventStart(cairoDay(end || recordedEventDate(event)), event.eventEndTime));
  if (hasValue(end)) return typeof end === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(end)
    ? legacyEventExpiry(end) : publicationDateMillis(end);
  return legacyEventExpiry(recordedEventDate(event));
}

// Require a date entered for the end. Legacy ads may still use the start-day fallback for visibility.
export function hasValidSubmissionEnd(event, now = Date.now()) {
  const endDate = event?.eventEndDate;
  if (typeof endDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(endDate) || !Number.isFinite(publicationDateMillis(endDate))) return false;
  const end = scheduledEventEnd(event);
  const startDate = cairoDay(recordedEventDate(event));
  const start = Date.parse(cairoEventStart(startDate, event.eventStartTime || '00:00'));
  return Number.isFinite(end) && end > now
    && (startDate ? Number.isFinite(start) && end > start : !event.eventStartTime);
}

export function adExpiryDetails(event) {
  const publication = recordedAdExpiry(event);
  const publicationEnd = publicationDateMillis(publication);
  const eventEnd = scheduledEventEnd(event);
  const eventDate = recordedEventDate(event);
  const hasSchedule = (hasValue(event?.eventDate) && (Boolean(eventDate) || typeof event.eventDate !== 'string')) || hasValue(event?.eventEndDate) || hasValue(event?.endDate) || hasValue(event?.eventEndTime);
  const eventStart = Date.parse(cairoEventStart(cairoDay(eventDate), event?.eventStartTime));
  const issue = hasValue(publication) && !Number.isFinite(publicationEnd) ? 'INVALID_PUBLICATION_EXPIRY'
    : hasSchedule && !Number.isFinite(eventEnd) ? 'INVALID_EVENT_END'
    : !hasSchedule && ['party', 'course', 'trip', 'exhibition'].includes(event?.category) ? 'EVENT_END_MISSING'
    : eventEnd <= eventStart ? 'EVENT_END_PRECEDES_START' : undefined;
  const cutoff = Math.min(publicationEnd || Infinity, eventEnd || Infinity);
  return { publicationEnd, eventEnd, expiresAt: !issue && Number.isFinite(cutoff) ? cutoff : NaN,
    issue: issue || (Number.isFinite(cutoff) ? undefined : 'EXPIRY_MISSING') };
}

export function verifiedAdExpiry(event, eventId, request, requestId) {
  if (!event || event.isEmpty || (request && !linkedAdSubmission(event, eventId, request, requestId))) return NaN;
  return adExpiryDetails(event).expiresAt;
}

export function isPublishedAd(event) {
  if (!event || event.isEmpty || ['isPublished', 'published', 'approved'].some(key => event[key] === false)) return false;
  return ['status', 'approvalStatus', 'moderationStatus', 'publishStatus'].every(key =>
    !event[key] || ['approved', 'published', 'live', 'active', 'archived'].includes(String(event[key]).toLowerCase()));
}

export function getPublishedAdState(event, now = Date.now()) {
  const lifecycle = getAdLifecycle(verifiedAdExpiry(event), now);
  if (!isPublishedAd(event)) return 'unpublished';
  if (isAdPurgeLocked(event) || lifecycle.phase === 'renewal' || lifecycle.phase === 'purge') return 'expired';
  if (event.advertiserPausedAt || event.isPaused || event.paused || event.isArchived || event.archived || event.status === 'archived' || event.isExpiredBy15DaysRule) return 'paused';
  if (lifecycle.phase === 'unknown') return 'unknown';
  if (![event.mediaUrl, event.thumbnailUrl].some(isValidMediaUrl)) return 'unpublished';
  return 'active';
}

export function getAdSubmissionState(submission, event, now = Date.now()) {
  const state = getPublishedAdState(event, now);
  if (event && state !== 'unpublished') return state;
  if (submission.status === 'rejected') return 'rejected';
  if (submission.status === 'pending' && !submission.renewalRequest && !submission.eventData?.id && !submission.eventRef) return 'pending';
  return 'unpublished';
}

export function advertiserAdAction(submission, event, now = Date.now()) {
  const state = getPublishedAdState(event, now);
  if (state === 'active') return 'pause';
  if (state === 'paused' && event.advertiserPausedAt
    && getPublishedAdState({ ...event, advertiserPausedAt: null }, now) === 'active') return 'resume';
  if (state === 'expired' || state === 'unpublished') {
    if (!submission.renewalRequest && !submission.mediaChangeRequest && !event?.renewalRequestId) return 'discard';
  }
  return null;
}

export function isPublishedAdExpired(event, now = Date.now()) {
  return getPublishedAdState(event, now) === 'expired';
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
