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
  const offerTime = offerDate ? schedule.offerTime || '' : '';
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
