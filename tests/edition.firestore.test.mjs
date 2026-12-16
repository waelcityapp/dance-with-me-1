import { realtimeSocial } from '../api/_lib/realtimeSocial.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tsImport } from 'tsx/esm/api';
import { admin } from '../api/_lib/firebaseAdmin.js';
import { runAdLifecycle } from '../api/_lib/handlers/cleanup-expired-ads.js';
import { drainEditions } from '../api/_lib/editionCleanup.js';
import { editionKey, editionPatch, changesEdition } from '../shared/adEdition.js';
import { adLifecycleVersion, dayMs } from '../shared/eventExpiry.js';
const { commitView, createViewSession } = await tsImport('../src/lib/viewCounter.ts', import.meta.url);

test('content, schedule and offer changes rotate once, unlike admin controls or a no-op save', () => {
  const ad = { eventRef: 3889, id: 'a', eventDate: '2099-01-01', titleAr: 'حفلة', mediaUrl: 'poster', mediaType: 'image',
    location: { nameAr: 'أ', nameEn: 'A' }, styles: ['two', 'one'], viewsCount: 8, likesCount: 2 };
  assert.deepEqual(editionPatch(ad, { ...ad, eventDate: '2099-01-01T00:00:00.000Z', position: 4,
    isPaused: true, showViewsCountToAdvertiser: true, thumbnailUrl: 'poster', styles: ['one', 'two'],
    bookingOriginalPrice: 0, eventEndTime: '', showBookingButton: false }, false), {});
  for (const patch of [{ titleAr: 'حفله' }, { eventDate: '2099-01-02' }, { mediaUrl: 'video' }, { location: { nameAr: 'ب' } },
    { adminBookingPrice: 80 }, { offerTime: '18:00' }, { contact: { phone: '1' } }]) {
    assert.ok(changesEdition(ad, patch));
    const next = { ...ad, ...editionPatch(ad, patch, false) };
    assert.deepEqual([next.viewsCount, next.likesCount, next.eventRef, next.id], [0, 0, 3889, 'a']);
    assert.ok(next.edition);
    const preview = { ...ad, ...editionPatch(ad, patch, true) };
    assert.deepEqual([preview.viewsCount, preview.likesCount, preview.previewLikesCount], [8, 2, 0]);
    assert.ok(preview.previewEdition);
  }
});

test('edit, expiry and cleanup isolate delayed views, favorites, social members and private history', async t => {
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8185');
  const project = 'demo-cityeve-ad-reports';
  const app = admin.initializeApp({ projectId: project });
  const db = admin.firestore(app);
  t.after(() => app.delete());
  const id = 'edition-test';
  const event = db.doc('events/' + id);
  const now = Date.now();
  const ad = { createdSource: 'admin', mediaUrl: 'poster', titleAr: 'أ', viewsCount: 37, likesCount: 1, eventRef: 3889,
    lifecycleVersion: adLifecycleVersion, adExpiresAt: new Date(now + dayMs).toISOString(), lifecycleDueAt: new Date(now + dayMs).toISOString() };
  const user = db.doc('users/edition-user');
  const booking = db.doc('bookings/edition-booking');
  const report = db.doc('ad_reports/' + id + '/days/test');
  const original = await realtimeSocial(id, '', false, 'one');
  const view = (id, edition) => commitView('http://127.0.0.1:8185', project, id, 'demo-key', edition);
  await event.set(ad);
  await booking.set({ eventId: id, status: 'approved' });
  await report.set({ visits: 45 });
  await original.commit('react', 'like', async () => {});
  const session = createViewSession(view);
  await session.visit(id);
  assert.equal(session.total(id, 37), 38);
  const patch = editionPatch(ad, { titleAr: 'ب' }, false);
  const key = editionKey(id, patch.edition);
  await event.update(patch);
  const current = await realtimeSocial(id, patch.edition, false, 'two');
  await current.commit('interest', true, async () => {});
  await user.set({ likedEventIds: [id, key, 'other'], bookedEventIds: [id] });
  await Promise.all([session.visit(id, patch.edition), session.visit(id, patch.edition)]);
  assert.equal(session.total(key, 0), 1);
  await drainEditions(db, await event.get());
  assert.equal((await original.summary()).like, 0);
  assert.equal((await current.summary()).joined, true);
  assert.deepEqual((await user.get()).get('likedEventIds'), [key, 'other']);
  await assert.rejects(view(id), /403/);
  await runAdLifecycle(db, { now: now + dayMs, config: {}, removeMedia: async () => assert.fail('media removed') });
  const ended = (await event.get()).data();
  assert.equal(ended.eventRef, 3889);
  assert.equal(ended.editionExpired, true);
  assert.deepEqual(ended.retiredEditions, []);
  assert.equal((await current.summary()).joined, false);
  assert.equal((await db.doc('ad_reports/' + id + '/view_editions/' + patch.edition).get()).exists, false);
  await assert.rejects(view(id, patch.edition), /403/);
  assert.deepEqual((await user.get()).data(), { likedEventIds: ['other'], bookedEventIds: [id] });
  assert.equal((await booking.get()).get('status'), 'approved');
  assert.equal((await report.get()).get('visits'), 45);
});
