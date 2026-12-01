import { retainReplacedMedia } from '../utils/cloudinary';
import { doc, runTransaction } from 'firebase/firestore';
import { db, sanitizeForFirestore } from './firebase';
import { isEventExpired } from '../utils/dateUtils';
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

function mediaEdit(request: AdSubmission, current: PublishedAd) {
  const proposed = request.eventData;
  const mediaUrl = request.mediaUrl || proposed?.mediaUrl || current.mediaUrl;
  const mediaType = request.mediaType || proposed?.mediaType || current.mediaType;
  return sanitizeForFirestore({
    titleAr: proposed?.titleAr ?? request.titleAr ?? current.titleAr,
    titleEn: proposed?.titleEn ?? request.titleEn ?? current.titleEn,
    descriptionAr: proposed?.descriptionAr ?? request.descriptionAr ?? current.descriptionAr,
    descriptionEn: proposed?.descriptionEn ?? request.descriptionEn ?? current.descriptionEn,
    priceAr: proposed?.priceAr ?? current.priceAr,
    priceEn: proposed?.priceEn ?? current.priceEn,
    eventDate: proposed?.eventDate ?? current.eventDate,
    eventStartTime: proposed?.eventStartTime ?? current.eventStartTime,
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

function buildPublishedAd(request: AdSubmission, eventId: string, eventRef: number, position: number, eventDate: string, expiresAt: string, now: string): PublishedAd {
  const fields = request.eventData;
  const mediaUrl = (request.mediaUrl || fields?.mediaUrl || placeholderMedia).trim();
  const mediaType = request.mediaType || fields?.mediaType || 'image';
  const thumbnail = request.thumbnailUrl || fields?.thumbnailUrl || mediaUrl;
  const adType = request.adType || fields?.adType || 'standard';
  return {
    id: eventId,
    contentLangMode: request.contentLangMode || fields?.contentLangMode,
    archiveSubmissionId: request.id,
    archiveExpiresAt: expiresAt,
    lifecycleDueAt: expiresAt,
    titleAr: fields?.titleAr || request.titleAr || 'إعلان جديد',
    titleEn: fields?.titleEn || request.titleEn || 'New Published Ad',
    descriptionAr: fields?.descriptionAr || request.descriptionAr || 'تفاصيل الإعلان والفعالية',
    descriptionEn: fields?.descriptionEn || request.descriptionEn || 'Ad & Event details',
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
    eventStartTime: fields?.eventDate === eventDate ? fields.eventStartTime || '' : '',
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
    likesCount: 15,
    viewsCount: 1,
    isFeatured: request.adType === 'vip' || fields?.adType === 'vip',
    isWeeklyPromo: position === 1,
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
  options?: { eventRef: number; linkedEventId?: string; position?: number; defaultPosition: number },
) {
  const requestRef = doc(db, 'ad_submissions', submissionId);
  const newEventId = `ev-ad-${requestRef.id}`;
  const timestamp = Date.now();
  const reviewedAt = new Date(timestamp).toISOString();

  return runTransaction(db, async transaction => {
    const snapshot = await transaction.get(requestRef);
    if (!snapshot.exists()) throw new Error('AD_SUBMISSION_NOT_FOUND');
    const request = { ...snapshot.data(), id: snapshot.id } as AdSubmission;
    if (request.status !== 'pending' || getAdSubmissionReviewKind(request) !== expected.kind || request.submittedAt !== expected.submittedAt) {
      throw new Error('AD_SUBMISSION_ALREADY_REVIEWED');
    }
    if (decision === 'reject') {
      transaction.update(requestRef, { status: 'rejected', userRead: false, reviewedAt });
      return { status: 'rejected' as const };
    }
    if (!options) throw new Error('APPROVAL_OPTIONS_REQUIRED');

    const existingId = request.eventData?.id || options.linkedEventId;
    const eventId = existingId || newEventId;
    const eventRef = doc(db, 'events', eventId);
    const eventSnapshot = await transaction.get(eventRef);
    const existing = eventSnapshot.data() as (PublishedAd & { archivePurgeStarted?: boolean }) | undefined;
    const linked = existing?.archiveSubmissionId
      ? existing.archiveSubmissionId === request.id
      : Boolean(existing?.creatorId && existing.creatorId === request.advertiserId
        && existing.eventRef != null && existing.eventRef === request.eventRef);
    if (existing && (!linked || existing.archivePurgeStarted)) throw new Error('AD_SUBMISSION_EVENT_MISMATCH');
    if (expected.kind !== 'new' && !existing) throw new Error('LINKED_AD_NOT_FOUND');
    if (expected.kind === 'renewal' && existing?.isArchived) throw new Error('RENEWAL_WINDOW_CLOSED');

    if (existing && expected.kind !== 'renewal') {
      const changes = mediaEdit(request, existing);
      const event = { ...existing, ...changes, id: eventId };
      transaction.update(eventRef, changes);
      transaction.update(requestRef, sanitizeForFirestore({
        status: 'approved', userRead: false, reviewedAt, eventRef: event.eventRef, eventData: event,
      }));
      return { status: 'approved' as const, event, request, edited: true };
    }

    const days = request.pricing?.days || 30;
    const expiresAt = new Date(timestamp + days * 86400000).toISOString();
    const previousDate = existing?.eventDate || request.eventData?.eventDate;
    const eventDate = previousDate && Number.isFinite(Date.parse(previousDate)) && !isEventExpired(previousDate, timestamp)
      ? previousDate : expiresAt;
    const position = options.position ?? (request.eventData?.position || options.defaultPosition);
    const event = existing ? {
      ...existing,
      id: eventId,
      eventDate,
      eventStartTime: existing.eventDate === eventDate ? existing.eventStartTime || '' : '',
      archiveSubmissionId: request.id,
      archiveExpiresAt: expiresAt,
      lifecycleDueAt: expiresAt,
      archivedAt: undefined,
      isPaused: false,
      isArchived: false,
      isExpiredBy15DaysRule: false,
      seoIndexable: true,
    } : buildPublishedAd(request, eventId, options.eventRef, position, eventDate, expiresAt, reviewedAt);

    if (existing) {
      transaction.update(eventRef, {
        eventDate,
        eventStartTime: event.eventStartTime || '',
        archiveSubmissionId: request.id,
        archiveExpiresAt: expiresAt,
        lifecycleDueAt: expiresAt,
        archivedAt: null,
        status: 'approved',
        isPaused: false,
        isArchived: false,
        isExpiredBy15DaysRule: false,
        seoIndexable: true,
      });
    } else {
      transaction.set(eventRef, sanitizeForFirestore(event));
    }

    transaction.update(requestRef, sanitizeForFirestore({
      status: 'approved', userRead: false, reviewedAt, expiresAt, eventRef: event.eventRef, eventData: event,
    }));
    return { status: 'approved' as const, event, request, edited: false };
  });
}
