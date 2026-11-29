import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { request as sendRawRequest } from 'node:http';
import test, { after, before } from 'node:test';
import express from 'express';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { admin } from '../api/_lib/firebaseAdmin.js';
import previewHandler, { createAdReportHandler } from '../api/_lib/handlers/ad-report.js';
import { campaignLimits } from '../shared/adReporting.js';

const projectId = 'demo-cityeve-ad-reports';
const eventId = 'test-event';
const secondEvent = 'other-event';
const day = '2026-11-29';
const sample = { platform: 'facebook', medium: 'paid', sourceName: 'CityApp Hurghada', name: 'Disco Night', language: 'en' };
const publicHeaders = { 'sec-fetch-site': 'same-origin', 'x-vercel-ip-country': 'EG', 'x-vercel-ip-country-region': 'C' };

let app;
let db;
let server;
let ruleTest;
let adminToken;
let visitorToken;

async function request(body, { token, headers = publicHeaders, preview = false } = {}) {
  return fetch(`http://127.0.0.1:${server.address().port}/${preview ? 'preview' : 'api'}/ad-report`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ eventId, ...body }),
  });
}

if (!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST ?? '') ||
    !/^127\.0\.0\.1:\d+$/.test(process.env.FIREBASE_AUTH_EMULATOR_HOST ?? '')) {
  throw new Error('Start the local Firestore and Auth emulators for demo-cityeve-ad-reports before running this suite.');
}

async function signIn(email, password) {
  const url = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key`;
  const result = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  assert.equal(result.status, 200);
  return (await result.json()).idToken;
}

before(async () => {
  delete process.env.VERCEL_ENV;
  app = admin.initializeApp({ projectId });
  db = admin.firestore(app);
  ruleTest = await initializeTestEnvironment({ projectId });
  await ruleTest.clearFirestore();
  const adminEmail = 'admin@example.test';
  const visitorEmail = 'visitor@example.test';
  const password = 'CityEve-test-2026';
  const auth = admin.auth(app);
  const administrator = await auth.createUser({ email: adminEmail, password, emailVerified: true });
  await auth.setCustomUserClaims(administrator.uid, { admin: true });
  await auth.createUser({ email: visitorEmail, password });
  [adminToken, visitorToken] = await Promise.all([signIn(adminEmail, password), signIn(visitorEmail, password)]);
  const active = { eventDate: '2026-12-02', seoIndexable: true };
  const seed = db.batch();
  seed.set(db.doc(`events/${eventId}`), active);
  seed.set(db.doc(`events/${secondEvent}`), active);
  seed.set(db.doc('events/inactive'), { ...active, isPaused: true });
  seed.set(db.doc(`ad_reports/${eventId}/days/2026-11-28`), { facebook_paid_visit: 3, google_whatsapp: 2, regions: { facebook_paid: { GZ: 2 } } });
  seed.set(db.doc(`ad_reports/${eventId}/days/2026-11-15`), { facebook_unknown_visit: 5 });
  await seed.commit();
  const http = express();
  http.use(express.json({ limit: '12kb' }));
  http.post('/api/ad-report', createAdReportHandler({
    canWrite: () => true,
    clock: () => new Date('2026-11-28T22:15:00Z'),
  }));
  http.post('/preview/ad-report', previewHandler);
  server = http.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
});

after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  await ruleTest?.cleanup();
  await app?.delete();
});

test('marketing campaign writes and reports require a valid admin; direct Firestore is denied', async () => {
  const summary = { action: 'summary' };
  const create = { action: 'create_campaign', campaign: sample };
  for (const body of [summary, create]) {
    assert.equal((await request(body)).status, 401);
    assert.equal((await request(body, { token: 'not-an-id-token' })).status, 401);
    assert.equal((await request(body, { token: visitorToken })).status, 403);
  }
  assert.equal((await request(summary, { token: adminToken })).status, 200);
  const userDb = ruleTest.authenticatedContext('regular-visitor').firestore();
  await assertFails(getDoc(doc(userDb, 'ad_reports', eventId)));
  await assertFails(setDoc(doc(userDb, 'ad_reports', eventId, 'days', day), { google_visit: 150 }));
});

test('main Firestore rules accept publication with the direct admin publishing fields', async () => {
  const uid = 'direct-publisher';
  await db.doc(`users/${uid}`).set({ isAdmin: true });
  const publisher = ruleTest.authenticatedContext(uid).firestore();
  const visitor = ruleTest.authenticatedContext('no-publish-access').firestore();
  const event = { uploadDate: '2026-11-29T14:00:00Z', eventDate: '2026-12-02', seoIndexable: true };
  const published = { ...event, createdSource: 'admin' };
  await assertFails(setDoc(doc(publisher, 'events', 'no-audit-source'), event));
  await assertFails(setDoc(doc(visitor, 'events', 'not-an-admin'), published));
  await assertSucceeds(setDoc(doc(publisher, 'events', 'direct-publish'), published));
  const campaign = await request({
    eventId: 'direct-publish', action: 'create_campaign', campaign: sample,
  }, { token: adminToken });
  assert.equal(campaign.status, 201);
});

test('creates stable, distinct paid and organic links and has one bounded catalog per ad', async () => {
  const create = campaign => request({ action: 'create_campaign', campaign }, { token: adminToken });
  const duplicate = { ...sample, sourceName: '  cityapp   hurghada ', language: 'ar' };
  const pair = await Promise.all([create(sample), create(sample)]);
  assert.deepEqual(pair.map(response => response.status).sort(), [200, 201]);
  const [first, reused] = await Promise.all(pair.map(response => response.json()));
  assert.deepEqual(reused, first);
  assert.equal(first.language, 'en');
  assert.deepEqual(await (await create(duplicate)).json(), first);
  const organicResponse = await create({ ...sample, medium: 'organic', sourceName: 'جروب الحفلات على فيسبوك', language: 'ar' });
  assert.equal(organicResponse.status, 201);
  const organic = await organicResponse.json();
  assert.notEqual(first.id, organic.id);
  assert.equal(organic.language, 'ar');
  assert.equal((await create({ ...sample, name: 'a'.repeat(campaignLimits.name + 1) })).status, 400);
  assert.equal((await request({ eventId: 'inactive', action: 'create_campaign', campaign: sample }, { token: adminToken })).status, 404);
  const catalog = await db.doc(`ad_reports/${eventId}`).get();
  assert.equal(Object.keys(catalog.data().campaigns).length, 2);
});

test('updates each total once and preserves historical sources and governorates', async () => {
  const catalog = (await db.doc(`ad_reports/${eventId}`).get()).data().campaigns;
  const [campaignId] = Object.entries(catalog).find(([, item]) => item.medium === 'paid');
  for (const action of ['visit', 'whatsapp', 'phone', 'booking']) {
    assert.equal((await request({ action, source: 'unknown', campaignId })).status, 204);
  }
  for (const share of ['whatsapp', 'native', 'copy']) {
    for (const action of ['visit', 'whatsapp', 'phone', 'booking']) {
      assert.equal((await request({ action, source: 'unknown', share })).status, 204);
    }
  }
  assert.equal((await request({ action: 'visit', source: 'google' })).status, 204);
  const latest = (await db.doc(`ad_reports/${eventId}/days/${day}`).get()).data();
  assert.equal(latest.facebook_paid_visit, 1);
  assert.equal(latest.user_share_visit, 3);
  assert.equal(latest.google_visit, 1);
  assert.equal(latest.facebook_paid_whatsapp, 1);
  assert.equal(latest.user_share_whatsapp, 3);
  assert.deepEqual(latest.campaignCounts[campaignId], { visit: 1, whatsapp: 1, phone: 1, booking: 1 });
  assert.deepEqual(latest.shareCounts.copy, { visit: 1, whatsapp: 1, phone: 1, booking: 1 });
  assert.deepEqual(latest.regions, { facebook_paid: { C: 1 }, user_share: { C: 3 }, google: { C: 1 } });
  assert.equal((await db.collection(`ad_reports/${eventId}/days`).get()).size, 3);
  const report = await (await request({ action: 'summary', days: 7 }, { token: adminToken })).json();
  assert.equal(report.totals.facebook_paid_visit, 4);
  assert.equal(report.totals.google_whatsapp, 2);
  assert.equal(report.totals.facebook_unknown_visit, undefined);
  assert.deepEqual(report.regions.facebook_paid, { C: 1, GZ: 2 });
  assert.equal(report.campaignCounts[campaignId].visit, 1);
  assert.equal(report.shareCounts.native.visit, 1);
  const month = await (await request({ action: 'summary', days: 30 }, { token: adminToken })).json();
  assert.equal(month.totals.facebook_unknown_visit, 5);
});

test('rejects forged and cross-ad campaign IDs and excludes crawlers and preview writes', async () => {
  const campaignId = Object.keys((await db.doc(`ad_reports/${eventId}`).get()).data().campaigns)[0];
  const body = { action: 'visit', source: 'google' };
  const latest = db.doc(`ad_reports/${eventId}/days/${day}`);
  const old = (await latest.get()).data();
  const catalog = (await db.doc(`ad_reports/${eventId}`).get()).data();
  assert.equal((await request({ ...body, campaignId: 'f'.repeat(32) })).status, 422);
  assert.equal((await request({ ...body, campaignId: 'bad' })).status, 422);
  assert.equal((await request({ ...body, eventId: secondEvent, campaignId })).status, 422);
  assert.equal((await request({ ...body, campaignId, share: 'copy' })).status, 400);
  assert.equal((await request({ ...body, share: 'unsupported' })).status, 400);
  assert.equal((await request({ ...body, source: 'user_share' })).status, 400);
  assert.equal((await request(body, { headers: {} })).status, 403);
  assert.equal((await request(body, { headers: { ...publicHeaders, 'user-agent': 'facebookexternalhit/1.1' } })).status, 204);
  assert.equal((await request(body, { headers: { ...publicHeaders, 'sec-purpose': 'prefetch' } })).status, 204);
  assert.equal((await request(body, { preview: true })).status, 204);
  assert.equal((await request({ action: 'create_campaign', campaign: { ...sample, name: 'preview' } }, { preview: true, token: adminToken })).status, 503);
  assert.deepEqual((await latest.get()).data(), old);
  assert.deepEqual((await db.doc(`ad_reports/${eventId}`).get()).data(), catalog);
  assert.equal((await db.doc(`ad_reports/${secondEvent}/days/${day}`).get()).exists, false);
});

test('rejects replayed requests and incompatible request metadata before writing', async () => {
  const reportPath = db.doc(`ad_reports/${eventId}/days/${day}`);
  const before = (await reportPath.get()).data().google_visit;
  const browser = {
    ...publicHeaders, origin: `http://127.0.0.1:${server.address().port}`,
    'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty',
  };
  const body = { action: 'visit', source: 'google', requestId: randomUUID() };
  const duplicate = await Promise.all([request(body, { headers: browser }), request(body, { headers: browser })]);
  assert.deepEqual(duplicate.map(response => response.status).sort(), [204, 409]);
  assert.equal((await request(body, { headers: browser })).status, 409);
  assert.equal((await request({ ...body, requestId: 'invalid' }, { headers: browser })).status, 400);
  assert.equal((await request({ ...body, requestId: randomUUID() }, { headers: { ...browser, origin: 'https://example.test' } })).status, 403);
  const navigationStatus = await new Promise((resolve, reject) => {
    const navigation = sendRawRequest(`${browser.origin}/api/ad-report`, {
      method: 'POST',
      headers: { ...browser, 'sec-fetch-mode': 'navigate', 'Content-Type': 'application/json' },
    }, response => {
      response.resume();
      resolve(response.statusCode);
    });
    navigation.on('error', reject);
    navigation.end(JSON.stringify({ eventId, ...body }));
  });
  assert.equal(navigationStatus, 403);
  assert.equal((await request(body, { headers: { ...browser, 'sec-fetch-dest': 'image' } })).status, 403);
  assert.equal((await request({ ...body, requestId: randomUUID() }, { headers: { ...browser, 'user-agent': 'HeadlessChrome/148.0' } })).status, 204);
  assert.equal((await reportPath.get()).data().google_visit, before + 1);
});

test('sixty campaign records cap new manual campaigns and leave visit counting independent', async () => {
  assert.equal(campaignLimits.count, 60);
  const catalogs = Object.fromEntries(Array.from({ length: campaignLimits.count }, (_, i) => [i.toString(16).padStart(32, '0'), sample]));
  await db.doc(`ad_reports/${secondEvent}`).set({ campaigns: catalogs });
  const response = await request({ eventId: secondEvent, action: 'create_campaign', campaign: sample }, { token: adminToken });
  assert.equal(response.status, 409);
  for (let i = 0; i < 61; i++) {
    const view = { eventId: secondEvent, action: 'visit', source: 'google', requestId: randomUUID() };
    assert.equal((await request(view)).status, 204);
    assert.equal((await request({ ...view, requestId: randomUUID(), share: 'whatsapp' })).status, 204);
  }
  const counts = (await db.doc(`ad_reports/${secondEvent}/days/${day}`).get()).data();
  assert.equal(counts.google_visit, 61);
  assert.equal(counts.shareCounts.whatsapp.visit, 61);
});
