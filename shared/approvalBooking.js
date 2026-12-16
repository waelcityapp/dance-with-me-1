import { scheduledEventEnd } from './eventExpiry.js';
import { offerDeadline } from './offerExpiry.js';
// Zero means name-only. Missing prices retain legacy behavior.
export function approvalBooking(mode = 'off', amount = '') {
  if (mode === 'off') return { showBookingButton: false };
  if (mode === 'name_only') return { showBookingButton: true, adminBookingPrice: 0 };
  const digits = String(amount).trim().replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 1632)).replace('٫', '.');
  if (mode !== 'priced' || !/^\d{1,9}(\.\d{1,2})?$/.test(digits) || Number(digits) <= 0) return null;
  return { showBookingButton: true, adminBookingPrice: Number(digits) };
}

export function byName(event) {
  return event.adminBookingPrice != null ? event.adminBookingPrice === 0
    : !event.priceAr?.trim() && !event.priceEn?.trim();
}

export function ticketOffer(amount, discount = '', optional = false, schedule) {
  const prices = parseOffer(amount, discount, optional);
  if (!prices || !schedule) return prices;
  const offerDate = prices.bookingOriginalPrice ? schedule.offerDate || '' : '';
  const offerTime = prices.bookingOriginalPrice ? schedule.offerTime || '' : '';
  const offerEndsAt = offerDeadline(offerDate, offerTime);
  if (!Number.isFinite(offerEndsAt)) return null;
  return { ...prices, offerDate, offerTime, offerEndsAt };
}

function parseOffer(amount, discount, optional) {
  if (optional && !amount.trim() && !discount.trim()) return {};
  if (optional && ['0', '٠'].includes(amount.trim()) && !discount.trim())
    return { adminBookingPrice: 0, bookingOriginalPrice: 0 };
  const original = approvalBooking('priced', amount)?.adminBookingPrice;
  if (!original) return null;
  if (!discount.trim()) return { adminBookingPrice: original, bookingOriginalPrice: 0 };
  const sale = approvalBooking('priced', discount)?.adminBookingPrice;
  if (!sale || sale >= original) return null;
  return { adminBookingPrice: sale, bookingOriginalPrice: original };
}

// Validate the same Cairo deadline in the form and again against the event being saved.
export function offerIssue(prices, event, noteAr = '', noteEn = '') {
  if (!prices) return 'INVALID_BOOKING_PRICE';
  if (prices.bookingOriginalPrice) {
    const deadline = offerDeadline(prices.offerDate, prices.offerTime);
    if (!Number.isFinite(deadline)) return 'INVALID_OFFER_DATE';
    if (deadline && deadline > scheduledEventEnd(event)) return 'OFFER_AFTER_EVENT';
  }
  if ([noteAr, noteEn].some(hasManualDeadline)) return 'MANUAL_OFFER_DEADLINE';
  return '';
}

export function hasManualDeadline(note) {
  return /(?:[آا]خر\s+موعد.{0,50}خصم|(?:انتهاء|نهاية)\s+(?:الخصم|العرض)|(?:الخصم|العرض)\s+(?:(?:متاح|ساري|صالح)\s+)?(?:حتى|لغاية|ينتهي)|deadline.{0,50}(?:discount|offer)|(?:discount|offer)\s+(?:(?:is|valid|available)\s+)*(?:until|ends?|expires?|deadline))/iu.test(note || '');
}

// Numeric booking prices supersede the two free-text price fields.
// Leave ads without a numeric booking price on their existing fallback path.
export function bookingPatch(event) {
  if (!event?.showBookingButton || event.adminBookingPrice == null) return {};
  const issue = offerIssue(event, event, event.bookingSubtextAr, event.bookingSubtextEn);
  if (issue) throw new Error(issue);
  const offerDate = event.bookingOriginalPrice ? event.offerDate || '' : '';
  const offerTime = offerDate ? event.offerTime || '' : '';
  return {
    ...(event.adminBookingPrice > 0 ? { priceAr: '', priceEn: '' } : {}),
    offerDate, offerTime, offerEndsAt: offerDeadline(offerDate, offerTime),
  };
}
