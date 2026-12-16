import { createHash } from 'node:crypto';
import { getAdminDb, verifyRequestUser } from '../firebaseAdmin.js';
import { validEventId } from '../adTrackingLinks.js';
import { getPublishedAdState } from '../../../shared/eventExpiry.js';

const reactions = ['like', 'love', 'fire'];
const pageSize = 20;

// Private documents stay behind the existing Firestore default deny rule.
function summary(counts = {}, mine = {}) {
  return {
    like: counts.like ?? 0, love: counts.love ?? 0, fire: counts.fire ?? 0,
    interested: counts.interested ?? 0,
    reaction: mine.reaction ?? null, joined: mine.joined === true,
  };
}

function publicProfile(profile) {
  const avatar = String(profile.avatar || '');
  return {
    name: String(profile.name || '').slice(0, 100),
    avatar: /^(https:\/\/(res\.cloudinary\.com|lh\d+\.googleusercontent\.com)\/|data:image\/svg\+xml;utf8,)/i.test(avatar)
      && avatar.length < 16000 ? avatar : '',
  };
}

async function people(db, members, cursor) {
  let query = members.where('joined', '==', true).orderBy('__name__');
  if (cursor) query = query.startAfter(cursor);
  const { docs } = await query.limit(pageSize + 1).get();
  const page = docs.slice(0, pageSize);
  const profiles = page.length ? await db.getAll(...page.map(doc => db.collection('users').doc(doc.get('uid'))),
    { fieldMask: ['name', 'avatar', 'isSuspended'] }) : [];
  return {
    people: profiles.filter(p => p.exists && !p.get('isSuspended')).map(p => publicProfile(p.data())),
    cursor: docs.length > pageSize ? page.at(-1).id : null,
  };
}

export default async function eventSocial(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  const fail = status => res.status(status).json({ error: status });
  if (req.method !== 'POST') return fail(405);
  const { eventId, action, value, cursor } = req.body || {};
  if (!validEventId(eventId) || !['summary', 'react', 'interest', 'people'].includes(action)
    || (action === 'react' && value !== null && !reactions.includes(value))
    || (action === 'interest' && typeof value !== 'boolean')
    || (cursor != null && (typeof cursor !== 'string' || !/^[a-f0-9]{64}$/.test(cursor)))) return fail(400);

  try {
    const token = req.headers.authorization ? await verifyRequestUser(req).catch(() => null) : null;
    if (req.headers.authorization || action !== 'summary') {
      if (!token?.email_verified || token.firebase?.sign_in_provider === 'anonymous') return fail(401);
    }
    const db = getAdminDb();
    const uid = token?.uid;
    const root = db.collection(process.env.VERCEL_ENV === 'production' ? 'event_social' : 'event_social_preview').doc(eventId);
    const members = root.collection('members');
    const member = uid && members.doc(createHash('sha256').update(JSON.stringify([eventId, uid])).digest('hex'));
    const profile = uid && db.collection('users').doc(uid);
    const event = db.collection('events').doc(eventId);
    if (action === 'summary') {
      const [counts, mine] = await db.getAll(root, ...(member ? [member] : []));
      return res.json(summary(counts.data(), mine?.data()));
    }
    if (action === 'people') {
      const [account, ad] = await db.getAll(profile, event);
      if (!account.exists || account.get('isSuspended')) return fail(403);
      if (getPublishedAdState(ad.data()) !== 'active') return fail(404);
      return res.json(await people(db, members, cursor));
    }
    const result = await db.runTransaction(async tx => {
      const [account, ad, counts, mine] = await tx.getAll(profile, event, root, member);
      if (!account.exists || account.get('isSuspended')) return 403;
      if (getPublishedAdState(ad.data()) !== 'active') return 404;
      const next = summary(counts.data(), mine.data());
      if (action === 'react') {
        if (value === next.reaction) return next;
        if (next.reaction) next[next.reaction]--;
        if (value) next[value]++;
        next.reaction = value;
      } else {
        if (value === next.joined) return next;
        next.interested += value ? 1 : -1;
        next.joined = value;
      }
      const { reaction, joined, ...totals } = next;
      tx.set(root, totals);
      if (joined || reaction) tx.set(member, { uid, reaction, joined });
      else tx.delete(member);
      return next;
    });
    return typeof result === 'number' ? fail(result) : res.json(result);
  } catch (error) {
    console.error('Event social request failed', error.code);
    return fail(500);
  }
}
