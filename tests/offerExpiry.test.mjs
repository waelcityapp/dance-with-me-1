import test from 'node:test';
import assert from 'node:assert/strict';
import { ticketOffer } from '../shared/approvalBooking.js';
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
