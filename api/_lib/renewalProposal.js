import { adCategories } from '../../shared/adCategories.js';
import { quoteAd } from '../../shared/adPricing.js';
import { dateMillis, dayMs, hasValidSubmissionEnd, scheduledEventEnd, verifiedAdExpiry } from '../../shared/eventExpiry.js';
import { cairoEventStart } from '../../shared/eventStartTime.js';
import { isOwnedAdMedia, parseCloudinaryAsset } from './lifecycleMedia.js';

const text = (value, length = 180) => typeof value === 'string' ? value.trim().slice(0, length) : '';
const day = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}(?:T00:00:00(?:\.000)?Z)?$/.test(value) ? value.slice(0, 10) : '';
const strings = (values, limit = 15) => Array.isArray(values) ? [...new Set(values.map(value => text(value, 80)).filter(Boolean))].slice(0, limit) : [];
const coordinates = (value, max) => typeof value === 'number' && Math.abs(value) <= max ? value : 0;
const hasExternalLink = /https?:\/\/|www\.|\b[a-z0-9-]+\.(?:com|net|org|io|me|co|eg|sa|ae|app|link)\b/i;
const cairoDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' });
const calendarDay = value => dateMillis(value) > 0 ? cairoDate.format(dateMillis(value)) : '';

export function isExclusiveAd(event) {
  return event?.isWeeklyPromo === true || Number(event?.position) === 1 || event?.adType === 'exclusive';
}

export function scheduleChanged(event, proposed) {
  return calendarDay(event.eventDate) !== calendarDay(proposed.eventDate)
    || (event.eventStartTime || '') !== (proposed.eventStartTime || '')
    || (scheduledEventEnd(event) || 0) !== (scheduledEventEnd(proposed) || 0);
}

export function renewalExpiry(event, next, days, now) {
  const expiresAt = new Date(now + days * dayMs).toISOString();
  const nextExpiry = verifiedAdExpiry({ ...next, adExpiresAt: expiresAt });
  if (!Number.isFinite(nextExpiry) || nextExpiry <= now) throw new Error('INVALID_RENEWAL_SCHEDULE');
  if (scheduleChanged(event, next) && (next.eventDate || scheduledEventEnd(event) <= now)) {
    const start = Date.parse(cairoEventStart(day(next.eventDate), next.eventStartTime || '00:00'));
    if (!(start > now)) throw new Error('INVALID_RENEWAL_SCHEDULE');
  }
  return { expiresAt, nextExpiry };
}

export function validateRenewalProposal(input, event, adId, config, mediaConfig, now) {
  if (!input || typeof input !== 'object') throw new Error('INVALID_RENEWAL_DETAILS');
  const adType = input.adType;
  const mode = input.contentLangMode;
  if (!['free', 'standard', 'vip'].includes(adType) || !['ar', 'en', 'both'].includes(mode)) throw new Error('INVALID_RENEWAL_PLAN');
  const free = adType === 'free';
  const draft = input.eventData || {};
  const mediaType = draft.mediaType;
  const category = adCategories.find(item => item.id === draft.category);
  const subcategory = category?.subcategories.find(item => item.id === draft.subcategory);
  if (!category || !subcategory) throw new Error('INVALID_RENEWAL_CATEGORY');

  const localized = {};
  for (const suffix of ['Ar', 'En']) {
    const selected = mode === 'both' || mode === suffix.toLowerCase();
    const title = selected ? text(draft['title' + suffix], 180) : '';
    const description = selected ? text(draft['description' + suffix], 501) : '';
    if (selected && (!title || !description || description.length > 500 || hasExternalLink.test(title) || hasExternalLink.test(description))) {
      throw new Error('INVALID_RENEWAL_LANGUAGE_CONTENT');
    }
    localized['title' + suffix] = title;
    localized['description' + suffix] = description;
    localized['price' + suffix] = free || !selected ? '' : text(draft['price' + suffix], 80);
  }

  if (!['image', 'video'].includes(mediaType) || (free && mediaType !== 'image')) throw new Error('INVALID_RENEWAL_MEDIA');
  const mediaUrl = text(draft.mediaUrl, 1500);
  const asset = parseCloudinaryAsset(mediaUrl, mediaConfig.cloudName);
  const reused = mediaUrl && mediaUrl === event.mediaUrl && event.mediaType === mediaType;
  if ((!reused || event.adMediaPolicyVersion === 2)
    && (asset.type !== mediaType || !isOwnedAdMedia(asset, 'ad', adId, mediaConfig.secret))) throw new Error('INVALID_RENEWAL_MEDIA');
  const thumbnailUrl = mediaType === 'image' ? mediaUrl : reused ? event.thumbnailUrl || ''
    : mediaUrl.replace(/\.[^./?#]+(?=[?#]|$)/, '.jpg');

  const pricing = quoteAd(config, adType, input.pricing?.days, mediaType);
  if (!pricing) throw new Error('INVALID_RENEWAL_DURATION');
  if (input.pricing?.total !== pricing.total) throw new Error('RENEWAL_PRICE_CHANGED');
  const receiptImage = pricing.total > 0 ? text(input.receiptImage, 1500) : '';
  if (pricing.total > 0) {
    const receipt = parseCloudinaryAsset(receiptImage, mediaConfig.cloudName);
    if (receipt.type !== 'image' || !isOwnedAdMedia(receipt, 'ad-receipt', adId, mediaConfig.secret)) throw new Error('INVALID_RENEWAL_RECEIPT');
  }
  const phone = text(input.phone, 30).replace(/[\s\-()]/g, '');
  if (!/^\+?\d{10,20}$/.test(phone)) throw new Error('INVALID_RENEWAL_PHONE');
  const eventDate = day(draft.eventDate);
  const eventEndDate = day(draft.eventEndDate);
  if ((draft.eventDate && !eventDate) || (draft.eventEndDate && !eventEndDate) || (!eventDate && ['party', 'course', 'trip', 'exhibition'].includes(category.id))) {
    throw new Error('INVALID_RENEWAL_SCHEDULE');
  }
  const eventStartTime = text(draft.eventStartTime, 8);
  const eventEndTime = text(draft.eventEndTime, 8);
  if (eventStartTime && !cairoEventStart(eventDate, eventStartTime)) throw new Error('INVALID_RENEWAL_SCHEDULE');
  const next = {
    ...localized, adType, contentLangMode: mode, category: category.id, subcategory: subcategory.id,
    eventDate: eventDate ? `${eventDate}T00:00:00.000Z` : '', eventEndDate, eventStartTime, eventEndTime, endDate: '',
    styles: !free && subcategory.supportsDanceStyles ? strings(draft.styles) : [],
    searchKeywords: free ? [] : strings(draft.searchKeywords), mediaType, mediaUrl, thumbnailUrl,
    location: {
      ...Object.fromEntries(['nameAr', 'nameEn', 'addressAr', 'addressEn', 'areaAr', 'areaEn', 'governorateAr', 'governorateEn'].map(key => [key, text(draft.location?.[key])])),
      googleMapsUrl: /^https:\/\/(?:maps\.app\.goo\.gl|goo\.gl|maps\.google\.com|(?:www\.)?google\.com)\//i.test(draft.location?.googleMapsUrl || '')
        ? text(draft.location.googleMapsUrl, 500) : '',
      lat: coordinates(draft.location?.lat, 90), lng: coordinates(draft.location?.lng, 180),
    },
    contact: { organizerName: free ? '' : text(draft.contact?.organizerName), phone: free ? '' : text(draft.contact?.phone, 30), whatsapp: free ? '' : text(draft.contact?.whatsapp, 30) },
    showBookingButton: !free && draft.showBookingButton !== false, showViewsCount: draft.showViewsCount !== false,
  };
  if (!hasValidSubmissionEnd(next, now)) throw new Error('INVALID_RENEWAL_SCHEDULE');
  renewalExpiry(event, next, pricing.days, now);
  return { ...localized, adType, contentLangMode: mode, category: category.id, subcategory: subcategory.id,
    mediaType, mediaUrl, thumbnailUrl, styles: next.styles, searchKeywords: next.searchKeywords,
    pricing, phone, receiptImage, invoiceNumber: text(input.invoiceNumber, 80), eventData: next };
}
