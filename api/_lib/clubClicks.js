import { createHash } from 'node:crypto';
import { isAdminProfile } from './firebaseAdmin.js';

// Match the dashboard's configured owner, never the general admin role.
export function clubOwnerEmail() {
  return process.env.VITE_ADMIN_EMAIL?.trim().toLowerCase() ||
    process.env.ADMIN_EMAIL?.trim().toLowerCase() || 'waelvts@gmail.com';
}

const cairo = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Cairo' });
export function startDay(range, now) {
  const day = cairo.format(now);
  if (range === 'all') return '';
  if (range === 'month') return day.slice(0, 8) + '01';
  if (range === 'today') return day;
  if (range !== 'week') return null;
  const date = new Date(day + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 1) % 7);
  return date.toISOString().slice(0, 10);
}

function records(db) {
  const env = process.env.VERCEL_ENV;
  const scope = env === 'production' ? 'production' :
    env === 'preview' && process.env.VERCEL_GIT_COMMIT_REF === 'ai-studio-cityeve' ? 'preview' :
    process.env.FIRESTORE_EMULATOR_HOST ? 'emulator' : null;
  if (!scope) throw Error('Unknown environment');
  return db().collection('club_clicks').doc(scope).collection('daily');
}

export async function recordClick(req, res, auth, db) {
  if (!req.headers.host || req.headers.origin !== 'https://' + req.headers.host ||
      req.headers['x-club-action'] !== 'click') return res.status(403).end();
  try {
    let identity, name = null;
    if (req.headers.authorization) {
      const token = /^Bearer (\S+)$/i.exec(req.headers.authorization)?.[1];
      if (!token) return res.status(401).end();
      let actor;
      try { actor = await auth().verifyIdToken(token, true); }
      catch { return res.status(401).end(); }
      const profile = (await db().collection('users').doc(actor.uid).get()).data();
      if (actor.email_verified === true && actor.email?.trim().toLowerCase() === clubOwnerEmail()) return res.status(204).end();
      if (!profile || profile.isSuspended || isAdminProfile(actor, profile)) return res.status(204).end();
      identity = 'user:' + actor.uid;
      name = String(profile.name || actor.name || '').trim().slice(0, 100);
    } else {
      const guest = req.headers['x-club-guest'];
      if (typeof guest !== 'string' || !/^[a-f0-9-]{36}$/i.test(guest)) return res.status(400).end();
      identity = 'guest:' + guest;
    }
    const key = createHash('sha256').update(identity).digest('hex');
    const now = Date.now();
    const day = cairo.format(now);
    const ref = records(db).doc(day + '_' + key);
    await db().runTransaction(async tx => {
      const old = (await tx.get(ref)).data();
      if (old && now - old.last < 1500) return;
      tx.set(ref, { day, key, name, first: old?.first ?? now, last: now, clicks: (old?.clicks ?? 0) + 1 });
    });
    return res.status(204).end();
  } catch { return res.status(503).end(); }
}

export async function reportClicks(range, res, db) {
  const from = startDay(range, Date.now());
  if (from === null) return res.status(400).end();
  try {
    const visitors = new Map();
    let total = 0;
    const query = records(db).where('day', '>=', from).orderBy('day');
    for await (const doc of query.stream()) {
      const row = doc.data();
      total += row.clicks;
      const prior = visitors.get(row.key);
      visitors.set(row.key, {
        name: row.name, clicks: row.clicks + (prior?.clicks ?? 0),
        first: prior?.first ?? row.first, last: row.last,
      });
    }
    const users = [...visitors.values()].filter(row => row.name !== null).sort((a,b) => b.last - a.last);
    return res.status(200).json({ total, guests: visitors.size - users.length, users });
  } catch { return res.status(503).end(); }
}
