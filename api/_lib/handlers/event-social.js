import { publishViewState, socialSnapshot } from '../viewState.js';
import { realtimeSocial } from '../realtimeSocial.js';
import { editionKey, validEdition } from '../../../shared/adEdition.js';
import { getAdminDb, verifyRequestUser } from '../firebaseAdmin.js';
import { validEventId } from '../adTrackingLinks.js';
import { getPublishedAdState } from '../../../shared/eventExpiry.js';

const reactions = ['like', 'love', 'fire'];
const inactive = { like: 0, love: 0, fire: 0, interested: 0, shares: 0, reaction: null, joined: false };

function publicProfile(profile) {
  const avatar = String(profile.avatar || '');
  return {
    name: String(profile.name || '').slice(0, 100),
    avatar: /^(https:\/\/(res\.cloudinary\.com|lh\d+\.googleusercontent\.com)\/|data:image\/svg\+xml;utf8,)/i.test(avatar)
      && avatar.length < 16000 ? avatar : '',
  };
}

async function people(db, { ids, cursor }) {
  const profiles = ids.length ? await db.getAll(...ids.map(uid => db.collection('users').doc(uid)),
    { fieldMask: ['name', 'avatar', 'isSuspended'] }) : [];
  return {
    people: profiles.filter(p => p.exists && !p.get('isSuspended')).map(p => publicProfile(p.data())),
    cursor,
  };
}

export default async function eventSocial(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  const fail = status => res.status(status).json({ error: status });
  if (req.method === 'GET' && process.env.VERCEL_ENV === 'preview' && req.query?.status === 'totals') {
    try {
      await (await realtimeSocial('healthcheck', undefined, true)).probe();
      return res.json({ totals: 'realtime', private: true, listener: true });
    } catch (error) {
      const reason = /^RTDB_(RULES|UNAVAILABLE|TIMEOUT|[0-9]{3})$/.test(error.message)
        ? error.message : error instanceof SyntaxError ? 'RULE_FORMAT' : error.name;
      return res.status(503).json({ totals: 'unavailable', reason });
    }
  }
  if (req.method !== 'POST') return fail(405);
  const { eventId, edition, action, value, cursor } = req.body || {};
  if (!validEventId(eventId) || (edition !== undefined && !validEdition(edition)) || !['summary', 'react', 'interest', 'share', 'people', 'favorite'].includes(action)
    || (action === 'react' && value !== null && !reactions.includes(value))
    || (['interest', 'favorite'].includes(action) && typeof value !== 'boolean')
    || (cursor != null && (typeof cursor !== 'string' || !/^[a-f0-9]{64}$/.test(cursor)))) return fail(400);

  try {
    const token = req.headers.authorization ? await verifyRequestUser(req).catch(() => null) : null;
    if (req.headers.authorization || action !== 'summary') {
      if (!token?.email_verified || token.firebase?.sign_in_provider === 'anonymous') return fail(401);
    }
    const db = getAdminDb();
    const uid = token?.uid;
    const preview = process.env.VERCEL_ENV !== 'production';
    const matches = ad => (preview ? ad.get('previewEdition') || ad.get('edition') : ad.get('edition')) === edition;
    const profile = uid && db.collection('users').doc(uid);
    const event = db.collection('events').doc(eventId);
    if (action !== 'favorite') {
      const watch = action === 'summary' && req.body.live === true ? socialSnapshot(event, preview) : undefined;
      try {
        const [ad, account] = watch ? [await watch.initial] : await db.getAll(event, ...(action === 'summary' ? [] : [profile]));
        if (!watch && action === 'summary' && ad.exists && ['preview', 'production'].includes(process.env.VERCEL_ENV)) {
          await publishViewState(ad, preview).catch(() => console.warn('Ad status sync unavailable'));
        }
        if (action !== 'summary' && (!account.exists || account.get('isSuspended'))) return fail(403);
        if (getPublishedAdState(ad.data()) !== 'active') return action === 'summary' ? res.json(inactive) : fail(404);
        if (!matches(ad)) return action === 'summary' ? res.json(inactive) : fail(409);
        try {
          const social = await realtimeSocial(eventId, edition, preview, uid);
          if (action === 'summary' && req.body.live === true) return await social.live(req, res);
          if (action === 'summary') return res.json(await social.summary());
          if (action === 'people') return res.json(await people(db, await social.people(cursor)));
          return res.json(await social.commit(action, value, async () => {
            // A delayed first write must not recreate an edition after cleanup.
            const fresh = await event.get();
            if (!matches(fresh) || getPublishedAdState(fresh.data()) !== 'active') throw Error('RTDB_RETIRED');
          }));
        } catch (error) {
          console.warn('Realtime engagement unavailable', /^RTDB_/.test(error.message) ? error.message : error.code || error.name);
          return fail(503);
        }
      } finally { await watch?.close(); }
    }
    const result = await db.runTransaction(async tx => {
      const [account, ad] = await tx.getAll(profile, event);
      if (!account.exists || account.get('isSuspended')) return 403;
      if (getPublishedAdState(ad.data()) !== 'active') return 404;
      if (!matches(ad)) return 409;
      // Preview editions never decrement a published favorite count.
      if (!preview || !edition || edition !== ad.get('previewEdition') || (value && ad.get('adType') === 'free')) return 403;
      const key = editionKey(eventId, edition);
      const saved = account.get('likedEventIds') || [];
      if (saved.includes(key) !== value) {
        tx.update(profile, { likedEventIds: value ? [...saved, key] : saved.filter(id => id !== key) });
        tx.update(event, { previewLikesCount: Math.max(0, (ad.get('previewLikesCount') || 0) + (value ? 1 : -1)) });
      }
      return { saved: value };
    });
    return typeof result === 'number' ? fail(result) : res.json(result);
  } catch (error) {
    console.error('Event social request failed', error.code);
    return fail(500);
  }
}
