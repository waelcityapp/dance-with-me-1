import { bookingLanguage } from '../../../shared/bookingLanguage.js';
import { specialCode } from '../../../shared/bookingSpecialCode.js';
import { bookingQuantity } from '../../../shared/bookingQuantity.js';
import { currentTicketPrice, offerExpired } from '../../../shared/offerExpiry.js';
import { notifyAdmins } from './admin-alerts.js';
import { adSubmissionId, getPublishedAdState, isAdPurgeLocked, linkedAdSubmission } from '../../../shared/eventExpiry.js';
import { bookingOccurrenceId, isBookingForOccurrence } from '../../../shared/bookingOccurrence.js';
import { getAdminDb, verifyRequestUser, admin } from '../firebaseAdmin.js';
import { calculateConversion } from '../marketingMath.js';
import { findActiveMarketerByCode, resolveBookingRule } from '../marketingRules.js';

const OWNER_EMAIL = String(process.env.ADMIN_EMAIL || 'waelvts@gmail.com').trim().toLowerCase();

function reply(res, status, body) { return res.status(status).json(body); }
function cleanId(value, field) {
  const result = String(value || '').trim();
  if (!result || result.length > 140 || result.includes('/')) throw new Error(`INVALID_${field}`);
  return result;
}
function text(value, max = 300) { return String(value || '').trim().slice(0, max); }
function eventUnitPrice(event) {
  const candidates = [currentTicketPrice(event), event?.ticketPrice, event?.price, event?.priceAr, event?.priceEn];
  for (const candidate of candidates) {
    if (typeof candidate === 'number' && Number.isFinite(candidate) && candidate >= 0) return candidate;
    const normalized = String(candidate || '').replace(/,/g, '');
    const match = normalized.match(/\d+(?:\.\d+)?/);
    if (match) return Number(match[0]);
  }
  return 0;
}
function noMarketingQuote(amount) {
  return { originalAmount: amount, customerDiscount: 0, customerFinalAmount: amount, marketerReward: 0 };
}

export async function settleCommission(tx, firestore, booking, nextStatus) {
  const ledgerId = String(booking.commissionLedgerId || '').trim();
  const marketerId = String(booking.marketerId || '').trim();
  const amount = Number(booking.marketerCommissionAmount || 0);
  if (!Number.isFinite(amount) || amount < 0) throw new Error('INVALID_COMMISSION_AMOUNT');
  if (amount === 0) return 'none';
  if (!ledgerId || !marketerId) throw new Error('COMMISSION_LEDGER_MISSING');

  const ledgerRef = firestore.collection('marketer_ledger').doc(ledgerId);
  const ledgerSnap = await tx.get(ledgerRef);
  if (!ledgerSnap.exists) throw new Error('COMMISSION_LEDGER_MISSING');
  const currentStatus = ledgerSnap.data()?.status;
  if (currentStatus === nextStatus) return currentStatus;
  if (currentStatus === 'reversed') {
    if (nextStatus === 'available') throw new Error('COMMISSION_ALREADY_REVERSED');
    return 'reversed';
  }
  if (currentStatus !== 'pending' && currentStatus !== 'available') throw new Error('INVALID_COMMISSION_STATUS');

  const userRef = firestore.collection('users').doc(marketerId);
  if (nextStatus === 'available' && currentStatus === 'pending') {
    tx.update(ledgerRef, { status: 'available', approvedAt: new Date().toISOString() });
    tx.set(userRef, {
      marketerWalletPending: admin.firestore.FieldValue.increment(-amount),
      marketerWalletAvailable: admin.firestore.FieldValue.increment(amount),
    }, { merge: true });
  } else if (nextStatus === 'reversed') {
    tx.update(ledgerRef, { status: 'reversed', reversedAt: new Date().toISOString(), reversalReason: booking.status });
    tx.set(userRef, {
      [currentStatus === 'available' ? 'marketerWalletAvailable' : 'marketerWalletPending']:
        admin.firestore.FieldValue.increment(-amount),
    }, { merge: true });
  }
  return nextStatus === 'available' ? 'available' : 'reversed';
}

export default function handler(req, res) {
  return handleBooking(req, res, verifyRequestUser, getAdminDb);
}

export async function handleBooking(req, res, verify, database) {
  if (req.method !== 'POST') return reply(res, 405, { error: 'METHOD_NOT_ALLOWED' });
  try {
    const actor = await verify(req);
    const firestore = database();
    const actorEmail = String(actor.email || '').trim().toLowerCase();
    const actorProfile = await firestore.collection('users').doc(actor.uid).get();
    if (actorProfile.data()?.isSuspended) return reply(res, 403, { error: 'FORBIDDEN' });
    const isAdmin = (actorEmail === OWNER_EMAIL && actor.email_verified === true)
      || actorProfile.data()?.isAdmin === true;
    const action = String(req.body?.action || 'save');
    const incoming = req.body?.booking || {};
    const bookingId = cleanId(req.body?.bookingId || incoming.id, 'BOOKING_ID');
    const bookingRef = firestore.collection('bookings').doc(bookingId);
    const ticketScope = firestore.collection('booking_ticket_scopes').doc(bookingId);

    if (action === 'check-in') {
      const eventId = cleanId(req.body?.eventId, 'EVENT_ID');
      const eventRef = firestore.collection('events').doc(eventId);
      const expectedOccurrence = text(req.body?.bookingOccurrenceId, 140);
      const scanner = req.body?.mode === 'scanner';
      const result = await firestore.runTransaction(async tx => {
        const [ticket, event] = await tx.getAll(bookingRef, eventRef);
        if (!ticket.exists || !event.exists) throw new Error('BOOKING_NOT_FOUND');
        const booking = ticket.data();
        const published = event.data();
        if (!isAdmin && booking.userId !== actor.uid) throw new Error('FORBIDDEN');
        if (booking.eventId !== eventId && booking.eventId !== adSubmissionId(published)) throw new Error('TICKET_OTHER_OCCURRENCE');
        if (isAdPurgeLocked(published) || expectedOccurrence !== bookingOccurrenceId(published)
          || !isBookingForOccurrence(booking, published)) throw new Error('TICKET_OTHER_OCCURRENCE');
        if (expectedOccurrence) {
          const binding = (await tx.get(ticketScope)).data();
          if (binding?.eventId !== eventId || binding.userId !== booking.userId
            || binding.bookingOccurrenceId !== expectedOccurrence) throw new Error('TICKET_OTHER_OCCURRENCE');
        }
        let staff;
        if (scanner) {
          if (text(req.body?.eventReference, 100) !== String(published.eventRef || '')) throw new Error('INVALID_EVENT_REFERENCE');
          let list = published.staffSettings?.staffList;
          const subId = adSubmissionId(published) || (booking.eventId !== eventId ? booking.eventId : null);
          if (!list?.length && subId) {
            const original = await tx.get(firestore.collection('ad_submissions').doc(subId));
            if (linkedAdSubmission(published, eventId, original.data(), subId)) list = original.get('staffSettings.staffList');
          }
          const pin = text(req.body?.staffPin, 8);
          staff = list?.length ? list.find(item => item.pin === pin && item.isActive) : pin === '0011' && { name: 'Security staff', pin };
          if (!staff) throw new Error('INVALID_STAFF_PIN');
        }
        if (booking.status !== 'approved') throw new Error('BOOKING_NOT_APPROVED');
        if (booking.attended) return { alreadyCheckedIn: true, attendedAt: booking.attendedAt };
        const attendedAt = new Date().toISOString();
        tx.update(bookingRef, { attended: true, attendedAt,
          ...(staff ? { attendedByStaffName: text(staff.name, 150), attendedByStaffPin: staff.pin,
            attendedByGateNumber: text(staff.gateNumber, 100) || null } : {}),
        });
        return { alreadyCheckedIn: false, attendedAt };
      });
      return reply(res, 200, result);
    }

    if (action === 'delete') {
      const existing = await bookingRef.get();
      if (!existing.exists) return reply(res, 404, { error: 'BOOKING_NOT_FOUND' });
      if (!isAdmin && existing.data()?.userId !== actor.uid) return reply(res, 403, { error: 'FORBIDDEN' });
      await firestore.runTransaction(async (tx) => {
        const fresh = await tx.get(bookingRef);
        if (!fresh.exists) return;
        const currentBooking = fresh.data() || {};
        if (!isAdmin && currentBooking.userId !== actor.uid) throw new Error('FORBIDDEN');
        const commissionStatus = await settleCommission(tx, firestore, currentBooking, 'reversed');
        if (currentBooking.receiptImage || currentBooking.receiptUrl) {
          tx.update(bookingRef, {
            deletedFromBookingsAt: new Date().toISOString(), status: 'cancelled', commissionStatus,
            specialCode: admin.firestore.FieldValue.delete(),
          });
        } else {
          tx.delete(ticketScope);
          tx.delete(bookingRef);
        }
      });
      return reply(res, 200, { ok: true });
    }

    const existing = await bookingRef.get();
    if (!existing.exists) {
      const eventId = cleanId(incoming.eventId, 'EVENT_ID');
      const eventRef = firestore.collection('events').doc(eventId);
      const eventSnapshot = await eventRef.get();
      if (!eventSnapshot.exists) return reply(res, 404, { error: 'EVENT_NOT_FOUND' });
      const event = eventSnapshot.data() || {};
      if (getPublishedAdState(event) !== 'active' || event.showBookingButton !== true) return reply(res, 409, { error: 'EVENT_UNAVAILABLE' });
      const occurrence = bookingOccurrenceId(event);
      if (occurrence !== bookingOccurrenceId(incoming)) return reply(res, 409, { error: 'EVENT_UNAVAILABLE' });
      const quantity = bookingQuantity(incoming.numberOfIndividuals);
      const unitPrice = eventUnitPrice(event);
      if (offerExpired(event) && incoming.eventPrice !== event.bookingOriginalPrice)
        return reply(res, 409, { error: 'OFFER_EXPIRED' });
      const nameOnlyBooking = event.adminBookingPrice != null ? unitPrice === 0 : !String(event.priceAr || event.priceEn || event.price || event.ticketPrice || '').trim();
      if (incoming.bookingMode && incoming.bookingMode !== (nameOnlyBooking ? 'name_only' : 'priced')) return reply(res, 409, { error: 'BOOKING_PRICE_CHANGED' });
      if (!nameOnlyBooking && unitPrice <= 0) return reply(res, 400, { error: 'EVENT_PRICE_INVALID' });
      if (nameOnlyBooking && text(incoming.receiptImage, 1500)) return reply(res, 400, { error: 'NAME_ONLY_RECEIPT_NOT_ALLOWED' });
      if (event.adminBookingPrice != null && !nameOnlyBooking) {
        if (incoming.eventPrice !== unitPrice) return reply(res, 409, { error: 'BOOKING_PRICE_CHANGED' });
        if (!text(incoming.receiptImage, 1500)) return reply(res, 400, { error: 'RECEIPT_REQUIRED' });
      }
      const originalAmount = Math.round(unitPrice * quantity * 100) / 100;
      const code = nameOnlyBooking ? '' : text(incoming.marketerCode, 32).toUpperCase();
      let marketer = null;
      let resolved = { rule: null, reason: 'no_marketer_code' };
      if (code) {
        marketer = await findActiveMarketerByCode(firestore, code);
        if (!marketer) return reply(res, 400, { error: 'MARKETER_CODE_INACTIVE' });
        resolved = await resolveBookingRule(firestore, { marketerId: marketer.id, eventId, eventReference: text(event.eventRef || event.adNumber || '') });
      }
      const quote = marketer ? (resolved.rule ? calculateConversion(originalAmount, resolved.rule) : noMarketingQuote(originalAmount)) : noMarketingQuote(originalAmount);
      const refNumber = text(incoming.refNumber, 80);
      const userName = text(incoming.userName, 120);
      const booking = {
        id: bookingId,
        eventId,
        ...(occurrence ? { bookingOccurrenceId: occurrence } : {}),
        bookingMode: nameOnlyBooking ? 'name_only' : 'priced',
        eventTitleAr: text(event.titleAr || incoming.eventTitleAr),
        eventTitleEn: text(event.titleEn || incoming.eventTitleEn),
        eventPrice: unitPrice,
        originalTotalAmount: quote.originalAmount,
        marketingDiscountAmount: quote.customerDiscount,
        totalAmount: quote.customerFinalAmount,
        userId: actor.uid,
        userName,
        ...(incoming.confirmationLanguage === 'ar' || incoming.confirmationLanguage === 'en'
          ? { confirmationLanguage: bookingLanguage(userName, incoming.confirmationLanguage) } : {}),
        userPhone: text(incoming.userPhone, 30),
        numberOfIndividuals: quantity,
        receiptImage: nameOnlyBooking ? '' : text(incoming.receiptImage, 1500),
        status: 'pending',
        refNumber,
        submittedAt: new Date().toISOString(),
        eventDate: text(event.eventDate || incoming.eventDate, 80),
        marketerCode: marketer?.code || '',
        marketerId: marketer?.id || '',
        marketerRuleId: resolved.rule?.id || '',
        marketerRuleReason: resolved.reason,
        marketerCommissionAmount: quote.marketerReward,
        commissionStatus: quote.marketerReward > 0 ? 'pending' : 'none',
        commissionLedgerId: quote.marketerReward > 0 ? `booking_${bookingId}_commission` : '',
        marketingRuleSnapshot: resolved.rule || null,
      };
      const ledgerRef = booking.commissionLedgerId ? firestore.collection('marketer_ledger').doc(booking.commissionLedgerId) : null;
      await firestore.runTransaction(async (tx) => {
        const current = await tx.get(bookingRef);
        if (current.exists) return;
        const latestEvent = (await tx.get(eventRef)).data();
        if (offerExpired(latestEvent) && latestEvent.bookingOriginalPrice !== unitPrice) throw new Error('OFFER_EXPIRED');
        if (eventUnitPrice(latestEvent) !== unitPrice) throw new Error('BOOKING_PRICE_CHANGED');
        if (getPublishedAdState(latestEvent) !== 'active' || latestEvent.showBookingButton !== true
          || latestEvent.adminBookingPrice !== event.adminBookingPrice || occurrence !== bookingOccurrenceId(latestEvent)) throw new Error('EVENT_UNAVAILABLE');
        tx.create(bookingRef, booking);
        if (occurrence) tx.create(ticketScope, { eventId, userId: actor.uid, bookingOccurrenceId: occurrence });
        if (ledgerRef && marketer) {
          tx.create(ledgerRef, {
            id: ledgerRef.id,
            marketerId: marketer.id,
            bookingId,
            eventId,
            type: 'commission',
            status: 'pending',
            amount: quote.marketerReward,
            customerDiscount: quote.customerDiscount,
            originalAmount: quote.originalAmount,
            customerFinalAmount: quote.customerFinalAmount,
            ruleSnapshot: resolved.rule,
            ruleReason: resolved.reason,
            createdAt: new Date().toISOString(),
            source: 'booking',
          });
          tx.set(firestore.collection('users').doc(marketer.id), {
            marketerWalletPending: admin.firestore.FieldValue.increment(quote.marketerReward),
          }, { merge: true });
        }
      });
      await notifyAdmins(firestore, 'booking', bookingId, actor.uid).catch(() => console.warn('Booking alert unavailable'));
      return reply(res, 200, { ok: true, booking });
    }

    const current = existing.data() || {};
    if (isAdmin && ['approved', 'rejected'].includes(incoming.status)) {
      const nextStatus = incoming.status;
      const discount = Math.max(0, Math.min(Number(incoming.discountAmount || 0), Number(current.totalAmount || 0)));
      const update = {
        status: nextStatus,
        userRead: false,
        adminNotes: text(incoming.adminNotes, 1000),
        reviewedAt: new Date().toISOString(),
      };
      if (nextStatus === 'approved') {
        const code = specialCode(incoming.specialCode);
        if (code === null) return reply(res, 400, { error: 'INVALID_SPECIAL_CODE' });
        if (code) update.specialCode = code;
        update.discountAmount = Math.round(discount * 100) / 100;
        update.finalAmount = Math.round((Number(current.totalAmount || 0) - discount) * 100) / 100;
        update.barcodeUrl = text(incoming.barcodeUrl, 1500);
        update.accessCode = text(incoming.accessCode, 100);
      }
      await firestore.runTransaction(async (tx) => {
        const fresh = await tx.get(bookingRef);
        if (!fresh.exists) throw new Error('BOOKING_NOT_FOUND');
        const freshBooking = fresh.data() || {};
        if (freshBooking.status !== 'pending') throw new Error('BOOKING_ALREADY_REVIEWED');
        if (!update.specialCode && 'specialCode' in freshBooking) update.specialCode = admin.firestore.FieldValue.delete();
        const commissionStatus = await settleCommission(tx, firestore, freshBooking, nextStatus === 'approved' ? 'available' : 'reversed');
        tx.set(bookingRef, { ...update, commissionStatus }, { merge: true });
      });
      return reply(res, 200, { ok: true });
    }

    if (current.userId === actor.uid && incoming.status === 'cancelled') {
      await firestore.runTransaction(async (tx) => {
        const fresh = await tx.get(bookingRef);
        if (!fresh.exists) throw new Error('BOOKING_NOT_FOUND');
        const freshBooking = fresh.data() || {};
        if (freshBooking.userId !== actor.uid) throw new Error('FORBIDDEN');
        const commissionStatus = await settleCommission(tx, firestore, freshBooking, 'reversed');
        tx.update(bookingRef, {
          status: 'cancelled', commissionStatus, userRead: false, cancelledAt: new Date().toISOString(),
          specialCode: admin.firestore.FieldValue.delete(),
        });
      });
      return reply(res, 200, { ok: true });
    }

    return reply(res, 403, { error: 'BOOKING_UPDATE_NOT_ALLOWED' });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'UNKNOWN_ERROR';
    const status = message === 'UNAUTHENTICATED' ? 401 : message === 'FORBIDDEN' ? 403 : message === 'BOOKING_NOT_FOUND' ? 404
      : message.startsWith('INVALID_') ? 400 : ['BOOKING_ALREADY_REVIEWED', 'OFFER_EXPIRED', 'BOOKING_PRICE_CHANGED', 'EVENT_UNAVAILABLE', 'TICKET_OTHER_OCCURRENCE', 'BOOKING_NOT_APPROVED'].includes(message) ? 409 : 500;
    return reply(res, status, { error: message });
  }
}
