import { createHash } from 'node:crypto';
import { adReportRegion, adReportRegionLabels } from '../../../shared/adReportRegions.js';
import { isEventExpired } from '../../../shared/eventExpiry.js';
import {
  adReportActions, adReportSources, campaignIdentity, campaignLimits, campaignReportSource,
  isCampaignId, normalizeCampaign, shareSources,
} from '../../../shared/adReporting.js';
import { admin, getAdminDb, verifyRequestUser } from '../firebaseAdmin.js';
import { hasAdReportAccess } from '../adReportAccess.js';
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

const validEventId = id => typeof id === 'string' && id.length > 0 && id.length <= 150 &&
  id !== '.' && id !== '..' && !/^__.*__$/.test(id) && !/[\\/\u0000-\u001f]/.test(id);

function isActive(event, now) {
  return event && !event.isPaused && !event.isEmpty && !event.isArchived &&
    !event.isExpiredBy15DaysRule && !isEventExpired(event.eventDate, now);
}

function isPreviewRequest(headers) {
  return /bot\b|crawler|preview|facebookexternalhit|facebot|^WhatsApp[\/ ]|headlesschrome|phantomjs|^(curl|wget|python-requests)\//i.test(headers['user-agent'] ?? '') ||
    /prefetch|prerender/i.test(`${headers.purpose ?? ''} ${headers['sec-purpose'] ?? ''}`);
}

function isSameOriginReport(headers) {
  if (headers['sec-fetch-site'] !== 'same-origin') return false;
  const mode = headers['sec-fetch-mode'];
  if (mode && mode !== 'cors' && mode !== 'same-origin') return false;
  if (headers['sec-fetch-dest'] && headers['sec-fetch-dest'] !== 'empty') return false;
  if (!headers.origin) return true;
  try {
    const origin = new URL(headers.origin);
    return origin.origin === headers.origin && ['https:', 'http:'].includes(origin.protocol) &&
      origin.host === headers.host;
  } catch {
    return false;
  }
}

function isReplayedReport(cache, requestId, now) {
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
  const campaigns = Object.entries(catalog.data()?.campaigns ?? {})
    .filter(([id]) => isCampaignId(id)).map(([id, campaign]) => ({ ...campaign, id }))
    .sort((left, right) => right.createdAt - left.createdAt);
  const totals = {};
  const regions = {};
  const campaignCounts = {};
  const shareCounts = {};
  for (const daily of snapshot.docs) {
    const counts = daily.data();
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
  return { totals, regions, campaigns, campaignCounts, shareCounts };
}

async function createCampaign(db, report, eventId, input, now) {
  const campaign = normalizeCampaign(input);
  if (!campaign) return { status: 400 };
  const id = createHash('sha256').update(JSON.stringify([eventId, campaignIdentity(campaign)]))
    .digest('hex').slice(0, 32);
  return db.runTransaction(async transaction => {
    const campaigns = (await transaction.get(report)).data()?.campaigns ?? {};
    if (Object.hasOwn(campaigns, id)) return { status: 200, campaign: { ...campaigns[id], id } };
    if (Object.keys(campaigns).length >= campaignLimits.count) return { status: 409 };
    const event = (await transaction.get(db.collection('events').doc(eventId))).data();
    if (!isPublicEvent(event) || !isActive(event, now)) return { status: 404 };
    const entry = { ...campaign, createdAt: now.getTime() };
    transaction.set(report, { campaigns: { [id]: entry } }, { merge: true });
    return { status: 201, campaign: { ...entry, id } };
  });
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

    try {
      const now = clock();
      const day = cairoDay(now);
      if (action === 'summary' || action === 'create_campaign') {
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
        const result = await createCampaign(db, report, eventId, campaign, now);
        return result.campaign ? res.status(result.status).json(result.campaign) : res.status(result.status).end();
      }

      if (!adReportActions.includes(action) || !genericSources.includes(source) ||
        (share !== undefined && (!shareSources.includes(share) || campaignId !== undefined))) {
        return res.status(400).end();
      }
      if (campaignId !== undefined && !isCampaignId(campaignId)) return res.status(422).end();
      if (!isSameOriginReport(req.headers)) return res.status(403).end();
      if (isPreviewRequest(req.headers) || !canWrite()) return res.status(204).end();
      // Older open tabs can still submit without the new single-request ID.
      if (requestId !== undefined) {
        if (typeof requestId !== 'string' || requestId.length !== 36 || !reportRequestId.test(requestId)) return res.status(400).end();
        if (isReplayedReport(reportRequests, requestId, now.getTime())) return res.status(409).end();
      }
      const db = getDb();
      const report = db.collection('ad_reports').doc(eventId);
      const event = (await db.collection('events').doc(eventId).get()).data();
      if (!isActive(event, now)) return res.status(404).end();

      let reportSource = source;
      if (campaignId !== undefined) {
        const campaigns = (await report.get()).data()?.campaigns ?? {};
        if (!Object.hasOwn(campaigns, campaignId)) return res.status(422).end();
        reportSource = campaignReportSource(campaigns[campaignId]);
      } else if (share !== undefined) {
        reportSource = 'user_share';
      }

      const count = admin.firestore.FieldValue.increment(1);
      const update = { [`${reportSource}_${action}`]: count };
      if (action === 'visit') update.regions = { [reportSource]: { [adReportRegion(req.headers)]: count } };
      if (campaignId !== undefined) update.campaignCounts = { [campaignId]: { [action]: count } };
      if (share !== undefined) update.shareCounts = { [share]: { [action]: count } };
      await report.collection('days').doc(day).set(update, { merge: true });
      return res.status(204).end();
    } catch (error) {
      console.error('Ad report request failed:', error.message);
      return res.status(503).end();
    }
  };
}

export default createAdReportHandler();
