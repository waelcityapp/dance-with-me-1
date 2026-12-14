import test from 'node:test';
import assert from 'node:assert/strict';
import { approvalBooking, byName, ticketOffer } from '../shared/approvalBooking.js';

test('new approvals default to off', () => {
  assert.deepEqual(approvalBooking(), { showBookingButton: false });
  assert.deepEqual(approvalBooking('off', '500'), approvalBooking());
});
test('name-only takes precedence over advertiser text', () => {
  const settings = approvalBooking('name_only', '500');
  assert.equal(settings.showBookingButton, true);
  assert.equal(byName({ priceAr: '300', ...settings }), true);
});
test('explicit paid booking works without advertiser price', () => {
  for (const value of ['300.50', '٣٠٠٫٥٠']) {
    const settings = approvalBooking('priced', value);
    assert.deepEqual(settings, { showBookingButton: true, adminBookingPrice: 300.5 });
    assert.equal(byName(settings), false);
  }
});
test('invalid prices cannot publish as paid', () => {
  for (const value of ['', '0', '-2', '300 بدل 500', '1.234', 'Infinity', '1e6'])
    assert.equal(approvalBooking('priced', value), null);
});
test('legacy ads still follow the existing price fields', () => {
  assert.equal(byName({ priceAr: '100' }), false);
  assert.equal(byName({ priceEn: '100' }), false);
  assert.equal(byName({}), true);
});

test('only the reduced ticket price is charged, clearing it restores the regular price', () => {
  const offer = ticketOffer('٥٠٠', '٤٠٠');
  assert.equal(offer.bookingOriginalPrice, 500);
  assert.equal(offer.adminBookingPrice * 3, 1200);
  assert.deepEqual(ticketOffer('500', ''), { adminBookingPrice: 500, bookingOriginalPrice: 0 });
  assert.equal(ticketOffer('500', '٣٩٩٫٥٠').adminBookingPrice, 399.5);
});
test('invalid discounts cannot be published', () => {
  for (const amount of ['500', '501', '-4', '0', '100.005', '٤٠٠ جنيه'])
    assert.equal(ticketOffer('500', amount), null);
  assert.equal(ticketOffer('', '400', true), null);
  assert.equal(ticketOffer('', ''), null);
  assert.deepEqual(ticketOffer('', '', true), {});
});
