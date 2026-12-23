import { createHash } from 'node:crypto';
import { getAdminDb, verifyRequestUser, isAdminProfile } from '../firebaseAdmin.js';
import { canResumePanel } from '../adReportAccess.js';
import { realtimeSocial, syncViewerRole } from '../realtimeSocial.js';
import { validEventId } from '../adTrackingLinks.js';
import { validEdition } from '../../../shared/adEdition.js';
import { isPreviewRequest, isSameOriginReport, isReplayedReport } from './ad-report.js';

async function viewerPage(db, store, preview, cursor) {
  const { rows, next, unique } = await store.viewers(cursor);
  const profiles = db.collection('users');
  const installs = db.collection(preview ? 'preview_pwa_accounts' : 'pwa_accounts');
  const docs = rows.length ? await db.getAll(...rows.flatMap(({ uid }) => [
    profiles.doc(uid), installs.doc(uid),
  ]), { fieldMask: ['name', 'avatar', 'accountReference', 'installedAt'] }) : [];
  return { next, unique, items: rows.map(({ count, last }, i) => {
    const profile = docs[i * 2].data();
    const avatar = String(profile?.avatar || '');
    return {
      avatar: /^(https:\/\/(res\.cloudinary\.com|lh\d+\.googleusercontent\.com)\/)/i.test(avatar)
      && avatar.length < 16000 ? avatar.replace(/^(https:\/\/lh\d+\.googleusercontent\.com\/.*)=s\d+(?:-c)?$/i, '$1=s640') : '',
      count, last, name: String(profile?.name || '').slice(0, 100),
      reference: String(profile?.accountReference || '').slice(0, 32),
      installed: docs[i * 2 + 1].exists };
  }) };
}

export function viewHandler({ verify = verifyRequestUser, database = getAdminDb,
  social = realtimeSocial, saveRole = syncViewerRole, environment = process.env.VERCEL_ENV, unlocked = canResumePanel } = {}) {
  const recent = new Map();
  return async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const fail = status => res.status(status).json({ error: status });
    if (req.method !== 'POST') return fail(405);
    if (!['preview', 'production'].includes(environment)) return fail(503);
    if (!isSameOriginReport(req.headers)) return fail(403);
    const { eventId, edition, action, cursor, requestId } = req.body || {};
    const write = action === 'view';
    if ((action !== 'session' && !validEventId(eventId)) || (edition !== undefined && !validEdition(edition)) ||
      !['view', 'total', 'viewers', 'session'].includes(action) ||
      (cursor !== undefined && (action !== 'viewers' || typeof cursor !== 'string' || !/^[a-f0-9]{64}$/.test(cursor)))) return fail(400);
    if (write && (isPreviewRequest(req.headers) || typeof requestId !== 'string' ||
      !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(requestId))) return fail(400);
    const preview = environment === 'preview';
    try {
      const actor = req.headers.authorization !== undefined ? await verify(req).catch(() => null) : null;
      if ((!write || req.headers.authorization !== undefined) && !actor?.uid) return fail(401);
      const uid = actor?.firebase?.sign_in_provider === 'anonymous' ? undefined : actor?.uid;
      if ((!write && !uid) || (uid && !validEventId(uid))) return fail(401);
      if (write && isReplayedReport(recent, requestId, Date.now())) return fail(409);
      // The recording branch never initializes Firestore, even on missing roles or errors.
      if (write) {
        if (actor && (actor.admin === true || isAdminProfile(actor, {}))) return fail(403);
        const store = await social(eventId, edition, preview, uid);
        const status = await store.view(actor?.auth_time);
        return status === 204 ? res.status(204).end() : fail(status);
      }
      const db = database();
      if (action === 'session') {
        const target = req.body.target ?? uid;
        if (!validEventId(target)) return fail(400);
        const users = db.collection('users');
        if (target !== uid) {
          const manager = (await users.doc(uid).get()).data();
          if (!manager || manager.isSuspended || !isAdminProfile(actor, manager)) return fail(403);
        }
        const account = await users.doc(target).get();
        const profile = account.data();
        const allowed = !!profile && !profile.isSuspended && !profile.isAdmin &&
          (target !== uid || (actor.admin !== true && !isAdminProfile(actor, profile)));
        const time = account.readTime;
        await saveRole(target, preview, allowed, time.seconds + '.' + String(time.nanoseconds).padStart(9, '0'));
        return res.status(204).end();
      }
      const event = db.collection('events').doc(eventId);
      const [snapshot, account] = await db.getAll(event, ...(uid ? [db.collection('users').doc(uid)] : []));
      const ad = snapshot.data();
      const matches = data => data && (preview ? data.previewEdition || data.edition : data.edition) === edition;
      if (!matches(ad)) return fail(409);
      const profile = account?.data();
      if (uid && (!profile || profile.isSuspended)) return fail(403);
      const admin = !!uid && isAdminProfile(actor, profile);
      if (!admin && !(action === 'total' && ad.creatorId === uid && ad.showViewsCountToAdvertiser === true)) return fail(403);
      if (action === 'viewers') {
        const proof = /(?:^|;\s*)__Host-cityeve-panel=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
        if (!proof || !await unlocked(db, actor, createHash('sha256').update(proof).digest('hex'))) return fail(423);
      }
      const store = await social(eventId, edition, preview);
      if (cursor) return res.json(await viewerPage(db, store, preview, cursor));
      const report = db.collection('ad_reports').doc(eventId);
      const delta = edition ? report.collection('view_editions').doc(edition) : report.collection('public').doc('views');
      const [old, totals, page] = await Promise.all([
        preview && ad.previewEdition ? null : delta.get(), store.viewTotals(),
        action === 'viewers' ? viewerPage(db, store, preview) : null,
      ]);
      const history = old ? (Number(ad.viewsCount) || 0) + (Number(old.get('delta')) || 0) : 0;
      const total = history + totals.members + totals.guests;
      return res.json(page ? { preview, history, total, ...totals, ...page } : { total });
    } catch { return fail(503); }
  };
}

export default viewHandler();
