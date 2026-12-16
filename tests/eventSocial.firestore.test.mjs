import { socialTotals } from '../api/_lib/socialTotals.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { admin } from '../api/_lib/firebaseAdmin.js';
import handler from '../api/_lib/handlers/event-social.js';
import { assertFails, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc } from 'firebase/firestore';

test('event reactions are unique and private, interest is independent and member-only', async t => {
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8185');
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9195');
  delete process.env.VERCEL_ENV;
  const projectId = 'demo-cityeve-ad-reports';
  const app = admin.initializeApp({ projectId });
  const db = admin.firestore(app);
  const rules = await initializeTestEnvironment({ projectId });
  const server = express().use(express.json()).post('/', handler).listen(0, '127.0.0.1');
  t.after(async () => { server.close(); await rules.cleanup(); await app.delete(); });
  const eventId = randomUUID();
  const ad = { eventDate: '2099-12-02', mediaUrl: 'https://example.test/a.jpg', viewsCount: 31, likesCount: 9 };
  await db.doc('events/' + eventId).set(ad);
  async function member(name) {
    const email = randomUUID() + '@example.test';
    const password = randomUUID();
    const { uid } = await admin.auth(app).createUser({ email, password, emailVerified: true });
    await db.doc('users/' + uid).set({ name, email, phone: 'private', likedEventIds: [eventId] });
    const login = await fetch('http://127.0.0.1:9195/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password, returnSecureToken: true }) });
    return (await login.json()).idToken;
  }
  async function send(token, action, value, status = 200, cursor, edition) {
    const response = await fetch('http://127.0.0.1:' + server.address().port, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
      body: JSON.stringify({ eventId, action, value, cursor, edition }) });
    assert.equal(response.status, status, action);
    return response.json();
  }
  const a = await member('A'), b = await member('B');
  for (const context of [rules.unauthenticatedContext(), rules.authenticatedContext('member')]) {
    const client = context.firestore();
    const ref = doc(client, 'event_social_preview', eventId, 'members', 'private');
    await assertFails(getDoc(ref));
    await assertFails(setDoc(ref, { joined: true }));
  }
  await send(null, 'people', undefined, 401);
  await send(null, 'interest', true, 401);
  await send(null, 'react', 'like', 401);
  await send(a, 'react', 'wow', 400);
  await Promise.all([send(a, 'react', 'like'), send(a, 'react', 'like'), send(b, 'react', 'fire')]);
  await send(a, 'react', 'love');
  await send(b, 'interest', true);
  await send(b, 'interest', true);
  assert.deepEqual(await send(null, 'summary'), { like: 0, love: 1, fire: 1, reaction: null, interested: 1, joined: false });
  if (process.env.FIREBASE_DATABASE_EMULATOR_HOST) {
    const cache = await socialTotals(eventId, undefined, true);
    assert.equal(await socialTotals(eventId, undefined, false), undefined);
    const totals = await cache.load();
    assert.deepEqual(Object.keys(totals).sort(), ['fire','interested','like','love','until','version']);
    assert.equal(totals.love, 1);
    await cache.publish({ version: 1, love: 900 });
    assert.equal((await cache.load()).love, 1);
    const fresh = await socialTotals(eventId, 'a'.repeat(32), true);
    assert.equal(await fresh.load(), null);
    await cache.remove();
    assert.equal(await cache.load(), null);
    assert.equal((await send(a, 'summary')).reaction, 'love');
    assert.equal((await cache.load()).interested, 1);
    assert.equal((await send(b, 'summary')).joined, true);
    await cache.remove(true);
  }
  assert.deepEqual(await send(a, 'people'), { people: [{ name: 'B', avatar: '' }], cursor: null });
  assert.equal((await send(b, 'react', null)).joined, true);
  assert.equal((await send(b, 'interest', false)).interested, 0);
  assert.deepEqual((await send(a, 'people')).people, []);
  assert.deepEqual((await db.doc('events/' + eventId).get()).data(), ad);
  const seed = db.batch();
  for (let i = 0; i < 21; i++) {
    const uid = 'test-' + i;
    seed.set(db.doc('users/' + uid), { name: uid });
    seed.set(db.doc('event_social_preview/' + eventId + '/members/' + String(i).padStart(64, '0')), { uid, joined: true });
  }
  await seed.commit();
  const first = await send(a, 'people');
  assert.equal(first.people.length, 20);
  const last = await send(a, 'people', undefined, 200, first.cursor);
  assert.deepEqual(last, { people: [{ name: 'test-20', avatar: '' }], cursor: null });
  const edition = randomUUID().replaceAll('-', '');
  await db.doc('events/' + eventId).update({ previewEdition: edition });
  await send(a, 'react', 'love', 409);
  await send(a, 'people', undefined, 409);
  assert.equal((await send(a, 'summary', undefined, 200, null, edition)).love, 0);
  assert.equal((await send(a, 'interest', true, 200, null, edition)).interested, 1);
  await send(a, 'favorite', true, 200, null, edition);
  const updated = (await db.doc('events/' + eventId).get()).data();
  assert.deepEqual([updated.likesCount, updated.viewsCount, updated.previewLikesCount], [9, 31, 1]);
  await db.doc('events/' + eventId).update({ isPaused: true });
  await send(a, 'interest', true, 404);
});
