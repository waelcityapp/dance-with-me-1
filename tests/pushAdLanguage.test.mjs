import { broadcastReport } from "../shared/broadcastReport.js";
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { createPushHandlers } from '../api/_lib/handlers/push.js';

const subscription = id => ({
  endpoint: `https://fcm.googleapis.com/fcm/send/${id}`,
  keys: { auth: 'a'.repeat(22), p256dh: 'b'.repeat(87) },
});
function response() {
  return {
    code: 200, status(code) { this.code = code; return this; },
    json(body) { this.body = body; return this; }, setHeader() {}, end() {},
  };
}
function fixture(shouldFail = () => false) {
  const collections = {
    users: new Map([['admin', { isAdmin: true }]]),
    events: new Map([['ad-en', { contentLangMode: 'en', titleEn: 'English title', descriptionEn: 'English details' }]]),
    push_subscribers: new Map([['legacy', { active: true, subscription: subscription('legacy') }]]),
  };
  const db = {
    collection(name) {
      const items = collections[name];
      const doc = id => {
        const data = () => items.get(id);
        return { id, async get() {
          return { exists: items.has(id), data, get: key => key.split('.').reduce((value, property) => value?.[property], data()) };
        }, async set(value) { items.set(id, { ...items.get(id), ...value }); } };
      };
      return { doc, get: async () => ({ docs: [...items].map(([id, value]) => ({ id, data: () => value, ref: doc(id) })) }) };
    },
    runTransaction: action => action({ get: doc => doc.get(), set: (doc, value) => doc.set(value) }),
  };
  const sent = [];
  const handlers = createPushHandlers({
    getDb: () => db,
    verifyUser: async req => ({ uid: req.actor || 'visitor' }),
    getConfig: () => ({ enabled: true, broadcast: true, publicKey: 'test-key', privateKey: 'test-key' }),
    send: async (device, payload) => {
      if (shouldFail(device)) throw new Error("Simulated push rejection");
      sent.push({ device, payload });
    },
  });
  const request = async (route, body, actor) => {
    const res = response();
    await handlers[route]({ method: 'POST', body, actor }, res);
    return res;
  };
  return { request, sent, collections };
}

test('web push uses only matching device languages, retains tags and excludes disabled devices', async () => {
  const { request, sent, collections } = fixture();
  const english = subscription('english');
  const arabic = subscription('arabic');
  assert.equal((await request('/push-subscribe', { subscription: english, language: 'en' })).code, 200);
  assert.equal((await request('/push-subscribe', { subscription: arabic, language: 'ar' })).code, 200);
  assert.equal((await request('/push-subscribe', { subscription: { ...arabic, endpoint: 'https://example.test/endpoint' }, language: 'ar' })).code, 400);
  assert.equal((await request('/push-subscribe', { subscription: { ...english, keys: { ...english.keys, auth: 'c'.repeat(22) } }, language: 'ar' })).code, 403);
  const payload = { eventId: 'ad-en', titleAr: 'غير مناسب', titleEn: 'English notification', tag: 'notif-ad-en' };
  assert.equal((await request('/send-push', payload)).code, 403);
  assert.equal((await request('/send-push', payload, 'admin')).body.sentCount, 1);
  assert.equal(sent[0].device.endpoint, english.endpoint);
  assert.equal(sent[0].payload.url, '/e/ad-en?lang=en');
  assert.equal(sent[0].payload.tag, 'notif-ad-en');
  assert.equal(sent[0].payload.title, 'English notification');
  assert.equal(sent[0].payload.body, 'English details');
  assert.equal((await request('/push-unsubscribe', { subscription: english })).code, 200);
  collections.push_subscribers.set('old-english', { subscription: english, language: 'en' });
  assert.equal((await request('/send-push', payload, 'admin')).body.sentCount, 0);
  assert.equal((await request('/send-push', { titleEn: 'Generic English', titleAr: 'إشعار عام' }, 'admin')).body.sentCount, 2);
});

test('service worker displays the same publication alert once from live and background channels', async () => {
  const listeners = new Map();
  const shown = [];
  const visited = [];
  const self = {
    addEventListener: (type, listener) => listeners.set(type, listener),
    location: { origin: 'https://cityeve.online' },
    registration: {
      getNotifications: async ({ tag }) => shown.filter(item => item.options.tag === tag),
      showNotification: async (title, options) => { shown.push({ title, options }); },
    },
  };
  const clients = { matchAll: async () => [], openWindow: url => visited.push(url) };
  vm.runInNewContext(await readFile(new URL('../public/sw.js', import.meta.url), 'utf8'), { self, clients, console: { log() {} }, URL });
  const dispatch = (kind, data) => new Promise(resolve => listeners.get(kind)({ ...data, waitUntil: promise => resolve(promise) }));
  const payload = { title: 'English alert', body: 'Details', lang: 'en', tag: 'qa-notification', url: '/e/ad-en?lang=en' };
  await Promise.all([
    dispatch('push', { data: { json: () => payload } }),
    dispatch('message', { data: { type: 'SHOW_NOTIFICATION', title: payload.title, options: { tag: payload.tag, data: { url: payload.url } } } }),
  ]);
  assert.equal(shown.length, 1);
  assert.equal(shown[0].options.actions[0].title, 'Open ad 🎟️');
  await dispatch('notificationclick', { action: 'open', notification: { close() {}, data: shown[0].options.data } });
  assert.deepEqual(visited, ['https://cityeve.online/e/ad-en?lang=en']);
  await dispatch('notificationclick', { action: 'open', notification: { close() {}, tag: 'notif-new-ad-en', data: shown[0].options.data } });
  assert.equal(visited[1], 'https://cityeve.online/e/ad-en?lang=en&readNotice=notif-new-ad-en');
});

test('device preference follows confirmed subscription and unsubscription', async () => {
  const { transformSync } = await import('esbuild');
  const source = await readFile(new URL('../src/lib/pushNotifications.ts', import.meta.url), 'utf8');
  const { code } = transformSync(source, { loader: 'ts', format: 'cjs' });
  const stored = new Map();
  const module = { exports: {} };
  let permission = 'default';
  let vapidKey = null;
  let serverAccepts = false;
  let browserUnsubscribes = false;
  let localSubscription = null;
  const data = subscription('qa-test-device');
  const endpoints = [];
  const browserSubscription = {
    toJSON: () => data,
    unsubscribe: async () => {
      if (browserUnsubscribes) localSubscription = null;
      return browserUnsubscribes;
    },
  };
  const registration = { pushManager: {
    getSubscription: async () => localSubscription,
    subscribe: async () => (localSubscription = browserSubscription),
  } };
  vm.runInNewContext(code, {
    module,
    require: name => name === './localQa' ? { isLocalQa: false } : {},
    window: { atob, Notification: {}, dispatchEvent() {} },
    navigator: { serviceWorker: { getRegistration: async () => registration, ready: Promise.resolve(registration) } },
    Notification: { requestPermission: async () => permission, get permission() { return permission; } },
    localStorage: { getItem: key => stored.get(key) ?? null, setItem: (key, value) => stored.set(key, value) },
    console: { warn() {} }, Event, Uint8Array,
    fetch: async (path) => {
      endpoints.push(path);
      if (path === '/api/push-vapid-key') return { ok: true, json: async () => ({ publicKey: vapidKey }) };
      return { ok: serverAccepts };
    },
  });
  const { subscribeUserToPush, unsubscribeUserFromPush, syncPushLanguage, pushPreferenceKey, deviceAlertsEnabled } = module.exports;
  assert.equal((await subscribeUserToPush('en')).success, false);
  assert.equal(endpoints.length, 0);
  permission = 'granted';
  assert.equal((await subscribeUserToPush('en')).success, false);
  vapidKey = 'YQ';
  assert.equal((await subscribeUserToPush('en')).success, false);
  assert.equal(stored.get(pushPreferenceKey), undefined);
  serverAccepts = true;
  assert.equal((await subscribeUserToPush('en')).success, true);
  assert.equal(stored.get(pushPreferenceKey), 'true');
  assert.equal(deviceAlertsEnabled(), true);
  serverAccepts = false;
  assert.equal(await unsubscribeUserFromPush(), false);
  assert.equal(stored.get(pushPreferenceKey), 'true');
  serverAccepts = true;
  assert.equal(await unsubscribeUserFromPush(), true);
  assert.equal(stored.get(pushPreferenceKey), 'false');
  assert.equal(deviceAlertsEnabled(), false);
  const count = endpoints.length;
  await syncPushLanguage('ar');
  assert.equal(endpoints.length, count);
  browserUnsubscribes = true;
  serverAccepts = false;
  assert.equal(await unsubscribeUserFromPush(), true);
});

test('automatic publication push requires a VIP event in Firestore', async () => {
  const { request, sent, collections } = fixture();
  await request('/push-subscribe', { subscription: subscription('subscriber'), language: 'en' });
  const payload = { eventId: 'ad-en', tag: 'notif-new-ad-en' };
  const ad = collections.events.get('ad-en');
  for (const adType of ['free', 'standard', undefined]) {
    ad.adType = adType;
    assert.equal((await request('/send-push', payload, 'admin')).body.error, 'VIP_REQUIRED');
  }
  assert.equal(sent.length, 0);
  ad.adType = 'vip';
  assert.equal((await request('/send-push', payload, 'admin')).body.sentCount, 1);
  assert.equal(sent[0].payload.url, '/e/ad-en?lang=en');
});

for (const accepted of [0, 8, 10]) {
  test(`broadcast report distinguishes ${accepted} accepted requests out of 10`, async () => {
    const { request, collections } = fixture(device => Number(device.endpoint.split('/').pop()) >= accepted);
    collections.push_subscribers.clear();
    for (let id = 0; id < 10; id++) {
      await request('/push-subscribe', { subscription: subscription(id), language: 'en' });
    }
    const { body } = await request('/send-push', { titleEn: 'Example' }, 'admin');
    assert.deepEqual(body, { success: accepted === 10, sentCount: accepted, failCount: 10 - accepted, totalSubscribers: 10 });
    const report = broadcastReport(true, body, 'ar');
    assert.equal(report.status, accepted === 10 ? 'success' : accepted ? 'warning' : 'error');
    assert.ok(report.message.includes(`${accepted} من 10`));
    assert.notEqual(broadcastReport(false, body, 'en').status, 'success');
  });
}

test('no recipients, unavailable push and inbox-only sends are distinct', async () => {
  const { request, collections } = fixture();
  collections.push_subscribers.clear();
  const { body } = await request('/send-push', { titleEn: 'Example' }, 'admin');
  assert.equal(body.success, false);
  assert.match(broadcastReport(true, body, 'ar').message, /لا توجد أجهزة/);
  for (const result of [{ success: false, error: 'offline' }, { success: true }, undefined]) {
    assert.equal(broadcastReport(true, result, 'en').status, 'error');
  }
  assert.equal(broadcastReport(true, null, 'en').status, 'success');
  assert.equal(broadcastReport(false, null, 'en').status, 'error');
});

test('event reports distinguish phone alerts from the public bell', () => {
  const accepted = { success:true, sentCount:1, failCount:0, totalSubscribers:1 };
  assert.match(broadcastReport(true, accepted, 'ar', 'event').inbox, /لن يظهر/);
  assert.match(broadcastReport(true, accepted, 'en', 'event').inbox, /will not appear/);
  assert.match(broadcastReport(true, null, 'ar').inbox, /حُفظ التنبيه في جرس/);
});
