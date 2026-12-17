import { locked, realtimeSocial } from '../api/_lib/realtimeSocial.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { admin } from '../api/_lib/firebaseAdmin.js';
import handler from '../api/_lib/handlers/event-social.js';

test('event reactions are unique and private, interest is independent and member-only', async t => {
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8185');
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9195');
  assert.equal(process.env.FIREBASE_DATABASE_EMULATOR_HOST, '127.0.0.1:9105');
  delete process.env.VERCEL_ENV;
  const projectId = 'demo-cityeve-ad-reports';
  const app = admin.initializeApp({ projectId });
  const db = admin.firestore(app);
  const server = express().use(express.json()).post('/', handler).listen(0, '127.0.0.1');
  t.after(async () => { server.close(); await app.delete(); });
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
  const clientUrl = 'http://127.0.0.1:9105/cityeve/engagementPreview.json?ns=demo-cityeve-ad-reports-default-rtdb';
  const tree = async () => (await fetch(clientUrl, { headers: { Authorization: 'Bearer owner' } })).json();
  const before = await tree();
  assert.equal((await send(null, 'summary')).fire, 0);
  assert.deepEqual(await tree(), before);
  await send(null, 'share', undefined, 401);
  await send(null, 'people', undefined, 401);
  await send(null, 'interest', true, 401);
  await send(null, 'react', 'like', 401);
  await send(a, 'react', 'wow', 400);
  await Promise.all([send(a, 'react', 'like'), send(a, 'react', 'like'), send(b, 'react', 'fire')]);
  await send(a, 'react', 'love');
  await send(b, 'interest', true);
  await send(b, 'interest', true);
  assert.deepEqual(await send(null, 'summary'), { like: 0, love: 1, fire: 1, reaction: null, interested: 1, shares: 0, joined: false });
  assert.equal((await db.listCollections()).some(c => c.id.startsWith('event_social')), false);
  await Promise.all([send(a, 'share'), send(a, 'share'), send(b, 'share')]);
  assert.equal((await send(null, 'summary')).shares, 2);
  const social = await realtimeSocial(eventId, undefined, true);
  assert.equal((await social.summary()).interested, 1);
  assert.equal((await send(a, 'summary')).reaction, 'love');
  assert.equal((await send(b, 'summary')).joined, true);
  assert.equal((await fetch(clientUrl)).status, 401);
  assert.equal((await fetch(clientUrl, { method: 'PUT', body: 'true' })).status, 401);
  assert.deepEqual(await send(a, 'people'), { people: [{ name: 'B', avatar: '' }], cursor: null });
  assert.equal((await send(b, 'react', null)).joined, true);
  assert.equal((await send(b, 'interest', false)).interested, 0);
  assert.deepEqual((await send(a, 'people')).people, []);
  assert.deepEqual((await db.doc('events/' + eventId).get()).data(), ad);
  await social.remove();
  const seed = db.batch();
  for (let i = 0; i < 21; i++) {
    const uid = 'test-' + i;
    seed.set(db.doc('users/' + uid), { name: uid });
    await (await realtimeSocial(eventId, undefined, true, uid)).commit('interest', true, async () => {});
  }
  await seed.commit();
  const first = await send(a, 'people');
  assert.equal(first.people.length, 20);
  const last = await send(a, 'people', undefined, 200, first.cursor);
  assert.equal(last.cursor, null);
  assert.equal(new Set([...first.people, ...last.people].map(p => p.name)).size, 21);
  const edition = randomUUID().replaceAll('-', '');
  await db.doc('events/' + eventId).update({ previewEdition: edition });
  await send(a, 'react', 'love', 409);
  await send(a, 'people', undefined, 409);
  assert.equal((await send(a, 'summary', undefined, 200, null, edition)).love, 0);
  assert.equal((await send(a, 'interest', true, 200, null, edition)).interested, 1);
  const emulator = process.env.FIREBASE_DATABASE_EMULATOR_HOST;
  delete process.env.FIREBASE_DATABASE_EMULATOR_HOST;
  try {
    await send(a, 'interest', false, 503, null, edition);
    await send(a, 'summary', undefined, 503, null, edition);
    await send(a, 'favorite', true, 200, null, edition);
  } finally { process.env.FIREBASE_DATABASE_EMULATOR_HOST = emulator; }
  assert.equal((await send(a, 'summary', undefined, 200, null, edition)).interested, 1);
  await social.remove(true);
  assert.equal((await social.summary()).interested, 0);
  await social.remove(true);
  const updated = (await db.doc('events/' + eventId).get()).data();
  assert.deepEqual([updated.likesCount, updated.viewsCount, updated.previewLikesCount], [9, 31, 1]);
  await db.doc('events/' + eventId).update({ isPaused: true });
  await send(a, 'interest', true, 404);
});

test('private social data requires closed client rules at all levels', () => {
  const path = ['cityeve', 'engagementPreview'];
  assert.equal(locked({ '.read': true }, path), false);
  assert.equal(locked({ '.read': 'now < 1600000000000' }, path), true);
  assert.equal(locked({ '.write': 'now < 9999999999999' }, path), false);
  assert.equal(locked({ '.write': 'now < 1600000000000 || auth != null' }, path), false);
  assert.equal(locked({ cityeve: { '$child': { '.write': 'auth != null' } } }, path), false);
  assert.equal(locked({ cityeve: { engagementPreview: { '$event': { '.read': true } } } }, path), false);
  assert.equal(locked({ '.read': false, '.write': false, public: { '.read': true } }, path), true);
});
