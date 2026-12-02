import test from 'node:test';
import assert from 'node:assert/strict';
import { canResubmitRejectedAd, rejectionDeadline, adResubmissionCount } from '../shared/adRejection.js';
const day = 86400000;
const now = Date.parse('2026-12-02T09:00:00Z');
const ad = { status: 'rejected', rejectionPolicyVersion: 1, rejectionFinal: false, rejectionReason: 'Correct the image', rejectedAt: new Date(now).toISOString() };
test('normal rejection uses ten-day window and three resubmissions', () => {
  assert.equal(rejectionDeadline(ad), now + 10 * day);
  assert.equal(canResubmitRejectedAd(ad, now + 10 * day - 1), true);
  assert.equal(canResubmitRejectedAd(ad, now + 10 * day), false);
  assert.equal(canResubmitRejectedAd({ ...ad, resubmissionCount: 2 }, now), true);
  assert.equal(canResubmitRejectedAd({ ...ad, resubmissionCount: 3 }, now), false);
});
test('final rejection never permits resubmission; no fallback reason', () => {
  assert.equal(canResubmitRejectedAd({ ...ad, rejectionFinal: true, rejectionReason: '' }, now), false);
  assert.equal(canResubmitRejectedAd({ ...ad, rejectionPurgeStarted: true }, now), false);
  assert.equal(canResubmitRejectedAd({ ...ad, rejectionReason: '' }, now), false);
  assert.equal(canResubmitRejectedAd({ ...ad, status: 'pending' }, now), false);
  assert.equal(adResubmissionCount({ resubmissionCount: -1 }), 3);
});
test('legacy rejection uses original review date, not migration date', () => {
  assert.equal(rejectionDeadline({ reviewedAt: new Date(now).toISOString() }), now + 10 * day);
  assert.equal(canResubmitRejectedAd({ status: 'rejected', reviewedAt: new Date(now).toISOString() }, now), false);
});
