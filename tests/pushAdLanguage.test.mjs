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
function fixture() {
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
    send: async (device, payload) => { sent.push({ device, payload }); },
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
});
