import { bookingStore } from '../bookingClicks.js';
import { eventSupportsLanguage } from '../../../shared/adLanguage.js';
import { randomBytes } from 'node:crypto';
import { adReportRegion, adReportRegionLabels } from '../../../shared/adReportRegions.js';
import { getPublishedAdState } from '../../../shared/eventExpiry.js';
import {
  adReportActions, adReportSources, campaignIdentity, campaignLimits, campaignReportSource,
  isCampaignId, normalizeCampaign, shareSources,
} from '../../../shared/adReporting.js';
import { admin, getAdminDb, verifyRequestUser } from '../firebaseAdmin.js';
import { hasAdReportAccess, matchesConfiguredAdReportOwner } from '../adReportAccess.js';
import { isTrackingLinkActive, validEventId } from '../adTrackingLinks.js';
import { isPublicEvent } from '../publicSeo.js';

const cairoDate = new Intl.DateTimeFormat('en', {
  timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit',
});
const genericSources = adReportSources.filter(source => source !== 'campaign_other' && source !== 'user_share');
const reportRequestId = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const replayWindowMs = 60_000;
const replayCacheSize = 4096;
const authErrors = new Set([
  'auth/argument-error', 'auth/id-token-expired', 'auth/id-token-revoked', 'auth/invalid-id-token',
]);

function cairoDay(now) {
  const parts = Object.fromEntries(cairoDate.formatToParts(now).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function isActive(event, now) {
  return getPublishedAdState(event, now) === 'active';
}

export function isPreviewRequest(headers) {
  return /bot\b|crawler|preview|facebookexternalhit|facebot|^WhatsApp[\/ ]|headlesschrome|phantomjs|^(curl|wget|python-requests)\//i.test(headers['user-agent'] ?? '') ||
    /prefetch|prerender/i.test(`${headers.purpose ?? ''} ${headers['sec-purpose'] ?? ''}`);
}

export function isSameOriginReport(headers) {
  const site = headers['sec-fetch-site'];
  if (site !== undefined && site !== 'same-origin') return false;
  const mode = headers['sec-fetch-mode'];
  if (mode && mode !== 'cors' && mode !== 'same-origin') return false;
  if (headers['sec-fetch-dest'] && headers['sec-fetch-dest'] !== 'empty') return false;
  // Older WebViews can omit Fetch Metadata. Require their POST Origin instead.
  if (!headers.origin) return site === 'same-origin';
  try {
    const origin = new URL(headers.origin);
    return origin.origin === headers.origin && ['https:', 'http:'].includes(origin.protocol) &&
      origin.host === headers.host;
  } catch {
    return false;
  }
}

export function isReplayedReport(cache, requestId, now) {
  for (const [id, expires] of cache) {
    if (expires > now) break;
    cache.delete(id);
  }
  const key = requestId.toLowerCase();
  if (cache.has(key)) return true;
  // Bounding the cache evicts old IDs, never rejects new ones.
  if (cache.size >= replayCacheSize) cache.delete(cache.keys().next().value);
  cache.set(key, now + replayWindowMs);
  return false;
}

function addCount(target, key, count) {
  if (Number.isSafeInteger(count) && count > 0) target[key] = (target[key] || 0) + count;
}

function addDetails(target, id, counts) {
  for (const action of adReportActions) {
    addCount(target[id] ??= {}, action, counts?.[action]);
  }
}

async function summarize(report, requestedDays, day) {
  const days = requestedDays === 30 ? 30 : 7;
  // Noon UTC to move across calendar days without changing the Cairo date.
  const start = new Date(`${day}T12:00:00Z`);
  start.setUTCDate(start.getUTCDate() - days + 1);
  const docId = admin.firestore.FieldPath.documentId();
  const [catalog, snapshot] = await Promise.all([
    report.get(),
    report.collection('days').where(docId, '>=', start.toISOString().slice(0, 10))
      .where(docId, '<=', day).limit(days).get(),
  ]);
  const settings = catalog.data();
  const campaigns = Object.entries(settings?.campaigns ?? {})
    .filter(([id]) => isCampaignId(id)).map(([id, campaign]) => ({ ...campaign, id }))
    .sort((left, right) => right.createdAt - left.createdAt);
  const totals = {};
  const regions = {};
  const campaignCounts = {};
  const shareCounts = {};
  const clicks = await (await bookingStore(report.id)).days(start.toISOString().slice(0, 10), day, settings?.campaigns);
  for (const counts of [...snapshot.docs.map(doc => doc.data()), ...clicks]) {
    for (const source of adReportSources) {
      for (const [region, count] of Object.entries(counts.regions?.[source] ?? {})) {
        if (!Object.hasOwn(adReportRegionLabels, region)) continue;
        addCount(regions[source] ??= {}, region, count);
      }
      for (const action of adReportActions) {
        const field = `${source}_${action}`;
        addCount(totals, field, counts[field]);
      }
    }
    for (const { id } of campaigns) addDetails(campaignCounts, id, counts.campaignCounts?.[id]);
    for (const source of shareSources) addDetails(shareCounts, source, counts.shareCounts?.[source]);
  }
  const disabledShares = shareSources.filter(source => settings?.disabledShares?.[source] === true);
  return { totals, regions, campaigns, campaignCounts, shareCounts, disabledShares };
}

async function createCampaign(db, report, eventId, input, now) {
  const campaign = normalizeCampaign(input);
  if (!campaign) return { status: 400 };
  const id = randomBytes(16).toString('hex');
  const identity = campaignIdentity(campaign);
  return db.runTransaction(async transaction => {
    const campaigns = (await transaction.get(report)).data()?.campaigns ?? {};
    const existing = Object.entries(campaigns).find(([, item]) => campaignIdentity(item) === identity);
    if (existing) return existing[1].deleting
      ? { status: 409 }
      : { status: 200, campaign: { ...existing[1], id: existing[0] } };
    if (Object.keys(campaigns).length >= campaignLimits.count) return { status: 409 };
    const event = (await transaction.get(db.collection('events').doc(eventId))).data();
    if (!isPublicEvent(event) || !isActive(event, now)) return { status: 404 };
    if (!eventSupportsLanguage(event, campaign.language)) return { status: 400 };
    const entry = { ...campaign, createdAt: now.getTime() };
    transaction.set(report, { campaigns: { [id]: entry } }, { merge: true });
    return { status: 201, campaign: { ...entry, id } };
  });
}

async function deleteCampaign(db, report, campaignId) {
  const FieldPath = admin.firestore.FieldPath;
  const remove = admin.firestore.FieldValue.delete();
  const field = new FieldPath('campaigns', campaignId);

  // Revoke the links before scanning. Keep the cursor until every page is committed.
  await db.runTransaction(async tx => {
    const campaign = (await tx.get(report)).get(field);
    if (campaign && !campaign.deleting) {
      tx.update(report, new FieldPath('campaigns', campaignId, 'deleting'), true);
    }
  });

  const pageSize = 100;
  let done = false;
  while (!done) {
    done = await db.runTransaction(async tx => {
      const campaign = (await tx.get(report)).get(field);
      if (!campaign?.deleting) return true;
      const source = campaignReportSource(campaign);
      let query = report.collection('days').orderBy(FieldPath.documentId()).limit(pageSize);
      if (campaign.deleteCursor) query = query.startAfter(campaign.deleteCursor);
      const page = await tx.get(query);
      for (const daily of page.docs) {
        const counts = daily.data();
        const details = counts.campaignCounts?.[campaignId];
        const regions = counts.campaignRegions?.[campaignId];
        if (!details && !regions) continue;
        const fields = [
          new FieldPath('campaignCounts', campaignId), remove,
          new FieldPath('campaignRegions', campaignId), remove,
        ];
        for (const action of adReportActions) {
          const key = `${source}_${action}`;
          const count = details?.[action];
          if (!Number.isSafeInteger(count) || count <= 0) continue;
          const remaining = Math.max(0, (counts[key] || 0) - count);
          fields.push(new FieldPath(key), remaining || remove);
        }
        for (const [region, count] of Object.entries(regions ?? {})) {
          if (!Object.hasOwn(adReportRegionLabels, region) || !Number.isSafeInteger(count) || count <= 0) continue;
          const remaining = Math.max(0, (counts.regions?.[source]?.[region] || 0) - count);
          fields.push(new FieldPath('regions', source, region), remaining || remove);
        }
        tx.update(daily.ref, ...fields);
      }
      if (page.size < pageSize) {
        tx.update(report, field, remove);
        return true;
      }
      tx.update(report, new FieldPath('campaigns', campaignId, 'deleteCursor'), page.docs.at(-1).id);
      return false;
    });
  }
}

function countUpdate(headers, action, source, campaignId, share) {
  const count = admin.firestore.FieldValue.increment(1);
  const update = { [`${source}_${action}`]: count };
  if (action === 'visit') {
    const region = adReportRegion(headers);
    update.regions = { [source]: { [region]: count } };
    if (campaignId !== undefined) update.campaignRegions = { [campaignId]: { [region]: count } };
  }
  if (campaignId !== undefined) update.campaignCounts = { [campaignId]: { [action]: count } };
  if (share !== undefined) update.shareCounts = { [share]: { [action]: count } };
  return update;
}

export function createAdReportHandler({
  getDb = getAdminDb,
  verifyUser = verifyRequestUser,
  canManage = hasAdReportAccess,
  canWrite = () => process.env.VERCEL_ENV === 'production',
  clock = () => new Date(),
} = {}) {
  const reportRequests = new Map();
  return async function adReport(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'POST') return res.status(405).end();
    const { eventId, action, source, campaignId, share, days, campaign, requestId } = req.body ?? {};
    if (!validEventId(eventId)) return res.status(400).end();

    const recordAction = adReportActions.includes(action);
    const reject = (status, reason) => {
      if (recordAction) console.info('[ad-report] write skipped', { action, status, reason });
      return res.status(status).json({ error: reason });
    };
    try {
      const now = clock();
      const day = cairoDay(now);
      if (action === 'booking_clicks') {
        const actor = await verifyUser(req).catch(() => null);
        if (!actor?.email_verified || !matchesConfiguredAdReportOwner(actor)) return res.status(403).end();
        const { details, cursor } = req.body;
        if (cursor !== undefined && (typeof cursor !== 'string' || !/^u[a-f0-9]{64}$/.test(cursor))) return res.status(400).end();
        const store = await bookingStore(eventId);
        return res.status(200).json(await store.report(getDb(), details === true, cursor));
      }
      if (['summary', 'create_campaign', 'delete_campaign', 'disable_share'].includes(action)) {
        const actor = await verifyUser(req).catch(error => {
          if (error.message === 'UNAUTHENTICATED' || authErrors.has(error.code)) return null;
          throw error;
        });
        if (!actor) return res.status(401).end();
        const db = getDb();
        if (!(await canManage(db, actor))) return res.status(403).end();
        const report = db.collection('ad_reports').doc(eventId);
        if (action === 'summary') return res.status(200).json(await summarize(report, days, day));
        // Preview and production use the same project. Only production may write to this collection.
        if (!canWrite()) return res.status(503).json({ error: 'CAMPAIGN_WRITES_DISABLED' });
        if (action === 'delete_campaign') {
          if (!isCampaignId(campaignId)) return res.status(400).end();
          await deleteCampaign(db, report, campaignId);
          return res.status(200).json({ campaignId });
        }
        if (action === 'disable_share') {
          if (!shareSources.includes(share)) return res.status(400).end();
          await report.set({ disabledShares: { [share]: true } }, { merge: true });
          return res.status(200).json({ share });
        }
        const result = await createCampaign(db, report, eventId, campaign, now);
        return result.campaign ? res.status(result.status).json(result.campaign) : res.status(result.status).end();
      }

      if (!adReportActions.includes(action) || !genericSources.includes(source) ||
        (share !== undefined && (!shareSources.includes(share) || campaignId !== undefined))) {
        return res.status(400).end();
      }
      if (campaignId !== undefined && !isCampaignId(campaignId)) return res.status(422).end();
      if (!isSameOriginReport(req.headers)) return reject(403, 'ORIGIN_REJECTED');
      if (isPreviewRequest(req.headers)) return reject(403, 'AUTOMATED_REQUEST');
      let uid;
      if (!canWrite() && !(action === 'booking' && process.env.VERCEL_ENV === 'preview')) return reject(503, 'REPORT_WRITES_DISABLED');
      if (req.headers.authorization !== undefined) {
        const actor = await verifyUser(req).catch(error => {
          if (error.message === 'UNAUTHENTICATED' || authErrors.has(error.code)) return null;
          throw error;
        });
        if (!actor) return reject(401, 'INVALID_REPORT_AUTH');
        uid = actor.uid;
        if (actor.admin === true || matchesConfiguredAdReportOwner(actor)) return reject(403, 'ADMIN_EXCLUDED');
      }
      // Older open tabs can still submit without the new single-request ID.
      if (requestId !== undefined) {
        if (typeof requestId !== 'string' || requestId.length !== 36 || !reportRequestId.test(requestId)) return res.status(400).end();
        if (isReplayedReport(reportRequests, requestId, now.getTime())) return reject(409, 'REPLAYED_REQUEST');
      }
      const db = getDb();
      const report = db.collection('ad_reports').doc(eventId);
      const daily = report.collection('days').doc(day);
      const event = db.collection('events').doc(eventId);
      if (action === 'booking') {
        const store = await bookingStore(eventId);
        const tracked = campaignId !== undefined || share !== undefined;
        const [snapshot, catalog] = await Promise.all([event.get(), tracked ? report.get() : null]);
        const ad = snapshot.data();
        if (!ad?.showBookingButton || ad.adPurgeStarted || !isActive(ad, now)) return reject(404, 'EVENT_INACTIVE');
        if (tracked && !isTrackingLinkActive(catalog.data(), { campaignId, share })) return reject(410, 'TRACKING_LINK_INACTIVE');
        const id = req.body.guestId;
        const guest = typeof id === 'string' && reportRequestId.test(id) ? id : undefined;
        await store.record({ uid, guest, day, source: share ? 'user_share' : source, campaignId, share });
        return res.status(204).end();
      }
      if (campaignId !== undefined || share !== undefined) {
        // A concurrent deletion must invalidate the same snapshot that authorizes the write.
        const status = await db.runTransaction(async transaction => {
          const catalog = (await transaction.get(report)).data();
          if (!isTrackingLinkActive(catalog, { campaignId, share })) return 410;
          if (!isActive((await transaction.get(event)).data(), now)) return 404;
          const reportSource = campaignId === undefined ? 'user_share' : campaignReportSource(catalog.campaigns[campaignId]);
          transaction.set(daily, countUpdate(req.headers, action, reportSource, campaignId, share), { merge: true });
          return 204;
        });
        if (status === 410) return reject(410, 'TRACKING_LINK_INACTIVE');
        if (status === 404) return reject(404, 'EVENT_INACTIVE');
        return res.status(204).end();
      }
      const recorded = await db.runTransaction(async transaction => {
        if (!isActive((await transaction.get(event)).data(), now)) return false;
        transaction.set(daily, countUpdate(req.headers, action, source), { merge: true });
        return true;
      });
      if (!recorded) return reject(404, 'EVENT_INACTIVE');
      return res.status(204).end();
    } catch (error) {
      const code = error.code ?? (/^FIREBASE_[A-Z_]+$/.test(error.message) ? error.message : 'UNKNOWN');
      console.error('[ad-report] request failed', { action: recordAction ? action : 'management', code });
      return res.status(503).json({ error: 'REPORT_UNAVAILABLE' });
    }
  };
}

export default createAdReportHandler();
