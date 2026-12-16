import { normalizeAdContent } from '../shared/adLanguage.js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { request as sendRawRequest } from 'node:http';
import test, { after, before } from 'node:test';
import express from 'express';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteDoc, doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { admin } from '../api/_lib/firebaseAdmin.js';
import { createAdCleanupHandler } from '../api/_lib/handlers/cleanup-expired-ads.js';
import { createAdChangeRequestsHandler } from '../api/_lib/handlers/ad-change-requests.js';
import bookings from '../api/_lib/handlers/bookings.js';
import { dayMs } from '../shared/eventExpiry.js';
import { makeAdMediaPublicId } from '../api/_lib/lifecycleMedia.js';
import previewHandler, { createAdReportHandler } from '../api/_lib/handlers/ad-report.js';
import { createMarketingRedirectHandler } from '../api/_lib/handlers/marketing-redirect.js';
import eventPage from '../api/_lib/handlers/og-event.js';
import { createAdReportSession } from '../shared/adReportSession.js';
import { campaignLimits, linkAttribution, marketingLink, shortMarketingLink } from '../shared/adReporting.js';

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
  const active = { eventDate: '2099-12-02', mediaUrl: 'https://example.test/poster.jpg', seoIndexable: true, createdSource: 'admin' };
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
  http.all('/r/:code', createMarketingRedirectHandler());
  http.get('/e/:event', (req, res) => eventPage({ query: { ...req.query, event: req.params.event }, headers: req.headers }, res));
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
  for (const body of [summary, create, { action: 'delete_campaign', campaignId: 'a'.repeat(32) }, { action: 'disable_share', share: 'whatsapp' }]) {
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
  const content = normalizeAdContent('both', {
    titleAr: 'حفل محلي', descriptionAr: 'تفاصيل الحفل', titleEn: 'Local Ad', descriptionEn: 'Ad details',
  });
  const event = { ...content, uploadDate: '2026-11-29T14:00:00Z', eventDate: '2099-12-02', mediaUrl: 'https://example.test/poster.jpg', seoIndexable: true };
  const published = { ...event, createdSource: 'admin', eventEndDate: event.eventDate };
  await assertFails(setDoc(doc(publisher, 'events', 'missing-end-date'), { ...event, createdSource: 'admin' }));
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
  assert.equal((await request({ ...body, campaignId: 'f'.repeat(32) })).status, 410);
  assert.equal((await request({ ...body, campaignId: 'bad' })).status, 422);
  assert.equal((await request({ ...body, eventId: secondEvent, campaignId })).status, 410);
  assert.equal((await request({ ...body, campaignId, share: 'copy' })).status, 400);
  assert.equal((await request({ ...body, share: 'unsupported' })).status, 400);
  assert.equal((await request({ ...body, source: 'user_share' })).status, 400);
  assert.equal((await request(body, { headers: {} })).status, 403);
  assert.equal((await request(body, { headers: { ...publicHeaders, 'user-agent': 'facebookexternalhit/1.1' } })).status, 403);
  assert.equal((await request(body, { headers: { ...publicHeaders, 'sec-purpose': 'prefetch' } })).status, 403);
  assert.equal((await request(body, { preview: true })).status, 503);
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
  assert.equal((await request({ ...body, requestId: randomUUID() }, { headers: { ...browser, 'user-agent': 'HeadlessChrome/148.0' } })).status, 403);
  assert.equal((await reportPath.get()).data().google_visit, before + 1);
});

test('same-origin WebView requests count for guests and regular accounts while admin requests are excluded', async () => {
  const daily = db.doc(`ad_reports/${eventId}/days/${day}`);
  const before = (await daily.get()).data().shareCounts.copy;
  const origin = `http://127.0.0.1:${server.address().port}`;
  const headers = { origin, 'user-agent': 'Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Mobile/15E148' };
  const send = async (payload, token, overrides) => request(
    { ...payload, requestId: randomUUID() }, { token, headers: { ...headers, ...overrides } },
  );
  const session = createAdReportSession(undefined, async payload => (
    await send(payload, payload.action === 'visit' ? undefined : visitorToken)
  ).status);
  const attribution = linkAttribution('?utm_source=copy&utm_medium=share');
  for (const action of ['visit', 'visit', 'phone', 'whatsapp', 'booking']) {
    await session(eventId, action, 'unknown', attribution);
  }
  const payload = { action: 'phone', source: 'unknown', ...attribution };
  const blocked = await send(payload, adminToken);
  assert.equal(blocked.status, 403);
  assert.equal((await blocked.json()).error, 'ADMIN_EXCLUDED');
  assert.equal((await send(payload, 'invalid-token')).status, 401);
  assert.equal((await send(payload, undefined, { origin: 'https://foreign.example' })).status, 403);
  assert.equal((await send(payload, undefined, { 'sec-fetch-site': 'cross-site' })).status, 403);
  const summary = await (await request({ action: 'summary' }, { token: adminToken })).json();
  for (const action of ['visit', 'phone', 'whatsapp', 'booking']) {
    assert.equal(summary.shareCounts.copy[action], before[action] + 1);
  }
  assert.deepEqual(summary.shareCounts.copy, (await daily.get()).data().shareCounts.copy);
});

test('sixty campaign records cap new manual campaigns and leave visit counting independent', async () => {
  assert.equal(campaignLimits.count, 60);
  const catalogs = Object.fromEntries(Array.from({ length: campaignLimits.count }, (_, i) => [
    i.toString(16).padStart(32, '0'), { ...sample, platformName: '', name: `Campaign ${i}` },
  ]));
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
  const remove = { eventId: secondEvent, action: 'delete_campaign', campaignId: Object.keys(catalogs)[0] };
  assert.equal((await request(remove, { token: adminToken })).status, 200);
  assert.equal((await request({ eventId: secondEvent, action: 'create_campaign', campaign: sample }, { token: adminToken })).status, 201);
});

async function openShortLink(id, query = '', method = 'GET') {
  const path = new URL(shortMarketingLink('https://cityeve.online', id)).pathname;
  return fetch(`http://127.0.0.1:${server.address().port}${path}${query}`, { method, redirect: 'manual' });
}

test('an existing campaign resolves to its original tracked URL and counts results through the current tracker', async () => {
  const reportRef = db.doc(`ad_reports/${eventId}`);
  const beforeCatalog = (await reportRef.get()).data();
  const [id, campaign] = Object.entries(beforeCatalog.campaigns).find(([, entry]) => entry.medium === 'paid');
  const counters = reportRef.collection('days').doc(day);
  const beforeCounts = (await counters.get()).data().campaignCounts[id];
  const longLink = new URL(marketingLink('https://cityeve.online', eventId, { ...campaign, id }));
  const response = await openShortLink(id, '?fbclid=test-click&utm_content=creative&lang=ar&utm_source=other&ce_campaign=spoof&url=https://example.com');
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('x-robots-tag'), 'noindex');
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const location = response.headers.get('location');
  assert.ok(location.startsWith('/e/'));
  const destination = new URL(location, longLink.origin);
  const expected = new URL(longLink);
  expected.searchParams.set('fbclid', 'test-click');
  expected.searchParams.set('utm_content', 'creative');
  assert.equal(destination.href, expected.href);
  const lookup = await openShortLink(id, '', 'HEAD');
  assert.equal(lookup.status, 302);
  assert.equal(lookup.headers.get('location'), longLink.pathname + longLink.search);
  assert.deepEqual((await reportRef.get()).data(), beforeCatalog);
  assert.deepEqual((await counters.get()).data().campaignCounts[id], beforeCounts);

  const attribution = linkAttribution(destination.search);
  assert.deepEqual(attribution, linkAttribution(longLink.search));
  const send = createAdReportSession(undefined, async payload => (await request(payload)).status);
  await send(eventId, 'visit', 'unknown', attribution);
  await send(eventId, 'visit', 'unknown', linkAttribution(longLink.search));
  await send(eventId, 'whatsapp', 'unknown', attribution);
  const afterCounts = (await counters.get()).data().campaignCounts[id];
  assert.equal(afterCounts.visit, beforeCounts.visit + 1);
  assert.equal(afterCounts.whatsapp, beforeCounts.whatsapp + 1);
});

test('malformed and ambiguous short links do not redirect, and valid links retain the event route', async () => {
  const nonexistentId = 'c'.repeat(32);
  assert.equal((await openShortLink(nonexistentId)).status, 404);
  const malformed = await fetch(`http://127.0.0.1:${server.address().port}/r/invalid`, { redirect: 'manual' });
  assert.equal(malformed.status, 404);
  assert.equal(malformed.headers.get('location'), null);
  assert.equal((await openShortLink(nonexistentId, '', 'POST')).status, 405);
  const endedId = 'd'.repeat(32);
  const deletedId = 'e'.repeat(32);
  const campaign = { ...sample, createdAt: 1, language: 'ar' };
  await db.doc('events/ended-short-link').set({ seoIndexable: true, eventDate: '2026-11-02' });
  await db.doc('ad_reports/ended-short-link').set({ campaigns: { [endedId]: campaign } });
  await db.doc('ad_reports/deleted-short-link').set({ campaigns: { [deletedId]: campaign } });
  const ended = await openShortLink(endedId);
  const deleted = await openShortLink(deletedId);
  assert.match(ended.headers.get('location'), /^\/e\/ended-short-link\?/);
  assert.match(deleted.headers.get('location'), /^\/e\/deleted-short-link\?/);
  assert.equal(new URL(ended.headers.get('location'), 'https://cityeve.online').searchParams.get('lang'), 'ar');

  await db.doc('ad_reports/overlapping-short-link').set({ campaigns: { [endedId]: campaign } });
  const ambiguous = await openShortLink(endedId);
  assert.equal(ambiguous.status, 404);
  assert.equal(ambiguous.headers.get('location'), null);
});

test('deleting a campaign erases its counts and both links, preserves unrelated counts and frees the slot', async () => {
  const report = db.doc(`ad_reports/${eventId}`);
  const daily = report.collection('days').doc(day);
  const catalog = (await report.get()).data().campaigns;
  const [id, entry] = Object.entries(catalog).find(([, campaign]) => campaign.medium === 'paid');
  const [otherId] = Object.entries(catalog).find(([, campaign]) => campaign.medium === 'organic');
  const remove = { action: 'delete_campaign', campaignId: id };
  const before = (await daily.get()).data();
  const legacy = report.collection('days').doc('2026-11-28');
  await legacy.set({ campaignCounts: { [id]: { visit: 1 } } }, { merge: true });
  const legacyBefore = (await legacy.get()).data();
  assert.equal((await request(remove, { preview: true, token: adminToken })).status, 503);
  assert.equal((await request({ ...remove, campaignId: 'invalid' }, { token: adminToken })).status, 400);
  assert.equal((await request({ ...remove, eventId: secondEvent }, { token: adminToken })).status, 200);
  assert.equal((await openShortLink(id)).status, 302);
  const longPath = new URL(marketingLink('https://cityeve.online', eventId, { ...entry, id }));
  assert.equal((await request(remove, { token: adminToken })).status, 200);
  assert.equal((await request(remove, { token: adminToken })).status, 200);
  assert.equal((await openShortLink(id)).status, 404);
  assert.equal((await openShortLink(otherId)).status, 302);
  const landing = await fetch(`http://127.0.0.1:${server.address().port}${longPath.pathname}${longPath.search}`);
  assert.equal(landing.status, 410);
  assert.equal(landing.headers.get('x-robots-tag'), 'noindex');
  assert.match(await landing.text(), /Link unavailable/);
  for (const action of ['visit', 'whatsapp', 'phone', 'booking']) {
    assert.equal((await request({ action, source: 'unknown', campaignId: id })).status, 410);
  }
  const after = (await daily.get()).data();
  assert.equal(after.campaignCounts?.[id], undefined);
  assert.equal(after.campaignRegions?.[id], undefined);
  assert.deepEqual(after.shareCounts, before.shareCounts);
  for (const action of ['visit', 'whatsapp', 'phone', 'booking']) {
    assert.equal(after[`facebook_paid_${action}`] || 0,
      before[`facebook_paid_${action}`] - before.campaignCounts[id][action]);
  }
  assert.equal(after.regions?.facebook_paid?.C, undefined);
  const legacyAfter = (await legacy.get()).data();
  assert.equal(legacyAfter.campaignCounts?.[id], undefined);
  assert.equal(legacyAfter.facebook_paid_visit, legacyBefore.facebook_paid_visit - 1);
  assert.deepEqual(legacyAfter.regions, legacyBefore.regions);
  const summary = await (await request({ action: 'summary' }, { token: adminToken })).json();
  assert.deepEqual(summary.campaigns.map(campaign => campaign.id), [otherId]);
  assert.equal(summary.totals.facebook_paid_visit, legacyBefore.facebook_paid_visit - 1);

  const replacement = await request({ action: 'create_campaign', campaign: sample }, { token: adminToken });
  assert.equal(replacement.status, 201);
  const newCampaign = await replacement.json();
  assert.notEqual(newCampaign.id, id);
  assert.equal((await openShortLink(newCampaign.id)).status, 302);
  assert.equal((await openShortLink(id)).status, 404);
});

test('campaign cleanup spans multiple pages and resumes a previously revoked link', async () => {
  const id = 'a7'.repeat(16);
  const report = db.doc('ad_reports/paginated-delete');
  const counters = report.collection('days');
  await report.set({ campaigns: { [id]: { ...sample, createdAt: 1, deleting: true, deleteCursor: '2025-01-01' } } });
  const seed = db.batch();
  for (let offset = 1; offset <= 102; offset++) {
    const date = new Date(Date.UTC(2025, 0, 1 + offset)).toISOString().slice(0, 10);
    seed.set(counters.doc(date), {
      facebook_paid_phone: 3,
      campaignCounts: { [id]: { phone: 1 } },
      google_visit: 2,
    });
  }
  await seed.commit();
  assert.equal((await openShortLink(id)).status, 404);
  assert.equal((await request({ eventId: report.id, campaignId: id, action: 'phone', source: 'unknown' })).status, 410);
  const result = await request({ eventId: report.id, campaignId: id, action: 'delete_campaign' }, { token: adminToken });
  assert.equal(result.status, 200);
  assert.equal((await report.get()).data().campaigns[id], undefined);
  const days = await counters.get();
  assert.equal(days.size, 102);
  for (const daily of days.docs) {
    assert.equal(daily.get('facebook_paid_phone'), 2);
    assert.equal(daily.get('google_visit'), 2);
    assert.equal(daily.get('campaignCounts')[id], undefined);
  }
});

test('disabling an automatic sharing method stops its links and counters for this ad only', async () => {
  const settings = { action: 'disable_share', share: 'whatsapp' };
  const daily = db.doc(`ad_reports/${eventId}/days/${day}`);
  assert.equal((await request(settings, { preview: true, token: adminToken })).status, 503);
  assert.equal((await request({ ...settings, share: 'bad' }, { token: adminToken })).status, 400);
  assert.equal((await request(settings, { token: adminToken })).status, 200);
  const before = (await daily.get()).data();
  const landing = await fetch(`http://127.0.0.1:${server.address().port}/e/${eventId}?utm_source=whatsapp&utm_medium=share`);
  assert.equal(landing.status, 410);
  for (const action of ['visit', 'whatsapp', 'phone', 'booking']) {
    assert.equal((await request({ action, source: 'unknown', share: 'whatsapp' })).status, 410);
  }
  assert.deepEqual((await daily.get()).data(), before);
  const summary = await (await request({ action: 'summary' }, { token: adminToken })).json();
  assert.deepEqual(summary.disabledShares, ['whatsapp']);
  assert.deepEqual(summary.shareCounts.whatsapp, before.shareCounts.whatsapp);
  assert.equal((await request({ action: 'visit', source: 'unknown', share: 'copy' })).status, 204);
  assert.equal((await request({ action: 'visit', source: 'unknown', share: 'whatsapp', eventId: secondEvent })).status, 204);
  assert.equal((await request({ action: 'visit', source: 'google' })).status, 204);
});


test('a regular account cannot grant itself admin access to overwrite the renewal or purge schedule', async () => {
  const uid = 'archive-rules-visitor';
  const client = ruleTest.authenticatedContext(uid, { email: 'visitor@example.test', email_verified: true }).firestore();
  const profile = doc(client, 'users', uid);
  await assertFails(setDoc(profile, { isAdmin: true }));
  await assertSucceeds(setDoc(profile, { isAdmin: false, name: 'Visitor' }));
  await assertFails(setDoc(profile, { isAdmin: true }, { merge: true }));
  await assertSucceeds(setDoc(profile, { name: 'Updated' }, { merge: true }));
  await assertFails(setDoc(doc(client, 'events', eventId), { renewalRequestId: 'forged', lifecycleDueAt: '2026-01-01' }, { merge: true }));
});

test('advertisers cannot bypass withdrawal or edit a request once cleanup owns it', async () => {
  const uid = 'owner-withdrawal-rules';
  const client = ruleTest.authenticatedContext(uid, { email: 'owner@example.test' }).firestore();
  const id = 'owner-withdrawal-rules';
  const submission = doc(client, 'ad_submissions', id);
  const content = normalizeAdContent('en', { titleEn: 'Local Ad', descriptionEn: 'Local details' });
  const pending = { ...content, advertiserId: uid, status: 'pending' };
  await assertFails(setDoc(submission, pending));
  await assertFails(setDoc(submission, { ...pending, eventData: { ...content, eventEndDate: '2099-02-31' } }));
  await assertSucceeds(setDoc(submission, { ...pending, eventData: { ...content, eventEndDate: '2099-12-02' } }));
  await assertFails(updateDoc(submission, { 'eventData.eventEndDate': '' }));
  await assertFails(deleteDoc(submission));
  await assertFails(updateDoc(submission, { titleEn: 'Edited before withdrawal' }));
  await assertSucceeds(updateDoc(submission, { titleEn: 'Edited before withdrawal', 'eventData.titleEn': 'Edited before withdrawal' }));
  const serverSubmission = db.doc(`ad_submissions/${id}`);
  await serverSubmission.update({ rejectionPurgeStarted: true });
  await assertFails(updateDoc(submission, { titleEn: 'Edited during withdrawal' }));
  await serverSubmission.update({ status: 'approved', eventRef: 3900, rejectionPurgeStarted: false });
  await assertFails(updateDoc(submission, { status: 'pending', eventRef: 3901, mediaChangeRequest: true }));
  await assertFails(updateDoc(submission, { status: 'pending' }));
  await assertSucceeds(updateDoc(submission, { status: 'pending', mediaChangeRequest: true }));
  await assertFails(updateDoc(submission, { mediaChangeRequest: false }));
  await serverSubmission.delete();
});

test('authorized lifecycle cron deletes a verified event and all its reports, without trusting submitted expiry or media', async () => {
  // Leave the rest of the suite's fixtures alone: this fixture exercises the new worker's due query.
  await db.doc('ad_lifecycle_state/discovery').set({ version: 3, done: true });
  const archivedId = 'archived-report-fixture';
  const activeId = 'active-archive-fixture';
  const event = db.doc(`events/${archivedId}`);
  const active = db.doc(`events/${activeId}`);
  const report = db.doc(`ad_reports/${archivedId}`);
  const submission = db.doc('ad_submissions/verified-archive');
  const forged = db.doc('ad_submissions/forged-archive');
  const expiring = db.doc('ad_submissions/verified-expiry');
  const campaignId = 'a9'.repeat(16);
  const action = { eventId: archivedId, action: 'phone', source: 'unknown' };
  const cloudinary = { cloudName: 'isolated-cloud', secret: 'isolated-provider', ownershipSecret: 'isolated-ownership-key-01234567890123456789' };
  const poster = makeAdMediaPublicId('ad', submission.id, cloudinary.ownershipSecret);
  const retiredReceipt = makeAdMediaPublicId('ad-receipt', submission.id, cloudinary.ownershipSecret);
  await event.set({
    isArchived: true, archiveExpiresAt: '2026-10-01', archiveSubmissionId: submission.id,
    mediaUrl: `https://res.cloudinary.com/isolated-cloud/image/upload/v123/${poster}.jpg`, lifecycleDueAt: '2026-10-16T00:00:00.000Z',
  });
  await active.set({ adExpiresAt: '2099-01-01', createdSource: 'admin' });
  await db.doc('events/expiry-fixture').set({ adSubmissionId: expiring.id, adExpiresAt: '2026-11-25', lifecycleDueAt: '2026-11-25T00:00:00.000Z' });
  await expiring.set({ status: 'approved', eventData: { id: 'expiry-fixture' } });
  await submission.set({ status: 'archived', eventData: { id: archivedId }, mediaUrl: 'forged-media', advertiserId: 'receipt-owner',
    retiredReceiptUrls: [`https://res.cloudinary.com/isolated-cloud/image/upload/v123/${retiredReceipt}.jpg`] });
  await forged.set({ status: 'archived', eventData: { id: 'unrelated-event' }, archivedAt: '2026-10-01' });
  await report.set({ campaigns: { [campaignId]: { ...sample, createdAt: 1 } } });
  await report.collection('public').doc('views').set({ delta: 12 });
  await report.collection('days').doc('2026-11-28').set({ google_visit: 1 });
  await report.collection('days').doc(day).set({ google_visit: 2 });
  const profile = db.doc('users/purge-test-ad-link');
  await profile.set({ likedEventIds: [archivedId, activeId], bookedEventIds: [archivedId] });
  const ticketScope = db.doc('booking_ticket_scopes/purge-test-old-ticket');
  await ticketScope.set({ eventId: archivedId, bookingOccurrenceId: 'past-schedule' });

  const media = [];
  let mediaAvailable = false;
  let jobTime = Date.parse('2026-11-29');
  const cleanup = createAdCleanupHandler({
    getDb: () => db, canWrite: () => true, getMediaConfig: () => cloudinary, clock: () => jobTime,
    removeMedia: async asset => {
      media.push(asset.publicId);
      if (!mediaAvailable) throw new Error('PROVIDER_FAILURE');
    },
  });
  const previousSecret = process.env.CRON_SECRET;
  process.env.CRON_SECRET = 'isolated-test';
  const res = { setHeader() {}, status(code) { this.code = code; return this; }, json(body) { return body; } };
  try {
    await cleanup({ method: 'GET', headers: {} }, res);
    assert.equal(res.code, 401);
    const authorized = { method: 'GET', headers: { authorization: 'Bearer isolated-test' } };
    const firstRun = await cleanup(authorized, res);
    assert.equal(firstRun.renewal, 1);
    assert.equal(firstRun.failed, 1);
    assert.equal((await event.get()).get('adPurgeStarted'), true);
    assert.equal((await report.get()).exists, true);
    mediaAvailable = true;
    jobTime += dayMs;
    const result = await cleanup(authorized, res);
    assert.equal(res.code, 200);
    assert.equal(result.purged, 1);
    assert.equal(result.failed ?? 0, 0);
  } finally {
    if (previousSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previousSecret;
  }
  assert.deepEqual(media, [poster, poster, retiredReceipt]);
  assert.deepEqual((await profile.get()).get('likedEventIds'), [activeId]);
  assert.deepEqual((await profile.get()).get('bookedEventIds'), []);
  assert.equal((await ticketScope.get()).exists, false);
  assert.equal((await event.get()).exists, false);
  assert.equal((await submission.get()).exists, false);
  assert.equal((await active.get()).exists, true);
  assert.equal((await forged.get()).exists, true);
  assert.equal((await expiring.get()).get('status'), 'approved');
  assert.equal((await report.get()).exists, false);
  assert.equal((await report.collection('days').get()).empty, true);
  assert.equal((await report.collection('public').doc('views').get()).exists, false);
  assert.equal((await db.doc(`ad_reports/${eventId}`).get()).exists, true);
  assert.equal((await openShortLink(campaignId)).status, 404);
  assert.equal((await request({ ...action, campaignId })).status, 410);
  assert.equal((await request(action)).status, 404);
  assert.equal((await report.collection('days').get()).empty, true);
});

test('concurrent renewals serialize in Firestore and cannot bypass the original cutoff', async () => {
  const published = db.doc('events/concurrent-renew-fixture');
  const submission = db.doc('ad_submissions/concurrent-renew-fixture');
  const expiry = Date.parse('2026-11-14T00:00:00Z');
  let clock = expiry + dayMs;
  await published.set({ adExpiresAt: new Date(expiry).toISOString(), creatorId: 'test-advertiser',
    adSubmissionId: submission.id, adDurationDays: 7, viewsCount: 35, eventRef: 6112,
    mediaType: 'image', mediaUrl: 'https://example.test/local-legacy-ad.jpg' });
  await submission.set({ advertiserId: 'test-advertiser', status: 'approved', eventData: { id: published.id } });
  const handler = createAdChangeRequestsHandler({ getDb: () => db, verifyUser: async req => ({ uid: req.actor }), clock: () => clock });
  const post = async (actor, body) => {
    let code;
    const result = await handler({ method: 'POST', body, actor }, {
      status(value) { code = value; return this; }, json(value) { return value; },
    });
    return { code, result };
  };
  const body = { targetId: submission.id, requestType: 'renew', proposedData: {
    adType: 'free', contentLangMode: 'en', phone: '01012345678', pricing: { days: 7, total: 0 },
    eventData: { category: 'party', subcategory: 'latin-party', eventDate: '2027-02-02', eventEndDate: '2027-02-02', titleEn: 'Future event',
      descriptionEn: 'Details for future event', mediaType: 'image', mediaUrl: 'https://example.test/local-legacy-ad.jpg' },
  } };
  const [first, second] = await Promise.all([post('test-advertiser', body), post('test-advertiser', body)]);
  assert.equal(first.code, 200);
  assert.equal(second.code, 200);
  assert.equal(first.result.id, second.result.id);
  assert.equal((await db.collection('ad_change_requests').where('targetId', '==', submission.id).get()).size, 1);
  const requestId = first.result.id;
  clock = expiry + 15 * dayMs;
  assert.equal((await post('test-advertiser', body)).code, 409);
  const approval = { action: 'review', decision: 'approve', requestId };
  assert.equal((await post('test-advertiser', approval)).code, 403);
  await db.doc('users/renew-test-admin').set({ isAdmin: true });
  assert.equal((await post('renew-test-admin', approval)).code, 200);
  const result = await published.get();
  assert.equal(result.get('viewsCount'), 0);
  assert.ok(result.get('edition'));
  assert.equal(result.get('eventRef'), 6112);
  assert.equal(Date.parse(result.get('adExpiresAt')), clock + 7 * dayMs);
  assert.equal(result.get('renewalRequestId'), null);
});


test('new ad references serialize in the Firestore emulator and survive retries', async () => {
  const prefix = 'reference-' + randomUUID().slice(0, 8);
  const previous = db.doc(`events/${prefix}-old`);
  await previous.set({ eventRef: '7281' });
  const owner = 'reference-test-admin';
  await db.doc(`users/${owner}`).set({ isAdmin: true });
  const handler = createAdChangeRequestsHandler({ getDb: () => db, verifyUser: async req => ({ uid: req.actor }) });
  const send = async (key, actor = owner) => {
    let status;
    const body = await handler({ actor, method: 'POST', body: { action: 'reserve-reference', eventId: `${prefix}-${key}` } }, {
      status(value) { status = value; return this; }, json(value) { return value; },
    });
    return { status, body };
  };
  const results = await Promise.all([send('one'), send('two'), send('one'), send('old'), send('denied', 'regular')]);
  assert.equal(results[4].status, 403);
  assert.equal(results[0].status, 200);
  assert.deepEqual(new Set([results[0].body.eventRef, results[1].body.eventRef]), new Set([7282, 7283]));
  assert.equal(results[0].body.eventRef, results[2].body.eventRef);
  assert.equal(results[3].body.eventRef, 7281);
  assert.equal((await previous.get()).get('eventRef'), '7281');
});

test('booking uses the earlier cutoff and leaves an active event bookable', async () => {
  const base = { showBookingButton: true, category: 'party', eventDate: '2099-01-01', adExpiresAt: '2099-12-01',
    mediaUrl: 'https://example.test/poster.jpg', titleEn: 'Booking test' };
  await Promise.all([
    db.doc('events/booking-active').set(base),
    db.doc('events/booking-event-ended').set({ ...base, eventDate: '2025-01-01' }),
    db.doc('events/booking-publish-ended').set({ ...base, adExpiresAt: '2025-01-01' }),
    db.doc('events/booking-paused').set({ ...base, isPaused: true }),
  ]);
  for (const suffix of ['active', 'event-ended', 'publish-ended', 'paused']) {
    const id = `booking-${suffix}`;
    let status;
    await bookings({ method: 'POST', headers: { authorization: `Bearer ${visitorToken}` }, body: {
      booking: { id, eventId: id, numberOfIndividuals: 1, userName: 'Visitor', bookingMode: 'name_only' },
    } }, { status(value) { status = value; return this; }, json(value) { return value; } });
    assert.equal((await db.doc(`bookings/${id}`).get()).exists, suffix === 'active');
    assert.equal(suffix === 'active' ? status >= 200 && status < 300 : status === 409, true);
  }
});


test('a new occurrence rejects previous tickets and forged occurrence fields while its own ticket can check in', async () => {
  const eventId = 'renewed-occurrence-test';
  const occurrence = 'novel-schedule';
  const owner = (await admin.auth(app).getUserByEmail('visitor@example.test')).uid;
  await db.doc(`events/${eventId}`).set({ showBookingButton: true, bookingOccurrenceId: occurrence, eventDate: '2099-01-01', eventRef: 4451, mediaUrl: 'https://example.test/poster.jpg' });
  await db.doc('bookings/previous-ticket').set({ eventId, userId: owner, status: 'approved' });
  const call = async body => {
    let code;
    const result = await bookings({ method: 'POST', headers: { authorization: `Bearer ${visitorToken}` }, body }, {
      status(value) { code = value; return this; }, json(value) { return value; },
    });
    return { code, result };
  };
  const checkin = { action: 'check-in', bookingId: 'previous-ticket', eventId, bookingOccurrenceId: occurrence };
  assert.equal((await call(checkin)).result.error, 'TICKET_OTHER_OCCURRENCE');
  await db.doc('bookings/previous-ticket').update({ bookingOccurrenceId: occurrence });
  assert.equal((await call(checkin)).result.error, 'TICKET_OTHER_OCCURRENCE');
  const booking = { id: 'actual-renewed-ticket', eventId, numberOfIndividuals: 1, userName: 'Visitor', bookingMode: 'name_only' };
  assert.equal((await call({ booking })).code, 409);
  assert.equal((await call({ booking: { ...booking, bookingOccurrenceId: occurrence } })).code, 200);
  assert.equal((await db.doc(`booking_ticket_scopes/${booking.id}`).get()).get('bookingOccurrenceId'), occurrence);
  const client = ruleTest.authenticatedContext(owner).firestore();
  await assertFails(setDoc(doc(client, 'booking_ticket_scopes', 'previous-ticket'), { eventId, bookingOccurrenceId: occurrence }));
  await db.doc(`bookings/${booking.id}`).update({ status: 'approved' });
  assert.equal((await call({ ...checkin, bookingId: booking.id, bookingOccurrenceId: '' })).result.error, 'TICKET_OTHER_OCCURRENCE');
  assert.equal((await call({ ...checkin, bookingId: booking.id })).result.alreadyCheckedIn, false);
  assert.equal((await call({ ...checkin, bookingId: booking.id })).result.alreadyCheckedIn, true);
  assert.equal((await db.doc('bookings/previous-ticket').get()).get('attended'), undefined);
});
