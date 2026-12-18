import { createHash } from 'node:crypto';
import { getAdminDb, verifyRequestUser, isAdminProfile } from '../firebaseAdmin.js';
import { canResumePanel } from '../adReportAccess.js';
import { realtimeSocial } from '../realtimeSocial.js';
import { validEventId } from '../adTrackingLinks.js';
import { validEdition } from '../../../shared/adEdition.js';
import { getPublishedAdState, isAdPurgeLocked } from '../../../shared/eventExpiry.js';
import { isPreviewRequest, isSameOriginReport, isReplayedReport } from './ad-report.js';

async function viewerPage(db, store, preview, cursor) {
  const { rows, next, unique } = await store.viewers(cursor);
  const profiles = db.collection('users');
  const installs = db.collection(preview ? 'preview_pwa_accounts' : 'pwa_accounts');
  const docs = rows.length ? await db.getAll(...rows.flatMap(({ uid }) => [
    profiles.doc(uid), installs.doc(uid),
  ]), { fieldMask: ['name', 'accountReference', 'installedAt'] }) : [];
  return { next, unique, items: rows.map(({ count, last }, i) => {
    const profile = docs[i * 2].data();
    return { count, last, name: String(profile?.name || '').slice(0, 100),
      reference: String(profile?.accountReference || '').slice(0, 32),
      installed: docs[i * 2 + 1].exists };
  }) };
}

export function viewHandler({ verify = verifyRequestUser, database = getAdminDb,
  social = realtimeSocial, environment = process.env.VERCEL_ENV, unlocked = canResumePanel } = {}) {
  const recent = new Map();
  return async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const fail = status => res.status(status).json({ error: status });
    if (req.method !== 'POST') return fail(405);
    if (!['preview', 'production'].includes(environment)) return fail(503);
    if (!isSameOriginReport(req.headers)) return fail(403);
    const { eventId, edition, action, cursor, requestId } = req.body || {};
    const write = action === 'view';
    if (!validEventId(eventId) || (edition !== undefined && !validEdition(edition)) ||
      !['view', 'total', 'viewers'].includes(action) ||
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
      const db = database();
      const event = db.collection('events').doc(eventId);
      const [snapshot, account] = await db.getAll(event, ...(uid ? [db.collection('users').doc(uid)] : []));
      const ad = snapshot.data();
      const matches = data => data && (preview ? data.previewEdition || data.edition : data.edition) === edition;
      if (!matches(ad)) return fail(409);
      const profile = account?.data();
      if (uid && (!profile || profile.isSuspended)) return fail(403);
      const admin = !!uid && isAdminProfile(actor, profile);
      if (write) {
        if (admin || actor?.admin === true) return fail(403);
        if (getPublishedAdState(ad) !== 'active') return fail(410);
        const store = await social(eventId, edition, preview, uid);
        await store.view();
        // A delayed RTDB write must not resurrect data after a concurrent purge.
        const [latest] = await db.getAll(event, { fieldMask: ['edition', 'previewEdition', 'isEmpty', 'adPurgeStarted', 'archivePurgeStarted'] });
        const fresh = latest.data();
        if (!matches(fresh) || isAdPurgeLocked(fresh) || fresh.isEmpty) {
          await store.removeViews();
          return fail(410);
        }
        return res.status(204).end();
      }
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
