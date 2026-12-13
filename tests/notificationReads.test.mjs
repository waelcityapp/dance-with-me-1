import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { transformSync } from 'esbuild';
import { isNotificationForUser } from '../src/lib/liveNotifications.ts';

const source = await readFile(new URL('../src/lib/notificationReads.ts', import.meta.url), 'utf8');
const { code } = transformSync(source, { loader: 'ts', format: 'cjs' });

function database() {
  const rows = new Map();
  const listeners = new Map();
  return {
    doc: (_, collection, id) => {
      assert.equal(collection, 'users');
      return id;
    },
    arrayUnion: (...ids) => ids,
    onSnapshot(uid, listener) {
      if (!listeners.has(uid)) listeners.set(uid, new Set());
      listeners.get(uid).add(listener);
      listener({ get: field => rows.get(uid)?.[field] });
      return () => listeners.get(uid).delete(listener);
    },
    async updateDoc(uid, update) {
      const row = rows.get(uid) || {};
      for (const [field, ids] of Object.entries(update)) row[field] = [...new Set([...(row[field] || []), ...ids])];
      rows.set(uid, row);
      for (const receive of listeners.get(uid)) receive({ get: field => row[field] });
    },
  };
}

function device(db, uid, production = false) {
  const auth = { currentUser: uid ? { uid } : null };
  const stored = new Map();
  const module = { exports: {} };
  vm.runInNewContext(code, {
    module, Event, window: new EventTarget(), location: { hostname: 'example.test' },
    localStorage: { getItem: k => stored.get(k), setItem: (k,v) => stored.set(k,v) },
    require: name => name === './firebase' ? { auth } : name === 'firebase/firestore' ? db : { isCityEvePublicHost: () => production },
  });
  const { listenReads, saveReads, receiptKey, applyReads } = module.exports;
  let keys;
  listenReads(uid, state => { keys = state; }, assert.fail);
  return {
    auth, saveReads,
    read: (...items) => saveReads(uid, items.map(receiptKey)),
    unread: (items, admin = false) => applyReads(items, keys).filter(n => !n.read && isNotificationForUser(n, uid, 'ar', admin)).length,
  };
}
const first = { id: 'shared', publicAnnouncement: true, read: true };
const second = { id: 'another', publicAnnouncement: true, read: false };
const both = [first, second];

test('two devices sync individual and concurrent reads, independent of other accounts and production', async () => {
  const db = database();
  const phone = device(db, 'ahmed'), pc = device(db, 'ahmed'), other = device(db, 'mohamed');
  const production = device(db, 'ahmed', true);
  assert.equal(phone.unread(both), 2);
  await phone.read(first);
  assert.equal(pc.unread(both), 1);
  await Promise.all([pc.read(second), phone.read(first)]);
  assert.equal(phone.unread(both), 0);
  assert.equal(device(db, 'ahmed').unread(both), 0);
  assert.equal(other.unread(both), 2);
  assert.equal(production.unread(both), 2);
  assert.equal(second.read, false);
});

test('admin and normal receipts do not collide, personal history remains read', async () => {
  const db = database();
  const admin = device(db, 'admin');
  const alert = { id: 'shared', userId: 'admin', adminTarget: { kind: 'ad' } };
  await admin.read(alert);
  assert.equal(admin.unread([alert, first], true), 1);
  assert.equal(admin.unread([{ userId: 'admin', id: 'old', read: true }]), 0);
  assert.equal(admin.unread([{ ...second, contentLangMode: 'en' }]), 0);
  await admin.read(...both);
  assert.equal(admin.unread(both, true), 0);
  assert.equal(device(db, 'customer').unread(both), 2);
});

test('guest receipts stay local, stale sessions cannot write another account', async () => {
  const db = database();
  const guest = device(db, null);
  await guest.read(first);
  assert.equal(guest.unread(both), 1);
  assert.equal(device(db, null).unread(both), 2);
  const user = device(db, 'customer');
  assert.equal(user.unread(both), 2);
  user.auth.currentUser = { uid: 'new-account' };
  await assert.rejects(user.read(first), /ACCOUNT_CHANGED/);
});
