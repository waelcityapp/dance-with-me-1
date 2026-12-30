import { doc, runTransaction } from 'firebase/firestore';
import { db as deadlineDb } from '../../lib/firebase';
import { isAdPurgeLocked, linkedAdSubmission } from '../../../shared/eventExpiry.js';

import { changesEdition } from '../../../shared/adEdition.js';
import { editionWarning } from '../../lib/adEdition';
import { OfferFields, offerWarning, offerFromEvent } from '../BookingOffer';
import { ticketOffer, offerIssue } from '../../../shared/approvalBooking.js';
import { useAdTranslation } from '../events/useAdTranslation';
import { adContentChanged, normalizeAdContent, resolveEventLanguage } from '../../../shared/adLanguage.js';
import { AdLanguageSelect } from '../events/AdLanguageSelect';
import type { AdContentLanguage } from '../../types';
import { EventEndFields, EventStartTimeField } from '../events/EventStartTimeField';
import React, { useState, useRef, useEffect } from 'react';
import { 
  X, Image as ImageIcon, Video,
  MapPin, FileText, CheckCircle2, UploadCloud, AlertCircle,
  Languages, Loader2, Eye
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { DanceCategory, DanceEvent, DanceStyle, ALL_DANCE_STYLES, getStyleLabel } from '../../types';
import { compressImage, uploadLifecycleMedia, retainReplacedMedia } from '../../utils/cloudinary';
import { AdSubmission } from '../../types';

interface AdminEditEventPageProps {
  onComplete: () => void;
  onCancel: () => void;
}

export const AdminEditEventPage: React.FC<AdminEditEventPageProps> = ({ onComplete, onCancel }) => {
  const { lang, triggerConfirm, updateEvent, editingEvent, events } = useApp();
  
  const currentDisplayIndex = editingEvent ? events.findIndex(e => e.id === editingEvent.id) + 1 : 0;
  const initialPosition = editingEvent?.position && editingEvent.position > 0 
    ? editingEvent.position 
    : currentDisplayIndex;

  const [contentLangMode, setContentLangMode] = useState<AdContentLanguage | null>(() => editingEvent ? resolveEventLanguage(editingEvent).mode : null);
  const [titleAr, setTitleAr] = useState(editingEvent?.titleAr || '');
  const [titleEn, setTitleEn] = useState(editingEvent?.titleEn || '');
  const [descAr, setDescAr] = useState(editingEvent?.descriptionAr || '');
  const [descEn, setDescEn] = useState(editingEvent?.descriptionEn || '');
  const { isTranslating, handleTranslate } = useAdTranslation({ titleAr, titleEn, descAr, descEn }, contentLangMode === 'both');

  const [category, setCategory] = useState<DanceCategory>(editingEvent?.category || 'party');
  const [mediaType, setMediaType] = useState<'video' | 'image'>(editingEvent?.mediaType || 'image');
  const [mediaUrl, setMediaUrl] = useState(editingEvent?.mediaUrl || '');
  const [eventEndDate, setEventEndDate] = useState(editingEvent?.eventEndDate ?? '');
  const [eventEndTime, setEventEndTime] = useState(editingEvent?.eventEndTime ?? '');
  const [eventStartTime, setEventStartTime] = useState(editingEvent?.eventStartTime ?? '');
  const [eventDate, setEventDate] = useState(() => {
    if (editingEvent?.eventDate) {
      try {
        return new Date(editingEvent.eventDate).toISOString().split('T')[0];
      } catch (e) {
        return '';
      }
    }
    return '';
  });
  const [priceAr, setPriceAr] = useState(editingEvent?.priceAr || '');
  const [priceEn, setPriceEn] = useState(editingEvent?.priceEn || '');
  
  const [organizerName, setOrganizerName] = useState(
    editingEvent?.contact?.organizerName || (editingEvent as any)?.organizerName || ''
  );
  const [phone, setPhone] = useState(editingEvent?.contact?.phone || '');
  const [whatsapp, setWhatsapp] = useState(editingEvent?.contact?.whatsapp || '');
  const [locationNameAr, setLocationNameAr] = useState(editingEvent?.location?.nameAr || '');
  const [locationNameEn, setLocationNameEn] = useState(editingEvent?.location?.nameEn || '');
  const [addressAr, setAddressAr] = useState(editingEvent?.location?.addressAr || '');
  const [addressEn, setAddressEn] = useState(editingEvent?.location?.addressEn || '');
  const [governorateAr, setGovernorateAr] = useState(editingEvent?.location?.governorateAr || '');
  const [governorateEn, setGovernorateEn] = useState(editingEvent?.location?.governorateEn || '');
  const [areaAr, setAreaAr] = useState(editingEvent?.location?.areaAr || '');
  const [areaEn, setAreaEn] = useState(editingEvent?.location?.areaEn || '');
  const [googleMapsUrl, setGoogleMapsUrl] = useState(editingEvent?.location?.googleMapsUrl || '');
  const [selectedStyles, setSelectedStyles] = useState<DanceStyle[]>(editingEvent?.styles || []);
  const [position, setPosition] = useState<number | ''>(initialPosition);
  const [adNumber, setAdNumber] = useState<string>(editingEvent?.adNumber || '');
  const [adType, setAdType] = useState<NonNullable<DanceEvent['adType']>>(editingEvent?.adType || 'standard');
  const [isFeatured, setIsFeatured] = useState<boolean>(editingEvent?.isFeatured || false);
  const [offer, setOffer] = useState(() => offerFromEvent(editingEvent));
  const [showBookingButton, setShowBookingButton] = useState<boolean>(editingEvent?.showBookingButton === true);
  const prices = ticketOffer(offer.amount, offer.discount, true, offer);
  const numericBooking = showBookingButton && Number(prices?.adminBookingPrice) > 0;
  const schedule = { eventDate, eventEndDate, eventEndTime };
  const [showViewsCount, setShowViewsCount] = useState<boolean>(editingEvent?.showViewsCountToAdvertiser === true);
  const [bookingSubtextAr, setBookingSubtextAr] = useState<string>(editingEvent?.bookingSubtextAr || '');
  const [bookingSubtextEn, setBookingSubtextEn] = useState<string>(editingEvent?.bookingSubtextEn || '');

  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // App keys this form by event ID. A parent render must never reset a draft.
  useEffect(() => {
    if (!editingEvent) onCancel();
  }, [editingEvent, onCancel]);

  const handleStyleToggle = (style: DanceStyle) => {
    setSelectedStyles(prev => 
      prev.includes(style) ? prev.filter(s => s !== style) : [...prev, style]
    );
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Security check: Validate file type and extension to prevent malicious uploads
    const validImageTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    const validVideoTypes = ['video/mp4', 'video/webm', 'video/quicktime'];
    const ext = file.name.split('.').pop()?.toLowerCase();
    const validImageExts = ['jpg', 'jpeg', 'png', 'webp', 'gif'];
    const validVideoExts = ['mp4', 'webm', 'mov'];
    
    const isValidImage = validImageTypes.includes(file.type) && validImageExts.includes(ext || '');
    const isValidVideo = validVideoTypes.includes(file.type) && validVideoExts.includes(ext || '');

    if (!isValidImage && !isValidVideo) {
      alert(lang === 'ar' ? '⚠️ تحذير أمني: نوع الملف غير مدعوم أو قد يكون خبيثاً. يرجى رفع صورة أو فيديو بصيغة صحيحة.' : '⚠️ Security Warning: Unsupported or potentially malicious file type. Please upload a valid image or video.');
      e.target.value = '';
      return;
    }

    // Check file size (e.g. limit to 50MB)
    if (file.size > 50 * 1024 * 1024) {
      alert(lang === 'ar' ? '⚠️ حجم الملف كبير جداً (أكثر من 50 ميجابايت).' : '⚠️ File is too large (over 50MB).');
      e.target.value = '';
      return;
    }

    const isVideo = file.type.startsWith('video/');
    if (mediaType === 'image' && isVideo) {
      alert(lang === 'ar' ? 'الرجاء اختيار صورة.' : 'Please select an image.');
      return;
    }
    if (mediaType === 'video' && !isVideo) {
      alert(lang === 'ar' ? 'الرجاء اختيار فيديو.' : 'Please select a video.');
      return;
    }

    setIsUploading(true);
    setUploadProgress(10);
    
    try {
      let fileToUpload = file;
      if (mediaType === 'image') {
        setUploadProgress(30);
        fileToUpload = await compressImage(file);
      }
      
      setUploadProgress(60);
      const url = await uploadLifecycleMedia(fileToUpload, 'ad', editingEvent?.adSubmissionId || editingEvent?.archiveSubmissionId || editingEvent?.id);
      
      if (url) {
        setMediaUrl(url);
        setUploadProgress(100);
      } else {
        alert(lang === 'ar' ? 'فشل الرفع، يرجى المحاولة مرة أخرى.' : 'Upload failed, please try again.');
      }
    } catch (err) {
      console.error(err);
      alert(lang === 'ar' ? 'حدث خطأ أثناء الرفع.' : 'An error occurred during upload.');
    } finally {
      setTimeout(() => {
        setIsUploading(false);
        setUploadProgress(0);
      }, 500);
    }
  };

  const deadlineId = 'ev-ad-sub-20b324db-031d-4087-a780-b29b896dee67';
  const oldAr = 'آخر موعد للحجز الأربعاء 30 ديسمبر 2026 أو عند اكتمال العدد.';
  const oldEn = 'Reservation deadline: Wednesday, December 30, 2026, or until fully booked.';
  const canExtend = editingEvent?.id === deadlineId && String(editingEvent.eventRef) === '3892'
    && editingEvent.descriptionAr?.includes(oldAr) && editingEvent.descriptionEn?.includes(oldEn);
  const extendDeadline = async () => {
    if (!editingEvent || !canExtend || isSubmitting || isUploading) return;
    setIsSubmitting(true);
    try {
      await runTransaction(deadlineDb, async tx => {
        const ref = doc(deadlineDb, 'events', deadlineId);
        const ad = (await tx.get(ref)).data();
        if (!ad || String(ad.eventRef) !== '3892' || !ad.adSubmissionId || ad.renewalRequestId
          || ad.isArchived || isAdPurgeLocked(ad) || ad.descriptionAr !== editingEvent.descriptionAr
          || ad.descriptionEn !== editingEvent.descriptionEn) throw new Error('AD_CHANGED');
        const subRef = doc(deadlineDb, 'ad_submissions', ad.adSubmissionId);
        const sub = (await tx.get(subRef)).data();
        if (!sub || sub.status !== 'approved' || sub.rejectionPurgeStarted
          || !linkedAdSubmission(ad, deadlineId, sub, subRef.id) || sub.eventData?.id !== deadlineId)
          throw new Error('SUBMISSION_CHANGED');
        const descriptionAr = ad.descriptionAr.replace(oldAr, 'آخر موعد للحجز الجمعة 1 يناير 2027 الساعة 3 عصرًا بتوقيت القاهرة أو عند اكتمال العدد.');
        const descriptionEn = ad.descriptionEn.replace(oldEn, 'Reservation deadline: Friday, January 1, 2027 at 3:00 PM Cairo time, or until fully booked.');
        tx.update(ref, { descriptionAr, descriptionEn });
        tx.update(subRef, { descriptionAr, descriptionEn, 'eventData.descriptionAr': descriptionAr, 'eventData.descriptionEn': descriptionEn });
      });
      onComplete();
    } catch {
      alert(lang === 'ar' ? 'تعذر تمديد الحجز. راجع الإعلان.' : 'Deadline update failed. Check the ad.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEvent || isSubmitting || isUploading) return;
    const issue = offerIssue(prices, schedule, bookingSubtextAr, bookingSubtextEn);
    if (showBookingButton && issue) return alert(offerWarning(issue, lang));
    setIsSubmitting(true);
    try {
      const newPos = Number(position) || 0;
      const originalPosition = editingEvent.position && editingEvent.position > 0 ? editingEvent.position : currentDisplayIndex;
      const isPositionChanged = newPos !== originalPosition;

      const proposed = { contentLangMode, titleAr, titleEn, descriptionAr: descAr, descriptionEn: descEn };
      const modeBefore = resolveEventLanguage(editingEvent).mode;
      const changesContent = adContentChanged({
        contentLangMode: modeBefore,
        titleAr: editingEvent.titleAr ?? '', titleEn: editingEvent.titleEn ?? '',
        descriptionAr: editingEvent.descriptionAr ?? '', descriptionEn: editingEvent.descriptionEn ?? '',
      }, proposed);
      let content;
      try {
        content = changesContent ? normalizeAdContent(contentLangMode, proposed) : {};
      } catch {
        alert(lang === 'ar' ? 'أكمل العنوان والوصف بكل لغة مختارة.' : 'Complete the title and description in each selected language.');
        return;
      }

      const baseUpdatedData = {
        ...editingEvent,
        ...content,
        category: category === 'all' ? editingEvent.category : category,
        mediaType,
        mediaUrl,
        retiredMediaUrls: retainReplacedMedia(editingEvent, mediaUrl),
        thumbnailUrl: mediaType === 'video' ? (mediaUrl.includes('cloudinary.com') ? mediaUrl.replace(/\.[^.]+$/, '.jpg') : mediaUrl) : mediaUrl,
        styles: selectedStyles,
        priceAr: numericBooking ? '' : priceAr,
        priceEn: numericBooking ? '' : priceEn,
        eventDate: eventDate ? new Date(eventDate).toISOString() : editingEvent.eventDate,
        eventStartTime, eventEndDate, eventEndTime,
        location: {
          ...editingEvent.location,
          nameAr: locationNameAr,
          nameEn: locationNameEn,
          addressAr,
          addressEn,
          googleMapsUrl,
          governorateAr,
          governorateEn,
          areaAr,
          areaEn
        },
        contact: {
          organizerName: organizerName.trim(),
          phone,
          whatsapp
        },
        position: newPos,
        adNumber,
        adType,
        isFeatured,
        showBookingButton,
        ...(showBookingButton && offer.amount.trim() ? prices : {
          adminBookingPrice: null, bookingOriginalPrice: 0, offerDate: '', offerTime: '', offerEndsAt: 0,
        }),
        showViewsCount: false,
        showViewsCountToAdvertiser: showViewsCount,
        bookingSubtextAr: bookingSubtextAr.trim(),
        bookingSubtextEn: bookingSubtextEn.trim(),
        // Saving edits from the admin panel confirms this event is approved for public SEO.
        seoIndexable: true
      };

      const occupant = isPositionChanged && newPos > 0
        ? events.find(ev => ev.position === newPos && ev.id !== editingEvent.id)
        : undefined;
      const swap = occupant ? { id: occupant.id, position: originalPosition } : undefined;
      if (changesEdition(editingEvent, baseUpdatedData) && !await triggerConfirm(editionWarning(lang))) { return; }
      if (!await updateEvent(baseUpdatedData, true, swap)) throw new Error('AD_UPDATE_FAILED');

      // Sync with local storage ad submissions
      try {
        const localSubsRaw = localStorage.getItem('dwm_ad_submissions');
        if (localSubsRaw) {
          const localSubs: AdSubmission[] = JSON.parse(localSubsRaw);
          const updatedSubs = localSubs.map(s => {
            if (s.id === editingEvent.id || (s.eventData && s.eventData.id === editingEvent.id)) {
              return {
                ...s,
                adType: baseUpdatedData.adType,
                eventData: baseUpdatedData
              };
            }
            return s;
          });
          localStorage.setItem('dwm_ad_submissions', JSON.stringify(updatedSubs));
        }
      } catch (err) {
        console.warn("Could not sync local ad submissions:", err);
      }
      
      alert(lang === 'ar' ? 'تم حفظ تعديلات الإعلان بنجاح.' : 'Ad changes saved successfully.');
      onComplete();
    } catch (error) {
      console.error('Failed to update event:', error);
      alert(lang === 'ar' ? 'فشل حفظ التعديلات. راجع الاتصال وحالة الإعلان. تعديلاتك ما زالت في النموذج.' : 'Save failed. Check your connection and ad status. Your edits are still in the form.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!editingEvent) return null;

  return (
    <div className="animate-fade-in w-full max-w-3xl mx-auto py-6 pb-32">
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black text-neutral-900 dark:text-white tracking-tight flex items-center gap-2">
            <CheckCircle2 className="h-7 w-7 text-blue-500" />
            {lang === 'ar' ? 'تعديل الإعلان الحالي' : 'Edit Current Ad'}
          </h1>
          <p className="text-neutral-600 dark:text-neutral-400 mt-2 text-sm">
            {lang === 'ar' 
              ? 'تحديث بيانات الإعلان مباشرة في قاعدة البيانات. انقر حفظ لنشر التعديلات.' 
              : 'Update ad details directly in the database. Click Save to publish.'}
          </p>
        </div>
        <button
          disabled={isSubmitting}
          onClick={onCancel}
          className="p-2 rounded-full bg-neutral-100 dark:bg-neutral-900 text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-200 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
        >
          <X className="h-6 w-6" />
        </button>
      </div>

      <form onSubmit={handleSubmit} aria-busy={isSubmitting}>
        <fieldset disabled={isSubmitting} className="min-w-0 space-y-8">
        
        {canExtend && <button type="button" disabled={isUploading || isSubmitting} onClick={extendDeadline}
          className="w-full rounded-xl bg-emerald-700 p-3 text-white">
          {lang === 'ar' ? 'تعديل موعد الحجز فقط للغتين • 1 يناير 2027 الساعة 3 عصرًا بتوقيت القاهرة مع حفظ الإحصائيات'
            : 'Update only both booking deadlines • Jan 1, 2027, 3 PM Cairo time • Keep statistics'}
        </button>}
        {/* Core Info */}
        <div className="bg-white dark:bg-neutral-900/50 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 space-y-5 shadow-xs">
          <h2 className="text-lg font-bold text-neutral-900 dark:text-white flex items-center gap-2 mb-4">
            <FileText className="h-5 w-5 text-amber-500" />
            {lang === 'ar' ? 'البيانات الأساسية' : 'Core Information'}
          </h2>

          <AdLanguageSelect required={false} lang={lang} value={contentLangMode} onChange={setContentLangMode} />

          {editingEvent?.eventRef && (
            <div className="space-y-2 mb-6 p-4 rounded-xl border border-indigo-500/20 bg-indigo-500/5">
              <label className="text-sm font-bold text-indigo-600 dark:text-indigo-400">
                {lang === 'ar' ? 'كود الحدث (الرقم المرجعي)' : 'Event Code (Reference)'}
              </label>
              <input
                disabled
                type="text"
                value={editingEvent.eventRef}
                className="w-full bg-neutral-100 dark:bg-neutral-950/50 border border-indigo-500/30 rounded-xl px-4 py-3 text-indigo-700 dark:text-indigo-300 font-mono font-bold select-all focus:outline-none opacity-80 cursor-not-allowed"
              />
            </div>
          )}
          
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            {contentLangMode !== 'en' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
                    {lang === 'ar' ? 'العنوان (بالعربية)' : 'Title (Arabic)'}
                  </label>
                  <button
                    type="button"
                    onClick={() => handleTranslate(titleEn, 'ar', setTitleAr, 'titleAr')}
                    disabled={contentLangMode !== 'both' || !titleEn || Boolean(isTranslating)}
                    className="flex items-center gap-1.5 px-2 py-1 text-[10px] font-bold rounded-lg bg-neutral-100 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 text-blue-600 dark:text-blue-400 hover:bg-neutral-200 dark:hover:bg-neutral-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                  >
                    {isTranslating === 'titleAr' ? <Loader2 className="h-3 w-3 animate-spin" /> : <Languages className="h-3 w-3" />}
                    {lang === 'ar' ? 'ترجمة من الإنجليزية' : 'Translate from English'}
                  </button>
                </div>
                <input
                  type="text"
                  maxLength={180}
                  value={titleAr}
                  onChange={e => setTitleAr(e.target.value)}
                  className="w-full bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl px-4 py-3 text-neutral-900 dark:text-white focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-all"
                />
              </div>
            )}
            {contentLangMode !== 'ar' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
                    {lang === 'ar' ? 'العنوان (بالإنجليزية)' : 'Title (English)'}
                  </label>
                  <button
                    type="button"
                    onClick={() => handleTranslate(titleAr, 'en', setTitleEn, 'titleEn')}
                    disabled={contentLangMode !== 'both' || !titleAr || Boolean(isTranslating)}
                    className="flex items-center gap-1.5 px-2 py-1 text-[10px] font-bold rounded-lg bg-neutral-100 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 text-blue-600 dark:text-blue-400 hover:bg-neutral-200 dark:hover:bg-neutral-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                  >
                    {isTranslating === 'titleEn' ? <Loader2 className="h-3 w-3 animate-spin" /> : <Languages className="h-3 w-3" />}
                    {lang === 'ar' ? 'ترجمة من العربية' : 'Translate from Arabic'}
                  </button>
                </div>
                <input
                  type="text"
                  maxLength={180}
                  value={titleEn}
                  onChange={e => setTitleEn(e.target.value)}
                  className="w-full bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl px-4 py-3 text-neutral-900 dark:text-white focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-all text-left"
                  dir="ltr"
                />
              </div>
            )}
          </div>

          {contentLangMode !== 'en' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
                  {lang === 'ar' ? 'الوصف (بالعربية)' : 'Description (Arabic)'}
                </label>
                <button
                  type="button"
                  onClick={() => handleTranslate(descEn, 'ar', setDescAr, 'descAr')}
                  disabled={contentLangMode !== 'both' || !descEn || Boolean(isTranslating)}
                  className="flex items-center gap-1.5 px-2 py-1 text-[10px] font-bold rounded-lg bg-neutral-100 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 text-blue-600 dark:text-blue-400 hover:bg-neutral-200 dark:hover:bg-neutral-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  {isTranslating === 'descAr' ? <Loader2 className="h-3 w-3 animate-spin" /> : <Languages className="h-3 w-3" />}
                  {lang === 'ar' ? 'ترجمة من الإنجليزية' : 'Translate from English'}
                </button>
              </div>
              <textarea
                rows={3}
                value={descAr}
                onChange={e => {
                  if (e.target.value.length <= 1500) {
                    setDescAr(e.target.value);
                  }
                }}
                maxLength={1500}
                className="w-full bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl px-4 py-3 text-neutral-900 dark:text-white focus:outline-none focus:border-blue-500 transition-all resize-none"
              />
              <div className="flex justify-between items-center mt-1 px-1">
                <span className={`text-[11px] transition-colors duration-200 ${1500 - descAr.length <= 50 ? 'text-red-500 font-bold' : 'text-blue-600 dark:text-blue-400 font-medium'}`}>
                  {lang === 'ar'
                    ? `الحد الأقصى 1500 حرف | الحروف المتبقية: ${1500 - descAr.length}`
                    : `Maximum 1500 characters | Remaining: ${1500 - descAr.length} characters`}
                </span>
                {1500 - descAr.length === 0 && (
                  <span className="text-[10px] text-red-500 font-bold animate-pulse">
                    {lang === 'ar' ? '⚠️ تم الوصول للحد الأقصى' : '⚠️ Max limit reached'}
                  </span>
                )}
              </div>
            </div>
          )}
          {contentLangMode !== 'ar' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
                  {lang === 'ar' ? 'الوصف (بالإنجليزية)' : 'Description (English)'}
                </label>
                <button
                  type="button"
                  onClick={() => handleTranslate(descAr, 'en', setDescEn, 'descEn')}
                  disabled={contentLangMode !== 'both' || !descAr || Boolean(isTranslating)}
                  className="flex items-center gap-1.5 px-2 py-1 text-[10px] font-bold rounded-lg bg-neutral-100 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 text-blue-600 dark:text-blue-400 hover:bg-neutral-200 dark:hover:bg-neutral-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  {isTranslating === 'descEn' ? <Loader2 className="h-3 w-3 animate-spin" /> : <Languages className="h-3 w-3" />}
                  {lang === 'ar' ? 'ترجمة من العربية' : 'Translate from Arabic'}
                </button>
              </div>
              <textarea
                rows={3}
                value={descEn}
                onChange={e => {
                  if (e.target.value.length <= 1500) {
                    setDescEn(e.target.value);
                  }
                }}
                maxLength={1500}
                className="w-full bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl px-4 py-3 text-neutral-900 dark:text-white focus:outline-none focus:border-blue-500 transition-all resize-none text-left"
                dir="ltr"
              />
              <div className="flex justify-between items-center mt-1 px-1">
                <span className={`text-[11px] transition-colors duration-200 ${1500 - descEn.length <= 50 ? 'text-red-500 font-bold' : 'text-blue-600 dark:text-blue-400 font-medium'}`}>
                  {lang === 'ar'
                    ? `الحد الأقصى 1500 حرف | الحروف المتبقية: ${1500 - descEn.length}`
                    : `Maximum 1500 characters | Remaining: ${1500 - descEn.length} characters`}
                </span>
                {1500 - descEn.length === 0 && (
                  <span className="text-[10px] text-red-500 font-bold animate-pulse">
                    {lang === 'ar' ? '⚠️ تم الوصول للحد الأقصى' : '⚠️ Max limit reached'}
                  </span>
                )}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div className="space-y-2">
              <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
                {lang === 'ar' ? 'التصنيف' : 'Category'}
              </label>
              <select
                value={category}
                onChange={e => setCategory(e.target.value as DanceCategory)}
                className="w-full bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl px-4 py-3 text-neutral-900 dark:text-white focus:outline-none focus:border-blue-500 transition-all cursor-pointer"
              >
                <option value="party">{lang === 'ar' ? 'حفلة / سهرة' : 'Party / Social'}</option>
                <option value="course">{lang === 'ar' ? 'كورس / ورشة عمل' : 'Course / Workshop'}</option>
                <option value="trip">{lang === 'ar' ? 'رحلة / معسكر' : 'Trip / Camp'}</option>
                <option value="exhibition">{lang === 'ar' ? 'معارض ومؤتمرات' : 'Exhibitions & Conferences'}</option>
              </select>
            </div>
            <div className="space-y-2">
              <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
                {lang === 'ar' ? 'تاريخ الفعالية' : 'Event Date'}
              </label>
              <input
                type="date"
                value={eventDate}
                onChange={e => setEventDate(e.target.value)}
                className="w-full bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl px-4 py-3 text-neutral-900 dark:text-white focus:outline-none focus:border-blue-500 transition-all"
              />
            </div>
            <EventStartTimeField lang={lang} value={eventStartTime} onChange={setEventStartTime} />
            <EventEndFields lang={lang} date={eventEndDate} time={eventEndTime}
              onDateChange={setEventEndDate} onTimeChange={setEventEndTime} />
          </div>
          
          {!numericBooking && <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div className="space-y-2">
              <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
                {lang === 'ar' ? 'السعر (بالعربية)' : 'Price (Arabic)'}
              </label>
              <input
                type="text"
                value={priceAr}
                onChange={e => setPriceAr(e.target.value)}
                className="placeholder-neutral-400 dark:placeholder-neutral-600 w-full bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl px-4 py-3 text-neutral-900 dark:text-white focus:outline-none focus:border-blue-500 transition-all"
                placeholder="اختياري — اتركه فارغًا إذا لا يوجد سعر"
              />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
                {lang === 'ar' ? 'السعر (بالإنجليزية)' : 'Price (English)'}
              </label>
              <input
                type="text"
                value={priceEn}
                onChange={e => setPriceEn(e.target.value)}
                className="placeholder-neutral-400 dark:placeholder-neutral-600 w-full bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl px-4 py-3 text-neutral-900 dark:text-white focus:outline-none focus:border-blue-500 transition-all text-left"
                dir="ltr"
                placeholder="Optional — leave blank if there is no price"
              />
            </div>
          </div>}

          {/* Booking Button & Subtext Toggle (ON / OFF) */}
          <div className="p-4 rounded-2xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h5 className="text-sm font-extrabold text-neutral-900 dark:text-white flex items-center gap-2">
                  <span>🎟️ {lang === 'ar' ? 'إظهار زر "احجز الآن" والسعر/العروض المصاحبة' : 'Show "Book Now" Button & Price/Promo Info'}</span>
                </h5>
                <p className="text-xs text-neutral-600 dark:text-neutral-400 mt-1 leading-relaxed">
                  {lang === 'ar'
                    ? 'عند اختيار (أون) يظهر زر احجز الآن والنص/السعر المصاحب له بالصفحة الرئيسية. عند (أوف) يتم إخفاء زر احجز الآن والتفاصيل تماماً من الإعلان.'
                    : 'Toggle whether the "Book Now" button and accompanying price/discount text appear on the main feed.'}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowBookingButton(true)}
                  className={`px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                    showBookingButton
                      ? 'bg-emerald-500 text-neutral-950 shadow-lg shadow-emerald-500/20 font-extrabold'
                      : 'bg-neutral-100 dark:bg-neutral-900 text-neutral-600 dark:text-neutral-400 border border-neutral-300 dark:border-neutral-800 hover:text-neutral-900 dark:hover:text-white'
                  }`}
                >
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                  <span>ON ({lang === 'ar' ? 'مفعّل' : 'Show'})</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowBookingButton(false)}
                  className={`px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                    !showBookingButton
                      ? 'bg-red-600 text-white shadow-lg shadow-red-600/20 font-extrabold'
                      : 'bg-neutral-100 dark:bg-neutral-900 text-neutral-600 dark:text-neutral-400 border border-neutral-300 dark:border-neutral-800 hover:text-neutral-900 dark:hover:text-white'
                  }`}
                >
                  <span className="w-2 h-2 rounded-full bg-red-400"></span>
                  <span>OFF ({lang === 'ar' ? 'معطّل' : 'Hide'})</span>
                </button>
              </div>
            </div>

            {/* Custom Subtext Input Field below the button */}
            {showBookingButton && (
              <div className="pt-3 border-t border-neutral-200 dark:border-neutral-800/80 space-y-3 animate-fadeIn">
                <OfferFields event={schedule} noteAr={bookingSubtextAr} noteEn={bookingSubtextEn} value={offer} change={setOffer} lang={lang} optional />
                <div className="space-y-1.5">
                  <label className="text-xs font-extrabold text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
                    <span>✏️ {lang === 'ar' ? 'النص المصاحب أسفل زر احجز الآن (بالعربية):' : 'Booking Subtext below button (Arabic):'}</span>
                  </label>
                  <input
                    type="text"
                    value={bookingSubtextAr}
                    onChange={e => setBookingSubtextAr(e.target.value)}
                    placeholder="الحجز للفرد فقط"
                    className="w-full bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700/80 rounded-xl px-4 py-2.5 text-xs text-neutral-900 dark:text-white focus:outline-none focus:border-amber-400 font-bold transition-all"
                  />
                  <p className="text-[11px] text-neutral-500">
                    {lang === 'ar'
                      ? 'السعر وموعد الخصم بيظهروا تلقائيًا. اكتب أي ملاحظات إضافية فقط.'
                      : 'Price and deadline appear automatically. Add extra notes only.'}
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-extrabold text-amber-600 dark:text-amber-400/90 flex items-center gap-1.5">
                    <span>✏️ {lang === 'ar' ? 'النص المصاحب أسفل زر احجز الآن (بالإنجليزية):' : 'Booking Subtext below button (English):'}</span>
                  </label>
                  <input
                    type="text"
                    value={bookingSubtextEn}
                    onChange={e => setBookingSubtextEn(e.target.value)}
                    placeholder="Individual bookings only"
                    className="w-full bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700/80 rounded-xl px-4 py-2.5 text-xs text-neutral-900 dark:text-white focus:outline-none focus:border-amber-400 font-bold transition-all text-left"
                    dir="ltr"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Ad Views Count Toggle Setting */}
          <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white/70 dark:bg-neutral-900/60 p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h5 className="text-xs sm:text-sm font-extrabold text-neutral-900 dark:text-white flex items-center gap-2">
                  <Eye className="w-4 h-4 text-blue-500 shrink-0" />
                  <span>{lang === 'ar' ? 'السماح لصاحب الإعلان برؤية عدد المشاهدات' : 'Allow advertiser to view the views count'}</span>
                </h5>
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-1 leading-relaxed">
                  {lang === 'ar'
                    ? 'عند التفعيل يرى صاحب الإعلان عداد المشاهدات لإعلانه فقط. عند الإيقاف يظهر للإدارة وحدها. لا يظهر للجمهور في الحالتين.'
                    : 'When enabled, only the ad owner and admin can see this count. When disabled, only admin can see it. Never displayed publicly.'}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowViewsCount(true)}
                  className={`px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                    showViewsCount
                      ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/20 font-extrabold'
                      : 'bg-neutral-100 dark:bg-neutral-900 text-neutral-600 dark:text-neutral-400 border border-neutral-300 dark:border-neutral-800 hover:text-neutral-900 dark:hover:text-white'
                  }`}
                >
                  <span className="w-2 h-2 rounded-full bg-blue-300 animate-pulse"></span>
                  <span>ON ({lang === 'ar' ? 'مفعّل' : 'Show'})</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowViewsCount(false)}
                  className={`px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                    !showViewsCount
                      ? 'bg-red-600 text-white shadow-lg shadow-red-600/20 font-extrabold'
                      : 'bg-neutral-100 dark:bg-neutral-900 text-neutral-600 dark:text-neutral-400 border border-neutral-300 dark:border-neutral-800 hover:text-neutral-900 dark:hover:text-white'
                  }`}
                >
                  <span className="w-2 h-2 rounded-full bg-red-400"></span>
                  <span>OFF ({lang === 'ar' ? 'معطّل' : 'Hide'})</span>
                </button>
              </div>
            </div>
          </div>

          {/* Styles */}
          <div className="space-y-2">
            <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
              {lang === 'ar' ? 'أنماط الرقص' : 'Dance Styles'}
            </label>
            <div className="flex flex-wrap gap-2">
              {ALL_DANCE_STYLES.map(style => {
                const isSelected = selectedStyles.includes(style);
                return (
                  <button
                    key={style}
                    type="button"
                    onClick={() => handleStyleToggle(style)}
                    className={`px-3 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer border ${
                      isSelected
                        ? 'bg-amber-500 text-neutral-950 border-amber-400'
                        : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-400 border-neutral-300 dark:border-neutral-700 hover:bg-neutral-200 dark:hover:bg-neutral-700'
                    }`}
                  >
                    {getStyleLabel(style, lang)}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Media & Type */}
        <div className="bg-white dark:bg-neutral-900/50 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 space-y-5 shadow-xs">
          <h2 className="text-lg font-bold text-neutral-900 dark:text-white flex items-center gap-2 mb-4">
            <ImageIcon className="h-5 w-5 text-purple-500" />
            {lang === 'ar' ? 'الوسائط ونوع الإعلان' : 'Media & Ad Type'}
          </h2>
          
          <div className="flex gap-4">
            <label className="flex-1">
              <input type="radio" name="mediaType" className="hidden" checked={mediaType === 'image'} onChange={() => setMediaType('image')} />
              <div className={`flex flex-col items-center justify-center p-4 rounded-xl border-2 transition-all cursor-pointer ${mediaType === 'image' ? 'border-amber-500 bg-amber-500/10 text-amber-600 dark:text-amber-500' : 'border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950 text-neutral-500 hover:border-neutral-300 dark:hover:border-neutral-700'}`}>
                <ImageIcon className="h-6 w-6 mb-2" />
                <span className="font-bold text-sm">{lang === 'ar' ? 'صورة' : 'Image'}</span>
              </div>
            </label>
            <label className="flex-1">
              <input type="radio" name="mediaType" className="hidden" checked={mediaType === 'video'} onChange={() => setMediaType('video')} />
              <div className={`flex flex-col items-center justify-center p-4 rounded-xl border-2 transition-all cursor-pointer ${mediaType === 'video' ? 'border-amber-500 bg-amber-500/10 text-amber-600 dark:text-amber-500' : 'border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950 text-neutral-500 hover:border-neutral-300 dark:hover:border-neutral-700'}`}>
                <Video className="h-6 w-6 mb-2" />
                <span className="font-bold text-sm">{lang === 'ar' ? 'فيديو' : 'Video'}</span>
              </div>
            </label>
          </div>

          <div className="space-y-2">
            <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
              {lang === 'ar' ? 'الرابط الحالي / الجديد' : 'Current / New URL'}
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={mediaUrl}
                onChange={(e) => setMediaUrl(e.target.value)}
                className="flex-1 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl px-4 py-3 text-neutral-800 dark:text-neutral-300 focus:outline-none focus:border-amber-500/50 transition-all text-sm font-mono"
                placeholder="https://"
                dir="ltr"
              />
              <input
                type="file"
                ref={fileInputRef}
                className="hidden"
                accept={mediaType === 'image' ? 'image/*' : 'video/*'}
                onChange={handleFileChange}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploading}
                className="flex items-center justify-center px-4 rounded-xl bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-800 dark:text-white transition-all cursor-pointer border border-neutral-300 dark:border-neutral-700 disabled:opacity-50"
                title={lang === 'ar' ? 'رفع ملف جديد' : 'Upload new file'}
              >
                {isUploading ? <div className="h-5 w-5 rounded-full border-2 border-amber-500 border-t-transparent animate-spin" /> : <UploadCloud className="h-5 w-5" />}
              </button>
            </div>
            {isUploading && (
              <div className="mt-2 w-full bg-neutral-200 dark:bg-neutral-800 rounded-full h-1.5 overflow-hidden">
                <div className="bg-amber-500 h-full transition-all duration-300" style={{ width: `${uploadProgress}%` }} />
              </div>
            )}
            {mediaUrl && mediaType === 'image' && (
              <div className="mt-4 relative rounded-xl overflow-hidden border border-neutral-200 dark:border-neutral-800 w-full max-w-sm">
                <img src={mediaUrl} alt="Preview" className="w-full object-cover" />
              </div>
            )}
          </div>
          
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pt-4 border-t border-neutral-200 dark:border-neutral-800">
            <div className="space-y-2">
              <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
                {lang === 'ar' ? 'نوع الإعلان' : 'Ad Type'}
              </label>
              <select
                value={adType}
                onChange={e => setAdType(e.target.value as 'vip' | 'standard')}
                className="w-full bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl px-4 py-3 text-neutral-900 dark:text-white focus:outline-none focus:border-amber-500 transition-all cursor-pointer font-bold"
              >
                <option value="vip">VIP 👑</option>
                <option value="free">{lang === 'ar' ? 'مجاني' : 'Free'}</option>
                  <option value="standard">{lang === 'ar' ? 'مميز' : 'Featured'}</option>
              </select>
            </div>
            
            <div className="flex items-end mb-1">
              <label className="flex items-center gap-3 cursor-pointer p-3 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950 w-full transition-all hover:bg-neutral-100 dark:hover:bg-neutral-900">
                <input 
                  type="checkbox" 
                  checked={isFeatured}
                  onChange={e => setIsFeatured(e.target.checked)}
                  className="w-5 h-5 rounded bg-neutral-100 dark:bg-neutral-800 border-neutral-300 dark:border-neutral-700 text-amber-500 focus:ring-amber-500 focus:ring-offset-neutral-950" 
                />
                <span className="font-bold text-sm text-amber-600 dark:text-amber-400">
                  {lang === 'ar' ? 'تثبيت الإعلان (Featured)' : 'Pin Ad (Featured)'}
                </span>
              </label>
            </div>
          </div>
        </div>

        {/* Location & Contact */}
        <div className="bg-white dark:bg-neutral-900/50 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 space-y-5 shadow-xs">
          <h2 className="text-lg font-bold text-neutral-900 dark:text-white flex items-center gap-2 mb-4">
            <MapPin className="h-5 w-5 text-emerald-500" />
            {lang === 'ar' ? 'الموقع والتواصل' : 'Location & Contact'}
          </h2>
          
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div className="space-y-2">
              <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
                {lang === 'ar' ? 'اسم المكان (عربي)' : 'Venue Name (Ar)'}
              </label>
              <input
                type="text"
                value={locationNameAr}
                onChange={e => setLocationNameAr(e.target.value)}
                className="w-full bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl px-4 py-3 text-neutral-900 dark:text-white focus:outline-none focus:border-blue-500 transition-all"
              />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
                {lang === 'ar' ? 'اسم المكان (إنجليزي)' : 'Venue Name (En)'}
              </label>
              <input
                type="text"
                value={locationNameEn}
                onChange={e => setLocationNameEn(e.target.value)}
                className="w-full bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl px-4 py-3 text-neutral-900 dark:text-white focus:outline-none focus:border-blue-500 transition-all"
                dir="ltr"
              />
            </div>
          </div>
          
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div className="space-y-2">
              <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
                {lang === 'ar' ? 'العنوان (عربي)' : 'Address (Ar)'}
              </label>
              <input
                type="text"
                value={addressAr}
                onChange={e => setAddressAr(e.target.value)}
                className="w-full bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl px-4 py-3 text-neutral-900 dark:text-white focus:outline-none focus:border-blue-500 transition-all"
              />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
                {lang === 'ar' ? 'العنوان (إنجليزي)' : 'Address (En)'}
              </label>
              <input
                type="text"
                value={addressEn}
                onChange={e => setAddressEn(e.target.value)}
                className="w-full bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl px-4 py-3 text-neutral-900 dark:text-white focus:outline-none focus:border-blue-500 transition-all"
                dir="ltr"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div className="space-y-2">
              <label className="text-sm font-bold text-amber-600 dark:text-amber-400">
                {lang === 'ar' ? '📍 المحافظة (عربي) - مثل: القاهرة' : 'Governorate (Ar)'}
              </label>
              <input
                type="text"
                value={governorateAr}
                onChange={e => setGovernorateAr(e.target.value)}
                placeholder="مثال: القاهرة"
                className="w-full bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl px-4 py-3 text-neutral-900 dark:text-white focus:outline-none focus:border-amber-400 transition-all"
              />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-bold text-amber-600 dark:text-amber-400">
                {lang === 'ar' ? '📍 المحافظة (إنجليزي)' : 'Governorate (En)'}
              </label>
              <input
                type="text"
                value={governorateEn}
                onChange={e => setGovernorateEn(e.target.value)}
                placeholder="e.g. Cairo"
                className="w-full bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl px-4 py-3 text-neutral-900 dark:text-white focus:outline-none focus:border-amber-400 transition-all"
                dir="ltr"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div className="space-y-2">
              <label className="text-sm font-bold text-amber-600 dark:text-amber-400">
                {lang === 'ar' ? '📍 المنطقة / الحي (عربي) - مثل: الزمالك' : 'Area (Ar)'}
              </label>
              <input
                type="text"
                value={areaAr}
                onChange={e => setAreaAr(e.target.value)}
                placeholder="مثال: الزمالك"
                className="w-full bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl px-4 py-3 text-neutral-900 dark:text-white focus:outline-none focus:border-amber-400 transition-all"
              />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-bold text-amber-600 dark:text-amber-400">
                {lang === 'ar' ? '📍 المنطقة / الحي (إنجليزي)' : 'Area (En)'}
              </label>
              <input
                type="text"
                value={areaEn}
                onChange={e => setAreaEn(e.target.value)}
                placeholder="e.g. Zamalek"
                className="w-full bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl px-4 py-3 text-neutral-900 dark:text-white focus:outline-none focus:border-amber-400 transition-all"
                dir="ltr"
              />
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
              {lang === 'ar' ? 'رابط خرائط جوجل' : 'Google Maps URL'}
            </label>
            <input
              type="url"
              value={googleMapsUrl}
              onChange={e => setGoogleMapsUrl(e.target.value)}
              className="w-full bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl px-4 py-3 text-neutral-900 dark:text-white focus:outline-none focus:border-blue-500 transition-all text-left"
              dir="ltr"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 border-t border-neutral-200 dark:border-neutral-800 pt-5">
            <div className="space-y-2">
              <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
                {lang === 'ar' ? 'المنظم' : 'Organizer'}
              </label>
              <input
                type="text"
                value={organizerName}
                onChange={e => setOrganizerName(e.target.value)}
                className="w-full bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl px-4 py-3 text-neutral-900 dark:text-white focus:outline-none focus:border-blue-500 transition-all"
              />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
                {lang === 'ar' ? 'الهاتف' : 'Phone'}
              </label>
              <input
                type="tel"
                value={phone}
                onChange={e => setPhone(e.target.value)}
                className="w-full bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl px-4 py-3 text-neutral-900 dark:text-white focus:outline-none focus:border-blue-500 transition-all text-left"
                dir="ltr"
              />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
                {lang === 'ar' ? 'واتساب' : 'WhatsApp'}
              </label>
              <input
                type="tel"
                value={whatsapp}
                onChange={e => setWhatsapp(e.target.value)}
                className="w-full bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl px-4 py-3 text-neutral-900 dark:text-white focus:outline-none focus:border-blue-500 transition-all text-left"
                dir="ltr"
              />
            </div>
          </div>
        </div>

        {/* System Settings */}
        <div className="bg-white dark:bg-neutral-900/50 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 space-y-5 shadow-xs">
          <h2 className="text-lg font-bold text-neutral-900 dark:text-white flex items-center gap-2 mb-4">
            <AlertCircle className="h-5 w-5 text-red-500" />
            {lang === 'ar' ? 'إعدادات النظام (متقدم)' : 'System Settings (Advanced)'}
          </h2>
          
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div className="space-y-2">
              <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
                {lang === 'ar' ? 'ترتيب الظهور (Position)' : 'Display Order (Position)'}
              </label>
              <input
                type="number"
                value={position}
                onChange={e => {
                  const val = e.target.value;
                  setPosition(val === '' ? '' : Number(val));
                }}
                className="w-full bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl px-4 py-3 text-neutral-900 dark:text-white focus:outline-none focus:border-red-500 transition-all font-mono"
              />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
                {lang === 'ar' ? 'رقم الإعلان (ID/Number)' : 'Ad Number'}
              </label>
              <input
                type="text"
                value={adNumber}
                onChange={e => setAdNumber(e.target.value)}
                className="w-full bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl px-4 py-3 text-neutral-900 dark:text-white focus:outline-none focus:border-red-500 transition-all font-mono"
              />
              <p className="text-xs text-neutral-500">
                {lang === 'ar' ? 'تغييره قد يؤثر على الربط بالفواتير' : 'Changing this may affect invoice linking'}
              </p>
            </div>
          </div>
        </div>

        {/* Actions */}
        <div className="pt-6">
          {!mediaUrl.trim() && (
            <p className="mb-2 text-sm text-neutral-500">
              {lang === 'ar' ? 'أضف صورة أو فيديو لتتمكن من نشر التعديلات.' : 'Add an image or video to publish the edits.'}
            </p>
          )}
          <button
            type="submit"
            disabled={isSubmitting || isUploading || !mediaUrl.trim()}
            className="w-full py-4 rounded-xl font-black text-lg bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white shadow-xl shadow-blue-900/20 disabled:opacity-50 disabled:cursor-not-allowed transition-all cursor-pointer flex items-center justify-center gap-2"
          >
            {isSubmitting ? (
              <span role="status">{lang === 'ar' ? 'جارٍ حفظ التعديلات…' : 'Saving changes…'}</span>
            ) : (
              <>
                <CheckCircle2 className="h-6 w-6" />
                {lang === 'ar' ? 'نشر التعديلات فوراً' : 'Publish Edits Immediately'}
              </>
            )}
          </button>
        </div>
        </fieldset>
      </form>
    </div>
  );
};
