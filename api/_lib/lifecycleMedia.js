import { createHash, createHmac, randomUUID } from 'node:crypto';
import { v2 as cloudinary } from 'cloudinary';

const protectedIds = new Set(['fbyjfjq8equle5pl7kwz', 'r5uj8nyeht88n4wqdihq']);
const imageExtensions = /\.(?:jpg|jpeg|png|gif|webp|avif|heic|heif|bmp|ico|svg|tif|tiff)$/i;
const videoExtensions = /\.(?:mp4|webm|mov|m4v|ogv|ogg|avi|mkv|mp3|wav|jpg|jpeg|png|gif|webp|avif)$/i;

export function parseCloudinaryAsset(value, cloudName) {
  if (typeof value !== 'string' || !value.trim()) return { kind: 'none' };
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    return { kind: value.startsWith('data:image/') ? 'inline' : value.includes('cloudinary.com') ? 'invalid' : 'external' };
  }
  if (url.protocol === 'data:') return { kind: /^data:image\//.test(value) ? 'inline' : 'invalid' };
  if (url.hostname !== 'res.cloudinary.com') return { kind: 'external' };
  if (!cloudName || url.protocol !== 'https:' || url.port || url.username || url.password) return { kind: 'invalid' };
  const [, cloud, type, delivery, ...encoded] = url.pathname.split('/');
  if (cloud !== cloudName) return { kind: 'external' };
  if (!['image', 'video'].includes(type) || delivery !== 'upload') return { kind: 'invalid' };
  let parts;
  try {
    parts = encoded.map(decodeURIComponent);
  } catch {
    return { kind: 'invalid' };
  }
  if (parts.some(part => !part || !/^[\w.,:+-]+$/.test(part) || part === '..' || part === '.')) return { kind: 'invalid' };
  const versionIndex = parts.findLastIndex((part, index) => /^v\d+$/.test(part) && parts[index - 1] !== 'cityeve-managed');
  if (versionIndex >= 0) parts = parts.slice(versionIndex + 1);
  // Unversioned transformations cannot be separated reliably from public-ID folders.
  if (versionIndex < 0 && parts.slice(0, -1).some(part => part.includes(',') || /^(?:[a-z]{1,4}_|t_)/.test(part))) {
    return { kind: 'invalid' };
  }
  const publicId = parts.join('/').replace(type === 'image' ? imageExtensions : videoExtensions, '');
  if (!publicId) return { kind: 'invalid' };
  if (protectedIds.has(parts.at(-1)?.replace(imageExtensions, ''))) return { kind: 'protected' };
  return { kind: 'cloudinary', cloudName: cloud, type, publicId, key: `${type}:${publicId}` };
}

const scopes = new Set(['ad', 'ad-receipt', 'booking-receipt']);
const mediaVersion = 'cityeve-managed/v3/';
const ownerKey = id => createHash('sha256').update(id).digest('hex').slice(0, 24);

function makeMediaPublicId(binding, scope, owner, secret, nonce, resourceType) {
  if (!['image', 'video'].includes(resourceType) || !scopes.has(scope) || typeof owner !== 'string' || !owner || typeof secret !== 'string' || secret.length < 32) {
    throw new Error('MEDIA_OWNERSHIP_CONFIG_INVALID');
  }
  const mac = createHmac('sha256', secret).update(JSON.stringify(['v3', binding, scope, resourceType, owner, nonce])).digest('hex').slice(0, 32);
  return `${mediaVersion}${binding}/${scope}/${resourceType}/${ownerKey(owner)}/${nonce}-${mac}`;
}

export function makeOwnedPublicId(scope, owner, ownershipSecret, nonce = randomUUID(), resourceType = 'image') {
  return makeMediaPublicId('owner', scope, owner, ownershipSecret, nonce, resourceType);
}

export function makeAdMediaPublicId(scope, adId, ownershipSecret, nonce = randomUUID(), resourceType = 'image') {
  return makeMediaPublicId('ad', scope, adId, ownershipSecret, nonce, resourceType);
}

export const isAdBoundMedia = asset => asset?.kind === 'cloudinary' &&
  (asset.publicId.startsWith('cityeve-managed/v2/') || asset.publicId.startsWith(`${mediaVersion}ad/`));

// The server-controlled list must come from independently verified historical evidence.
// An old Cloudinary HMAC, an incoming URL, or an editable document cannot add an entry.
function trustedLegacyBinding(asset, scope, owner, config) {
  return Array.isArray(config?.legacyBindings) && config.legacyBindings.some(entry =>
    entry.cloudName === asset.cloudName && entry.type === asset.type && entry.publicId === asset.publicId
    && entry.scope === scope && entry.ownerId === owner);
}

function ownsMedia(asset, binding, scope, owner, config) {
  if (asset?.kind !== 'cloudinary' || !scopes.has(scope) || !owner || asset.cloudName !== config?.cloudName) return false;
  if (!asset.publicId.startsWith(mediaVersion)) return trustedLegacyBinding(asset, scope, owner, config);
  const secret = config.ownershipSecret;
  if (typeof secret !== 'string' || secret.length < 32 || secret === config.secret) return false;
  const nonce = asset.publicId.match(/\/([a-f0-9-]{36})-[a-f0-9]{32}$/)?.[1];
  return Boolean(nonce && asset.publicId === makeMediaPublicId(binding, scope, owner, secret, nonce, asset.type));
}

export function isOwnedAdMedia(asset, scope, adId, config) {
  return ownsMedia(asset, 'ad', scope, adId, config);
}

export function isOwnedAsset(asset, scope, owner, config) {
  return ownsMedia(asset, 'owner', scope, owner, config);
}

let cachedLegacyJson;
let cachedLegacyBindings;
function legacyBindingsFromEnvironment() {
  const raw = process.env.MEDIA_OWNERSHIP_LEGACY_BINDINGS || '[]';
  if (raw === cachedLegacyJson) return cachedLegacyBindings;
  let entries;
  try { entries = JSON.parse(raw); } catch { throw new Error('MEDIA_LEGACY_BINDINGS_INVALID'); }
  if (!Array.isArray(entries) || entries.some(entry => !entry || !scopes.has(entry.scope)
    || !['image', 'video'].includes(entry.type)
    || ['cloudName', 'publicId', 'ownerId'].some(key => typeof entry[key] !== 'string' || !entry[key].trim())
    || entry.publicId.startsWith(mediaVersion))) throw new Error('MEDIA_LEGACY_BINDINGS_INVALID');
  cachedLegacyJson = raw;
  cachedLegacyBindings = entries;
  return entries;
}

export function cloudinarySettings() {
  const config = {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME || process.env.VITE_CLOUDINARY_CLOUD_NAME,
    apiKey: process.env.CLOUDINARY_API_KEY || process.env.VITE_CLOUDINARY_API_KEY,
    secret: process.env.CLOUDINARY_API_SECRET || process.env.VITE_CLOUDINARY_API_SECRET,
    ownershipSecret: process.env.MEDIA_OWNERSHIP_SECRET,
    get legacyBindings() { return legacyBindingsFromEnvironment(); },
  };
  if (config.ownershipSecret && (config.ownershipSecret.length < 32 || config.ownershipSecret === config.secret)) {
    throw new Error('MEDIA_OWNERSHIP_CONFIG_INVALID');
  }
  return config;
}

export async function destroyLifecycleAsset(asset, config = cloudinarySettings()) {
  if (!config.cloudName || !config.apiKey || !config.secret) throw new Error('CLOUDINARY_CONFIG_MISSING');
  cloudinary.config({ cloud_name: config.cloudName, api_key: config.apiKey, api_secret: config.secret, secure: true });
  const result = await cloudinary.uploader.destroy(asset.publicId, { resource_type: asset.type, invalidate: true });
  if (result?.result !== 'ok' && result?.result !== 'not found') throw new Error('MEDIA_DELETE_UNCONFIRMED');
  return result;
}

const mediaKeys = ['mediaUrl', 'thumbnailUrl', 'previousMediaUrl', 'retiredMediaUrls', 'receiptUrl', 'receiptImage', 'retiredReceiptUrls'];
const references = {
  events: mediaKeys,
  ad_submissions: [...mediaKeys, 'eventData'],
  bookings: ['receiptImage', 'receiptUrl'],
  ad_change_requests: ['proposedData'],
  users: ['avatar', 'avatarUrl', 'photoURL'],
  marketer_rules: ['eventSnapshot'],
  app_assets: [],
};

function visitUrls(value, visit) {
  if (typeof value === 'string') {
    if (value.includes('res.cloudinary.com/')) visit(value);
  } else if (Array.isArray(value)) {
    value.forEach(item => visitUrls(item, visit));
  } else if (value && Object.getPrototypeOf(value) === Object.prototype) {
    Object.values(value).forEach(item => visitUrls(item, visit));
  }
}

// Compare canonical identities, so a transform, extension, or version cannot hide a shared reference.
// Only one projected pass is used per cleanup run that has Cloudinary assets to check.
export function assetReferencePaths(index, asset) {
  const leaf = asset.publicId.split('/').at(-1);
  return new Set([...(index.get(asset.key) || []), ...(index.get(`ambiguous:${leaf}`) || [])]);
}

export async function loadAssetReferences(db, cloudName) {
  const sources = new Map();
  for (const [name, fields] of Object.entries(references)) {
    const collection = db.collection(name);
    const query = fields.length ? collection.select(...fields) : collection;
    for await (const document of query.stream()) {
      visitUrls(document.data(), url => {
        const asset = parseCloudinaryAsset(url, cloudName);
        const leaf = url.split(/[?#]/, 1)[0].split('/').at(-1)?.replace(/\.[a-z0-9]{2,5}$/i, '');
        const key = asset.kind === 'cloudinary' ? asset.key
          : asset.kind === 'invalid' && leaf ? `ambiguous:${leaf}` : null;
        if (!key) return;
        if (!sources.has(key)) sources.set(key, new Set());
        sources.get(key).add(document.ref.path);
      });
    }
  }
  return sources;
}
