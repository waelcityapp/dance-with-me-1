import { cairoEventStart } from './eventStartTime.js';

const cairoDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Cairo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function isEventExpired(value, now = Date.now()) {
  if (!value) return false;
  const date = new Date(typeof value.toDate === 'function' ? value.toDate() : value);
  if (Number.isNaN(date.getTime())) return false;
  return cairoDate.format(date) < cairoDate.format(now);
}

export function isAdExpired(ad, event, now = Date.now()) {
  if (ad.status === 'archived') return true;
  if (ad.status !== 'approved') return false;
  return dateMillis(ad.expiresAt) <= now || isPublishedAdExpired(event, now);
}

export const dayMs = 86400000;
export const archiveRetentionDays = 30;

export function dateMillis(value) {
  if (typeof value?.toMillis === 'function') return value.toMillis();
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'string' && value.trim()) return Date.parse(value);
  return typeof value === 'number' ? value : NaN;
}

export function isPublishedAdExpired(event, now = Date.now()) {
  return Boolean(event && (event.isArchived || event.archivePurgeStarted
    || dateMillis(event.archiveExpiresAt) <= now
    || event.isExpiredBy15DaysRule || isEventExpired(event.eventDate, now)));
}

// Date-only legacy events use the next Cairo day boundary, matching their public expiry.
export function legacyEventExpiry(value) {
  const date = dateMillis(value);
  if (!Number.isFinite(date)) return NaN;
  const day = cairoDate.format(date);
  const midnight = Date.parse(`${day}T00:00:00Z`);
  if (!Number.isFinite(midnight)) return NaN;
  const nextDay = new Date(midnight + dayMs).toISOString().slice(0, 10);
  return Date.parse(cairoEventStart(nextDay, '00:00') || cairoEventStart(nextDay, '01:00'));
}

// Lifecycle phase is determined by trusted event dates, never by a submitted ad's claimed expiry.
export function getAdLifecycle(event, graceDays, now = Date.now()) {
  if (!event || event.isEmpty) return { phase: 'unknown' };
  const expiresAt = dateMillis(event.archiveExpiresAt);
  const archiveDate = dateMillis(event.archivedAt);
  const archived = event.isArchived === true && Number.isFinite(archiveDate);
  if (expiresAt > now) return { phase: 'active', dueAt: expiresAt };
  if (archived && archiveDate > now) return { phase: 'unknown' };
  const dueToArchive = archived ? archiveDate : expiresAt + graceDays * dayMs;
  if (!Number.isFinite(dueToArchive)) return { phase: 'unknown' };
  if (!archived) return { phase: now < dueToArchive ? 'renewal' : 'archive', dueAt: dueToArchive };
  const purgeAt = dueToArchive + archiveRetentionDays * dayMs;
  return { phase: now < purgeAt ? 'archived' : 'purge', dueAt: purgeAt };
}
