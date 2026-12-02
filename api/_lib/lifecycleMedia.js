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
  return { kind: 'cloudinary', type, publicId, key: `${type}:${publicId}` };
}

function ownershipMac(secret, scope, owner, nonce) {
  return createHmac('sha256', secret).update(JSON.stringify([scope, owner, nonce])).digest('hex').slice(0, 32);
}

export function makeOwnedPublicId(scope, owner, secret, nonce = randomUUID()) {
  return `cityeve-managed/${scope}/${nonce}-${ownershipMac(secret, scope, owner, nonce)}`;
}

const adMediaPrefix = 'cityeve-managed/v2/';
const adMediaKey = id => createHash('sha256').update(id).digest('hex').slice(0, 24);
export const isAdBoundMedia = asset => asset?.publicId?.startsWith(adMediaPrefix) === true;

export function makeAdMediaPublicId(scope, adId, secret, nonce = randomUUID()) {
  return `${adMediaPrefix}${scope}/${adMediaKey(adId)}/${nonce}-${ownershipMac(secret, scope, adId, nonce)}`;
}

export function isOwnedAdMedia(asset, scope, adId, secret) {
  if (!adId || !secret || !isAdBoundMedia(asset)) return false;
  const nonce = asset.publicId.match(/\/([a-f0-9-]{36})-[a-f0-9]{32}$/)?.[1];
  return Boolean(nonce && asset.publicId === makeAdMediaPublicId(scope, adId, secret, nonce));
}

export function isOwnedAsset(asset, scope, owner, secret) {
  if (!owner || !secret || asset.kind !== 'cloudinary') return false;
  const parts = asset.publicId.match(/^cityeve-managed\/(ad|ad-receipt|booking-receipt)\/([0-9a-f-]{36})-([0-9a-f]{32})$/);
  return Boolean(parts && parts[1] === scope && ownershipMac(secret, scope, owner, parts[2]) === parts[3]);
}

export function cloudinarySettings() {
  return {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME || process.env.VITE_CLOUDINARY_CLOUD_NAME,
    apiKey: process.env.CLOUDINARY_API_KEY || process.env.VITE_CLOUDINARY_API_KEY,
    secret: process.env.CLOUDINARY_API_SECRET || process.env.VITE_CLOUDINARY_API_SECRET,
  };
}

export async function destroyLifecycleAsset(asset, config = cloudinarySettings()) {
  if (!config.cloudName || !config.apiKey || !config.secret) throw new Error('CLOUDINARY_CONFIG_MISSING');
  cloudinary.config({ cloud_name: config.cloudName, api_key: config.apiKey, api_secret: config.secret, secure: true });
  const result = await cloudinary.uploader.destroy(asset.publicId, { resource_type: asset.type, invalidate: true });
  if (result?.result !== 'ok' && result?.result !== 'not found') throw new Error('MEDIA_DELETE_UNCONFIRMED');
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
