import test from 'node:test';
import assert from 'node:assert/strict';
import { dateMillis, dayMs, getAdLifecycle, isPublishedAdExpired, legacyEventExpiry } from '../shared/eventExpiry.js';
import { createArchiveCleanupHandler, inventoryAds, resolvePurgeMedia, runAdLifecycle } from '../api/_lib/handlers/cleanup-archived-ads.js';
import { bookingReceiptDueAt, createBookingReceiptHandler, deleteBookingReceipt } from '../api/_lib/handlers/cleanup-booking-receipts.js';
import { isOwnedAsset, loadAssetReferences, makeOwnedPublicId, parseCloudinaryAsset } from '../api/_lib/lifecycleMedia.js';

const now = Date.parse('2026-12-01T12:00:00Z');
const iso = n => new Date(n).toISOString();
const cloudName = 'cityeve-test';
const config = { cloudName, secret: 'test-only' };
const cloud = (key, type = 'image') => `https://res.cloudinary.com/${cloudName}/${type}/upload/v123/${key}`;

function store(initial = {}) {
  const records = new Map(Object.entries(initial));
  const effects = [];
  const value = (data, field) => field.split('.').reduce((item, part) => item?.[part], data);
  function ref(path) {
    const id = path.split('/').at(-1);
    return {
      id, path,
      get: async () => snapshot(path),
      update: async patch => { effects.push(['update', path]); records.set(path, { ...records.get(path), ...patch }); },
      set: async (data, opts) => { effects.push(['set', path]); records.set(path, opts?.merge ? { ...records.get(path), ...data } : data); },
      delete: async () => { effects.push(['delete', path]); records.delete(path); },
    };
  }
  function snapshot(path) {
    const data = structuredClone(records.get(path));
    const docRef = ref(path);
    return { ref: docRef, id: docRef.id, exists: data !== undefined, updateTime: 1, data: () => data, get: field => value(data, field) };
  }
  function query(name, filters = [], order = null, cursor = undefined, max = Infinity) {
    const get = () => {
      const key = d => typeof order === 'string' ? d.get(order) : d.id;
      const docs = [...records.keys()].filter(path => path.startsWith(name + '/') && path.split('/').length === 2)
        .map(snapshot)
        .filter(doc => filters.every(([field, op, expected]) =>
          op === '<=' ? doc.get(field) != null && doc.get(field) <= expected : doc.get(field) === expected))
        .sort((a, b) => key(a) < key(b) ? -1 : Number(key(a) > key(b)))
        .filter(doc => cursor === undefined || key(doc) > cursor)
        .slice(0, max);
      return { size: docs.length, docs, empty: !docs.length };
    };
    return {
      doc: id => ref(name + '/' + id),
      where: (...filter) => query(name, [...filters, filter], order, cursor, max),
      orderBy: field => query(name, filters, field, cursor, max),
      startAfter: n => query(name, filters, order, n, max),
      limit: n => query(name, filters, order, cursor, n),
      select: () => query(name, filters, order, cursor, max),
      get: async () => get(),
      stream: async function* () { yield* get().docs; },
    };
  }
  return {
    records, effects,
    collection: name => query(name),
    runTransaction: async fn => {
      const changes = [];
      const result = await fn({
        get: reference => reference.get(),
        getAll: (...references) => Promise.all(references.map(reference => reference.get())),
        update: (reference, data) => changes.push(() => reference.update(data)),
        delete: reference => changes.push(() => reference.delete()),
      });
      for (const change of changes) await change();
      return result;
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
    'events/example': { archiveSubmissionId: 'request', eventRef: 1005, creatorId: 'owner', eventDate: iso(now - 40 * dayMs), ...event },
    'ad_submissions/request': { advertiserId: 'owner', status: 'approved', eventRef: 1005, eventData: { id: 'example' }, ...submission },
  };
}

async function run(db, overrides = {}) {
  return runAdLifecycle(db, { now, days: 7, config, removeMedia: async () => {}, ...overrides });
}

test('paid deadline, separate renewal grace and 30 archive days have distinct boundaries', () => {
  const event = { archiveExpiresAt: iso(now) };
  assert.equal(getAdLifecycle(event, 7, now - 1).phase, 'active');
  assert.equal(isPublishedAdExpired(event, now - 1), false);
  assert.equal(isPublishedAdExpired(event, now), true);
  assert.equal(getAdLifecycle(event, 7, now).phase, 'renewal');
  assert.equal(getAdLifecycle(event, 7, now + 7 * dayMs).phase, 'archive');
  const archived = { ...event, isArchived: true, archivedAt: iso(now + 7 * dayMs) };
  assert.equal(getAdLifecycle(archived, 7, now + 37 * dayMs - 1).phase, 'archived');
  assert.equal(getAdLifecycle(archived, 7, now + 37 * dayMs).phase, 'purge');
  assert.equal(getAdLifecycle({ ...archived, archiveExpiresAt: iso(now + 90 * dayMs) }, 7, now + 38 * dayMs).phase, 'active');
  assert.equal(getAdLifecycle({ isArchived: true, archivedAt: 'bad date' }, 7, now).phase, 'unknown');
});

test('a past legacy event is dated by Cairo only after its submission link can be trusted', async () => {
  const oldDate = '2026-10-18T00:00:00Z';
  const db = store({ ...eventRecords({ eventDate: oldDate }), 'events/orphan': { eventDate: oldDate, titleEn: 'No matching request' } });
  const result = await run(db);
  assert.equal(result.discovered, 1);
  assert.equal(result.unverified, 1);
  assert.equal(dateMillis(db.records.get('events/example').archiveExpiresAt), legacyEventExpiry(oldDate));
  assert.equal(db.records.get('events/orphan').archiveExpiresAt, undefined);
  assert.equal(db.records.size, 4);
});

test('renewed and active ads are kept, even when old archive flags remain', async () => {
  const db = store(eventRecords({ archiveExpiresAt: iso(now + dayMs), isArchived: true, archivedAt: iso(now - 90 * dayMs) }));
  const result = await run(db);
  assert.equal(result.active, 1);
  assert.equal(db.effects.some(([effect]) => effect === 'delete'), false);
  assert.equal(db.records.get('events/example').lifecycleDueAt, iso(now + dayMs));
});

test('expiration archives only after the grace, including records hidden from advertiser accounts', async () => {
  const expiry = now - 7 * dayMs;
  const db = store(eventRecords({ archiveExpiresAt: iso(expiry) }, { removedFromAdvertiserAt: iso(expiry) }));
  assert.equal((await run(db, { now: now - 1 })).renewal, 1);
  assert.equal((await run(db)).archived, 1);
  const event = db.records.get('events/example');
  assert.deepEqual([event.archivedAt, event.isArchived, event.isPaused, event.seoIndexable, event.lifecycleDueAt],
    [iso(now), true, true, false, iso(now + 30 * dayMs)]);
  assert.equal(db.records.get('ad_submissions/request').status, 'archived');
});

test('a request raised in the renewal window is held for review though its deadline passed', async () => {
  const db = store({
    ...eventRecords({ archiveExpiresAt: iso(now - 8 * dayMs) }),
    'ad_change_requests/renewal': { targetId: 'request', advertiserId: 'owner', requestType: 'renew', status: 'pending', submittedAt: iso(now - 3 * dayMs) },
  });
  assert.equal((await run(db)).reviewPending, 1);
  assert.equal(db.records.get('events/example').isArchived, undefined);
  assert.equal(db.records.get('ad_submissions/request').status, 'approved');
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

test('shared and unverified dependent files prevent destructive cleanup', async () => {
  const mediaUrl = cloud('poster.jpg');
  const db = store({
    ...eventRecords({ archiveExpiresAt: iso(now - 40 * dayMs), isArchived: true, archivedAt: iso(now - 31 * dayMs), mediaUrl }),
    'events/live': { archiveExpiresAt: iso(now + dayMs), mediaUrl: cloud('poster.webp') },
  });
  let deletes = 0;
  assert.equal((await run(db, { removeMedia: async () => { deletes++; } })).failed, 1);
  assert.equal(deletes, 0);
  assert.equal(db.records.get('events/example').lifecycleIssue, 'AD_ASSET_SHARED');
  assert.equal(db.records.has('events/live'), true);
  await assert.rejects(resolvePurgeMedia([{ url: cloud('unsigned.jpg'), scope: 'ad-receipt', owner: 'owner' }],
    new Set(), async () => new Map(), config), /UNVERIFIED/);
});

test('purge preserves roots on partial media failure, retries idempotently, and removes only scoped records', async () => {
  const mediaUrl = cloud('media.mp4', 'video');
  const receipt = cloud(makeOwnedPublicId('booking-receipt', 'buyer', config.secret) + '.jpg');
  const adReceipt = cloud(makeOwnedPublicId('ad-receipt', 'owner', config.secret) + '.jpg');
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
  assert.equal(db.records.get('events/example').archivePurgeStarted, true);
  fail = false;
  assert.equal((await run(db, { now: now + dayMs, removeMedia })).purged, 1);
  for (const path of ['events/example', 'ad_submissions/request', 'bookings/booking', 'ad_reports/example', 'ad_reports/example/days/2026-10-01', 'ad_change_requests/request-edit', 'ad_change_rate_limits/limit', 'notifications/publish', 'marketer_rules/scoped']) {
    assert.equal(db.records.has(path), false, path);
  }
  for (const path of ['bookings/unrelated','ad_reports/other','marketer_rules/default','marketer_ledger/existing']) assert.equal(db.records.has(path), true);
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
    ...eventRecords({ archivedAt: iso(now - 31 * dayMs), isArchived: true }),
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
  const inventory = await inventoryAds(db, null, 7, now);
  assert.equal(inventory.items[0].phase, 'purge');
  assert.equal(inventory.items[0].submissionId, 'request');
  const handler = createArchiveCleanupHandler({ getDb: () => db, verifyUser: async req => ({uid: req.actor}), getGrace: () => null, canWrite: () => false, clock: () => now });
  assert.equal((await invoke(handler, { method: 'POST', body: { action: 'inventory', graceDays: 7 }, actor: 'member' })).code, 403);
  assert.equal((await invoke(handler, { method: 'POST', body: { action: 'inventory', graceDays: 7 }, actor: 'admin' })).code, 200);
  assert.equal((await invoke(handler, { method: 'POST', body: { action: 'queue', eventId: 'example' }, actor: 'admin' })).code, 503);
  assert.deepEqual(db.effects, []);

  const previousSecret = process.env.CRON_SECRET;
  process.env.CRON_SECRET = 'local-only';
  try {
    const request = { method: 'GET', headers: { authorization: 'Bearer local-only' } };
    const getDb = () => assert.fail('Opened the database while deletion is disabled');
    assert.equal((await invoke(createArchiveCleanupHandler({ getDb, getGrace: () => null, canWrite: () => true }), request)).code, 503);
    assert.equal((await invoke(createArchiveCleanupHandler({ getDb, getGrace: () => 7, canWrite: () => false }), request)).code, 503);
    assert.equal((await invoke(createBookingReceiptHandler({ getDb, canWrite: () => false }), request)).code, 503);
  } finally {
    if (previousSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previousSecret;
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

test('manual cleanup rejects active ads and only queues an eligible record for the same worker', async () => {
  const db = store({
    ...eventRecords({ archiveExpiresAt: iso(now + dayMs) }),
    'users/admin': { isAdmin: true },
  });
  const handler = createArchiveCleanupHandler({
    getDb: () => db, verifyUser: async () => ({ uid: 'admin' }),
    getGrace: () => 7, canWrite: () => true, clock: () => now,
  });
  const request = { method: 'POST', body: { action: 'queue', submissionId: 'request' } };
  assert.equal((await invoke(handler, request)).code, 409);
  assert.deepEqual(db.effects, []);
  db.records.set('events/example', {
    ...db.records.get('events/example'), archiveExpiresAt: iso(now - 45 * dayMs),
    isArchived: true, archivedAt: iso(now - 31 * dayMs),
  });
  assert.equal((await invoke(handler, request)).code, 202);
  assert.equal(db.records.get('events/example').lifecycleDueAt, iso(now));
  assert.equal(db.records.get('events/example').archivePurgeStarted, undefined);
  assert.equal(db.records.has('ad_submissions/request'), true);
});
