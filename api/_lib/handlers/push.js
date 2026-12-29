import { campaign } from '../broadcastCampaign.js';
import { deliverPush } from '../pushRetry.js';
import { createHash } from 'node:crypto';
import webPush from 'web-push';
import { eventSupportsLanguage } from '../../../shared/adLanguage.js';
import { getAdminDb, isAdminProfile, verifyRequestUser } from '../firebaseAdmin.js';

// Preview shares Firestore with production. Never broadcast to production subscribers from preview.
const subscribersCollection = process.env.VERCEL_ENV === 'preview' || process.env.CITYEVE_PUSH_PREVIEW === 'true'
  ? 'push_subscribers_preview' : 'push_subscribers';
const language = value => value === 'ar' || value === 'en' ? value : null;
const hash = value => createHash('sha256').update(value).digest('hex');
const accountTag=uid=>hash('cityeve-public-device:'+uid);
export async function generalDeviceStates(db,ids){
  const states=new Map();
  for(let i=0;i<ids.length;i+=25){
    const owners=new Map(ids.slice(i,i+25).map(uid=>[accountTag(uid),uid]));
    const snapshot=await db.collection(subscribersCollection).where('accountTag','in',[...owners.keys()])
      .select('accountTag','accountSeen','active').get().catch(()=>null);
    for(const doc of snapshot?.docs||[]){
      const item=doc.data(),uid=owners.get(item.accountTag);
      if(!uid||states.get(uid)==='on')continue;
      if(!(item.accountSeen>Date.now()-30*86400000)||typeof item.active!=='boolean')states.set(uid,'unknown');
      else if(item.active)states.set(uid,'on');
      else if(!states.has(uid))states.set(uid,'off');
    }
  }
  return states;
}
const base64url = /^[A-Za-z0-9_-]+$/;
const providerHosts = new Set([
  'fcm.googleapis.com', 'updates.push.services.mozilla.com',
  'push.services.mozilla.com', 'web.push.apple.com',
]);

export function validatedSubscription(raw) {
  try {
    const url = new URL(raw.endpoint);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash
      || (!providerHosts.has(url.hostname) && !url.hostname.endsWith('.notify.windows.com'))
      || url.href.length > 2048) return null;
    const { auth, p256dh } = raw.keys;
    if (![auth, p256dh].every(key => typeof key === 'string' && base64url.test(key))
      || auth.length !== 22 || p256dh.length !== 87) return null;
    return { endpoint: url.href, keys: { auth, p256dh } };
  } catch {
    return null;
  }
}

function storedSubscription(value) {
  if (typeof value !== 'string') return validatedSubscription(value);
  try { return validatedSubscription(JSON.parse(value)); }
  catch { return null; }
}

function config() {
  return {
    enabled: process.env.PUSH_ENABLED === 'true',
    broadcast: process.env.PUSH_BROADCAST_ENABLED === 'true',
    publicKey: process.env.VAPID_PUBLIC_KEY,
    privateKey: process.env.VAPID_PRIVATE_KEY,
  };
}

export function createPushHandlers({ getDb = getAdminDb, verifyUser = verifyRequestUser, getConfig = config,
  send = (subscription, payload, vapidDetails) => webPush.sendNotification(subscription, JSON.stringify(payload), { vapidDetails, timeout: 5000 }),
} = {}) {
  async function adminOnly(req, res, action) {
    let actor;
    try { actor = await verifyUser(req); }
    catch { return res.status(401).json({ error: 'UNAUTHENTICATED' }); }
    try {
      const db = getDb();
      const profile = await db.collection('users').doc(actor.uid).get();
      if (!isAdminProfile(actor, profile.data())) return res.status(403).json({ error: 'ADMIN_REQUIRED' });
      return await action(db);
    } catch (error) {
      console.warn('Push request failed:', error.code || error.message);
      return res.status(503).json({ success: false, error: 'PUSH_UNAVAILABLE' });
    }
  }

  async function changeSubscription(req, res, active) {
    if (req.method !== 'POST') return res.status(405).end();
    const { enabled, publicKey } = getConfig();
    if (active && (!enabled || !publicKey)) return res.status(503).json({ error: 'PUSH_DISABLED' });
    const subscription = validatedSubscription(req.body?.subscription);
    const lang = language(req.body?.language);
    if (!subscription || (active && !lang)) return res.status(400).json({ error: 'INVALID_PUSH_SUBSCRIPTION' });
    try {
      const db = getDb();
      let tag=null;
      if(req.headers?.authorization){
        try{
          const actor=await verifyUser(req);
          if(actor?.uid)tag=accountTag(actor.uid);
        }catch{/* Public push is also available to guests. */}
      }
      const doc = db.collection(subscribersCollection).doc(hash(subscription.endpoint));
      const authorized = await db.runTransaction(async transaction => {
        const current = await transaction.get(doc);
        if (current.exists && current.get('subscription.keys.auth') !== subscription.keys.auth) return false;
        const now=Date.now();
        const account=tag?{accountTag:tag,accountSeen:now}:{};
        const changed=!current.exists || (current.get('accountTag')||null)!==tag ||
          (tag&&!(current.get('accountSeen')>now-86400000));
        if (!active) {
          // A disabled endpoint also suppresses an older subscriber record for that device.
          if (!current.exists || current.get('active') !== false || changed) transaction.set(doc, { subscription, active: false, ...account });
        } else if (!current.exists || changed || current.get('active') !== true || current.get('language') !== lang
          || current.get('subscription.keys.p256dh') !== subscription.keys.p256dh) {
          transaction.set(doc, { subscription, language: lang, active: true, ...account });
        }
        return true;
      });
      return res.status(authorized ? 200 : 403).json({ success: authorized });
    } catch (error) {
      console.warn('Push subscription save failed:', error.code || error.message);
      return res.status(503).json({ error: 'PUSH_UNAVAILABLE' });
    }
  }

  async function broadcast(req, res, db) {
    const { enabled, broadcast: allowed, publicKey, privateKey } = getConfig();
    if (!enabled || !allowed || !publicKey || !privateKey) return res.status(503).json({ error: 'PUSH_DISABLED' });
    const { eventId, tag } = req.body || {};
    if (eventId !== undefined && (typeof eventId !== 'string' || !eventId || eventId.length > 150 || /[\/\\]/.test(eventId))) {
      return res.status(400).json({ error: 'INVALID_EVENT_ID' });
    }
    const event = eventId ? (await db.collection('events').doc(eventId).get()).data() : null;
    if (eventId && !event) return res.status(404).json({ error: 'AD_NOT_FOUND' });
    if (eventId && tag === `notif-new-${eventId}` && event.adType !== 'vip') {
      return res.status(400).json({ error: 'VIP_REQUIRED' });
    }
    return res.status(200).json(await deliver(db, req.body, event, { subject: 'mailto:support@cityeve.online', publicKey, privateKey }));
  }

  async function deliver(db, payloadData, event, vapid) {
    const { title, body, titleEn, bodyEn, titleAr, bodyAr, url, image, eventId, tag } = payloadData;
    const subscribers = new Map();
    const snapshot = await db.collection(subscribersCollection).get();
    for (const doc of snapshot.docs) {
      const data = doc.data();
      const subscription = storedSubscription(data.subscription);
      if (!subscription) continue;
      const canonical = doc.id === hash(subscription.endpoint);
      if (canonical || !subscribers.has(subscription.endpoint)) {
        subscribers.set(subscription.endpoint, { subscription, language: language(data.language), active: data.active !== false, ref: doc.ref });
      }
    }
    const boundedText = (value, fallback) => typeof value === 'string' && value.trim() ? value.trim().slice(0, 240) : fallback;
    const queue = [...subscribers.values()].filter(item => item.active && (
      !event || (item.language ? eventSupportsLanguage(event, item.language)
        : eventSupportsLanguage(event, 'ar') && eventSupportsLanguage(event, 'en'))
    ));
    let sentCount = 0;
    let failCount = 0;
    for (let index = 0; index < queue.length; index += 25) {
      await Promise.all(queue.slice(index, index + 25).map(async item => {
        const en = item.language === 'en';
        const lang = en ? 'en' : 'ar';
        const payload = {
          lang,
          title: boundedText(en ? titleEn : titleAr, event ? (en ? event.titleEn : event.titleAr) : boundedText(title, 'CityEve')),
          body: boundedText(en ? bodyEn : bodyAr, event ? (en ? event.descriptionEn : event.descriptionAr) : boundedText(body, '')),
          url: event ? `/e/${encodeURIComponent(eventId)}?lang=${lang}` : typeof url === 'string' && /^\/(?![\/\\])/.test(url) ? url : '/',
          image: typeof image === 'string' && image.startsWith('https://') ? image : undefined,
          eventId,
          tag: boundedText(tag, undefined),
        };
        try {
          await deliverPush(() => send(item.subscription, payload, vapid));
          sentCount++;
        } catch (error) {
          failCount++;
          if (error.statusCode === 404 || error.statusCode === 410) {
            await item.ref.set({ active: false }, { merge: true }).catch(() => console.warn('Push endpoint cleanup failed'));
          }
        }
      }));
    }
    return { success: sentCount > 0 && failCount === 0, sentCount, failCount, totalSubscribers: queue.length };
  }

  return {
    '/push-vapid-key': (req, res) => {
      if (req.method !== 'GET') return res.status(405).end();
      const { enabled, publicKey } = getConfig();
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).json({ publicKey: enabled ? publicKey || '' : '' });
    },
    '/push-subscribe': (req, res) => changeSubscription(req, res, true),
    '/push-unsubscribe': (req, res) => changeSubscription(req, res, false),
    '/push-campaigns': (req, res) => req.method !== 'POST' ? res.status(405).end()
      : adminOnly(req, res, async db => {
        res.setHeader('Cache-Control', 'private, no-store');
        const { enabled, broadcast: allowed, publicKey, privateKey } = getConfig();
        const preview = subscribersCollection === 'push_subscribers_preview';
        const outcome = await campaign(db, req.body || {}, {
          preview, enabled: !!(enabled && allowed && publicKey && privateKey),
          count: async () => (await db.collection(subscribersCollection).where('active', '==', true).count().get()).data().count,
          deliver: (data, event) => deliver(db, data, event, { subject: 'mailto:support@cityeve.online', publicKey, privateKey }),
        });
        return res.status(outcome.error ? 409 : 200).json(outcome);
      }),
    '/send-push': (req, res) => req.method !== 'POST' ? res.status(405).end()
      : adminOnly(req, res, db => broadcast(req, res, db)),
  };
}

export default createPushHandlers();
