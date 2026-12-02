import assert from 'node:assert/strict';
import test, { before, after } from 'node:test';
import express from 'express';
import { createServer } from 'vite';
import { admin } from '../api/_lib/firebaseAdmin.js';
import { createAdChangeRequestsHandler } from '../api/_lib/handlers/ad-change-requests.js';
import { createAdCleanupHandler } from '../api/_lib/handlers/cleanup-expired-ads.js';
import { makeAdMediaPublicId, parseCloudinaryAsset, isOwnedAdMedia } from '../api/_lib/lifecycleMedia.js';
import { signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { doc, updateDoc, getDoc } from 'firebase/firestore';

// Refuse to run against any real Firebase project or remotely hosted emulator.
if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8185' || process.env.FIREBASE_AUTH_EMULATOR_HOST !== '127.0.0.1:9195') {
  throw new Error('Run npm run qa:ads with the local demo emulators');
}
const projectId = 'demo-cityeve-ad-reports';
const mediaConfig = { cloudName: 'isolated-cloud', secret: 'local-qa-only' };
const password = 'Isolated-QA-2026';
const nativeFetch = globalThis.fetch;
let sdk, review, changes, vite, server, database, adminApp;
const accounts = {};
const removedAssets = [];
let clock = Date.now();
let validationRequests = 0;
const publications = new Map();

async function login(role) {
  await signOut(sdk.auth);
  await signInWithEmailAndPassword(sdk.auth, accounts[role].email, password);
}
function mediaFor(id, type = 'image') {
  return `https://res.cloudinary.com/${mediaConfig.cloudName}/${type}/upload/v1/${makeAdMediaPublicId('ad', id, mediaConfig.secret)}.${type === 'video' ? 'mp4' : 'jpg'}`;
}
function submission(id, type, mediaType = 'image') {
  const mediaUrl = mediaFor(id, mediaType);
  return {
    id, advertiserId: accounts.owner.uid, advertiserName: 'QA Owner', phone: '01000000000',
    titleAr: `اختبار QA ${type}`, titleEn: `QA ${type}`, descriptionAr: 'اختبار محلي', descriptionEn: 'Local test',
    category: 'party', styles: ['Salsa'], adType: type, mediaType, mediaUrl,
    adMediaPolicyVersion: 2, status: 'pending', submittedAt: new Date().toISOString(),
    pricing: { days: 7, subtotal: 0, total: 0, videoSurcharge: 0 },
    eventData: { eventDate: '2099-12-01', eventEndDate: '2099-12-02', category: 'party', mediaUrl, mediaType,
      location: { nameAr: 'اختبار', nameEn: 'QA', addressAr: 'اختبار', addressEn: 'QA', lat: 0, lng: 0, googleMapsUrl: '' },
      contact: { phone: '01000000000', whatsapp: '201000000000', organizerName: 'QA' } },
  };
}
async function api(path, body) {
  return fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await sdk.auth.currentUser.getIdToken()}` }, body: JSON.stringify(body) });
}

before(async () => {
  delete process.env.VERCEL_ENV;
  process.env.VITE_CITYEVE_LOCAL_QA = 'true';
  process.env.ADMIN_EMAIL = 'qa-admin@example.test';
  adminApp = admin.initializeApp({ projectId });
  database = admin.firestore(adminApp);
  for (const role of ['admin', 'owner', 'other']) {
    accounts[role] = await admin.auth(adminApp).createUser({ email: `qa-${role}@example.test`, password, emailVerified: true });
    await database.doc(`users/${accounts[role].uid}`).set({ isAdmin: role === 'admin', likedEventIds: [], bookedEventIds: [] });
  }
  const app = express();
  app.use(express.json());
  app.post('/api/ad-change-requests', createAdChangeRequestsHandler({ clock: () => clock, getMediaConfig: () => mediaConfig }));
  app.post('/api/cleanup-archived-ads', createAdCleanupHandler({ canWrite: () => true, clock: () => clock,
    getMediaConfig: () => mediaConfig, removeMedia: async asset => removedAssets.push(asset.key) }));
  // Only the external media provider is substituted. Tokens and asset ownership are checked.
  app.post('/api/delete-media', async (req, res) => {
    try {
      await admin.auth(adminApp).verifyIdToken(String(req.headers.authorization || '').slice(7));
      if (req.body.action !== 'validate-ad-media') return res.status(503).json({ error: 'EXTERNAL_UPLOAD_DISABLED' });
      validationRequests++;
      const valid = req.body.assets.every(asset => isOwnedAdMedia(parseCloudinaryAsset(asset.url, mediaConfig.cloudName), asset.scope, req.body.adId, mediaConfig.secret));
      return res.status(valid ? 200 : 422).json({ success: valid });
    } catch { return res.status(401).json({ error: 'UNAUTHENTICATED' }); }
  });
  server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  globalThis.fetch = (input, options) => {
    const url = new URL(String(input), `http://127.0.0.1:${server.address().port}`);
    if (!['127.0.0.1', 'localhost'].includes(url.hostname)) throw new Error(`QA_EXTERNAL_NETWORK_BLOCKED ${url.hostname}`);
    return nativeFetch(url, options);
  };
  vite = await createServer({ server: { middlewareMode: true, hmr: false }, mode: 'development', appType: 'custom' });
  sdk = await vite.ssrLoadModule('/src/lib/firebase.ts');
  review = await vite.ssrLoadModule('/src/lib/reviewAdSubmission.ts');
  changes = await vite.ssrLoadModule('/src/lib/adChangeRequests.ts');
  assert.equal(sdk.resolvedFirebaseConfig.projectId, projectId);
});

after(async () => {
  globalThis.fetch = nativeFetch;
  await vite?.close();
  await new Promise(resolve => server?.close(resolve));
  if (sdk) {
    const { terminate } = await import('firebase/firestore');
    await terminate(sdk.db);
    const { deleteApp } = await import('firebase/app');
    await deleteApp(sdk.auth.app);
  }
  await adminApp?.delete();
});

for (const type of ['free', 'standard', 'vip']) {
  test(`normal owner submission and admin approval preserve ${type} identity and media`, async () => {
    await login('owner');
    const request = submission(`qa-${type}`, type, type === 'vip' ? 'video' : 'image');
    assert.equal(await sdk.saveAdSubmissionToFirestore(request), true);
    const pending = (await database.doc(`ad_submissions/${request.id}`).get()).data();
    assert.equal(pending.status, 'pending');
    assert.equal(pending.eventRef, undefined);
    await login('admin');
    const result = await review.reviewAdSubmission(request.id, 'approve', { kind: 'new', submittedAt: request.submittedAt }, { defaultPosition: 100 });
    const saved = (await database.doc(`events/${result.event.id}`).get()).data();
    const approved = (await database.doc(`ad_submissions/${request.id}`).get()).data();
    assert.equal(saved.adType, type);
    assert.equal(saved.mediaUrl, request.mediaUrl);
    assert.equal(saved.creatorId, accounts.owner.uid);
    assert.equal(saved.adSubmissionId, request.id);
    assert.equal(approved.eventData.id, result.event.id);
    assert.equal(saved.eventRef, approved.eventRef);
    publications.set(type, result.event);
  });
}

test('admin direct publishing atomically creates its publication and approved request', async () => {
  await login('admin');
  const id = 'qa-admin-direct';
  const draft = submission(id, 'vip');
  const reference = await changes.reserveAdReference('ev-qa-admin-direct');
  const event = { ...draft.eventData, id: 'ev-qa-admin-direct', titleAr: draft.titleAr, titleEn: draft.titleEn,
    adSubmissionId: id, creatorId: accounts.admin.uid, eventRef: reference, adType: 'vip', createdSource: 'admin',
    uploadDate: new Date().toISOString(), adExpiresAt: new Date(Date.now() + 7 * 86400000).toISOString() };
  const request = { ...draft, status: 'approved', advertiserId: accounts.admin.uid, eventRef: reference, eventData: event };
  assert.equal(await sdk.saveEventToFirestore(event, { publish: true, submission: request }), true);
  assert.equal((await database.doc(`events/${event.id}`).get()).get('adType'), 'vip');
  assert.equal((await database.doc(`ad_submissions/${id}`).get()).get('eventData.id'), event.id);
  publications.set('admin', event);
});

test('repeated approval cannot create a second publication and references remain distinct', async () => {
  const pending = (await database.doc('ad_submissions/qa-free').get()).data();
  await assert.rejects(review.reviewAdSubmission('qa-free', 'approve', { kind: 'new', submittedAt: pending.submittedAt }, { defaultPosition: 100 }));
  assert.equal((await database.collection('events').get()).size, 4);
  assert.equal(new Set([...publications.values()].map(item => item.eventRef)).size, 4);
});

test('a text-only admin edit retains media and does not request media validation', async () => {
  const event = publications.get('vip');
  const before = validationRequests;
  assert.equal(await sdk.saveEventToFirestore({ ...event, titleAr: 'نص معدل QA' }), true);
  const saved = (await database.doc(`events/${event.id}`).get()).data();
  assert.equal(saved.mediaUrl, event.mediaUrl);
  assert.equal(saved.titleAr, 'نص معدل QA');
  assert.equal(validationRequests, before);
});

test('a media replacement keeps the old media for verified later cleanup', async () => {
  const event = publications.get('vip');
  const newUrl = mediaFor(event.adSubmissionId, 'video');
  assert.equal(await sdk.saveEventToFirestore({ ...event, mediaUrl: newUrl, retiredMediaUrls: [event.mediaUrl] }), true);
  const saved = (await database.doc(`events/${event.id}`).get()).data();
  assert.equal(saved.mediaUrl, newUrl);
  assert.deepEqual(saved.retiredMediaUrls, [event.mediaUrl]);
  assert.equal(removedAssets.length, 0);
});

test('administrative type changes synchronize the verified request atomically', async () => {
  await login('admin');
  const event = publications.get('standard');
  assert.equal(await sdk.saveEventToFirestore({ ...event, adType: 'vip', isFeatured: true }, { editSchedule: true }), true);
  assert.equal((await database.doc(`ad_submissions/${event.adSubmissionId}`).get()).get('adType'), 'vip');
  assert.equal((await database.doc(`ad_submissions/${event.adSubmissionId}`).get()).get('eventData.adType'), 'vip');
  assert.equal((await database.doc(`events/${event.id}`).get()).get('adType'), 'vip');
});

test('the missing-document read exception does not expose existing private requests', async () => {
  await login('other');
  assert.equal((await getDoc(doc(sdk.db, 'ad_submissions', 'qa-never-created'))).exists(), false);
  await assert.rejects(getDoc(doc(sdk.db, 'ad_submissions', 'qa-free')), error => error.code === 'permission-denied');
});

test('the scan detects a published type that differs from its approved request', async () => {
  await login('admin');
  const event = publications.get('standard');
  await database.doc(`ad_submissions/${event.adSubmissionId}`).update({ adType: 'standard' });
  const response = await api('/api/cleanup-archived-ads', { action: 'scan-all-ads' });
  assert.equal(response.status, 200);
  const entry = (await response.json()).items.find(item => item.id === event.id);
  assert.ok(entry.issues.includes('AD_TYPE_MISMATCH'));
  await database.doc(`ad_submissions/${event.adSubmissionId}`).update({ adType: 'vip' });
});

test('the real preview card renders its selected language and hides administrative controls', async () => {
  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const store = new Map([['dwm_lang_v1', 'ar'], ['dwm_user_v1', JSON.stringify({ id: accounts.admin.uid, isAdmin: true, likedEventIds: [] })]]);
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value), removeItem: key => store.delete(key),
  } });
  try {
    const { AppProvider } = await vite.ssrLoadModule('/src/context/AppContext.tsx');
    const { EventCard } = await vite.ssrLoadModule('/src/components/events/EventCard.tsx');
    const event = publications.get('free');
    const html = renderToStaticMarkup(createElement(AppProvider, null, createElement(EventCard, {
      event, isAdPreview: true, previewLanguage: 'en', onOpenMap() {}, onOpenShare() {},
    })));
    assert.match(html, /QA free/);
    assert.doesNotMatch(html, /اختبار QA free/);
    assert.doesNotMatch(html, /إرسال إشعار للمستخدمين|إظهار أدوات الإدارة/);
    assert.equal((await database.collection('notifications').get()).size, 0);
    assert.equal((await database.doc('events/preview-id').get()).exists, false);
  } finally { delete globalThis.localStorage; }
});

test('a different user cannot edit or delete another publication', async () => {
  await login('other');
  const event = publications.get('free');
  assert.equal(await sdk.saveEventToFirestore({ ...event, titleAr: 'forged' }), false);
  const response = await api('/api/cleanup-archived-ads', { action: 'set-advertiser-pause', submissionId: event.adSubmissionId, paused: true });
  assert.equal(response.status, 409);
  assert.notEqual((await database.doc(`events/${event.id}`).get()).get('titleAr'), 'forged');
});

test('owner pause and resume preserve the publication and other ads', async () => {
  await login('owner');
  const event = publications.get('free');
  for (const paused of [true, false]) {
    const response = await api('/api/cleanup-archived-ads', { action: 'set-advertiser-pause', submissionId: event.adSubmissionId, paused });
    assert.equal(response.status, 200, await response.text());
    assert.equal(Boolean((await database.doc(`events/${event.id}`).get()).get('advertiserPausedAt')), paused);
  }
  assert.equal((await database.collection('events').get()).size, 4);
});

test('QA notification saving and external uploads are disabled', async () => {
  assert.equal(await sdk.saveNotificationToFirestore({ id: 'qa-do-not-send', titleAr: 'QA' }), false);
  assert.equal((await database.collection('notifications').get()).size, 0);
  const media = await vite.ssrLoadModule('/src/utils/cloudinary.ts');
  await assert.rejects(media.uploadToCloudinary(new Blob(['test'])), /LOCAL_QA_EXTERNAL_MEDIA_DISABLED/);
});

test('owner renewal preserves identity and media and creates only one review request', async () => {
  await login('owner');
  const event = publications.get('free');
  clock = Date.parse(event.adExpiresAt) + 86400000;
  const proposal = { adType: 'free', contentLangMode: 'en', phone: '01000000000', pricing: { days: 7, total: 0 },
    eventData: { ...event, subcategory: 'latin-party', titleEn: 'QA renewed', descriptionEn: 'QA renewed details' } };
  const body = { targetId: event.adSubmissionId, requestType: 'renew', proposedData: proposal };
  const first = await api('/api/ad-change-requests', body);
  assert.equal(first.status, 200, await first.clone().text());
  const { id } = await first.json();
  const repeated = await api('/api/ad-change-requests', body);
  assert.equal(repeated.status, 200, await repeated.clone().text());
  assert.equal((await repeated.json()).id, id);
  await login('admin');
  const approval = await api('/api/ad-change-requests', { action: 'review', requestId: id, decision: 'approve' });
  assert.equal(approval.status, 200, await approval.clone().text());
  const saved = (await database.doc(`events/${event.id}`).get()).data();
  assert.equal(saved.eventRef, event.eventRef);
  assert.equal(saved.mediaUrl, event.mediaUrl);
  assert.equal((await database.collection('ad_change_requests').where('targetId', '==', event.adSubmissionId).get()).size, 1);
  assert.equal((await database.collection('events').get()).size, 4);
});

test('verified expired owner deletion removes test records and retains unrelated advertisements', async () => {
  await login('owner');
  const event = publications.get('vip');
  clock = Date.parse(event.adExpiresAt) + 86400000;
  const before = (await database.doc(`events/${publications.get('standard').id}`).get()).data();
  const response = await api('/api/cleanup-archived-ads', { action: 'discard-unpublished-ad', submissionId: event.adSubmissionId });
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal((await database.doc(`events/${event.id}`).get()).exists, false);
  assert.equal((await database.doc(`ad_submissions/${event.adSubmissionId}`).get()).exists, false);
  assert.deepEqual((await database.doc(`events/${publications.get('standard').id}`).get()).data(), before);
  assert.equal((await database.collection('events').get()).size, 3);
  assert.ok(removedAssets.length > 0);
});
