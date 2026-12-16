import { resolveEventLanguage } from './adLanguage.js';

// Unversioned ads retain their original keys up to the first edit or expiry.
export const editionKey = (id, edition) => edition ? id + '~' + edition : id;
export const validEdition = value => typeof value === 'string' && /^[a-f0-9]{32}$/.test(value);

const fields = [
  'contentLangMode', 'titleAr', 'titleEn', 'descriptionAr', 'descriptionEn',
  'category', 'subcategory', 'styles', 'mediaType', 'mediaUrl', 'thumbnailUrl',
  'eventDate', 'eventStartTime', 'eventEndDate', 'eventEndTime', 'endDate',
  'priceAr', 'priceEn', 'adminBookingPrice', 'bookingOriginalPrice', 'showBookingButton',
  'bookingSubtextAr', 'bookingSubtextEn', 'offerDate', 'offerTime', 'location', 'contact',
];

function normalize(value) {
  if (Array.isArray(value)) return value.map(normalize).sort();
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().filter(k => normalize(value[k]) !== '').map(k => [k, normalize(value[k])]));
  }
  return typeof value === 'string' ? value.trim() : value ?? '';
}

function visibleContent(ad) {
  return JSON.stringify(fields.map(field => {
    const value = ad[field];
    if (field === 'contentLangMode') return resolveEventLanguage(ad).mode;
    if (field === 'eventDate') return String(value || '').replace(/T00:00:00(?:\.000)?Z$/, '');
    if (field === 'thumbnailUrl' && ad.mediaType === 'image') return ad.mediaUrl;
    if (field === 'styles') return normalize(value || []);
    if (field === 'location' || field === 'contact') return normalize(value || {});
    if (field === 'showBookingButton') return value === true;
    if (field === 'bookingOriginalPrice') return Number(value || 0);
    return normalize(value);
  }));
}

export function changesEdition(ad, patch) {
  const next = { ...ad, ...patch };
  for (const key of ['location', 'contact']) {
    if (patch[key]) next[key] = { ...ad[key], ...patch[key] };
  }
  return visibleContent(ad) !== visibleContent(next);
}

// Rotate atomically with the publication. Physical removal is retryable and
// operates only on retired keys, never on the current edition.
export function editionPatch(ad, patch, preview, force = false) {
  if (!force && !changesEdition(ad, patch)) return {};
  const edition = crypto.randomUUID().replaceAll('-', '');
  const old = preview ? ad.previewEdition : ad.edition;
  const queue = preview ? 'previewRetiredEditions' : 'retiredEditions';
  const retired = [...new Set([...(ad[queue] || []), old || ''])];
  return preview
    ? { previewEdition: edition, previewLikesCount: 0, previewRetiredEditions: retired, previewCleanupPending: true }
    : { edition, editionExpired: false, likesCount: 0, viewsCount: 0, retiredEditions: retired, editionCleanupPending: true };
}

// Keep cleanup jobs out of the advertiser's editable copy.
export function submissionCopy(event) {
  const { retiredEditions, previewRetiredEditions, editionCleanupPending, previewCleanupPending, ...copy } = event;
  return copy;
}
