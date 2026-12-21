import { v2 as cloudinary } from 'cloudinary';
import { parseCloudinaryAsset, isOwnedAdMedia, isOwnedAsset } from './lifecycleMedia.js';
import { linkedAdSubmission } from '../../shared/eventExpiry.js';

const mediaFields = ['mediaUrl', 'thumbnailUrl', 'previousMediaUrl', 'retiredMediaUrls', 'receiptImage', 'receiptUrl', 'retiredReceiptUrls'];
const sources = {
  events: [...mediaFields, 'creatorId', 'adSubmissionId', 'archiveSubmissionId', 'eventRef', 'isEmpty', 'titleAr', 'titleEn', 'uploadDate'],
  ad_submissions: [...mediaFields, 'advertiserId', 'eventData', 'eventRef', 'status', 'submittedAt', 'titleAr', 'titleEn'],
  ad_change_requests: ['proposedData', 'targetId', 'advertiserId', 'eventId', 'submittedAt'],
  bookings: ['receiptImage', 'receiptUrl', 'userId', 'eventId', 'submittedAt'],
};
const limit = 200;
const metadataLimit = 40;

export function canAuditMediaOwnership(actor, owner, environment) {
  return ['preview', 'production'].includes(environment)
    && typeof owner === 'string' && owner.trim().length > 0
    && actor?.email_verified === true
    && typeof actor.email === 'string'
    && actor.email.toLowerCase() === owner.trim().toLowerCase();
}
const timestamp = value => {
  const ms = typeof value?.toMillis === 'function' ? value.toMillis() : typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
};
const safeId = value => typeof value === 'string' && value.length > 0 && value.length <= 1500 && !/[\\/\u0000-\u001f]/.test(value) && value !== '.' && value !== '..';
const ownershipKey = binding => JSON.stringify([binding.scope, binding.ownerId]);
const resourceInfo = url => {
  try {
    const match = new URL(url).pathname.match(/\/v(\d{10})\//);
    return match ? new Date(Number(match[1]) * 1000).toISOString() : null;
  } catch { return null; }
};

export function collectMediaAudit(records, config) {
  const groups = new Map(), unresolved = [], submissions = new Map(records.ad_submissions.map(doc => [doc.id, doc.data()]));
  const eventLinks = new Map();
  const claimed = new Map();
  for (const doc of records.events) {
    const event = doc.data();
    if (event.isEmpty) continue;
    const id = event.adSubmissionId || event.archiveSubmissionId;
    if (!safeId(id)) continue;
    const list = claimed.get(id) || [];
    list.push(doc.id); claimed.set(id, list);
    const sub = submissions.get(id);
    if (sub && event.creatorId && event.creatorId === sub.advertiserId &&
        (!event.adSubmissionId || !event.archiveSubmissionId || event.adSubmissionId === event.archiveSubmissionId) &&
        linkedAdSubmission(event, doc.id, sub, id)) eventLinks.set(doc.id, id);
  }
  for (const [eventId, id] of eventLinks) if (claimed.get(id).length !== 1) eventLinks.delete(eventId);
  function visit(record, path, ownerId, scopePrefix, context, fields = mediaFields) {
    if (!record) return;
    for (const field of fields) {
      const values = Array.isArray(record[field]) ? record[field] : [record[field]];
      for (const url of values) {
        if (typeof url !== 'string' || !url) continue;
        const scope = scopePrefix === 'booking-receipt' ? scopePrefix : /receipt/i.test(field) ? 'ad-receipt' : 'ad';
        const asset = parseCloudinaryAsset(url, config.cloudName);
        const reference = { path, field, ...context, ownerId: safeId(ownerId) ? ownerId : null, scope };
        if (asset.kind !== 'cloudinary') {
          unresolved.push({ ...reference, kind: asset.kind }); continue;
        }
        let item = groups.get(asset.key);
        if (!item) {
          item = { cloudName: asset.cloudName, type: asset.type, publicId: asset.publicId, references: [], urlVersions: [], bindings: new Map() };
          groups.set(asset.key, item);
        }
        item.references.push(reference);
        const version = resourceInfo(url);
        if (version && !item.urlVersions.includes(version)) item.urlVersions.push(version);
        if (reference.ownerId) {
          const binding = { cloudName: asset.cloudName, type: asset.type, publicId: asset.publicId, scope, ownerId };
          item.bindings.set(ownershipKey(binding), binding);
        }
      }
    }
  }
  for (const doc of records.events) {
    const data = doc.data();
    visit(data, 'events/' + doc.id, eventLinks.get(doc.id), 'ad', { adReference: data.eventRef ?? null, title: data.titleAr || data.titleEn || null, recordedAt: timestamp(data.uploadDate) });
  }
  for (const doc of records.ad_submissions) {
    const data = doc.data();
    const owner = safeId(data.advertiserId) && (claimed.get(doc.id) || []).length <= 1 ? doc.id : null;
    const context = { adReference: data.eventRef ?? data.eventData?.eventRef ?? null, title: data.titleAr || data.titleEn || data.eventData?.titleAr || null, recordedAt: timestamp(data.submittedAt) };
    visit(data, 'ad_submissions/' + doc.id, owner, 'ad', context);
    visit(data.eventData, 'ad_submissions/' + doc.id + '/eventData', owner, 'ad', context);
  }
  for (const doc of records.ad_change_requests) {
    const data = doc.data();
    const target = submissions.get(data.targetId);
    const owner = target && safeId(data.advertiserId) && data.advertiserId === target.advertiserId && (!data.eventId || eventLinks.get(data.eventId) === data.targetId) ? data.targetId : null;
    const context = { adReference: target?.eventRef ?? null, recordedAt: timestamp(data.submittedAt) };
    visit(data.proposedData, 'ad_change_requests/' + doc.id + '/proposedData', owner, 'ad', context);
    visit(data.proposedData?.eventData, 'ad_change_requests/' + doc.id + '/proposedData/eventData', owner, 'ad', context);
  }
  for (const doc of records.bookings) {
    const data = doc.data();
    visit(data, 'bookings/' + doc.id, data.userId, 'booking-receipt', { eventId: data.eventId ?? null, recordedAt: timestamp(data.submittedAt) }, ['receiptImage', 'receiptUrl']);
  }
  const items = [...groups.values()].map(item => {
    const bindings = [...item.bindings.values()];
    const asset = { kind: 'cloudinary', cloudName: item.cloudName, type: item.type, publicId: item.publicId };
    const conflict = bindings.length !== 1 || item.references.some(ref => !ref.ownerId);
    const candidate = conflict ? null : bindings[0];
    const approved = candidate && (candidate.scope === 'booking-receipt' ? isOwnedAsset(asset, candidate.scope, candidate.ownerId, config) : isOwnedAdMedia(asset, candidate.scope, candidate.ownerId, config));
    const { bindings: ignored, ...rest } = item;
    return { ...rest, candidate, status: conflict ? 'LINK_REVIEW_REQUIRED' : approved ? 'ALREADY_VERIFIED' : 'EVIDENCE_REQUIRED' };
  });
  return { items, unresolved };
}

export async function inspectMediaAudit(db, config, getResource) {
  if (!config.cloudName) throw new Error('CLOUDINARY_CLOUD_NAME_MISSING');
  const records = await db.runTransaction(async tx => {
    const entries = await Promise.all(Object.entries(sources).map(async ([name, fields]) => {
      const result = await tx.get(db.collection(name).select(...fields).limit(limit + 1));
      return [name, result.docs];
    }));
    return Object.fromEntries(entries);
  }, { readOnly: true });
  const truncated = Object.entries(records).filter(([, docs]) => docs.length > limit).map(([name]) => name);
  const counts = Object.fromEntries(Object.entries(records).map(([name, docs]) => [name, Math.min(docs.length, limit)]));
  for (const name of truncated) records[name] = records[name].slice(0, limit);
  const { items, unresolved } = collectMediaAudit(records, config);
  const configured = Boolean(config.apiKey && config.secret);
  if (configured && !getResource) {
    cloudinary.config({ cloud_name: config.cloudName, api_key: config.apiKey, api_secret: config.secret, secure: true, timeout: 5000 });
    getResource = item => cloudinary.api.resource(item.publicId, { resource_type: item.type, type: 'upload', timeout: 5000 });
  }
  for (let i = 0; i < Math.min(items.length, metadataLimit); i += 4) {
    if (!getResource) break;
    await Promise.all(items.slice(i, i + 4).map(async item => {
      try {
        const value = await getResource(item);
        if (value.public_id !== item.publicId || value.resource_type !== item.type) throw new Error('RESOURCE_MISMATCH');
        item.provider = { status: 'FOUND', createdAt: value.created_at ?? null, version: value.version ?? null, assetId: value.asset_id ?? null, bytes: value.bytes ?? null };
      } catch (error) { item.provider = { status: Number(error?.http_code) === 404 ? 'NOT_FOUND' : 'LOOKUP_FAILED' }; }
    }));
  }
  for (const item of items) if (!item.provider) item.provider = { status: getResource ? 'LOOKUP_LIMIT' : 'CREDENTIALS_UNAVAILABLE' };
  return { readOnly: true, complete: truncated.length === 0, counts, truncated, assetCount: items.length,
    providerStatus: getResource ? 'LOOKUP_ATTEMPTED' : 'CREDENTIALS_UNAVAILABLE',
    notice: 'Candidate links and timestamps are evidence for review only. Only verified V3 media can establish ownership. This report is read-only.',
    items, unresolved, scannedAt: new Date().toISOString() };
}
