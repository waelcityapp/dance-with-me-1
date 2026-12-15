import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { adminAlertsHandler, notifyAdmins } from '../api/_lib/handlers/admin-alerts.js';

function fixture() {
  const tables = {};
  const db = {
    runTransaction: async fn => fn({ get: ref => ref.get(), delete: ref => ref.delete() }),
    collection(name) {
      const map = tables[name] ??= new Map();
      return {
        doc(id) {
          return {
            id, get: () => ({ data: () => map.get(id) }), set: value => map.set(id, value),
            delete: () => map.delete(id),
            create(value) {
              if (map.has(id)) throw Object.assign(new Error(), { code: 6 });
              map.set(id, value);
            },
          };
        },
        orderBy() { return this; }, limit() { return this; },
        get: () => ({ docs: [...map].map(([id, row]) => ({ id, data: () => row })) }),
      };
    },
  };
  const put = (table, id, value) => db.collection(table).doc(id).set(value);
  put('users', 'boss', { isAdmin: true });
  put('users', 'customer', { isAdmin: false });
  const lookup = async uid => ({ uid, email: uid + '@example.test', emailVerified: true });
  const env = { PUSH_ENABLED: 'true', VAPID_PRIVATE_KEY: 'mock', VAPID_PUBLIC_KEY: 'mock' };
  const sent = [];
  const options = { env, lookup, send: async (sub, payload) => sent.push([sub.endpoint, JSON.parse(payload)]) };
  const handler = adminAlertsHandler({ getDb: () => db, verify: async req => ({ uid: req.actor, auth_time: 100 }), getUser: lookup, env });
  async function call(actor, action, fields = {}) {
    const res = { code: 200, setHeader() {}, status(code) { this.code = code; return this; }, json(body) { this.body = body; } };
    await handler({ method: 'POST', actor, body: { action, ...fields } }, res);
    return res;
  }
  return { put, call, sent, tables, notify: (kind, key, opts = {}) => notifyAdmins(db, kind, key, 'customer', { ...options, ...opts }) };
}

function device(name) {
  const endpoint = 'https://fcm.googleapis.com/fcm/send/' + name;
  return { binding: randomUUID(), key: endpoint, subscription: { endpoint, keys: { auth: 'a'.repeat(22), p256dh: 'b'.repeat(87) } } };
}

test('five request types reach only opted-in admin devices, never the public broadcast list', async () => {
  const { put, call, sent, notify, tables } = fixture();
  const phone = device('phone'), pc = device('pc'), customer = device('customer');
  put('push_subscribers', 'ordinary', customer);
  assert.equal((await call('customer', 'enable', customer)).code, 403);
  assert.equal((await call('customer', 'list')).code, 403);
  assert.equal((await call(null, 'list')).code, 401);
  for (const d of [phone, pc]) {
    assert.equal((await call('boss', 'enable', d)).code, 200);
    assert.equal((await call('boss', 'status', d)).body.active, true);
  }
  for (const [kind, table, id, fields] of [
    ['ad', 'ad_submissions', 'vip', { adType: 'vip', pricing: { total: 500 } }],
    ['ad', 'ad_submissions', 'free', { adType: 'free' }],
    ['booking', 'bookings', 'tickets', { numberOfIndividuals: 3 }],
    ['change', 'ad_change_requests', 'edit', { requestType: 'edit' }],
    ['support', 'support_messages', 'help', { message: 'secret' }],
  ]) {
    put(table, id, { status: 'pending', userId: 'customer', advertiserId: 'customer', ...fields });
    assert.equal(await notify(kind, id), true);
    await notify(kind, id);
  }
  assert.equal(sent.length, 10);
  assert.equal(sent.filter(([endpoint]) => endpoint === phone.key).length, 5);
  assert.equal(sent.filter(([endpoint]) => endpoint === pc.key).length, 5);
  assert.deepEqual(Object.keys(sent[0][1]), ['adminWake', 'binding']);
  assert.equal(tables.notifications, undefined);
  const { items } = (await call('boss', 'list')).body;
  assert.equal(items.length, 5);
  assert.match(items[0].messageAr, /500/);
  assert.match(items[2].messageAr, /3/);
  assert.equal((await call('customer', 'open', { key: items[0].id })).code, 403);
  assert.equal((await call('boss', 'open', { key: items[0].id })).body.target.key, 'vip');
});

test('no notification from a missing or unrelated request, after sign-out or after losing admin', async () => {
  const { put, call, notify, sent } = fixture();
  const phone = device('phone');
  await call('boss', 'enable', phone);
  assert.equal(await notify('ad', 'missing'), false);
  put('support_messages', 'other', { status: 'pending', userId: 'other' });
  assert.equal((await call('customer', 'submit', { kind: 'support', key: 'other' })).code, 403);
  await call(null, 'remove', phone);
  assert.equal((await call('boss', 'status', phone)).body.active, false);
  put('support_messages', 'one', { status: 'pending', userId: 'customer' });
  await notify('support', 'one');
  await call('boss', 'enable', phone);
  put('support_messages', 'two', { status: 'pending', userId: 'customer' });
  await notify('support', 'two', { lookup: async uid => ({ uid, disabled: true }) });
  put('users', 'boss', { isAdmin: false });
  put('support_messages', 'three', { status: 'pending', userId: 'customer' });
  await notify('support', 'three');
  assert.equal(sent.length, 0);
});

test('worker drops stale deliveries after device removal and never shows details on lock screen', async () => {
  const handlers = {}, shown = [];
  let local = { binding: randomUUID(), lang: 'ar' };
  const self = { addEventListener: (kind, cb) => handlers[kind] = cb, registration: {
    getNotifications: async () => [], showNotification: async (title, options) => shown.push(options),
  } };
  const caches = { open: async () => ({ match: async path => local && ({ json: () => path === '/__admin_icon__' ? {icon:local.icon} : local }) }) };
  vm.runInNewContext(await readFile(new URL('../public/sw.js', import.meta.url), 'utf8'), { self, caches, console: { log() {} }, clients: { matchAll: async () => [] }, URL });
  const payload = { adminWake: 'a'.repeat(64), binding: local.binding, body: 'secret' };
  const dispatch = () => new Promise(resolve => handlers.push({ data: { json: () => payload }, waitUntil: resolve }));
  await dispatch();
  local = { binding: randomUUID() };
  await dispatch();
  local = null;
  await dispatch();
  assert.equal(shown.length, 1);
  assert.ok(!shown[0].body.includes('secret'));
  assert.equal(shown[0].icon, '/cityeve-admin.png');
  assert.equal(shown[0].badge, '/cityeve-badge.png');
  assert.equal(shown[0].data.url, '/?adminAlert=' + payload.adminWake);
  local = { binding: payload.binding, lang: 'ar', icon: 'https://example.com/brand.png' };
  await dispatch();
  assert.equal(shown[1].icon, local.icon);
});

test('only confirmed public IDs are deleted, never new arrivals or either private inbox', async () => {
  const { put, call, tables } = fixture();
  const date = '2026-12-13T12:00:00Z';
  const broadcast = { publicAnnouncement: true, date, type: 'system' };
  for (const id of ['notif_admin_1','notif_admin_2','notif_admin_3','notif_admin_4']) put('notifications', id, broadcast);
  put('notifications', 'personal', { userId: 'customer', date });
  put('notifications', 'admin', { type: 'system', date });
  put('admin_inbox', 'notif_admin_1', { adminTarget: { kind: 'booking' } });
  const remove = (...ids) => call('boss', 'delete-public', { selected: ids.map(id => ({ id, date })) });
  assert.equal((await remove('notif_admin_1')).body.deleted, 1);
  assert.equal((await remove('notif_admin_2','notif_admin_3')).body.deleted, 2);
  assert.deepEqual([...tables.notifications.keys()], ['notif_admin_4','personal','admin']);
  assert.equal(tables.admin_inbox.size, 1);
});

test('private, admin, reclassified and malformed records block the entire transaction', async () => {
  const { put, call, tables } = fixture();
  const date = '2026-12-13T12:00:00Z';
  const broadcast = { publicAnnouncement: true, type: 'system', date };
  put('notifications', 'notif_admin_5', broadcast);
  const selected = ['notif_admin_5','notif_admin_6'].map(id => ({ id, date, publicAnnouncement: true }));
  for (const changed of [{ publicAnnouncement: false }, { publicAnnouncement: 'true' }, { userId: 'customer' },
    { userId: null }, { adminTarget: {} }, { adminOnly: true }, { type: 'support_reply' }, { date: 'changed' }]) {
    put('notifications', 'notif_admin_6', { ...broadcast, ...changed });
    assert.equal((await call('boss', 'delete-public', { selected })).code, 409);
    assert.equal(tables.notifications.size, 2);
  }
  assert.equal((await call('customer', 'delete-public', { selected: [selected[0]] })).code, 403);
  assert.equal((await call(null, 'delete-public', { selected })).code, 401);
  for (const invalid of [[], [selected[0], selected[0]], [{ id: 'admin_inbox/one', date }], undefined]) {
    assert.equal((await call('boss', 'delete-public', { selected: invalid })).code, 400);
  }
  assert.equal(tables.notifications.size, 2);
});

test('header cleanup refuses event push records even if their stored ID is misleading', async () => {
  const { put, call, tables } = fixture();
  const date = '2026-12-15T12:00:00Z';
  const selected = ['notif_admin_1', 'notif-push-2'].map(id => ({ id, date }));
  for (const {id} of selected) put('notifications', id, {id:'notif_admin_1', date, publicAnnouncement:true, type:'system'});
  assert.equal((await call('boss', 'delete-public', {selected})).code, 409);
  assert.equal(tables.notifications.size, 2);
});
