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
