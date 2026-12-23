import { previewHost, bronzeLink } from '../../bronzePreview';
import { ticketLanguage } from '../../../shared/bookingLanguage.js';
import { BookingSpecialCode } from '../BookingSpecialCode';
import { savedKey, editionWarning } from '../../lib/adEdition';
import { changesEdition } from '../../../shared/adEdition.js';
import { AdDeletionDialog, type DeletionState } from './AdDeletionDialog';
import { deletionError } from '../../lib/adDeletion';
import { useProfileBadges } from '../../lib/profileBadges';
import { isExclusiveAd } from '../../../shared/adPricing.js';
import { eventSupportsLanguage, normalizeAdContent, resolveSubmissionLanguage } from '../../../shared/adLanguage.js';
import { AdLanguageSelect } from '../events/AdLanguageSelect';
import type { AdContentLanguage } from '../../types';
import { canResubmitRejectedAd, rejectionDeadline, adResubmissionCount, maxAdResubmissions } from '../../../shared/adRejection.js';
import { discardUnpublishedAd, resubmitRejectedAd, setAdvertiserAdPaused } from '../../lib/adChangeRequests';
import { isBookingForOccurrence } from '../../../shared/bookingOccurrence.js';
import { EventEndFields, EventStartTimeField } from '../events/EventStartTimeField';
import React, { useState, useEffect, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { User, Users, PlusCircle, Star, Ticket, ShieldAlert, ShieldCheck, Sparkles, Clock, Trash2, LogOut, CheckCircle, RotateCcw, FileText, Edit3, RefreshCw, AlertTriangle, Check, X, Upload, MessageSquare, Camera, Loader2, Info, Crown, ChevronDown, LockKeyhole } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { EventCard } from '../events/EventCard';
import { ActualAttendanceModal } from '../modals/ActualAttendanceModal';
import { StaffManagementModal } from '../modals/StaffManagementModal';
import { DanceEvent, AdSubmission, EventBooking, DanceStyle, ALL_DANCE_STYLES, AccountTier } from '../../types';
import { subscribeToAdSubmissions, saveAdSubmissionToFirestore, deleteSupportMessageFromFirestore } from '../../lib/firebase';
import { GENDER_NEUTRAL_AVATARS, DEFAULT_NEUTRAL_AVATAR } from '../../utils/avatars';
import { compressImage, uploadToCloudinary, uploadLifecycleMedia, retainReplacedMedia } from '../../utils/cloudinary';

import type { AdRenewalDraft } from '../../types';
import { getAdSubmissionReviewKind } from '../../lib/reviewAdSubmission';

import {
  adRenewalDeadline, advertiserAdAction, dateMillis, dayMs, findLinkedPublishedAd, formatRenewalCountdown, getAdLifecycle, getAdSubmissionState, hasValidSubmissionEnd, hourMs,
  isAdPurgeLocked, verifiedAdExpiry,
} from '../../../shared/eventExpiry.js';

import { adStateLabel } from '../../utils/adStateLabel';

export const getSubBookings = (sub: AdSubmission, allBookings: EventBooking[], allEvents: DanceEvent[]) => {
  const event = findLinkedPublishedAd(allEvents, sub);
  if (!event) return [];
  const reference = String(event.eventRef ?? '');
  const uniqueReference = reference && allEvents.filter(item => !item.isEmpty && String(item.eventRef) === reference).length === 1;
  return allBookings.filter(booking => isBookingForOccurrence(booking, event) && booking.status !== 'rejected' && booking.status !== 'cancelled'
    && (booking.eventId === event.id
      || (uniqueReference && (!booking.eventId || booking.eventId === reference) && String(booking.refNumber) === reference)));
};

interface ProfileViewProps {
  onOpenCreateModal: (initialType?: 'vip' | 'standard' | 'free') => void;
  onOpenRenewal?: (draft: AdRenewalDraft) => void;
  onOpenAuth: () => void;
  onOpenMap: (event: DanceEvent) => void;
  onOpenShare: (event: DanceEvent) => void;
  adminViewUser?: import('../../types').UserProfile | null;
  onCloseAdminView?: () => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  onOpenCreateModal,
  onOpenRenewal,
  onOpenAuth,
  onOpenMap,
  onOpenShare,
  adminViewUser,
  onCloseAdminView
}) => {
  const {
    lang,
    user: contextUser,
    logoutUser,
    updateUserAvatar,
    updateUserProfile,
    events,
    eventsVerified,
    supportMessages,
    openSupportModal,
    bookings,
    deleteBooking,
    cancelBooking,
    deleteAllBookings,
    clearAllLikedEvents,
    triggerConfirm
  } = useApp();

  const user = adminViewUser || contextUser;
  const isAdminView = !!adminViewUser;
  const { reference, showWallet, status } = useProfileBadges(isAdminView ? null : contextUser);
  const ar = lang === 'ar';

  const [adSubmissions, setAdSubmissions] = useState<AdSubmission[]>([]);
  const findLinkedEvent = (sub: AdSubmission) => findLinkedPublishedAd(events, sub, adSubmissions);
  const canManageAdAttendance = (sub: AdSubmission, event = findLinkedEvent(sub)) =>
    Boolean(contextUser?.isAdmin && !isAdminView) ||
    Boolean(user?.id && sub.advertiserId === user.id && event?.showBookingButton === true
      && (!event.creatorId || event.creatorId === user.id));
  // Strictly filter adSubmissions to ONLY show ads belonging to the logged in user
  const myUserAdSubmissions = useMemo(() => {
    if (!user) return [];
    return adSubmissions.filter(sub => {
      if (sub.advertiserId && sub.advertiserId === user.id) return true;
      if (user.phone && sub.phone && sub.phone === user.phone) return true;
      return false;
    });
  }, [adSubmissions, user]);

  const [renewalNow, setRenewalNow] = useState(Date.now);
  const renewalDateFormat = useMemo(() => new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-GB', {
    timeZone: 'Africa/Cairo', year: 'numeric', month: 'long', day: 'numeric',
    hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short',
  }), [lang]);
  const renewalExpiries = useMemo(() => myUserAdSubmissions.map(sub => {
    const event = findLinkedPublishedAd(events, sub, myUserAdSubmissions);
    return verifiedAdExpiry(event, event?.id, sub, sub.id);
  }).filter(Number.isFinite), [events, myUserAdSubmissions]);
  useEffect(() => {
    const refresh = () => setRenewalNow(Date.now());
    const current = Date.now();
    const renewalNext = renewalExpiries.reduce((earliest, expiry) => {
      const deadline = adRenewalDeadline(expiry);
      if (expiry > current) return Math.min(earliest, expiry);
      const remaining = deadline - current;
      if (remaining <= 0) return earliest;
      const unit = remaining > dayMs ? dayMs : hourMs;
      return Math.min(earliest, deadline - (Math.ceil(remaining / unit) - 1) * unit);
    }, Infinity);
    const next = myUserAdSubmissions.reduce((earliest, sub) => {
      if (sub.status !== 'rejected' || getAdSubmissionReviewKind(sub) !== 'new') return earliest;
      const deadline = rejectionDeadline(sub);
      const remaining = deadline - current;
      if (!Number.isFinite(remaining) || remaining <= 0) return earliest;
      const unit = remaining > dayMs ? dayMs : hourMs;
      return Math.min(earliest, deadline - (Math.ceil(remaining / unit) - 1) * unit);
    }, renewalNext);
    const timer = Number.isFinite(next) ? window.setTimeout(refresh, Math.min(dayMs, Math.max(1, next - current))) : undefined;
    window.addEventListener('focus', refresh);
    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [renewalExpiries, renewalNow, myUserAdSubmissions]);

  const handleCleanUpClutter = () => {
    const count = myUserAdSubmissions.filter(sub => !sub.mediaUrl && !sub.eventData?.mediaUrl && !sub.eventData?.thumbnailUrl).length;
    alert(lang === 'ar' ? `في حسابك ${count} طلب بدون وسائط.` : `Your account has ${count} submissions without media.`);
  };

  const showDeletionDiagnostics = !isAdminView && contextUser?.isAdmin === true && !contextUser.isSuspended;
  const [deletion, setDeletion] = useState<DeletionState | null>(null);
  const deleteLock = React.useRef(false);
  const handleDeleteAds = async (single?: AdSubmission) => {
    if (deleteLock.current || actionLoading || deletion || !user || isAdminView) return;
    const targets = single ? [single] : myUserAdSubmissions.filter(sub =>
      sub.advertiserId === user.id && !['approved', 'archived', 'rejected'].includes(sub.status)
      && sub.rejectionPolicyVersion !== 1 && !sub.eventData?.id && sub.eventRef == null && !findLinkedEvent(sub));
    const summary: DeletionState = { total: targets.length, excluded: single ? 0 : myUserAdSubmissions.length - targets.length, deleted: 0, issues: [] };
    if (!targets.length) { setDeletion(summary); return; }
    deleteLock.current = true;
    try {
      const confirmed = await triggerConfirm(single
        ? (ar ? 'حذف الإعلان وفاتورته والوسائط التابعة له نهائيًا؟ قد يتعذّر حذف بعض الملفات القديمة أو المشتركة.'
          : 'Permanently delete this ad, invoice and verified media? Some older or shared files may remain.')
        : (ar ? `حذف الإعلانات غير المنشورة المؤهلة وعددها ${targets.length} وفواتيرها ووسائطها نهائيًا؟`
          : `Permanently delete ${targets.length} eligible unpublished ads, their invoices and verified media?`));
      if (!confirmed) return;
      const removed = new Set<string>();
      for (const [index, sub] of targets.entries()) {
        const name = ar ? sub.eventData?.titleAr || sub.titleAr : sub.eventData?.titleEn || sub.titleEn;
        const label = [name, sub.eventRef ?? sub.eventData?.eventRef, sub.id].filter(Boolean).join(' · ');
        setDeletion({...summary, issues: [], current: {name: name || (ar ? 'إعلان' : 'Ad'), index: index + 1}});
        try {
          const { skipped, reasons } = await discardUnpublishedAd(sub.id);
          removed.add(sub.id);
          summary.deleted++;
          if (skipped) summary.issues.push({label, skipped, codes: reasons});
        } catch (error) {
          summary.issues.push({label, codes: [deletionError(error)]});
        }
      }
      if (removed.size) {
        setAdSubmissions(previous => previous.filter(item => !removed.has(item.id)));
        try {
          const cached = JSON.parse(localStorage.getItem('dwm_ad_submissions') || '[]');
          if (Array.isArray(cached)) localStorage.setItem('dwm_ad_submissions', JSON.stringify(cached.filter(item => !removed.has(item?.id))));
        } catch { /* Local storage may be disabled. The server result remains authoritative. */ }
      }
      setDeletion(summary);
    } finally {
      deleteLock.current = false;
    }
  };

  const handleAdvertiserPause = async (submissionId: string, paused: boolean) => {
    if (paused && !await triggerConfirm(lang === 'ar'
      ? 'إيقاف عرض الإعلان للجمهور؟ ستظل بياناته وحجوزاته محفوظة، وتستمر مدته الأصلية.'
      : 'Pause public display? The ad and its bookings will be kept, and its original term will continue.')) return;
    setActionLoading(submissionId);
    try {
      await setAdvertiserAdPaused(submissionId, paused);
    } catch {
      alert(lang === 'ar' ? 'لم يتم تغيير حالة عرض الإعلان.' : 'The ad visibility could not be changed.');
    } finally {
      setActionLoading(null);
    }
  };

  const handleDeleteSupportMessage = async (messageId: string) => {
    const confirmed = await triggerConfirm(lang === 'ar' ? 'هل أنت متأكد من رغبتك في حذف هذه الرسالة؟' : 'Are you sure you want to delete this message?');
    if (!confirmed) return;
    try {
      await deleteSupportMessageFromFirestore(messageId);
    } catch (err) {
      console.error('Error deleting support message:', err);
    }
  };

  const handleDeleteAllSupportMessages = async () => {
    const confirmed = await triggerConfirm(lang === 'ar' ? 'هل أنت متأكد من رغبتك في حذف جميع رسائل الدعم بشكل نهائي؟' : 'Are you sure you want to permanently delete all support messages?');
    if (!confirmed) return;
    try {
      const promises = mySupportMessages.map(msg => deleteSupportMessageFromFirestore(msg.id));
      await Promise.all(promises);
    } catch (err) {
      console.error('Error deleting all support messages:', err);
    }
  };
  const [editingSubId, setEditingSubId] = useState<string | null>(null);
  const [expandedSubId, setExpandedSubId] = useState<string | null>(null);
  const [expandedBookingId, setExpandedBookingId] = useState<string | null>(null);
  const [showBookingArchive, setShowBookingArchive] = useState(false);
  const [editContentLangMode, setEditContentLangMode] = useState<AdContentLanguage | null>(null);
  const [editTitleAr, setEditTitleAr] = useState('');
  const [editTitleEn, setEditTitleEn] = useState('');
  const [editDescAr, setEditDescAr] = useState('');
  const [editDescEn, setEditDescEn] = useState('');
  const [editPriceAr, setEditPriceAr] = useState('');
  const [editPriceEn, setEditPriceEn] = useState('');
  const [editEventStartTime, setEditEventStartTime] = useState('');
  const [editEventDate, setEditEventDate] = useState('');
  const [editEventEndDate, setEditEventEndDate] = useState('');
  const [editEventEndTime, setEditEventEndTime] = useState('');
  const [editLocationAr, setEditLocationAr] = useState('');
  const [editLocationEn, setEditLocationEn] = useState('');
  const [editContactPhone, setEditContactPhone] = useState('');
  const [editContactWhatsapp, setEditContactWhatsapp] = useState('');
  const [editOrganizerName, setEditOrganizerName] = useState('');
  const [editMediaUrl, setEditMediaUrl] = useState('');
  const [editMediaType, setEditMediaType] = useState<'image' | 'video'>('image');
  const [isUploadingMedia, setIsUploadingMedia] = useState(false);
  const [mediaUploadProgress, setMediaUploadProgress] = useState(0);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [showAvatarPicker, setShowAvatarPicker] = useState(false);
  const [activeSection, setActiveSection] = useState<'overview' | 'ads' | 'support' | 'booked' | 'liked'>('booked');

  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editStyles, setEditStyles] = useState<DanceStyle[]>([]);
  const [editAccountTier, setEditAccountTier] = useState<AccountTier>('free');
  const [uploadingImage, setUploadingImage] = useState(false);

  const [bookingToDelete, setBookingToDelete] = useState<string | null>(null);
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const [deleteBkgLoading, setDeleteBkgLoading] = useState(false);
  const [qrModalBooking, setQrModalBooking] = useState<EventBooking | null>(null);
  const qrLang = ticketLanguage(qrModalBooking, lang);
  const [attendanceEventId, setAttendanceEventId] = useState<string | null>(null);
  const [attendanceSub, setAttendanceSub] = useState<AdSubmission | null>(null);
  const [manageStaffSub, setManageStaffSub] = useState<AdSubmission | null>(null);

  const myBookings = useMemo(() => {
    if (!user) return [];
    const rawMyBookings = bookings.filter(b => b && b.userId === user.id);
    const map = new Map<string, EventBooking>();
    rawMyBookings.forEach(b => {
      const key = b.id || b.refNumber;
      if (key && !map.has(key)) {
        map.set(key, b);
      }
    });
    return Array.from(map.values());
  }, [bookings, user]);

  const bookingBuckets = useMemo(() => {
    const isArchivedBooking = (booking: EventBooking) => {
      if (booking.status === 'rejected' || booking.status === 'cancelled') return true;
      const matchedEvent = events.find(event => event.id === booking.eventId);
      if (matchedEvent && !isBookingForOccurrence(booking, matchedEvent)) return true;
      const eventDate = booking.eventDate || matchedEvent?.eventDate;
      if (!eventDate) return false;
      const eventTime = new Date(eventDate).getTime();
      return Number.isFinite(eventTime) && Date.now() > eventTime + (24 * 60 * 60 * 1000);
    };

    return {
      active: myBookings.filter(booking => !isArchivedBooking(booking)),
      archived: myBookings.filter(isArchivedBooking),
    };
  }, [events, myBookings]);

  const activeBookings = bookingBuckets.active;
  const archivedBookings = bookingBuckets.archived;

  const handleDeleteBooking = async (bookingId: string) => {
    setDeleteBkgLoading(true);
    try {
      await deleteBooking(bookingId);
      setBookingToDelete(null);
    } catch (e) {
      console.error(e);
    } finally {
      setDeleteBkgLoading(false);
    }
  };

  const handleDeleteAllBookings = async () => {
    setDeleteBkgLoading(true);
    try {
      await deleteAllBookings();
      setConfirmDeleteAll(false);
    } catch (e) {
      console.error(e);
    } finally {
      setDeleteBkgLoading(false);
    }
  };

  const handleOpenEditProfile = () => {
    if (isAdminView) return;
    if (user) {
      setEditName(user.name || '');
      setEditPhone(user.phone || '');
      setEditStyles(user.favoriteStyles || []);
      setEditAccountTier(user.accountTier || 'free');
      setIsEditingProfile(true);
    }
  };

  const handleProfilePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;

    setUploadingImage(true);
    try {
      // 1. Compress Image
      const compressed = await compressImage(file);
      
      // 2. Upload to Cloudinary
      const imageUrl = await uploadToCloudinary(compressed);
      
      if (imageUrl) {
        // Try to delete old avatar if it was on Cloudinary
        if (user.avatar && user.avatar.includes('cloudinary.com') && user.avatar !== imageUrl) {
          try {
             await fetch('/api/delete-media', {
               method: 'POST',
               headers: { 'Content-Type': 'application/json' },
               body: JSON.stringify({ url: user.avatar, resourceType: 'image' })
             });
          } catch (delErr) {
             console.error('Failed to delete old avatar:', delErr);
          }
        }
        
        // 3. Update User Profile
        updateUserAvatar(imageUrl);
        setShowAvatarPicker(false);
      } else {
        alert(lang === 'ar' ? 'فشل رفع الصورة. يرجى التأكد من إعدادات Cloudinary' : 'Upload failed. Please check Cloudinary config');
      }
    } catch (err: any) {
      if (err.message === 'CONFIG_MISSING') {
        alert(lang === 'ar' 
          ? 'إعدادات Cloudinary غير مكتملة. يرجى إضافة VITE_CLOUDINARY_CLOUD_NAME و VITE_CLOUDINARY_UPLOAD_PRESET إلى ملف .env' 
          : 'Cloudinary config missing. Please add VITE_CLOUDINARY_CLOUD_NAME and VITE_CLOUDINARY_UPLOAD_PRESET to .env');
      } else {
        console.error('Upload error:', err);
        alert(lang === 'ar' ? 'حدث خطأ أثناء عملية الرفع' : 'Error occurred during upload process');
      }
    } finally {
      setUploadingImage(false);
      // Reset input
      if (e.target) e.target.value = '';
    }
  };

  useEffect(() => {
    const handleNavigation = (e: any) => {
      if (e.detail) setActiveSection(e.detail);
    };
    window.addEventListener('NAVIGATE_PROFILE_SECTION', handleNavigation);
    return () => window.removeEventListener('NAVIGATE_PROFILE_SECTION', handleNavigation);
  }, []);

  useEffect(() => {
    setAdSubmissions([]);
    if (!user?.id) return;
    return subscribeToAdSubmissions(setAdSubmissions, user.id, false);
  }, [user?.id]);

  const updateLocalAndState = (updated: AdSubmission) => {
    try {
      let local: AdSubmission[] = JSON.parse(localStorage.getItem('dwm_ad_submissions') || '[]');
      const index = local.findIndex(item => item.id === updated.id);
      if (index >= 0) {
        local[index] = updated;
      } else {
        local.unshift(updated);
      }
      localStorage.setItem('dwm_ad_submissions', JSON.stringify(local));
      setAdSubmissions(current => current.map(sub => sub.id === updated.id ? updated : sub));
    } catch (e) {}
  };

  const handleStartEdit = (sub: AdSubmission) => {
    if (sub.status === 'rejected' && getAdSubmissionReviewKind(sub) === 'new' && !canResubmitRejectedAd(sub)) return;
    setEditingSubId(sub.id);
    setEditContentLangMode(resolveSubmissionLanguage(sub).mode);
    setEditTitleAr(sub.eventData?.titleAr ?? sub.titleAr ?? '');
    setEditTitleEn(sub.eventData?.titleEn ?? sub.titleEn ?? '');
    setEditDescAr(sub.eventData?.descriptionAr ?? sub.descriptionAr ?? '');
    setEditDescEn(sub.eventData?.descriptionEn ?? sub.descriptionEn ?? '');
    setEditPriceAr(sub.eventData?.priceAr || '');
    setEditPriceEn(sub.eventData?.priceEn || '');
    setEditEventStartTime(sub.eventData?.eventStartTime ?? '');
    setEditEventDate(sub.eventData?.eventDate ? sub.eventData.eventDate.split('T')[0] : '');
    setEditEventEndDate(sub.eventData?.eventEndDate?.slice(0, 10) ?? '');
    setEditEventEndTime(sub.eventData?.eventEndTime ?? '');
    setEditLocationAr(sub.eventData?.location?.nameAr || '');
    setEditLocationEn(sub.eventData?.location?.nameEn || '');
    const publishedContact = findLinkedEvent(sub)?.contact;
    setEditContactPhone(sub.eventData?.contact?.phone ?? publishedContact?.phone ?? '');
    setEditContactWhatsapp(sub.eventData?.contact?.whatsapp ?? publishedContact?.whatsapp ?? '');
    setEditOrganizerName(sub.eventData?.contact?.organizerName || sub.advertiserName || '');
    setEditMediaUrl(sub.eventData?.mediaUrl || sub.mediaUrl || '');
    setEditMediaType(sub.eventData?.mediaType || sub.mediaType || 'image');
  };

  const handleMediaFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const isVideo = file.type.startsWith('video/');
    if (editMediaType === 'image' && isVideo) {
      alert(lang === 'ar' ? 'الرجاء اختيار صورة.' : 'Please select an image.');
      return;
    }
    if (editMediaType === 'video' && !isVideo) {
      alert(lang === 'ar' ? 'الرجاء اختيار فيديو.' : 'Please select a video.');
      return;
    }

    setIsUploadingMedia(true);
    setMediaUploadProgress(10);
    
    try {
      let fileToUpload = file;
      if (editMediaType === 'image') {
        setMediaUploadProgress(30);
        fileToUpload = await compressImage(file);
      }
      
      setMediaUploadProgress(60);
      const url = await uploadLifecycleMedia(fileToUpload, 'ad', editingSubId || undefined);
      
      if (url) {
        setEditMediaUrl(url);
        setMediaUploadProgress(100);
      } else {
        alert(lang === 'ar' ? 'فشل الرفع، يرجى المحاولة مرة أخرى.' : 'Upload failed, please try again.');
      }
    } catch (err) {
      console.error(err);
      alert(lang === 'ar' ? 'حدث خطأ أثناء الرفع.' : 'An error occurred during upload.');
    } finally {
      setTimeout(() => {
        setIsUploadingMedia(false);
        setMediaUploadProgress(0);
      }, 500);
    }
  };

  const handleSaveEdit = async (sub: AdSubmission) => {
    setActionLoading(sub.id);
    try {
      const rejectedSubmission = sub.status === 'rejected' && getAdSubmissionReviewKind(sub) === 'new';
      if (rejectedSubmission && !canResubmitRejectedAd(sub)) throw new Error('AD_RESUBMISSION_CLOSED');
      const oldMediaUrl = sub.eventData?.mediaUrl || sub.mediaUrl;
      const mediaChanged = editMediaUrl && editMediaUrl !== oldMediaUrl;
      const pendingMediaReview = (sub.status === 'pending' || sub.status === 'rejected')
        && getAdSubmissionReviewKind(sub) === 'media-edit';
      // Published content changes must be reviewed before the two records are updated together.
      const stageMediaReview = pendingMediaReview || sub.status === 'approved';
      const stagedEvent = stageMediaReview ? findLinkedEvent(sub) : undefined;
      if (stageMediaReview && !stagedEvent) throw new Error('LINKED_AD_NOT_FOUND');
      const eventData = sub.eventData || stagedEvent || {};
      const schedule = { eventDate: editEventDate ? new Date(editEventDate).toISOString() : eventData.eventDate,
        eventStartTime: editEventStartTime, eventEndDate: editEventEndDate, eventEndTime: editEventEndTime };
      if ((rejectedSubmission || stageMediaReview || sub.status === 'pending') && !hasValidSubmissionEnd(schedule)) {
        alert(lang === 'ar' ? 'حدد تاريخ انتهاء صالحًا قبل إرسال الإعلان للمراجعة.' : 'Enter a valid end date before sending the ad for review.');
        return;
      }
      const location = eventData?.location || stagedEvent?.location;
      const finalOrganizerName = editOrganizerName.trim() || sub.eventData?.contact?.organizerName || sub.advertiserName || '';
      
      let content;
      try {
        content = normalizeAdContent(editContentLangMode, {
          titleAr: editTitleAr, titleEn: editTitleEn, descriptionAr: editDescAr, descriptionEn: editDescEn,
        });
      } catch {
        alert(lang === 'ar' ? 'اختر اللغة وأكمل العنوان والوصف لكل لغة مختارة.' : 'Choose the language and complete its title and description.');
        return;
      }

      const updated: AdSubmission = {
        ...sub,
        ...content,
        mediaUrl: mediaChanged ? editMediaUrl : sub.mediaUrl,
        mediaType: editMediaType,
        retiredMediaUrls: mediaChanged ? retainReplacedMedia({ ...sub, mediaUrl: oldMediaUrl }, editMediaUrl) : sub.retiredMediaUrls,
        previousMediaUrl: pendingMediaReview ? sub.previousMediaUrl : mediaChanged ? oldMediaUrl : sub.previousMediaUrl,
        ...(stageMediaReview ? { status: 'pending', renewalRequest: false, mediaChangeRequest: true } : {}),
        ...(!rejectedSubmission && (stageMediaReview || sub.status === 'pending') ? { submittedAt: new Date().toISOString() } : {}),
        eventData: {
          ...eventData,
          id: sub.eventData?.id,
          eventRef: sub.eventData?.eventRef,
          adSubmissionId: sub.eventData?.adSubmissionId,
          archiveSubmissionId: sub.eventData?.archiveSubmissionId,
          ...content,
          priceAr: editPriceAr || eventData.priceAr,
          priceEn: editPriceEn || eventData.priceEn,
          ...schedule,
          location: location ? {
            ...location,
            nameAr: editLocationAr || location.nameAr,
            nameEn: editLocationEn || location.nameEn,
          } : undefined,
          contact: {
            ...eventData.contact,
            organizerName: finalOrganizerName,
            phone: editContactPhone.trim(),
            whatsapp: editContactWhatsapp.trim(),
          },
          mediaUrl: mediaChanged ? editMediaUrl : eventData.mediaUrl,
          mediaType: editMediaType
        }
      };

      if (stagedEvent && changesEdition(stagedEvent, updated.eventData || {}) && !await triggerConfirm(editionWarning(lang))) return;
      if (rejectedSubmission) {
        await resubmitRejectedAd(sub.id, updated);
        setEditingSubId(null);
        alert(lang === 'ar' ? 'تم إرسال الإعلان للمراجعة مرة أخرى.' : 'Ad submitted for review again.');
        return;
      }
      if (!await saveAdSubmissionToFirestore(updated, sub.submittedAt)) throw new Error('AD_EDIT_NOT_SAVED');
      updateLocalAndState(updated);

      setEditingSubId(null);
      alert(stageMediaReview ? (lang === 'ar' ? 'تم إرسال تعديلات الإعلان للمراجعة. يظل الإعلان المنشور دون تغيير لحين الاعتماد.' : 'Ad changes submitted for review. The published ad stays unchanged until approval.') : (lang === 'ar' ? 'تم حفظ التعديلات على طلب الإعلان.' : 'Ad submission changes saved.'));
    } catch (err) {
      console.error('Error saving edit:', err);
      alert(lang === 'ar' ? 'تعذر حفظ التعديل أو إعادة الإرسال. تحقق من المهلة وحالة الإعلان.' : 'Unable to save or resubmit. Check the deadline and ad status.');
    } finally {
      setActionLoading(null);
    }
  };

  if (!user) {
    return (
      <div className="py-16 px-4 text-center max-w-md mx-auto">
        <div className="flex h-20 w-20 items-center justify-center rounded-3xl bg-amber-500/10 text-[#7d2332] dark:text-[#f4d58d] mx-auto mb-4 border border-amber-500/20 shadow-lg gold-glow">
          <User className="h-10 w-10" />
        </div>
        <h2 className="text-xl font-bold text-[#7d2332] dark:text-[#f4d58d] mb-2">
          {lang === 'ar' ? 'إنشاء حساب أو دخول إلى الحساب' : 'Create Account or Login'}
        </h2>
        <p className="text-sm text-neutral-400 mb-6 leading-relaxed">
          {lang === 'ar'
            ? 'احفظ حفلاتك المفضلة، أدر حجوزات تذاكرك، وتابع أحدث فيديوهات الرقص اللاتيني الحصرية في حسابك الشخصي.'
            : 'Save your favorite salsa nights, manage your bookings, and track exclusive weekly videos.'}
        </p>
        <button
          onClick={onOpenAuth}
 className="w-full rounded-2xl bg-gradient-to-r from-[#5b1220] to-[#8a2636] py-3.5 px-6 text-sm font-bold text-[#f4d58d] hover:from-[#741523] hover:to-[#9a3040] transition-all flex items-center justify-center gap-2"
        >
          <Sparkles className="h-4 w-4 fill-current" />
          <span>{lang === 'ar' ? 'إنشاء حساب أو دخول إلى الحساب' : 'Create Account or Login'}</span>
        </button>
      </div>
    );
  }

  const likedEvents = events.filter(ev => (user.likedEventIds || []).includes(savedKey(ev)) && !(verifiedAdExpiry(ev) <= Date.now()) && eventSupportsLanguage(ev, lang));
  const mySupportMessages = supportMessages.filter(m => user && m.userId === user.id);

  return (
    <div className="relative space-y-6 pb-12" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      {deletion && <AdDeletionDialog state={deletion} ar={ar} showDiagnostics={showDeletionDiagnostics} close={() => setDeletion(null)} />}
      {isAdminView && (
        <div className="sticky top-4 z-50 mb-6 bg-purple-500/90 backdrop-blur-md border border-purple-400 text-slate-900 dark:text-white p-3 rounded-2xl flex items-center justify-between shadow-2xl">
          <div className="flex items-center gap-2 font-bold">
            <ShieldCheck className="w-5 h-5" />
            <span>
              {lang === 'ar' 
                ? `أنت تشاهد الآن ملف (${user.name}) كمسؤول` 
                : `You are viewing ${user.name}'s profile as admin`}
            </span>
          </div>
          {onCloseAdminView && (
            <button
              onClick={onCloseAdminView}
              className="px-4 py-1.5 bg-black/30 hover:bg-black/50 rounded-xl text-sm font-bold transition-colors cursor-pointer"
            >
              {lang === 'ar' ? 'إنهاء المراجعة' : 'Close Review'}
            </button>
          )}
        </div>
      )}

      {previewHost && !isAdminView && contextUser?.isAdmin && <a href={bronzeLink(lang)} className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#ce8051] bg-[#421322] px-5 py-4 font-bold text-[#ffdbab]">
        {ar?'عضويتي في CityEve Elite':'My CityEve Elite membership'}
        <span className="text-xs">{ar?'معاينة برونزية':'Bronze preview'}</span>
      </a>}
      {/* Profile Header Card */}
      <motion.div
        initial={{ opacity: 0, y: 15 }}
        animate={{ opacity: 1, y: 0 }}
        className="relative overflow-hidden rounded-2xl border border-[#d4af67]/45 bg-[#fffaf0] dark:border-[#d4af67]/25 dark:bg-neutral-900 p-4 shadow-sm sm:p-5"
      >
        <div className="absolute -top-20 end-0 w-40 h-40 bg-[#d4af67]/15 blur-3xl rounded-full pointer-events-none" />
        
        <div className="relative flex flex-col items-center gap-4 sm:flex-row sm:items-start">
          <div className="flex shrink-0 flex-col items-center gap-2">
            <div 
              className="relative group cursor-pointer" 
              onClick={() => { if (!isAdminView) setShowAvatarPicker(!showAvatarPicker) }}
            >
              <img
                src={user.avatar || DEFAULT_NEUTRAL_AVATAR}
                alt={user.name}
                className="h-20 w-20 rounded-full border-4 border-white object-cover shadow-md ring-1 ring-slate-200 transition-transform group-hover:scale-105 group-hover:ring-amber-400 dark:border-neutral-900 dark:ring-white/10 sm:h-24 sm:w-24"
              />
              {!isAdminView && (
                <div className="absolute inset-0 rounded-full bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                  <span className="text-white text-xs font-bold">{lang === 'ar' ? 'تعديل' : 'Edit'}</span>
                </div>
              )}
            </div>
            {!isAdminView && (
              <button 
                onClick={() => setShowAvatarPicker(!showAvatarPicker)}
                className="text-xs font-semibold text-[#7d2332] dark:text-[#f4d58d] underline-offset-4 hover:underline transition-all"
              >
                {lang === 'ar' ? 'تغيير الصورة' : 'Change Photo'}
              </button>
            )}
          </div>

          <div className="flex w-full flex-1 flex-col items-center text-center sm:items-start sm:text-start">
            <div className="mb-1 flex flex-col items-center gap-2 sm:flex-row sm:items-start sm:gap-3">
              <h2 className="text-2xl font-extrabold tracking-tight text-[#7d2332] dark:text-[#f4d58d] sm:text-3xl break-words max-w-full">{user.name}</h2>
              {user.isAdmin ? (
                <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-600 dark:border-white/10 dark:bg-neutral-800 dark:text-neutral-300">
                  {lang === 'ar' ? 'مدير المنصة (Admin)' : 'PLATFORM ADMIN'}
                </span>
              ) : user.accountTier === 'vip' ? (
                <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-600 dark:border-white/10 dark:bg-neutral-800 dark:text-neutral-300">
                  <span>👑</span>
                  <span>{lang === 'ar' ? 'عضوية VIP' : 'VIP MEMBER'}</span>
                </span>
              ) : user.accountTier === 'featured' ? (
                <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-600 dark:border-white/10 dark:bg-neutral-800 dark:text-neutral-300">
                  <span>🌟</span>
                  <span>{lang === 'ar' ? 'حساب مميز' : 'FEATURED MEMBER'}</span>
                </span>
              ) : (
                <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-600 dark:border-white/10 dark:bg-neutral-800 dark:text-neutral-300">
                  <span>🟢</span>
                  <span>{lang === 'ar' ? 'حساب مجاني' : 'FREE MEMBER'}</span>
                </span>
              )}

              {user.requestedTier && user.requestedTier !== user.accountTier && (
                <span className="rounded-lg bg-amber-500/10 px-2.5 py-1 text-[11px] font-bold text-[#7d2332] dark:text-[#f4d58d] border border-amber-500/30 flex items-center gap-1.5 animate-pulse">
                  <span>⏳</span>
                  <span>
                    {lang === 'ar' 
                      ? `طلب ترقية (${user.requestedTier === 'vip' ? 'حساب VIP' : 'حساب مميز'}) قيد التأكيد والدفع`
                      : `Upgrade Request (${user.requestedTier.toUpperCase()}) Pending Payment & Admin Approval`}
                  </span>
                </span>
              )}
            </div>

            {reference && (
              <div data-cityeve-account-reference dir="ltr" className="mb-2.5 w-fit rounded-[10px] border border-amber-500/35 bg-amber-500/10 px-3 py-1.5 font-mono text-[13px] font-extrabold tracking-wide text-amber-800 dark:text-amber-400">
                {ar ? 'رقم حسابك' : 'Your account number'}: {reference}
              </div>
            )}
            {showWallet && (
              <>
                <div data-cityeve-marketer-status className={`mb-1.5 w-fit rounded-xl border px-3 py-2 text-[13px] font-extrabold ${
                  status === 'active' ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
                  : status === 'paused' ? 'border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-400'
                  : 'border-red-500/35 bg-red-500/10 text-red-800 dark:text-red-400'}`}>
                  {status === 'active'
                    ? (ar ? '✓ أنت الآن مسوّق معتمد في CityEve' : '✓ You’re now a verified CityEve marketer')
                    : status === 'paused'
                      ? (ar ? 'حساب التسويق موقوف مؤقتًا' : 'Marketing account temporarily paused')
                      : (ar ? 'حساب التسويق موقوف نهائيًا' : 'Marketing account permanently inactive')}
                </div>
                <div data-cityeve-marketer-hint className="mb-2.5 text-[11px] font-semibold text-neutral-600 dark:text-neutral-400">
                  {status === 'active'
                    ? (ar ? 'يمكنك الآن استخدام كودك التسويقي ومتابعة أرباحك من قسم المحفظة.' : 'You can now use your marketing code and track earnings from My Wallet.')
                    : (ar ? 'يمكنك فتح محفظتك لمعرفة حالة الرصيد وقرار الإدارة.' : 'Open My Wallet to review your balance status and the administration decision.')}
                </div>
              </>
            )}

            <div className="mb-3 flex flex-col items-center gap-1 text-xs text-slate-500 dark:text-neutral-400 sm:flex-row sm:items-start sm:gap-3">
              <span>{user.email}</span>
              <span className="hidden sm:inline text-slate-500 dark:text-neutral-600">•</span>
              <span dir="ltr">{user.phone}</span>
            </div>

            {(user.favoriteStyles || []).length > 0 && (
              <p className="mb-4 text-xs text-slate-500 dark:text-neutral-400">
                {lang === 'ar' ? `الأنماط المفضلة: ${(user.favoriteStyles || []).join(' • ')}` : `Favorite styles: ${(user.favoriteStyles || []).join(' • ')}`}
              </p>
            )}

            {/* Quick Actions or Avatar Picker */}
            <AnimatePresence mode="wait">
              {!showAvatarPicker ? (
                <motion.div
                  key="quick-actions"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className="flex flex-wrap items-center justify-center sm:justify-start gap-3 w-full border-t border-slate-200/80 dark:border-white/5 pt-5 overflow-hidden"
                >
                  {!isAdminView && (
                    <button
                      onClick={handleOpenEditProfile}
                      className="flex flex-1 min-h-11 items-center justify-center gap-2 rounded-xl border border-[#b08d57]/40 bg-white/80 text-[#6b101c] hover:bg-[#FBF3E2] dark:border-[#d4af67]/30 dark:bg-neutral-900 dark:text-[#f4d58d] dark:hover:bg-[#42030A] px-4 py-2.5 text-sm font-bold transition-all sm:flex-none"
                    >
                      <Edit3 className="h-4 w-4" />
                      <span>{lang === 'ar' ? 'تعديل البيانات' : 'Edit Profile'}</span>
                    </button>
                  )}

                  {!isAdminView && (
                    <button
                      onClick={logoutUser}
                      className="w-full sm:w-auto mt-2 sm:mt-0 sm:ms-auto flex items-center justify-center gap-2 rounded-xl bg-red-500/10 border border-red-500/20 px-5 py-2.5 text-sm font-bold text-red-700 dark:text-red-400 hover:bg-red-500/20 hover:text-red-800 dark:hover:text-red-300 transition-all"
                    >
                      <LogOut className="h-4 w-4" />
                      <span>{lang === 'ar' ? 'تسجيل الخروج' : 'Logout'}</span>
                    </button>
                  )}
                </motion.div>
              ) : (
                <motion.div
                  key="avatar-picker"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className="w-full border-t border-slate-200 dark:border-white/10 pt-5 flex flex-col items-center sm:items-start gap-3 overflow-hidden"
                >
                  <div className="flex items-center justify-between w-full mb-2">
                    <span className="text-xs font-mono text-[#7d2332] dark:text-[#f4d58d] font-bold flex items-center gap-1.5">
                      <Sparkles className="h-3.5 w-3.5 text-[#7d2332] dark:text-[#f4d58d]" />
                      {lang === 'ar' ? 'اختر أيقونة لملفك الشخصي:' : 'Select a Profile Avatar:'}
                    </span>
                    <button onClick={() => setShowAvatarPicker(false)} className="text-xs text-slate-500 dark:text-neutral-400 hover:text-white px-2 py-1 rounded-md bg-slate-100 dark:bg-neutral-800 border border-slate-200 dark:border-white/10">✕ {lang === 'ar' ? 'إغلاق' : 'Close'}</button>
                  </div>
              <div className="flex flex-wrap items-center gap-3">
                {GENDER_NEUTRAL_AVATARS.map((av, idx) => (
                  <button
                    key={idx}
                    onClick={() => {
                      updateUserAvatar(av);
                      setShowAvatarPicker(false);
                    }}
                    className={`rounded-2xl overflow-hidden border-2 transition-all p-1 cursor-pointer ${
                      user.avatar === av ? 'border-amber-400 shadow-xl gold-glow scale-110 bg-amber-500/20' : 'border-slate-200 dark:border-white/10 hover:border-white/40 bg-white dark:bg-neutral-950 opacity-70 hover:opacity-100'
                    }`}
                    title={`Avatar Option ${idx + 1}`}
                  >
                    <img src={av} alt={`Option ${idx + 1}`} className="h-14 w-14 rounded-xl object-cover" />
                  </button>
                ))}
              </div>

              {/* Upload Photo from Device inside Profile View */}
              <div className="w-full mt-2 flex flex-col gap-2">
                <div className="w-full flex items-center justify-between bg-white dark:bg-neutral-950 p-3 rounded-2xl border border-slate-200 dark:border-white/10">
                  <div className="flex items-center gap-2">
                    {uploadingImage ? (
                      <Loader2 className="h-4 w-4 text-[#7d2332] dark:text-[#f4d58d] animate-spin" />
                    ) : (
                      <Camera className="h-4 w-4 text-[#7d2332] dark:text-[#f4d58d]" />
                    )}
                    <span className="text-xs text-slate-600 dark:text-neutral-300 font-mono">
                      {uploadingImage 
                        ? (lang === 'ar' ? 'جاري الضغط والرفع...' : 'Compressing & Uploading...')
                        : (lang === 'ar' ? 'أو ارفع صورة من الجهاز/الكاميرا:' : 'Or upload from device/camera:')}
                    </span>
                  </div>
                  <label className={`cursor-pointer rounded-xl px-3.5 py-1.5 text-xs font-bold transition-all flex items-center gap-1.5 ${uploadingImage ? 'bg-slate-100 dark:bg-neutral-800 text-slate-400 dark:text-neutral-500 border-neutral-700 pointer-events-none' : 'bg-gradient-to-r from-amber-500/20 to-amber-600/20 text-[#7d2332] dark:text-[#f4d58d] hover:bg-amber-500/30 border border-amber-500/40'}`}>
                    <span>{lang === 'ar' ? 'اختر ملف / تصوير' : 'Choose File / Capture'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleProfilePhotoUpload}
                      className="hidden"
                      disabled={uploadingImage}
                    />
                  </label>
                </div>
                {uploadingImage && (
                  <div className="w-full h-1 bg-slate-100 dark:bg-neutral-800 rounded-full overflow-hidden">
                    <motion.div 
                      className="h-full bg-amber-500"
                      initial={{ width: "0%" }}
                      animate={{ width: "90%" }}
                      transition={{ duration: 2, ease: "easeInOut" }}
                    />
                  </div>
                )}
              </div>
            </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </motion.div>


      {/* Sticky Modern Tab Bar */}
      <div className="sticky top-0 z-40 mb-6 rounded-2xl border border-[#d4af67]/45 bg-[#fffaf0]/95 p-2 shadow-sm backdrop-blur-md dark:border-[#d4af67]/25 dark:bg-[#42030A]/95 sm:p-3">
        <div className={`grid grid-cols-2 gap-2 ${showWallet ? "md:grid-cols-5" : "md:grid-cols-4"}`}>
          <button
            onClick={() => setActiveSection('booked')}
                  className={`min-w-0 flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-2 py-2.5 text-xs font-bold transition-all sm:text-sm focus-visible:outline-2 focus-visible:outline-[#b08d57] ${activeSection === 'booked' || activeSection === 'overview' ? 'bg-[#5b1220] text-[#f4d58d] border border-[#b08d57] shadow-sm dark:bg-[#78101F]' : 'border border-[#b08d57]/40 bg-white/80 text-[#6b101c] hover:bg-[#FBF3E2] dark:border-[#d4af67]/30 dark:bg-neutral-900 dark:text-[#f4d58d] dark:hover:bg-[#42030A]'}`}
          >
            <Ticket className="h-4 w-4" />
            <span>{lang === 'ar' ? 'تذاكري وحجوزاتي' : 'Bookings'}</span>
            <span className={`ms-0.5 shrink-0 rounded-full px-1.5 py-0.5 text-[10px] ${activeSection === 'booked' || activeSection === 'overview' ? 'bg-white/15 text-[#f4d58d]' : 'bg-[#d4af67]/15'}`}>{activeBookings.length}</span>
          </button>
          
          <button
            onClick={() => setActiveSection('liked')}
            className={`min-w-0 flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-2 py-2.5 text-xs font-bold transition-all sm:text-sm focus-visible:outline-2 focus-visible:outline-[#b08d57] ${activeSection === 'liked' ? 'bg-[#5b1220] text-[#f4d58d] border border-[#b08d57] shadow-sm dark:bg-[#78101F]' : 'border border-[#b08d57]/40 bg-white/80 text-[#6b101c] hover:bg-[#FBF3E2] dark:border-[#d4af67]/30 dark:bg-neutral-900 dark:text-[#f4d58d] dark:hover:bg-[#42030A]'}`}
          >
            <Star className="h-4 w-4" />
            <span>{lang === 'ar' ? 'المفضلة' : 'Favorites'}</span>
            <span className={`ms-0.5 shrink-0 rounded-full px-1.5 py-0.5 text-[10px] ${activeSection === 'liked' ? 'bg-white/15 text-[#f4d58d]' : 'bg-[#d4af67]/15'}`}>{likedEvents.length}</span>
          </button>
          
          <button
            onClick={() => setActiveSection('ads')}
            className={`min-w-0 flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-2 py-2.5 text-xs font-bold transition-all sm:text-sm focus-visible:outline-2 focus-visible:outline-[#b08d57] ${activeSection === 'ads' ? 'bg-[#5b1220] text-[#f4d58d] border border-[#b08d57] shadow-sm dark:bg-[#78101F]' : 'border border-[#b08d57]/40 bg-white/80 text-[#6b101c] hover:bg-[#FBF3E2] dark:border-[#d4af67]/30 dark:bg-neutral-900 dark:text-[#f4d58d] dark:hover:bg-[#42030A]'}`}
          >
            <FileText className="h-4 w-4" />
            <span>{lang === 'ar' ? 'إعلاناتي' : 'My Ads'}</span>
            <span className={`ms-0.5 shrink-0 rounded-full px-1.5 py-0.5 text-[10px] ${activeSection === 'ads' ? 'bg-white/15 text-[#f4d58d]' : 'bg-[#d4af67]/15'}`}>{myUserAdSubmissions.length}</span>
          </button>

          <button
            onClick={() => setActiveSection('support')}
            className={`min-w-0 flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-2 py-2.5 text-xs font-bold transition-all sm:text-sm focus-visible:outline-2 focus-visible:outline-[#b08d57] ${activeSection === 'support' ? 'bg-[#5b1220] text-[#f4d58d] border border-[#b08d57] shadow-sm dark:bg-[#78101F]' : 'border border-[#b08d57]/40 bg-white/80 text-[#6b101c] hover:bg-[#FBF3E2] dark:border-[#d4af67]/30 dark:bg-neutral-900 dark:text-[#f4d58d] dark:hover:bg-[#42030A]'}`}
          >
            <MessageSquare className="h-4 w-4" />
            <span>{lang === 'ar' ? 'الدعم الفني' : 'Support'}</span>
            <span className={`ms-0.5 shrink-0 rounded-full px-1.5 py-0.5 text-[10px] ${activeSection === 'support' ? 'bg-white/15 text-[#f4d58d]' : 'bg-[#d4af67]/15'}`}>{mySupportMessages.length}</span>
          </button>

          {showWallet && (
            <button type="button" data-cityeve-wallet-tab
              onClick={() => window.dispatchEvent(new CustomEvent('OPEN_MARKETER_WALLET'))}
              className="col-span-2 flex min-h-11 items-center justify-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/15 px-2 py-2.5 text-xs font-bold text-emerald-800 hover:bg-emerald-500 hover:text-neutral-950 dark:text-emerald-400 sm:text-sm md:col-span-1">
              <span aria-hidden="true">💰</span><span data-cityeve-wallet-label>{ar ? 'محفظتي' : 'My Wallet'}</span>
            </button>
          )}
        </div>
      </div>

      <div className="space-y-6">

      {activeSection === 'ads' && (
      <div className="rounded-2xl border border-[#d4af67]/45 bg-[#fffaf0] dark:border-[#d4af67]/25 dark:bg-neutral-900 p-4 sm:p-6 shadow-sm space-y-5">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-slate-200 dark:border-white/10 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#5b1220] text-[#f4d58d] border border-[#b08d57]/60 shrink-0">
              <FileText className="h-6 w-6 stroke-[2.5]" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-lg sm:text-xl font-extrabold text-[#7d2332] dark:text-[#f4d58d]">
                  {lang === 'ar' ? `إعلاناتي (${myUserAdSubmissions.length})` : `My Ads (${myUserAdSubmissions.length})`}
                </h3>
              </div>
              <p className="text-xs text-slate-600 dark:text-neutral-300 mt-1 leading-relaxed">
                {lang === 'ar'
                  ? 'يبقى الإعلان المنتهي في حسابك لمدة 15 يومًا لتقديم طلب التجديد.'
                  : 'Expired ads stay in your account during the 15-day renewal window.'}
              </p>
            </div>
          </div>
          
          <div className="flex w-full sm:w-auto items-center gap-2 flex-wrap">
            {contextUser?.isAdmin && (
              <button
                type="button"
                onClick={handleCleanUpClutter}
                className="flex min-h-11 items-center gap-2 rounded-xl border border-[#b08d57]/40 bg-white/80 text-[#6b101c] hover:bg-[#FBF3E2] dark:border-[#d4af67]/30 dark:bg-neutral-900 dark:text-[#f4d58d] dark:hover:bg-[#42030A] px-3 py-2.5 text-xs font-bold transition-all cursor-pointer"
                title={lang === 'ar' ? 'قراءة عدد الطلبات بدون وسائط فقط' : 'Read count of submissions without media'}
              >
                <Info className="h-4 w-4 shrink-0" />
                <span>{lang === 'ar' ? 'فحص الطلبات بدون وسائط' : 'Check submissions without media'}</span>
              </button>
            )}

            {!isAdminView && myUserAdSubmissions.length > 0 && (
              <button
                type="button"
                disabled={!!deletion || !!actionLoading}
                onClick={() => void handleDeleteAds()}
                className="flex items-center gap-2 rounded-xl bg-red-600/10 border border-red-500/30 px-3 py-2.5 text-xs font-bold text-red-700 dark:text-red-400 hover:bg-red-600 hover:text-white transition-all cursor-pointer shadow-md"
                title={lang === 'ar' ? 'حذف الإعلانات غير المنشورة المؤهلة فقط' : 'Delete eligible unpublished ads only'}
              >
                <Trash2 className="h-4 w-4" />
                <span>{lang === 'ar' ? 'حذف الكل' : 'Delete All'}</span>
              </button>
            )}

            {!isAdminView && (
              <button
                type="button"
                onClick={() => onOpenCreateModal()}
 className="flex min-h-11 w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#5b1220] to-[#8a2636] text-[#f4d58d] border border-[#b08d57]/60 hover:from-[#741523] hover:to-[#9a3040] px-4 py-2.5 text-sm font-extrabold shadow-sm transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b08d57]"
              >
                <PlusCircle className="h-5 w-5 shrink-0" />
                <span>{lang === 'ar' ? 'إضافة إعلان' : 'Post an Ad'}</span>
              </button>
            )}
          </div>
        </div>

        {myUserAdSubmissions.length === 0 ? (
          <div className="rounded-2xl border border-[#d4af67]/35 bg-white/70 dark:bg-neutral-950/50 dark:border-[#d4af67]/20 p-6 sm:p-8 text-center">
            <FileText className="mx-auto mb-3 h-9 w-9 text-[#7d2332] dark:text-[#f4d58d]" />
            <p className="text-sm font-bold text-[#7d2332] dark:text-[#f4d58d]">{lang === 'ar' ? 'لا توجد إعلانات حتى الآن' : 'No ads yet'}</p>
            {!isAdminView && <p className="mt-1 text-xs text-[#765c54] dark:text-neutral-300">{lang === 'ar' ? 'أضف إعلانك الأول وتابع حالته من هنا.' : 'Post your first ad and track its status here.'}</p>}
          </div>
        ) : (
          <div className="space-y-4">
            {myUserAdSubmissions.map((sub) => {
              const linkedEvent = findLinkedEvent(sub);
              const adType: unknown = sub.adType ?? sub.eventData?.adType ?? linkedEvent?.adType;
              const typeLabels = lang === 'ar'
                ? { free: 'إعلان مجاني', standard: 'إعلان مميز', vip: 'إعلان VIP' }
                : { free: 'Free ad', standard: 'Featured ad', vip: 'VIP ad' };
              const adTypeLabel = adType === 'free' || adType === 'standard' || adType === 'vip'
                ? typeLabels[adType]
                : (lang === 'ar' ? 'نوع الإعلان غير مسجل' : 'Ad type not recorded');
              const duration = sub.pricing?.days ?? linkedEvent?.adDurationDays ?? sub.eventData?.adDurationDays;
              const cost = adType === 'free' ? 0 : sub.pricing?.total ?? sub.amount;
              const expiresAt = verifiedAdExpiry(linkedEvent, linkedEvent?.id, sub, sub.id);
              const renewal = getAdLifecycle(expiresAt, renewalNow);
              const state = getAdSubmissionState(sub, linkedEvent, renewalNow);
              const hasVerifiedDisplayEnd = eventsVerified && Number.isFinite(expiresAt)
                && (state === 'active' || state === 'expired');
              const displayEndText = hasVerifiedDisplayEnd ? renewalDateFormat.format(expiresAt)
                : state === 'pending' && !linkedEvent ? (lang === 'ar' ? 'يُحدد عند النشر' : 'Set at publication')
                : eventsVerified && state === 'paused' ? (lang === 'ar' ? 'العرض موقوف' : 'Display paused')
                : (lang === 'ar' ? 'موعد انتهاء العرض غير مؤكد' : 'Display end unverified');
              const isExpired = state === 'expired';
              const renewalPending = Boolean(linkedEvent?.renewalRequestId);
              const canRenew = !isAdminView && Boolean(onOpenRenewal && linkedEvent)
                && renewal.phase === 'renewal' && !linkedEvent?.renewalFormSubmitted && !isAdPurgeLocked(linkedEvent)
                && !isExclusiveAd(linkedEvent);
              const adAction = !isAdminView && sub.advertiserId === user?.id && eventsVerified
                ? advertiserAdAction(sub, linkedEvent, renewalNow) : null;
              const canDiscard = adAction === 'discard';
              const advertiserPaused = Boolean(linkedEvent?.advertiserPausedAt);
              const canSetPause = !isExclusiveAd(linkedEvent)
                && (adAction === 'pause' || adAction === 'resume');
              const submissionDate = [sub.submittedAt, sub.reviewedAt, linkedEvent?.uploadDate, sub.eventData?.uploadDate]
                .map(dateMillis).find(Number.isFinite);
              const statusText = state === 'paused' && advertiserPaused
                ? (lang === 'ar' ? 'أوقف المعلن العرض' : 'Paused by advertiser')
                : eventsVerified || ['pending', 'rejected'].includes(state) ? adStateLabel(state, lang)
                : (lang === 'ar' ? 'حالة النشر قيد التحقق' : 'Publication status unconfirmed');
              const rejectedSubmission = sub.status === 'rejected' && getAdSubmissionReviewKind(sub) === 'new' && !linkedEvent;
              const rejectedDeadline = rejectedSubmission ? rejectionDeadline(sub) : NaN;
              const canResubmit = rejectedSubmission && !isAdminView && canResubmitRejectedAd(sub, renewalNow);
              const isEditing = editingSubId === sub.id && (!rejectedSubmission || canResubmit);
              const associatedEvent = linkedEvent;
              const attendanceEnabled = canManageAdAttendance(sub, associatedEvent);
              const eventReference = associatedEvent?.eventRef ?? sub.eventRef;

              return (
                <motion.div
                  key={sub.id}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className={`rounded-2xl border p-5 sm:p-6 transition-all ${
                    isExpired
                      ? 'border-amber-500/60 bg-slate-50 dark:bg-neutral-900 dark:bg-gradient-to-r dark:from-neutral-900 dark:via-neutral-900/90 dark:to-amber-950/30 shadow-xl'
                      : state === 'active'
                      ? 'border-emerald-500/40 bg-white/95 dark:bg-neutral-900/80'
                      : state === 'pending' || state === 'paused' || state === 'unknown'
                      ? 'border-amber-500/40 bg-white/95 dark:bg-neutral-900/80'
                      : 'border-red-500/30 bg-white/90 dark:bg-neutral-900/60'
                  }`}
                >
                  <div
                    className="flex justify-between items-center cursor-pointer select-none"
                    onClick={() => {
                      if (expandedSubId === sub.id) {
                        setExpandedSubId(null);
                        setEditingSubId(null);
                      } else {
                        setExpandedSubId(sub.id);
                      }
                    }}
                  >
                    <div className="flex flex-col gap-2">
                      <h3 className="text-lg font-black text-slate-900 dark:text-white">
                        {lang === 'ar' ? (sub.eventData?.titleAr || sub.titleAr) : (sub.eventData?.titleEn || sub.titleEn)}
                      </h3>
                      <div className="flex items-center gap-2 flex-wrap text-[10px] sm:text-xs">
                        <span className="text-[#7d2332] dark:text-[#f4d58d] font-mono font-bold">
                          #{sub.invoiceNumber}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full font-bold uppercase ${
                          isExpired ? 'bg-amber-500 text-neutral-950' :
                          state === 'active' ? 'bg-emerald-500 text-neutral-950' :
                          state === 'pending' || state === 'paused' || state === 'unknown' ? 'bg-amber-400 text-neutral-950' : 'bg-red-500 text-slate-900 dark:text-white'
                        }`}>
                          {statusText}
                        </span>
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 font-bold text-slate-800 dark:bg-neutral-800 dark:text-neutral-100">
                          {adTypeLabel}
                        </span>
                        {eventReference && (
                          <span className="text-[#7d2332] dark:text-[#f4d58d] font-mono font-bold">
                            {lang === 'ar' ? `المرجعي: ${eventReference}` : `Ref: ${eventReference}`}
                          </span>
                        )}
                      </div>
                    </div>
                    
                    <div className="flex items-center gap-2 ml-4 rtl:mr-4 rtl:ml-0 shrink-0">
                      <div className="bg-slate-100/80 dark:bg-neutral-800/50 p-2 rounded-xl">
                        <ChevronDown className={`w-5 h-5 text-slate-500 dark:text-neutral-400 transition-transform ${expandedSubId === sub.id ? 'rotate-180' : ''}`} />
                      </div>
                    </div>
                  </div>

                  {rejectedSubmission && <section className="mt-4 space-y-2 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-950 dark:border-rose-800 dark:bg-rose-950/20 dark:text-rose-100">
                    {sub.rejectionReason && !sub.rejectionFinal && <>
                      <p><strong>{lang === 'ar' ? 'سبب الرفض: ' : 'Rejection reason: '}</strong><span className="break-words" dir="auto">{sub.rejectionReason}</span></p>
                      <p>{lang === 'ar' ? 'محاولات إعادة الإرسال المتبقية: ' : 'Remaining resubmissions: '}{Math.max(0, maxAdResubmissions - adResubmissionCount(sub))} / {maxAdResubmissions}</p>
                      <p>{lang === 'ar' ? 'تكرار الرفض أكثر من ثلاث مرات أو إعادة إنشاء نفس الإعلان دون إصلاح سبب الرفض قد يؤدي إلى إيقاف حسابك.' : 'Repeated rejection or recreating the same ad without correcting the reason may lead to account suspension.'}</p>
                    </>}
                    {Number.isFinite(rejectedDeadline) && <p>{rejectedDeadline > renewalNow
                      ? (lang === 'ar' ? 'المدة المتبقية قبل الحذف النهائي: ' : 'Time remaining before permanent deletion: ') + formatRenewalCountdown(rejectedDeadline, renewalNow, lang)
                      : (lang === 'ar' ? 'انتهت مهلة الإعلان المرفوض.' : 'The rejected ad deadline has passed.')}</p>}
                    {canResubmit && <button type="button" onClick={() => { setExpandedSubId(sub.id); handleStartEdit(sub); }}
                      className="min-h-10 w-full rounded-lg bg-[#5b1220] hover:bg-[#8a2636] px-4 py-2 font-semibold text-white sm:w-auto">{lang === 'ar' ? 'تعديل الإعلان وإعادة إرساله للمراجعة' : 'Edit and resubmit for review'}</button>}
                  </section>}
                  <AnimatePresence>
                    {eventsVerified && isExpired && (
                      <section aria-label={lang === 'ar' ? 'مهلة طلب التجديد' : 'Renewal window'}
                        className="mt-4 space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-700/60 dark:bg-amber-950/30 dark:text-amber-100">
                        {renewalPending ? <p role="status" className="font-bold">
                          {lang === 'ar' ? 'طلب التجديد قيد مراجعة الإدارة — تم تعليق الحذف لحين مراجعة طلبك'
                            : 'Renewal request under admin review — deletion is on hold until a decision is made.'}
                        </p> : renewal.phase === 'renewal' && !isAdPurgeLocked(linkedEvent) ? <>
                          <p>{lang === 'ar' ? 'تنتهي مهلة طلب تجديد هذا الإعلان في:' : 'The renewal window for this ad ends at:'}</p>
                          <time dateTime={new Date(renewal.deadline).toISOString()} className="block font-semibold">
                            {renewalDateFormat.format(renewal.deadline)}
                          </time>
                          <p className="text-lg font-bold tabular-nums">{formatRenewalCountdown(renewal.deadline, renewalNow, lang)}</p>
                          <p>{lang === 'ar' ? 'بعد انتهاء مهلة التجديد، سيتم حذف الإعلان وجميع بياناته ووسائطه نهائيًا، ولن يمكن استعادته'
                            : 'After the renewal window ends, the ad and all its data and media will be permanently deleted and cannot be restored.'}</p>
                        </> : <p>{renewal.phase === 'unknown'
                          ? (lang === 'ar' ? 'تعذّر التحقق من مهلة هذا الإعلان.' : 'The renewal deadline for this ad could not be verified.')
                          : (lang === 'ar' ? 'انتهت مهلة طلب التجديد.' : 'The renewal window has ended.')}</p>}
                        {canRenew && linkedEvent && <button type="button"
                          onClick={() => onOpenRenewal?.({ submission: sub, event: linkedEvent })}
                          className="min-h-10 w-full rounded-lg bg-[#5b1220] hover:bg-[#8a2636] px-4 py-2 font-bold text-white sm:w-auto">
                          {renewalPending
                            ? (lang === 'ar' ? 'استكمال طلب التجديد' : 'Complete renewal request')
                            : (lang === 'ar' ? 'طلب تجديد الإعلان' : 'Request ad renewal')}
                        </button>}
                      </section>
                    )}

                    {expandedSubId === sub.id && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        className="overflow-hidden"
                      >
                        <div className="pt-4 mt-4 border-t border-slate-200 dark:border-white/10">

                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-slate-200 dark:border-white/10 pb-4 mb-4">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span className="px-3 py-1 rounded-xl bg-slate-100 dark:bg-neutral-800 text-[#7d2332] dark:text-[#f4d58d] font-mono text-xs font-bold border border-slate-200 dark:border-white/10">
                        {sub.invoiceNumber}
                      </span>
                      {eventReference && (
                        <span className="px-3 py-1 rounded-xl bg-[#FBF3E2] dark:bg-[#42030A]/50 text-[#7d2332] dark:text-[#f4d58d] font-mono text-xs font-black border border-[#d4af67]/40">
                          {lang === 'ar' ? `الرقم المرجعي: ${eventReference}` : `Ref No: ${eventReference}`}
                        </span>
                      )}
                      
                      {sub.status === 'approved' && associatedEvent && attendanceEnabled && (
                        <button
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            if (associatedEvent) setAttendanceEventId(associatedEvent.id);
                            setAttendanceSub(sub);
                          }}
                          type="button" className="relative z-50 px-3 py-1 rounded-xl bg-emerald-500/20 text-emerald-400 text-xs font-bold border border-emerald-500/30 hover:bg-emerald-500/30 transition-colors flex items-center gap-1.5 cursor-pointer shadow-sm"
                        >
                          <Users className="w-3.5 h-3.5" />
                          {lang === 'ar' ? 'الحضور الفعلي' : 'Actual Attendance'}
                        </button>
                      )}
                      <span className={`text-xs px-3 py-1 rounded-full font-extrabold uppercase ${
                        isExpired ? 'bg-amber-500 text-neutral-950' :
                        state === 'active' ? 'bg-emerald-500 text-neutral-950' :
                        state === 'pending' || state === 'paused' || state === 'unknown' ? 'bg-amber-400 text-neutral-950' : 'bg-red-500 text-slate-900 dark:text-white'
                      }`}>
                        {statusText}
                      </span>
                      {sub.renewalCount && sub.renewalCount > 0 ? (
                        <span className="text-[11px] px-2.5 py-0.5 rounded-md bg-white/10 text-slate-600 dark:text-neutral-300 font-mono">
                          {lang === 'ar' ? `تجديدات سابقة: ${sub.renewalCount}` : `Renewals: ${sub.renewalCount}`}
                        </span>
                      ) : null}
                    </div>

                    <div className="text-xs text-slate-500 dark:text-neutral-400 font-mono flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5 text-[#7d2332] dark:text-[#f4d58d]" />
                      <span>{submissionDate === undefined
                        ? (lang === 'ar' ? 'التاريخ غير متاح' : 'Date unavailable')
                        : new Date(submissionDate).toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-US')}</span>
                    </div>
                  </div>

                  {/* Ad Details or Editing Form */}
                  {isEditing ? (
                    <div className="space-y-4 mb-5 p-4 rounded-2xl bg-white dark:bg-neutral-950 border border-amber-500/40">
                      <h4 className="text-sm font-bold text-[#7d2332] dark:text-[#f4d58d] flex items-center gap-2">
                        <Edit3 className="h-4 w-4" />
                        <span>{lang === 'ar' ? 'تعديل بيانات الإعلان' : 'Edit Ad Details'}</span>
                      </h4>

                      {sub.eventRef && (
                        <div className="mb-2 p-3 rounded-xl border border-[#d4af67]/40 bg-[#d4af67]/10">
                          <label className="text-xs font-bold text-[#7d2332] dark:text-[#f4d58d] block mb-1">
                            {lang === 'ar' ? 'كود الحدث (الرقم المرجعي)' : 'Event Code (Reference)'}
                          </label>
                          <input
                            disabled
                            type="text"
                            value={sub.eventRef}
                            className="w-full rounded-xl bg-white/90 dark:bg-neutral-900/50 border border-[#d4af67]/40 px-3.5 py-2 text-[#7d2332] dark:text-[#f4d58d] font-mono font-bold select-all focus:outline-none opacity-80 cursor-not-allowed"
                          />
                        </div>
                      )}
                      <AdLanguageSelect lang={lang} value={editContentLangMode} onChange={setEditContentLangMode} />
                      {editContentLangMode !== 'en' && (
                      <div>
                        <label className="text-xs text-slate-500 dark:text-neutral-400 block mb-1">{lang === 'ar' ? 'عنوان الإعلان (بالعربية)' : 'Title (Arabic)'}</label>
                        <input
                          type="text"
                          autoComplete="off"
                          autoCorrect="off"
                          spellCheck={false}
                          maxLength={180}
                          value={editTitleAr}
                          onChange={e => setEditTitleAr(e.target.value)}
                          className="w-full rounded-xl bg-slate-50 dark:bg-neutral-900 border border-slate-200 dark:border-white/10 px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:border-[#b08d57] focus:outline-none"
                        />
                      </div>
                      )}
                      {editContentLangMode !== 'ar' && (
                      <div>
                        <label className="text-xs text-slate-500 dark:text-neutral-400 block mb-1">{lang === 'ar' ? 'عنوان الإعلان (بالإنجليزية)' : 'Title (English)'}</label>
                        <input
                          type="text"
                          autoComplete="off"
                          autoCorrect="off"
                          spellCheck={false}
                          maxLength={180}
                          value={editTitleEn}
                          onChange={e => setEditTitleEn(e.target.value)}
                          className="w-full rounded-xl bg-slate-50 dark:bg-neutral-900 border border-slate-200 dark:border-white/10 px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:border-[#b08d57] focus:outline-none"
                        />
                      </div>
                      )}
                      
                      {/* Description */}
                      {editContentLangMode !== 'en' && (
                      <div>
                        <label className="text-xs text-slate-500 dark:text-neutral-400 block mb-1">{lang === 'ar' ? 'الوصف (بالعربية)' : 'Description (Arabic)'}</label>
                        <textarea
                          value={editDescAr}
                          onChange={e => {
                            if (e.target.value.length <= 500) {
                              setEditDescAr(e.target.value);
                            }
                          }}
                          maxLength={500}
                          rows={3}
                          className="w-full rounded-xl bg-slate-50 dark:bg-neutral-900 border border-slate-200 dark:border-white/10 px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:border-[#b08d57] focus:outline-none resize-none"
                        />
                        <div className="flex justify-between items-center mt-1 px-1">
                          <span className={`text-[11px] transition-colors duration-200 ${500 - editDescAr.length <= 50 ? 'text-red-500 font-bold' : 'text-blue-400 font-medium'}`}>
                            {lang === 'ar' 
                              ? `الحد الأقصى 500 حرف | الحروف المتبقية: ${500 - editDescAr.length}` 
                              : `Maximum 500 characters | Remaining: ${500 - editDescAr.length} characters`}
                          </span>
                          {500 - editDescAr.length === 0 && (
                            <span className="text-[10px] text-red-500 font-bold animate-pulse">
                              {lang === 'ar' ? '⚠️ تم الوصول للحد الأقصى' : '⚠️ Max limit reached'}
                            </span>
                          )}
                        </div>
                      </div>
                      )}
                      {editContentLangMode !== 'ar' && (
                      <div>
                        <label className="text-xs text-slate-500 dark:text-neutral-400 block mb-1">{lang === 'ar' ? 'الوصف (بالإنجليزية)' : 'Description (English)'}</label>
                        <textarea
                          value={editDescEn}
                          onChange={e => {
                            if (e.target.value.length <= 500) {
                              setEditDescEn(e.target.value);
                            }
                          }}
                          maxLength={500}
                          rows={3}
                          className="w-full rounded-xl bg-slate-50 dark:bg-neutral-900 border border-slate-200 dark:border-white/10 px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:border-[#b08d57] focus:outline-none resize-none text-left"
                          dir="ltr"
                        />
                        <div className="flex justify-between items-center mt-1 px-1">
                          <span className={`text-[11px] transition-colors duration-200 ${500 - editDescEn.length <= 50 ? 'text-red-500 font-bold' : 'text-blue-400 font-medium'}`}>
                            {lang === 'ar' 
                              ? `الحد الأقصى 500 حرف | الحروف المتبقية: ${500 - editDescEn.length}` 
                              : `Maximum 500 characters | Remaining: ${500 - editDescEn.length} characters`}
                          </span>
                          {500 - editDescEn.length === 0 && (
                            <span className="text-[10px] text-red-500 font-bold animate-pulse">
                              {lang === 'ar' ? '⚠️ تم الوصول للحد الأقصى' : '⚠️ Max limit reached'}
                            </span>
                          )}
                        </div>
                      </div>
                      )}

                      {/* Price */}
                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <label className="text-xs text-slate-500 dark:text-neutral-400 block mb-1">{lang === 'ar' ? 'السعر (بالعربية)' : 'Price (Arabic)'}</label>
                          <input
                            type="text"
                            value={editPriceAr}
                            onChange={e => setEditPriceAr(e.target.value)}
                            className="w-full rounded-xl bg-slate-50 dark:bg-neutral-900 border border-slate-200 dark:border-white/10 px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:border-[#b08d57] focus:outline-none"
                            placeholder="مثال: ١٠٠ درهم"
                          />
                        </div>
                        <div>
                          <label className="text-xs text-slate-500 dark:text-neutral-400 block mb-1">{lang === 'ar' ? 'السعر (بالإنجليزية)' : 'Price (English)'}</label>
                          <input
                            type="text"
                            value={editPriceEn}
                            onChange={e => setEditPriceEn(e.target.value)}
                            className="w-full rounded-xl bg-slate-50 dark:bg-neutral-900 border border-slate-200 dark:border-white/10 px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:border-[#b08d57] focus:outline-none text-left"
                            dir="ltr"
                            placeholder="e.g. 100 AED"
                          />
                        </div>
                      </div>

                      {/* Event Date */}
                      <div>
                        <label className="text-xs text-slate-500 dark:text-neutral-400 block mb-1">{lang === 'ar' ? 'تاريخ الحدث' : 'Event Date'}</label>
                        <input
                          type="date"
                          value={editEventDate}
                          onChange={e => setEditEventDate(e.target.value)}
                          className="w-full rounded-xl bg-slate-50 dark:bg-neutral-900 border border-slate-200 dark:border-white/10 px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:border-[#b08d57] focus:outline-none text-left"
                          dir="ltr"
                        />
                      </div>
                      <EventStartTimeField lang={lang} value={editEventStartTime} onChange={setEditEventStartTime} />
                      <EventEndFields lang={lang} required={sub.status === 'pending' || sub.status === 'rejected'}
                        date={editEventEndDate} time={editEventEndTime}
                        onDateChange={setEditEventEndDate} onTimeChange={setEditEventEndTime} />

                      {/* Location */}
                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <label className="text-xs text-slate-500 dark:text-neutral-400 block mb-1">{lang === 'ar' ? 'الموقع (بالعربية)' : 'Location (Arabic)'}</label>
                          <input
                            type="text"
                            value={editLocationAr}
                            onChange={e => setEditLocationAr(e.target.value)}
                            className="w-full rounded-xl bg-slate-50 dark:bg-neutral-900 border border-slate-200 dark:border-white/10 px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:border-[#b08d57] focus:outline-none"
                            placeholder="مثال: دبي مارينا"
                          />
                        </div>
                        <div>
                          <label className="text-xs text-slate-500 dark:text-neutral-400 block mb-1">{lang === 'ar' ? 'الموقع (بالإنجليزية)' : 'Location (English)'}</label>
                          <input
                            type="text"
                            value={editLocationEn}
                            onChange={e => setEditLocationEn(e.target.value)}
                            className="w-full rounded-xl bg-slate-50 dark:bg-neutral-900 border border-slate-200 dark:border-white/10 px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:border-[#b08d57] focus:outline-none text-left"
                            dir="ltr"
                            placeholder="e.g. Dubai Marina"
                          />
                        </div>
                      </div>

                      {/* Organizer & Contact */}
                      <div className="space-y-3">
                        <div>
                          <label className="text-xs text-slate-500 dark:text-neutral-400 block mb-1">
                            {lang === 'ar' ? 'المنظم / الجهة المنظمة' : 'Organizer / Organizing Entity'}
                          </label>
                          <input
                            type="text"
                            value={editOrganizerName}
                            onChange={e => setEditOrganizerName(e.target.value)}
                            className="w-full rounded-xl bg-slate-50 dark:bg-neutral-900 border border-slate-200 dark:border-white/10 px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:border-[#b08d57] focus:outline-none"
                            placeholder={lang === 'ar' ? 'اسم المنظم أو الأكاديمية...' : 'Organizer or academy name...'}
                          />
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                          <div>
                            <label className="text-xs text-slate-500 dark:text-neutral-400 block mb-1">{lang === 'ar' ? 'هاتف الاتصال' : 'Contact Phone'}</label>
                            <input
                              type="tel"
                              value={editContactPhone}
                              onChange={e => setEditContactPhone(e.target.value)}
                              className="w-full rounded-xl bg-slate-50 dark:bg-neutral-900 border border-slate-200 dark:border-white/10 px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:border-[#b08d57] focus:outline-none text-left"
                              dir="ltr"
                              placeholder="971..."
                            />
                          </div>
                          <div>
                            <label className="text-xs text-slate-500 dark:text-neutral-400 block mb-1">{lang === 'ar' ? 'رقم واتساب' : 'WhatsApp Number'}</label>
                            <input
                              type="tel"
                              value={editContactWhatsapp}
                              onChange={e => setEditContactWhatsapp(e.target.value)}
                              className="w-full rounded-xl bg-slate-50 dark:bg-neutral-900 border border-slate-200 dark:border-white/10 px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:border-[#b08d57] focus:outline-none text-left"
                              dir="ltr"
                              placeholder="971..."
                            />
                          </div>
                        </div>
                      </div>
                      
                      {/* Media Edit */}
                      <div className="space-y-2 pt-2 border-t border-slate-200/80 dark:border-white/5">
                        <label className="text-xs text-slate-500 dark:text-neutral-400 block mb-1">
                          {lang === 'ar' ? 'تعديل الصورة / الفيديو' : 'Edit Media (Image / Video)'}
                        </label>
                        <div className="flex gap-2 mb-2">
                          <button
                            type="button"
                            onClick={() => setEditMediaType('image')}
                            className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition-colors ${editMediaType === 'image' ? 'bg-[#5b1220] text-[#f4d58d]' : 'bg-slate-100 dark:bg-neutral-800 text-slate-500 dark:text-neutral-400'}`}
                          >
                            Image
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditMediaType('video')}
                            className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition-colors ${editMediaType === 'video' ? 'bg-[#5b1220] text-[#f4d58d]' : 'bg-slate-100 dark:bg-neutral-800 text-slate-500 dark:text-neutral-400'}`}
                          >
                            Video
                          </button>
                        </div>
                        
                        <div className="flex items-center gap-2">
                          <input
                            type="url"
                            value={editMediaUrl}
                            onChange={(e) => setEditMediaUrl(e.target.value)}
                            placeholder="https://..."
                            className="flex-1 rounded-xl bg-slate-50 dark:bg-neutral-900 border border-slate-200 dark:border-white/10 px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:border-[#b08d57] focus:outline-none"
                          />
                          <label className="flex items-center justify-center px-4 py-2 rounded-xl bg-slate-100 dark:bg-neutral-800 hover:bg-neutral-700 text-slate-900 dark:text-white cursor-pointer transition-all border border-neutral-700 disabled:opacity-50">
                            {isUploadingMedia ? (
                              <div className="h-4 w-4 rounded-full border-2 border-white/20 border-t-white animate-spin" />
                            ) : (
                              <span className="text-xs font-bold">{lang === 'ar' ? 'رفع' : 'Upload'}</span>
                            )}
                            <input
                              type="file"
                              className="hidden"
                              accept={editMediaType === 'image' ? 'image/*' : 'video/*'}
                              onChange={handleMediaFileChange}
                              disabled={isUploadingMedia}
                            />
                          </label>
                        </div>
                        {isUploadingMedia && (
                          <div className="mt-1 w-full bg-slate-100 dark:bg-neutral-800 rounded-full h-1 overflow-hidden">
                            <div className="bg-amber-500 h-full transition-all duration-300" style={{ width: `${mediaUploadProgress}%` }} />
                          </div>
                        )}
                        {editMediaUrl && (
                          <div className="mt-2 relative rounded-lg overflow-hidden border border-neutral-800 w-full max-w-[200px]">
                            {editMediaType === 'video' ? (
                               <video src={editMediaUrl} className="w-full object-cover rounded-lg" controls />
                            ) : (
                               <img src={editMediaUrl} alt="Preview" className="w-full object-cover rounded-lg" />
                            )}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2 pt-2">
                        <button
                          disabled={actionLoading === sub.id || isUploadingMedia}
                          onClick={() => handleSaveEdit(sub)}
                          className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500 text-neutral-950 font-extrabold text-xs hover:bg-emerald-400 transition-all cursor-pointer disabled:opacity-50"
                        >
                          <Check className="h-4 w-4 stroke-[3]" />
                          <span>{actionLoading === sub.id ? '...' : rejectedSubmission ? (lang === 'ar' ? 'إعادة الإرسال للمراجعة' : 'Resubmit for review') : (lang === 'ar' ? 'حفظ التعديلات' : 'Save Changes')}</span>
                        </button>
                        <button
                          onClick={() => setEditingSubId(null)}
                          className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 dark:bg-neutral-800 text-slate-600 dark:text-neutral-300 text-xs font-semibold hover:bg-neutral-700 transition-all cursor-pointer"
                        >
                          <X className="h-4 w-4" />
                          <span>{lang === 'ar' ? 'إلغاء' : 'Cancel'}</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-5 text-xs">
                      <div>
                        <span className="text-slate-400 dark:text-neutral-500 block">{lang === 'ar' ? 'عنوان الإعلان' : 'Ad Title'}</span>
                        <span className="text-slate-900 dark:text-white font-bold text-sm">{lang === 'ar' ? (sub.titleAr || sub.titleEn) : (sub.titleEn || sub.titleAr)}</span>
                      </div>
                      <div className="space-y-2">
                        <div>
                          <span className="block text-slate-500 dark:text-neutral-400">{lang === 'ar' ? 'مدة الإعلان' : 'Ad duration'}</span>
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {typeof duration === 'number' && Number.isFinite(duration) && duration > 0
                              ? (lang === 'ar' ? `${duration} أيام` : `${duration} days`)
                              : (lang === 'ar' ? 'المدة غير مسجلة' : 'Duration not recorded')}
                          </span>
                        </div>
                        <div>
                          <span className="block text-slate-500 dark:text-neutral-400">{lang === 'ar' ? 'تكلفة الإعلان' : 'Ad cost'}</span>
                          <span className="font-semibold text-[#7d2332] dark:text-[#f4d58d]">
                            {typeof cost === 'number' && Number.isFinite(cost) && cost >= 0
                              ? `${cost} ${lang === 'ar' ? 'جنيه' : 'EGP'}`
                              : (lang === 'ar' ? 'التكلفة غير مسجلة' : 'Cost not recorded')}
                          </span>
                        </div>
                      </div>
                      <div>
                        <span className="text-slate-400 dark:text-neutral-500 block">{lang === 'ar' ? 'انتهاء عرض الإعلان' : 'Ad display ends'}</span>
                        <span className="text-slate-600 dark:text-neutral-300 font-mono font-semibold">
                          {displayEndText}
                        </span>
                      </div>
                    </div>
                  )}

                  {sub.status === 'approved' && !attendanceEnabled && (
                    <section className="relative mt-4 mb-4 overflow-hidden rounded-2xl border border-[#d4af67]/45 bg-[#FBF3E2] dark:bg-[#42030A]/30">
                      <div aria-hidden="true" className="pointer-events-none select-none p-4 space-y-3 opacity-35">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h5 className="flex items-center gap-1.5 text-xs font-bold text-[#7d2332] dark:text-[#f4d58d]">
                            <Sparkles className="h-3.5 w-3.5" />
                            {lang === 'ar' ? 'إحصائيات وحجوزات الفعالية' : 'Event Stats & Bookings'}
                          </h5>
                          <button type="button" disabled tabIndex={-1} className="flex items-center gap-1 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                            <Users className="h-3.5 w-3.5" />
                            {lang === 'ar' ? 'تفاصيل الحضور' : 'Attendance Details'}
                          </button>
                        </div>
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                          {[
                            lang === 'ar' ? 'إجمالي الحجوزات' : 'Total Booked',
                            lang === 'ar' ? 'الحاضرون فعليًا' : 'Actual Attended',
                            lang === 'ar' ? 'إجمالي التحصيل' : 'Total Revenue'
                          ].map((label, index) => (
                            <div key={index} className={`rounded-xl border border-slate-200 bg-white p-3 dark:border-white/10 dark:bg-neutral-900 ${index === 2 ? 'col-span-2 sm:col-span-1' : ''}`}>
                              <span className="block text-[10px] font-bold text-slate-600 dark:text-neutral-300">{label}</span>
                              <span className="mt-1 block text-sm font-black text-[#7d2332] dark:text-[#f4d58d]">—</span>
                            </div>
                          ))}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 border-t border-[#d4af67]/30 pt-3">
                          <button type="button" disabled tabIndex={-1} className="flex items-center gap-1.5 rounded-xl border border-[#d4af67]/40 bg-[#d4af67]/15 px-3 py-2 text-xs font-bold text-[#7d2332] dark:text-[#f4d58d]">
                            <ShieldCheck className="h-4 w-4" />
                            {lang === 'ar' ? 'تعيين موظفي مسح التذاكر' : 'Gate Security Staff'}
                          </button>
                        </div>
                      </div>
                      <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-3">
                        <div className="flex max-w-full items-center justify-center gap-2 rounded-xl border border-[#d4af67]/60 bg-[#fff9ee]/85 px-3 py-2.5 text-center shadow-sm backdrop-blur-[2px] dark:bg-neutral-950/85">
                          <LockKeyhole className="h-4 w-4 shrink-0 text-[#9a742e] dark:text-[#f4d58d]" />
                          <span className="text-xs font-extrabold leading-relaxed text-[#7d2332] dark:text-[#f4d58d] sm:text-sm">
                            {lang === 'ar' ? 'خاص بالمعلنين VIP والاتفاقيات الخاصة' : 'Exclusive to VIP advertisers and special agreements'}
                          </span>
                        </div>
                      </div>
                    </section>
                  )}

                  {sub.status === 'approved' && attendanceEnabled && (
                    (() => {
                      const eventBookings = getSubBookings(sub, bookings, events);
                      const totalBookedCount = eventBookings.length;
                      const totalBookedPax = eventBookings.reduce((sum, b) => sum + (Number(b.numberOfIndividuals) || 1), 0);
                      
                      const attendedBookingsList = eventBookings.filter(b => b.attended === true);
                      const actualAttendeesPax = attendedBookingsList.reduce((sum, b) => sum + (Number(b.numberOfIndividuals) || 1), 0);
                      const actualRevenue = attendedBookingsList.reduce((sum, b) => sum + (Number(b.totalAmount) || 0), 0);
                      const totalRevenue = eventBookings.reduce((sum, b) => sum + (Number(b.totalAmount) || 0), 0);

                      return (
                        <div className="mt-4 p-4 rounded-2xl bg-[#FBF3E2] dark:bg-[#42030A]/50 border border-[#d4af67]/40 text-xs space-y-3 mb-4 shadow-md">
                          <div className="flex items-center justify-between flex-wrap gap-2">
                            <h5 className="font-bold text-[#7d2332] dark:text-[#f4d58d] flex items-center gap-1.5 uppercase tracking-wider text-[11px]">
                              <Sparkles className="h-3.5 w-3.5" />
                              <span>{user?.isAdmin ? (lang === 'ar' ? '📊 إحصائيات وحجوزات الفعالية' : '📊 Real Event Stats & Bookings') : (lang === 'ar' ? '📊 إحصائيات الحضور الفعلي' : '📊 Actual Attendance Stats')}</span>
                            </h5>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                if (associatedEvent) setAttendanceEventId(associatedEvent.id);
                                setAttendanceSub(sub);
                              }}
                              className="px-3 py-1 rounded-xl bg-emerald-500/20 text-emerald-400 text-xs font-bold border border-emerald-500/30 hover:bg-emerald-500/30 transition-colors flex items-center gap-1.5 cursor-pointer shadow-sm"
                            >
                              <Users className="w-3.5 h-3.5" />
                              <span>{lang === 'ar' ? 'تفاصيل الحضور' : 'Attendance Details'}</span>
                            </button>
                          </div>

                          {user?.isAdmin ? (
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-1">
                              <div className="bg-white/95 dark:bg-neutral-900/80 p-3 rounded-xl border border-slate-200/80 dark:border-white/5">
                                <span className="text-slate-500 dark:text-neutral-400 text-[10px] block font-bold mb-0.5">{lang === 'ar' ? 'إجمالي الحجوزات' : 'Total Booked'}</span>
                                <span className="text-[#7d2332] dark:text-[#f4d58d] font-black text-sm font-mono block">
                                  {totalBookedPax} <span className="text-[10px] font-sans font-normal text-slate-600 dark:text-neutral-300">{lang === 'ar' ? 'أفراد' : 'pax'}</span>
                                </span>
                                <span className="text-[10px] text-slate-400 dark:text-neutral-500 block font-mono">({totalBookedCount} {lang === 'ar' ? 'حجز' : 'bkgs'})</span>
                              </div>

                              <div className="bg-white/95 dark:bg-neutral-900/80 p-3 rounded-xl border border-slate-200/80 dark:border-white/5">
                                <span className="text-slate-500 dark:text-neutral-400 text-[10px] block font-bold mb-0.5">{lang === 'ar' ? 'الحاضرون فعلياً' : 'Actual Attended'}</span>
                                <span className="text-emerald-400 font-black text-sm font-mono block">
                                  {actualAttendeesPax} <span className="text-[10px] font-sans font-normal text-slate-600 dark:text-neutral-300">{lang === 'ar' ? 'أفراد' : 'pax'}</span>
                                </span>
                                <span className="text-[10px] text-slate-400 dark:text-neutral-500 block">{lang === 'ar' ? 'تأكد دخولهم' : 'Checked-in'}</span>
                              </div>

                              <div className="bg-white/95 dark:bg-neutral-900/80 p-3 rounded-xl border border-slate-200/80 dark:border-white/5 col-span-2 sm:col-span-1">
                                <span className="text-slate-500 dark:text-neutral-400 text-[10px] block font-bold mb-0.5">{lang === 'ar' ? 'إجمالي التحصيل' : 'Total Price'}</span>
                                <span className="text-[#7d2332] dark:text-[#f4d58d] font-black text-sm font-mono block">
                                  {totalRevenue.toLocaleString()} <span className="text-[10px] font-sans font-normal text-slate-600 dark:text-neutral-300">{lang === 'ar' ? 'ج.م' : 'EGP'}</span>
                                </span>
                                <span className="text-[10px] text-slate-400 dark:text-neutral-500 block">{lang === 'ar' ? 'قيمة الحجوزات' : 'Total revenue'}</span>
                              </div>
                            </div>
                          ) : (
                            <div className="grid grid-cols-2 gap-3 pt-1">
                              <div className="bg-white/95 dark:bg-neutral-900/80 p-3 rounded-xl border border-slate-200/80 dark:border-white/5">
                                <span className="text-slate-500 dark:text-neutral-400 text-[10px] block font-bold mb-0.5">{lang === 'ar' ? 'الحاضرون فعلياً' : 'Actual Attended'}</span>
                                <span className="text-emerald-400 font-black text-sm font-mono block">
                                  {actualAttendeesPax} <span className="text-[10px] font-sans font-normal text-slate-600 dark:text-neutral-300">{lang === 'ar' ? 'أفراد' : 'pax'}</span>
                                </span>
                                <span className="text-[10px] text-slate-400 dark:text-neutral-500 block">{lang === 'ar' ? 'أفراد تأكد دخولهم' : 'Checked-in individuals'}</span>
                              </div>

                              <div className="bg-white/95 dark:bg-neutral-900/80 p-3 rounded-xl border border-slate-200/80 dark:border-white/5">
                                <span className="text-slate-500 dark:text-neutral-400 text-[10px] block font-bold mb-0.5">{lang === 'ar' ? 'عمليات الدخول' : 'Check-ins Count'}</span>
                                <span className="text-[#7d2332] dark:text-[#f4d58d] font-black text-sm font-mono block">
                                  {attendedBookingsList.length} <span className="text-[10px] font-sans font-normal text-slate-600 dark:text-neutral-300">{lang === 'ar' ? 'عملية' : 'entries'}</span>
                                </span>
                                <span className="text-[10px] text-slate-400 dark:text-neutral-500 block">{lang === 'ar' ? 'حضور مؤكد' : 'Verified entries'}</span>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })()
                  )}

                  {/* Advertiser Actions: Renew, Edit & Delete */}
                  {!isEditing && (
                    <div className="flex flex-wrap items-center justify-end gap-3 pt-3 border-t border-slate-200 dark:border-white/10">
                      {!isExpired && !renewalPending && !rejectedSubmission && <button
                        onClick={() => handleStartEdit(sub)}
                        className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-neutral-800 text-slate-600 dark:text-neutral-300 hover:text-white font-bold text-xs hover:bg-neutral-700 transition-all border border-slate-200 dark:border-white/10 cursor-pointer"
                      >
                        <Edit3 className="h-4 w-4 text-[#7d2332] dark:text-[#f4d58d]" />
                        <span>{lang === 'ar' ? '✏️ تعديل البيانات' : '✏️ Edit Details'}</span>
                      </button>}

                      {sub.status === 'approved' && attendanceEnabled && (
                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            onClick={() => setManageStaffSub(sub)}
                            className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[#d4af67]/15 text-[#7d2332] dark:text-[#f4d58d] hover:bg-[#d4af67]/25 font-bold text-xs transition-all border border-[#d4af67]/40 cursor-pointer shadow"
                          >
                            <ShieldCheck className="h-4 w-4 text-[#7d2332] dark:text-[#f4d58d]" />
                            <span>{lang === 'ar' ? '👮 تعيين موظفي مسح التذاكر' : '👮 Gate Security Staff'}</span>
                          </button>

                          {(() => {
                            const settings = sub.staffSettings || sub.eventData?.staffSettings;
                            const isRestricted = settings?.mode === 'restricted' || (settings?.staffList && settings.staffList.length > 0);
                            const count = settings?.staffList?.filter(s => s.isActive !== false).length || 0;

                            if (count > 0) {
                              return (
                                <span className="px-2.5 py-1.5 rounded-xl bg-emerald-500/15 text-emerald-300 text-xs font-extrabold border border-emerald-500/30 flex items-center gap-1 shadow-sm">
                                  🔒 {lang === 'ar' ? `مخصص (${count} موظف)` : `Designated (${count} staff)`}
                                </span>
                              );
                            } else {
                              return (
                                <span className="px-2.5 py-1.5 rounded-xl bg-amber-500/15 text-[#7d2332] dark:text-[#f4d58d] text-xs font-extrabold border border-amber-500/30 flex items-center gap-1 shadow-sm">
                                  ⚠️ {lang === 'ar' ? 'لم يتم تعيين موظفين' : 'No staff assigned'}
                                </span>
                              );
                            }
                          })()}
                        </div>
                      )}

                      {canSetPause && <button
                        type="button"
                        disabled={Boolean(actionLoading)}
                        onClick={() => handleAdvertiserPause(sub.id, !advertiserPaused)}
                        className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300 font-bold text-xs disabled:opacity-50"
                      >
                        {advertiserPaused ? (lang === 'ar' ? 'استئناف العرض' : 'Resume ad') : (lang === 'ar' ? 'إيقاف العرض' : 'Pause ad')}
                      </button>}

                      {canDiscard && <button
                        type="button"
                        onClick={() => void handleDeleteAds(sub)}
                        disabled={!!deletion || !!actionLoading}
                        className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-red-500/20 bg-red-500/5 hover:bg-red-500/15 text-red-700 dark:text-red-400 hover:text-red-300 font-bold text-xs transition-all cursor-pointer"
                        title={lang === 'ar' ? 'حذف هذا الإعلان' : 'Delete this ad'}
                      >
                        <Trash2 className="h-4 w-4 text-red-500" />
                        <span>{lang === 'ar' ? 'حذف نهائي' : 'Delete permanently'}</span>
                      </button>}

                    </div>
                  )}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </motion.div>
              );
            })}
          </div>
        )}
      </div>
      )}

      {/* Support Messages & Replies Section */}
      {activeSection === 'support' && (
      <div>
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-4">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#d4af67]/20 text-[#7d2332] dark:text-[#f4d58d]">
              <MessageSquare className="h-4 w-4" />
            </div>
            <h3 className="text-lg font-bold text-[#7d2332] dark:text-[#f4d58d]">
              {lang === 'ar' ? `رسائلي وإشعارات الدعم الفني (${mySupportMessages.length})` : `My Support Inquiries & Replies (${mySupportMessages.length})`}
            </h3>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {mySupportMessages.length > 0 && (
              <button
                onClick={handleDeleteAllSupportMessages}
                className="flex items-center gap-1.5 rounded-xl border border-red-500/30 hover:border-red-500/60 bg-red-500/5 hover:bg-red-500/15 px-3 py-2 text-xs font-bold text-red-700 dark:text-red-400 transition-all cursor-pointer"
                title={lang === 'ar' ? 'حذف جميع رسائل الدعم بشكل نهائي' : 'Delete all support messages permanently'}
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{lang === 'ar' ? 'حذف الكل' : 'Delete All'}</span>
              </button>
            )}
            <button
              onClick={openSupportModal}
 className="flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#5b1220] to-[#8a2636] px-4 py-2 text-xs font-bold text-[#f4d58d] hover:from-[#741523] hover:to-[#9a3040] transition-all cursor-pointer"
            >
              <PlusCircle className="h-4 w-4" />
              <span>{lang === 'ar' ? 'إرسال استفسار أو مقترح جديد' : 'New Inquiry'}</span>
            </button>
          </div>
        </div>

        {mySupportMessages.length === 0 ? (
          <div className="rounded-2xl border border-[#d4af67]/45 bg-[#fffaf0] dark:border-[#d4af67]/25 dark:bg-neutral-900 p-8 text-center text-[#765c54] dark:text-neutral-300 text-sm">
            {lang === 'ar'
              ? 'لم تقم بإرسال أي رسائل دعم أو شكاوى حتى الآن. يمكنك التواصل معنا في أي وقت!'
              : 'No support inquiries submitted yet. Feel free to contact us anytime!'}
          </div>
        ) : (
          <div className="space-y-4">
            {mySupportMessages.map((msg) => (
              <motion.div
                key={msg.id}
                initial={{ opacity: 0, y: 5 }}
                animate={{ opacity: 1, y: 0 }}
                className="rounded-2xl border border-[#d4af67]/45 bg-[#fffaf0] dark:border-[#d4af67]/25 dark:bg-neutral-900 p-5 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-neutral-800">
                  <div className="flex items-center gap-2">
                    <span className="px-3 py-1 rounded-full bg-amber-500/20 border border-amber-500/30 text-[#7d2332] dark:text-[#f4d58d] font-mono text-xs font-bold">
                      {msg.refNumber}
                    </span>
                    <span className="text-xs text-slate-500 dark:text-neutral-400 font-mono">
                      {new Date(msg.createdAt).toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-US')}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    {msg.status === 'pending' ? (
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/10 text-[#7d2332] dark:text-[#f4d58d] text-xs font-bold border border-amber-500/30">
                        <Clock className="h-3.5 w-3.5" />
                        {lang === 'ar' ? 'قيد مراجعة الإدارة' : 'Pending Reply'}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-400 text-xs font-bold border border-emerald-500/40">
                        <CheckCircle className="h-3.5 w-3.5" />
                        {lang === 'ar' ? 'تم الرد الرسمي' : 'Replied'}
                      </span>
                    )}

                    <button
                      onClick={() => handleDeleteSupportMessage(msg.id)}
                      className="p-1.5 rounded-lg bg-zinc-800/80 hover:bg-red-500/15 hover:text-red-400 text-zinc-400 border border-zinc-750 transition-all cursor-pointer flex items-center justify-center shrink-0"
                      title={lang === 'ar' ? 'حذف هذه الرسالة' : 'Delete this message'}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* User message */}
                <div className="space-y-1">
                  <span className="text-xs text-slate-500 dark:text-neutral-400 font-mono">
                    {lang === 'ar' ? 'رسالتك:' : 'Your Message:'}
                  </span>
                  <p className="text-sm text-slate-700 dark:text-neutral-200 bg-white dark:bg-neutral-950 p-3 rounded-2xl border border-neutral-800/80">
                    {msg.message}
                  </p>
                </div>

                {/* Admin Reply */}
                {msg.status === 'replied' && msg.replyText ? (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.98 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className="p-4 rounded-2xl bg-emerald-500/10 dark:bg-gradient-to-br dark:from-emerald-950/40 dark:to-neutral-900 border border-emerald-500/40 space-y-2 gold-glow"
                  >
                    <div className="flex items-center justify-between text-xs font-bold text-emerald-400">
                      <span className="flex items-center gap-1.5 font-mono">
                        <CheckCircle className="h-4 w-4" />
                        {lang === 'ar' ? 'رد الإدارة (إشعار رسمي):' : 'Admin Official Reply:'}
                      </span>
                      {msg.repliedAt && (
                        <span className="text-[10px] text-emerald-500/80 font-mono">
                          {new Date(msg.repliedAt).toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-US')}
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-emerald-200 leading-relaxed font-medium">
                      {msg.replyText}
                    </p>
                  </motion.div>
                ) : (
                  <div className="text-xs text-amber-400/80 bg-amber-500/5 p-3 rounded-xl border border-amber-500/20 flex items-center gap-2">
                    <Clock className="h-4 w-4 shrink-0" />
                    <span>
                      {lang === 'ar'
                        ? 'تم استلام رسالتك وتوجيهها إلى صندوق رسائل الإدارة. سيتم إرسال الرد وإشعاره هنا قريباً.'
                        : 'Your inquiry has been received and forwarded to admin inbox. Reply will be notified here soon.'}
                    </span>
                  </div>
                )}
              </motion.div>
            ))}
          </div>
        )}
      </div>
      )}

      {/* Booked Tickets Section */}
      {activeSection === 'booked' && (
      <div>
        <div className="mb-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#d4af67]/20 text-[#7d2332] dark:text-[#f4d58d]">
              <Ticket className="h-4 w-4" />
            </div>
            <h3 className="text-lg font-bold text-[#7d2332] dark:text-[#f4d58d] font-sans">
              {lang === 'ar' ? `حجوزاتي الحالية (${activeBookings.length})` : `My Current Bookings (${activeBookings.length})`}
            </h3>
          </div>
          {activeBookings.length > 0 && (
            <button
              onClick={() => setConfirmDeleteAll(true)}
              className="px-3 py-1.5 rounded-xl border border-red-500/30 hover:border-red-500/60 bg-red-500/5 hover:bg-red-500/15 text-xs font-bold text-red-700 dark:text-red-400 transition-all cursor-pointer flex items-center gap-1.5"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{lang === 'ar' ? 'حذف الكل' : 'Delete All'}</span>
            </button>
          )}
        </div>

        {activeBookings.length === 0 ? (
          <div className="rounded-2xl border border-[#d4af67]/45 bg-[#fffaf0] dark:border-[#d4af67]/25 dark:bg-neutral-900 p-8 sm:p-12 text-center text-[#765c54] dark:text-neutral-300 max-w-lg mx-auto">
            <Ticket className="w-12 h-12 text-zinc-600 mx-auto mb-4 stroke-[1.5]" />
            <p className="text-sm font-semibold mb-2 text-[#7d2332] dark:text-[#f4d58d]">
              {lang === 'ar' ? 'لا توجد حجوزات نشطة حالياً' : 'No bookings found'}
            </p>
            <p className="text-xs text-slate-400 dark:text-neutral-500 max-w-xs mx-auto leading-relaxed">
              {lang === 'ar' 
                ? 'استكشف فعاليات الرقص والورش التدريبية الرائعة المتاحة الآن، واحجز تذكرتك بلمحة بصر!' 
                : 'Explore available events, workshops and parties, and book your ticket in seconds!'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {activeBookings.map((b) => {
              const ticketLang = ticketLanguage(b, lang);
              const isArabic = ticketLang === 'ar';
              return (
                <div 
                  key={b.id} lang={ticketLang}
                  className="relative flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-white/10 dark:bg-neutral-900"
                  dir={isArabic ? 'rtl' : 'ltr'}
                >
                  {/* Vertical Red Accent - signature visual style! */}
                  <div className="absolute bottom-0 left-0 top-0 w-1 bg-amber-500"></div>
                  
                  {/* Title Toggle Area */}
                  <div
                    className="flex cursor-pointer select-none items-center justify-between border-b border-slate-200 p-4 dark:border-white/10"
                    onClick={() => setExpandedBookingId(expandedBookingId === b.id ? null : b.id)}
                  >
                    <div className="min-w-0 flex-1 space-y-1 pe-2">
                      <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-neutral-400">
                        {isArabic ? 'الفعالية / الحفلة' : 'EVENT'}
                      </span>
                      <h4 className="line-clamp-1 text-base font-extrabold text-slate-900 dark:text-white">
                        {isArabic ? (b.eventTitleAr || b.eventTitleEn) : (b.eventTitleEn || b.eventTitleAr)}
                      </h4>
                      <div className="flex flex-wrap items-center gap-2 mt-2">
                        {b.status === 'pending' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-500/10 text-[#7d2332] dark:text-[#f4d58d] text-[10px] font-bold border border-amber-500/20">
                            <Clock className="w-3 h-3" />
                            {isArabic ? 'قيد المراجعة' : 'Pending Review'}
                          </span>
                        ) : b.status === 'approved' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 text-xs font-bold border border-emerald-500/30">
                            <CheckCircle className="w-3 h-3" />
                            {isArabic ? 'تم تأكيد حجزك بنجاح' : 'Your booking has been confirmed'}
                          </span>
                        ) : b.status === 'cancelled' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-neutral-800 text-slate-500 dark:text-neutral-400 text-[10px] font-bold border border-zinc-700">
                            <X className="w-3 h-3" />
                            {isArabic ? 'ملغي ومسترجع' : 'Cancelled & Refunded'}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-red-500/25 text-red-700 dark:text-red-400 text-[10px] font-bold border border-red-500/20">
                            <X className="w-3 h-3" />
                            {isArabic ? 'مرفوض' : 'Rejected'}
                          </span>
                        )}
                        <span className="text-xs font-bold text-amber-600 dark:text-amber-400">
                          #{b.refNumber}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-slate-500 dark:text-neutral-400 hidden sm:inline-block">
                        {expandedBookingId === b.id ? (isArabic ? 'إخفاء التفاصيل' : 'Hide Details') : (isArabic ? 'عرض التفاصيل' : 'View Details')}
                      </span>
                      <div className="bg-slate-100/80 dark:bg-neutral-800/50 p-2 rounded-xl">
                        <ChevronDown className={`w-5 h-5 text-slate-500 dark:text-neutral-400 transition-transform ${expandedBookingId === b.id ? 'rotate-180' : ''}`} />
                      </div>
                    </div>
                  </div>

                  <BookingSpecialCode personal booking={b} lang={ticketLang} />
                  <AnimatePresence>
                    {expandedBookingId === b.id && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        className="overflow-hidden flex flex-col justify-between"
                      >
                        <div className="space-y-4 p-4">
                    <div className="flex justify-between items-start">
                      <div>
                        <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-neutral-400">
                          {isArabic ? 'الرقم المرجعي للحجز' : 'REF NUMBER'}
                        </span>
                        <span className="text-xs font-mono font-bold text-amber-500">
                          {b.refNumber}
                        </span>
                        {b.submittedAt && (
                          <span className="mt-1 block text-[10px] text-slate-500 dark:text-neutral-400">
                            📅 {new Date(b.submittedAt).toLocaleString(isArabic ? 'ar-EG' : 'en-US')}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        {b.status === 'pending' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-500/10 text-[#7d2332] dark:text-[#f4d58d] text-[10px] font-bold border border-amber-500/20">
                            <Clock className="w-3 h-3" />
                            {isArabic ? 'قيد المراجعة' : 'Pending Review'}
                          </span>
                        ) : b.status === 'approved' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 text-[10px] font-bold border border-emerald-500/30">
                            <CheckCircle className="w-3 h-3" />
                            {isArabic ? 'مؤكد ومقبول' : 'Confirmed'}
                          </span>
                        ) : b.status === 'cancelled' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-neutral-800 text-slate-500 dark:text-neutral-400 text-[10px] font-bold border border-zinc-700">
                            <X className="w-3 h-3" />
                            {isArabic ? 'ملغي ومسترجع' : 'Cancelled & Refunded'}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-red-500/25 text-red-700 dark:text-red-400 text-[10px] font-bold border border-red-500/20">
                            <X className="w-3 h-3" />
                            {isArabic ? 'مرفوض' : 'Rejected'}
                          </span>
                        )}
                        <button
                          onClick={() => setBookingToDelete(b.id)}
                          className="flex shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 p-1.5 text-slate-500 transition-all hover:border-red-300 hover:bg-red-50 hover:text-red-500 dark:border-white/10 dark:bg-neutral-800 dark:text-neutral-400 dark:hover:bg-red-500/15 dark:hover:text-red-400"
                          title={isArabic ? 'حذف هذا الحجز' : 'Delete this booking'}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-neutral-400">
                        {isArabic ? 'الفعالية / الحفلة' : 'EVENT'}
                      </span>
                      <h4 className="line-clamp-1 text-sm font-extrabold text-slate-900 dark:text-white">
                        {isArabic ? (b.eventTitleAr || b.eventTitleEn) : (b.eventTitleEn || b.eventTitleAr)}
                      </h4>
                      {(() => {
                        const matchedEvent = events.find(e => e.id === b.eventId);
                        const evDate = b.eventDate || matchedEvent?.eventDate;
                        if (!evDate) return null;
                        return (
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-500 mt-1">
                            <span>📅 {isArabic ? 'تاريخ الحفلة:' : 'Event Date:'}</span>
                            <span className="font-medium text-slate-700 dark:text-neutral-200">
                              {new Date(evDate).toLocaleDateString(isArabic ? 'ar-EG' : 'en-US', { day: 'numeric', month: 'long', year: 'numeric' })}
                            </span>
                          </div>
                        );
                      })()}
                    </div>

                    <div className="grid grid-cols-2 gap-3 border-t border-slate-200 pt-3 text-xs dark:border-white/10">
                      <div>
                        <span className="block text-[10px] text-slate-500 dark:text-neutral-400">
                          {isArabic ? 'اسم الحاجز' : 'Name'}
                        </span>
                        <span className="block truncate font-semibold text-slate-700 dark:text-neutral-200">
                          {b.userName}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[10px] text-slate-500 dark:text-neutral-400">
                          {isArabic ? 'رقم الهاتف' : 'Phone'}
                        </span>
                        <span className="block truncate font-medium text-slate-700 dark:text-neutral-200">
                          {b.userPhone}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div>
                        <span className="block text-[10px] text-slate-500 dark:text-neutral-400">
                          {isArabic ? 'عدد الأفراد' : 'Guests'}
                        </span>
                        <span className="font-semibold text-slate-700 dark:text-neutral-200">
                          {String(b.numberOfIndividuals || 1)} {isArabic ? 'أفراد' : 'people'}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[10px] text-slate-500 dark:text-neutral-400">
                          {isArabic ? 'المبلغ الإجمالي' : 'Total Price'}
                        </span>
                        <span className="font-mono font-bold text-amber-500">
                          {b.bookingMode === 'name_only' ? (isArabic ? 'لم يُحدَّد سعر' : 'No price set') : `${String(b.totalAmount || 0)} ${isArabic ? 'ج.م' : 'EGP'}`}
                        </span>
                      </div>
                    </div>

                    {/* Purge Notice Warning */}
                    <div className="flex gap-1.5 rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-[10px] leading-relaxed text-slate-600 dark:border-amber-500/20 dark:bg-amber-500/5 dark:text-neutral-300">
                      <span className="text-amber-500 mt-0.5 shrink-0">⚠️</span>
                      <div>
                        {isArabic ? (
                          <span>
                            <strong>تنبيه هام جداً:</strong> لخصوصيتك وتوفير مساحة بقاعدة البيانات، <span className="text-[#7d2332] dark:text-[#f4d58d] font-semibold">سيتم حذف صورة الإيصال تلقائياً بعد مرور 24 ساعة من تاريخ الحفلة.</span> يرجى أخذ لقطة شاشة (Screenshot) للتذكرة وبيانات الدخول للتحفظ بها.
                          </span>
                        ) : (
                          <span>
                            <strong>Important Notice:</strong> For privacy and database performance, <span className="text-[#7d2332] dark:text-[#f4d58d] font-semibold">your uploaded receipt image will be deleted 24 hours after the event date.</span> Please take a screenshot of this ticket to keep a permanent backup.
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Dotted separator with ticket cuts on sides */}
                  <div className="relative my-1 flex items-center justify-center px-4">
                    <div className="w-full border-t border-dashed border-slate-200 dark:border-white/10"></div>
                  </div>

                  {/* Ticket Bottom interactive or review area */}
                  <div className="rounded-b-2xl bg-slate-50 p-4 dark:bg-neutral-950/30">
                    {b.status === 'pending' ? (
                      <div className="space-y-2.5">
                        <div className="text-xs text-[#7d2332] dark:text-[#f4d58d] bg-amber-500/5 p-2.5 rounded-xl border border-amber-500/10 flex gap-2">
                          <Info className="w-4 h-4 shrink-0 mt-0.5" />
                          <p className="leading-relaxed">
                            {isArabic 
                              ? 'جاري مراجعة إيصال التحويل المرفق للتفعيل وإصدار الباركود وكود الدخول الخاص بك.' 
                              : 'We are verifying your payment screenshot. Your entry code and QR will show up here.'}
                          </p>
                        </div>
                        {b.receiptImage && (
                          <div className="flex items-center gap-3 bg-zinc-900/60 p-2 rounded-xl border border-zinc-800/80">
                            <img src={b.receiptImage} className="w-10 h-10 object-cover rounded-lg border border-zinc-700" alt="Receipt" />
                            <span className="text-[10px] text-zinc-400 font-sans">
                              {isArabic ? 'إيصال التحويل المرفق' : 'Attached payment receipt'}
                            </span>
                          </div>
                        )}
                      </div>
                    ) : b.status === 'approved' ? (
                      b.attended ? (
                        <div className="flex flex-col items-center justify-center text-center bg-emerald-500/10 p-5 rounded-2xl border border-emerald-500/20 space-y-3">
                          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500 text-zinc-950 font-black text-xl">
                            ✓
                          </div>
                          <div className="space-y-1">
                            <span className="text-[11px] font-black text-emerald-400 uppercase tracking-wider block">
                              {isArabic ? '🟢 تم تأكيد الحضور بنجاح' : '🟢 ATTENDANCE CONFIRMED SUCCESSFULLY'}
                            </span>
                            <span className="text-xs text-zinc-300 block font-mono">
                              {b.attendedAt ? new Date(b.attendedAt).toLocaleString(isArabic ? 'ar-EG' : 'en-US', {
                                dateStyle: 'medium',
                                timeStyle: 'short'
                              }) : new Date().toLocaleString(isArabic ? 'ar-EG' : 'en-US', {
                                dateStyle: 'medium',
                                timeStyle: 'short'
                              })}
                            </span>
                            <span className="text-[10px] text-zinc-400 block font-sans leading-relaxed">
                              {isArabic 
                                ? 'لقد تم تسجيل دخولك لهذه الفعالية بواسطة موظف الأمن.' 
                                : 'Your check-in has been registered for this event by the security officer.'}
                            </span>
                          </div>
                        </div>
                      ) : (
                        (() => {
                          const matchedEvent = events.find(e => e.id === b.eventId);
                          const evDate = b.eventDate || matchedEvent?.eventDate;
                          let isEventPassed = false;
                          if (evDate) {
                            const eventTime = new Date(evDate).getTime();
                            const nowTime = new Date().getTime();
                            isEventPassed = nowTime > eventTime + (24 * 60 * 60 * 1000); // 24 hours after event
                          }

                          if (isEventPassed) {
                            return (
                              <div className="flex flex-col items-center justify-center text-center bg-zinc-900/50 p-5 rounded-2xl border border-zinc-800 space-y-3">
                                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-zinc-800 text-zinc-500 font-black text-xl">
                                  ⌛
                                </div>
                                <div className="space-y-1">
                                  <span className="text-[11px] font-black text-zinc-400 uppercase tracking-wider block">
                                    {isArabic ? 'انتهت الفعالية' : 'EVENT ENDED'}
                                  </span>
                                  <span className="text-[10px] text-zinc-500 block font-sans leading-relaxed">
                                    {isArabic ? 'تم انتهاء وقت هذه الفعالية ولم يعد الباركود متاحاً.' : 'This event has ended and the QR code is no longer available.'}
                                  </span>
                                </div>
                              </div>
                            );
                          }

                          return (
                            <div className="flex flex-col items-center justify-center bg-zinc-950 p-4 rounded-2xl border border-amber-500/30 space-y-3 text-center">
                              <div className="flex items-center gap-2 text-[#f4d58d] font-bold text-xs uppercase tracking-wider">
                                <CheckCircle className="w-4 h-4 text-emerald-400" />
                                <span>{isArabic ? 'تذكرة دخول معتمدة ورسمية' : 'OFFICIAL APPROVED ENTRY PASS'}</span>
                              </div>

                              {/* Prominent High-Resolution QR Code Container */}
                              <div 
                                onClick={() => setQrModalBooking(b)}
                                className="relative group cursor-pointer p-3 bg-white rounded-2xl border-2 border-amber-500 shadow-2xl transition-all hover:scale-105 active:scale-95"
                                title={isArabic ? 'انقر لتكبير الكود ملء الشاشة' : 'Click to enlarge full-screen'}
                              >
                                <div className="w-48 h-48 sm:w-56 sm:h-56 bg-white flex items-center justify-center">
                                  <img 
                                    src={`https://api.qrserver.com/v1/create-qr-code/?size=300x300&color=245-158-11&data=${encodeURIComponent(
                                      'https://cityeve.online' + '/?verify=' + b.id
                                    )}`} 
                                    className="w-full h-full object-contain" 
                                    alt="Entry QR Code" 
                                  />
                                </div>
                                <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity rounded-2xl flex flex-col items-center justify-center text-slate-900 dark:text-white text-xs font-bold gap-1 p-2 backdrop-blur-[2px]">
                                  <Sparkles className="w-5 h-5 text-[#7d2332] dark:text-[#f4d58d]" />
                                  <span>{isArabic ? 'انقر لتكبير الكود' : 'Tap to enlarge'}</span>
                                </div>
                              </div>

                              <div className="space-y-1.5 w-full max-w-xs">
                                <span className="text-[10px] text-zinc-400 font-bold uppercase tracking-wider block">
                                  {isArabic ? 'رمز الدخول الرقمي (Passcode)' : 'DIGITAL ACCESS CODE'}
                                </span>
                                <div className="py-1.5 px-4 bg-amber-500/10 border border-amber-500/30 rounded-xl text-[#f4d58d] font-mono font-black text-lg tracking-widest inline-block shadow-inner">
                                  {b.accessCode || 'DWM-ACTIVE'}
                                </div>
                                <p className="text-xs text-emerald-400 font-semibold block pt-1 leading-relaxed">
                                  {isArabic 
                                    ? '✅ أظهر هذا الباركود للمسؤول عند بوابة الحضور للدخول مباشرة!' 
                                    : '✅ Show this QR code at the event gate for instant access!'}
                                </p>
                              </div>

                              <button
                                type="button"
                                onClick={() => setQrModalBooking(b)}
                                className="mt-1 px-4 py-2 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 rounded-xl text-xs font-bold text-[#f4d58d] hover:text-amber-300 transition-all flex items-center gap-1.5 cursor-pointer"
                              >
                                <Sparkles className="w-3.5 h-3.5 text-[#7d2332] dark:text-[#f4d58d]" />
                                <span>{isArabic ? 'عرض الباركود بالشاشة الكاملة' : 'View Full-Screen QR'}</span>
                              </button>
                            </div>
                          );
                        })()
                      )
                    ) : (
                      <div className="p-3 bg-red-500/10 border border-red-500/20 rounded-xl space-y-1">
                        <span className="text-[10px] font-bold text-red-700 dark:text-red-400 block uppercase tracking-wider">
                          {isArabic ? 'سبب الرفض' : 'REJECTION REASON'}
                        </span>
                        <p className="text-xs text-zinc-300 font-sans leading-relaxed">
                          {b.adminNotes || b.notes || (isArabic ? 'التحويل غير مكتمل أو لم يتم استلامه على الرقم 01010764256.' : 'The transfer was incomplete or not received on our payment system.')}
                        </p>
                      </div>
                    )}

                    {/* User Cancellation & Withdrawal Section */}
                    {((b.status === 'pending' || b.status === 'approved') && !b.attended) && (() => {
                      const matchedEvent = events.find(e => e.id === b.eventId);
                      const evDate = b.eventDate || matchedEvent?.eventDate;
                      
                      let isCancelable = false;
                      let remainingHoursText = '';
                      let isEventPassed = false;
                      
                      if (evDate) {
                        const eventTime = new Date(evDate).getTime();
                        const nowTime = new Date().getTime();
                        const diffMs = eventTime - nowTime;
                        const diffHours = diffMs / (1000 * 60 * 60);
                        isCancelable = diffHours > 48;
                        isEventPassed = nowTime > eventTime + (24 * 60 * 60 * 1000);
                        
                        if (!isCancelable) {
                          remainingHoursText = isArabic 
                            ? 'لا يمكنك الآن الإلغاء (المتبقي أقل من 48 ساعة على الفعالية)' 
                            : 'You cannot cancel now (less than 48 hours remaining until event)';
                        }
                      } else {
                        // Default to cancelable if no date metadata is found
                        isCancelable = true;
                      }

                      if (isEventPassed) return null;

                      return (
                        <div className="mt-4 pt-3 border-t border-zinc-800/80 flex flex-col gap-2">
                          {isCancelable ? (
                            <button
                              onClick={async () => {
                                const confirmMsg = b.bookingMode === 'name_only'
                                  ? (isArabic ? 'هل تريد إلغاء طلب الحجز بالاسم؟' : 'Cancel this name-only booking request?')
                                  : isArabic
                                  ? `⚠️ هل أنت متأكد من رغبتك في إلغاء الحجز والتراجع عنه؟\n\nشروط سياسة الاسترجاع:\nسوف يتم خصم 5% كرسوم إدارية وتحويل وبنك من إجمالي مبلغ الحجز (${b.totalAmount} ج.م) والباقي يسترجع لك.\n\nهل تود تأكيد طلب الإلغاء؟`
                                  : `⚠️ Are you sure you want to cancel and withdraw your booking?\n\nRefund Policy:\nA 5% fee will be deducted from your total booking amount (${b.totalAmount} EGP) for transfer & administrative fees.\n\nDo you want to confirm cancellation?`;
                                
                                const confirmed = await triggerConfirm(confirmMsg);
                                if (confirmed) {
                                  const success = await cancelBooking(b.id);
                                  if (success) {
                                    alert(isArabic ? 'تم إلغاء الحجز بنجاح!' : 'Booking was cancelled successfully!');
                                  } else {
                                    alert(isArabic ? 'حدث خطأ أثناء محاولة إلغاء الحجز.' : 'An error occurred while cancelling the booking.');
                                  }
                                }
                              }}
                              className="w-full py-2 px-4 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-700 dark:text-red-400 border border-red-500/20 hover:border-red-500/30 text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-1.5"
                            >
                              <span>{isArabic ? 'إلغاء أو تراجع ↩️' : 'Cancel or Withdraw ↩️'}</span>
                            </button>
                          ) : (
                            <div className="text-center py-2 px-3 bg-red-950/25 border border-red-500/30 rounded-xl">
                              <span className="text-[11px] text-red-700 dark:text-red-400 font-extrabold block">
                                {remainingHoursText || (isArabic ? 'لا يمكنك الآن الإلغاء ⚠️' : 'You cannot cancel now ⚠️')}
                              </span>
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        )}
      </div>
      )}

        {archivedBookings.length > 0 && (
          <div className="mt-8 rounded-2xl border border-zinc-800 bg-zinc-950/40 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowBookingArchive(value => !value)}
              className="w-full flex items-center justify-between gap-3 px-4 py-3 text-sm font-bold text-zinc-300 hover:bg-zinc-900/70 transition-colors cursor-pointer"
              dir={lang === 'ar' ? 'rtl' : 'ltr'}
            >
              <span className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-zinc-500" />
                {lang === 'ar' ? `أرشيف الحجوزات (${archivedBookings.length})` : `Booking Archive (${archivedBookings.length})`}
              </span>
              <ChevronDown className={`h-4 w-4 text-zinc-500 transition-transform ${showBookingArchive ? 'rotate-180' : ''}`} />
            </button>
            {showBookingArchive && (
              <div className="border-t border-zinc-800 divide-y divide-zinc-800/80">
                {archivedBookings.map((booking) => {
                  const archiveLang = ticketLanguage(booking, lang);
                  const title = archiveLang === 'ar'
                    ? (booking.eventTitleAr || booking.eventTitleEn)
                    : (booking.eventTitleEn || booking.eventTitleAr);
                  const eventDate = booking.eventDate || events.find(event => event.id === booking.eventId)?.eventDate;
                  return (
                    <div key={booking.id} className="flex items-center justify-between gap-3 px-4 py-3" dir={archiveLang === 'ar' ? 'rtl' : 'ltr'}>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-zinc-300 truncate">{title}</p>
                        <p className="text-[10px] text-zinc-500 mt-1">
                          {eventDate ? new Date(eventDate).toLocaleDateString(archiveLang === 'ar' ? 'ar-EG' : 'en-US') : ''}
                          {booking.refNumber ? ` • #${booking.refNumber}` : ''}
                        </p>
                        <BookingSpecialCode personal booking={booking} lang={archiveLang} />
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[10px] font-bold text-zinc-500">
                          {booking.status === 'approved'
                            ? (archiveLang === 'ar' ? 'منتهٍ' : 'Ended')
                            : booking.status === 'cancelled'
                              ? (archiveLang === 'ar' ? 'ملغي' : 'Cancelled')
                              : (archiveLang === 'ar' ? 'مرفوض' : 'Rejected')}
                        </span>
                        <button
                          type="button"
                          onClick={() => setBookingToDelete(booking.id)}
                          className="p-1.5 rounded-lg text-zinc-500 hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
                          title={lang === 'ar' ? 'حذف سجل الحجز' : 'Delete booking record'}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

      {/* Favorite Events Section */}
      {activeSection === 'liked' && (
      <div>
        <div className="flex items-center justify-between gap-4 mb-4">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#d4af67]/20 text-[#7d2332] dark:text-[#f4d58d]">
              <Star className="h-4 w-4 fill-current" />
            </div>
            <h3 className="text-lg font-bold text-[#7d2332] dark:text-[#f4d58d]">
              {lang === 'ar' ? `الفعاليات المفضلة (${likedEvents.length})` : `My Favorite Events (${likedEvents.length})`}
            </h3>
          </div>
          {likedEvents.length > 0 && (
            <button
              onClick={async () => {
                const confirmed = await triggerConfirm(lang === 'ar' ? 'هل أنت متأكد من رغبتك في إزالة جميع الفعاليات من المفضلة؟' : 'Are you sure you want to remove all events from your favorites?');
                if (confirmed) {
                  clearAllLikedEvents();
                }
              }}
              className="px-3 py-1.5 rounded-xl border border-red-500/30 hover:border-red-500/60 bg-red-500/5 hover:bg-red-500/15 text-xs font-bold text-red-700 dark:text-red-400 transition-all cursor-pointer flex items-center gap-1.5"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{lang === 'ar' ? 'حذف الكل' : 'Delete All'}</span>
            </button>
          )}
        </div>

        {likedEvents.length === 0 ? (
          <div className="rounded-2xl border border-[#d4af67]/45 bg-[#fffaf0] dark:border-[#d4af67]/25 dark:bg-neutral-900 p-8 text-center text-[#765c54] dark:text-neutral-300 text-sm">
            {lang === 'ar' ? 'لم تحفظ أي فعالية بعد. اضغط على النجمة لحفظها في المفضلة.' : 'No saved events yet. Tap the star to save an event.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <AnimatePresence mode="popLayout">
              {likedEvents.map((ev, idx) => (
                <EventCard 
                  key={ev.id} 
                  event={ev} 
                  index={idx} 
                  onOpenMap={onOpenMap} 
                  onOpenShare={onOpenShare} 
                  isFavoritesTab={true}
                  hideAdminControls={!!adminViewUser}
                />
              ))}
            </AnimatePresence>
          </div>
        )}
      </div>
      )}
      </div>
      {/* Booking Deletion Confirmation Modals */}
      <AnimatePresence>
        {bookingToDelete && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setBookingToDelete(null)}
              className="absolute inset-0 bg-white/95 dark:bg-neutral-950/80 backdrop-blur-md"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="relative w-full max-w-md overflow-hidden rounded-3xl border border-red-500/20 bg-slate-50 dark:bg-neutral-900 p-6 shadow-2xl text-center font-sans"
              dir={lang === 'ar' ? 'rtl' : 'ltr'}
            >
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-red-500/10 text-red-700 dark:text-red-400 mx-auto mb-4 border border-red-500/20">
                <AlertTriangle className="h-6 w-6 stroke-[2]" />
              </div>
              <h3 className="text-lg font-black text-slate-900 dark:text-white mb-2">
                {lang === 'ar' ? 'تأكيد الحذف والإنتباه!' : 'Confirm Deletion!'}
              </h3>
              <p className="text-sm text-slate-500 dark:text-neutral-400 leading-relaxed mb-6">
                {lang === 'ar' 
                  ? 'هل انت متاكد انك تريد حذف هذا الحجز؟ هذا الإجراء لا يمكن التراجع عنه وسيتم إزالة بيانات التذكرة بالكامل.'
                  : 'Are you sure you want to delete this booking? This action cannot be undone and your ticket data will be completely removed.'}
              </p>
              <div className="flex gap-3">
                <button
                  disabled={deleteBkgLoading}
                  onClick={() => setBookingToDelete(null)}
                  className="flex-1 px-4 py-3 rounded-2xl bg-slate-100 dark:bg-neutral-800 hover:bg-neutral-750 text-slate-600 dark:text-neutral-300 font-bold text-xs transition-all cursor-pointer border border-neutral-700/60"
                >
                  {lang === 'ar' ? 'تراجع وإلغاء' : 'Cancel'}
                </button>
                <button
                  disabled={deleteBkgLoading}
                  onClick={() => handleDeleteBooking(bookingToDelete)}
                  className="flex-1 px-4 py-3 rounded-2xl bg-red-500 hover:bg-red-600 text-neutral-950 font-black text-xs transition-all cursor-pointer flex items-center justify-center gap-1.5 shadow-lg shadow-red-500/10"
                >
                  {deleteBkgLoading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Trash2 className="h-4 w-4" />
                  )}
                  <span>{lang === 'ar' ? 'نعم، احذف الحجز' : 'Yes, Delete'}</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}

        {confirmDeleteAll && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setConfirmDeleteAll(false)}
              className="absolute inset-0 bg-white/95 dark:bg-neutral-950/80 backdrop-blur-md"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="relative w-full max-w-md overflow-hidden rounded-3xl border border-red-500/20 bg-slate-50 dark:bg-neutral-900 p-6 shadow-2xl text-center font-sans"
              dir={lang === 'ar' ? 'rtl' : 'ltr'}
            >
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-red-500/10 text-red-700 dark:text-red-400 mx-auto mb-4 border border-red-500/20">
                <AlertTriangle className="h-6 w-6 stroke-[2]" />
              </div>
              <h3 className="text-lg font-black text-slate-900 dark:text-white mb-2">
                {lang === 'ar' ? 'انتباه! حذف جميع الحجوزات' : 'Warning! Delete All Bookings'}
              </h3>
              <p className="text-sm text-slate-500 dark:text-neutral-400 leading-relaxed mb-6">
                {lang === 'ar' 
                  ? 'هل انت متاكد انك تريد حذف جميع الحجوزات الخاصة بك؟ سيتم مسح كافة التذاكر والطلبات قيد المراجعة أو المقبولة نهائياً.'
                  : 'Are you sure you want to delete all of your bookings? All of your pending or approved tickets will be permanently deleted.'}
              </p>
              <div className="flex gap-3">
                <button
                  disabled={deleteBkgLoading}
                  onClick={() => setConfirmDeleteAll(false)}
                  className="flex-1 px-4 py-3 rounded-2xl bg-slate-100 dark:bg-neutral-800 hover:bg-neutral-750 text-slate-600 dark:text-neutral-300 font-bold text-xs transition-all cursor-pointer border border-neutral-700/60"
                >
                  {lang === 'ar' ? 'تراجع وإلغاء' : 'Cancel'}
                </button>
                <button
                  disabled={deleteBkgLoading}
                  onClick={handleDeleteAllBookings}
                  className="flex-1 px-4 py-3 rounded-2xl bg-red-500 hover:bg-red-600 text-neutral-950 font-black text-xs transition-all cursor-pointer flex items-center justify-center gap-1.5 shadow-lg shadow-red-500/10"
                >
                  {deleteBkgLoading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Trash2 className="h-4 w-4" />
                  )}
                  <span>{lang === 'ar' ? 'نعم، احذف الكل' : 'Yes, Delete All'}</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Edit Profile Modal */}
      <AnimatePresence>
        {isEditingProfile && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            {/* Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsEditingProfile(false)}
              className="absolute inset-0 bg-white/95 dark:bg-neutral-950/80 backdrop-blur-md"
            />

            {/* Modal Body */}
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="relative w-full max-w-lg max-h-[85vh] overflow-y-auto rounded-2xl border border-[#d4af67]/45 bg-[#fffaf0] dark:border-[#d4af67]/25 dark:bg-neutral-900 p-4 sm:p-6 shadow-xl text-start font-sans"
              dir={lang === 'ar' ? 'rtl' : 'ltr'}
            >
              <div className="flex items-center justify-between border-b border-slate-200/80 dark:border-white/5 pb-4 mb-4">
                <button
                  onClick={() => setIsEditingProfile(false)}
                  className="rounded-xl border border-slate-200 dark:border-white/10 bg-neutral-850 p-2 text-slate-500 dark:text-neutral-400 hover:text-white transition-colors"
                >
                  <X className="h-4 w-4" />
                </button>
                <h3 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <Edit3 className="h-5 w-5 text-[#7d2332] dark:text-[#f4d58d]" />
                  <span>{lang === 'ar' ? 'تعديل بيانات الملف الشخصي' : 'Edit Profile Information'}</span>
                </h3>
              </div>

              <div className="space-y-4">
                {/* Name */}
                <div>
                  <label className="text-xs font-bold text-slate-600 dark:text-neutral-300 block mb-1.5">
                    {lang === 'ar' ? 'الاسم بالكامل' : 'Full Name'}
                  </label>
                  <input
                    type="text"
                    autoComplete="off"
                    autoCorrect="off"
                    spellCheck={false}
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-neutral-950 py-3 px-4 text-sm font-semibold text-slate-900 dark:text-white focus:border-[#b08d57] focus:outline-none focus:ring-1 focus:ring-[#b08d57] transition-all text-right"
                  />
                </div>

                {/* Phone */}
                <div>
                  <label className="text-xs font-bold text-slate-600 dark:text-neutral-300 block mb-1.5">
                    {lang === 'ar' ? 'رقم الهاتف (لتلقي التذاكر والواتساب)' : 'Phone Number'}
                  </label>
                  <input
                    type="text"
                    autoComplete="off"
                    autoCorrect="off"
                    spellCheck={false}
                    value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                    dir="ltr"
                    className="w-full rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-neutral-950 py-3 px-4 text-sm font-semibold text-slate-900 dark:text-white focus:border-[#b08d57] focus:outline-none focus:ring-1 focus:ring-[#b08d57] transition-all text-left"
                    placeholder="e.g. 201015112185"
                  />
                </div>

                {/* Favorite Dance Styles */}
                <div>
                  <label className="text-xs font-bold text-slate-600 dark:text-neutral-300 block mb-2">
                    {lang === 'ar' ? 'أنماط رقصك المفضلة:' : 'Favorite Dance Styles:'}
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-[160px] overflow-y-auto p-2 bg-white/95 dark:bg-neutral-950/50 rounded-2xl border border-slate-200/80 dark:border-white/5">
                    {ALL_DANCE_STYLES.map((style) => {
                      const isSelected = editStyles.includes(style);
                      return (
                        <button
                          key={style}
                          onClick={() => {
                            if (isSelected) {
                              setEditStyles(editStyles.filter((s) => s !== style));
                            } else {
                              setEditStyles([...editStyles, style]);
                            }
                          }}
                          className={`flex items-center justify-between p-2 rounded-xl border text-xs font-semibold transition-all ${
                            isSelected
                              ? 'border-amber-400 bg-amber-500/10 text-[#7d2332] dark:text-[#f4d58d]'
                              : 'border-slate-200/80 dark:border-white/5 bg-slate-50 dark:bg-neutral-900 text-slate-500 dark:text-neutral-400 hover:border-white/25 hover:text-white'
                          }`}
                        >
                          {isSelected ? (
                            <Check className="h-3 w-3 text-[#7d2332] dark:text-[#f4d58d]" />
                          ) : (
                            <div className="h-3 w-3" />
                          )}
                          <span className="truncate">{style}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Account Tier Selection */}
                <div>
                  <label className="text-xs font-bold text-slate-600 dark:text-neutral-300 block mb-2">
                    {lang === 'ar' ? 'نوع باقة الحساب:' : 'Account Tier:'}
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {/* Free */}
                    <button
                      type="button"
                      onClick={() => setEditAccountTier('free')}
                      className={`p-2.5 rounded-2xl border text-center transition-all cursor-pointer ${
                        editAccountTier === 'free'
                          ? 'border-emerald-400 bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-400'
                          : 'border-neutral-700 bg-slate-50 dark:bg-neutral-900 text-slate-600 dark:text-neutral-300 hover:border-emerald-400/50 hover:text-white'
                      }`}
                    >
                      <div className="text-xs font-bold mb-0.5 flex items-center justify-center gap-1">
                        <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                        {lang === 'ar' ? 'مجاني' : 'Free'}
                      </div>
                      <div className="text-[10px] text-slate-600 dark:text-neutral-300">{lang === 'ar' ? 'حساب عادي' : 'Standard'}</div>
                    </button>

                    {/* Featured */}
                    <button
                      type="button"
                      onClick={() => setEditAccountTier('featured')}
                      className={`p-2.5 rounded-2xl border text-center transition-all cursor-pointer ${
                        editAccountTier === 'featured'
                          ? 'border-sky-400 bg-sky-500/15 text-sky-300 ring-1 ring-sky-400'
                          : 'border-neutral-700 bg-slate-50 dark:bg-neutral-900 text-slate-600 dark:text-neutral-300 hover:border-sky-400/50 hover:text-white'
                      }`}
                    >
                      <div className="text-xs font-bold mb-0.5 flex items-center justify-center gap-1">
                        <Sparkles className="h-3.5 w-3.5 text-sky-400" />
                        {lang === 'ar' ? 'مميز' : 'Featured'}
                      </div>
                      <div className="text-[10px] text-slate-600 dark:text-neutral-300">{lang === 'ar' ? 'حساب مميز' : 'Featured'}</div>
                    </button>

                    {/* VIP */}
                    <button
                      type="button"
                      onClick={() => setEditAccountTier('vip')}
                      className={`p-2.5 rounded-2xl border text-center transition-all cursor-pointer ${
                        editAccountTier === 'vip'
                          ? 'border-amber-400 bg-amber-500/15 text-[#7d2332] dark:text-[#f4d58d] gold-glow ring-1 ring-amber-400'
                          : 'border-neutral-700 bg-slate-50 dark:bg-neutral-900 text-slate-600 dark:text-neutral-300 hover:border-amber-400/50 hover:text-white'
                      }`}
                    >
                      <div className="text-xs font-bold mb-0.5 flex items-center justify-center gap-1">
                        <Crown className="h-3.5 w-3.5 text-[#7d2332] dark:text-[#f4d58d]" />
                        {lang === 'ar' ? 'VIP' : 'VIP'}
                      </div>
                      <div className="text-[10px] text-slate-600 dark:text-neutral-300">{lang === 'ar' ? 'عضوية فاخرة' : 'Luxury VIP'}</div>
                    </button>
                  </div>
                </div>
              </div>

              {/* Footer Actions */}
              <div className="flex items-center gap-3 pt-4 mt-6 border-t border-slate-200/80 dark:border-white/5">
                <button
                  onClick={() => {
                    updateUserProfile(editName.trim(), editPhone.trim(), editStyles, editAccountTier);
                    setIsEditingProfile(false);
                  }}
 className="flex-1 rounded-2xl bg-gradient-to-r from-[#5b1220] to-[#8a2636] py-3 text-sm font-bold text-[#f4d58d] hover:from-[#741523] hover:to-[#9a3040] transition-all"
                >
                  {lang === 'ar' ? 'حفظ التغييرات' : 'Save Changes'}
                </button>
                <button
                  onClick={() => setIsEditingProfile(false)}
                  className="rounded-2xl border border-slate-200 dark:border-white/10 bg-neutral-850 px-6 py-3 text-sm font-semibold text-slate-600 dark:text-neutral-300 hover:bg-neutral-700 transition-colors"
                >
                  {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Full-Screen QR Code Modal for approved ticket gate scanning */}
      {qrModalBooking && qrModalBooking.userId === user?.id && (
        <div className="fixed inset-0 z-[9999] bg-black/90 backdrop-blur-md flex items-center justify-center p-4 animate-fadeIn" dir={qrLang === 'ar' ? 'rtl' : 'ltr'}>
          <div className="bg-zinc-900 border border-amber-500/40 rounded-3xl p-6 max-w-sm w-full text-center space-y-5 relative shadow-2xl">
            <button
              onClick={() => setQrModalBooking(null)}
              className="absolute top-4 right-4 p-2 rounded-full bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="space-y-1 pt-2">
              <span className="text-xs font-bold text-[#7d2332] dark:text-[#f4d58d] uppercase tracking-wider block">
                {qrLang === 'ar' ? 'تذكرة دخول معتمدة ورسمية' : 'Official Entry Pass'}
              </span>
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white line-clamp-1">
                {qrLang === 'ar' ? (qrModalBooking.eventTitleAr || qrModalBooking.eventTitleEn) : (qrModalBooking.eventTitleEn || qrModalBooking.eventTitleAr)}
              </h3>
              <p className="text-xs text-zinc-400 font-mono">
                REF: <span className="text-[#7d2332] dark:text-[#f4d58d] font-bold">{qrModalBooking.refNumber}</span>
              </p>
            </div>

            {/* Extra Large QR code image */}
            <div className="bg-white p-4 rounded-2xl border-4 border-amber-500 shadow-2xl mx-auto w-64 h-64 sm:w-72 sm:h-72 flex items-center justify-center">
              <img 
                src={`https://api.qrserver.com/v1/create-qr-code/?size=400x400&color=245-158-11&data=${encodeURIComponent(
                  'https://cityeve.online' + '/?verify=' + qrModalBooking.id
                )}`}
                className="w-full h-full object-contain"
                alt="Full Screen QR"
              />
            </div>

            <div className="space-y-2">
              <div className="py-2 px-5 bg-amber-500/10 border border-amber-500/30 rounded-2xl text-[#7d2332] dark:text-[#f4d58d] font-mono font-black text-xl tracking-widest inline-block shadow-inner">
                {qrModalBooking.accessCode || 'DWM-ACTIVE'}
              </div>
              <p className="text-xs text-zinc-300 leading-relaxed font-medium">
                {qrLang === 'ar'
                  ? '💡 يُنصح برفع إضاءة الشاشة للحد الأقصى لسهولة المسح الضوئي عند البوابة.' 
                  : '💡 Please increase your screen brightness for fast scanning at the gate.'}
              </p>
            </div>

            <button
              onClick={() => setQrModalBooking(null)}
              className="w-full py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-extrabold text-sm transition cursor-pointer shadow-lg"
            >
              {qrLang === 'ar' ? 'إغلاق الشاشة' : 'Close'}
            </button>
          </div>
        </div>
      )}
      <AnimatePresence>
        {attendanceEventId && attendanceSub && canManageAdAttendance(attendanceSub) && (
          <ActualAttendanceModal
            eventId={attendanceEventId}
            sub={attendanceSub}
            onClose={() => {
              setAttendanceEventId(null);
              setAttendanceSub(null);
            }}
          />
        )}
        {manageStaffSub && canManageAdAttendance(manageStaffSub) && (
          <StaffManagementModal
            adSubmission={manageStaffSub}
            onClose={() => setManageStaffSub(null)}
            onSaved={(newSettings) => {
              setAdSubmissions(prev => prev.map(s => {
                if (s.id === manageStaffSub.id) {
                  return {
                    ...s,
                    staffSettings: newSettings,
                    eventData: s.eventData ? { ...s.eventData, staffSettings: newSettings } : undefined
                  };
                }
                return s;
              }));
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
};
