import test from 'node:test';
import assert from 'node:assert/strict';
import { isAdminProfile } from '../api/_lib/firebaseAdmin.js';

test('admin operations require a verified owner or explicit admin role', () => {
  const email = process.env.ADMIN_EMAIL || 'waelvts@gmail.com';
  const account = { uid: 'one', email, email_verified: false };
  assert.equal(isAdminProfile(account, {}), false);
  assert.equal(isAdminProfile(account, {isAdmin: 'true'}), false);
  assert.equal(isAdminProfile(account, {isAdmin: true}), true);
  assert.equal(isAdminProfile({...account, email_verified: true}, {}), true);
  assert.equal(isAdminProfile(null, {isAdmin: true}), false);
});

test('suspension overrides admin and owner privileges', () => {
  const email = process.env.ADMIN_EMAIL || 'waelvts@gmail.com';
  assert.equal(isAdminProfile({uid:'one'}, {isAdmin:true, isSuspended:true}), false);
  assert.equal(isAdminProfile({uid:'two', email, email_verified:true}, {isSuspended:true}), false);
});
