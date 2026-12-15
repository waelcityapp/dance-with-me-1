import { deliverPush } from '../pushRetry.js';
import { isHeaderBroadcast } from '../../../shared/publicNotifications.js';
import { createHash } from 'node:crypto';
import webPush from 'web-push';
import { admin, getAdminApp, getAdminDb, isAdminProfile, verifyRequestUser } from '../firebaseAdmin.js';
import { validatedSubscription } from './push.js';

const preview = process.env.VERCEL_ENV === 'preview' || process.env.CITYEVE_PUSH_PREVIEW === 'true';
const devices = preview ? 'admin_devices_preview' : 'admin_devices';
const inbox = preview ? 'admin_inbox_preview' : 'admin_inbox';
const digest = value => createHash('sha256').update(value).digest('hex');
const lookup = uid => admin.auth(getAdminApp()).getUser(uid);
const sources = { ad: 'ad_submissions', support: 'support_messages', booking: 'bookings', change: 'ad_change_requests' };

async function authorized(db, uid, getUser, session) {
  const account = await getUser(uid);
  if (account.disabled || account.uid !== uid || !session || Date.parse(account.tokensValidAfterTime) > session * 1000) return false;
  const profile = (await db.collection('users').doc(uid).get()).data();
  return !profile?.isSuspended && isAdminProfile({ email: account.email, email_verified: account.emailVerified }, profile);
}

export function makeAlert(kind, key, data) {
  const edit = kind === 'change' || data.mediaChangeRequest === true;
  const free = data.adType === 'free';
  const plan = data.adType === 'vip' ? 'VIP' : 'مميز';
  const price = Number(data.pricing?.total);
  const [titleAr, titleEn, messageAr, messageEn] = kind === 'support'
    ? ['رسالة دعم جديدة', 'New support message', 'افتح الرسالة للرد على العميل', 'Open the message to reply']
    : kind === 'booking'
    ? ['طلب حجز جديد', 'New booking', `عدد التذاكر ${Number(data.numberOfIndividuals)}`, `Tickets: ${Number(data.numberOfIndividuals)}`]
    : edit ? ['طلب تعديل إعلان', 'Ad change request', 'راجع تفاصيل التعديل', 'Review the proposed changes']
    : free ? ['طلب إعلان مجاني', 'Free ad request', 'بانتظار المراجعة', 'Awaiting review']
    : [`طلب إعلان ${plan}`, data.adType === 'vip' ? 'VIP ad request' : 'Featured ad request',
      Number.isFinite(price) ? `قيمة الفاتورة ${price} ج.م` : 'راجع الفاتورة',
      Number.isFinite(price) ? `Invoice: EGP ${price}` : 'Review invoice'];
  return { titleAr, titleEn, messageAr, messageEn, date: new Date().toISOString(), type: 'system', read: false,
    adminTarget: { kind: edit ? 'change' : kind, key } };
}

// Only a committed pending request owned by the authenticated sender can produce an alert.
export async function notifyAdmins(db, kind, key, uid, options = {}) {
  if (!Object.hasOwn(sources, kind) || typeof key !== 'string' || !key || key.length > 300 || key.includes('/') || /^\.{1,2}$/.test(key)) return false;
  const data = (await db.collection(sources[kind]).doc(key).get()).data();
  if (!data || data.status !== 'pending' || (kind === 'ad' || kind === 'change' ? data.advertiserId : data.userId) !== uid
    || (kind === 'change' && data.requestType !== 'edit')) return false;
  const id = digest(JSON.stringify([kind, key, kind === 'ad' ? data.submittedAt : null]));
  try {
    await db.collection(inbox).doc(id).create(makeAlert(kind, key, data));
  } catch (err) {
    if (err.code === 6 || err.code === 'already-exists') return true;
    throw err;
  }
  const env = options.env || process.env;
  if (env.PUSH_ENABLED !== 'true' || !env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) {
    console.warn('Admin push summary: push disabled or missing keys');
    return true;
  }
  const registered = await db.collection(devices).get();
  let accepted = 0, failed = 0;
  await Promise.all(registered.docs.map(async doc => {
    try {
      const device = doc.data();
      const sub = validatedSubscription(device.subscription);
      if (!sub || doc.id !== digest(sub.endpoint) || !await authorized(db, device.uid, options.lookup || lookup, device.session)) return;
      // Opaque wake-up only. Neither the request nor its details go to the lock screen.
      await deliverPush(() => (options.send || webPush.sendNotification)(sub, JSON.stringify({ adminWake: id, binding: device.binding }), {
        TTL: 600, timeout: 5000, vapidDetails: { subject: 'mailto:support@cityeve.online',
          publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY }
      }));
      accepted++;
    } catch (err) {
      failed++;
      console.warn('Admin alert unavailable', err.statusCode || err.code || 'delivery');
    }
  }));
  console.info(`Admin push summary: ${kind} accepted=${accepted} failed=${failed} skipped=${registered.docs.length - accepted - failed}`);
  return true;
}

export function adminAlertsHandler({ getDb = getAdminDb, verify = verifyRequestUser, getUser = lookup, env = process.env } = {}) {
  return async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'POST') return res.status(405).end();
    const { action, kind, key, binding, subscription } = req.body || {};
    const validBinding = typeof binding === 'string' && /^[a-f0-9-]{36}$/.test(binding);
    try {
      const db = getDb();
      // A random installation key can revoke itself even after Firebase sign-out.
      if (action === 'remove' && validBinding && typeof key === 'string') {
        const ref = db.collection(devices).doc(digest(key));
        await db.runTransaction(async tx => {
          if ((await tx.get(ref)).data()?.binding === binding) tx.delete(ref);
        });
        return res.json({ ok: true });
      }
      const actor = await verify(req).catch(() => null);
      if (!actor?.uid) return res.status(401).json({ ok: false });
      if (action === 'submit' && (kind === 'ad' || kind === 'support')) {
        const ok = await notifyAdmins(db, kind, key, actor.uid);
        return res.status(ok ? 200 : 403).json({ ok });
      }
      if (!await authorized(db, actor.uid, getUser, actor.auth_time)) return res.status(403).json({ ok: false });
      if (action === 'delete-public') {
        const { selected } = req.body;
        if (!Array.isArray(selected) || !selected.length || selected.length > 200
          || selected.some(item => typeof item?.id !== 'string' || !item.id || item.id.includes('/')
            || /^\.{1,2}$/.test(item.id) || typeof item.date !== 'string')
          || new Set(selected.map(item => item.id)).size !== selected.length) {
          return res.status(400).json({ ok: false });
        }
        // Never accept a collection path, recipient or public flag from the client.
        const refs = selected.map(item => db.collection('notifications').doc(item.id));
        const deleted = await db.runTransaction(async tx => {
          const docs = await Promise.all(refs.map(ref => tx.get(ref)));
          const eligible = docs.every((doc, index) => {
            const current = doc.data();
            return current?.date === selected[index].date
              && isHeaderBroadcast({ ...current, id: refs[index].id });
          });
          if (!eligible) return false;
          for (const ref of refs) tx.delete(ref);
          return true;
        });
        if (!deleted) return res.status(409).json({ ok: false });
        return res.json({ ok: true, deleted: refs.length });
      }
      if (action === 'open' && typeof key === 'string' && /^[a-f0-9]{64}$/.test(key)) {
        const item = (await db.collection(inbox).doc(key).get()).data();
        return res.json({ target: item?.adminTarget });
      }
      if (action === 'list') {
        let query = db.collection(inbox).orderBy('date', 'desc');
        if (typeof req.body.since === 'string' && req.body.since.length === 24) {
          query = query.where('date', '>', req.body.since);
        }
        const items = await query.limit(50).get();
        return res.json({ items: items.docs.map(doc => ({ ...doc.data(), id: doc.id })) });
      }
      if (action === 'enable' && validBinding) {
        const sub = validatedSubscription(subscription);
        if (!sub) return res.status(400).json({ ok: false });
        if (env.PUSH_ENABLED !== 'true' || !env.VAPID_PRIVATE_KEY || !env.VAPID_PUBLIC_KEY) return res.status(503).json({ ok: false });
        await db.collection(devices).doc(digest(sub.endpoint)).set({ uid: actor.uid, session: actor.auth_time, binding, subscription: sub });
        return res.json({ ok: true });
      }
      if (action === 'status' && validBinding && typeof key === 'string') {
        const row = (await db.collection(devices).doc(digest(key)).get()).data();
        return res.json({ active: row?.uid === actor.uid && row.binding === binding });
      }
      return res.status(400).json({ ok: false });
    } catch (err) {
      console.warn('Admin alerts unavailable', err.code);
      return res.status(503).json({ ok: false });
    }
  };
}
export default adminAlertsHandler();
