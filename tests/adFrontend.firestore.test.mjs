import { normalizeAdContent, eventSupportsLanguage } from '../shared/adLanguage.js';
import assert from 'node:assert/strict';
import test, { before, after } from 'node:test';
import express from 'express';
import { generateKeyPairSync, sign, createHmac, createHash } from 'node:crypto';
import { v2 as cloudinary } from 'cloudinary';
import { createServer } from 'vite';
import { admin } from '../api/_lib/firebaseAdmin.js';
import { createAdChangeRequestsHandler } from '../api/_lib/handlers/ad-change-requests.js';
import { createAdCleanupHandler } from '../api/_lib/handlers/cleanup-expired-ads.js';
import { makeAdMediaPublicId, parseCloudinaryAsset, isOwnedAdMedia } from '../api/_lib/lifecycleMedia.js';
import { signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { collection, doc, updateDoc, getDoc, getDocs, or, query, where } from 'firebase/firestore';

// Refuse to run against any real Firebase project or remotely hosted emulator.
if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8185' || process.env.FIREBASE_AUTH_EMULATOR_HOST !== '127.0.0.1:9195') {
  throw new Error('Run npm run qa:ads with the local demo emulators');
}
const projectId = 'demo-cityeve-ad-reports';
const mediaConfig = { cloudName: 'isolated-cloud', secret: 'local-qa-provider', ownershipSecret: 'local-qa-independent-ownership-0123456789' };
const password = 'Isolated-QA-2026';
const nativeFetch = globalThis.fetch;
let sdk, review, changes, vite, server, database, adminApp;
const accounts = {};
const removedAssets = [];
let clock = Date.now();
let validationRequests = 0;
const publications = new Map();
const certificateKeys = generateKeyPairSync('rsa', { modulusLength: 2048 });
function signedUploadToken(role = 'owner') {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'qa-local-rsa' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ sub: accounts[role].uid, email: accounts[role].email, email_verified: true,
    aud: projectId, iss: `https://securetoken.google.com/${projectId}`, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url');
  return `${header}.${payload}.${sign('RSA-SHA256', Buffer.from(`${header}.${payload}`), certificateKeys.privateKey).toString('base64url')}`;
}
async function realMedia(body, role = 'owner') {
  return fetch('/api/real-delete-media', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${signedUploadToken(role)}` }, body: JSON.stringify(body) });
}


async function login(role) {
  await signOut(sdk.auth);
  await signInWithEmailAndPassword(sdk.auth, accounts[role].email, password);
}
function mediaFor(id, type = 'image') {
  return `https://res.cloudinary.com/${mediaConfig.cloudName}/${type}/upload/v1/${makeAdMediaPublicId('ad', id, mediaConfig.ownershipSecret, undefined, type)}.${type === 'video' ? 'mp4' : 'jpg'}`;
}
function submission(id, type, mediaType = 'image', mode = 'both') {
  const mediaUrl = mediaFor(id, mediaType);
  const content = normalizeAdContent(mode, {
    titleAr: `اختبار QA ${type}`, titleEn: `QA ${type}`, descriptionAr: 'اختبار محلي', descriptionEn: 'Local test',
  });
  return {
    id, advertiserId: accounts.owner.uid, advertiserName: 'QA Owner', phone: '01000000000',
    ...content,
    category: 'party', styles: ['Salsa'], adType: type, mediaType, mediaUrl,
    adMediaPolicyVersion: 2, status: 'pending', submittedAt: new Date().toISOString(),
    pricing: { days: 7, subtotal: 0, total: 0, videoSurcharge: 0 },
    eventData: { ...content, eventDate: '2099-12-01', eventEndDate: '2099-12-02', category: 'party', mediaUrl, mediaType,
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
  process.env.FIREBASE_PROJECT_ID = projectId;
  process.env.CLOUDINARY_CLOUD_NAME = mediaConfig.cloudName;
  process.env.CLOUDINARY_API_KEY = 'qa-provider-key';
  process.env.CLOUDINARY_API_SECRET = mediaConfig.secret;
  process.env.MEDIA_OWNERSHIP_SECRET = mediaConfig.ownershipSecret;
  process.env.MEDIA_OWNERSHIP_LEGACY_BINDINGS = '[]';
  adminApp = admin.initializeApp({ projectId });
  database = admin.firestore(adminApp);
  for (const role of ['admin', 'owner', 'other']) {
    accounts[role] = await admin.auth(adminApp).createUser({ email: `qa-${role}@example.test`, password, emailVerified: true });
    await database.doc(`users/${accounts[role].uid}`).set({ isAdmin: role === 'admin', likedEventIds: [], bookedEventIds: [] });
  }
  const app = express();
  app.use(express.json());
  const { default: realMediaHandler } = await import('../api/_lib/handlers/delete-media.js');
  app.post('/api/real-delete-media', realMediaHandler);
  app.post('/api/ad-change-requests', createAdChangeRequestsHandler({ clock: () => clock, getMediaConfig: () => mediaConfig }));
  app.post('/api/cleanup-archived-ads', createAdCleanupHandler({ canWrite: () => true, clock: () => clock,
    getMediaConfig: () => mediaConfig, removeMedia: async asset => removedAssets.push(asset.key) }));
  // Only the external media provider is substituted. Tokens and asset ownership are checked.
  app.post('/api/delete-media', async (req, res) => {
    try {
      await admin.auth(adminApp).verifyIdToken(String(req.headers.authorization || '').slice(7));
      if (req.body.action !== 'validate-ad-media') return res.status(503).json({ error: 'EXTERNAL_UPLOAD_DISABLED' });
      validationRequests++;
      const valid = req.body.assets.every(asset => isOwnedAdMedia(parseCloudinaryAsset(asset.url, mediaConfig.cloudName), asset.scope, req.body.adId, mediaConfig));
      return res.status(valid ? 200 : 422).json({ success: valid });
    } catch { return res.status(401).json({ error: 'UNAUTHENTICATED' }); }
  });
  server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  globalThis.fetch = (input, options) => {
    const url = new URL(String(input), `http://127.0.0.1:${server.address().port}`);
    if (url.href === 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com') {
      return Promise.resolve(Response.json({ 'qa-local-rsa': certificateKeys.publicKey.export({ type: 'spki', format: 'pem' }) }));
    }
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
    const position = type === 'vip' ? 1 : 100;
    const result = await review.reviewAdSubmission(request.id, 'approve', { kind: 'new', submittedAt: request.submittedAt }, { defaultPosition: 100, position });
    const saved = (await database.doc(`events/${result.event.id}`).get()).data();
    assert.equal(saved.position, position);
    assert.equal(saved.isWeeklyPromo, false);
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

test('admin saves both descriptions, end time and slot swap together or leaves both ads intact', async () => {
  await login('admin');
  const first = database.doc(`events/${publications.get('free').id}`);
  const other = database.doc(`events/${publications.get('vip').id}`);
  const request = database.doc('ad_submissions/qa-free');
  const [event, occupant, original] = await Promise.all([first, other, request].map(async ref => (await ref.get()).data()));
  const edited = { ...event, descriptionAr: 'وصف جديد', descriptionEn: 'Edited', eventEndTime: '04:15',
    showBookingButton: true, priceAr: 'قديم', priceEn: 'Old',
    offerDate: '2099-12-01', offerTime: '14:00', bookingOriginalPrice: 200, adminBookingPrice: 150, position: occupant.position };
  const options = { editSchedule: true, expectedEvent: event, swap: { id: other.id, position: event.position } };
  try {
    assert.equal(await sdk.saveEventToFirestore({ ...edited, offerDate: '2099-12-02' }, options), false);
    const stale = { ...event, eventEndTime: '02:30' };
    assert.equal(await sdk.saveEventToFirestore(edited, { ...options, expectedEvent: stale }), false);
    await request.update({ status: 'pending' });
    assert.equal(await sdk.saveEventToFirestore(edited, options), false);
    assert.deepEqual((await first.get()).data(), event);
    assert.deepEqual((await other.get()).data(), occupant);
    await request.update({ status: 'approved' });
    assert.equal(await sdk.saveEventToFirestore(edited, options), true);
    const saved = (await first.get()).data();
    const linked = (await request.get()).data();
    for (const key of ['descriptionAr', 'descriptionEn', 'eventEndTime', 'offerDate', 'offerTime', 'bookingOriginalPrice', 'adminBookingPrice', 'position', 'eventRef']) {
      assert.equal(saved[key], edited[key]);
      assert.equal(linked.eventData[key], edited[key]);
    }
    assert.equal(saved.priceAr, '');
    assert.equal(linked.eventData.priceEn, '');
    assert.equal(saved.offerEndsAt, Date.parse('2099-12-01T12:00:00Z'));
    assert.equal(linked.eventData.offerEndsAt, saved.offerEndsAt);
    assert.equal(linked.descriptionAr, edited.descriptionAr);
    assert.equal((await other.get()).get('position'), event.position);
  } finally {
    await database.batch().set(first, event).set(other, occupant).set(request, original).commit();
  }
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
  globalThis.location = new URL('http://localhost/');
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
  } finally { delete globalThis.localStorage; delete globalThis.location; }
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
  assert.deepEqual([saved.contentLangMode, saved.titleAr, saved.descriptionAr, saved.titleEn], ['en', '', '', 'QA renewed']);
  const updated = (await database.doc(`ad_submissions/${event.adSubmissionId}`).get()).data();
  assert.equal(updated.contentLangMode, updated.eventData.contentLangMode);
  assert.equal(updated.descriptionEn, saved.descriptionEn);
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

test('the actual upload endpoint signs with separate keys and verifies video ownership after provider rotation', async () => {
  const adId = 'qa-separate-keys-upload';
  const response = await realMedia({ action: 'sign-lifecycle-upload', scope: 'ad', adId, resourceType: 'video' });
  assert.equal(response.status, 200, await response.clone().text());
  const result = await response.json();
  const fields = result.fields;
  const assetUrl = `https://res.cloudinary.com/${mediaConfig.cloudName}/video/upload/v123/${fields.public_id}.mp4`;
  assert.equal(isOwnedAdMedia(parseCloudinaryAsset(assetUrl, mediaConfig.cloudName), 'ad', adId, mediaConfig), true);
  assert.equal(fields.signature, cloudinary.utils.api_sign_request({ public_id: fields.public_id, timestamp: fields.timestamp, overwrite: false }, mediaConfig.secret));
  assert.ok(!JSON.stringify(result).includes(mediaConfig.ownershipSecret));
  assert.ok(!JSON.stringify(result).includes(mediaConfig.secret));
  process.env.CLOUDINARY_API_SECRET = 'qa-rotated-provider-secret';
  try {
    assert.equal((await realMedia({ action: 'validate-ad-media', adId, assets: [{ url: assetUrl, scope: 'ad' }] })).status, 200);
    assert.equal((await realMedia({ action: 'validate-ad-media', adId: 'another-ad', assets: [{ url: assetUrl, scope: 'ad' }] })).status, 422);
  } finally { process.env.CLOUDINARY_API_SECRET = mediaConfig.secret; }
});

test('new image uploads do not depend on historical media bindings', async () => {
  process.env.MEDIA_OWNERSHIP_LEGACY_BINDINGS = 'invalid historical configuration';
  try {
    const adId = 'qa-new-image-with-invalid-legacy-settings';
    const response = await realMedia({ action: 'sign-lifecycle-upload', scope: 'ad', adId, resourceType: 'image' });
    assert.equal(response.status, 200, await response.clone().text());
    const { fields } = await response.json();
    const url = `https://res.cloudinary.com/${mediaConfig.cloudName}/image/upload/v123/${fields.public_id}.jpg`;
    assert.equal((await realMedia({ action: 'validate-ad-media', adId, assets: [{ url, scope: 'ad' }] })).status, 200);
  } finally {
    process.env.MEDIA_OWNERSHIP_LEGACY_BINDINGS = '[]';
  }
});

test('the actual legacy validator accepts only the approved exact historical binding', async () => {
  const adId = 'qa-historical-ad';
  const nonce = '12bd795f-df77-48fe-b11b-001122334455';
  const hash = createHash('sha256').update(adId).digest('hex').slice(0, 24);
  const mac = createHmac('sha256', mediaConfig.secret).update(JSON.stringify(['ad', adId, nonce])).digest('hex').slice(0, 32);
  const publicId = `cityeve-managed/v2/ad/${hash}/${nonce}-${mac}`;
  const url = `https://res.cloudinary.com/${mediaConfig.cloudName}/image/upload/v123/${publicId}.jpg`;
  const body = { action: 'validate-ad-media', adId, assets: [{ url, scope: 'ad' }] };
  assert.equal((await realMedia(body)).status, 422);
  process.env.MEDIA_OWNERSHIP_LEGACY_BINDINGS = JSON.stringify([{ cloudName: mediaConfig.cloudName, type: 'image', publicId, scope: 'ad', ownerId: adId }]);
  try {
    assert.equal((await realMedia(body)).status, 200);
    assert.equal((await realMedia({ ...body, adId: 'forged-owner' })).status, 422);
  } finally { process.env.MEDIA_OWNERSHIP_LEGACY_BINDINGS = '[]'; }
});

test('the actual media endpoint rejects uploads without an ownership key and unverified administrator deletion', async () => {
  delete process.env.MEDIA_OWNERSHIP_SECRET;
  try {
    const response = await realMedia({ action: 'sign-lifecycle-upload', scope: 'ad', adId: 'qa-missing-key', resourceType: 'image' });
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error, 'MEDIA_OWNERSHIP_KEY_MISSING');
  } finally { process.env.MEDIA_OWNERSHIP_SECRET = mediaConfig.ownershipSecret; }
  const forgedUrl = `https://res.cloudinary.com/${mediaConfig.cloudName}/image/upload/v123/unverified-file.jpg`;
  assert.equal((await realMedia({ url: forgedUrl }, 'admin')).status, 403);
});

test('verified legacy deletion uses rotated Cloudinary credentials through the shared provider adapter', async () => {
  const adId = 'qa-approved-historical-delete';
  const publicId = 'cityeve-managed/ad/12bd795f-df77-48fe-b11b-001122334455-00112233445566778899aabbccddeeff';
  const url = `https://res.cloudinary.com/${mediaConfig.cloudName}/image/upload/v123/${publicId}.jpg`;
  process.env.MEDIA_OWNERSHIP_LEGACY_BINDINGS = JSON.stringify([{ cloudName: mediaConfig.cloudName, type: 'image', publicId, scope: 'ad', ownerId: adId }]);
  process.env.CLOUDINARY_API_SECRET = 'qa-rotated-provider-secret';
  const originalDestroy = cloudinary.uploader.destroy;
  let calls = 0;
  cloudinary.uploader.destroy = async (id, options) => {
    calls++;
    assert.equal(id, publicId);
    assert.equal(options.resource_type, 'image');
    assert.equal(cloudinary.config().api_secret, 'qa-rotated-provider-secret');
    return { result: 'ok' };
  };
  try {
    const result = await realMedia({ url, submissionId: adId }, 'admin');
    assert.equal(result.status, 200, await result.clone().text());
    assert.equal(calls, 1);
  } finally {
    cloudinary.uploader.destroy = originalDestroy;
    process.env.CLOUDINARY_API_SECRET = mediaConfig.secret;
    process.env.MEDIA_OWNERSHIP_LEGACY_BINDINGS = '[]';
  }
});

for (const route of ['free', 'standard', 'vip', 'exclusive', 'admin']) {
  for (const mode of ['ar', 'en', 'both']) {
    test(`language lifecycle: ${route} / ${mode}`, async () => {
      const adminDirect = route === 'admin' || route === 'exclusive';
      const tier = adminDirect ? (route === 'exclusive' ? 'vip' : 'standard') : route;
      const id = `qa-language-${route}-${mode}`;
      const request = submission(id, tier, 'image', mode);
      const eventId = `ev-ad-${id}`;
      let event;
      if (adminDirect) {
        await login('admin');
        const eventRef = await changes.reserveAdReference(eventId);
        event = {
          ...request.eventData, id: eventId, adSubmissionId: id, eventRef, adType: tier,
          creatorId: accounts.admin.uid, createdSource: 'admin', seoIndexable: true,
          uploadDate: new Date().toISOString(), adExpiresAt: new Date(Date.now() + 86400000).toISOString(),
          ...(route === 'exclusive' ? { isWeeklyPromo: true, position: 1 } : {}),
        };
        assert.equal(await sdk.saveEventToFirestore(event, { publish: true, submission: {
          ...request, advertiserId: accounts.admin.uid, status: 'approved', eventRef, eventData: event,
        } }), true);
      } else {
        await login('owner');
        await assert.rejects(updateDoc(doc(sdk.db, 'ad_submissions', id), { status: 'approved' }));
        const empty = mode === 'en' ? 'descriptionEn' : 'descriptionAr';
        assert.equal(await sdk.saveAdSubmissionToFirestore({
          ...request, [empty]: '', eventData: { ...request.eventData, [empty]: '  ' },
        }), false);
        assert.equal(await sdk.saveAdSubmissionToFirestore(request), true);
        await assert.rejects(updateDoc(doc(sdk.db, 'ad_submissions', id), { contentLangMode: 'both', 'eventData.titleEn': 'Mismatched text' }),
          error => error.code === 'permission-denied');
        await login('admin');
        event = (await review.reviewAdSubmission(id, 'approve', { kind: 'new', submittedAt: request.submittedAt }, { defaultPosition: 100 })).event;
      }
      const stored = (await database.doc(`events/${event.id}`).get()).data();
      const approved = (await database.doc(`ad_submissions/${id}`).get()).data();
      for (const key of ['contentLangMode', 'titleAr', 'titleEn', 'descriptionAr', 'descriptionEn']) {
        assert.equal(stored[key], request[key]);
        assert.equal(approved[key], request[key]);
        assert.equal(approved.eventData[key], request[key]);
      }
      assert.deepEqual(['ar', 'en'].filter(locale => eventSupportsLanguage(stored, locale)), mode === 'both' ? ['ar', 'en'] : [mode]);
      assert.equal(stored.eventRef, approved.eventRef);
      assert.equal(stored.mediaUrl, request.mediaUrl);

      const nextMode = mode === 'ar' ? 'en' : 'ar';
      const nextContent = normalizeAdContent(nextMode, {
        titleAr: 'عنوان بعد التعديل', descriptionAr: 'وصف بعد التعديل',
        titleEn: 'Edited English title', descriptionEn: 'Edited English description',
      });
      await database.doc(`events/${event.id}`).update({ viewsCount: 37, likesCount: 23 });
      assert.equal(await sdk.saveEventToFirestore({ ...stored, ...nextContent }, { editSchedule: true }), true);
      const after = (await database.doc(`events/${event.id}`).get()).data();
      const synced = (await database.doc(`ad_submissions/${id}`).get()).data();
      assert.deepEqual([after.contentLangMode, after.viewsCount, after.likesCount, after.eventRef], [nextMode, 0, 0, stored.eventRef]);
      assert.ok(after.edition);
      assert.equal(synced.eventData.edition, after.edition);
      assert.equal(synced.contentLangMode, nextMode);
      assert.equal(synced.eventData.contentLangMode, nextMode);
      assert.equal(synced.eventData.mediaUrl, stored.mediaUrl);
      assert.equal(after.adExpiresAt, stored.adExpiresAt);
      assert.equal(after.isWeeklyPromo, stored.isWeeklyPromo);
    });
  }
}

test('rejected free ad changes language on the same request without replacing the price or media', async () => {
  const id = 'qa-language-rejected';
  const request = submission(id, 'free', 'image', 'ar');
  await login('owner');
  assert.equal(await sdk.saveAdSubmissionToFirestore(request), true);
  await login('admin');
  await changes.rejectAdSubmission(id, request.submittedAt, 'Correct language', false);
  await login('owner');
  const content = normalizeAdContent('en', { titleEn: 'Corrected ad', descriptionEn: 'Corrected details' });
  const proposed = { ...request, ...content, eventData: { ...request.eventData, ...content } };
  await changes.resubmitRejectedAd(id, proposed);
  const pending = (await database.doc(`ad_submissions/${id}`).get()).data();
  assert.equal(pending.status, 'pending');
  assert.equal(pending.contentLangMode, 'en');
  assert.equal(pending.eventData.contentLangMode, 'en');
  assert.equal(pending.titleAr, '');
  assert.equal(pending.descriptionAr, '');
  assert.deepEqual(pending.pricing, request.pricing);
  assert.equal(pending.mediaUrl, request.mediaUrl);
  await login('admin');
  const { event } = await review.reviewAdSubmission(id, 'approve', { kind: 'new', submittedAt: pending.submittedAt }, { defaultPosition: 100 });
  assert.equal(event.contentLangMode, 'en');
  assert.equal(event.descriptionAr, '');
  assert.equal(event.titleEn, 'Corrected ad');
});

test('owner proposal changes language and public contact only after administrative approval', async () => {
  const id = 'qa-language-owner-edit';
  const request = submission(id, 'standard', 'image', 'ar');
  await login('owner');
  assert.equal(await sdk.saveAdSubmissionToFirestore(request), true);
  await login('admin');
  const { event } = await review.reviewAdSubmission(id, 'approve', { kind: 'new', submittedAt: request.submittedAt }, { defaultPosition: 100 });
  const previous = (await database.doc(`ad_submissions/${id}`).get()).data();
  const next = normalizeAdContent('en', { titleEn: 'Reviewed English ad', descriptionEn: 'Reviewed details' });
  const contact = { organizerName: 'QA', phone: '01000000001', whatsapp: '201000000002' };
  await login('owner');
  const submittedAt = new Date().toISOString();
  assert.equal(await sdk.saveAdSubmissionToFirestore({
    ...previous, ...next, eventData: { ...previous.eventData, ...next, contact },
    status: 'pending', submittedAt, mediaChangeRequest: true,
  }), true);
  assert.equal((await database.doc(`events/${event.id}`).get()).get('contentLangMode'), 'ar');
  assert.deepEqual((await database.doc(`events/${event.id}`).get()).get('contact'), event.contact);
  await login('admin');
  const approved = await review.reviewAdSubmission(id, 'approve', { kind: 'media-edit', submittedAt }, { defaultPosition: 100 });
  assert.equal(approved.event.contentLangMode, 'en');
  assert.equal(approved.event.eventRef, event.eventRef);
  assert.equal(approved.event.descriptionAr, '');
  assert.deepEqual((await database.doc(`events/${event.id}`).get()).get('contact'), contact);
  assert.equal((await database.doc(`ad_submissions/${id}`).get()).get('contentLangMode'), 'en');
});

test('notification rules restrict guests to public announcements and members to their own inbox', async () => {
  const fixtures = database.collection('notifications');
  await database.recursiveDelete(fixtures);
  await Promise.all([
    fixtures.doc('qa-public').set({ publicAnnouncement: true }),
    fixtures.doc('qa-private').set({ userId: accounts.owner.uid }),
    fixtures.doc('qa-legacy-internal').set({ type: 'system' }),
  ]);
  await signOut(sdk.auth);
  const notifications = collection(sdk.db, 'notifications');
  const publicScope = where('publicAnnouncement', '==', true);
  assert.deepEqual((await getDocs(query(notifications, publicScope))).docs.map(item => item.id), ['qa-public']);
  await assert.rejects(getDocs(notifications), { code: 'permission-denied' });
  await assert.rejects(getDoc(doc(notifications, 'qa-legacy-internal')), { code: 'permission-denied' });
  await assert.rejects(getDoc(doc(notifications, 'qa-private')), { code: 'permission-denied' });
  await login('owner');
  const ownerScope = where('userId', '==', accounts.owner.uid);
  const inbox = await getDocs(query(notifications, or(publicScope, ownerScope)));
  assert.deepEqual(inbox.docs.map(item => item.id).sort(), ['qa-private', 'qa-public']);
  await login('other');
  await assert.rejects(getDoc(doc(notifications, 'qa-private')), { code: 'permission-denied' });
  await login('admin');
  assert.equal((await getDocs(notifications)).size, 3);
});

test('new ads start at zero and favorite updates keep the counter and account in sync', async () => {
  const request = submission('qa-real-favorite-count', 'standard', 'image', 'ar');
  await login('owner');
  await database.doc('events/qa-free-favorite').set({ adType: 'free', eventDate: '2099-01-02' });
  await assert.rejects(sdk.setEventFavorite(accounts.owner.uid, 'qa-free-favorite', true), /FAVORITES_PAID_ADS_ONLY/);
  assert.equal(await sdk.saveAdSubmissionToFirestore(request), true);
  await login('admin');
  const { event } = await review.reviewAdSubmission(request.id, 'approve', {
    kind: 'new', submittedAt: request.submittedAt,
  }, { defaultPosition: 100 });
  assert.equal(event.likesCount, 0);

  await login('owner');
  const ownerId = accounts.owner.uid;
  const profile = database.doc(`users/${ownerId}`);
  const published = database.doc(`events/${event.id}`);
  await Promise.all([
    sdk.setEventFavorite(ownerId, event.id, true),
    sdk.setEventFavorite(ownerId, event.id, true),
  ]);
  assert.equal((await published.get()).get('likesCount'), 1);
  assert.ok((await profile.get()).get('likedEventIds').includes(event.id));
  await sdk.setEventFavorite(ownerId, event.id, false);
  await sdk.setEventFavorite(ownerId, event.id, false);
  assert.equal((await published.get()).get('likesCount'), 0);
  assert.ok(!(await profile.get()).get('likedEventIds').includes(event.id));
  await sdk.setEventFavorite(ownerId, event.id, true);
  await login('admin');
  assert.equal(await sdk.saveEventToFirestore({ ...event, titleAr: 'حفل جديد' }, { editSchedule: true }), true);
  const fresh = (await published.get()).data();
  assert.equal(fresh.likesCount, 0);
  assert.ok(fresh.edition);
  assert.equal(await sdk.saveEventToFirestore({ ...fresh, position: 31, showViewsCountToAdvertiser: true }, { editSchedule: true }), true);
  assert.equal((await published.get()).get('edition'), fresh.edition);
  await login('owner');
  await assert.rejects(sdk.setEventFavorite(ownerId, event.id, true), /AD_UNAVAILABLE/);
  await sdk.setEventFavorite(ownerId, event.id, true, fresh.edition);
  assert.equal((await published.get()).get('likesCount'), 1);
  assert.ok((await profile.get()).get('likedEventIds').includes(event.id + '~' + fresh.edition));
});

test('approval and later admin edits share a Cairo offer without stale advertiser prices', async () => {
  const ad = submission('qa-offer-overnight', 'free');
  Object.assign(ad.eventData, { eventStartTime: '21:30', eventEndTime: '03:00', priceAr: 'قديم', priceEn: 'old' });
  await login('owner');
  assert.equal(await sdk.saveAdSubmissionToFirestore(ad), true);
  await login('admin');
  const booking = { mode: 'priced', amount: '200', discount: '150', offerDate: '2099-12-02', offerTime: '15:00' };
  const approve = () => review.reviewAdSubmission(ad.id, 'approve', { kind: 'new', submittedAt: ad.submittedAt },
    { defaultPosition: 100, booking });
  await assert.rejects(approve(), /OFFER_AFTER_EVENT/);
  const request = database.doc(`ad_submissions/${ad.id}`);
  assert.equal((await request.get()).get('status'), 'pending');
  booking.offerDate = '2099-12-01';
  booking.noteEn = 'Individual bookings only';
  const { event } = await approve();
  assert.equal(event.offerEndsAt, Date.parse('2099-12-01T13:00Z'));
  assert.equal(event.priceAr, '');
  assert.equal(event.priceEn, '');
  assert.equal(await sdk.saveEventToFirestore({ ...event, offerTime: '14:00' },
    { editSchedule: true, expectedEvent: event }), true);
  for (const saved of [(await request.get()).get('eventData'), (await database.doc(`events/${event.id}`).get()).data()]) {
    assert.equal(saved.offerEndsAt, Date.parse('2099-12-01T12:00Z'));
    assert.equal(saved.offerDate, booking.offerDate);
    assert.equal(saved.bookingSubtextEn, booking.noteEn);
    assert.equal(saved.eventEndTime, '03:00');
    assert.equal(saved.adminBookingPrice, 150);
  }
});
