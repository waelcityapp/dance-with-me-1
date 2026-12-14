export const maxBookingQuantity = 50;

export function bookingQuantity(value) {
  return Math.max(1, Math.min(maxBookingQuantity, Math.trunc(Number(value)) || 1));
}
