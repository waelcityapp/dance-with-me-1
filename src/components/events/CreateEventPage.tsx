import { tiers, useAdAvailability } from '../AdAvailability';
import { changesEdition } from '../../../shared/adEdition.js';
import { editionWarning } from '../../lib/adEdition';
import { adAppearanceOption, adAppearancePrompt } from './AdLanguageSelect';
import { useAdTranslation } from './useAdTranslation';
import { adContentLanguages, normalizeAdContent, resolveEventLanguage } from '../../../shared/adLanguage.js';
import { cairoEventStart } from '../../../shared/eventStartTime.js';
import type { AdRenewalDraft } from '../../types';
import { adCategories as AD_CATEGORIES } from '../../../shared/adCategories.js';
import { fetchVerifiedPricing } from '../../lib/firebase';
import { maxAdDays, minAdDays, quoteAd } from '../../../shared/adPricing.js';
import { dateMillis, hasValidSubmissionEnd, recordedEventDate, scheduledEventEnd } from '../../../shared/eventExpiry.js';
import { prepareLifecycleUpload, retainReplacedMedia } from '../../utils/cloudinary';
import { DayMonthYearField, EventEndFields, EventStartTimeField } from './EventStartTimeField';
import React, { useEffect, useState, useRef } from 'react';
import { useApp } from '../../context/AppContext';
import { 
  Sparkles, 
  Crown,
  Video, 
  Image as ImageIcon, 
  MapPin, 
  Phone, 
  Calendar, 
  DollarSign, 
  ArrowLeft, 
  Music, 
  Tag,
  CheckCircle,
  AlertCircle,
  Clock,
  ShieldCheck,
  CreditCard,
  Smartphone,
  Lock,
  Check,
  Plus,
  Minus,
  Camera,
  FolderOpen,
  Upload,
  X,
  Maximize2,
  Compass,
  UserCheck,
  Eye,
  EyeOff,
  FileText,
  Edit3,
  Activity,
  ChevronRight,
  ChevronLeft,
  ChevronUp,
  Languages,
  Loader2,
  Globe,
  Gift,
  Zap,
  Store,
  Briefcase
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { DanceCategory, DanceStyle, ALL_DANCE_STYLES, getStyleLabel, DanceEvent } from '../../types';
import { EventPaymentCheckout } from './EventPaymentCheckout';
import { convertCloudStorageUrl, isGoogleDriveUrl, getGoogleDrivePreviewUrl, getSafePlayableVideoUrl } from '../../lib/mediaUtils';
import { FullscreenVideoModal } from './FullscreenVideoModal';
import { EventCard } from './EventCard';

// Helper to parse coordinates from any Google Maps URL structure
const parseCoordinates = (url: string): { lat: number | null; lng: number | null } => {
  const defaultCoords = { lat: null, lng: null };
  if (!url) return defaultCoords;

  try {
    // 1. Check for @lat,lng
    const atMatch = url.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
    if (atMatch) {
      return { lat: parseFloat(atMatch[1]), lng: parseFloat(atMatch[2]) };
    }

    // 2. Check for q=lat,lng or query=lat,lng
    const qMatch = url.match(/[?&](q|query|saddr|daddr)=(-?\d+\.\d+),(-?\d+\.\d+)/);
    if (qMatch) {
      return { lat: parseFloat(qMatch[2]), lng: parseFloat(qMatch[3]) };
    }

    // 3. Check for general path coordinate pair /lat,lng
    const pathMatch = url.match(/\/(-?\d+\.\d+),(-?\d+\.\d+)/);
    if (pathMatch) {
      return { lat: parseFloat(pathMatch[1]), lng: parseFloat(pathMatch[2]) };
    }
  } catch (e) {
    console.error('Failed to parse coordinates from URL', e);
  }

  return defaultCoords;
};

interface CreateEventPageProps {
  onComplete: () => void;
  onCancel?: () => void;
  initialAdType?: 'vip' | 'standard' | 'free' | null;
  renewal?: AdRenewalDraft | null;
}

type AdCategory = Exclude<DanceCategory, 'all'>;

const draftPrefix = 'cityeve:create-ad-draft:v2:';
type CreateAdDraft = Record<string, any>;

const hasCreateAdDraftContent = (draft: CreateAdDraft | null): boolean => {
  if (!draft || typeof draft !== 'object') return false;
  const contentKeys = [
    'titleAr', 'titleEn', 'descAr', 'descEn', 'category', 'subcategory',
    'mediaUrl', 'priceAr', 'priceEn', 'eventDate', 'eventStartTime', 'eventEndDate', 'eventEndTime', 'phone', 'whatsapp',
    'organizerName', 'locationNameAr', 'locationNameEn', 'addressAr',
    'addressEn', 'governorateAr', 'governorateEn', 'areaAr', 'areaEn',
    'googleMapsUrl', 'searchKeywordsText',
  ];
  return adContentLanguages.includes(draft.contentLangMode) || contentKeys.some(key => {
    const value = draft[key];
    if (Array.isArray(value)) return value.length > 0;
    return typeof value === 'string' ? value.trim().length > 0 : Boolean(value);
  }) || (Array.isArray(draft.selectedStyles) && draft.selectedStyles.length > 0);
};

const readCreateAdDraft = (draftKey: string): CreateAdDraft | null => {
  try {
    const raw = localStorage.getItem(draftKey);
    const draft = raw ? JSON.parse(raw) : null;
    if (!hasCreateAdDraftContent(draft)) {
      localStorage.removeItem(draftKey);
      return null;
    }
    return draft;
  } catch (e) { return null; }
};

function previousAdValues({ submission, event }: AdRenewalDraft): CreateAdDraft {
  const location = event.location;
  const contact = event.contact;
  const end = event.eventEndDate || event.endDate || '';
  const timestamp = Date.parse(end);
  const endParts = Number.isFinite(timestamp) ? new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(timestamp) : [];
  const part = (type: string) => endParts.find(value => value.type === type)?.value;
  const usesEndTimestamp = Boolean(part('year') && end.includes('T'));
  return {
    adType: event.adType || submission.adType || (event.isFeatured ? 'vip' : 'standard'),
    contentLangMode: resolveEventLanguage(event, submission).mode,
    titleAr: event.titleAr, titleEn: event.titleEn, descAr: event.descriptionAr, descEn: event.descriptionEn,
    category: event.category, subcategory: event.subcategory || submission.subcategory,
    mediaType: event.mediaType, mediaUrl: event.mediaUrl,
    priceAr: event.priceAr, priceEn: event.priceEn, eventDate: recordedEventDate(event).slice(0, 10),
    eventStartTime: event.eventStartTime, eventEndDate: usesEndTimestamp ? `${part('year')}-${part('month')}-${part('day')}` : end.slice(0, 10),
    eventEndTime: event.eventEndTime || (usesEndTimestamp ? `${part('hour')}:${part('minute')}` : ''),
    phone: contact?.phone || submission.phone, whatsapp: contact?.whatsapp, organizerName: contact?.organizerName,
    locationNameAr: location?.nameAr, locationNameEn: location?.nameEn, addressAr: location?.addressAr, addressEn: location?.addressEn,
    governorateAr: location?.governorateAr, governorateEn: location?.governorateEn, areaAr: location?.areaAr, areaEn: location?.areaEn,
    googleMapsUrl: location?.googleMapsUrl, selectedStyles: event.styles, searchKeywordsText: event.searchKeywords?.join(', '),
    showViewsCount: event.showViewsCountToAdvertiser === true,
    subscriptionDays: Math.min(maxAdDays, Math.max(minAdDays, event.adDurationDays || submission.pricing?.days || minAdDays)),
  };
}

const videoLimitSeconds = { vip: 60, standard: 30 } as const;

function readAdVideoDuration(src: string): Promise<number> {
  return new Promise(resolve => {
    const video = document.createElement('video');
    const finish = (seconds: number) => {
      clearTimeout(timeout);
      video.onloadedmetadata = video.onerror = null;
      video.removeAttribute('src');
      video.load();
      resolve(seconds);
    };
    const timeout = window.setTimeout(() => finish(NaN), 15000);
    video.preload = 'metadata';
    video.onloadedmetadata = () => finish(video.duration);
    video.onerror = () => finish(NaN);
    video.src = src;
  });
}

function videoDurationError(seconds: number, limit: number, ar: boolean) {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return ar ? 'تعذّر التحقق من مدة الفيديو. اختر ملف فيديو صالحًا.' : 'Could not verify video duration. Choose a valid video.';
  }
  if (seconds <= limit) return null;
  return ar
    ? `مدة الفيديو أطول من المسموح. الحد الأقصى لهذه الفئة ${limit} ثانية. قصّر الفيديو أو اختر فيديو آخر.`
    : `This video exceeds the ${limit}-second limit for this plan. Trim it or choose another video.`;
}

function AdComparison({ types }: { types: readonly (typeof tiers[number])[] }) {
  const { lang } = useApp();
  const [expanded, setExpanded] = useState(false);
  const [pricing, setPricing] = useState<Awaited<ReturnType<typeof fetchVerifiedPricing>> | null>(null);
  const [loading, setLoading] = useState(true);
  const request = useRef(0);
  const ar = lang === 'ar';
  const refresh = async () => {
    const id = ++request.current;
    setLoading(true);
    try {
      const config = await fetchVerifiedPricing();
      if (id === request.current) setPricing(config);
    } catch {
      if (id === request.current) setPricing(null);
    } finally {
      if (id === request.current) setLoading(false);
    }
  };
  const price = (type: 'vip' | 'standard', field: 'image' | 'video' | 'extraDayRate' | 'videoSurchargePercentage') => {
    if (loading) return '…';
    if (!pricing) return '—';
    const quote = quoteAd(pricing, type, minAdDays, field === 'video' ? 'video' : 'image');
    if (!quote) return '—';
    if (field === 'videoSurchargePercentage') return `${quote.videoSurchargePercentage}%`;
    const amount = field === 'extraDayRate' ? quote.extraDayRate : quote.total;
    return `${amount} ${ar ? 'ج.م' : 'EGP'}`;
  };
  const videoPrice = (tier: keyof typeof videoLimitSeconds) => (
    <>
      {price(tier, 'video')}
      <small className="mt-0.5 block text-[11px] leading-snug text-neutral-600 dark:text-neutral-300">
        {ar ? `حد أقصى ${videoLimitSeconds[tier]} ثانية` : `Max ${videoLimitSeconds[tier]} seconds`}
      </small>
    </>
  );
  const yes = ar ? 'متاح' : 'Yes';
  const no = ar ? 'غير متاح' : 'No';
  const duration = ar ? `${minAdDays}–${maxAdDays} يوم` : `${minAdDays}–${maxAdDays} days`;
  const rows: [string, React.ReactNode, React.ReactNode, React.ReactNode][] = [
    [ar ? 'الظهور' : 'Placement', ar ? 'في الصدارة' : 'First', types.includes('vip') ? (ar ? 'بعد VIP' : 'After VIP') : (ar ? 'في الصدارة' : 'First'), ar ? 'بعد المدفوع' : 'After paid ads'],
    [ar ? 'سعر الإعلان بصورة' : 'Image ad price', price('vip', 'image'), price('standard', 'image'), ar ? 'مجانًا' : 'Free'],
    [ar ? 'سعر الإعلان بفيديو' : 'Video ad price', videoPrice('vip'), videoPrice('standard'), no],
    [ar ? 'سعر اليوم الإضافي' : 'Base price per extra day', price('vip', 'extraDayRate'), price('standard', 'extraDayRate'), no],
    [ar ? 'نسبة زيادة الفيديو' : 'Video surcharge', price('vip', 'videoSurchargePercentage'), price('standard', 'videoSurchargePercentage'), no],
    [ar ? 'مدة الإعلان' : 'Duration', duration, duration, ar ? '٧ أيام' : '7 days'],
    [ar ? 'إشعار على الموبايل' : 'Mobile notification', ar ? 'عند النشر للمشتركين في التنبيهات' : 'At publication for opted-in users', no, no],
    [ar ? 'تواصل مباشر' : 'Direct contact', yes, yes, no],
    [ar ? 'الحفظ في المفضلة' : 'Save to favorites', yes, yes, no],
  ];

  return (
    <details className="mb-3 rounded-xl border border-amber-400/60 bg-white dark:bg-neutral-900 text-neutral-800 dark:text-neutral-100"
      onToggle={event => {
        setExpanded(event.currentTarget.open);
        if (event.currentTarget.open) void refresh();
        else setLoading(true);
      }}>
      <summary className="cursor-pointer rounded-xl bg-amber-400/20 p-3 text-center text-sm font-bold text-[#78101F] dark:text-amber-300">
        {expanded ? (ar ? 'إغلاق المقارنة' : 'Close comparison') : (ar ? 'قارن المزايا والأسعار' : 'Compare features and prices')}
      </summary>
      {!loading && !pricing && (
        <p role="alert" className="p-2 text-center text-sm">
          {ar ? 'تعذّر تحميل الأسعار.' : 'Could not load prices.'}
          <button type="button" className="mx-2 underline" onClick={refresh}>{ar ? 'إعادة المحاولة' : 'Retry'}</button>
        </p>
      )}
      <table className="w-full table-fixed text-center text-xs sm:text-sm" aria-busy={loading}>
        <caption className="py-2 font-bold text-[#78101F] dark:text-amber-300">
          {ar ? `الأسعار لمدة ${minAdDays} أيام (الحد الأدنى)` : `Prices shown are for the minimum duration of ${minAdDays} days.`}
        </caption>
        <thead>
          <tr>
            {[ar ? 'الميزة' : 'Feature', 'VIP', ar ? 'مميز' : 'Featured', ar ? 'مجاني' : 'Free'].filter((_, i) => !i || types.includes(tiers[i - 1])).map(label =>
              <th key={label} scope="col" className="py-3">{label}</th>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map(([feature, ...values]) => (
            <tr key={feature} className="border-t border-neutral-200 dark:border-neutral-700">
              <th scope="row" className="px-1 py-2">{feature}</th>
              {values.filter((_, i) => types.includes(tiers[i])).map((value, i) => (
                <td key={i} className="px-1 py-2 first-of-type:bg-amber-400/10"><bdi>{value}</bdi></td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mx-2 mt-2 rounded-lg bg-amber-400/10 p-2 text-start text-xs font-semibold leading-relaxed">
        {ar
          ? 'تُحسب زيادة الفيديو على إجمالي سعر الإعلان، بما فيه تكلفة كل الأيام الإضافية. سعر الفيديو في الجدول يشمل الزيادة بالفعل.'
          : 'The video surcharge applies to the full ad price, including all extra days. The video price shown already includes it.'}
      </p>
      {types.includes('free') && <p className="p-3 text-xs font-semibold">{ar ? 'تقدر تنشر إعلان مجاني واحد كل أسبوع.' : 'You can post one free ad per week.'}</p>}
      <button
        type="button"
        className="w-full min-h-11 rounded-b-xl border-t border-amber-400/50 bg-amber-400/10 hover:bg-amber-400/25 text-sm font-bold text-[#78101F] dark:text-amber-300 cursor-pointer"
        onClick={event => {
          const panel = event.currentTarget.closest('details');
          if (!panel) return;
          panel.open = false;
          panel.querySelector('summary')?.focus();
        }}
      >
        <span aria-hidden="true">× </span>
        {ar ? 'إغلاق المقارنة' : 'Close comparison'}
      </button>
    </details>
  );
}

export const CreateEventPage: React.FC<CreateEventPageProps> = ({ onComplete, onCancel, initialAdType = null, renewal }) => {
  const { lang, user, triggerConfirm, addNewEvent, updateEvent, editingEvent, setEditingEvent, isAdminUnlocked, pricingConfig, loadPricingConfig } = useApp();
  const draftKey = draftPrefix + (user ? (user.isAdmin ? 'admin:' : 'member:') + user.id : 'guest');
  const [savedDraft] = useState<CreateAdDraft | null>(() => renewal ? previousAdValues(renewal) : editingEvent ? null : readCreateAdDraft(draftKey));
  const [mediaAdId] = useState(() => renewal?.submission.id || editingEvent?.adSubmissionId || editingEvent?.archiveSubmissionId
    || editingEvent?.id || savedDraft?.mediaAdId || `sub-${crypto.randomUUID()}`);
  const hasRestoredDraft = !renewal && Boolean(savedDraft);

  const [adType, setAdType] = useState<'vip' | 'standard' | 'free' | null>(savedDraft?.adType || initialAdType || (editingEvent ? ((editingEvent.adType as any) || 'vip') : null));
  const isFreeAd = adType === 'free';
  const isNewFreeAd = isFreeAd && !editingEvent && !renewal;
  const isFreeAdRef = useRef(isFreeAd);
  isFreeAdRef.current = isFreeAd;
  const [isEditingAdType, setIsEditingAdType] = useState(false);
  const [contentLangMode, setContentLangMode] = useState<'both' | 'ar' | 'en' | null>(
    () => adContentLanguages.includes(savedDraft?.contentLangMode) ? savedDraft?.contentLangMode : editingEvent ? resolveEventLanguage(editingEvent).mode : null
  );
  const [isEditingLangMode, setIsEditingLangMode] = useState(false);
  const [isLoadingPricing, setIsLoadingPricing] = useState(false);
  const [step, setStep] = useState<'form' | 'payment'>('form');
  const [titleAr, setTitleAr] = useState(savedDraft?.titleAr ?? (editingEvent ? editingEvent.titleAr : ''));
  const [titleEn, setTitleEn] = useState(savedDraft?.titleEn ?? (editingEvent ? editingEvent.titleEn : ''));
  const [descAr, setDescAr] = useState(savedDraft?.descAr ?? (editingEvent ? editingEvent.descriptionAr : ''));
  const [descEn, setDescEn] = useState(savedDraft?.descEn ?? (editingEvent ? editingEvent.descriptionEn : ''));
  const { isTranslating, handleTranslate } = useAdTranslation({ titleAr, titleEn, descAr, descEn }, contentLangMode === 'both');

  const [category, setCategory] = useState<AdCategory | undefined>(savedDraft?.category || editingEvent?.category);
  const titleExamples: Record<string, { ar: string; en: string }> = {
    party: { ar: 'مثال: مهرجان صيفي للموسيقى والفنون في القاهرة', en: 'e.g. Cairo Summer Music & Arts Festival' },
    course: { ar: 'مثال: ورشة تصوير فوتوغرافي للمبتدئين', en: 'e.g. Beginner Photography Workshop' },
    trip: { ar: 'مثال: رحلة يوم كامل إلى واحة الفيوم', en: 'e.g. Full-Day Trip to Fayoum Oasis' },
    exhibition: { ar: 'مثال: معرض الفن المعاصر في القاهرة', en: 'e.g. Contemporary Art Exhibition in Cairo' },
    services: { ar: 'مثال: شركة تنظيم حفلات ومؤتمرات', en: 'e.g. Event Planning & Conference Services' },
    jobs: { ar: 'مثال: مطلوب منسق فعاليات بدوام جزئي', en: 'e.g. Part-Time Event Coordinator Wanted' },
  };
  const titlePlaceholder = titleExamples[category || 'party'] || titleExamples.party;
  const [subcategory, setSubcategory] = useState<string | undefined>(savedDraft?.subcategory || editingEvent?.subcategory);
  const [mediaType, setMediaType] = useState<'video' | 'image'>(savedDraft?.mediaType || (editingEvent ? editingEvent.mediaType : 'image'));
  const [mediaUrl, setMediaUrl] = useState(savedDraft?.mediaUrl ?? (editingEvent ? editingEvent.mediaUrl : ''));
  const [priceAr, setPriceAr] = useState(savedDraft?.priceAr ?? (editingEvent?.priceAr || ''));
  const [priceEn, setPriceEn] = useState(savedDraft?.priceEn ?? (editingEvent?.priceEn || ''));
  const [eventEndDate, setEventEndDate] = useState(savedDraft?.eventEndDate ?? editingEvent?.eventEndDate ?? '');
  const [eventEndTime, setEventEndTime] = useState(savedDraft?.eventEndTime ?? editingEvent?.eventEndTime ?? '');
  const [eventStartTime, setEventStartTime] = useState(savedDraft?.eventStartTime ?? editingEvent?.eventStartTime ?? '');
  const [eventDate, setEventDate] = useState(() => {
    if (savedDraft?.eventDate) return savedDraft.eventDate;
    if (editingEvent) {
      try {
        return new Date(editingEvent.eventDate).toISOString().split('T')[0];
      } catch (e) {}
    }
    return '';
  });
  const [phone, setPhone] = useState(savedDraft?.phone ?? (editingEvent?.contact.phone || ''));
  const [whatsapp, setWhatsapp] = useState(savedDraft?.whatsapp ?? (editingEvent?.contact.whatsapp || ''));
  const [organizerName, setOrganizerName] = useState(
    savedDraft?.organizerName ?? (editingEvent?.contact?.organizerName || '')
  );
  const [locationNameAr, setLocationNameAr] = useState(savedDraft?.locationNameAr ?? (editingEvent?.location.nameAr || ''));
  const [locationNameEn, setLocationNameEn] = useState(savedDraft?.locationNameEn ?? (editingEvent?.location.nameEn || ''));
  const [addressAr, setAddressAr] = useState(savedDraft?.addressAr ?? (editingEvent?.location.addressAr || ''));
  const [addressEn, setAddressEn] = useState(savedDraft?.addressEn ?? (editingEvent?.location.addressEn || ''));
  const [governorateAr, setGovernorateAr] = useState(savedDraft?.governorateAr ?? (editingEvent?.location.governorateAr || ''));
  const [governorateEn, setGovernorateEn] = useState(savedDraft?.governorateEn ?? (editingEvent?.location.governorateEn || ''));
  const [areaAr, setAreaAr] = useState(savedDraft?.areaAr ?? (editingEvent?.location.areaAr || ''));
  const [areaEn, setAreaEn] = useState(savedDraft?.areaEn ?? (editingEvent?.location.areaEn || ''));
  const [googleMapsUrl, setGoogleMapsUrl] = useState(savedDraft?.googleMapsUrl ?? (editingEvent?.location.googleMapsUrl || ''));
  const [selectedStyles, setSelectedStyles] = useState<DanceStyle[]>(savedDraft?.selectedStyles || editingEvent?.styles || []);
  const [searchKeywordsText, setSearchKeywordsText] = useState<string>(savedDraft?.searchKeywordsText ?? (editingEvent?.searchKeywords || []).join(', '));
  const [position, setPosition] = useState<number>(savedDraft?.position ?? (editingEvent && editingEvent.position !== undefined ? editingEvent.position : 0));
  const [adNumber, setAdNumber] = useState<string>(savedDraft?.adNumber ?? (editingEvent && editingEvent.adNumber ? editingEvent.adNumber : ''));
  const [showViewsCount, setShowViewsCount] = useState<boolean>(editingEvent?.showViewsCountToAdvertiser === true);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [isUploadingMedia, setIsUploadingMedia] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isFullscreenVideoOpen, setIsFullscreenVideoOpen] = useState(false);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  
  const [createTab, setCreateTab] = useState<'form' | 'preview'>(savedDraft?.createTab === 'preview' ? 'preview' : 'form');
  const [selectedPreviewLang, setPreviewLang] = useState<'ar' | 'en'>(() =>
    savedDraft?.previewLang === 'en' ? 'en' : 'ar'
  );
  const fieldLabel = (fieldLang: 'ar' | 'en', arabic: string, english: string) => {
    const label = lang === 'ar' ? arabic : english;
    if (contentLangMode !== 'both' || fieldLang === lang) return label;
    return `${label} (${fieldLang === 'en' ? 'English' : 'Arabic'})`;
  };
  const previewLang = contentLangMode === 'ar' || contentLangMode === 'en' ? contentLangMode : selectedPreviewLang;
  const [previewAlert, setPreviewAlert] = useState<string | null>(null);
  const [classificationError, setClassificationError] = useState<string | null>(null);

  const adTitleAr = contentLangMode === 'en' ? '' : titleAr;
  const adTitleEn = contentLangMode === 'ar' ? '' : titleEn;
  const adDescriptionAr = contentLangMode === 'en' ? '' : descAr;
  const adDescriptionEn = contentLangMode === 'ar' ? '' : descEn;

  // Apply free-ad limits to restored drafts and when changing the selected plan.
  useEffect(() => {
    if (!isFreeAd) return;
    setSubscriptionDays(7);
    if (mediaType === 'video') {
      setMediaType('image');
      setMediaUrl('');
      setPendingFile(null);
      setUploadedFileName(null);
      setCreateTab('form');
      setStep('form');
    }
    if (!editingEvent) {
      setPriceAr('');
      setPriceEn('');
      setSelectedStyles([]);
      setSearchKeywordsText('');
      setOrganizerName('');
      setPhone('');
      setWhatsapp('');
    }
  }, [isFreeAd, mediaType, editingEvent]);

  const selectedCategory = AD_CATEGORIES.find(item => item.id === category);
  const selectedSubcategory = selectedCategory?.subcategories.find(item => item.id === subcategory);
  const shouldShowDanceStyles = !isFreeAd && selectedSubcategory?.supportsDanceStyles === true;
  const normalizedSearchKeywords = searchKeywordsText
    .split(/[,،\n]/)
    .map(value => value.trim())
    .filter(Boolean)
    .filter((value, index, values) => values.findIndex(item => item.toLocaleLowerCase() === value.toLocaleLowerCase()) === index)
    .slice(0, 15);
  const isClassificationComplete = Boolean(selectedCategory && selectedSubcategory);
  const selectCategory = (nextCategory: AdCategory) => { setCategory(nextCategory); setSubcategory(undefined); setSelectedStyles([]); setClassificationError(null); };
  const selectSubcategory = (nextSubcategory: string) => { const next = selectedCategory?.subcategories.find(item => item.id === nextSubcategory); setSubcategory(nextSubcategory); if (!next?.supportsDanceStyles) setSelectedStyles([]); setClassificationError(null); };
  const returnToMainCategories = () => { setCategory(undefined); setSubcategory(undefined); setSelectedStyles([]); setClassificationError(null); };
  const validateClassification = () => {
    if (isFreeAd && (mediaType !== 'image' || !mediaUrl || mediaUrl.startsWith('blob:') || isUploadingMedia)) {
      alert(lang === 'ar' ? 'حمّل صورة واحدة وانتظر اكتمال رفعها قبل المتابعة.' : 'Upload one image and wait for the upload to finish before continuing.');
      return false;
    }
    if (!category) { setClassificationError(lang === 'ar' ? 'اختر القسم الرئيسي أولًا.' : 'Please select a main category first.'); return false; }
    if (!selectedSubcategory) { setClassificationError(lang === 'ar' ? 'اختر التصنيف الفرعي قبل المتابعة.' : 'Please select a subcategory before continuing.'); return false; }
    return true;
  };

  React.useEffect(() => {
    if (renewal) void loadPricingConfig();
    if (initialAdType) {
      setAdType(initialAdType);
      if (initialAdType === 'free') {
        setSubscriptionDays(7);
      }
      loadPricingConfig();
    }
  }, [initialAdType, renewal]);


  // Link violation detection
  const urlRegex = /(https?:\/\/[^\s]+)|(www\.[^\s]+)|([a-zA-Z0-9-]+\.(com|net|org|io|me|co|eg|sa|ae|app|link)(?:\/[^\s]*)?)/i;
  const [hasUrlViolation, setHasUrlViolation] = useState(false);
  const [mapsUrlError, setMapsUrlError] = useState(false);
  
  React.useEffect(() => {
    // Only block URLs in text fields, not in the mediaUrl or googleMapsUrl
    const urlRegex = /(https?:\/\/[^\s]+)|(www\.[^\s]+)|([a-zA-Z0-9-]+\.(com|net|org|io|me|co|eg|sa|ae|app|link)(?:\/[^\s]*)?)/i;
    const hasViolation = [adTitleAr, adTitleEn, adDescriptionAr, adDescriptionEn].some(text => urlRegex.test(text));
    setHasUrlViolation(hasViolation);
  }, [adTitleAr, adTitleEn, adDescriptionAr, adDescriptionEn]);

  React.useEffect(() => {
    if (googleMapsUrl && googleMapsUrl.trim() !== '') {
      const mapsRegex = /(https?:\/\/)?(www\.)?(google\.com\/maps|maps\.google\.com|goo\.gl\/maps|maps\.app\.goo\.gl)/i;
      setMapsUrlError(!mapsRegex.test(googleMapsUrl));
    } else {
      setMapsUrlError(false);
    }
  }, [googleMapsUrl]);
  
  // Cloudinary configuration credentials from environment variables (safe and secure for git)

  const cameraInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Client-side automatic image compression helper
  const compressImage = (file: File): Promise<File> => {
    return new Promise((resolve) => {
      // If the file is small enough (< 300KB), don't compress
      if (file.size < 300 * 1024) {
        resolve(file);
        return;
      }
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = (event) => {
        const img = new Image();
        img.src = event.target?.result as string;
        img.onload = () => {
          const canvas = document.createElement('canvas');
          let width = img.width;
          let height = img.height;
          
          // Downscale to max 1080px width or height to optimize mobile delivery
          const MAX_DIM = 1080;
          if (width > MAX_DIM || height > MAX_DIM) {
            if (width > height) {
              height = Math.round((height * MAX_DIM) / width);
              width = MAX_DIM;
            } else {
              width = Math.round((width * MAX_DIM) / height);
              height = MAX_DIM;
            }
          }
          
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, 0, 0, width, height);
            canvas.toBlob((blob) => {
              if (blob) {
                const compressedFile = new File([blob], file.name.replace(/\.[^/.]+$/, "") + ".jpg", {
                  type: 'image/jpeg',
                  lastModified: Date.now()
                });
                resolve(compressedFile);
              } else {
                resolve(file);
              }
            }, 'image/jpeg', 0.82); // 82% quality is visually indistinguishable but extremely small
          } else {
            resolve(file);
          }
        };
        img.onerror = () => resolve(file);
      };
      reader.onerror = () => resolve(file);
    });
  };

  const clearSavedDraft = () => {
    try { localStorage.removeItem(draftKey); } catch (e) {}
    window.location.reload();
  };

  const handleCancelClick = () => {
    setEditingEvent(null);
    if (onCancel) {
      onCancel();
    } else {
      onComplete();
    }
  };

  const videoLimit = adType === 'vip' || adType === 'standard' ? videoLimitSeconds[adType] : 0;
  const [checkingVideo, setCheckingVideo] = useState(false);
  const [checkedVideo, setCheckedVideo] = useState<{ url: string; seconds: number } | null>(null);
  useEffect(() => { setUploadError(null); }, [adType]);
  const hasVideo = mediaType === 'video' && !!mediaUrl && !!videoLimit;
  const verified = checkedVideo !== null && checkedVideo.url === mediaUrl;
  const videoWarning = hasVideo && verified
    ? videoDurationError(checkedVideo.seconds, videoLimit, lang === 'ar') : null;
  const checkMessage = lang === 'ar' ? 'جارٍ التحقق من مدة الفيديو…' : 'Checking video duration…';

  // Recheck restored drafts and renewals. Reuse the duration when switching plans.
  useEffect(() => {
    if (!hasVideo || verified || mediaUrl.startsWith('blob:')) return;
    let active = true;
    readAdVideoDuration(mediaUrl).then(seconds => {
      if (active) setCheckedVideo({ url: mediaUrl, seconds });
    });
    return () => { active = false; };
  }, [hasVideo, mediaUrl, verified]);

  useEffect(() => {
    if (videoWarning) {
      setStep('form');
      setCreateTab('form');
    }
  }, [videoWarning]);

  const videoReady = () => {
    if (checkingVideo || (hasVideo && (!verified || videoWarning))) {
      alert(videoWarning || checkMessage);
      return false;
    }
    return true;
  };

  const chooseMedia = (type: 'image' | 'video') => {
    if (type === mediaType || checkingVideo || isUploadingMedia) return;
    setMediaType(type);
    setMediaUrl('');
    setUploadedFileName(null);
    setUploadError(null);
    setPendingFile(null);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (checkingVideo || isUploadingMedia) return;
    setUploadError(null);
    setUploadProgress(0);
    if (file) {
      // Security check: Validate file type and extension to prevent malicious uploads
      const validImageTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
      const validVideoTypes = ['video/mp4', 'video/webm', 'video/quicktime'];
      const ext = file.name.split('.').pop()?.toLowerCase();
      const validImageExts = ['jpg', 'jpeg', 'png', 'webp', 'gif'];
      const validVideoExts = ['mp4', 'webm', 'mov'];
      
      const isImage = validImageTypes.includes(file.type) && validImageExts.includes(ext || '');
      const isVideo = validVideoTypes.includes(file.type) && validVideoExts.includes(ext || '');

      if (isFreeAd && !isImage) {
        setUploadError(lang === 'ar' ? 'الإعلان المجاني يسمح بصورة واحدة فقط، بدون فيديو.' : 'Free ads allow one image only, without video.');
        e.target.value = '';
        return;
      }

      if (!isImage && !isVideo) {
        alert(lang === 'ar' ? '⚠️ تحذير أمني: نوع الملف غير مدعوم أو قد يكون خبيثاً. يرجى رفع صورة أو فيديو بصيغة صحيحة.' : '⚠️ Security Warning: Unsupported or potentially malicious file type. Please upload a valid image or video.');
        e.target.value = '';
        return;
      }

      // Check file size (e.g. limit to 50MB) to prevent buffer overflows/denial of service
      if (file.size > 50 * 1024 * 1024) {
        alert(lang === 'ar' ? '⚠️ حجم الملف كبير جداً (أكثر من 50 ميجابايت).' : '⚠️ File is too large (over 50MB).');
        e.target.value = '';
        return;
      }

      let seconds: number | undefined;
      if (isVideo) {
        const src = URL.createObjectURL(file);
        setCheckingVideo(true);
        try {
          seconds = await readAdVideoDuration(src);
          const error = videoDurationError(seconds, videoLimit, lang === 'ar');
          if (error) {
            setUploadError(error);
            alert(error);
            return;
          }
        } finally {
          URL.revokeObjectURL(src);
          setCheckingVideo(false);
        }
      }

      const processUpload = async (fileToUpload: File, type: 'video' | 'image') => {
        setUploadedFileName(fileToUpload.name);
        setMediaType(type);
        setMediaUrl(URL.createObjectURL(fileToUpload)); // temporary preview
        try {
          const finalUrl = await performUpload(fileToUpload);
          // The plan may change while an upload is in progress.
          if (isFreeAdRef.current && type === 'video') return;
          
          if (seconds !== undefined) setCheckedVideo({ url: finalUrl, seconds });
          setMediaUrl(finalUrl);
          setPendingFile(null);
        } catch (err: any) {
          alert(lang === 'ar' ? `❌ فشل رفع الوسائط: ${err.message}` : `❌ Media upload failed: ${err.message}`);
          setMediaUrl(editingEvent ? editingEvent.mediaUrl : '');
          setPendingFile(null);
        }
      };

      await processUpload(file, isVideo ? 'video' : 'image');
    }
  };

  const performUpload = async (file: File): Promise<string> => {
    setIsUploadingMedia(true);
    setUploadProgress(0);
    setUploadError(null);
    
    try {
      let fileToUpload = file;
      if (file.type.startsWith('image/')) {
        try {
          fileToUpload = await compressImage(file);
        } catch (compressErr) {}
      }

      const { url, formData } = await prepareLifecycleUpload(fileToUpload, 'ad', mediaAdId);
      return await new Promise<string>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', url, true);
        xhr.upload.onprogress = (p) => {
          if (p.lengthComputable) setUploadProgress(Math.round((p.loaded / p.total) * 100));
        };
        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            const resp = JSON.parse(xhr.responseText);
            if (resp.secure_url) resolve(resp.secure_url);
            else reject(new Error('No URL returned'));
          } else reject(new Error(`Upload failed ${xhr.status}`));
        };
        xhr.onerror = () => reject(new Error('Network error'));
        xhr.send(formData);
      });
    } catch (err: any) {
      setUploadError(err.message || 'Upload failed');
      throw err;
    } finally {
      setIsUploadingMedia(false);
    }
  };

  // Subscription Plan & Terms State
  const [subscriptionDays, setSubscriptionDays] = useState<number>(savedDraft?.subscriptionDays ?? 7);
  const [agreedToTerms] = useState<boolean>(true);
  const [showTermsModal, setShowTermsModal] = useState<boolean>(false);
  const [paymentMethod, setPaymentMethod] = useState<'instapay' | 'wallet' | 'card'>(savedDraft?.paymentMethod || 'instapay');

  useEffect(() => {
    if (editingEvent || renewal) return;
    const draft = { mediaAdId, adType, contentLangMode, step, titleAr, titleEn, descAr, descEn, category, subcategory, mediaType, mediaUrl, priceAr, priceEn, eventDate, eventStartTime, eventEndDate, eventEndTime, phone, whatsapp, organizerName, locationNameAr, locationNameEn, addressAr, addressEn, governorateAr, governorateEn, areaAr, areaEn, googleMapsUrl, selectedStyles, searchKeywordsText, position, adNumber, showViewsCount, createTab, previewLang, subscriptionDays, agreedToTerms, paymentMethod };
    const hasContent = hasCreateAdDraftContent(draft);
    try { if (hasContent) localStorage.setItem(draftKey, JSON.stringify(draft)); else localStorage.removeItem(draftKey); } catch (e) {}
  }, [editingEvent, renewal, mediaAdId, adType, contentLangMode, step, titleAr, titleEn, descAr, descEn, category, subcategory, mediaType, mediaUrl, priceAr, priceEn, eventDate, eventStartTime, eventEndDate, eventEndTime, phone, whatsapp, organizerName, locationNameAr, locationNameEn, addressAr, addressEn, governorateAr, governorateEn, areaAr, areaEn, googleMapsUrl, selectedStyles, searchKeywordsText, position, adNumber, showViewsCount, createTab, previewLang, subscriptionDays, agreedToTerms, paymentMethod]);

  const days = isFreeAd ? minAdDays : Math.min(maxAdDays, Math.max(minAdDays, subscriptionDays || minAdDays));
  const currentQuote = quoteAd(pricingConfig, adType, days, mediaType);
  const pricing = currentQuote || quoteAd({}, 'free', minAdDays, 'image')!;

  const reportDateValidity = (form: HTMLFormElement | null) => {
    for (const input of Array.from(form?.querySelectorAll<HTMLInputElement>('[data-ad-date]') ?? [])) {
      if (!input.reportValidity()) return false;
    }
    return true;
  };

  const validateEndDate = () => {
    if (hasValidSubmissionEnd({ eventDate, eventStartTime, eventEndDate, eventEndTime })) return true;
    alert(lang === 'ar' ? 'حدد تاريخ انتهاء صالحًا بعد بداية الفعالية وفي المستقبل.' : 'Enter a valid future end date after the event starts.');
    setCreateTab('form');
    return false;
  };

  const validatedContent = () => {
    try {
      return normalizeAdContent(contentLangMode, { titleAr, titleEn, descriptionAr: descAr, descriptionEn: descEn });
    } catch {
      alert(lang === 'ar' ? 'اختر اللغة وأكمل العنوان والوصف لكل لغة مختارة (١٨٠ حرفًا للعنوان و١٥٠٠ للوصف).'
        : 'Choose the language and complete its title and description (180 characters for titles and 1500 for descriptions).');
      setCreateTab('form');
      return null;
    }
  };

  const handleProceedToPayment = (e?: React.FormEvent | React.MouseEvent) => {
    if (e && e.preventDefault) e.preventDefault();
    if (!videoReady() || hasUrlViolation || mapsUrlError || !validateClassification() || !validateEndDate()) return;
    if (!validatedContent()) return;
    if (!currentQuote) {
      alert(lang === 'ar' ? 'تعذّر احتساب سعر الباقة. راجع نوع الإعلان ومدته.' : 'Could not calculate the plan price. Check the ad type and duration.');
      return;
    }
    if (renewal) {
      const now = Date.now();
      const end = scheduledEventEnd({ eventDate, eventStartTime, eventEndDate, eventEndTime });
      const start = dateMillis(cairoEventStart(eventDate, eventStartTime || '00:00'));
      if (!Number.isFinite(end) || end <= now || (eventStartTime && !(start < end))
        || (scheduledEventEnd(renewal.event) <= now && start <= now)) {
        alert(lang === 'ar' ? 'أدخل موعد فعالية صالحًا. إذا انتهت الفعالية السابقة، اختر بداية جديدة في المستقبل.' : 'Enter a valid schedule. If the former event ended, choose a new start in the future.');
        setCreateTab('form');
        return;
      }
      if (!pendingFile && !mediaUrl) {
        alert(lang === 'ar' ? 'اختر صورة أو فيديو للإعلان.' : 'Choose an image or video for the ad.');
        return;
      }
    }
    setStep('payment');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const containsExternalLink = (text: string) => {
    if (!text) return false;
    const linkRegex = /(https?:\/\/[^\s]+)|(www\.[^\s]+)|([a-zA-Z0-9-]+\.[a-zA-Z]{2,}(?:\/[^\s]*)?)/ig;
    return linkRegex.test(text);
  };

  const checkLinksAndWarn = () => {
    if (containsExternalLink(adTitleAr) || containsExternalLink(adTitleEn) || containsExternalLink(adDescriptionAr) || containsExternalLink(adDescriptionEn)) {
      alert(lang === 'ar' ? '⚠️ عذراً، ممنوع وضع أي روابط خارجية في العنوان أو الوصف لأسباب أمنية.' : '⚠️ Sorry, external links are not allowed in the title or description for security reasons.');
      return true;
    }
    return false;
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!videoReady() || checkLinksAndWarn() || !validateClassification() || (!editingEvent && !validateEndDate()) || !validatedContent()) return;
    
    if (editingEvent) {
      if (!isUploadingMedia) {
        handleFinalPublish();
      }
      return;
    }
    {
      setCreateTab('preview');
      setPreviewAlert(null);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const defaultImg = 'https://images.unsplash.com/photo-1545224144-b38cd309ef69?auto=format&fit=crop&w=1200&q=80';
  const defaultVid = 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4';
  
  let generatedMediaUrl = mediaUrl || (mediaType === 'video' ? defaultVid : defaultImg);
  let generatedThumbnailUrl = mediaType === 'video' ? 
    (generatedMediaUrl.includes('cloudinary.com') ? generatedMediaUrl.replace(/\.[^.]+$/, '.jpg') : defaultImg) 
    : generatedMediaUrl;

  const handleFinalPublish = async () => {
    if (!videoReady() || (isFreeAd && !validateClassification()) || (!editingEvent && !validateEndDate())) return;
    const content = validatedContent();
    if (!content) return;
    setIsUploadingMedia(true);
    let finalMediaUrl = mediaUrl;
    
    if (!finalMediaUrl || finalMediaUrl.startsWith('blob:')) {
      finalMediaUrl = mediaType === 'video' ? defaultVid : defaultImg;
    }

    // Generate a proper thumbnailUrl for videos
    let finalThumbnailUrl = finalMediaUrl;
    if (mediaType === 'video' && finalMediaUrl.includes('cloudinary.com')) {
      finalThumbnailUrl = finalMediaUrl.replace(/\.[^.]+$/, '.jpg');
    } else if (mediaType === 'video') {
      finalThumbnailUrl = defaultImg;
    }

    if (editingEvent) {
      const updatedEv: DanceEvent = {
        ...editingEvent,
        ...content,
        category: category as AdCategory,
        subcategory,
        styles: selectedStyles,

        searchKeywords: normalizedSearchKeywords,
        mediaType,
        mediaUrl: finalMediaUrl,
        retiredMediaUrls: retainReplacedMedia(editingEvent, finalMediaUrl),
        thumbnailUrl: finalThumbnailUrl,
        eventDate: new Date(eventDate).toISOString(),
        eventStartTime, eventEndDate, eventEndTime,
        priceAr,
        priceEn,
        location: {
          ...editingEvent.location,
          nameAr: locationNameAr,
          nameEn: locationNameEn,
          addressAr: addressAr,
          addressEn: addressEn,
          googleMapsUrl: googleMapsUrl,
          lat: parseCoordinates(googleMapsUrl).lat,
          lng: parseCoordinates(googleMapsUrl).lng,
          governorateAr: governorateAr,
          governorateEn: governorateEn,
          areaAr: areaAr,
          areaEn: areaEn
        },
        contact: {
          ...editingEvent.contact,
          organizerName: organizerName.trim(),
          phone,
          whatsapp,
        },
        position: position !== undefined ? (Number(position) || 0) : (editingEvent.position || 0),
        adNumber: adNumber || editingEvent.adNumber,
        showViewsCount: false,
        showViewsCountToAdvertiser: showViewsCount
      };

      if (changesEdition(editingEvent, updatedEv) && !await triggerConfirm(editionWarning(lang))) { setIsUploadingMedia(false); return; }
      if (!await updateEvent(updatedEv, true)) {
        setIsUploadingMedia(false);
        alert(lang === 'ar' ? 'تعذّر حفظ التعديل. راجع موعد الفعالية وحالة التجديد.' : 'Could not save the edit. Check the schedule and renewal status.');
        return;
      }

      setEditingEvent(null);
    } else {
      // Regular users should NOT call addNewEvent. Their ads must go through the Admin approval flow.
      // Only verified admins can publish an event directly.
      if (user?.isAdmin) {
        try {
          await addNewEvent({
          adSubmissionId: mediaAdId,
          seoIndexable: true,
          createdSource: 'admin',
          ...content,
          category: category as AdCategory,
          subcategory,
          styles: selectedStyles,

          searchKeywords: normalizedSearchKeywords,
          mediaType,
          mediaUrl: finalMediaUrl,
          thumbnailUrl: finalThumbnailUrl,
          eventDate: new Date(eventDate).toISOString(),
          eventStartTime, eventEndDate, eventEndTime,
          priceAr,
          priceEn,
          location: {
            nameAr: locationNameAr,
            nameEn: locationNameEn,
            addressAr: addressAr,
            addressEn: addressEn,
            googleMapsUrl: googleMapsUrl,
            lat: parseCoordinates(googleMapsUrl).lat,
            lng: parseCoordinates(googleMapsUrl).lng,
            governorateAr: governorateAr,
            governorateEn: governorateEn,
            areaAr: areaAr,
            areaEn: areaEn
          },
          contact: {
            phone,
            whatsapp,
            organizerName: organizerName.trim()
          },
          isFeatured: false,
          isWeeklyPromo: false,
          position: position !== undefined ? (Number(position) || 0) : 0,
          adNumber: adNumber || `ADM-${Date.now()}`,
          adType: adType || undefined,
          showViewsCount: false,
          showViewsCountToAdvertiser: false,
          showBookingButton: false,
          createdByAdmin: user?.isAdmin || false,
          creatorId: user?.id,
          creatorName: user?.name
          });
        } catch (error) {
          setIsUploadingMedia(false);
          const invalidDate = error instanceof Error && error.message === 'INVALID_AD_EXPIRY';
          alert(lang === 'ar'
            ? (invalidDate ? 'راجع موعد الفعالية. يلزم موعد انتهاء صحيح في المستقبل.' : 'تعذّر نشر الإعلان. حاول مرة أخرى.')
            : (invalidDate ? 'Check the event schedule. The end must be valid and in the future.' : 'Could not publish the ad. Try again.'));
          return;
        }
      }
    }

    setIsUploadingMedia(false);
    try { localStorage.removeItem(draftKey); } catch (e) {}
    onComplete();
  };

  const toggleStyle = (style: DanceStyle) => {
    if (selectedStyles.includes(style)) {
      setSelectedStyles(selectedStyles.filter(s => s !== style));
    } else {
      setSelectedStyles([...selectedStyles, style]);
    }
  };

  const { types, failed, retry } = useAdAvailability(Boolean(editingEvent || renewal));
  const invalidType = Boolean(types && adType && !types.includes(adType));
  React.useEffect(() => {
    if (invalidType) {
      setStep('form');
      setAdType(null);
      setIsEditingAdType(false);
    }
  }, [invalidType]);

  if (!types?.length || invalidType) return (
    <div className="mx-auto max-w-lg p-6 text-center text-neutral-900 dark:text-white" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      {failed ? <button type="button" className="p-3 underline" onClick={retry}>{lang === 'ar' ? 'تعذّر التحميل. إعادة المحاولة' : 'Could not load. Retry'}</button>
        : (!types || invalidType) && <span role="status">…</span>}
      <button type="button" className="p-3 font-bold" onClick={handleCancelClick}>{lang === 'ar' ? 'رجوع' : 'Back'}</button>
    </div>
  );

  // Format expiration string
  const formatExpirationNotice = () => {
    const expiry = scheduledEventEnd({ eventDate, eventStartTime, eventEndDate, eventEndTime });
    if (!Number.isFinite(expiry)) return '';
    return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-EG', {
      dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Cairo',
    }).format(expiry);
  };

  if (step === 'payment' && !checkingVideo && (!hasVideo || (verified && !videoWarning))) {
    return (
      <EventPaymentCheckout
        lang={lang}
        user={user}
        pricing={pricing}
        renewalTargetId={renewal?.submission.id}
        mediaAdId={mediaAdId}
        mediaType={mediaType}
        expirationNotice={formatExpirationNotice()}
        initialPhone={phone || renewal?.submission.phone}
        category={category}
        subcategory={subcategory}
        styles={selectedStyles}
        mediaUrl={mediaUrl}
        pendingFile={pendingFile}
        adType={adType as 'vip' | 'standard' | 'free'}
        contentLangMode={contentLangMode}
        eventData={{
          titleAr: adTitleAr.trim(),
          titleEn: adTitleEn.trim(),
          descriptionAr: adDescriptionAr.trim(),
          descriptionEn: adDescriptionEn.trim(),
          category: category as AdCategory,
          subcategory,
          styles: selectedStyles,

          searchKeywords: normalizedSearchKeywords,
          mediaType,
          mediaUrl: generatedMediaUrl,
          thumbnailUrl: generatedThumbnailUrl,
          eventDate: new Date(eventDate).toISOString(),
          eventStartTime, eventEndDate, eventEndTime,
          priceAr,
          priceEn,
          location: {
            nameAr: locationNameAr,
            nameEn: locationNameEn,
            addressAr: addressAr,
            addressEn: addressEn,
            googleMapsUrl: googleMapsUrl,
            lat: parseCoordinates(googleMapsUrl).lat,
            lng: parseCoordinates(googleMapsUrl).lng,
            governorateAr: governorateAr,
            governorateEn: governorateEn,
            areaAr: areaAr,
            areaEn: areaEn
          },
          contact: {
            phone,
            whatsapp,
            organizerName: organizerName.trim()
          },
          isFeatured: false,
          isWeeklyPromo: false,
          showViewsCount: false,
          showBookingButton: false,
          adType: adType || undefined
        }}
        onBack={() => {
          if (renewal) void loadPricingConfig();
          setStep('form');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onReviewTerms={() => setShowTermsModal(true)}
        onSuccessComplete={() => {
          if (!renewal) {
            try { localStorage.removeItem(draftKey); } catch (e) {}
          }
          onComplete();
        }}
      />
    );
  }

  return (
    <div className="w-full max-w-3xl mx-auto pt-2 pb-[calc(6rem+env(safe-area-inset-bottom))] sm:pb-36" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      {renewal && <h1 className="text-xl font-bold text-neutral-900 dark:text-white">{lang === 'ar' ? 'تجديد الإعلان' : 'Renew ad'}</h1>}
      {/* Top Welcome Header Card */}
      <motion.div 
        initial={{ opacity: 0, y: -10 }}
        animate={{ opacity: 1, y: 0 }}
        className="rounded-3xl border border-[#78101F]/50 dark:border-amber-500/30 bg-gradient-to-r from-[#42030A] via-[#5B0813] to-[#78101F] dark:from-[#320207] dark:via-[#42030A] dark:to-neutral-950 p-6 sm:p-8 shadow-2xl shadow-[#42030A]/30 gold-glow relative overflow-hidden mb-8 text-white"
      >
        <div className="absolute top-0 right-0 w-48 h-48 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />
        
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-5 relative z-10">
          <div className="flex items-center gap-4">
            <div className="flex h-14 w-14 sm:h-16 sm:w-16 items-center justify-center rounded-2xl bg-amber-500/20 text-amber-300 border border-amber-500/40 shadow-lg shrink-0 overflow-hidden relative backdrop-blur-sm">
              {user?.avatar ? (
                <img src={user.avatar} alt={user?.name || 'User'} className="w-full h-full object-cover" />
              ) : (
                <Sparkles className="h-7 w-7 sm:h-8 sm:w-8 animate-pulse text-amber-300" />
              )}
            </div>
            <div>
              <h2 className="text-xl sm:text-2xl font-extrabold text-white tracking-tight flex flex-wrap items-center gap-2">
                <span>{lang === 'ar' ? 'أهلاً بك يا' : 'Welcome,'}</span>
                <span className="text-amber-300 border-b-2 border-amber-300/40 pb-0.5">{user?.name || (lang === 'ar' ? 'عضو النادي' : 'Club Member')}</span>
                <span>✨</span>
              </h2>
              {renewal && (
                <p className="text-xs sm:text-sm text-amber-100/90 dark:text-neutral-300 mt-1.5 leading-relaxed max-w-xl font-medium">
                  {lang === 'ar' ? 'راجع بيانات الإعلان وعدّلها قبل إرسال التجديد إلى الإدارة.' : 'Review and edit your previous ad before sending the renewal for approval.'}
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={handleCancelClick}
            className="flex items-center gap-2 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/20 px-4 py-2.5 text-xs font-bold transition-all self-end sm:self-center shrink-0 shadow-md backdrop-blur-sm"
          >
            <ArrowLeft className={`h-4 w-4 ${lang === 'ar' ? 'rotate-180' : ''}`} />
            <span>{renewal ? (lang === 'ar' ? 'رجوع لإعلاناتي' : 'Back to My Ads') : (lang === 'ar' ? 'عودة للرئيسية' : 'Back to Explore')}</span>
          </button>
        </div>
      </motion.div>

      {hasRestoredDraft && !editingEvent && (
        <div className="mb-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 rounded-2xl border border-emerald-400/40 bg-emerald-50 p-4 text-sm text-emerald-950 dark:bg-emerald-500/10 dark:text-emerald-100">
          <div><p className="font-bold">{lang === 'ar' ? 'تمت استعادة مسودة إعلانك.' : 'Your ad draft was restored.'}</p><p className="mt-1 text-xs opacity-80">{lang === 'ar' ? 'يمكنك إكمال البيانات من حيث توقفت.' : 'You can continue from where you stopped.'}</p></div>
          <button type="button" onClick={clearSavedDraft} className="rounded-xl border border-emerald-600/30 px-3 py-2 text-xs font-bold hover:bg-emerald-100 dark:hover:bg-emerald-500/20">{lang === 'ar' ? 'إلغاء المسودة والبدء من جديد' : 'Discard draft and start over'}</button>
        </div>
      )}

      {/* Ad Type & Language Mode Selection Bar */}
      {(!adType || isEditingAdType) ? (
        <div className="rounded-2xl sm:rounded-3xl border border-amber-500/30 dark:border-[#78101F]/60 bg-amber-50/50 dark:bg-neutral-900 p-3.5 sm:p-5 relative shadow-xl shadow-amber-500/5 dark:shadow-lg">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                <Crown className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm sm:text-base font-black text-neutral-900 dark:text-white">
                  {lang === 'ar' ? 'اختار نوع الإعلان' : 'Choose an ad type'}
                </h3>
                <p className="text-[11px] text-neutral-600 dark:text-neutral-300">
                  {lang === 'ar' ? 'اختار اللي يناسبك' : 'Choose what suits you'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {isLoadingPricing && (
                <div className="flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400 font-bold shrink-0">
                  <Sparkles className="h-3.5 w-3.5 animate-spin" />
                  <span className="hidden sm:inline">{lang === 'ar' ? 'جارٍ التحميل...' : 'Loading...'}</span>
                </div>
              )}
              {isEditingAdType && adType && (
                <button
                  type="button"
                  onClick={() => setIsEditingAdType(false)}
                  className="text-xs font-bold text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white bg-white/80 dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-700 px-2.5 py-1 rounded-lg transition-colors cursor-pointer"
                >
                  {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                </button>
              )}
            </div>
          </div>

          {types.length > 1 && <AdComparison types={types} />}
          <div className={'grid grid-cols-1 gap-2.5 sm:gap-3 ' + (types.length === 3 ? 'sm:grid-cols-3' : types.length === 2 ? 'sm:grid-cols-2' : '')}>
            {/* VIP Ad Card */}
            {types.includes('vip') && <button
              type="button"
              onClick={async () => {
                setIsLoadingPricing(true);
                await loadPricingConfig();
                setAdType('vip');
                setIsEditingAdType(false);
                setIsLoadingPricing(false);
              }}
              className={`relative overflow-hidden text-start p-3 sm:p-3.5 rounded-xl sm:rounded-2xl border-2 transition-all duration-200 flex flex-col justify-between cursor-pointer ${
                adType === 'vip' 
                  ? 'bg-amber-500/10 border-amber-500 ring-2 ring-amber-400/40 shadow-md shadow-amber-500/15 scale-[1.01] dark:bg-[#5B0813]/70 dark:border-amber-400 dark:ring-amber-400/40' 
                  : 'bg-white border-neutral-200 hover:border-amber-400 hover:bg-amber-50/30 dark:bg-neutral-900 dark:border-neutral-700/80 dark:hover:bg-neutral-800 dark:hover:border-amber-400/60 shadow-sm'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <div className="flex items-center gap-2">
                    <span className="w-6 h-6 rounded-lg bg-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center text-xs shrink-0 font-bold">
                      👑
                    </span>
                    <span className={`font-black text-sm sm:text-base ${adType === 'vip' ? 'text-amber-950 dark:text-amber-300' : 'text-neutral-900 dark:text-white'}`}>
                      {lang === 'ar' ? 'إعلان VIP' : 'VIP ad'}
                    </span>
                  </div>
                  {adType === 'vip' ? (
                    <CheckCircle className="h-5 w-5 text-amber-600 dark:text-amber-400 shrink-0" />
                  ) : (
                    <div className="w-4 h-4 rounded-full border border-neutral-400 dark:border-neutral-500 shrink-0" />
                  )}
                </div>
                <strong className="block mt-2 mb-1 text-sm">{lang === 'ar' ? 'خليك في الصدارة' : 'Stay on top'}</strong>
                <p className={`text-[11px] sm:text-xs leading-relaxed ${adType === 'vip' ? 'text-neutral-800 dark:text-neutral-200' : 'text-neutral-600 dark:text-neutral-300'}`}>
                  {lang === 'ar' ? 'إعلانك بيظهر الأول، وبنبعت إشعار على الموبايل للي فعّلوا التنبيهات بلغة الإعلان. صورة أو فيديو، تواصل مباشر، تحديد مدة الإعلان، وإمكانية حفظ الإعلان في المفضلة.' : 'Top placement and a mobile alert for subscribers in the ad’s language. Image or video, direct contact, your choice of duration, and the option to save the ad to favorites.'}
                </p>
              </div>
              <div className="mt-2 pt-1.5 border-t border-black/5 dark:border-white/10 flex items-center justify-between">
                <span className="text-[10px] font-bold text-amber-900 dark:text-amber-300 bg-amber-500/20 dark:bg-amber-500/20 px-2 py-0.5 rounded-md border border-amber-400/30 dark:border-amber-400/40">
                  {lang === 'ar' ? '👑 أولوية الصدارة' : '👑 Top Priority'}
                </span>
              </div>
            </button>}

            {/* Standard Ad Card */}
            {types.includes('standard') && <button
              type="button"
              onClick={async () => {
                setIsLoadingPricing(true);
                await loadPricingConfig();
                setAdType('standard');
                setIsEditingAdType(false);
                setIsLoadingPricing(false);
              }}
              className={`relative overflow-hidden text-start p-3 sm:p-3.5 rounded-xl sm:rounded-2xl border-2 transition-all duration-200 flex flex-col justify-between cursor-pointer ${
                adType === 'standard' 
                  ? 'bg-[#5B0813]/10 border-[#78101F] ring-2 ring-amber-400/30 shadow-md shadow-[#42030A]/15 scale-[1.01] dark:bg-[#78101F]/70 dark:border-amber-400 dark:ring-amber-400/30' 
                  : 'bg-white border-neutral-200 hover:border-[#78101F]/60 hover:bg-neutral-50 dark:bg-neutral-900 dark:border-neutral-700/80 dark:hover:bg-neutral-800 dark:hover:border-amber-400/60 shadow-sm'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <div className="flex items-center gap-2">
                    <span className="w-6 h-6 rounded-lg bg-[#5B0813]/15 text-[#5B0813] dark:bg-amber-500/20 dark:text-amber-400 flex items-center justify-center text-xs shrink-0 font-bold">
                      ⚡
                    </span>
                    <span className={`font-black text-sm sm:text-base ${adType === 'standard' ? 'text-[#5B0813] dark:text-amber-300' : 'text-neutral-900 dark:text-white'}`}>
                      {lang === 'ar' ? 'إعلان مميز' : 'Featured Ad'}
                    </span>
                  </div>
                  {adType === 'standard' ? (
                    <CheckCircle className="h-5 w-5 text-[#5B0813] dark:text-amber-400 shrink-0" />
                  ) : (
                    <div className="w-4 h-4 rounded-full border border-neutral-400 dark:border-neutral-500 shrink-0" />
                  )}
                </div>
                <strong className="block mt-2 mb-1 text-sm">{lang === 'ar' ? 'زوّد فرص التواصل معاك' : 'Make it easier to reach you'}</strong>
                <p className={`text-[11px] sm:text-xs leading-relaxed ${adType === 'standard' ? 'text-neutral-800 dark:text-neutral-200' : 'text-neutral-600 dark:text-neutral-300'}`}>
                  {lang === 'ar' ? `إعلانك بيظهر بعد VIP${types.includes('free') ? ' وقبل المجاني' : ''}. صورة أو فيديو، تواصل مباشر، تحديد مدة الإعلان، وإمكانية حفظ الإعلان في المفضلة.` : `Listed after VIP${types.includes('free') ? ' and before free ads' : ''}. Image or video, direct contact, your choice of duration, and the option to save the ad to favorites.`}
                </p>
              </div>
              {types.includes('free') && <div className="mt-2 pt-1.5 border-t border-black/5 dark:border-white/10 flex items-center justify-between">
                <span className="text-[10px] font-bold text-[#5B0813] dark:text-amber-300 bg-[#5B0813]/10 dark:bg-amber-500/20 px-2 py-0.5 rounded-md border border-[#78101F]/30 dark:border-amber-400/40">
                  {lang === 'ar' ? '⚡ قبل المجاني' : '⚡ Before free ads'}
                </span>
              </div>}
            </button>}

            {/* Free Ad Card */}
            {types.includes('free') && <button
              type="button"
              onClick={async () => {
                setIsLoadingPricing(true);
                await loadPricingConfig();
                setAdType('free');
                setSubscriptionDays(7);
                setIsEditingAdType(false);
                setIsLoadingPricing(false);
              }}
              className={`relative overflow-hidden text-start p-3 sm:p-3.5 rounded-xl sm:rounded-2xl border-2 transition-all duration-200 flex flex-col justify-between cursor-pointer ${
                adType === 'free' 
                  ? 'bg-emerald-500/10 border-emerald-500 ring-2 ring-emerald-400/40 shadow-md shadow-emerald-500/15 scale-[1.01] dark:bg-emerald-950/70 dark:border-emerald-400 dark:ring-emerald-400/40' 
                  : 'bg-white border-neutral-200 hover:border-emerald-400 hover:bg-emerald-50/20 dark:bg-neutral-900 dark:border-neutral-700/80 dark:hover:bg-neutral-800 dark:hover:border-emerald-400/60 shadow-sm'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <div className="flex items-center gap-2">
                    <span className="w-6 h-6 rounded-lg bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center text-xs shrink-0 font-bold">
                      🎁
                    </span>
                    <span className={`font-black text-sm sm:text-base ${adType === 'free' ? 'text-emerald-950 dark:text-emerald-300' : 'text-neutral-900 dark:text-white'}`}>
                      {lang === 'ar' ? 'إعلان مجاني' : 'Free Ad'}
                    </span>
                  </div>
                  {adType === 'free' ? (
                    <CheckCircle className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  ) : (
                    <div className="w-4 h-4 rounded-full border border-neutral-400 dark:border-neutral-500 shrink-0" />
                  )}
                </div>
                <strong className="block mt-2 mb-1 text-sm">{lang === 'ar' ? 'جرّب CityEve' : 'Try CityEve'}</strong>
                <p className={`text-[11px] sm:text-xs leading-relaxed ${adType === 'free' ? 'text-neutral-800 dark:text-neutral-200' : 'text-neutral-600 dark:text-neutral-300'}`}>
                  {lang === 'ar' ? 'إعلانك بيظهر بعد الإعلانات المدفوعة بصورة واحدة، مع التفاصيل والموعد والمكان. بدون فيديو أو إضافة للمفضلة.' : 'Listed after paid ads with one image, details, date and location. No video or favorites.'}
                </p>
              </div>
              <div className="mt-2 pt-1.5 border-t border-black/5 dark:border-white/10 flex items-center justify-between">
                <span className="text-[10px] font-bold text-emerald-900 dark:text-emerald-300 bg-emerald-500/20 dark:bg-emerald-500/20 px-2 py-0.5 rounded-md border border-emerald-400/30 dark:border-emerald-400/40">
                  {lang === 'ar' ? '⏳ إعلان 1 أسبوعياً' : '⏳ 1 per week'}
                </span>
              </div>
            </button>}
          </div>
        </div>
      ) : (
        /* Sleek Compact Unified Summary Bar: Selected Ad Type AND Content Language on the SAME ROW */
        <div className="rounded-xl sm:rounded-2xl border border-amber-500/30 dark:border-[#78101F]/60 bg-amber-50/70 dark:bg-neutral-900 shadow-sm backdrop-blur-md p-2 sm:p-2.5">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-1.5 sm:gap-3">
            
            {/* 1. Chosen Ad Type Display with Edit Button */}
            <div className="flex items-center justify-between sm:justify-start gap-1.5 sm:gap-2 flex-1 min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-xs font-bold text-neutral-700 dark:text-neutral-300 shrink-0">
                  {lang === 'ar' ? 'نوع الإعلان:' : 'Ad Type:'}
                </span>
                <div className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-xs font-black shadow-xs ${
                  adType === 'vip'
                    ? 'bg-amber-500/15 border-amber-400/50 text-amber-900 dark:text-amber-300'
                    : adType === 'standard'
                    ? 'bg-[#5B0813]/15 border-[#78101F]/50 text-[#5B0813] dark:text-amber-300'
                    : 'bg-emerald-500/15 border-emerald-400/50 text-emerald-900 dark:text-emerald-300'
                }`}>
                  <span>{adType === 'vip' ? '👑' : adType === 'standard' ? '⚡' : '🎁'}</span>
                  <span className="truncate">
                    {adType === 'vip' 
                      ? (lang === 'ar' ? 'إعلان VIP' : 'VIP ad')
                      : adType === 'standard' 
                      ? (lang === 'ar' ? 'إعلان مميز' : 'Featured Ad')
                      : (lang === 'ar' ? 'إعلان مجاني' : 'Free Ad')}
                  </span>
                </div>
              </div>
              <button
                type="button"
                disabled={checkingVideo || isUploadingMedia}
                onClick={() => setIsEditingAdType(true)}
                className="text-xs font-bold text-amber-700 dark:text-amber-400 hover:text-amber-900 dark:hover:text-amber-300 hover:underline px-2 py-0.5 rounded-md hover:bg-amber-100/60 dark:hover:bg-neutral-800 transition-colors shrink-0 cursor-pointer"
              >
                {lang === 'ar' ? 'تعديل' : 'Edit'}
              </button>
            </div>

            {/* Divider */}
            <div className="hidden sm:block w-px h-5 bg-amber-200 dark:bg-neutral-800 shrink-0" />
            <div className="block sm:hidden w-full h-px bg-amber-100 dark:bg-neutral-800" />

            {/* 2. Content Language Selector or Chosen Language Display on the EXACT SAME ROW */}
            <div className={`flex flex-wrap items-center justify-between sm:justify-end gap-1.5 sm:gap-2 flex-1 min-w-0`}>
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                <span className="text-xs font-bold text-neutral-700 dark:text-neutral-300 shrink-0">
                  {adAppearancePrompt(lang)}
                </span>

                {contentLangMode && !isEditingLangMode && !isNewFreeAd ? (
                  <div className="flex items-center gap-1 px-2 py-1 rounded-lg border border-amber-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-xs font-black text-neutral-900 dark:text-white shadow-xs">
                    
                    <span className="truncate">
                      {adAppearanceOption(lang, contentLangMode)}
                    </span>
                  </div>
                ) : (
                  /* Inline Language Selection Pills directly on the same line */
                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      aria-pressed={contentLangMode === 'ar'}
                      onClick={() => {
                        setContentLangMode('ar');
                        setPreviewLang('ar');
                        setIsEditingLangMode(false);
                      }}
                      className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-xs font-bold transition-all cursor-pointer shadow-xs ${
                        contentLangMode === 'ar'
                          ? 'bg-gradient-to-r from-[#5B0813] to-[#78101F] text-amber-300 border-[#78101F] dark:bg-amber-500 dark:text-neutral-950'
                          : 'bg-white dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200 border-neutral-200 dark:border-neutral-700 hover:border-amber-400 hover:bg-amber-50 dark:hover:bg-neutral-700'
                      }`}
                    >
                      
                      <span>{adAppearanceOption(lang, 'ar')}</span>
                    </button>

                    <button
                      type="button"
                      aria-pressed={contentLangMode === 'en'}
                      onClick={() => {
                        setContentLangMode('en');
                        setPreviewLang('en');
                        setIsEditingLangMode(false);
                      }}
                      className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-xs font-bold transition-all cursor-pointer shadow-xs ${
                        contentLangMode === 'en'
                          ? 'bg-gradient-to-r from-[#5B0813] to-[#78101F] text-amber-300 border-[#78101F] dark:bg-amber-500 dark:text-neutral-950'
                          : 'bg-white dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200 border-neutral-200 dark:border-neutral-700 hover:border-amber-400 hover:bg-amber-50 dark:hover:bg-neutral-700'
                      }`}
                    >
                      
                      <span>{adAppearanceOption(lang, 'en')}</span>
                    </button>

                    <button
                      type="button"
                      aria-pressed={contentLangMode === 'both'}
                      onClick={() => {
                        setContentLangMode('both');
                        setIsEditingLangMode(false);
                      }}
                      className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-xs font-bold transition-all cursor-pointer shadow-xs ${
                        contentLangMode === 'both'
                          ? 'bg-gradient-to-r from-[#5B0813] to-[#78101F] text-amber-300 border-[#78101F] dark:bg-amber-500 dark:text-neutral-950'
                          : 'bg-white dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200 border-neutral-200 dark:border-neutral-700 hover:border-amber-400 hover:bg-amber-50 dark:hover:bg-neutral-700'
                      }`}
                    >
                      
                      <span>{adAppearanceOption(lang, 'both')}</span>
                    </button>
                  </div>
                )}
              </div>

              {contentLangMode && !isEditingLangMode && !isNewFreeAd && (
                <button
                  type="button"
                  onClick={() => setIsEditingLangMode(true)}
                  className="text-xs font-bold text-amber-700 dark:text-amber-400 hover:text-amber-900 dark:hover:text-amber-300 hover:underline px-2 py-0.5 rounded-md hover:bg-amber-100/60 dark:hover:bg-neutral-800 transition-colors shrink-0 cursor-pointer"
                >
                  {lang === 'ar' ? 'تعديل' : 'Edit'}
                </button>
              )}
            </div>

          </div>
        </div>
      )}

      {adType && !contentLangMode ? (
        <div className="p-6 sm:p-8 rounded-3xl border border-dashed border-amber-300 dark:border-neutral-700 bg-amber-50/70 dark:bg-neutral-900 text-center space-y-3 shadow-md">
          <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-500/30 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto text-xl">
            🌐
          </div>
          <h4 className="text-base sm:text-lg font-bold text-neutral-900 dark:text-white">
            {adAppearancePrompt(lang)}
          </h4>
          <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-300 max-w-md mx-auto">
            {adContentLanguages.map(mode => adAppearanceOption(lang, mode)).join(lang === 'ar' ? '، ' : ', ')}
          </p>
        </div>
      ) : adType && contentLangMode ? (
        <>
          {createTab === 'preview' && (
        <div className="space-y-6 animate-fadeIn text-start mb-12" dir={previewLang === 'ar' ? 'rtl' : 'ltr'}>
          
          {/* Preview Controls Header Block */}
          <div className="rounded-3xl border border-neutral-800 bg-neutral-900 p-6 shadow-xl space-y-4">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div className="text-right">
                <h4 className="text-base sm:text-lg font-black text-white flex items-center justify-start gap-2">
                  <Eye className="h-5 w-5 text-amber-400 animate-pulse" />
                  <span>
                    {lang === 'ar' 
                      ? 'معاينة إعلانك' 
                      : 'Preview your ad'}
                  </span>
                </h4>
                <p className="text-xs text-neutral-400 mt-1">
                  {lang === 'ar' 
                    ? 'راجع شكل الإعلان قبل إرساله.' 
                    : 'Check how your ad looks before submitting.'}
                </p>
              </div>

              {/* Language Switcher for Preview Card rendering */}
              <div className="flex items-center gap-2 bg-neutral-950 p-1.5 rounded-2xl border border-neutral-800 shrink-0 self-center">
                <span className="text-[10px] font-black text-neutral-500 uppercase tracking-wider px-2 font-mono">
                  {lang === 'ar' ? 'لغة المعاينة:' : 'Preview Lang:'}
                </span>
                {(contentLangMode !== 'en') && <button
                  type="button"
                  onClick={() => {
                    setPreviewLang('ar');
                    setPreviewAlert(null);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
                    previewLang === 'ar'
                      ? 'bg-amber-500 text-neutral-950 shadow-md font-black'
                      : 'text-neutral-400 hover:text-neutral-200'
                  }`}
                >
                  عربي
                </button>}
                {(contentLangMode !== 'ar') && <button
                  type="button"
                  onClick={() => {
                    setPreviewLang('en');
                    setPreviewAlert(null);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
                    previewLang === 'en'
                      ? 'bg-amber-500 text-neutral-950 shadow-md font-black'
                      : 'text-neutral-400 hover:text-neutral-200'
                  }`}
                >
                  English
                </button>}
              </div>
            </div>

            {/* Dynamic Simulation Toast */}
            {previewAlert && (
              <div className="rounded-2xl border border-amber-500/20 bg-amber-500/5 p-4 text-xs font-bold text-amber-300 flex items-center gap-2.5 animate-fadeIn">
                <Sparkles className="h-4 w-4 text-amber-400 animate-spin animate-spin-slow" />
                <span>{previewAlert}</span>
                <button 
                  type="button" 
                  onClick={() => setPreviewAlert(null)} 
                  className="mr-auto text-neutral-400 hover:text-white cursor-pointer font-sans text-sm font-bold"
                >
                  ✕
                </button>
              </div>
            )}
          </div>

          {/* Grid Layout containing Simulated Device Frame & Checkpoint details */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 text-start">
            
            {/* LEFT: Feed Card Preview */}
            <div className="lg:col-span-6 flex flex-col items-center justify-start space-y-4">
              <span className="text-[11px] font-black tracking-wider uppercase text-neutral-500 font-mono">
                {lang === 'ar' ? 'شكل إعلانك' : 'Ad card'}
              </span>
              
              {/* Phone-sized Viewport for maximum realistic feeling */}
              <div className="w-full max-w-[430px] rounded-[36px] bg-neutral-950 border border-neutral-800 p-4 shadow-2xl relative overflow-hidden ring-4 ring-neutral-900/50">
                
                {/* Interactive Camera notch indicator */}
                <div className="absolute top-0 left-1/2 -translate-x-1/2 h-4 w-28 bg-neutral-900 rounded-b-2xl border-x border-b border-neutral-800/80 z-40 flex items-center justify-center pointer-events-none">
                  <div className="h-1.5 w-1.5 rounded-full bg-neutral-800 mr-2" />
                  <div className="h-1 w-8 rounded bg-neutral-800" />
                </div>
                
                <div className="pt-4">
                  <EventCard
                    isAdPreview
                    event={{
                      id: 'user-preview-id',
                      titleAr: adTitleAr.trim(),
                      titleEn: adTitleEn.trim(),
                      descriptionAr: adDescriptionAr.trim(),
                      descriptionEn: adDescriptionEn.trim(),
                      category: category as AdCategory,
                      styles: selectedStyles,

                      searchKeywords: normalizedSearchKeywords,
                      mediaType: mediaType,
                      mediaUrl: mediaUrl.trim() || 'https://images.unsplash.com/photo-1545224144-b38cd309ef69?q=80&w=1200',
                      thumbnailUrl: mediaType === 'video' ? 
                        (mediaUrl.includes('cloudinary.com') ? mediaUrl.trim().replace(/\.[^.]+$/, '.jpg') : 'https://images.unsplash.com/photo-1545224144-b38cd309ef69?q=80&w=1200') 
                        : mediaUrl.trim() || 'https://images.unsplash.com/photo-1545224144-b38cd309ef69?q=80&w=1200',
                      uploadDate: new Date().toISOString(),
                      eventDate: eventDate ? new Date(eventDate).toISOString() : new Date().toISOString(),
                      eventStartTime, eventEndDate, eventEndTime,
                      priceAr: priceAr.trim(),
                      priceEn: priceEn.trim(),
                      location: {
                        nameAr: locationNameAr.trim(),
                        nameEn: locationNameEn.trim(),
                        addressAr: addressAr.trim(),
                        addressEn: addressEn.trim(),
                        googleMapsUrl: googleMapsUrl.trim(),
                        ...parseCoordinates(googleMapsUrl),
                        governorateAr: governorateAr.trim(),
                        governorateEn: governorateEn.trim(),
                        areaAr: areaAr.trim(),
                        areaEn: areaEn.trim()
                      },
                      contact: {
                        phone: phone.trim(),
                        whatsapp: whatsapp.trim(),
                        organizerName: organizerName.trim()
                      },
                      likesCount: 0,
                      viewsCount: 128,
                      showViewsCount: false,
                      showBookingButton: false,
                      isFeatured: false,
                      isWeeklyPromo: false,
                      position: Number(position) || 0,
                      adType
                    }}
                    index={0}
                    onOpenMap={(ev) => setPreviewAlert(
                      previewLang === 'ar' 
                        ? `📍 [محاكاة الخريطة]: تم التعرف على رابط العنوان والخرائط لـ "${ev.location.nameAr}" بنجاح!` 
                        : `📍 [Maps Simulation]: Handled click for location link "${ev.location.nameEn}" successfully!`
                    )}
                    onOpenShare={(ev) => setPreviewAlert(
                      previewLang === 'ar' 
                        ? `🔗 [محاكاة المشاركة]: تم توليد رابط ومستند المشاركة التفاعلي للإعلان!` 
                        : `🔗 [Share Simulation]: Generated share prompt payload and copied link to workspace.`
                    )}
                  />
                </div>
              </div>
            </div>

            {/* RIGHT: Checklist, Metadata & Direct Publishing Summary */}
            <div className="lg:col-span-6 space-y-6 text-right">
              <div className="rounded-3xl border border-neutral-800 bg-neutral-900/40 p-6 space-y-4">
                <h5 className="text-xs font-black text-white uppercase tracking-wider border-b border-neutral-800 pb-2 flex items-center justify-start gap-2">
                  <Activity className="h-4 w-4 text-amber-400" />
                  <span>
                    {lang === 'ar' ? 'راجع بيانات إعلانك' : 'Check ad details'}
                  </span>
                </h5>

                <div className="space-y-3.5 text-xs text-neutral-300 text-start">
                  {/* Rendered Language title */}
                  <div className="flex items-center justify-between gap-2 p-2 rounded-xl bg-neutral-950/60 border border-neutral-800/60">
                    <span className="text-neutral-400">{lang === 'ar' ? 'الاسم المعروض بالعربية:' : 'Arabic Display Title:'}</span>
                    <span className="font-extrabold text-white truncate max-w-[220px]">{titleAr || '⚠️ غير مكتمل / Empty'}</span>
                  </div>

                  <div className="flex items-center justify-between gap-2 p-2 rounded-xl bg-neutral-950/60 border border-neutral-800/60">
                    <span className="text-neutral-400">{lang === 'ar' ? 'الاسم المعروض بالإنجليزية:' : 'English Display Title:'}</span>
                    <span className="font-extrabold text-white truncate max-w-[220px]">{titleEn || '⚠️ غير مكتمل / Empty'}</span>
                  </div>

                  {/* Venue details */}
                  <div className="flex items-center justify-between gap-2 p-2 rounded-xl bg-neutral-950/60 border border-neutral-800/60">
                    <span className="text-neutral-400">{lang === 'ar' ? 'الموقع المقترح:' : 'Venue Name:'}</span>
                    <span className="font-extrabold text-amber-300">
                      {previewLang === 'ar' ? locationNameAr : locationNameEn}
                    </span>
                  </div>

                  {/* Price rendering */}
                  <div className="flex items-center justify-between gap-2 p-2 rounded-xl bg-neutral-950/60 border border-neutral-800/60">
                    <span className="text-neutral-400">{lang === 'ar' ? 'السعر:' : 'Price:'}</span>
                    <span className="font-bold text-amber-400 bg-amber-500/10 border border-amber-500/30 px-2.5 py-0.5 rounded-lg">
                      {previewLang === 'ar' ? priceAr : priceEn}
                    </span>
                  </div>

                  {/* Event Date */}
                  <div className="flex items-center justify-between gap-2 p-2 rounded-xl bg-neutral-950/60 border border-neutral-800/60">
                    <span className="text-neutral-400">{lang === 'ar' ? 'تاريخ البداية:' : 'Start date:'}</span>
                    <span className="font-mono font-black text-white">{eventDate ? eventDate.split('-').reverse().join('/') : (lang === 'ar' ? 'لسه متحددش' : 'Not set')}</span>
                  </div>

                  {/* Location map coordinates status */}
                  <div className="flex items-center justify-between gap-2 p-2 rounded-xl bg-neutral-950/60 border border-neutral-800/60">
                    <span className="text-neutral-400">{lang === 'ar' ? 'رابط الخريطة:' : 'Map link:'}</span>
                    {googleMapsUrl ? (
                      <span className="text-[10px] font-mono bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 px-2 py-0.5 rounded animate-pulse">
                        {lang === 'ar' ? 'تمت الإضافة' : 'Added'}
                      </span>
                    ) : (
                      <span className="text-[10px] font-mono bg-amber-500/10 text-amber-400 border border-amber-500/30 px-2 py-0.5 rounded">
                        {lang === 'ar' ? 'لم تضف رابطًا' : 'Not added'}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Helper tips and direct save prompt */}
              <div className="rounded-2xl border border-neutral-800 bg-neutral-950/40 p-5 text-xs text-neutral-400 leading-relaxed space-y-2">
                <p className="font-bold text-white">
                  {lang === 'ar' ? 'كل البيانات مظبوطة؟' : 'Everything correct?'}
                </p>
                <p>
                  {lang === 'ar' 
                    ? 'لو محتاج تعدل حاجة ارجع للتعديل، أو كمل إرسال الإعلان.' 
                    : 'Go back to make changes, or continue to submit.'}
                </p>
              </div>

              {/* Post-Preview Actions */}
              <div className="flex flex-col sm:flex-row gap-4 pt-4">
                <button
                  type="button"
                  onClick={() => {
                    setCreateTab('form');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="flex-1 py-3 px-6 rounded-2xl bg-neutral-900 border border-neutral-800 text-neutral-300 font-bold hover:bg-neutral-800 transition-all flex items-center justify-center gap-2"
                >
                  <Edit3 className="h-4 w-4" />
                  <span>{lang === 'ar' ? 'تعديل الإعلان' : 'Edit ad'}</span>
                </button>
                
                <button
                  type="button"
                  onClick={editingEvent ? handleFinalPublish : handleProceedToPayment}
                  disabled={isUploadingMedia}
                  className="flex-[1.5] py-3 px-6 rounded-2xl bg-gradient-to-r from-amber-500 to-amber-600 text-neutral-950 font-black hover:from-amber-400 hover:to-amber-500 transition-all flex items-center justify-center gap-2 shadow-lg gold-glow disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Sparkles className="h-4 w-4 fill-current animate-pulse-slow" />
                  <span>
                    {isUploadingMedia
                      ? (lang === 'ar' ? 'جاري الحفظ والرفع...' : 'Saving & Uploading...')
                      : (editingEvent 
                        ? (lang === 'ar' ? 'أعد النشر وحفظ التعديلات' : 'Re-publish and Save')
                        : (lang === 'ar' ? `إرسال للمراجعة والدفع (${pricing.total} ج.م)` : `Review & Pay (${pricing.total} EGP)`))}
                  </span>
                </button>
              </div>
            </div>

          </div>
        </div>
      )}

      {/* Main Standalone Form */}
      {createTab === 'form' && (
        <motion.div
          initial={{ opacity: 0, y: 15 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
          className="rounded-3xl border border-amber-500/30 dark:border-[#78101F]/60 bg-gradient-to-b from-white via-amber-50/20 to-white dark:from-[#42030A]/60 dark:via-neutral-900/95 dark:to-neutral-950 shadow-2xl p-3 sm:p-8 space-y-6 backdrop-blur-xl"
        >
        {!category ? <div className="border-b border-amber-200/60 dark:border-white/10 pb-5">
          <h3 className="text-lg font-bold text-neutral-900 dark:text-white flex items-center gap-2">
            <Tag className="h-5 w-5 text-amber-600 dark:text-amber-400" />
            <span>{lang === 'ar' ? 'اختار قسم إعلانك' : 'Choose a category'}</span>
          </h3>
          <p className="text-xs text-neutral-600 dark:text-neutral-300 mt-1">
            {lang === 'ar' ? 'بعدها اختار التصنيف المناسب.' : 'Then choose a subcategory.'}
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-4">
                {AD_CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => selectCategory(cat.id)}
                    className="min-h-12 py-3 px-4 rounded-xl text-sm font-bold transition-all border text-start cursor-pointer bg-white text-neutral-800 border-neutral-200 hover:border-amber-400 hover:bg-amber-50/50 dark:bg-neutral-900 dark:text-neutral-200 dark:border-neutral-700/80"
                  >
                    {lang === 'ar' ? cat.ar : cat.en}
                  </button>
                ))}
          </div>
        </div> : !isClassificationComplete ? <div className="border-b border-amber-200/60 dark:border-white/10 pb-5 space-y-4">
          <button type="button" onClick={returnToMainCategories} className="inline-flex items-center gap-2 text-xs font-bold text-[#78101F] dark:text-amber-400"><ArrowLeft className={`h-4 w-4 ${lang === 'ar' ? 'rotate-180' : ''}`} />{lang === 'ar' ? 'تغيير القسم' : 'Change category'}</button>
          <div><h3 className="inline-flex items-center gap-2 rounded-xl border border-[#78101F]/50 bg-[#78101F]/10 px-3 py-2 text-lg font-bold text-[#78101F] dark:border-amber-400/70 dark:bg-amber-500/15 dark:text-amber-300"><Check className="h-4 w-4" />{lang === 'ar' ? selectedCategory?.ar : selectedCategory?.en}</h3><p className="text-xs text-neutral-600 dark:text-neutral-300 mt-1">{lang === 'ar' ? 'اختار التصنيف *' : 'Choose a subcategory *'}</p></div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">{selectedCategory?.subcategories.map(item => <button key={item.id} type="button" onClick={() => selectSubcategory(item.id)} className="min-h-11 py-2.5 px-4 rounded-xl text-xs sm:text-sm font-bold border text-start bg-white text-neutral-800 border-neutral-200 dark:bg-neutral-900 dark:text-neutral-200 dark:border-neutral-700/80">{lang === 'ar' ? item.ar : item.en}</button>)}</div>
        </div> : <div className="border-b border-amber-200/60 dark:border-white/10 pb-5 flex items-center justify-between gap-3"><div><p className="text-[11px] font-bold text-neutral-500 mb-1">{lang === 'ar' ? 'القسم المختار' : 'Selected category'}</p><h3 className="inline-flex items-center gap-2 rounded-xl border border-[#78101F]/50 bg-[#78101F]/10 px-3 py-2 text-sm sm:text-base font-extrabold text-[#78101F] dark:border-amber-400/70 dark:bg-amber-500/15 dark:text-amber-300"><Check className="h-4 w-4 shrink-0" />{lang === 'ar' ? `${selectedCategory?.ar} ← ${selectedSubcategory?.ar}` : `${selectedCategory?.en} → ${selectedSubcategory?.en}`}</h3></div><button type="button" onClick={returnToMainCategories} className="shrink-0 inline-flex items-center gap-1.5 rounded-lg border border-amber-300/70 px-2.5 py-2 text-[11px] font-bold text-[#78101F] dark:text-amber-400"><ArrowLeft className={`h-3.5 w-3.5 ${lang === 'ar' ? 'rotate-180' : ''}`} />{lang === 'ar' ? 'تغيير' : 'Change'}</button></div>}

        {isClassificationComplete && <form onSubmit={handleFormSubmit} className="space-y-6">

          {/* Event Code (when editing) */}
          {editingEvent?.eventRef && (
            <div className="p-4 rounded-xl border border-amber-500/30 bg-amber-500/10 mb-6">
              <label className="block text-xs font-bold text-amber-600 dark:text-amber-400 mb-1.5">
                {lang === 'ar' ? 'كود الحدث (الرقم المرجعي)' : 'Event Code (Reference)'}
              </label>
              <input
                disabled
                type="text"
                value={editingEvent.eventRef}
                className="w-full bg-white dark:bg-neutral-900/50 border border-amber-500/30 rounded-xl px-4 py-2 text-amber-900 dark:text-amber-300 font-mono font-bold select-all focus:outline-none opacity-80 cursor-not-allowed"
              />
            </div>
          )}

          {/* Title AR / EN */}
          <div className="space-y-4">
            <h4 className="text-lg font-extrabold leading-relaxed text-[#78101F] dark:text-amber-300">
              {lang === 'ar' ? '1. اسم الإعلان' : '1. Ad title'}
            </h4>
            
            <div className={`grid grid-cols-1 ${contentLangMode === 'both' ? 'sm:grid-cols-2' : ''} gap-4`}>
              {(contentLangMode === 'ar' || contentLangMode === 'both') && (
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-sm font-semibold leading-relaxed text-neutral-800 dark:text-neutral-200">
                      {fieldLabel('ar', 'اسم الإعلان', 'Title')} <span className="text-amber-500">*</span>
                    </label>
                    {contentLangMode === 'both' && (
                      <button
                        type="button"
                        onClick={() => handleTranslate(titleEn, 'ar', setTitleAr, 'titleAr')}
                        disabled={!titleEn || Boolean(isTranslating)}
                        className="flex items-center gap-1.5 px-2 py-1 text-[10px] font-bold rounded-lg bg-amber-50 border border-amber-200 text-amber-800 hover:bg-amber-100 dark:bg-neutral-900 dark:border-neutral-800 dark:text-amber-400 dark:hover:bg-neutral-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                      >
                        {isTranslating === 'titleAr' ? <Loader2 className="h-3 w-3 animate-spin" /> : <Languages className="h-3 w-3" />}
                        {lang === 'ar' ? 'ترجمة من الإنجليزية' : 'Translate from English'}
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    maxLength={180}
                    value={titleAr}
                    onChange={e => setTitleAr(e.target.value)}
                    placeholder={lang === 'ar' ? titlePlaceholder.ar : titlePlaceholder.en}
                    className={`w-full rounded-xl border ${urlRegex.test(titleAr) ? 'border-red-500 bg-red-950/20 text-red-500' : 'border-neutral-200 bg-white text-neutral-900 focus:border-[#78101F] dark:border-neutral-800 dark:bg-neutral-950 dark:text-white dark:focus:border-amber-500'} py-3 px-4 text-base sm:text-sm outline-none transition-colors shadow-inner`}
                  />
                </div>
              )}
              {(contentLangMode === 'en' || contentLangMode === 'both') && (
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-sm font-semibold leading-relaxed text-neutral-800 dark:text-neutral-200">
                      {fieldLabel('en', 'اسم الإعلان', 'Title')} <span className="text-amber-500">*</span>
                    </label>
                    {contentLangMode === 'both' && (
                      <button
                        type="button"
                        onClick={() => handleTranslate(titleAr, 'en', setTitleEn, 'titleEn')}
                        disabled={!titleAr || Boolean(isTranslating)}
                        className="flex items-center gap-1.5 px-2 py-1 text-[10px] font-bold rounded-lg bg-amber-50 border border-amber-200 text-amber-800 hover:bg-amber-100 dark:bg-neutral-900 dark:border-neutral-800 dark:text-amber-400 dark:hover:bg-neutral-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                      >
                        {isTranslating === 'titleEn' ? <Loader2 className="h-3 w-3 animate-spin" /> : <Languages className="h-3 w-3" />}
                        {lang === 'ar' ? 'ترجمة من العربية' : 'Translate from Arabic'}
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    maxLength={180}
                    value={titleEn}
                    onChange={e => setTitleEn(e.target.value)}
                    placeholder="e.g. Royal Rooftop Salsa Social"
                    className={`w-full rounded-xl border ${urlRegex.test(titleEn) ? 'border-red-500 bg-red-950/20 text-red-500' : 'border-neutral-200 bg-white text-neutral-900 focus:border-[#78101F] dark:border-neutral-800 dark:bg-neutral-950 dark:text-white dark:focus:border-amber-500'} py-3 px-4 text-base sm:text-sm outline-none transition-colors shadow-inner`}
                  />
                </div>
              )}
            </div>
          </div>

          {/* Description AR / EN */}
          <div className="space-y-4 border-t border-amber-200/60 dark:border-white/10 pt-6">
            <h4 className="text-lg font-extrabold leading-relaxed text-[#78101F] dark:text-amber-300">
              {lang === 'ar' ? '2. تفاصيل الإعلان' : '2. Ad details'}
            </h4>
            
            <div className={`grid grid-cols-1 ${contentLangMode === 'both' ? 'sm:grid-cols-2' : ''} gap-4`}>
              {(contentLangMode === 'ar' || contentLangMode === 'both') && (
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-sm font-semibold leading-relaxed text-neutral-800 dark:text-neutral-200">
                      {fieldLabel('ar', 'تفاصيل الإعلان', 'Ad details')}
                    </label>
                    {contentLangMode === 'both' && (
                      <button
                        type="button"
                        onClick={() => handleTranslate(descEn, 'ar', setDescAr, 'descAr')}
                        disabled={!descEn || Boolean(isTranslating)}
                        className="flex items-center gap-1.5 px-2 py-1 text-[10px] font-bold rounded-lg bg-amber-50 border border-amber-200 text-amber-800 hover:bg-amber-100 dark:bg-neutral-900 dark:border-neutral-800 dark:text-amber-400 dark:hover:bg-neutral-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                      >
                        {isTranslating === 'descAr' ? <Loader2 className="h-3 w-3 animate-spin" /> : <Languages className="h-3 w-3" />}
                        {lang === 'ar' ? 'ترجمة من الإنجليزية' : 'Translate from English'}
                      </button>
                    )}
                  </div>
                  <textarea
                    rows={4}
                    value={descAr}
                    onChange={e => {
                      if (e.target.value.length <= 1500) {
                        setDescAr(e.target.value);
                      }
                    }}
                    maxLength={1500}
                    placeholder={lang === 'ar' ? 'اكتب أهم التفاصيل اللي محتاج الناس تعرفها...' : 'Add the important details people need to know...'}
                    className={`w-full rounded-xl border ${urlRegex.test(descAr) ? 'border-red-500 bg-red-950/20 text-red-500' : 'border-neutral-200 bg-white text-neutral-900 focus:border-[#78101F] dark:border-neutral-800 dark:bg-neutral-950 dark:text-white dark:focus:border-amber-500'} py-3 px-4 text-base sm:text-sm outline-none transition-colors shadow-inner leading-relaxed`}
                  />
                  <div className="flex justify-between items-center mt-1 px-1">
                    <span className={`text-[11px] transition-colors duration-200 ${1500 - descAr.length <= 50 ? 'text-red-500 font-bold' : 'text-amber-700 dark:text-amber-400 font-medium'}`}>
                      {lang === 'ar' 
                        ? `متبقي من 1500 حرف: ${1500 - descAr.length}` 
                        : `Remaining of 1500: ${1500 - descAr.length} characters`}
                    </span>
                    {1500 - descAr.length === 0 && (
                      <span className="text-[10px] text-red-500 font-bold animate-pulse">
                        {lang === 'ar' ? '⚠️ تم الوصول للحد الأقصى' : '⚠️ Max limit reached'}
                      </span>
                    )}
                  </div>
                </div>
              )}
              {(contentLangMode === 'en' || contentLangMode === 'both') && (
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-sm font-semibold leading-relaxed text-neutral-800 dark:text-neutral-200">
                      {fieldLabel('en', 'تفاصيل الإعلان', 'Ad details')}
                    </label>
                    {contentLangMode === 'both' && (
                      <button
                        type="button"
                        onClick={() => handleTranslate(descAr, 'en', setDescEn, 'descEn')}
                        disabled={!descAr || Boolean(isTranslating)}
                        className="flex items-center gap-1.5 px-2 py-1 text-[10px] font-bold rounded-lg bg-amber-50 border border-amber-200 text-amber-800 hover:bg-amber-100 dark:bg-neutral-900 dark:border-neutral-800 dark:text-amber-400 dark:hover:bg-neutral-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                      >
                        {isTranslating === 'descEn' ? <Loader2 className="h-3 w-3 animate-spin" /> : <Languages className="h-3 w-3" />}
                        {lang === 'ar' ? 'ترجمة من العربية' : 'Translate from Arabic'}
                      </button>
                    )}
                  </div>
                  <textarea
                    rows={4}
                    value={descEn}
                    onChange={e => {
                      if (e.target.value.length <= 1500) {
                        setDescEn(e.target.value);
                      }
                    }}
                    maxLength={1500}
                    placeholder="Add the important details people need to know..."
                    className={`w-full rounded-xl border ${urlRegex.test(descEn) ? 'border-red-500 bg-red-950/20 text-red-500' : 'border-neutral-200 bg-white text-neutral-900 focus:border-[#78101F] dark:border-neutral-800 dark:bg-neutral-950 dark:text-white dark:focus:border-amber-500'} py-3 px-4 text-base sm:text-sm outline-none transition-colors shadow-inner leading-relaxed`}
                  />
                  <div className="flex justify-between items-center mt-1 px-1">
                    <span className={`text-[11px] transition-colors duration-200 ${1500 - descEn.length <= 50 ? 'text-red-500 font-bold' : 'text-amber-700 dark:text-amber-400 font-medium'}`}>
                      {lang === 'ar' 
                        ? `متبقي من 1500 حرف: ${1500 - descEn.length}` 
                        : `Remaining of 1500: ${1500 - descEn.length} characters`}
                    </span>
                    {1500 - descEn.length === 0 && (
                      <span className="text-[10px] text-red-500 font-bold animate-pulse">
                        {lang === 'ar' ? '⚠️ تم الوصول للحد الأقصى' : '⚠️ Max limit reached'}
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Internal search keywords */}
          {!isFreeAd && (
            <div className="space-y-3 border-t border-neutral-200 dark:border-neutral-800 pt-5">
            <div>
              <h4 className="text-base font-bold text-neutral-900 dark:text-white">
                {lang === 'ar' ? 'كلمات البحث' : 'Search keywords'}
              </h4>
              <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
                {lang === 'ar' ? 'اكتب حتى 15 كلمة أو عبارة، وافصل بينها بفاصلة.' : 'Add up to 15 words or phrases, separated by commas.'}
              </p>
            </div>
            <label className="block text-sm font-semibold text-neutral-700 dark:text-neutral-200">
              {lang === 'ar' ? 'كلمات أو عبارات البحث' : 'Keywords or phrases'}
              <input
                type="text"
                value={searchKeywordsText}
                onChange={e => setSearchKeywordsText(e.target.value)}
                placeholder={lang === 'ar' ? 'مثال: اسم النشاط، المنطقة، نوع الفعالية' : 'Example: activity name, area, event type'}
                className="mt-2 w-full rounded-xl border border-neutral-300 bg-white px-4 py-3 text-sm text-neutral-900 outline-none transition focus:border-[#78101F] dark:focus:border-amber-400 dark:border-neutral-700 dark:bg-neutral-900 dark:text-white"
              />
            </label>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              {normalizedSearchKeywords.length}/15 {lang === 'ar' ? 'عبارة — تُستخدم للبحث داخل CityEve فقط.' : 'phrases — used for search inside CityEve only.'}
            </p>
          </div>
          )}
          {/* Section 3: Media Only */}
          <div className="space-y-4 border-t border-amber-200/60 dark:border-white/10 pt-6">
            <h4 className="text-lg font-extrabold leading-relaxed text-[#78101F] dark:text-amber-300">
              {lang === 'ar' ? '3. الصورة أو الفيديو' : '3. Image or video'}
            </h4>

            <div className="space-y-4 bg-white dark:bg-neutral-950/60 p-4 sm:p-5 rounded-2xl border border-neutral-200 dark:border-neutral-800/80 shadow-sm">
              {isFreeAd ? (
                <p className="text-sm font-bold text-neutral-900 dark:text-white">
                  {lang === 'ar' ? 'صورة واحدة للإعلان المجاني' : 'One image for your free ad'}
                </p>
              ) : (<>
              <label className="block text-sm font-semibold leading-relaxed text-neutral-800 dark:text-neutral-200 flex items-center justify-between">
                <span>{lang === 'ar' ? 'اختار صورة أو فيديو' : 'Choose image or video'}</span>
                {mediaType === 'video' && (
                  <span className="text-[11px] font-mono bg-amber-500/15 text-[#78101F] dark:bg-amber-500/20 dark:text-amber-300 px-2 py-0.5 rounded-lg border border-amber-500/30">
                    {lang === 'ar' ? `⚡ زيادة الفيديو ${pricing.videoSurchargePercentage}%` : `⚡ Video surcharge: ${pricing.videoSurchargePercentage}%`}
                  </span>
                )}
              </label>

              {/* Media Type Buttons */}
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => chooseMedia('image')}
                  className={`flex-1 flex items-center justify-center gap-2 py-3 rounded-xl text-xs sm:text-sm font-bold border transition-all cursor-pointer ${
                    mediaType === 'image' 
                      ? 'bg-gradient-to-r from-[#5B0813] via-[#78101F] to-[#5B0813] text-amber-300 border-[#78101F] shadow-md dark:bg-amber-500/20 dark:text-amber-300 dark:border-amber-500' 
                      : 'bg-amber-50/40 text-neutral-800 border-neutral-200 hover:bg-amber-50 dark:bg-neutral-900 dark:text-neutral-400 dark:border-neutral-800 dark:hover:text-white'
                  }`}
                >
                  <ImageIcon className="h-4 w-4 text-amber-400" />
                  <span>{lang === 'ar' ? 'صورة' : 'Image'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => chooseMedia('video')}
                  className={`flex-1 flex items-center justify-center gap-2 py-3 rounded-xl text-xs sm:text-sm font-bold border transition-all cursor-pointer ${
                    mediaType === 'video' 
                      ? 'bg-gradient-to-r from-[#5B0813] via-[#78101F] to-[#5B0813] text-amber-300 border-[#78101F] shadow-md dark:bg-amber-500/20 dark:text-amber-300 dark:border-amber-500' 
                      : 'bg-amber-50/40 text-neutral-800 border-neutral-200 hover:bg-amber-50 dark:bg-neutral-900 dark:text-neutral-400 dark:border-neutral-800 dark:hover:text-white'
                  }`}
                >
                  <Video className="h-4 w-4 text-amber-400" />
                  <span>{lang === 'ar' ? `فيديو (حتى ${videoLimit} ثانية)` : `Video (max ${videoLimit}s)`}</span>
                </button>
              </div>

              </>)}
              {mediaType === 'video' && videoLimit > 0 && (
                <p role="status" className="rounded-xl bg-amber-400/10 p-3 text-sm font-bold text-[#78101F] dark:text-amber-300">
                  {checkingVideo || (hasVideo && !verified && !isUploadingMedia) ? checkMessage
                    : lang === 'ar' ? `الحد الأقصى لمدة الفيديو ${videoLimit} ثانية. لو الفيديو أطول، قصّره قبل الرفع.`
                    : `Maximum video length: ${videoLimit} seconds. Trim longer videos before uploading.`}
                </p>
              )}
              {/* Upload source options */}
              <div className="space-y-3 pt-1">
                <label className="block text-sm font-semibold leading-relaxed text-neutral-800 dark:text-neutral-200">
                  {lang === 'ar'
                    ? `اختر مصدر تحميل ${mediaType === 'image' ? 'الصورة' : 'الفيديو'} الإعلاني:`
                    : `Select ${mediaType === 'image' ? 'Image' : 'Video'} Source:`}
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Camera Option */}
                  <button
                    type="button"
                    onClick={() => cameraInputRef.current?.click()}
                    className="flex items-center gap-3.5 p-3.5 rounded-2xl bg-amber-50/40 dark:bg-neutral-900/90 border border-neutral-200 dark:border-neutral-800 hover:border-amber-500 hover:bg-amber-50 dark:hover:bg-neutral-800 transition-all text-start group cursor-pointer min-w-0 min-h-[76px]"
                  >
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-[#78101F] dark:bg-amber-500/15 dark:text-amber-400 border border-amber-500/30 group-hover:scale-110 transition-transform shadow">
                      <Camera className="h-5 w-5" />
                    </div>
                    <div>
                      <span className="block text-sm font-bold leading-relaxed text-neutral-900 dark:text-white group-hover:text-[#78101F] dark:group-hover:text-amber-300 transition-colors">
                        {lang === 'ar' ? 'التقاط من الكاميرا' : 'Capture from Camera'}
                      </span>
                      <span className="block text-xs leading-relaxed text-neutral-600 dark:text-neutral-300 mt-1">
                        {lang === 'ar' ? 'صوّر دلوقتي' : 'Capture now'}
                      </span>
                    </div>
                  </button>

                  {/* File / Studio Option */}
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex items-center gap-3.5 p-3.5 rounded-2xl bg-amber-50/40 dark:bg-neutral-900/90 border border-neutral-200 dark:border-neutral-800 hover:border-amber-500 hover:bg-amber-50 dark:hover:bg-neutral-800 transition-all text-start group cursor-pointer min-w-0 min-h-[76px]"
                  >
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-[#78101F] dark:bg-amber-500/15 dark:text-amber-400 border border-amber-500/30 group-hover:scale-110 transition-transform shadow">
                      <FolderOpen className="h-5 w-5" />
                    </div>
                    <div>
                      <span className="block text-sm font-bold leading-relaxed text-neutral-900 dark:text-white group-hover:text-[#78101F] dark:group-hover:text-amber-300 transition-colors">
                        {lang === 'ar' ? 'ملف من الموبايل أو الكمبيوتر' : 'File from your device'}
                      </span>
                      <span className="block text-xs leading-relaxed text-neutral-600 dark:text-neutral-300 mt-1">
                        {lang === 'ar' ? 'اختر من الاستوديو أو الملفات' : 'Select gallery or folder'}
                      </span>
                    </div>
                  </button>
                </div>

                {/* Hidden File Inputs */}
                <input
                  ref={cameraInputRef}
                  type="file"
                  accept={mediaType === 'image' ? 'image/*' : 'video/*'}
                  capture="environment"
                  disabled={checkingVideo || isUploadingMedia}
                  onChange={handleFileUpload}
                  className="hidden"
                />
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={mediaType === 'image' ? 'image/*' : 'video/*'}
                  disabled={checkingVideo || isUploadingMedia}
                  onChange={handleFileUpload}
                  className="hidden"
                />

                {/* Uploaded File Confirmation / Preview & Progress */}
                {isUploadingMedia && (
                  <div className="mt-3 p-4 rounded-2xl bg-amber-50 dark:bg-neutral-900 border border-amber-300 dark:border-amber-500/30 space-y-3 animate-pulse shadow-lg">
                    <div className="flex items-center justify-between text-xs font-bold text-[#78101F] dark:text-amber-400">
                      <div className="flex items-center gap-2">
                        <span className="h-4.5 w-4.5 rounded-full border-2 border-[#78101F] dark:border-amber-500 border-t-transparent animate-spin inline-block shrink-0" />
                        <span>
                          {lang === 'ar' 
                            ? `جاري الرفع والتحميل: ${uploadProgress}%` 
                            : `Uploading & hosting: ${uploadProgress}%`}
                        </span>
                      </div>
                      <span className="font-mono text-xs">{uploadProgress}%</span>
                    </div>
                    {/* Glowing Progress bar track */}
                    <div className="w-full h-2.5 bg-amber-200 dark:bg-neutral-950 rounded-full overflow-hidden border border-amber-300/30 dark:border-white/5">
                      <div 
                        className="h-full bg-gradient-to-r from-[#78101F] via-amber-600 to-amber-400 dark:from-amber-600 dark:via-amber-500 dark:to-amber-300 rounded-full transition-all duration-300 shadow-[0_0_8px_rgba(120,16,31,0.5)]"
                        style={{ width: `${uploadProgress || 5}%` }}
                      />
                    </div>
                    <p className="text-[10px] text-neutral-600 dark:text-neutral-400 leading-relaxed font-sans">
                      {mediaType === 'image' 
                        ? (lang === 'ar' 
                            ? '⚡ تم ضغط وتحسين الصورة تلقائياً بالكامل في المتصفح لتوفير الباقة والرفع الفوري!' 
                            : '⚡ Image was automatically compressed client-side to guarantee an instant, data-saving upload!')
                        : (lang === 'ar' 
                            ? '💡 رفع الفيديو قد يستغرق بعض الوقت بناءً على سرعة الإنترنت وحجم الملف.' 
                            : '💡 Video uploads might take longer depending on your connection and file size.')}
                    </p>
                  </div>
                )}
                
                {(uploadError || videoWarning) && (
                  <div className="mt-2 p-3.5 rounded-2xl bg-red-500/10 border border-red-500/30 flex items-start gap-2 text-xs text-red-500 dark:text-red-400 font-bold leading-relaxed animate-fade-in">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span role="alert">{uploadError || videoWarning}</span>
                  </div>
                )}
                
                {uploadedFileName && !isUploadingMedia && (
                  <div className="mt-2 p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2.5 text-emerald-600 dark:text-emerald-400 font-bold overflow-hidden">
                      <CheckCircle className="h-4 w-4 shrink-0" />
                      <span className="truncate">{lang === 'ar' ? `تم اختيار: ${uploadedFileName}` : `Selected: ${uploadedFileName}`}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setMediaUrl('');
                        setUploadedFileName(null);
                      }}
                      className="text-neutral-500 hover:text-rose-500 font-mono text-[11px] underline shrink-0 transition-colors cursor-pointer"
                    >
                      {lang === 'ar' ? 'إزالة' : 'Remove'}
                    </button>
                  </div>
                )}

              </div>

              
              <div className="mt-4 p-3 sm:p-4 rounded-xl bg-red-50/70 dark:bg-red-950/20 border border-red-200 dark:border-red-500/30">
                <div className="flex items-start gap-2">
                  <ShieldCheck className="h-5 w-5 text-red-500 mt-0.5 shrink-0" />
                  <div className="text-sm text-red-800 dark:text-red-300 leading-relaxed">
                    {lang === 'ar'
                      ? (mediaType === 'image' ? 'من فضلك، تجنب إضافة روابط خارجية أو محتوى مخالف داخل الصورة.' : 'من فضلك، تجنب إضافة روابط خارجية أو محتوى مخالف داخل الفيديو.')
                      : (mediaType === 'image' ? 'Please avoid external links or prohibited content in the image.' : 'Please avoid external links or prohibited content in the video.')}
                  </div>
                </div>
              </div>

              {/* Visual Media Preview */}
              {mediaUrl && (
                <div className="mt-3 relative rounded-2xl overflow-hidden border border-amber-300 dark:border-amber-500/30 bg-white dark:bg-neutral-900/90 p-2 shadow-xl">
                  <div className="text-[11px] font-mono text-[#78101F] dark:text-amber-400 mb-2 flex items-center justify-between px-1">
                    <span>{lang === 'ar' ? 'معاينة الصورة أو الفيديو' : 'Media preview'}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setMediaUrl('');
                        setUploadedFileName(null);
                      }}
                      className="text-neutral-400 hover:text-rose-400 text-xs transition-colors flex items-center gap-1 cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                      <span>{lang === 'ar' ? 'حذف' : 'Clear'}</span>
                    </button>
                  </div>
                  {mediaType === 'image' ? (
                    <img src={mediaUrl} alt="Ad Preview" className="w-full h-44 sm:h-56 object-contain rounded-xl bg-neutral-100 dark:bg-neutral-950 border border-amber-100 dark:border-white/5" />
                  ) : (
                    <div className="relative group/vidpreview">
                      <video src={getSafePlayableVideoUrl(mediaUrl)} controls className="w-full h-44 sm:h-56 object-contain rounded-xl bg-neutral-100 dark:bg-neutral-950 border border-amber-100 dark:border-white/5" />
                      <button
                        type="button"
                        onClick={() => setIsFullscreenVideoOpen(true)}
                        className="absolute top-2 right-2 z-10 flex h-8 px-2.5 items-center justify-center gap-1.5 rounded-full bg-neutral-950/80 text-white border border-neutral-800 hover:bg-[#78101F] dark:hover:bg-amber-500 hover:text-white dark:hover:text-neutral-950 transition-all shadow-lg backdrop-blur-md text-[10px] font-semibold"
                        title={lang === 'ar' ? 'معاينة بملء الشاشة' : 'View Full Screen'}
                      >
                        <Maximize2 className="h-3.5 w-3.5" />
                        <span>{lang === 'ar' ? 'معاينة بملء الشاشة' : 'Full Screen'}</span>
                      </button>
                    </div>
                  )}

                  {/* Fullscreen Video Modal for ultimate player experience */}
                  <FullscreenVideoModal
                    isOpen={isFullscreenVideoOpen}
                    onClose={() => setIsFullscreenVideoOpen(false)}
                    videoUrl={mediaUrl}
                    titleAr={titleAr || undefined}
                    titleEn={titleEn || undefined}
                  />
                </div>
              )}
            </div>
          </div>

          {shouldShowDanceStyles && <div className="space-y-4 border-t border-amber-200/60 dark:border-white/10 pt-6">
            <h4 className="text-lg font-extrabold leading-relaxed text-[#78101F] dark:text-amber-300">
              {lang === 'ar' ? 'أنماط الرقص (اختياري)' : 'Dance Styles (Optional)'}
            </h4>
            <div className="bg-white dark:bg-neutral-950/60 p-4 sm:p-5 rounded-2xl border border-neutral-200 dark:border-neutral-800/80 space-y-2 shadow-sm">
              <label className="block text-sm font-semibold leading-relaxed text-neutral-800 dark:text-neutral-200">
                {lang === 'ar' ? 'اختار نوع رقص أو أكتر لو مناسب لإعلانك.' : 'Choose any relevant dance styles.'}
              </label>
              <div className="flex flex-wrap gap-2 pt-1">
                {ALL_DANCE_STYLES.map(s => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => toggleStyle(s)}
                    className={`rounded-xl px-3.5 py-2 text-xs font-mono transition-all flex items-center gap-1.5 cursor-pointer ${
                      selectedStyles.includes(s)
                        ? 'bg-gradient-to-r from-[#5B0813] via-[#78101F] to-[#5B0813] text-amber-300 border border-[#78101F] font-extrabold shadow-md scale-105 dark:bg-amber-500 dark:text-neutral-950 dark:border-amber-400 dark:gold-glow'
                        : 'bg-amber-50/40 text-neutral-800 border border-neutral-200 hover:border-amber-400 hover:bg-amber-50/60 dark:bg-neutral-900 dark:text-neutral-200 dark:border-neutral-700/80 dark:hover:border-amber-400/50 dark:hover:text-white'
                    }`}
                  >
                    <Music className="h-3 w-3 shrink-0" />
                    <span>#{getStyleLabel(s, lang)}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>}

          {/* Date, Price, Contact & Location */}
          <div className="space-y-4 border-t border-amber-200/60 dark:border-white/10 pt-6">
            <h4 className="text-lg font-extrabold leading-relaxed text-[#78101F] dark:text-amber-300">
              {isFreeAd ? (lang === 'ar' ? '4. الموعد والمكان' : '4. Date & Venue') : (lang === 'ar' ? '5. الموعد والمكان والسعر' : '5. Date, location & price')}
            </h4>

            <div className="rounded-2xl border border-neutral-200 bg-white p-4 sm:p-5 dark:border-neutral-800 dark:bg-neutral-950/60 space-y-4">
              <div className="space-y-3">
                <div className="rounded-xl border border-amber-200/80 bg-amber-50/50 p-3.5 dark:border-neutral-700 dark:bg-neutral-900/70">
                  <h6 className="mb-3 text-sm font-bold text-neutral-900 dark:text-white">{lang === 'ar' ? 'بداية الفعالية' : 'Event starts'}</h6>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <DayMonthYearField lang={lang} value={eventDate} onChange={setEventDate} required
                      label={lang === 'ar' ? 'الموعد' : 'Date'} />
                    <EventStartTimeField lang={lang} value={eventStartTime} onChange={setEventStartTime} adCreation />
                  </div>
                </div>
                <div className="rounded-xl border border-neutral-200 bg-neutral-50/70 p-3.5 dark:border-neutral-700 dark:bg-neutral-900/40">
                  <h6 className="mb-3 text-sm font-bold text-neutral-900 dark:text-white">{lang === 'ar' ? 'نهاية الفعالية' : 'Event ends'}</h6>
                  <EventEndFields lang={lang} dayMonthYear required={!editingEvent} date={eventEndDate} time={eventEndTime}
                    onDateChange={setEventEndDate} onTimeChange={setEventEndTime} />
                </div>
              </div>
              <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">{lang === 'ar' ? 'اكتب التاريخ باليوم والشهر والسنة. اختار الساعة لو تعرفها؛ الوقت بتوقيت القاهرة.' : 'Enter the day, month and year. Add a time if you know it; times use Cairo time.'}</p>
            </div>
            <div className="grid grid-cols-1 gap-4">
              {!isFreeAd && (
              <div>
                <label className="block text-sm font-semibold leading-relaxed text-neutral-800 dark:text-neutral-200 mb-1.5 flex items-center gap-1.5">
                  <DollarSign className="h-3.5 w-3.5 text-[#78101F] dark:text-amber-400" />
                  <span>{lang === 'ar' ? 'السعر (اختياري)' : 'Price (optional)'}</span>
                </label>
                {contentLangMode === 'both' ? (
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block space-y-1">
                      <span className="text-xs font-semibold">{fieldLabel('ar', 'السعر', 'Price')}</span>
                      <input
                        type="text"
                        value={priceAr}
                        onChange={e => setPriceAr(e.target.value)}
                        placeholder={lang === 'ar' ? 'سيبه فاضي لو مفيش سعر' : 'Leave blank if no price'}
                        className="placeholder-neutral-400 dark:placeholder-neutral-600 w-full rounded-xl border border-neutral-200 bg-white text-neutral-900 focus:border-[#78101F] dark:border-neutral-800 dark:bg-neutral-950 dark:text-white dark:focus:border-amber-500 py-3 px-3 text-base sm:text-sm outline-none"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-xs font-semibold">{fieldLabel('en', 'السعر', 'Price')}</span>
                      <input
                        type="text"
                        value={priceEn}
                        onChange={e => setPriceEn(e.target.value)}
                        placeholder={lang === 'ar' ? 'سيبه فاضي لو مفيش سعر' : 'Leave blank if no price'}
                        className="placeholder-neutral-400 dark:placeholder-neutral-600 w-full rounded-xl border border-neutral-200 bg-white text-neutral-900 focus:border-[#78101F] dark:border-neutral-800 dark:bg-neutral-950 dark:text-white dark:focus:border-amber-500 py-3 px-3 text-base sm:text-sm outline-none"
                      />
                    </label>
                  </div>
                ) : contentLangMode === 'ar' ? (
                  <input
                    type="text"
                    value={priceAr}
                    onChange={e => setPriceAr(e.target.value)}
                    placeholder={lang === 'ar' ? 'سيبه فاضي لو مفيش سعر' : 'Leave blank if no price'}
                    className="placeholder-neutral-400 dark:placeholder-neutral-600 w-full rounded-xl border border-neutral-200 bg-white text-neutral-900 focus:border-[#78101F] dark:border-neutral-800 dark:bg-neutral-950 dark:text-white dark:focus:border-amber-500 py-3 px-4 text-base sm:text-sm outline-none"
                  />
                ) : (
                  <input
                    type="text"
                    value={priceEn}
                    onChange={e => setPriceEn(e.target.value)}
                    placeholder={lang === 'ar' ? 'سيبه فاضي لو مفيش سعر' : 'Leave blank if no price'}
                    className="placeholder-neutral-400 dark:placeholder-neutral-600 w-full rounded-xl border border-neutral-200 bg-white text-neutral-900 focus:border-[#78101F] dark:border-neutral-800 dark:bg-neutral-950 dark:text-white dark:focus:border-amber-500 py-3 px-4 text-base sm:text-sm outline-none"
                  />
                )}
              </div>
              )}
            </div>

            {/* Ad visibility explanation */}
            <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 dark:border-amber-500/25 dark:bg-amber-500/10">
              <Clock className="mt-0.5 h-5 w-5 shrink-0 text-[#78101F] dark:text-amber-400" />
              <div className="space-y-1 text-sm">
                <span className="block font-bold text-[#78101F] dark:text-amber-300">{lang === 'ar' ? 'الإعلان هيختفي إمتى؟' : 'When does the ad disappear?'}</span>
                <p className="leading-relaxed text-neutral-700 dark:text-neutral-300">
                  {lang === 'ar' ? 'الإعلان يفضل ظاهر لحد انتهاء الفعالية. ولو مدة الإعلان انتهت قبلها، هيختفي وقتها.' : 'The ad stays visible until the event ends. If its ad period ends sooner, it disappears then.'}
                </p>
              </div>
            </div>

            <div className={`grid grid-cols-1 ${contentLangMode === 'both' ? 'sm:grid-cols-2' : ''} gap-4 pt-2`}>
              {(contentLangMode === 'ar' || contentLangMode === 'both') && (
                <div>
                  <label className="block text-sm font-semibold leading-relaxed text-neutral-800 dark:text-neutral-200 mb-1.5 flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-[#78101F] dark:text-amber-400" />
                    <span>{fieldLabel('ar', 'اسم المكان', 'Venue name')}</span>
                  </label>
                  <input
                    type="text"
                    value={locationNameAr}
                    onChange={e => setLocationNameAr(e.target.value)}
                    placeholder={lang === 'ar' ? 'مثال: اسم المكان - الزمالك' : 'e.g. Venue name - Zamalek'}
                    className="w-full rounded-xl border border-neutral-200 bg-white text-neutral-900 focus:border-[#78101F] dark:border-neutral-800 dark:bg-neutral-950 dark:text-white dark:focus:border-amber-500 py-3 px-4 text-base sm:text-sm outline-none"
                  />
                </div>
              )}
              {(contentLangMode === 'en' || contentLangMode === 'both') && (
                <div>
                  <label className="block text-sm font-semibold leading-relaxed text-neutral-800 dark:text-neutral-200 mb-1.5 flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-[#78101F] dark:text-amber-400" />
                    <span>{fieldLabel('en', 'اسم المكان', 'Venue name')}</span>
                  </label>
                  <input
                    type="text"
                    value={locationNameEn}
                    onChange={e => setLocationNameEn(e.target.value)}
                    placeholder={lang === 'ar' ? 'مثال: Venue name - Zamalek' : 'e.g. Venue name - Zamalek'}
                    className="w-full rounded-xl border border-neutral-200 bg-white text-neutral-900 focus:border-[#78101F] dark:border-neutral-800 dark:bg-neutral-950 dark:text-white dark:focus:border-amber-500 py-3 px-4 text-base sm:text-sm outline-none"
                  />
                </div>
              )}
            </div>

            <div className={`grid grid-cols-1 ${contentLangMode === 'both' ? 'sm:grid-cols-2' : ''} gap-4 pt-2`}>
              {(contentLangMode === 'ar' || contentLangMode === 'both') && (
                <div>
                  <label className="block text-sm font-semibold leading-relaxed text-neutral-800 dark:text-neutral-200 mb-1.5 flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-[#78101F] dark:text-amber-400" />
                    <span>{fieldLabel('ar', 'العنوان', 'Address')}</span>
                  </label>
                  <input
                    type="text"
                    value={addressAr}
                    onChange={e => setAddressAr(e.target.value)}
                    placeholder={lang === 'ar' ? 'مثال: العين السخنة، البحر الأحمر' : 'e.g. Ain Sokhna, Red Sea'}
                    className="w-full rounded-xl border border-neutral-200 bg-white text-neutral-900 focus:border-[#78101F] dark:border-neutral-800 dark:bg-neutral-950 dark:text-white dark:focus:border-amber-500 py-3 px-4 text-base sm:text-sm outline-none"
                  />
                </div>
              )}
              {(contentLangMode === 'en' || contentLangMode === 'both') && (
                <div>
                  <label className="block text-sm font-semibold leading-relaxed text-neutral-800 dark:text-neutral-200 mb-1.5 flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-[#78101F] dark:text-amber-400" />
                    <span>{fieldLabel('en', 'العنوان', 'Address')}</span>
                  </label>
                  <input
                    type="text"
                    value={addressEn}
                    onChange={e => setAddressEn(e.target.value)}
                    placeholder={lang === 'ar' ? 'مثال: Ain Sokhna, Red Sea' : 'e.g. Ain Sokhna, Red Sea'}
                    className="w-full rounded-xl border border-neutral-200 bg-white text-neutral-900 focus:border-[#78101F] dark:border-neutral-800 dark:bg-neutral-950 dark:text-white dark:focus:border-amber-500 py-3 px-4 text-base sm:text-sm outline-none"
                  />
                </div>
              )}
            </div>

            <div className={`grid grid-cols-1 ${contentLangMode === 'both' ? 'sm:grid-cols-2' : ''} gap-4 pt-2`}>
              {(contentLangMode === 'ar' || contentLangMode === 'both') && (
                <div>
                  <label className="block text-sm font-semibold leading-relaxed text-[#78101F] dark:text-amber-300 mb-1.5 flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-[#78101F] dark:text-amber-400" />
                    <span>{fieldLabel('ar', 'المحافظة', 'Governorate')}</span>
                  </label>
                  <input
                    type="text"
                    value={governorateAr}
                    onChange={e => setGovernorateAr(e.target.value)}
                    placeholder="مثال: القاهرة"
                    className="w-full rounded-xl border border-neutral-200 bg-white text-neutral-900 focus:border-[#78101F] dark:border-neutral-800 dark:bg-neutral-950 dark:text-white dark:focus:border-amber-400 py-3 px-4 text-base sm:text-sm outline-none"
                  />
                </div>
              )}
              {(contentLangMode === 'en' || contentLangMode === 'both') && (
                <div>
                  <label className="block text-sm font-semibold leading-relaxed text-[#78101F] dark:text-amber-300 mb-1.5 flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-[#78101F] dark:text-amber-400" />
                    <span>{fieldLabel('en', 'المحافظة', 'Governorate')}</span>
                  </label>
                  <input
                    type="text"
                    value={governorateEn}
                    onChange={e => setGovernorateEn(e.target.value)}
                    placeholder="e.g. Cairo"
                    className="w-full rounded-xl border border-neutral-200 bg-white text-neutral-900 focus:border-[#78101F] dark:border-neutral-800 dark:bg-neutral-950 dark:text-white dark:focus:border-amber-400 py-3 px-4 text-base sm:text-sm outline-none"
                  />
                </div>
              )}
            </div>

            <div className={`grid grid-cols-1 ${contentLangMode === 'both' ? 'sm:grid-cols-2' : ''} gap-4 pt-2`}>
              {(contentLangMode === 'ar' || contentLangMode === 'both') && (
                <div>
                  <label className="block text-sm font-semibold leading-relaxed text-[#78101F] dark:text-amber-300 mb-1.5 flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-[#78101F] dark:text-amber-400" />
                    <span>{fieldLabel('ar', 'المنطقة / الحي', 'Area / district')}</span>
                  </label>
                  <input
                    type="text"
                    value={areaAr}
                    onChange={e => setAreaAr(e.target.value)}
                    placeholder="مثال: الزمالك"
                    className="w-full rounded-xl border border-neutral-200 bg-white text-neutral-900 focus:border-[#78101F] dark:border-neutral-800 dark:bg-neutral-950 dark:text-white dark:focus:border-amber-400 py-3 px-4 text-base sm:text-sm outline-none"
                  />
                </div>
              )}
              {(contentLangMode === 'en' || contentLangMode === 'both') && (
                <div>
                  <label className="block text-sm font-semibold leading-relaxed text-[#78101F] dark:text-amber-300 mb-1.5 flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-[#78101F] dark:text-amber-400" />
                    <span>{fieldLabel('en', 'المنطقة / الحي', 'Area / district')}</span>
                  </label>
                  <input
                    type="text"
                    value={areaEn}
                    onChange={e => setAreaEn(e.target.value)}
                    placeholder="e.g. Zamalek"
                    className="w-full rounded-xl border border-neutral-200 bg-white text-neutral-900 focus:border-[#78101F] dark:border-neutral-800 dark:bg-neutral-950 dark:text-white dark:focus:border-amber-400 py-3 px-4 text-base sm:text-sm outline-none"
                  />
                </div>
              )}
            </div>

            <div className="pt-2">
              <label className="block text-sm font-semibold leading-relaxed text-neutral-800 dark:text-neutral-200 mb-1.5 flex items-center gap-1.5">
                <Compass className="h-3.5 w-3.5 text-[#78101F] dark:text-amber-400 animate-pulse" />
                <span>{lang === 'ar' ? 'رابط Google Maps (اختياري)' : 'Google Maps link (optional)'}</span>
              </label>
              <input
                type="url"
                value={googleMapsUrl}
                onChange={e => setGoogleMapsUrl(e.target.value)}
                placeholder={lang === 'ar' ? 'الصق رابط المكان هنا' : 'Paste the location link'}
                className={`w-full rounded-xl border ${mapsUrlError ? 'border-red-500 bg-red-950/20 text-red-500' : 'border-neutral-200 bg-white text-neutral-900 focus:border-[#78101F] dark:border-neutral-800 dark:bg-neutral-950 dark:text-white dark:focus:border-amber-500'} py-3 px-4 text-base sm:text-sm outline-none transition-colors shadow-inner`}
              />
              {mapsUrlError && (
                <p className="mt-2 text-xs font-bold text-red-500 flex items-center gap-1">
                  <AlertCircle className="h-3.5 w-3.5" />
                  {lang === 'ar' ? 'هذا الرابط غير صحيح. يجب أن يكون رابطاً رسمياً من خرائط جوجل.' : 'Invalid link. Must be an official Google Maps link.'}
                </p>
              )}
              <p className="mt-1.5 text-[11px] text-neutral-600 dark:text-neutral-400 leading-relaxed font-sans">
                {lang === 'ar'
                  ? 'انسخ رابط المكان من خرائط جوجل عشان الناس توصل بسهولة.'
                  : 'Copy the place link from Google Maps so people can find you.'}
              </p>
            </div>

            <div className="pt-2 space-y-4">
              {!isFreeAd && <>
              <div>
                <label className="block text-sm font-semibold leading-relaxed text-neutral-800 dark:text-neutral-200 mb-1.5 flex items-center gap-1.5">
                  <UserCheck className="h-3.5 w-3.5 text-[#78101F] dark:text-amber-400" />
                  <span>{lang === 'ar' ? 'اسم المنظم أو النشاط' : 'Organizer or business name'}</span>
                </label>
                <input
                  type="text"
                  value={organizerName}
                  onChange={e => setOrganizerName(e.target.value)}
                  placeholder={lang === 'ar' ? 'اكتب الاسم هنا' : 'Enter the name'}
                  className="w-full rounded-xl border border-neutral-200 bg-white text-neutral-900 focus:border-[#78101F] dark:border-neutral-800 dark:bg-neutral-950 dark:text-white dark:focus:border-amber-500 py-3 px-4 text-base sm:text-sm outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-semibold leading-relaxed text-neutral-800 dark:text-neutral-200 mb-1.5 flex items-center gap-1.5">
                    <Phone className="h-3.5 w-3.5 text-[#78101F] dark:text-amber-400" />
                    <span>{lang === 'ar' ? 'رقم الهاتف للاستفسار' : 'Contact Phone'}</span>
                  </label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={e => setPhone(e.target.value)}
                    placeholder={lang === 'ar' ? 'مثال: 01012345678' : 'e.g. +20 101 234 5678'}
                    dir="ltr"
                    className="w-full rounded-xl border border-neutral-200 bg-white text-neutral-900 focus:border-[#78101F] dark:border-neutral-800 dark:bg-neutral-950 dark:text-white dark:focus:border-amber-500 py-3 px-4 text-base sm:text-sm outline-none text-left"
                  />
                </div>
                <div>
                  <label className="block text-sm font-semibold leading-relaxed text-neutral-800 dark:text-neutral-200 mb-1.5 flex items-center gap-1.5">
                    <Phone className="h-3.5 w-3.5 text-green-500 dark:text-green-400" />
                    <span>{lang === 'ar' ? 'رقم الواتساب للتواصل' : 'WhatsApp number'}</span>
                  </label>
                  <input
                    type="tel"
                    value={whatsapp}
                    onChange={e => setWhatsapp(e.target.value)}
                    placeholder={lang === 'ar' ? 'مثال: 01012345678' : 'e.g. +20 101 234 5678'}
                    dir="ltr"
                    className="w-full rounded-xl border border-neutral-200 bg-white text-neutral-900 focus:border-[#78101F] dark:border-neutral-800 dark:bg-neutral-950 dark:text-white dark:focus:border-amber-500 py-3 px-4 text-base sm:text-sm outline-none text-left"
                  />
                </div>
              </div>

              </>}
              {/* Views Count Privacy Setting - only for unlocked admin editing an existing ad */}
              {editingEvent && user?.isAdmin && isAdminUnlocked && (
              <div className="pt-2">
                <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/80 dark:bg-neutral-900/50 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <label className="text-xs sm:text-sm font-bold text-neutral-900 dark:text-white flex items-center gap-2">
                      <Eye className="h-4 w-4 text-blue-500 shrink-0" />
                      <span>{lang === 'ar' ? 'السماح لصاحب الإعلان برؤية عدد المشاهدات' : 'Allow advertiser to view the views count'}</span>
                    </label>
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400 leading-relaxed max-w-xl">
                      {lang === 'ar'
                        ? 'عند التفعيل يظهر العداد لصاحب الإعلان والإدارة فقط. لا يظهر للجمهور.'
                        : 'When enabled, only the advertiser and admin can see the views count. Never displayed publicly.'}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 self-start sm:self-center">
                    <button
                      type="button"
                      onClick={() => setShowViewsCount(true)}
                      className={`px-3.5 sm:px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                        showViewsCount
                          ? 'bg-blue-600 text-white shadow-md shadow-blue-600/20 font-extrabold'
                          : 'bg-white dark:bg-neutral-950 text-neutral-600 dark:text-neutral-400 border border-neutral-200 dark:border-neutral-800 hover:text-neutral-900 dark:hover:text-white'
                      }`}
                    >
                      <span className="w-2 h-2 rounded-full bg-blue-300 animate-pulse"></span>
                      <span>ON ({lang === 'ar' ? 'إظهار' : 'Show'})</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowViewsCount(false)}
                      className={`px-3.5 sm:px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                        !showViewsCount
                          ? 'bg-red-600 text-white shadow-md shadow-red-600/20 font-extrabold'
                          : 'bg-white dark:bg-neutral-950 text-neutral-600 dark:text-neutral-400 border border-neutral-200 dark:border-neutral-800 hover:text-neutral-900 dark:hover:text-white'
                      }`}
                    >
                      <span className="w-2 h-2 rounded-full bg-red-400"></span>
                      <span>OFF ({lang === 'ar' ? 'إخفاء' : 'Hide'})</span>
                    </button>
                  </div>
                </div>
              </div>
          )}
            </div>
          </div>

          {/* SECTION 6: Subscription Plan & Dynamic Calculation */}
          {!isFreeAd && (
            <div className="space-y-4 border-t border-amber-200/60 dark:border-white/10 pt-6">
            <h4 className="text-lg font-extrabold leading-relaxed text-[#78101F] dark:text-amber-300 flex items-center justify-between">
              <span>{lang === 'ar' ? '6. مدة الإعلان وتكلفته' : '6. Ad duration and cost'}</span>
              <span className="text-xs text-neutral-500 dark:text-neutral-400 font-sans font-normal">
                {lang === 'ar' ? 'أقل مدة اشتراك أسبوع (7 أيام)' : 'Min. 1 Week (7 Days)'}
              </span>
            </h4>

            <div className="rounded-3xl bg-white dark:bg-neutral-950/90 border border-neutral-200 dark:border-neutral-800 p-5 sm:p-6 space-y-5 shadow-sm">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <label className="block text-xs sm:text-sm font-bold text-neutral-900 dark:text-white mb-1">
                    {lang === 'ar' ? `اختر مدة اشتراك الإعلان (${adType === 'vip' ? 'VIP' : 'مميز'}) (بالأيام):` : `Select Ad Duration (${adType === 'vip' ? 'VIP' : 'Featured'}) (in Days):`}
                  </label>
                  <p className="text-xs text-neutral-600 dark:text-neutral-400">
                    {(lang === 'ar'
                          ? `الحد الأدنى 7 أيام بقيمة ${pricing.basePrice} ج.م، وكل يوم إضافي بزيادة ${pricing.extraDayRate} ج.م`
                          : `First 7 days for ${pricing.basePrice} EGP, each extra day is +${pricing.extraDayRate} EGP`)}
                  </p>
                </div>

                <div className="flex items-center gap-3 bg-amber-50/50 dark:bg-neutral-900 border border-amber-200 dark:border-neutral-700 p-1.5 rounded-2xl self-start sm:self-center shrink-0">
                  <button
                    type="button"
                    onClick={() => setSubscriptionDays(Math.max(7, subscriptionDays - 1))}
                    disabled={subscriptionDays <= 7}
                    className="h-10 w-10 rounded-xl bg-white dark:bg-neutral-800 hover:bg-amber-100 dark:hover:bg-neutral-700 text-neutral-900 dark:text-white flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed transition-colors border border-amber-200 dark:border-transparent cursor-pointer"
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                  <div className="px-4 text-center">
                    <span className="text-base sm:text-lg font-mono font-extrabold text-[#78101F] dark:text-amber-400">{subscriptionDays}</span>
                    <span className="text-xs text-neutral-500 dark:text-neutral-400 block font-mono">{lang === 'ar' ? 'أيام' : 'Days'}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSubscriptionDays(Math.min(maxAdDays, subscriptionDays + 1));
                    }}
                    disabled={subscriptionDays >= maxAdDays}
                    className="h-10 w-10 rounded-xl bg-gradient-to-r from-[#5B0813] via-[#78101F] to-[#5B0813] text-amber-300 hover:brightness-110 dark:bg-amber-500/20 dark:hover:bg-amber-500/30 dark:text-amber-300 dark:border dark:border-amber-500/30 flex items-center justify-center transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Pricing Breakdown Card */}
              <div className="rounded-2xl bg-amber-50/30 dark:bg-neutral-900/80 border border-amber-200/50 dark:border-white/5 p-4 space-y-2.5 text-xs sm:text-sm font-medium">
                <div className="flex justify-between items-center text-neutral-800 dark:text-neutral-300">
                  <span>{lang === 'ar' ? 'تكلفة الأسبوع الأساسي (7 أيام):' : 'Base 7-Day Fee:'}</span>
                  <span className="font-mono font-bold">{pricing.basePrice} {lang === 'ar' ? 'ج.م' : 'EGP'}</span>
                </div>

                {pricing.extraDays > 0 && (
                  <div className="flex justify-between items-center text-neutral-800 dark:text-neutral-300">
                    <span>{lang === 'ar' ? `تكلفة الأيام الإضافية (${pricing.extraDays} يوم × ${pricing.extraDayRate} ج.م):` : `Extra Days (${pricing.extraDays} days × ${pricing.extraDayRate} EGP):`}</span>
                    <span className="font-mono font-bold">+{pricing.extraPrice} {lang === 'ar' ? 'ج.م' : 'EGP'}</span>
                  </div>
                )}

                {pricing.videoSurcharge > 0 && (
                  <div className="flex justify-between items-center text-[#78101F] dark:text-amber-300 py-1 border-t border-amber-200/60 dark:border-white/5 font-semibold">
                    <span className="flex items-center gap-1.5">
                      <Video className="h-3.5 w-3.5" />
                      <span>{lang === 'ar' ? `إضافة إعلان فيديو (+${pricing.videoSurchargePercentage}% على القيمة):` : `Video Surcharge (+${pricing.videoSurchargePercentage}% of subtotal):`}</span>
                    </span>
                    <span className="font-mono font-bold">+{pricing.videoSurcharge} {lang === 'ar' ? 'ج.م' : 'EGP'}</span>
                  </div>
                )}

                <div className="flex justify-between items-center pt-2 border-t border-amber-200 dark:border-amber-500/20 text-base sm:text-lg font-extrabold text-[#78101F] dark:text-amber-400">
                  <span>{lang === 'ar' ? 'إجمالي تكلفة الإعلان:' : 'Total ad cost:'}</span>
                  <span className="font-mono bg-amber-500/10 border border-amber-500/30 text-[#78101F] dark:bg-amber-500/15 dark:border-amber-500/30 dark:text-amber-400 px-3 py-1 rounded-xl">
                    {pricing.total} {lang === 'ar' ? 'جنيه مصري (EGP)' : 'EGP'}
                  </span>
                </div>
              </div>
            </div>
          </div>

          )}

          {/* Ad Placement Number & Ad Identifier - Admin Only */}
          {editingEvent && user?.isAdmin && isAdminUnlocked && (
            <div className="space-y-6 border-t border-amber-200/60 dark:border-white/5 pt-6 animate-fadeIn">
              <div className="flex items-center gap-2">
                <Lock className="h-4 w-4 text-[#78101F] dark:text-amber-500" />
                <h4 className="text-sm font-black text-[#78101F] dark:text-amber-400 ">
                  {lang === 'ar' ? 'إعدادات الإدارة (خاصة بك فقط)' : 'Admin Settings (Private)'}
                </h4>
              </div>

              <div className="grid grid-cols-1 gap-4">
                {/* Ad Number Field */}
                <div className="rounded-2xl bg-white dark:bg-neutral-950 p-5 border border-neutral-200 dark:border-neutral-800/80 space-y-2">
                  <label className="block text-xs font-bold text-neutral-800 dark:text-neutral-300 mb-1">
                    {lang === 'ar' ? 'رقم الإعلان (المعرف)' : 'Ad Reference Number'}
                  </label>
                  <input
                    type="text"
                    value={adNumber}
                    onChange={e => setAdNumber(e.target.value)}
                    placeholder={lang === 'ar' ? 'مثال: DWM-2026-001' : 'e.g. DWM-2026-001'}
                    className="w-full rounded-xl border border-neutral-200 bg-amber-50/20 text-neutral-900 dark:border-neutral-800 dark:bg-neutral-900 py-3 px-4 text-xs sm:text-sm dark:text-white outline-none focus:border-[#78101F] dark:focus:border-amber-500 transition-colors shadow-inner font-mono"
                  />
                  <p className="text-[10px] text-neutral-500 leading-tight">
                    {lang === 'ar' ? '💡 رقم المعرف الخاص بالإعلان للمراجعة.' : '💡 Unique identifier for this ad.'}
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Publishing notice: compact summary only */}
          <div className="border-t border-amber-200/60 dark:border-white/10 pt-5">
            <div className="rounded-2xl border border-amber-200 dark:border-neutral-800 bg-amber-50/50 dark:bg-neutral-950/60 p-4 flex gap-3 text-xs sm:text-sm text-neutral-700 dark:text-neutral-300">
              <ShieldCheck className="h-5 w-5 shrink-0 text-[#78101F] dark:text-amber-400" />
              <div className="leading-relaxed">
                <p className="font-bold text-neutral-900 dark:text-white">
                  {lang === 'ar' ? 'سيتم مراجعة إعلانك ونشره فور الموافقة عليه.' : 'Your ad will be reviewed and published once approved.'}
                </p>
                <p className="mt-1 text-neutral-500 dark:text-neutral-400">
                  {lang === 'ar' ? 'لا تنشر روابط خارجية أو بيانات حساسة أو محتوى مخالف.' : 'Do not publish external links, sensitive data, or prohibited content.'}
                  {' '}
                  <button type="button" onClick={() => setShowTermsModal(true)} className="font-bold text-[#78101F] underline underline-offset-2 dark:text-amber-400">
                    {lang === 'ar' ? 'مراجعة الشروط والأحكام' : 'Review terms & conditions'}
                  </button>
                </p>
              </div>
            </div>
          </div>
          
          {hasUrlViolation && (
            <div className="mb-6 p-5 rounded-2xl bg-red-500/10 border-2 border-red-500/40 animate-pulse shadow-xl shadow-red-500/10">
              <div className="flex flex-col items-center justify-center text-center gap-3">
                <ShieldCheck className="h-10 w-10 text-red-500" />
                <h3 className="text-lg font-black text-red-500">
                  {lang === 'ar' ? '⚠️ تحذير أمني: يمنع منعاً باتاً إضافة روابط خارجية' : '⚠️ Security Warning: External Links Strictly Prohibited'}
                </h3>
                <p className="text-sm font-bold text-red-400 max-w-lg leading-relaxed">
                  {lang === 'ar' 
                    ? 'لقد اكتشف نظام الحماية وجود رابط خارجي في العنوان أو الوصف. لقد تم إيقاف وإغلاق كافة أزرار المعاينة والنشر فوراً.' 
                    : 'The security system has detected an external link in the title or description. All preview and publish buttons have been immediately disabled.'}
                </p>
                <p className="text-xs font-bold text-neutral-400 mt-2 bg-neutral-950 px-4 py-2 rounded-xl border border-red-500/20">
                  {lang === 'ar' 
                    ? 'تنبيه: تكرار هذه المخالفة سيؤدي إلى إرسال تقرير فوري إلى إدارة التطبيق لاتخاذ الإجراءات القانونية اللازمة وحظر حسابك نهائياً.' 
                    : 'Notice: Repeating this violation will result in an immediate report to the app administration for legal action and permanent account ban.'}
                </p>
              </div>
            </div>
          )}
          {/* Actions Button Section */}
          <div className="pt-6 pb-12 sm:pb-16 flex flex-col gap-4">
            <div className="flex flex-col sm:flex-row gap-4 justify-center">
              {editingEvent ? (
                <motion.button
                  whileHover={!isUploadingMedia && !hasUrlViolation ? { scale: 1.01 } : {}}
                  whileTap={!isUploadingMedia && !hasUrlViolation ? { scale: 0.98 } : {}}
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    if (isUploadingMedia || hasUrlViolation || mapsUrlError || !reportDateValidity(e.currentTarget.form)) return;
                    handleFinalPublish();
                  }}
                  disabled={isUploadingMedia || hasUrlViolation || mapsUrlError}
                  className={`w-full sm:w-auto min-w-0 sm:min-w-[280px] rounded-2xl py-3 px-8 text-sm font-extrabold transition-all flex items-center justify-center gap-3 border ${
                    hasUrlViolation
                      ? 'hidden pointer-events-none'
                      : 'bg-gradient-to-r from-[#5B0813] via-[#78101F] to-[#5B0813] text-amber-300 hover:brightness-110 shadow-2xl border-amber-400/40 cursor-pointer'
                  }`}
                >
                  <Sparkles className={`h-5 w-5 shrink-0 ${!isUploadingMedia ? 'fill-current animate-pulse-slow text-amber-300' : 'text-neutral-600'}`} />
                  <span>
                    {isUploadingMedia
                      ? (lang === 'ar' ? 'جاري الحفظ والرفع...' : 'Saving & Uploading...')
                      : (lang === 'ar' ? 'أعد النشر وحفظ التعديلات' : 'Re-publish and Save')}
                  </span>
                </motion.button>
              ) : (
                <motion.button
                  whileHover={!hasUrlViolation ? { scale: 1.01 } : {}}
                  whileTap={!hasUrlViolation ? { scale: 0.98 } : {}}
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    if (hasUrlViolation || mapsUrlError || !reportDateValidity(e.currentTarget.form) || !validateEndDate() || !validatedContent()) return;
                    setCreateTab('preview');
                    setPreviewAlert(null);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  disabled={hasUrlViolation || mapsUrlError}
                  className={`w-full sm:w-auto min-w-0 sm:min-w-[280px] rounded-2xl py-3 px-8 text-sm font-extrabold transition-all flex items-center justify-center gap-3 border ${
                    hasUrlViolation
                      ? 'hidden pointer-events-none'
                      : agreedToTerms
                      ? 'bg-gradient-to-r from-[#5B0813] via-[#78101F] to-[#5B0813] text-amber-300 hover:brightness-110 shadow-2xl border-amber-400/40 cursor-pointer'
                      : 'bg-neutral-800/80 text-neutral-500 border-neutral-700/60 cursor-not-allowed opacity-60'
                  }`}
                >
                  <Eye className={`h-5 w-5 shrink-0 ${'text-amber-300'}`} />
                  <span>
                    {lang === 'ar' ? 'معاينة الإعلان' : 'Preview ad'}
                  </span>
                </motion.button>
              )}
            </div>
            
          </div>
        </form>}
      </motion.div>
      )}
        </>
      ) : null}

      {/* Full Terms Modal */}
      <AnimatePresence>
        {showTermsModal && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 sm:p-6 bg-neutral-950/90 backdrop-blur-sm overflow-y-auto">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="relative w-full max-w-2xl bg-neutral-900 rounded-[2.5rem] border border-white/10 shadow-2xl flex flex-col max-h-[85vh]"
            >
              {/* Modal Header */}
              <div className="p-6 border-b border-white/5 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="h-12 w-12 rounded-2xl bg-amber-500/10 flex items-center justify-center border border-amber-500/20">
                    <ShieldCheck className="h-6 w-6 text-amber-500" />
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-white">
                      {lang === 'ar' ? 'شروط وأحكام النشر' : 'Publishing Terms'}
                    </h3>
                    <p className="text-xs text-neutral-400 font-mono">
                      {lang === 'ar' ? 'اتفاقية منصة Dance with me' : 'Dance with me Platform Agreement'}
                    </p>
                  </div>
                </div>
                <button 
                  onClick={() => setShowTermsModal(false)}
                  className="h-10 w-10 rounded-full bg-white/5 hover:bg-white/10 flex items-center justify-center text-white transition-colors"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Modal Content - Scrollable */}
              <div className="flex-1 overflow-y-auto p-6 sm:p-8 space-y-6 leading-relaxed text-sm text-neutral-300 custom-scrollbar">
                {lang === 'ar' ? (
                  <div className="space-y-5">
                    <div className="font-bold text-amber-400 text-base border-b border-white/5 pb-3">
                      اتفاقية الاستخدام والشروط والأحكام الخاصة بمنصة "Dance with me"
                    </div>
                    
                    <div>
                      <span className="font-bold text-white block mb-2 text-base">تمهيد:</span>
                      <p className="text-neutral-300">
                        تُعد منصة "Dance with me" وسيطاً تقنياً يهدف إلى تقديم خدمات الإعلانات في مجال الفنون. بدخولك إلى التطبيق واستخدام خدماتنا، فإنك توافق بشكل صريح على الالتزام الكامل بهذه الشروط والأحكام.
                      </p>
                    </div>

                    <div className="space-y-4">
                      <div className="p-4 rounded-2xl bg-neutral-950 border border-white/5">
                        <span className="font-bold text-amber-300 block mb-2">1. الامتثال القانوني والتشريعي:</span>
                        <p className="text-xs sm:text-sm">
                          يقر المستخدم بأن كافة الأنشطة والخدمات المنشورة عبر المنصة تتوافق كلياً مع القوانين والتشريعات السارية في جمهورية مصر العربية، بما في ذلك قوانين مكافحة جرائم تقنية المعلومات، وقوانين حماية البيانات، وحقوق الملكية الفكرية، كما يؤكد التزامه التام بالأعراف والآداب العامة المتبعة في المجتمع المصري.
                        </p>
                      </div>

                      <div className="p-4 rounded-2xl bg-neutral-950 border border-white/5">
                        <span className="font-bold text-amber-300 block mb-2">2. سياسة الإعلانات والرسوم:</span>
                        <ul className="list-disc list-inside space-y-2 text-xs sm:text-sm">
                          <li><strong className="text-white">رفض الإعلان:</strong> تلتزم المنصة بإعادة قيمة المبلغ المدفوع في حال رفضها لنشر الإعلان، وذلك دون الحاجة لإبداء أي أسباب تقتضيها سياسة المنصة للحفاظ على جودة المحتوى.</li>
                          <li><strong className="text-white">حذف الإعلان:</strong> لا يحق لصاحب الإعلان المطالبة بأي مبالغ مالية أو تعويضات في حال قام بحذف إعلانه طواعية قبل انتهاء المدة المتفق عليها.</li>
                          <li><strong className="text-white">تعديل الإعلان:</strong> لا يحق للمستخدم إجراء أي تعديلات على الإعلان بعد نشره إلا بعد الرجوع للمنصة والحصول على الموافقة الرسمية، ويُسمح بالتعديل لمرة واحدة فقط طوال فترة عرض الإعلان.</li>
                        </ul>
                      </div>

                      <div className="p-4 rounded-2xl bg-neutral-950 border border-white/5">
                        <span className="font-bold text-amber-300 block mb-2">3. الأمن السيبراني والأنشطة المحظورة:</span>
                        <p className="text-xs sm:text-sm">
                          في حال احتواء الإعلان على أي روابط مشبوهة، أو برمجيات خبيثة، أو محاولات اختراق (تهكير)، أو أي أنشطة تثير الشبهات في هذا السياق، يحق للمنصة حذف الإعلان فوراً دون أي تعويضات لصاحب الإعلان. كما يحق للمنصة في هذه الحالة حذف حساب المعلن نهائياً وحظره من استخدام المنصة.
                        </p>
                      </div>

                      <div className="p-4 rounded-2xl bg-neutral-950 border border-white/5">
                        <span className="font-bold text-amber-300 block mb-2">4. ملكية المحتوى والمسؤولية:</span>
                        <p className="text-xs sm:text-sm">
                          يقر المستخدم بأن كافة المواد (صور، فيديوهات، نصوص) المنشورة عبر حسابه هي ملكية خاصة له أو يمتلك تصريحاً قانونياً بنشرها. كما يتحمل المستخدم المسؤولية الكاملة عن صحة ودقة البيانات المدرجة.
                        </p>
                      </div>

                      <div className="p-4 rounded-2xl bg-neutral-950 border border-white/5">
                        <span className="font-bold text-amber-300 block mb-2">5. المحتوى المحظور:</span>
                        <p className="text-xs sm:text-sm">
                          يُحظر نشر أي محتوى يحرض على العنف أو الكراهية، أو أي محتوى منافٍ للآداب العامة، أو إعلانات لخدمات غير مرخصة، أو القيام بأي محاولات احتيال تقني أو مالي.
                        </p>
                      </div>

                      <div className="p-4 rounded-2xl bg-neutral-950 border border-white/5">
                        <span className="font-bold text-amber-300 block mb-2">6. حدود المسؤولية والقانون:</span>
                        <p className="text-xs sm:text-sm">
                          تعمل المنصة كطرف ثالث (وسيط تقني)، ولا تتحمل أي مسؤولية قانونية أو مالية عن الاتفاقات التي تتم بين المستخدمين بشكل مباشر. تخضع هذه الاتفاقية للقوانين المصرية وتختص المحاكم المصرية وحدها بالنظر في أي نزاع.
                        </p>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-5">
                    <div className="font-bold text-amber-400 text-base border-b border-white/5 pb-3">
                      Terms and Conditions of "Dance with me" Platform
                    </div>
                    
                    <div>
                      <span className="font-bold text-white block mb-2 text-base">Preamble:</span>
                      <p className="text-neutral-300">
                        The "Dance with me" platform acts as a technical intermediary aimed at providing advertising services in the arts sector. By entering the app and using our services, you agree to comply with these terms.
                      </p>
                    </div>

                    <div className="space-y-4">
                      <div className="p-4 rounded-2xl bg-neutral-950 border border-white/5">
                        <span className="font-bold text-amber-300 block mb-2">1. Legal Compliance:</span>
                        <p className="text-xs sm:text-sm">
                          User acknowledges that all activities comply with Egyptian laws, including cybercrime, data protection, and intellectual property laws, adhering to public morals.
                        </p>
                      </div>

                      <div className="p-4 rounded-2xl bg-neutral-950 border border-white/5">
                        <span className="font-bold text-amber-300 block mb-2">2. Ads and Fees:</span>
                        <ul className="list-disc list-inside space-y-2 text-xs sm:text-sm">
                          <li><strong>Rejection:</strong> Fees are refunded if an ad is rejected.</li>
                          <li><strong>Deletion:</strong> No refunds for voluntary deletion by the user.</li>
                          <li><strong>Modification:</strong> Allowed once with platform approval.</li>
                        </ul>
                      </div>

                      <div className="p-4 rounded-2xl bg-neutral-950 border border-white/5">
                        <span className="font-bold text-amber-300 block mb-2">3. Prohibited Content:</span>
                        <p className="text-xs sm:text-sm">
                          Violence, hatred, immoral content, unlicensed services, and fraud are strictly prohibited.
                        </p>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Modal Footer */}
              <div className="p-6 border-t border-white/5 bg-neutral-950/50 rounded-b-[2.5rem]">
                <button
                  onClick={() => setShowTermsModal(false)}
                  className="w-full py-3 rounded-2xl bg-amber-500 hover:bg-amber-400 text-neutral-950 font-bold shadow-xl gold-glow transition-all active:scale-[0.98]"
                >
                  {lang === 'ar' ? 'فهمت وأوافق على هذه الشروط' : 'I Understand & Agree to These Terms'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};
