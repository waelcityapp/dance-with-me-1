import { syncViewState } from './viewState';
import { submissionCopy, editionPatch } from '../../shared/adEdition.js';
import { previewEditionMode } from './adEdition';
import { approvalBooking, ticketOffer, bookingPatch } from '../../shared/approvalBooking.js';
export type BookingChoice = { mode: 'off' | 'name_only' | 'priced'; amount: string; discount?: string; offerDate?: string; offerTime?: string; noteAr?: string; noteEn?: string };
import { submissionAdContent } from '../../shared/adLanguage.js';
import { adLifecycleVersion, hasValidSubmissionEnd, verifiedAdExpiry, dayMs, isAdPurgeLocked, linkedAdSubmission, hasAdPublicationIdentity } from '../../shared/eventExpiry.js';
import { retainReplacedMedia } from '../utils/cloudinary';
import { doc, runTransaction } from 'firebase/firestore';
import { auth, db, sanitizeForFirestore, validateAdMedia } from './firebase';
import { reserveAdReference } from './adChangeRequests';
import type { AdSubmission, DanceEvent } from '../types';

type PublishedAd = Omit<DanceEvent, 'adType'> & { adType?: AdSubmission['adType'] };
type Decision = 'approve' | 'reject';
type ReviewKind = 'new' | 'renewal' | 'media-edit';

const placeholderMedia = 'https://images.unsplash.com/photo-1545224144-b38cd309ef69?auto=format&fit=crop&w=1200&q=80';

export function getAdSubmissionReviewKind(request: AdSubmission): ReviewKind {
  if (request.renewalRequest) return 'renewal';
  if (request.mediaChangeRequest) return 'media-edit';
  const media = request.mediaUrl || request.eventData?.mediaUrl;
  if ((request.eventData?.id || request.eventRef != null) && request.previousMediaUrl && media && media !== request.previousMediaUrl) {
    return 'media-edit';
  }
  return 'new';
}

function mediaEdit(request: AdSubmission, current: PublishedAd, content: ReturnType<typeof submissionAdContent>) {
  const proposed = request.eventData;
  const mediaUrl = request.mediaUrl || proposed?.mediaUrl || current.mediaUrl;
  const mediaType = request.mediaType || proposed?.mediaType || current.mediaType;
  return sanitizeForFirestore({
    ...content,
    priceAr: proposed?.priceAr ?? current.priceAr,
    priceEn: proposed?.priceEn ?? current.priceEn,
    eventDate: proposed?.eventDate ?? current.eventDate,
    eventStartTime: proposed?.eventStartTime ?? current.eventStartTime,
    eventEndDate: proposed?.eventEndDate ?? current.eventEndDate,
    eventEndTime: proposed?.eventEndTime ?? current.eventEndTime,
    location: proposed?.location ? {
      ...current.location,
      nameAr: proposed.location.nameAr ?? current.location?.nameAr,
      nameEn: proposed.location.nameEn ?? current.location?.nameEn,
    } : undefined,
    contact: proposed?.contact ? {
      ...current.contact,
      organizerName: proposed.contact.organizerName ?? current.contact?.organizerName,
      phone: proposed.contact.phone ?? current.contact?.phone,
      whatsapp: proposed.contact.whatsapp ?? current.contact?.whatsapp,
    } : undefined,
    mediaUrl,
    retiredMediaUrls: retainReplacedMedia(current, mediaUrl),
    mediaType,
    thumbnailUrl: mediaType === 'video' && mediaUrl?.includes('cloudinary.com')
      ? mediaUrl.replace(/\.[^./?#]+(?=[?#]|$)/, '.jpg')
      : mediaType === 'image' ? mediaUrl : proposed?.thumbnailUrl,
  });
}

function buildPublishedAd(request: AdSubmission, eventId: string, eventRef: number, position: number, eventDate: string, expiresAt: string, now: string, content: ReturnType<typeof submissionAdContent>): PublishedAd {
  const fields = request.eventData;
  const mediaUrl = (request.mediaUrl || fields?.mediaUrl || placeholderMedia).trim();
  const mediaType = request.mediaType || fields?.mediaType || 'image';
  const thumbnail = request.thumbnailUrl || fields?.thumbnailUrl || mediaUrl;
  const adType = request.adType || fields?.adType || 'standard';
  return {
    id: eventId,
    ...content,
    adSubmissionId: request.id,
    adMediaPolicyVersion: request.adMediaPolicyVersion,
    adExpiresAt: expiresAt,
    adDurationDays: (Date.parse(expiresAt) - Date.parse(now)) / dayMs,
    lifecycleVersion: adLifecycleVersion,
    lifecycleDueAt: new Date(verifiedAdExpiry({
      adExpiresAt: expiresAt, eventDate, eventStartTime: fields?.eventStartTime,
      eventEndDate: fields?.eventEndDate, eventEndTime: fields?.eventEndTime,
    })).toISOString(),
    category: fields?.category || request.category || 'party',
    subcategory: fields?.subcategory || request.subcategory,
    styles: fields?.styles || request.styles || ['Salsa'],
    searchKeywords: fields?.searchKeywords || request.searchKeywords || [],
    mediaType,
    mediaUrl,
    thumbnailUrl: mediaType === 'video' && mediaUrl.includes('cloudinary.com') ? mediaUrl.replace(/\.[^.]+$/, '.jpg') : thumbnail.trim(),
    uploadDate: now,
    createdSource: 'approved_submission',
    eventDate,
    eventStartTime: fields?.eventStartTime || '',
    eventEndDate: fields?.eventEndDate,
    eventEndTime: fields?.eventEndTime,
    priceAr: fields?.priceAr?.trim() || '',
    priceEn: fields?.priceEn?.trim() || '',
    location: fields?.location || {
      nameAr: 'القاهرة، مصر', nameEn: 'Cairo, Egypt', addressAr: 'القاهرة، مصر', addressEn: 'Cairo, Egypt',
      googleMapsUrl: '', lat: 30.0444, lng: 31.2357, governorateAr: 'القاهرة', governorateEn: 'Cairo', areaAr: 'القاهرة', areaEn: 'Cairo',
    },
    contact: fields?.contact || {
      organizerName: request.advertiserName || 'المعلن', phone: request.phone || '', whatsapp: request.phone || '',
    },
    eventRef,
    likesCount: 0,
    viewsCount: 0,
    showViewsCount: false,
    showViewsCountToAdvertiser: false,
    showBookingButton: false,
    isFeatured: request.adType === 'vip' || fields?.adType === 'vip',
    isWeeklyPromo: false,
    position,
    adType,
    creatorId: request.advertiserId || fields?.creatorId,
    creatorName: request.advertiserName || fields?.creatorName,
    isEmpty: false,
    seoIndexable: true,
  };
}

export async function reviewAdSubmission(
  submissionId: string,
  decision: Decision,
  expected: { kind: ReviewKind; submittedAt: string },
  options?: { booking?: BookingChoice; linkedEventId?: string; position?: number; defaultPosition: number },
) {
  if (expected.kind === 'renewal') throw new Error('USE_SERVER_RENEWAL_REVIEW');
  const choice = options?.booking;
  const booking = choice?.mode === 'priced' ? ticketOffer(choice.amount, choice.discount, false, choice) : approvalBooking(choice?.mode);
  if (booking && choice?.mode === 'priced') Object.assign(booking, {
    showBookingButton: true, bookingSubtextAr: choice.noteAr?.trim() || '', bookingSubtextEn: choice.noteEn?.trim() || '',
  });
  if (!booking) throw new Error('INVALID_BOOKING_PRICE');
  const requestRef = doc(db, 'ad_submissions', submissionId);
  const newEventId = `ev-ad-${requestRef.id}`;
  const reserved = decision === 'approve' && expected.kind === 'new' && !options?.linkedEventId
    ? await reserveAdReference(newEventId) : undefined;


  const result = await runTransaction(db, async transaction => {
    const snapshot = await transaction.get(requestRef);
    const timestamp = Date.now();
    const reviewedAt = new Date(timestamp).toISOString();
    if (!snapshot.exists()) throw new Error('AD_SUBMISSION_NOT_FOUND');
    const request = { ...snapshot.data(), id: snapshot.id } as AdSubmission;
    if (request.rejectionPurgeStarted || request.status !== 'pending' || getAdSubmissionReviewKind(request) !== expected.kind || request.submittedAt !== expected.submittedAt) {
      throw new Error('AD_SUBMISSION_ALREADY_REVIEWED');
    }
    if (decision === 'reject') {
      transaction.update(requestRef, { status: 'rejected', userRead: false, reviewedAt });
      return { status: 'rejected' as const };
    }
    if (!options) throw new Error('APPROVAL_OPTIONS_REQUIRED');
    const content = submissionAdContent(request);
    if (expected.kind === 'new' && (hasAdPublicationIdentity(request) || options.linkedEventId)) throw new Error('AD_PUBLICATION_LINK_REVIEW_REQUIRED');
    const assets = [request, ...(request.eventData ? [request.eventData] : [])];
    if (request.adMediaPolicyVersion === 2) await validateAdMedia(request.id, assets);
    else {
      const bound = (url?: string) => url && /\/cityeve-managed\/v[23]\//.test(url) ? url : undefined;
      await validateAdMedia(request.id, assets.map(asset => ({ mediaUrl: bound(asset.mediaUrl), thumbnailUrl: bound(asset.thumbnailUrl),
        receiptImage: 'receiptImage' in asset ? bound(asset.receiptImage) : undefined })));
    }

    const existingId = options.linkedEventId || (expected.kind === 'media-edit' ? request.eventData?.id : undefined);
    const eventId = existingId || newEventId;
    const eventRef = doc(db, 'events', eventId);
    const eventSnapshot = await transaction.get(eventRef);
    const existing = eventSnapshot.data() as PublishedAd | undefined;
    if (existing && (!linkedAdSubmission(existing, eventId, request, request.id) || isAdPurgeLocked(existing))) {
      throw new Error('AD_SUBMISSION_EVENT_MISMATCH');
    }
    if (expected.kind !== 'new' && !existing) throw new Error('LINKED_AD_NOT_FOUND');
    if (existing) {
      if (existing.renewalRequestId) throw new Error('AD_RENEWAL_PENDING');
      const changes = mediaEdit(request, existing, content);
      const event = { ...existing, ...changes, id: eventId };
      Object.assign(changes, bookingPatch(event));
      Object.assign(changes, editionPatch(existing, changes, previewEditionMode));
      Object.assign(event, changes);
      const expiry = verifiedAdExpiry(event);
      if (!Number.isFinite(expiry)) throw new Error('INVALID_AD_EXPIRY');
      transaction.update(eventRef, { ...changes,
        ...(!existing.renewalRequestId && existing.lifecycleVersion === adLifecycleVersion
          ? { lifecycleDueAt: new Date(expiry).toISOString() } : {}),
      });
      transaction.update(requestRef, sanitizeForFirestore({
        status: 'approved', userRead: false, ...content, reviewedAt, eventRef: event.eventRef, eventData: submissionCopy(event),
      }));
      return { status: 'approved' as const, event, request, edited: true };
    }

    if (!hasValidSubmissionEnd(request.eventData, timestamp)) throw new Error('INVALID_AD_END_DATE');
    const days = request.pricing?.days || 30;
    const expiresAt = new Date(timestamp + days * dayMs).toISOString();
    const schedule = request.eventData;
    const eventDate = schedule?.eventDate || '';
    const category = schedule?.category || request.category;
    const expiry = verifiedAdExpiry({ ...schedule, adExpiresAt: expiresAt });
    if (!reserved || (!eventDate && !['services', 'jobs'].includes(category || '')) || !Number.isFinite(expiry) || expiry <= timestamp) {
      throw new Error('INVALID_AD_EXPIRY');
    }
    const position = options.position ?? (request.eventData?.position || options.defaultPosition);
    const event = buildPublishedAd(request, eventId, reserved, position, eventDate, expiresAt, reviewedAt, content);
    Object.assign(event, booking);
    Object.assign(event, bookingPatch(event));
    transaction.set(eventRef, sanitizeForFirestore(event));

    transaction.update(requestRef, sanitizeForFirestore({
      status: 'approved', userRead: false, ...content, reviewedAt, expiresAt, eventRef: event.eventRef, eventData: submissionCopy(event),
    }));
    return { status: 'approved' as const, event, request, edited: false };
  });
  if (result.status === 'approved') void syncViewState(auth.currentUser, 'sync', result.event.id);
  return result;
}
