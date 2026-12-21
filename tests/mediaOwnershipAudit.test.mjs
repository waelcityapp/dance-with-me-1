import test from 'node:test';
import assert from 'node:assert/strict';
import { collectMediaAudit, inspectMediaAudit, canAuditMediaOwnership } from '../api/_lib/mediaOwnershipAudit.js';
import { makeAdMediaPublicId } from '../api/_lib/lifecycleMedia.js';
const doc = (id, data) => ({ id, data: () => data });
const url = 'https://res.cloudinary.com/demo/video/upload/v1795360168/old.mp4';
const thumb = url.replace('.mp4', '.jpg');
const config = { cloudName: 'demo', ownershipSecret: 'qa-independent-media-test-key-0123456789' };
const records = () => ({ events: [doc('ev-1', { adSubmissionId: 'sub-1', creatorId: 'owner', mediaUrl: url, thumbnailUrl: thumb })],
  ad_submissions: [doc('sub-1', { advertiserId: 'owner', mediaUrl: url, eventData: { id: 'ev-1', thumbnailUrl: thumb } })], ad_change_requests: [], bookings: [] });
test('inventory deduplicates the video and thumbnail and does not approve a legacy candidate', () => {
  const { items } = collectMediaAudit(records(), config);
  assert.equal(items.length, 1); assert.equal(items[0].references.length, 4);
  assert.equal(items[0].candidate.ownerId, 'sub-1'); assert.equal(items[0].status, 'EVIDENCE_REQUIRED');
});
test('conflicting or unlinked claims are not candidates', () => {
  const data = records(); data.ad_submissions.push(doc('sub-2', { advertiserId: 'other', mediaUrl: url }));
  const { items } = collectMediaAudit(data, config);
  assert.equal(items[0].candidate, null); assert.equal(items[0].status, 'LINK_REVIEW_REQUIRED');
});
test('booking receipt uses booking user, not the ad owner', () => {
  const data = records(); data.bookings.push(doc('booking', { userId: 'guest', receiptImage: 'https://res.cloudinary.com/demo/image/upload/v1795360168/receipt.jpg' }));
  const item = collectMediaAudit(data, config).items.find(x => x.publicId === 'receipt');
  assert.equal(item.candidate.scope, 'booking-receipt'); assert.equal(item.candidate.ownerId, 'guest');
});
test('read-only inventory without provider credentials identifies the blocker', async () => {
  const data = records(); let reads = 0;
  const db = { collection: name => ({ select: () => ({ limit: () => ({ name }) }) }),
    runTransaction: async (fn, options) => { assert.equal(options.readOnly, true); return fn({ get: async q => { reads++; return { docs: data[q.name] }; } }); } };
  const result = await inspectMediaAudit(db, config);
  assert.equal(reads, 4); assert.equal(result.readOnly, true); assert.equal(result.providerStatus, 'CREDENTIALS_UNAVAILABLE');
  assert.equal(result.items[0].status, 'EVIDENCE_REQUIRED');
});
test('provider metadata is supporting evidence, not automatic approval', async () => {
  const data = records();
  const db = { collection: name => ({ select: () => ({ limit: () => ({ name }) }) }),
    runTransaction: async fn => fn({ get: async q => ({ docs: data[q.name] }) }) };
  const result = await inspectMediaAudit(db, config, async item => ({ public_id: item.publicId, resource_type: item.type, created_at: '2026-11-22T15:09:28Z' }));
  assert.equal(result.items[0].provider.status, 'FOUND'); assert.equal(result.items[0].status, 'EVIDENCE_REQUIRED');
});

test('only the verified configured owner can audit on preview or production', () => {
  const actor = { email: 'OWNER@example.test', email_verified: true };
  assert.equal(canAuditMediaOwnership(actor, 'owner@example.test', 'preview'), true);
  assert.equal(canAuditMediaOwnership(actor, 'owner@example.test', 'production'), true);
  assert.equal(canAuditMediaOwnership(actor, 'owner@example.test', 'development'), false);
  assert.equal(canAuditMediaOwnership({ ...actor, email_verified: false }, 'owner@example.test', 'production'), false);
  assert.equal(canAuditMediaOwnership({ email: 'other@example.test', email_verified: true, isAdmin: true }, 'owner@example.test', 'production'), false);
  assert.equal(canAuditMediaOwnership(actor, '', 'production'), false);
});
test('V3 video and thumbnail are verified together without writes', () => {
  const id = makeAdMediaPublicId('ad', 'sub-1', config.ownershipSecret, undefined, 'video');
  const video = url.replace('old.mp4', id + '.mp4');
  const result = collectMediaAudit({ ...records(), events: [], ad_submissions: [
    doc('sub-1', { advertiserId: 'owner', mediaUrl: video, thumbnailUrl: video.replace('.mp4', '.jpg') })
  ] }, config);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].status, 'ALREADY_VERIFIED');
});
