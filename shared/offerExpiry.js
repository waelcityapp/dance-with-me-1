import { cairoEventStart } from './eventStartTime.js';

export function offerDeadline(date, time = '') {
  if (!date) return time ? NaN : 0;
  if (time) return Date.parse(cairoEventStart(date, time));
  const day = Date.parse(date + 'T00:00:00Z');
  if (!Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== date) return NaN;
  const tomorrow = new Date(day + 86400000).toISOString().slice(0, 10);
  // Egypt skips local midnight on the first day of summer time.
  return Date.parse(cairoEventStart(tomorrow, '00:00') || cairoEventStart(tomorrow, '01:00'));
}

export function offerExpired(event, now = Date.now()) {
  return !!(event?.bookingOriginalPrice && event?.offerEndsAt && now >= event.offerEndsAt);
}

export function currentTicketPrice(event, now = Date.now()) {
  return offerExpired(event, now) ? event.bookingOriginalPrice : event?.adminBookingPrice;
}
