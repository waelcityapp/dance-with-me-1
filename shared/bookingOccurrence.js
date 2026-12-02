export const bookingOccurrenceId = record => record?.bookingOccurrenceId || '';

export function isBookingForOccurrence(booking, event) {
  return Boolean(booking && event && bookingOccurrenceId(booking) === bookingOccurrenceId(event));
}

export function isCurrentEventBooking(booking, event) {
  return booking?.eventId === event?.id && isBookingForOccurrence(booking, event);
}
