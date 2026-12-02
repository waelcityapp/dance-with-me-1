import test from 'node:test';
import { legacyPlaceholderCleanup, approvedLegacyBatch } from '../api/_lib/legacyPlaceholderCleanup.js';
import assert from 'node:assert/strict';
import { adExpiryDetails, adLifecycleVersion, adRenewalDeadline, advertiserAdAction, dateMillis, dayMs, findLinkedPublishedAd, formatRenewalCountdown, getAdLifecycle, getAdSubmissionState, getPublishedAdState, hasValidSubmissionEnd, hasAdPublicationIdentity, sameAdPublicationIdentity, hourMs, isPublishedAdExpired, legacyEventExpiry, verifiedAdExpiry } from '../shared/eventExpiry.js';
import { auditAdReference, createAdCleanupHandler, inventoryAds, resolvePurgeMedia, runAdLifecycle, scanAdLifecyclePage } from '../api/_lib/handlers/cleanup-expired-ads.js';
import { reserveEventReference } from '../api/_lib/adReferences.js';
import { createAdChangeRequestsHandler } from '../api/_lib/handlers/ad-change-requests.js';
import { bookingReceiptDueAt, createBookingReceiptHandler, deleteBookingReceipt } from '../api/_lib/handlers/cleanup-booking-receipts.js';
import { isOwnedAdMedia, isOwnedAsset, loadAssetReferences, makeAdMediaPublicId, makeOwnedPublicId, parseCloudinaryAsset } from '../api/_lib/lifecycleMedia.js';

const now = Date.parse('2026-12-01T12:00:00Z');
const iso = n => new Date(n).toISOString();
const cloudName = 'cityeve-test';
const config = { cloudName, secret: 'test-only' };
const cloud = (key, type = 'image') => `https://res.cloudinary.com/${cloudName}/${type}/upload/v123/${key}`;

function store(initial = {}, updateTimes = {}) {
  let nextId = 0;
  let serial = Promise.resolve();
  const records = new Map(Object.entries(initial));
  const effects = [];
  const value = (data, field) => field.split('.').reduce((item, part) => item?.[part], data);
  function ref(path) {
    const id = path.split('/').at(-1);
    return {
      id, path,
      get: async () => snapshot(path),
      collection: name => query(path + '/' + name),
      listCollections: async () => [...new Set([...records.keys()].filter(key => key.startsWith(path + '/')).map(key => key.slice(path.length + 1).split('/')[0]))],
      update: async patch => {
        effects.push(['update', path]);
        const data = { ...records.get(path), ...patch };
        for (const [key, val] of Object.entries(patch)) if (val?.constructor?.name === 'DeleteTransform') delete data[key];
        records.set(path, data);
      },
      set: async (data, opts) => { effects.push(['set', path]); records.set(path, opts?.merge ? { ...records.get(path), ...data } : data); },
      delete: async () => { effects.push(['delete', path]); records.delete(path); },
    };
  }
  function snapshot(path) {
    const data = structuredClone(records.get(path));
    const docRef = ref(path);
    return { ref: docRef, id: docRef.id, exists: data !== undefined, updateTime: updateTimes[path], data: () => data, get: field => value(data, field) };
  }
  function query(name, filters = [], order = null, cursor = undefined, max = Infinity) {
    const get = () => {
      const key = d => typeof order === 'string' ? d.get(order) : d.id;
      const docs = [...records.keys()].filter(path => path.startsWith(name + '/') && path.split('/').length === name.split('/').length + 1)
        .map(snapshot)
        .filter(doc => filters.every(([field, op, expected]) =>
          op === '<=' ? doc.get(field) != null && doc.get(field) <= expected
            : op === 'in' ? expected.includes(doc.get(field))
              : op === 'array-contains' ? doc.get(field)?.includes(expected) : doc.get(field) === expected))
        .sort((a, b) => key(a) < key(b) ? -1 : Number(key(a) > key(b)))
        .filter(doc => cursor === undefined || key(doc) > cursor)
        .slice(0, max);
      return { size: docs.length, docs, empty: !docs.length };
    };
    return {
      doc: (id = 'auto-' + ++nextId) => ref(name + '/' + id),
      where: (...filter) => query(name, [...filters, filter], order, cursor, max),
      orderBy: field => query(name, filters, field, cursor, max),
      startAfter: n => query(name, filters, order, n, max),
      limit: n => query(name, filters, order, cursor, n),
      select: () => query(name, filters, order, cursor, max),
      get: async () => get(),
      count: () => ({ get: async () => ({ data: () => ({ count: get().size }) }) }),
      stream: async function* () { yield* get().docs; },
    };
  }
  return {
    records, effects,
    collection: name => query(name),
    runTransaction(fn) {
      const transaction = serial.then(async () => {
        const changes = [];
        const result = await fn({
          get: reference => reference.get(),
          getAll: (...references) => Promise.all(references.map(reference => reference.get())),
          create: (reference, data) => changes.push(() => {
            assert.equal(records.has(reference.path), false);
            return reference.set(data);
          }),
          set: (reference, data, opts) => changes.push(() => reference.set(data, opts)),
          update: (reference, data) => changes.push(() => reference.update(data)),
          delete: reference => changes.push(() => reference.delete()),
        });
        for (const change of changes) await change();
        return result;
      });
      serial = transaction.catch(() => {});
      return transaction;
    },
    recursiveDelete: async reference => {
      for (const path of records.keys()) {
        if (path === reference.path || path.startsWith(reference.path + '/')) await ref(path).delete();
      }
    },
  };
}

function eventRecords(event = {}, submission = {}) {
  return {
    'events/example': { archiveSubmissionId: 'request', eventRef: 1005, creatorId: 'owner', mediaType: 'image', mediaUrl: 'https://example.test/poster.jpg', ...event },
    'ad_submissions/request': { advertiserId: 'owner', status: 'approved', eventRef: 1005, eventData: { id: 'example' }, ...submission },
  };
}

async function run(db, overrides = {}) {
  return runAdLifecycle(db, { now, config, removeMedia: async () => {}, ...overrides });
}

test('publication expiry and the 15-day window use the exact original timestamps', () => {
  const event = { archiveExpiresAt: iso(now), archivedAt: iso(now + 30 * dayMs) };
  assert.equal(getAdLifecycle(now, now - 1).phase, 'active');
  assert.equal(isPublishedAdExpired(event, now - 1), false);
  assert.equal(isPublishedAdExpired(event, now), true);
  assert.equal(getAdLifecycle(now, now).phase, 'renewal');
  assert.equal(getAdLifecycle(now, now + 15 * dayMs - 1).phase, 'renewal');
  assert.equal(getAdLifecycle(now, now + 15 * dayMs).phase, 'purge');
  assert.equal(verifiedAdExpiry({ ...event, archiveExpiresAt: '2026-02-31' }), NaN);
  assert.equal(verifiedAdExpiry({ ...event, archiveExpiresAt: '0' }), NaN);
  assert.equal(verifiedAdExpiry({ isArchived: true, archivedAt: iso(now) }), NaN);
});

test('the countdown uses Arabic or English independently of Firebase and switches to hours at 24h', () => {
  const deadline = adRenewalDeadline(now);
  assert.equal(formatRenewalCountdown(deadline, now, 'en'), '15 days');
  assert.equal(formatRenewalCountdown(deadline, now + dayMs, 'en'), '14 days');
  assert.equal(formatRenewalCountdown(deadline, deadline - dayMs - 1, 'en'), '2 days');
  assert.equal(formatRenewalCountdown(deadline, deadline - dayMs, 'en'), '24 hours');
  assert.equal(formatRenewalCountdown(deadline, deadline - 23 * hourMs, 'en'), '23 hours');
  assert.match(formatRenewalCountdown(deadline, deadline - 23 * hourMs, 'ar'), /٢٣ ساعة/);
  assert.equal(formatRenewalCountdown(deadline, deadline - 1, 'en'), '1 hour');
  assert.equal(formatRenewalCountdown(deadline, deadline, 'en'), '');
});

test('a known legacy event uses its original Cairo date without inventing a new grace period', async () => {
  const oldDate = '2026-11-26T00:00:00Z';
  const db = store({
    ...eventRecords({ eventDate: oldDate }),
    'events/orphan': { eventDate: oldDate, titleEn: 'No matching request' },
    'events/invalid-expiry': { createdSource: 'admin', adExpiresAt: 'bad' },
  });
  const result = await run(db);
  assert.equal(result.renewal, 2);
  assert.equal(result.unverified, 1);
  const event = db.records.get('events/example');
  assert.equal(event.adExpiresAt, undefined);
  assert.equal(dateMillis(event.lifecycleDueAt), adRenewalDeadline(legacyEventExpiry(oldDate)));
  assert.equal(db.records.get('events/orphan').lifecycleIssue, null);
  assert.equal(db.records.get('events/invalid-expiry').adExpiresAt, 'bad');
  assert.equal(db.effects.some(([effect]) => effect === 'delete'), false);
});

test('active ads survive legacy archive flags and are indexed at the 15-day cutoff', async () => {
  const db = store(eventRecords({ archiveExpiresAt: iso(now + dayMs), isArchived: true, archivedAt: iso(now - 90 * dayMs) }));
  assert.equal((await run(db)).active, 1);
  assert.equal(db.effects.some(([effect]) => effect === 'delete'), false);
  assert.equal(db.records.get('events/example').lifecycleDueAt, iso(now + 16 * dayMs));
});

test('an indexed new direct publication is processed by the due query after discovery has completed', async () => {
  const cutoff = now + 15 * dayMs;
  const db = store({
    'ad_lifecycle_state/discovery': { version: adLifecycleVersion, done: true },
    'events/example': { adExpiresAt: iso(now), createdSource: 'admin', lifecycleVersion: adLifecycleVersion, lifecycleDueAt: iso(cutoff) },
  });
  assert.equal((await run(db, { now: cutoff - 1 })).checked, 0);
  assert.equal(db.records.has('events/example'), true);
  assert.equal((await run(db, { now: cutoff })).purged, 1);
  assert.equal(db.records.has('events/example'), false);
});

test('legacy archives use the original cutoff regardless of archive timestamp or visibility flags', async () => {
  const expiry = now - 15 * dayMs;
  const db = store(eventRecords({ archiveExpiresAt: iso(expiry), isArchived: true, archivedAt: iso(now - 1) },
    { status: 'archived', removedFromAdvertiserAt: iso(expiry) }));
  assert.equal((await run(db, { now: now - 1 })).renewal, 1);
  assert.equal((await run(db)).purged, 1);
  assert.equal(db.records.has('events/example'), false);
  assert.equal(db.records.has('ad_submissions/request'), false);
});

test('an authentic request filed on time survives the original cutoff until it is reviewed', async () => {
  const db = store({
    ...eventRecords({ archiveExpiresAt: iso(now - 16 * dayMs) }),
    'ad_change_requests/renewal': { targetId: 'request', advertiserId: 'owner', requestType: 'renew', status: 'pending', submittedAt: iso(now - 3 * dayMs) },
  });
  assert.equal((await run(db)).reviewPending, 1);
  assert.deepEqual([db.records.get('events/example').renewalRequestId, db.records.get('events/example').lifecycleDueAt], ['renewal', null]);
  assert.equal(db.records.get('ad_submissions/request').status, 'approved');
});

test('client timestamps alone never protect an old request submitted after the cutoff', async () => {
  const request = { status: 'pending', renewalRequest: true, submittedAt: iso(now - 3 * dayMs) };
  const makeDb = committed => store(eventRecords({ archiveExpiresAt: iso(now - 16 * dayMs) }, request),
    { 'ad_submissions/request': { toMillis: () => committed } });
  const eligible = makeDb(now);
  assert.equal((await run(eligible)).purged, 1);
  const pending = makeDb(now - 2 * dayMs);
  assert.equal((await run(pending)).reviewPending, 1);
  const key = pending.records.get('events/example').renewalRequestId;
  assert.equal(pending.records.get('ad_change_requests/' + key).legacySubmission, true);
  assert.equal((await run(pending, { now: now + dayMs })).checked, 0);
});

test('canonical Cloudinary aliases share identity, video thumbnails stay with the video, and IDs have unique owner proof', () => {
  const folder = 'events/party';
  const transformed = parseCloudinaryAsset(`https://res.cloudinary.com/${cloudName}/video/upload/w_120,h_120/v123/${folder}/first.jpg?x=a`, cloudName);
  assert.equal(transformed.key, parseCloudinaryAsset(cloud(folder + '/first.mp4', 'video'), cloudName).key);
  assert.equal(parseCloudinaryAsset(cloud('fbyjfjq8equle5pl7kwz.png'), cloudName).kind, 'protected');
  assert.equal(parseCloudinaryAsset('https://other.example/foo', cloudName).kind, 'external');
  assert.equal(parseCloudinaryAsset(`https://res.cloudinary.com/${cloudName}/image/upload/w_120/folder/photo.jpg`, cloudName).kind, 'invalid');
  const signed = makeOwnedPublicId('ad-receipt', 'owner', config.secret);
  const asset = parseCloudinaryAsset(cloud(signed + '.jpg'), cloudName);
  assert.equal(isOwnedAsset(asset, 'ad-receipt', 'owner', config.secret), true);
  assert.equal(isOwnedAsset(asset, 'ad-receipt', 'another', config.secret), false);
  assert.notEqual(makeOwnedPublicId('ad-receipt', 'owner', config.secret), signed);
});

test('shared and unverified legacy files stay untouched without blocking Firebase cleanup', async () => {
  const shared = makeOwnedPublicId('ad', 'owner', config.secret);
  const mediaUrl = cloud(shared + '.jpg');
  const db = store({
    ...eventRecords({ archiveExpiresAt: iso(now - 40 * dayMs), mediaUrl }, { receiptImage: cloud('unsigned.jpg') }),
    'events/live': { createdSource: 'admin', archiveExpiresAt: iso(now + dayMs), mediaUrl: cloud(shared + '.webp') },
  });
  let deletes = 0;
  const result = await run(db, { removeMedia: async () => { deletes++; } });
  assert.equal(result.purged, 1);
  assert.equal(deletes, 0);
  assert.equal(db.records.has('events/example'), false);
  assert.equal(db.records.has('events/live'), true);
  assert.deepEqual(new Set(result.details[0].skipped.map(file => file.reason)), new Set(['AD_ASSET_SHARED', 'AD_ASSET_OWNERSHIP_UNVERIFIED']));
});

test('a legacy media provider failure is reported and cannot block Firebase cleanup', async () => {
  const file = makeOwnedPublicId('ad', 'owner', config.secret);
  const db = store(eventRecords({ archiveExpiresAt: iso(now - 40 * dayMs), mediaUrl: cloud(file + '.jpg') }));
  const result = await run(db, { removeMedia: async () => { throw new Error('PROVIDER_FAILURE'); } });
  assert.equal(result.purged, 1);
  assert.equal(result.details[0].skipped[0].reason, 'AD_ASSET_PROVIDER_UNAVAILABLE');
  assert.equal(db.records.has('events/example'), false);
});

test('the same account cannot reuse the bound asset in a different ad', async () => {
  const file = makeAdMediaPublicId('ad', 'ad-one', config.secret);
  const url = cloud(file + '.jpg');
  const asset = parseCloudinaryAsset(url, cloudName);
  assert.equal(isOwnedAdMedia(asset, 'ad', 'ad-one', config.secret), true);
  assert.equal(isOwnedAdMedia(asset, 'ad', 'ad-two', config.secret), false);
  assert.equal(isOwnedAdMedia(asset, 'ad-receipt', 'ad-one', config.secret), false);
  await assert.rejects(resolvePurgeMedia([{ url, scope: 'ad', adId: 'ad-two' }],
    new Set(), async () => new Map(), config), /OWNERSHIP_UNVERIFIED/);
  await assert.rejects(resolvePurgeMedia([{ url, scope: 'ad', adId: 'ad-one' }],
    new Set(), async () => new Map([[asset.key, new Set(['events/other'])]]), config), /ASSET_SHARED/);
});

test('purge preserves roots on partial media failure, retries idempotently, and removes only scoped records', async () => {
  const mediaUrl = cloud(makeAdMediaPublicId('ad', 'request', config.secret) + '.mp4', 'video');
  const receipt = cloud(makeOwnedPublicId('booking-receipt', 'buyer', config.secret) + '.jpg');
  const adReceipt = cloud(makeAdMediaPublicId('ad-receipt', 'request', config.secret) + '.jpg');
  const db = store({
    ...eventRecords({ archiveExpiresAt: iso(now - 45 * dayMs), archivedAt: iso(now - 31 * dayMs), isArchived: true, mediaUrl },
      { status: 'archived', receiptImage: adReceipt }),
    'bookings/booking': { eventId: 'example', eventDate: iso(now - 10 * dayMs), receiptImage: receipt, userId: 'buyer' },
    'bookings/unrelated': { eventId: 'other', receiptImage: '' },
    'ad_reports/example': { campaigns: ['example-campaign'] },
    'ad_reports/example/days/2026-10-01': { views: 9 },
    'ad_reports/other': { views: 8 },
    'ad_change_requests/request-edit': { targetId: 'request', status: 'approved' },
    'ad_change_rate_limits/limit': { targetId: 'request' },
    'notifications/publish': { relatedEventId: 'example', targetEventId: 'example' },
    'notifications/another-approval': { relatedEventId: 'other', read: false },
    'marketer_rules/scoped': { scope: 'event', targetId: 'example', eventSnapshot: {mediaUrl} },
    'marketer_rules/default': { scope: 'default', targetId: 'default' },
    'marketer_ledger/existing': { eventId: 'example', status: 'available', amount: 10 },
  });
  const calls = [];
  let fail = true;
  const removeMedia = async asset => {
    calls.push(asset.key);
    if (fail && calls.length === 2) throw new Error('PROVIDER_FAILURE');
  };
  assert.equal((await run(db, { removeMedia })).failed, 1);
  assert.ok(db.records.has('events/example') && db.records.has('ad_submissions/request') && db.records.has('bookings/booking'));
  assert.equal(db.records.get('events/example').adPurgeStarted, true);
  fail = false;
  assert.equal((await run(db, { now: now + dayMs, removeMedia })).purged, 1);
  for (const path of ['events/example', 'ad_submissions/request', 'bookings/booking', 'ad_reports/example', 'ad_reports/example/days/2026-10-01', 'ad_change_requests/request-edit', 'ad_change_rate_limits/limit', 'notifications/publish', 'marketer_rules/scoped']) {
    assert.equal(db.records.has(path), false, path);
  }
  for (const path of ['bookings/unrelated','ad_reports/other','marketer_rules/default','marketer_ledger/existing']) assert.equal(db.records.has(path), true);
  assert.deepEqual([...db.records.keys()].filter(path => path.startsWith('notifications/')), ['notifications/another-approval']);
  assert.equal(db.records.get('notifications/another-approval').read, false);
  assert.equal(new Set(calls).size, 3);
  assert.equal(calls.length, 5);
});

test('booking receipts wait exactly 24h; both receipt aliases are removed together without changing the booking', async () => {
  const url = cloud('receipt.jpg');
  const db = store({ 'bookings/test': { eventDate: iso(now - dayMs), receiptImage: url, receiptUrl: url, status: 'approved' } });
  const snapshot = await db.collection('bookings').doc('test').get();
  const getReferences = () => loadAssetReferences(db, cloudName);
  let calls = 0;
  const removeMedia = async () => { calls++; };
  assert.equal(bookingReceiptDueAt(snapshot.data()), now);
  assert.equal(await deleteBookingReceipt(db, snapshot, now - 1, getReferences, config, removeMedia), false);
  assert.equal(await deleteBookingReceipt(db, snapshot, now, getReferences, config, removeMedia), true);
  assert.equal(calls, 1);
  assert.deepEqual([db.records.get('bookings/test').receiptImage, db.records.get('bookings/test').receiptUrl, db.records.get('bookings/test').status], ['', '', 'approved']);
});

test('a recent booking stops ad purge before any operation on its receipt', async () => {
  const db = store({
    ...eventRecords({ adExpiresAt: iso(now - 20 * dayMs) }),
    'bookings/test': { eventId: 'example', eventDate: iso(now - dayMs + 1), receiptImage: cloud('receipt.jpg') },
  });
  let called = false;
  assert.equal((await run(db, { removeMedia: async () => { called = true; } })).failed, 1);
  assert.equal(called, false);
  assert.equal(db.records.get('events/example').lifecycleIssue, 'BOOKING_RETENTION_NOT_MET');
});

async function invoke(handler, request) {
  let code;
  let result;
  await handler(request, {
    setHeader() {},
    status(value) { code = value; return this; },
    json(value) { result = value; return this; },
  });
  return { code, result };
}

test('dry-run inventory exposes matched records to admins without writing, and preview cron does not open Firestore', async () => {
  const db = store({ ...eventRecords({ archiveExpiresAt: iso(now - 45 * dayMs), archivedAt: iso(now - 31 * dayMs), isArchived: true }), 'users/admin': { isAdmin: true } });
  const inventory = await inventoryAds(db, null, now, config);
  assert.equal(inventory.items[0].phase, 'purge');
  assert.equal(inventory.items[0].submissionId, 'request');
  const handler = createAdCleanupHandler({ getDb: () => db, verifyUser: async req => ({uid: req.actor}), getMediaConfig: () => config, canWrite: () => false, clock: () => now });
  assert.equal((await invoke(handler, { method: 'POST', body: { action: 'inventory' }, actor: 'member' })).code, 403);
  assert.equal((await invoke(handler, { method: 'POST', body: { action: 'inventory' }, actor: 'admin' })).code, 200);
  assert.equal((await invoke(handler, { method: 'POST', body: { action: 'queue', eventId: 'example' }, actor: 'admin' })).code, 400);
  assert.deepEqual(db.effects, []);

  const previousSecret = process.env.CRON_SECRET;
  const previousVercel = process.env.VERCEL_ENV;
  const previousSwitch = process.env.AD_LIFECYCLE_PURGE_ENABLED;
  process.env.CRON_SECRET = 'local-only';
  try {
    const request = { method: 'GET', headers: { authorization: 'Bearer local-only' } };
    let databaseOpened = false;
    const getDb = () => { databaseOpened = true; };
    process.env.VERCEL_ENV = 'preview';
    process.env.AD_LIFECYCLE_PURGE_ENABLED = 'true';
    const unconfigured = createAdCleanupHandler({ getDb });
    assert.equal((await invoke(unconfigured, request)).result.error, 'AD_PURGE_DISABLED');
    process.env.VERCEL_ENV = 'production';
    delete process.env.AD_LIFECYCLE_PURGE_ENABLED;
    assert.equal((await invoke(unconfigured, request)).result.error, 'AD_PURGE_DISABLED');
    assert.equal((await invoke(createBookingReceiptHandler({ getDb, canWrite: () => false }), request)).code, 503);
    assert.equal(databaseOpened, false);
  } finally {
    if (previousSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previousSecret;
    if (previousVercel === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = previousVercel;
    if (previousSwitch === undefined) delete process.env.AD_LIFECYCLE_PURGE_ENABLED;
    else process.env.AD_LIFECYCLE_PURGE_ENABLED = previousSwitch;
  }
});

test('booking hidden by its owner remains traceable until receipt retention is met', async () => {
  const retainUntil = now + dayMs;
  const db = store({
    'bookings/hidden': {
      eventId: 'event', eventDate: iso(now), receiptImage: 'data:image/png;base64,AAAA',
      deletedFromBookingsAt: iso(now), status: 'cancelled',
    },
  });
  const snapshot = await db.collection('bookings').doc('hidden').get();
  const untouchedMedia = () => assert.fail('Inline receipts never call Cloudinary');
  assert.equal(await deleteBookingReceipt(db, snapshot, retainUntil - 1, untouchedMedia, config, untouchedMedia), false);
  assert.equal(db.records.has('bookings/hidden'), true);
  assert.equal(await deleteBookingReceipt(db, snapshot, retainUntil, untouchedMedia, config, untouchedMedia), true);
  assert.equal(db.records.has('bookings/hidden'), false);
});

function renewalInput(event, options = {}) {
  const { adType = 'free', mode = 'en', days = 7, total = 0, receiptImage = '', eventData = {} } = options;
  return {
    adType, contentLangMode: mode, phone: '01012345678', invoiceNumber: 'LOCAL-RENEWAL',
    pricing: { days, total }, receiptImage,
    eventData: {
      category: 'party', subcategory: 'latin-party', eventDate: event.eventDate?.slice(0, 10) || '2027-02-02',
      eventStartTime: event.eventStartTime || '', eventEndDate: event.eventEndDate || event.eventDate?.slice(0, 10) || '2027-02-02',
      mediaType: event.mediaType, mediaUrl: event.mediaUrl,
      titleAr: 'سهرة القاهرة', descriptionAr: 'تفاصيل الموعد', titleEn: 'Cairo event', descriptionEn: 'New event details',
      ...eventData,
    },
  };
}

function renewalApi(db, clock) {
  const handler = createAdChangeRequestsHandler({ getDb: () => db, verifyUser: async req => ({ uid: req.actor }), clock, getMediaConfig: () => config });
  return {
    request: (actor = 'owner', proposedData = renewalInput(db.records.get('events/example') || {})) =>
      invoke(handler, { actor, method: 'POST', body: { targetId: 'request', requestType: 'renew', proposedData } }),
    review: (requestId, decision, actor = 'admin') => invoke(handler,
      { actor, method: 'POST', body: { action: 'review', requestId, decision } }),
  };
}

test('the server blocks early, late, foreign, and duplicate renewal requests independently of the scheduler', async () => {
  const db = store(eventRecords({ adExpiresAt: iso(now) }));
  let clock = now - 1;
  const api = renewalApi(db, () => clock);
  assert.equal((await api.request()).code, 409);
  clock = now;
  assert.equal((await api.request('different-account')).code, 403);
  const [first, second] = await Promise.all([api.request(), api.request()]);
  assert.equal(first.code, 200);
  assert.equal(first.result.id, second.result.id);
  assert.equal(second.result.alreadyPending, true);
  assert.equal([...db.records.keys()].filter(path => path.startsWith('ad_change_requests/')).length, 1);
  clock = now + 15 * dayMs;
  assert.equal((await api.request()).code, 409);
  assert.equal(db.records.get('events/example').renewalRequestId, first.result.id);
});

test('approval after the cutoff starts the approved term and preserves event and reporting identity', async () => {
  const db = store({
    ...eventRecords({ adExpiresAt: iso(now), eventDate: iso(now + 40 * dayMs), adDurationDays: 6, viewsCount: 174, likesCount: 5, isPaused: true }),
    'users/admin': { isAdmin: true }, 'ad_reports/example': { views: 174 },
    'bookings/existing': { eventId: 'example', status: 'approved' },
  });
  let clock = now + dayMs;
  const api = renewalApi(db, () => clock);
  const { result: { id } } = await api.request();
  clock = now + 16 * dayMs;
  assert.equal((await api.review(id, 'approve', 'owner')).code, 403);
  assert.equal((await api.review(id, 'approve')).code, 200);
  const event = db.records.get('events/example');
  assert.deepEqual([event.eventRef, event.viewsCount, event.likesCount, event.isPaused, event.renewalRequestId], [1005, 174, 5, true, null]);
  assert.equal(event.eventDate, iso(now + 40 * dayMs));
  assert.equal(event.adExpiresAt, iso(clock + 7 * dayMs));
  assert.equal(event.bookingOccurrenceId, undefined);
  assert.equal(event.lifecycleDueAt, iso(clock + 22 * dayMs));
  assert.equal(db.records.get('ad_reports/example').views, 174);
  assert.equal(db.records.get('bookings/existing').status, 'approved');
  assert.equal((await api.review(id, 'approve')).code, 409);
});

test('rejection keeps the original deadline and does not leave either a pending flag or a new grace period', async () => {
  const db = store({ ...eventRecords({ adExpiresAt: iso(now) }), 'users/admin': { isAdmin: true } });
  let clock = now + dayMs;
  const api = renewalApi(db, () => clock);
  const { result: { id } } = await api.request();
  clock = now + 20 * dayMs;
  assert.equal((await api.review(id, 'reject')).code, 200);
  assert.equal(db.records.get('events/example').adExpiresAt, iso(now));
  assert.equal(db.records.get('events/example').lifecycleDueAt, iso(now + 15 * dayMs));
  assert.equal(db.records.get('events/example').renewalRequestId, null);
  assert.equal((await api.request()).code, 409);
  assert.equal((await run(db, { now: clock })).purged, 1);
});


test('new submissions need an explicit valid future end date, while old ads retain their cutoff', () => {
  const event = { eventDate: '2026-12-02', eventStartTime: '20:00' };
  assert.equal(hasValidSubmissionEnd(event, now), false);
  assert.ok(Number.isFinite(verifiedAdExpiry(event)));
  assert.equal(hasValidSubmissionEnd({ ...event, eventEndDate: '2026-02-31' }, now), false);
  assert.equal(hasValidSubmissionEnd({ ...event, eventEndDate: '2026-12-02', eventEndTime: '19:00' }, now), false);
  assert.equal(hasValidSubmissionEnd({ ...event, eventEndDate: '2026-12-02' }, now), true);
  assert.equal(hasValidSubmissionEnd({ eventEndDate: '2026-12-02' }, now), true);
});

test('one lifecycle uses the earlier of publication and scheduled ending and distinguishes request approval', () => {
  const event = {
    id: 'skyrim', mediaUrl: cloud('test.jpg'), eventDate: '2026-12-01', eventStartTime: '21:00',
    eventEndDate: '2026-12-02', eventEndTime: '02:00', adExpiresAt: '2026-12-05T00:00:00Z',
  };
  const cutoff = Date.parse('2026-12-02T00:00:00Z');
  assert.equal(adExpiryDetails(event).expiresAt, cutoff);
  assert.equal(adExpiryDetails(event).publicationEnd, Date.parse(event.adExpiresAt));
  assert.equal(getPublishedAdState(event, cutoff - 1), 'active');
  assert.equal(getPublishedAdState(event, cutoff), 'expired');
  assert.equal(getPublishedAdState({ ...event, isPaused: true }, cutoff - 1), 'paused');
  assert.equal(getAdSubmissionState({ status: 'approved' }, undefined), 'unpublished');
  assert.equal(getAdSubmissionState({ status: 'pending' }, undefined), 'pending');
  assert.equal(getAdSubmissionState({ status: 'approved' }, { ...event, mediaUrl: '' }, cutoff - 1), 'unpublished');
  assert.equal(adExpiryDetails({ ...event, adExpiresAt: '2026-12-01T20:00:00Z' }).expiresAt, Date.parse('2026-12-01T20:00:00Z'));
  assert.equal(adExpiryDetails({ ...event, eventEndDate: '2026-12-01', eventEndTime: '19:00' }).issue, 'EVENT_END_PRECEDES_START');
  assert.equal(adExpiryDetails({ category: 'party', adExpiresAt: event.adExpiresAt }).issue, 'EVENT_END_MISSING');
  assert.equal(adExpiryDetails({ category: 'services', adExpiresAt: event.adExpiresAt }).expiresAt, Date.parse(event.adExpiresAt));
});

test('an ended event can only renew with a different valid future schedule, and approval preserves its identity', async () => {
  const ended = '2026-11-25T12:00:00Z';
  const db = store({
    ...eventRecords({ adExpiresAt: iso(now + 20 * dayMs), eventDate: ended, eventEndDate: ended, viewsCount: 51 }),
    'users/admin': { isAdmin: true }, 'bookings/former': { eventId: 'example', status: 'approved' },
  });
  const api = renewalApi(db, () => now);
  const event = db.records.get('events/example');
  const invalid = renewalInput(event, { eventData: { eventEndDate: '2026-11-25' } });
  assert.equal((await api.request('owner', invalid)).result.error, 'INVALID_RENEWAL_SCHEDULE');
  const replacement = renewalInput(event, { eventData: {
    eventDate: '2026-12-05', eventStartTime: '20:00', eventEndDate: '2026-12-06', eventEndTime: '01:00',
  } });
  const response = await api.request('owner', replacement);
  assert.equal(response.code, 200);
  assert.equal(db.records.get('events/example').adExpiresAt, iso(now + 20 * dayMs));
  assert.equal(db.records.get('ad_change_requests/' + response.result.id).renewalDeadline, '2026-12-10T12:00:00.000Z');
  assert.equal((await api.review(response.result.id, 'approve')).code, 200);
  const renewed = db.records.get('events/example');
  assert.equal(renewed.eventDate, '2026-12-05T00:00:00.000Z');
  assert.equal(renewed.eventEndTime, '01:00');
  assert.equal(renewed.bookingOccurrenceId, response.result.id);
  assert.equal(renewed.eventRef, 1005);
  assert.equal(renewed.viewsCount, 51);
  assert.equal(db.records.get('bookings/former').bookingOccurrenceId, undefined);
});

test('the same reference does not cross-link separate publications; orphaned requests are audited read-only', async () => {
  const first = { id: 'first', eventRef: 3865, creatorId: 'owner', eventEndDate: iso(now - 20 * dayMs) };
  const second = { ...first, id: 'second', eventRef: '3865', creatorId: 'owner-b' };
  const request = { id: 'request', status: 'approved', advertiserId: 'owner-b', eventRef: 3865 };
  assert.equal(findLinkedPublishedAd([first, second], request).id, 'second');
  assert.equal(findLinkedPublishedAd([{ ...first, creatorId: 'owner-b' }, second], request), undefined);
  assert.equal(findLinkedPublishedAd([first, second], { ...request, eventData: { id: first.id } }), undefined);
  const db = store({ 'events/first': first, 'events/second': second,
    'ad_submissions/request': request, 'ad_submissions/orphan': { ...request, eventData: { id: 'missing' } },
    'bookings/first': { eventId: 'first' }, 'ad_reports/second': { views: 21 },
  });
  const audit = await auditAdReference(db, 3865);
  assert.equal(audit.events.length, 2);
  assert.equal(audit.submissions.find(item => item.id === 'request').verifiedEventId, 'second');
  assert.equal(audit.dependencies.find(item => item.eventId === 'first').bookings, 1);
  const inventory = await inventoryAds(db, 'submissions:', now, config);
  assert.deepEqual(inventory.items.map(item => item.submissionId), ['orphan']);
  assert.deepEqual(db.effects, []);
});

test('unique reference allocation is idempotent, seeds numeric strings, and never changes a published reference', async () => {
  const db = store({ 'events/existing': { eventRef: '3881' } });
  const values = await Promise.all([reserveEventReference(db, 'one'), reserveEventReference(db, 'two'), reserveEventReference(db, 'one')]);
  assert.deepEqual(values, [3882, 3883, 3882]);
  assert.equal(await reserveEventReference(db, 'existing'), 3881);
  assert.equal(db.records.get('events/existing').eventRef, '3881');
});


test('checkout proposal enforces price and receipt, applies plan, saves only specified languages and guards exclusive ads', async () => {
  const db = store({
    'app_config/pricing': { standard: { basePrice: 500, extraDayPrice: 20, videoSurchargePercentage: 10 } },
    ...eventRecords({ adExpiresAt: iso(now), adType: 'free' }, { receiptImage: cloud(makeOwnedPublicId('ad-receipt', 'owner', config.secret) + '.jpg') }),
    'users/admin': { isAdmin: true },
  });
  const api = renewalApi(db, () => now);
  const event = db.records.get('events/example');
  const video = cloud(makeAdMediaPublicId('ad', 'request', config.secret) + '.mp4', 'video');
  const receipt = cloud(makeAdMediaPublicId('ad-receipt', 'request', config.secret) + '.jpg');
  const options = { adType: 'standard', mode: 'ar', days: 9, receiptImage: receipt,
    eventData: { mediaUrl: video, mediaType: 'video', priceAr: '200', priceEn: '200' } };
  assert.equal((await api.request('owner', renewalInput(event, { ...options, total: 590 }))).result.error, 'RENEWAL_PRICE_CHANGED');
  assert.equal((await api.request('owner', renewalInput(event, { ...options, total: 594, receiptImage: '' }))).result.error, 'INVALID_RENEWAL_RECEIPT');
  assert.equal((await api.request('owner', renewalInput(event, { ...options, total: 594, adType: 'free' }))).result.error, 'INVALID_RENEWAL_MEDIA');
  assert.equal(db.records.get('events/example').renewalRequestId, undefined);
  const accepted = await api.request('owner', renewalInput(event, { ...options, total: 594 }));
  assert.equal(accepted.code, 200);
  const record = db.records.get('ad_change_requests/' + accepted.result.id).proposedData;
  assert.equal(record.pricing.total, 594);
  assert.equal(record.eventData.titleEn, '');
  assert.equal(record.eventData.descriptionEn, '');
  assert.equal(record.receiptImage, receipt);
  assert.equal(db.records.get('events/example').adType, 'free');
  assert.equal((await api.review(accepted.result.id, 'approve')).code, 200);
  const published = db.records.get('events/example');
  assert.equal(published.adType, 'standard');
  assert.equal(published.contentLangMode, 'ar');
  assert.equal(published.titleAr, 'سهرة القاهرة');
  assert.equal(published.titleEn, '');
  assert.equal(published.mediaType, 'video');
  assert.equal(published.showBookingButton, true);
  assert.equal(published.adDurationDays, 9);
  assert.equal(db.records.get('ad_submissions/request').retiredReceiptUrls.length, 1);

  const exclusive = store(eventRecords({ adExpiresAt: iso(now), position: 1 }));
  assert.equal((await renewalApi(exclusive, () => now).request()).result.error, 'EXCLUSIVE_AD_ADMIN_ONLY');
});

test('a bilingual free renewal stays free, removes paid features and cannot exceed one request per week', async () => {
  const db = store({
    ...eventRecords({ adExpiresAt: iso(now), isFeatured: true, adType: 'vip', price: '700', ticketPrice: 700 }),
    'users/admin': { isAdmin: true },
    'app_config/pricing': { free: { basePrice: 999 } },
  });
  const api = renewalApi(db, () => now);
  const proposal = renewalInput(db.records.get('events/example'), { mode: 'both', eventData: { priceAr: '700', styles: ['Salsa'] } });
  const response = await api.request('owner', proposal);
  assert.equal(response.code, 200);
  assert.equal(db.records.get('ad_change_requests/' + response.result.id).proposedData.pricing.total, 0);
  assert.equal((await api.review(response.result.id, 'approve')).code, 200);
  const event = db.records.get('events/example');
  assert.deepEqual([event.adType, event.contentLangMode, event.isFeatured, event.showBookingButton, event.ticketPrice], ['free', 'both', false, false, '']);
  assert.deepEqual(event.styles, []);
  assert.equal(event.priceAr, '');
  db.records.set('events/example', { ...event, adExpiresAt: iso(now) });
  assert.equal((await api.request('owner', proposal)).result.error, 'FREE_RENEWAL_LIMIT');
});

test('orphan cleanup removes only old verified detached records and preserves each possible live relationship', async () => {
  const old = iso(now - 40 * dayMs);
  const db = store({
    'ad_submissions/eligible': { status: 'approved', eventData: { id: 'gone' }, submittedAt: old },
    'ad_submissions/active-link': { status: 'approved', eventRef: '3865', submittedAt: old },
    'ad_submissions/booking-link': { status: 'archived', eventData: { id: 'booking-parent' }, submittedAt: old },
    'ad_submissions/new-paid': { status: 'rejected', adMediaPolicyVersion: 2, submittedAt: old },
    'ad_submissions/pending': { status: 'pending', eventData: { id: 'missing' }, submittedAt: old },
    'ad_submissions/conflicting-change': { status: 'approved', eventData: { id: 'absent' }, submittedAt: old },
    'ad_change_requests/associated': { targetId: 'eligible', status: 'rejected', eventId: 'gone', submittedAt: old },
    'ad_change_requests/protected': { targetId: 'conflicting-change', status: 'pending', submittedAt: old },
    'ad_change_requests/standalone': { targetId: 'missing-request', status: 'rejected', eventId: 'missing-event', submittedAt: old },
    'bookings/protected': { eventId: 'booking-parent' },
    'events/active': { eventRef: 3865, adExpiresAt: iso(now + 30 * dayMs), lifecycleVersion: adLifecycleVersion },
  });
  const first = await run(db);
  assert.deepEqual(first.orphans.removed.map(item => item.id), ['eligible']);
  assert.equal(db.records.has('ad_change_requests/associated'), false);
  for (const id of ['active-link', 'booking-link', 'new-paid', 'pending', 'conflicting-change']) {
    assert.equal(db.records.has('ad_submissions/' + id), true, id);
  }
  assert.equal(db.records.has('events/active'), true);
  const second = await run(db);
  assert.deepEqual(second.orphans.removed.map(item => item.id), ['standalone']);
});

test('an advertiser can discard only their detached rejected submission with an assigned reference', async () => {
  const rejected = {
    status: 'rejected', advertiserId: 'owner', eventRef: 3871, invoiceNumber: 'DWM-INV-483200',
    submittedAt: iso(now), mediaUrl: cloud('unverified-legacy.jpg'),
  };
  const db = store({
    'ad_submissions/rejected': rejected,
    'ad_submissions/linked': { ...rejected, eventRef: 3872 },
    'ad_submissions/unrelated': { ...rejected, eventRef: 3873 },
    'events/active': { eventRef: '3872' },
  });
  const handler = createAdCleanupHandler({
    getDb: () => db, verifyUser: async req => ({ uid: req.actor }),
    getMediaConfig: () => config, canWrite: () => true, clock: () => now,
    removeMedia: async () => assert.fail('Unverified media must be retained'),
  });
  const discard = (actor, submissionId) => invoke(handler, {
    method: 'POST', actor, body: { action: 'discard-rejected-ad', submissionId },
  });
  assert.equal((await discard('other', 'rejected')).code, 409);
  assert.equal((await discard('owner', 'linked')).code, 409);
  assert.deepEqual(db.effects, []);
  assert.deepEqual(await discard('owner', 'rejected'), { code: 200, result: { success: true, skipped: 1 } });
  assert.equal(db.records.has('ad_submissions/rejected'), false);
  assert.equal(db.records.has('ad_submissions/unrelated'), true);
  assert.equal(db.records.has('ad_submissions/linked'), true);
  assert.equal(db.records.has('events/active'), true);
});

test('owners can discard pending unpublished requests but only pause and resume live publications', async () => {
  const db = store({
    ...eventRecords({ adExpiresAt: iso(now + dayMs) }),
    'ad_submissions/pending': { status: 'pending', advertiserId: 'owner', eventRef: 3970 },
    'ad_change_requests/edit': { status: 'pending', advertiserId: 'owner', targetId: 'pending', requestType: 'edit' },
    'bookings/kept': { eventId: 'example' },
  });
  const handler = createAdCleanupHandler({
    getDb: () => db, verifyUser: async req => ({ uid: req.actor }),
    getMediaConfig: () => config, canWrite: () => true, clock: () => now,
  });
  const request = (actor, body) => invoke(handler, { method: 'POST', actor, body });
  const discard = submissionId => request('owner', { action: 'discard-unpublished-ad', submissionId });
  const pause = (actor, paused) => request(actor, { action: 'set-advertiser-pause', submissionId: 'request', paused });
  assert.equal((await discard('request')).code, 409);
  assert.equal((await pause('someone-else', true)).code, 409);
  assert.equal((await pause('owner', true)).code, 200);
  const paused = db.records.get('events/example');
  assert.equal(getPublishedAdState(paused, now), 'paused');
  assert.equal(paused.adExpiresAt, iso(now + dayMs));
  assert.equal(db.records.has('bookings/kept'), true);
  assert.equal((await discard('request')).code, 409);
  assert.equal((await pause('owner', false)).code, 200);
  assert.equal(getPublishedAdState(db.records.get('events/example'), now), 'active');
  db.records.set('events/example', { ...paused, isPaused: true });
  assert.equal((await pause('owner', false)).code, 409);
  assert.equal((await discard('pending')).code, 200);
  assert.equal(db.records.has('ad_submissions/pending'), false);
  assert.equal(db.records.has('ad_change_requests/edit'), false);
});

test('legacy approved cards follow visibility and never delete an unverified publication by reference', async () => {
  const db = store({
    ...eventRecords({ adExpiresAt: iso(now - dayMs) }),
    'ad_submissions/detached': { status: 'approved', advertiserId: 'owner', eventRef: 3971 },
    'ad_submissions/legacy-ambiguous': { status: 'approved', advertiserId: 'owner', eventRef: 3972 },
    'events/legacy-record': { eventRef: '3972', createdSource: 'admin', adExpiresAt: iso(now - dayMs) },
  });
  assert.equal(advertiserAdAction(db.records.get('ad_submissions/detached'), undefined, now), 'discard');
  assert.equal(advertiserAdAction(db.records.get('ad_submissions/request'), db.records.get('events/example'), now), 'discard');
  const handler = createAdCleanupHandler({
    getDb: () => db, verifyUser: async req => ({ uid: req.actor }),
    getMediaConfig: () => config, canWrite: () => true, clock: () => now,
  });
  const discard = submissionId => invoke(handler, { method: 'POST', actor: 'owner',
    body: { action: 'discard-unpublished-ad', submissionId } });
  assert.equal((await discard('legacy-ambiguous')).code, 409);
  assert.equal(db.records.has('events/legacy-record'), true);
  assert.equal(db.records.has('ad_submissions/legacy-ambiguous'), true);
  assert.equal((await discard('detached')).code, 200);
  assert.equal(db.records.has('ad_submissions/detached'), false);
  assert.equal((await discard('request')).code, 200);
  assert.equal(db.records.has('events/example'), false);
  assert.equal(db.records.has('ad_submissions/request'), false);
});


test('ordinary edits cannot create or change publication identity', () => {
  const draft = { status: 'pending', eventData: { titleEn: 'Example' } };
  assert.equal(hasAdPublicationIdentity(draft), false);
  assert.equal(hasAdPublicationIdentity({ ...draft, eventData: { id: 'old' } }), true);
  assert.equal(hasAdPublicationIdentity({ ...draft, eventRef: 3871 }), true);
  assert.equal(sameAdPublicationIdentity(draft, { ...draft, eventData: { titleEn: 'Edited' } }), true);
  assert.equal(sameAdPublicationIdentity(draft, { ...draft, eventData: { id: 'fake' } }), false);
  assert.equal(sameAdPublicationIdentity({ eventData: { id: 'one', eventRef: 1 } }, { eventData: { id: 'one', eventRef: 2 } }), false);
});

test('legacy rejected request with uniquely claimed missing publication can remove orphan reports and obsolete review flags', async () => {
  const old = iso(now - 30 * dayMs);
  const db = store({
    'ad_submissions/tiki': { status: 'rejected', advertiserId: 'owner', eventRef: 3871, eventData: { id: 'old-event' },
      renewalRequest: true, mediaChangeRequest: true, reviewedAt: old, submittedAt: old },
    'ad_reports/old-event': { views: 12 },
    'ad_reports/old-event/days/day-one': { views: 12 },
    'notifications/old': { relatedEventId: 'old-event' },
    'events/live': { eventRef: 3881, creatorId: 'owner', adExpiresAt: iso(now + dayMs) },
  });
  const audit = await auditAdReference(db, 3871, now, config);
  assert.equal(audit.dependencies.find(item => item.eventId === 'old-event').adReport, true);
  assert.equal(audit.submissions[0].cleanupDiagnostic.reason, null);
  assert.deepEqual(db.effects, []);
  const handler = createAdCleanupHandler({ getDb: () => db, verifyUser: async () => ({ uid: 'owner' }),
    getMediaConfig: () => config, canWrite: () => true, clock: () => now, removeMedia: async () => {} });
  assert.equal((await invoke(handler, { method: 'POST', body: { action: 'discard-rejected-ad', submissionId: 'tiki' } })).code, 200);
  for (const path of ['ad_submissions/tiki', 'ad_reports/old-event', 'ad_reports/old-event/days/day-one', 'notifications/old']) assert.equal(db.records.has(path), false, path);
  assert.equal(db.records.has('events/live'), true);
});

test('legacy cleanup never guesses ownership when another request claims the same identity', async () => {
  const old = iso(now - 30 * dayMs);
  const ad = { status: 'rejected', advertiserId: 'owner', eventRef: 3871, eventData: { id: 'old-event' }, reviewedAt: old };
  const db = store({ 'ad_submissions/tiki': ad, 'ad_submissions/other': { ...ad, advertiserId: 'other' },
    'ad_reports/old-event': { views: 12 } });
  const audit = await auditAdReference(db, 3871, now, config);
  assert.equal(audit.submissions[0].cleanupDiagnostic.reason, 'COMPETING_LEGACY_REQUESTS');
  const handler = createAdCleanupHandler({ getDb: () => db, verifyUser: async () => ({ uid: 'owner' }),
    getMediaConfig: () => config, canWrite: () => true, clock: () => now });
  assert.equal((await invoke(handler, { method: 'POST', body: { action: 'discard-rejected-ad', submissionId: 'tiki' } })).code, 409);
  assert.equal(db.records.has('ad_submissions/tiki'), true);
  assert.equal(db.records.has('ad_reports/old-event'), true);
});

test('legacy discard removes verified historical-only change requests and retains unrelated changes', async () => {
  const old = iso(now - 30 * dayMs);
  const db = store({
    'ad_submissions/tiki': { status: 'rejected', advertiserId: 'owner', eventRef: 3871, eventData: { id: 'old-event' }, reviewedAt: old },
    'ad_change_requests/old-only': { eventId: 'old-event', advertiserId: 'owner', status: 'rejected' },
    'ad_change_requests/both': { targetId: 'tiki', eventId: 'old-event', advertiserId: 'owner', status: 'approved' },
    'ad_change_requests/unrelated': { eventId: 'other-event', advertiserId: 'owner', status: 'rejected' },
    'ad_reports/old-event': { views: 12 },
  });
  const audit = await auditAdReference(db, 3871, now, config);
  assert.equal(audit.submissions[0].cleanupDiagnostic.reason, null);
  assert.equal(audit.dependencies.find(item => item.eventId === 'old-event').changeRequests, 2);
  assert.deepEqual(db.effects, []);
  const handler = createAdCleanupHandler({ getDb: () => db, verifyUser: async () => ({ uid: 'owner' }),
    getMediaConfig: () => config, canWrite: () => true, clock: () => now, removeMedia: async () => {} });
  assert.equal((await invoke(handler, { method: 'POST', body: { action: 'discard-rejected-ad', submissionId: 'tiki' } })).code, 200);
  for (const path of ['ad_submissions/tiki', 'ad_change_requests/old-only', 'ad_change_requests/both', 'ad_reports/old-event']) assert.equal(db.records.has(path), false, path);
  assert.equal(db.records.has('ad_change_requests/unrelated'), true);
});

test('legacy discard blocks conflicting, unowned or unresolved historical changes before any deletion', async () => {
  const old = iso(now - 30 * dayMs);
  for (const [change, reason] of [
    [{ targetId: 'other', advertiserId: 'owner', status: 'approved' }, 'HISTORICAL_CHANGE_OWNERSHIP_UNVERIFIED'],
    [{ advertiserId: 'other-owner', status: 'rejected' }, 'HISTORICAL_CHANGE_OWNERSHIP_UNVERIFIED'],
    [{ status: 'rejected' }, 'HISTORICAL_CHANGE_OWNERSHIP_UNVERIFIED'],
    [{ advertiserId: 'owner', status: 'pending', requestType: 'renew' }, 'UNRESOLVED_CHANGE_REQUEST'],
  ]) {
    const db = store({
      'ad_submissions/tiki': { status: 'rejected', advertiserId: 'owner', eventRef: 3871, eventData: { id: 'old-event' }, reviewedAt: old },
      'ad_change_requests/historical': { eventId: 'old-event', ...change },
      'ad_reports/old-event': { views: 12 },
    });
    const audit = await auditAdReference(db, 3871, now, config);
    assert.equal(audit.submissions[0].cleanupDiagnostic.reason, reason);
    const handler = createAdCleanupHandler({ getDb: () => db, verifyUser: async () => ({ uid: 'owner' }),
      getMediaConfig: () => config, canWrite: () => true, clock: () => now, removeMedia: async () => assert.fail('Blocked discard must not delete media') });
    assert.equal((await invoke(handler, { method: 'POST', body: { action: 'discard-rejected-ad', submissionId: 'tiki' } })).code, 409);
    assert.deepEqual(db.effects, []);
    for (const path of ['ad_submissions/tiki', 'ad_change_requests/historical', 'ad_reports/old-event']) assert.equal(db.records.has(path), true, path);
  }
});

test('legacy rejected ad discards the old pending renewal-count-only request with its exact owner and target', async () => {
  const old = '2026-09-20T20:55:30.123Z';
  const db = store({
    'ad_submissions/old-ad': { status: 'rejected', advertiserId: 'owner', eventRef: 3871, eventData: { id: 'old-event' }, reviewedAt: old, renewalRequest: true },
    'ad_change_requests/old-renew': { id: 'old-renew', advertiserId: 'owner', dayKey: '2026-09-20', proposedData: { renewalCount: 1 }, requestType: 'renew', status: 'pending', submittedAt: old, targetId: 'old-ad' },
    'ad_change_rate_limits/old-limit': { advertiserId: 'owner', targetId: 'old-ad', dayKey: '2026-09-20' },
    'ad_reports/old-event': { views: 12 },
    'ad_reports/old-event/days/day-one': { views: 12 },
    'notifications/old': { relatedEventId: 'old-event' },
    'events/unrelated': { eventRef: 3881, creatorId: 'owner', adExpiresAt: iso(now + dayMs) },
    'ad_change_requests/other-renew': { targetId: 'other-ad', advertiserId: 'owner', status: 'pending', requestType: 'renew' },
  });
  const audit = await auditAdReference(db, 3871, now, config);
  assert.equal(audit.submissions[0].cleanupDiagnostic.reason, null);
  assert.deepEqual(db.effects, []);
  const handler = createAdCleanupHandler({ getDb: () => db, verifyUser: async () => ({ uid: 'owner' }),
    getMediaConfig: () => config, canWrite: () => true, clock: () => now, removeMedia: async () => {} });
  assert.equal((await invoke(handler, { method: 'POST', body: { action: 'discard-rejected-ad', submissionId: 'old-ad' } })).code, 200);
  for (const path of ['ad_submissions/old-ad', 'ad_change_requests/old-renew', 'ad_change_rate_limits/old-limit', 'ad_reports/old-event', 'ad_reports/old-event/days/day-one', 'notifications/old']) assert.equal(db.records.has(path), false, path);
  for (const path of ['events/unrelated', 'ad_change_requests/other-renew']) assert.equal(db.records.has(path), true, path);
});

test('legacy renewal exception never cancels a modern, ambiguous or live renewal', async () => {
  const old = '2026-09-20T20:55:30.123Z';
  const ad = { status: 'rejected', advertiserId: 'owner', eventRef: 3871, eventData: { id: 'old-event' }, reviewedAt: old };
  const renewal = { advertiserId: 'owner', proposedData: { renewalCount: 1 }, requestType: 'renew', status: 'pending', submittedAt: old, targetId: 'old-ad' };
  for (const [adPatch, requestPatch, extra] of [
    [{}, { renewalDetails: true }, {}],
    [{}, { lifecycleVersion: adLifecycleVersion }, {}],
    [{}, { renewalDeadline: iso(now + dayMs) }, {}],
    [{}, { eventId: 'other-event' }, {}],
    [{}, { advertiserId: 'other-owner' }, {}],
    [{}, { advertiserId: null }, {}],
    [{}, { proposedData: { renewalCount: 1, receiptImage: 'receipt' } }, {}],
    [{}, { submittedAt: iso(now + dayMs) }, {}],
    [{}, { proposedData: {} }, {}],
    [{ rejectionPolicyVersion: 1 }, {}, {}],
    [{ status: 'pending' }, {}, {}],
    [{}, {}, { 'events/old-event': { eventRef: 3871, creatorId: 'owner', adExpiresAt: iso(now + dayMs) } }],
    [{}, {}, { 'ad_submissions/competing': { ...ad } }],
  ]) {
    const db = store({ 'ad_submissions/old-ad': { ...ad, ...adPatch },
      'ad_change_requests/old-renew': { ...renewal, ...requestPatch }, ...extra });
    const handler = createAdCleanupHandler({ getDb: () => db, verifyUser: async () => ({ uid: 'owner' }),
      getMediaConfig: () => config, canWrite: () => true, clock: () => now, removeMedia: async () => assert.fail('Blocked discard must not remove media') });
    assert.equal((await invoke(handler, { method: 'POST', body: { action: 'discard-unpublished-ad', submissionId: 'old-ad' } })).code, 409);
    assert.deepEqual(db.effects, []);
    assert.equal(db.records.has('ad_submissions/old-ad'), true);
    assert.equal(db.records.has('ad_change_requests/old-renew'), true);
  }
});

test('full ad scan visits all three collections including active records, old conflicts and pending renewals, without writes', async () => {
  const db = store({
    ...eventRecords({ adExpiresAt: iso(now + dayMs), eventEndDate: '2026-12-02' }),
    ...Object.fromEntries(Array.from({ length: 12 }, (_, index) => ['events/placeholder-' + String(index).padStart(2, '0'), { isEmpty: true }])),
    'events/legacy': { eventRef: 3878, creatorId: 'different-owner', eventDate: '2026-11-22' },
    'ad_submissions/old': { status: 'approved', advertiserId: 'owner', eventRef: 3878, eventData: { id: 'legacy' } },
    'ad_submissions/rejected': { status: 'rejected', advertiserId: 'owner', eventRef: 3871 },
    'ad_change_requests/pending': { targetId: 'rejected', advertiserId: 'owner', requestType: 'renew', status: 'pending', submittedAt: '2026-09-20T20:55:30.123Z', proposedData: { renewalCount: 1 } },
    'ad_change_requests/missing': { targetId: 'missing', advertiserId: 'owner', status: 'pending' },
    'users/admin': { isAdmin: true },
  });
  let cursor;
  const items = [];
  const seen = new Set();
  do {
    const page = await scanAdLifecyclePage(db, cursor, now);
    assert.equal(page.readOnly, true);
    items.push(...page.items);
    cursor = page.nextCursor;
    assert.ok(!seen.has(cursor));
    seen.add(cursor);
  } while (cursor);
  assert.equal(items.length, 19);
  assert.equal(items.filter(item => item.collection === 'events').length, 14);
  const old = items.find(item => item.id === 'old');
  assert.ok(old.issues.includes('PUBLICATION_RECORD_EXISTS'));
  assert.equal(old.candidates[0].ownerMatches, false);
  assert.ok(items.find(item => item.id === 'pending').issues.includes('PENDING_CHANGE_ON_REJECTED_AD'));
  assert.ok(items.find(item => item.id === 'missing').issues.includes('CHANGE_TARGET_MISSING'));
  assert.equal(items.filter(item => item.placeholder).length, 12);
  assert.deepEqual(db.effects, []);
  const handler = createAdCleanupHandler({ getDb: () => db, verifyUser: async req => ({ uid: req.actor }),
    canWrite: () => false, clock: () => now, removeMedia: async () => assert.fail('Scan must not delete media') });
  assert.equal((await invoke(handler, { method: 'POST', body: { action: 'scan-all-ads' }, actor: 'member' })).code, 403);
  assert.equal((await invoke(handler, { method: 'POST', body: { action: 'scan-all-ads' }, actor: 'admin' })).code, 200);
  assert.equal((await invoke(handler, { method: 'POST', body: { action: 'scan-all-ads', cursor: 'users:' }, actor: 'admin' })).code, 400);
  assert.deepEqual(db.effects, []);
});

test('legacy empty records are inspected for retained fields and dependencies without modifying records', async () => {
  const db = store({
    'events/old': { isEmpty: true, eventRef: 1015, creatorId: 'owner', contact: { phone: 'test' }, titleEn: '', priceEn: '250 EGP' },
    'events/other': { isEmpty: true, eventRef: 1016 },
    'ad_submissions/old-ad': { eventRef: 1015, eventData: { id: 'missing-event', eventRef: 1015 }, advertiserId: 'owner', status: 'archived' },
    'bookings/booking': { eventId: 'old' }, 'ad_reports/old': { views: 1 }, 'ad_reports/old/days/day-one': { views: 1 },
    'users/user': { likedEventIds: ['old'] }, 'event_reference_state/counter': { lastReference: 3881 },
  });
  const page = await scanAdLifecyclePage(db, null, now);
  const old = page.items.find(item => item.id === 'old');
  assert.equal(old.placeholder, true);
  assert.equal(old.legacyEmpty.bookings, 1);
  assert.equal(old.legacyEmpty.reportExists, true);
  assert.equal(old.legacyEmpty.reportDays, 1);
  assert.equal(old.legacyEmpty.likes, 1);
  assert.equal(old.legacyEmpty.requestByOuterRef, 1);
  assert.equal(old.legacyEmpty.requestByNestedRef, 1);
  assert.equal(old.legacyEmpty.referenceCounter, 3881);
  assert.ok(old.legacyEmpty.retainedContent.includes('contact'));
  assert.equal(old.legacyEmpty.retainedContent.includes('titleEn'), false);
  assert.deepEqual(db.effects, []);
});

test('legacy cleanup plans and atomically deletes verified placeholders and only their references, retaining linked ad requests', async () => {
  const a = 'ev-100', b = 'ev-200';
  const db = store({
    ['events/' + a]: {isEmpty:true,eventRef:1015,creatorId:'owner',titleEn:'',priceEn:'250 EGP'},
    ['events/' + b]: {isEmpty:true,eventRef:1022,creatorId:'owner'},
    'events/live': {eventRef:3881,creatorId:'owner',titleEn:'Live'},
    'ad_submissions/old': {status:'archived',advertiserId:'owner',eventRef:1015,eventData:{id:'missing-old',eventRef:1015}},
    'notifications/old': {relatedEventId:a}, 'notifications/live': {relatedEventId:'live'},
    'users/profile': {likedEventIds:[a,b,'live'],bookedEventIds:[b,'live'],name:'keep'},
    'event_reference_state/event-past': {eventRef:4000},
  });
  const plan = await legacyPlaceholderCleanup(db,[a,b]);
  assert.equal(plan.planned.length,2); assert.equal(plan.planned[0].retainedSubmissionId,'old');
  assert.equal(plan.referenceFloor,4000); assert.deepEqual(db.effects,[]);
  const applied = await legacyPlaceholderCleanup(db,[a,b],{apply:true});
  assert.equal(applied.applied,true);
  for (const path of ['events/'+a,'events/'+b,'notifications/old']) assert.equal(db.records.has(path),false);
  for (const path of ['events/live','ad_submissions/old','notifications/live','event_reference_state/event-past']) assert.equal(db.records.has(path),true);
  assert.deepEqual(db.records.get('users/profile'),{likedEventIds:['live'],bookedEventIds:['live'],name:'keep'});
  assert.equal(db.records.get('event_reference_state/counter').lastReference,4000);
});

test('legacy cleanup refuses the entire selected batch if any record has protected or conflicting dependencies', async () => {
  const a='ev-100',b='ev-200';
  for (const extra of [
    {'bookings/protected':{eventId:b}},
    {['ad_reports/'+b+'/days/d']:{views:1}},
    {'events/other':{eventRef:1022}},
    {'ad_submissions/wrong':{eventRef:1022,status:'archived',advertiserId:'different',eventData:{id:'missing'}}},
    {['events/'+b+'/nested/one']:{value:true}},
    {'notifications/conflict':{relatedEventId:b,targetEventId:'live'}},
    {['events/'+b]:{isEmpty:false,eventRef:1022}},
  ]) {
    const db=store({['events/'+a]:{isEmpty:true,eventRef:1015},['events/'+b]:{isEmpty:true,eventRef:1022,creatorId:'owner'},...extra});
    const result=await legacyPlaceholderCleanup(db,[a,b],{apply:true});
    assert.equal(result.applied,false); assert.equal(result.blocked.length,1); assert.deepEqual(db.effects,[]);
  }
});

test('legacy cleanup endpoint remains admin-only and write-disabled on preview', async () => {
  const db=store({'users/admin':{isAdmin:true},'events/ev-100':{isEmpty:true,eventRef:1015}});
  const handler=createAdCleanupHandler({getDb:()=>db,verifyUser:async req=>({uid:req.actor}),canWrite:()=>false,clock:()=>now});
  const body={action:'plan-legacy-cleanup',eventIds:['ev-100']};
  assert.equal((await invoke(handler,{method:'POST',actor:'member',body})).code,403);
  assert.equal((await invoke(handler,{method:'POST',actor:'admin',body})).code,200);
  assert.equal((await invoke(handler,{method:'POST',actor:'admin',body:{...body,action:'apply-legacy-cleanup',confirmation:'DELETE_LEGACY_PLACEHOLDERS'}})).code,403);
  assert.deepEqual(db.effects,[]);
});

function approvedLegacyFixture() {
  const records = { 'users/owner': {isAdmin:true}, 'events/live':{eventRef:3881,titleEn:'keep'} };
  const first = approvedLegacyBatch[0][0], third=approvedLegacyBatch[2][0], fifth=approvedLegacyBatch[4][0], sixth=approvedLegacyBatch[5][0], last=approvedLegacyBatch.at(-1)[0];
  for (const [id,ref,sub,notices] of approvedLegacyBatch) {
    records['events/'+id] = {isEmpty:true,eventRef:ref,creatorId:'old-owner'};
    if (sub) records['ad_submissions/'+sub] = {status:'archived',advertiserId:'old-owner',eventRef:ref,eventData:{id:'missing-'+ref,eventRef:ref}};
    if (notices) records['notifications/'+id] = {relatedEventId:id};
  }
  records['users/a'] = {bookedEventIds:[first,third,last,'live']};
  records['users/b'] = {bookedEventIds:[fifth]};
  records['users/c'] = {bookedEventIds:[sixth]};
  records['users/d'] = {likedEventIds:[last]};
  return records;
}
test('approved migration requires exact owner-authorized selection and preserves normal preview write guard',async()=>{
  const db=store(approvedLegacyFixture());
  const handler=createAdCleanupHandler({getDb:()=>db,verifyUser:async req=>({uid:req.actor,email:req.actor==='owner'?'waelvts@gmail.com':'other@example.test',email_verified:true}),canWrite:()=>false,allowApprovedPreviewMigration:()=>true,clock:()=>now});
  const eventIds=approvedLegacyBatch.map(row=>row[0]);
  const body={action:'apply-legacy-cleanup',eventIds,confirmation:'DELETE_LEGACY_PLACEHOLDERS'};
  assert.equal((await invoke(handler,{method:'POST',actor:'member',body})).code,403);
  assert.equal((await invoke(handler,{method:'POST',actor:'owner',body:{...body,eventIds:eventIds.slice(1)}})).code,403);
  assert.deepEqual(db.effects,[]);
  assert.equal((await invoke(handler,{method:'POST',actor:'owner',body})).code,200);
  assert.equal(db.records.has('events/live'),true);
  assert.equal(db.records.has('ad_submissions/sub_1785669741309'),true);
  assert.equal(db.records.get('event_reference_state/counter').lastReference,3881);
  assert.equal((await invoke(handler,{method:'POST',actor:'owner',body})).code,409);
});
test('approved migration refuses changed approved plan without writing',async()=>{
  const db=store({...approvedLegacyFixture(),'notifications/new':{relatedEventId:approvedLegacyBatch[0][0]}});
  const result=await legacyPlaceholderCleanup(db,approvedLegacyBatch.map(row=>row[0]),{apply:true,requireApprovedPlan:true});
  assert.equal(result.applied,false);
  assert.equal(result.error,'APPROVED_PLAN_CHANGED');
  assert.deepEqual(db.effects,[]);
});
