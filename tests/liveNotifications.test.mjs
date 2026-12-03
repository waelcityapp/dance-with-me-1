import assert from 'node:assert/strict';
import test from 'node:test';
import { createLiveNotificationTracker, isNotificationForUser } from '../src/lib/liveNotifications.ts';

const notification = (id, fields = {}) => ({ id, read: false, ...fields });
const stored = (item, hasPendingWrites = false) => ({ item, hasPendingWrites });

test('loading, deleting, modifying or restoring approval history does not replay it', () => {
  const track = createLiveNotificationTracker();
  const approval = notification('old-approval');
  const publication = notification('expired-ad-publication');
  assert.equal(track([stored(approval)], true), null);
  assert.deepEqual(track([stored(publication), stored(approval)], false), []);
  assert.deepEqual(track([stored(approval)], false), []);
  assert.deepEqual(track([stored({ ...approval, read: true })], false), []);
  assert.deepEqual(track([], false), []);
  assert.deepEqual(track([stored(approval)], false), []);
});

test('a genuine new approval or broadcast is delivered only after server confirmation', () => {
  const track = createLiveNotificationTracker();
  const approval = notification('new-approval', { userId: 'advertiser' });
  const broadcast = notification('new-event', { publicAnnouncement: true });
  assert.deepEqual(track([], false), []);
  assert.deepEqual(track([stored(approval, true)], false), []);
  assert.equal(track([stored(approval), stored(broadcast)], true), null);
  assert.deepEqual(track([stored(approval), stored(broadcast)], false), [approval, broadcast]);
  assert.deepEqual(track([stored(approval), stored(broadcast)], false), []);

  assert.equal(isNotificationForUser(approval, 'advertiser'), true);
  assert.equal(isNotificationForUser(approval, 'other-member'), false);
  assert.equal(isNotificationForUser(approval), false);
  assert.equal(isNotificationForUser(broadcast), true);
});

test('a pending read update during initial sync never becomes a new alert', () => {
  const track = createLiveNotificationTracker();
  const approval = notification('old-approval');
  assert.deepEqual(track([stored({ ...approval, read: true }, true)], false), []);
  assert.deepEqual(track([stored(approval)], false), []);
});

test('untagged historical alerts are visible only to admins or the named recipient', () => {
  const historical = notification('admin-invoice');
  assert.equal(isNotificationForUser(historical), false);
  assert.equal(isNotificationForUser(historical, 'member', 'ar'), false);
  assert.equal(isNotificationForUser(historical, 'admin', 'ar', true), true);
});
