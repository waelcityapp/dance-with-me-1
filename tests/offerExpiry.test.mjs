import test from 'node:test';
import assert from 'node:assert/strict';
import { bookingPatch, offerIssue, ticketOffer } from '../shared/approvalBooking.js';
import { currentTicketPrice, offerDeadline, offerExpired } from '../shared/offerExpiry.js';

test('no deadline leaves the discounted unit price in effect', () => {
  const offer = ticketOffer('500','400',false,{});
  assert.equal(currentTicketPrice(offer, Date.UTC(2035,0,1)),400);
  assert.equal(offerExpired(offer),false);
});
test('Cairo date only runs until next local midnight in winter and summer', () => {
  assert.equal(offerDeadline('2026-12-31'), Date.parse('2026-12-31T22:00Z'));
  assert.equal(offerDeadline('2026-07-11'), Date.parse('2026-07-11T21:00Z'));
});
test('open checkout switches at the exact deadline, saved bookings retain their value', () => {
  const event = ticketOffer('500','400',false,{offerDate:'2026-07-11',offerTime:'22:00'});
  const end = Date.parse('2026-07-11T19:00Z');
  const previous = currentTicketPrice(event,end-1)*3;
  assert.equal(currentTicketPrice(event,end)*3,1500);
  assert.equal(previous,1200);
});
test('clearing discount clears deadline, invalid Cairo times are rejected', () => {
  const options = {offerDate:'2026-04-24',offerTime:'00:30'};
  assert.equal(ticketOffer('500','400',false,options),null);
  assert.equal(ticketOffer('500','',false,options).offerEndsAt,0);
});

const overnight = { eventDate: '2026-12-18', eventEndDate: '2026-12-19', eventEndTime: '03:00' };
const offer = { showBookingButton: true, bookingOriginalPrice: 200, adminBookingPrice: 150,
  offerDate: '2026-12-18', offerTime: '15:00' };

test('a 3 PM discount on Friday is valid, Saturday afternoon is after the overnight event', () => {
  assert.equal(offerIssue(offer, overnight), '');
  const late = { ...offer, offerDate: '2026-12-19' };
  assert.equal(offerIssue(late, overnight), 'OFFER_AFTER_EVENT');
  assert.throws(() => bookingPatch({ ...late, ...overnight }), /OFFER_AFTER_EVENT/);
  assert.equal(offerIssue({ ...late, offerTime: '03:00' }, overnight), '');
  assert.equal(offerIssue({ ...late, offerTime: '' }, overnight), 'OFFER_AFTER_EVENT');
  assert.equal(offerIssue({ ...late, offerTime: '' }, { ...overnight, eventEndTime: '' }), '');
});

test('booking price and checkout share the saved Cairo deadline after editing', () => {
  const event = { ...overnight, ...offer, offerEndsAt: 1, priceAr: 'سعر قديم', priceEn: 'old price' };
  const saved = { ...event, ...bookingPatch(event) };
  assert.equal(saved.priceAr, '');
  assert.equal(saved.priceEn, '');
  assert.equal(saved.offerEndsAt, Date.parse('2026-12-18T13:00Z'));
  assert.equal(currentTicketPrice(saved, saved.offerEndsAt - 1), 150);
  assert.equal(currentTicketPrice(saved, saved.offerEndsAt), 200);
  assert.deepEqual(bookingPatch({ ...event, adminBookingPrice: null }), {});
  assert.equal(bookingPatch({ ...event, bookingOriginalPrice: 0 }).offerEndsAt, 0);
});

test('extra notes are allowed, duplicated manual deadline messages are flagged in either language', () => {
  assert.equal(offerIssue(offer, overnight, 'الدخول بالحجز', 'Reservation required'), '');
  assert.equal(offerIssue(offer, overnight, 'آخر موعد للحصول على الخصم الجمعة'), 'MANUAL_OFFER_DEADLINE');
  assert.equal(offerIssue(offer, overnight, '', 'The deadline to receive the discount is Friday'), 'MANUAL_OFFER_DEADLINE');
});
