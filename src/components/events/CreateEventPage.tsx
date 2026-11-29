import { EventStartTimeField } from './EventStartTimeField';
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
  Zap
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { DanceCategory, DanceStyle, ALL_DANCE_STYLES, getStyleLabel, AdSubmission, DanceEvent } from '../../types';
import { EventPaymentCheckout } from './EventPaymentCheckout';
import { convertCloudStorageUrl, isGoogleDriveUrl, getGoogleDrivePreviewUrl, getSafePlayableVideoUrl } from '../../lib/mediaUtils';
import { FullscreenVideoModal } from './FullscreenVideoModal';
import { EventCard } from './EventCard';
import { doc, getDoc } from 'firebase/firestore';
import { db, saveAdSubmissionToFirestore } from '../../lib/firebase';
import { validateMarketerCode } from '../../lib/marketerCodeApi';

// Helper to parse coordinates from any Google Maps URL structure
const parseCoordinates = (url: string): { lat: number; lng: number } => {
  const defaultCoords = { lat: 30.0444, lng: 31.2357 }; // Cairo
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
}

type AdCategory = Exclude<DanceCategory, 'all'>;

const AD_CATEGORIES: Array<{
  id: AdCategory;
  ar: string;
  en: string;
  subcategories: Array<{ id: string; ar: string; en: string; supportsDanceStyles?: boolean }>;
}> = [
  { id: 'party', ar: 'حفلة وسهرة', en: 'Party & Social', subcategories: [
    { id: 'latin-party', ar: 'حفلات لاتيني', en: 'Latin Parties', supportsDanceStyles: true },
    { id: 'oriental-western-party', ar: 'حفلات شرقي وغربي', en: 'Oriental & Western Parties' },
    { id: 'opera-party', ar: 'حفلات الأوبرا', en: 'Opera Events' },
    { id: 'theater-show', ar: 'مسرحيات وعروض', en: 'Theatre & Shows' },
    { id: 'other-party', ar: 'حفلات متنوعة', en: 'Other Parties' }
  ] },
  { id: 'course', ar: 'دورة وكورس', en: 'Course & Workshop', subcategories: [
    { id: 'latin-dance-course', ar: 'دورات رقص لاتيني', en: 'Latin Dance Courses' },
    { id: 'dance-workshop', ar: 'ورش رقص', en: 'Dance Workshops' },
    { id: 'private-training', ar: 'تدريب خاص', en: 'Private Training' },
    { id: 'other-course', ar: 'دورات متنوعة', en: 'Other Courses' }
  ] },
  { id: 'trip', ar: 'رحلة ومعسكر', en: 'Trip & Camp', subcategories: [
    { id: 'day-trip', ar: 'رحلة يوم واحد', en: 'Day Trip' },
    { id: 'dance-camp', ar: 'معسكر رقص', en: 'Dance Camp' },
    { id: 'travel-trip', ar: 'رحلة سفر', en: 'Travel Trip' }
  ] },
  { id: 'exhibition', ar: 'معارض ومؤتمرات', en: 'Exhibitions & Conferences', subcategories: [
    { id: 'exhibition', ar: 'معرض', en: 'Exhibition' },
    { id: 'conference', ar: 'مؤتمر', en: 'Conference' },
    { id: 'cultural-event', ar: 'فعالية ثقافية', en: 'Cultural Event' }
  ] },
  { id: 'services', ar: 'خدمات الفعاليات', en: 'Event Services', subcategories: [
    { id: 'venue-service', ar: 'أماكن واستوديوهات', en: 'Venues & Studios' },
    { id: 'media-service', ar: 'تصوير وإعلام', en: 'Media & Photography' },
    { id: 'performer-service', ar: 'فنانين ودي جي', en: 'Performers & DJs' },
    { id: 'other-service', ar: 'خدمات أخرى', en: 'Other Services' }
  ] },
  { id: 'jobs', ar: 'وظائف وفرص عمل', en: 'Jobs & Opportunities', subcategories: [
    { id: 'dance-job', ar: 'راقصين ومدربين', en: 'Dancers & Instructors' },
    { id: 'event-staff-job', ar: 'طاقم تنظيم فعاليات', en: 'Event Staff' },
    { id: 'media-job', ar: 'إعلام وتصوير', en: 'Media & Photography' },
    { id: 'other-job', ar: 'فرص أخرى', en: 'Other Opportunities' }
  ] }
];

const CREATE_AD_DRAFT_KEY = 'cityeve:create-ad-draft:v1';

type CreateAdDraft = Record<string, any>;

const hasCreateAdDraftContent = (draft: CreateAdDraft | null): boolean => {
  if (!draft || typeof draft !== 'object') return false;
  const contentKeys = [
    'titleAr', 'titleEn', 'descAr', 'descEn', 'category', 'subcategory',
    'mediaUrl', 'priceAr', 'priceEn', 'eventDate', 'eventStartTime', 'phone', 'whatsapp',
    'organizerName', 'locationNameAr', 'locationNameEn', 'addressAr',
    'addressEn', 'governorateAr', 'governorateEn', 'areaAr', 'areaEn',
    'googleMapsUrl', 'searchKeywordsText', 'marketerCodeInput',
  ];
  return contentKeys.some(key => {
    const value = draft[key];
    if (Array.isArray(value)) return value.length > 0;
    return typeof value === 'string' ? value.trim().length > 0 : Boolean(value);
  }) || (Array.isArray(draft.selectedStyles) && draft.selectedStyles.length > 0);
};

const readCreateAdDraft = (): CreateAdDraft | null => {
  try {
    const raw = localStorage.getItem(CREATE_AD_DRAFT_KEY);
    const draft = raw ? JSON.parse(raw) : null;
    if (!hasCreateAdDraftContent(draft)) {
      localStorage.removeItem(CREATE_AD_DRAFT_KEY);
      return null;
    }
    return draft;
  } catch (e) {
    return null;
  }
};

export const CreateEventPage: React.FC<CreateEventPageProps> = ({ onComplete, onCancel, initialAdType = null }) => {
  const { lang, user, addNewEvent, updateEvent, editingEvent, setEditingEvent, isAdminUnlocked, pricingConfig, loadPricingConfig } = useApp();
  const [savedDraft] = useState<CreateAdDraft | null>(() => editingEvent ? null : readCreateAdDraft());
  const hasRestoredDraft = Boolean(savedDraft);


  const [adType, setAdType] = useState<'vip' | 'standard' | 'free' | null>(savedDraft?.adType || initialAdType || (editingEvent ? ((editingEvent.adType as any) || 'vip') : null));
  const isFreeAd = adType === 'free';
  const isSingleLanguageFreeAd = isFreeAd && !editingEvent;
  const isFreeAdRef = useRef(isFreeAd);
  isFreeAdRef.current = isFreeAd;
  const [isEditingAdType, setIsEditingAdType] = useState(false);
  const [contentLangMode, setContentLangMode] = useState<'both' | 'ar' | 'en' | null>(() => {
    const freeAdSelected = savedDraft?.adType === 'free' || initialAdType === 'free';
    const savedMode = savedDraft?.contentLangMode || (editingEvent ? 'both' : null);
    return freeAdSelected && !editingEvent && savedMode === 'both' ? 'ar' : savedMode;
  });
  const [isEditingLangMode, setIsEditingLangMode] = useState(false);
  const [isLoadingPricing, setIsLoadingPricing] = useState(false);
  const [step, setStep] = useState<'form' | 'payment'>(savedDraft?.step === 'payment' ? 'payment' : 'form');
  const [titleAr, setTitleAr] = useState(savedDraft?.titleAr ?? (editingEvent ? editingEvent.titleAr : ''));
  const [titleEn, setTitleEn] = useState(savedDraft?.titleEn ?? (editingEvent ? editingEvent.titleEn : ''));
  const [descAr, setDescAr] = useState(savedDraft?.descAr ?? (editingEvent ? editingEvent.descriptionAr : ''));
  const [descEn, setDescEn] = useState(savedDraft?.descEn ?? (editingEvent ? editingEvent.descriptionEn : ''));
  const [isTranslating, setIsTranslating] = useState<string | null>(null);

  const handleTranslate = async (text: string, targetLang: 'ar' | 'en', setter: (val: string) => void, fieldName: string) => {
    if (!text.trim()) return;
    setIsTranslating(fieldName);
    try {
      const res = await fetch('/api/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, targetLang })
      });
      const data = await res.json();
      if (!res.ok || !data.translatedText) {
        throw new Error(data.detail || data.error || 'TRANSLATION_FAILED');
      }
      setter(data.translatedText);
    } catch (error) {
      console.error('Translation error:', error);
      const reason = error instanceof Error ? error.message : 'TRANSLATION_FAILED';
      alert(lang === 'ar'
        ? 'تعذر تنفيذ الترجمة الآن (' + reason + '). تأكد من إعداد خدمة Gemini ثم حاول مرة أخرى.'
        : 'Translation is unavailable (' + reason + '). Please check the Gemini service and try again.');
    } finally {
      setIsTranslating(null);
    }
  };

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
    savedDraft?.organizerName ?? (editingEvent && editingEvent.contact?.organizerName 
      ? editingEvent.contact.organizerName 
      : (user?.name || ''))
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
  const [showViewsCount, setShowViewsCount] = useState<boolean>(savedDraft?.showViewsCount ?? (editingEvent ? editingEvent.showViewsCount !== false : true));
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [isUploadingMedia, setIsUploadingMedia] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isFullscreenVideoOpen, setIsFullscreenVideoOpen] = useState(false);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  
  const [createTab, setCreateTab] = useState<'form' | 'preview'>(savedDraft?.createTab === 'preview' ? 'preview' : 'form');
  const [previewLang, setPreviewLang] = useState<'ar' | 'en'>(() => isSingleLanguageFreeAd ? (contentLangMode === 'en' ? 'en' : 'ar') : (savedDraft?.previewLang === 'en' ? 'en' : 'ar'));
  const [previewAlert, setPreviewAlert] = useState<string | null>(null);
  const [classificationError, setClassificationError] = useState<string | null>(null);
  useEffect(() => {
    if (!isSingleLanguageFreeAd) return;
    if (!contentLangMode || contentLangMode === 'both') {
      setContentLangMode('ar');
      setPreviewLang('ar');
      setIsEditingLangMode(false);
    } else if (previewLang !== contentLangMode) {
      setPreviewLang(contentLangMode);
    }
  }, [isSingleLanguageFreeAd, contentLangMode, previewLang]);

  const adTitleAr = isSingleLanguageFreeAd && contentLangMode !== 'ar' ? '' : titleAr;
  const adTitleEn = isSingleLanguageFreeAd && contentLangMode !== 'en' ? '' : titleEn;
  const adDescriptionAr = isSingleLanguageFreeAd && contentLangMode !== 'ar' ? '' : descAr;
  const adDescriptionEn = isSingleLanguageFreeAd && contentLangMode !== 'en' ? '' : descEn;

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
      setMarketerCodeInput('');
      setVerifiedMarketer(null);
      setMarketerCodeStatus('idle');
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

  const selectCategory = (nextCategory: AdCategory) => {
    setCategory(nextCategory);
    setSubcategory(undefined);
    setSelectedStyles([]);
    setClassificationError(null);
  };

  const selectSubcategory = (nextSubcategory: string) => {
    const next = selectedCategory?.subcategories.find(item => item.id === nextSubcategory);
    setSubcategory(nextSubcategory);
    if (!next?.supportsDanceStyles) setSelectedStyles([]);
    setClassificationError(null);
  };

  const returnToMainCategories = () => {
    setCategory(undefined);
    setSubcategory(undefined);
    setSelectedStyles([]);
    setClassificationError(null);
  };

  const validateClassification = () => {
    if (isFreeAd && (mediaType !== 'image' || !mediaUrl || mediaUrl.startsWith('blob:') || isUploadingMedia)) {
      alert(lang === 'ar' ? 'حمّل صورة واحدة وانتظر اكتمال رفعها قبل المتابعة.' : 'Upload one image and wait for the upload to finish before continuing.');
      return false;
    }

    if (!category) {
      setClassificationError(lang === 'ar' ? 'اختر القسم الرئيسي أولًا.' : 'Please select a main category first.');
      return false;
    }
    if (!subcategory) {
      setClassificationError(lang === 'ar' ? 'اختر التصنيف الفرعي قبل المتابعة.' : 'Please select a subcategory before continuing.');
      return false;
    }
    return true;
  };

  React.useEffect(() => {
    if (initialAdType) {
      setAdType(initialAdType);
      if (initialAdType === 'free') {
        setSubscriptionDays(7);
      }
      loadPricingConfig();
    }
  }, [initialAdType]);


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
  const cloudinaryCloudName = (import.meta as any).env.VITE_CLOUDINARY_CLOUD_NAME;
  const cloudinaryUploadPreset = (import.meta as any).env.VITE_CLOUDINARY_UPLOAD_PRESET;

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
    try {
      localStorage.removeItem(CREATE_AD_DRAFT_KEY);
    } catch (e) {}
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

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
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

      const processUpload = async (fileToUpload: File, type: 'video' | 'image') => {
        setUploadedFileName(fileToUpload.name);
        setMediaType(type);
        setMediaUrl(URL.createObjectURL(fileToUpload)); // temporary preview
        try {
          const finalUrl = await performUpload(fileToUpload);
          // The plan may change while an upload is in progress.
          if (isFreeAdRef.current && type === 'video') return;
          
          // If editing an event and there's an old media URL on Cloudinary, delete it
          if (editingEvent && editingEvent.mediaUrl && editingEvent.mediaUrl.includes('cloudinary.com') && editingEvent.mediaUrl !== finalUrl) {
             try {
               await fetch('/api/delete-media', {
                 method: 'POST',
                 headers: { 'Content-Type': 'application/json' },
                 body: JSON.stringify({ url: editingEvent.mediaUrl, resourceType: editingEvent.mediaType })
               });
             } catch (err) {
               console.error('Failed to delete old media:', err);
             }
          }
          
          setMediaUrl(finalUrl);
          setPendingFile(null);
        } catch (err: any) {
          alert(lang === 'ar' ? `❌ فشل رفع الوسائط: ${err.message}` : `❌ Media upload failed: ${err.message}`);
          setMediaUrl(editingEvent ? editingEvent.mediaUrl : '');
          setPendingFile(null);
        }
      };

      if (file.type.startsWith('video/')) {
        const video = document.createElement('video');
        video.preload = 'metadata';
        video.onloadedmetadata = () => {
          window.URL.revokeObjectURL(video.src);
          if (video.duration > 120) {
            alert(lang === 'ar' 
              ? '❌ عذراً، لا يمكن رفع فيديو أطول من دقيقتين. يرجى اختيار فيديو أقصر.' 
              : '❌ Sorry, videos longer than 2 minutes are not allowed. Please choose a shorter video.');
            e.target.value = '';
            return;
          }
          processUpload(file, 'video');
        };
        video.onerror = () => {
          window.URL.revokeObjectURL(video.src);
          alert(lang === 'ar' ? '❌ فشل تحميل بيانات الفيديو' : '❌ Failed to load video metadata');
        };
        video.src = URL.createObjectURL(file);
      } else {
        processUpload(file, 'image');
      }
    }
  };

  const performUpload = async (file: File): Promise<string> => {
    setIsUploadingMedia(true);
    setUploadProgress(0);
    setUploadError(null);
    
    try {
      if (!cloudinaryCloudName || !cloudinaryUploadPreset) {
        throw new Error('Cloudinary configuration missing (VITE_CLOUDINARY_CLOUD_NAME or VITE_CLOUDINARY_UPLOAD_PRESET). Please use the manual URL input below.');
      }
      
      let fileToUpload = file;
      if (file.type.startsWith('image/')) {
        try {
          fileToUpload = await compressImage(file);
        } catch (compressErr) {}
      }

      const formData = new FormData();
      formData.append('file', fileToUpload);
      formData.append('upload_preset', cloudinaryUploadPreset);
      const resourceType = file.type.startsWith('video/') ? 'video' : 'image';
      
      return await new Promise<string>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', `https://api.cloudinary.com/v1_1/${cloudinaryCloudName}/${resourceType}/upload`, true);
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
  const [marketerCodeInput, setMarketerCodeInput] = useState(savedDraft?.marketerCodeInput ?? '');
  const [verifiedMarketer, setVerifiedMarketer] = useState<{ code: string; marketerId: string } | null>(null);
  const [marketerCodeStatus, setMarketerCodeStatus] = useState<'idle' | 'checking' | 'valid' | 'invalid'>('idle');

  useEffect(() => {
    if (editingEvent) return;
    const draft = {
      adType, contentLangMode, step, titleAr, titleEn, descAr, descEn, category, subcategory,
      mediaType, mediaUrl, priceAr, priceEn, eventDate, eventStartTime, phone, whatsapp, organizerName,
      locationNameAr, locationNameEn, addressAr, addressEn, governorateAr, governorateEn,
      areaAr, areaEn, googleMapsUrl, selectedStyles, searchKeywordsText, position, adNumber,
      showViewsCount, createTab, previewLang, subscriptionDays, agreedToTerms, paymentMethod,
      marketerCodeInput
    };
    const hasContent = hasCreateAdDraftContent(draft);
    try {
      if (hasContent) localStorage.setItem(CREATE_AD_DRAFT_KEY, JSON.stringify(draft));
      else localStorage.removeItem(CREATE_AD_DRAFT_KEY);
    } catch (e) {}
  }, [editingEvent, adType, contentLangMode, step, titleAr, titleEn, descAr, descEn, category,
    subcategory, mediaType, mediaUrl, priceAr, priceEn, eventDate, eventStartTime, phone, whatsapp, organizerName,
    locationNameAr, locationNameEn, addressAr, addressEn, governorateAr, governorateEn, areaAr,
    areaEn, googleMapsUrl, selectedStyles, searchKeywordsText, position, adNumber, showViewsCount,
    createTab, previewLang, subscriptionDays, agreedToTerms, paymentMethod, marketerCodeInput]);

  // Calculate Subscription Pricing
  const getPriceBreakdown = () => {
    const defaultPricing = { basePrice: 100, extraDayPrice: 20, videoSurchargePercentage: 20 };
    let config = pricingConfig?.[adType as keyof typeof pricingConfig];
    if (!config) {
      if (adType === 'free') {
        config = { basePrice: 0, extraDayPrice: 0, videoSurchargePercentage: 0 };
      } else {
        config = pricingConfig?.vip || defaultPricing;
      }
    }
    const days = Math.max(7, subscriptionDays || 7);
    const basePrice = config?.basePrice !== undefined ? Number(config.basePrice) : (adType === 'free' ? 0 : 100);
    const extraDayRate = config?.extraDayPrice !== undefined ? Number(config.extraDayPrice) : (adType === 'free' ? 0 : 20);
    const videoSurchargePercentage = config?.videoSurchargePercentage !== undefined ? Number(config.videoSurchargePercentage) : (adType === 'free' ? 0 : 20);
    const extraDays = days - 7;
    const extraPrice = extraDays * extraDayRate;
    const subtotal = basePrice + extraPrice;
    const videoSurcharge = mediaType === 'video' ? Math.round(subtotal * (videoSurchargePercentage / 100)) : 0;
    const total = subtotal + videoSurcharge;
    return {
      days,
      basePrice,
      extraDayRate,
      videoSurchargePercentage,
      extraDays,
      extraPrice,
      subtotal,
      videoSurcharge,
      total
    };
  };

  const pricing = getPriceBreakdown();

  const handleProceedToPayment = async (e?: React.FormEvent | React.MouseEvent) => {
    if (e && e.preventDefault) e.preventDefault();
    if (hasUrlViolation || mapsUrlError || !validateClassification()) return;

    const optionalCode = marketerCodeInput.trim().toUpperCase();
    if (optionalCode && verifiedMarketer?.code !== optionalCode) {
      setMarketerCodeStatus('checking');
      try {
        const result = await validateMarketerCode(optionalCode);
        setVerifiedMarketer({ code: result.code, marketerId: result.marketerId });
        setMarketerCodeStatus('valid');
      } catch {
        setVerifiedMarketer(null);
        setMarketerCodeStatus('invalid');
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
    if (checkLinksAndWarn() || !validateClassification()) return;
    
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

  let generatedMediaUrl = mediaUrl;
  let generatedThumbnailUrl = mediaType === 'video' ? 
    (generatedMediaUrl.includes('cloudinary.com') ? generatedMediaUrl.replace(/\.[^.]+$/, '.jpg') : '')
    : generatedMediaUrl;

  const handleFinalPublish = async () => {
    if (isFreeAd && !validateClassification()) return;
    setIsUploadingMedia(true);
    let finalMediaUrl = mediaUrl;
    
    if (finalMediaUrl.startsWith('blob:')) finalMediaUrl = '';

    // Generate a proper thumbnailUrl for videos
    let finalThumbnailUrl = finalMediaUrl;
    if (mediaType === 'video' && finalMediaUrl.includes('cloudinary.com')) {
      finalThumbnailUrl = finalMediaUrl.replace(/\.[^.]+$/, '.jpg');
    } else if (mediaType === 'video') {
      finalThumbnailUrl = '';
    }

    if (editingEvent) {
      const updatedEv: DanceEvent = {
        ...editingEvent,
        titleAr: titleAr || editingEvent.titleAr,
        titleEn: titleEn || editingEvent.titleEn,
        descriptionAr: descAr || editingEvent.descriptionAr,
        descriptionEn: descEn || editingEvent.descriptionEn,
        category: category as AdCategory,
        subcategory,
        styles: selectedStyles,

        searchKeywords: normalizedSearchKeywords,
        mediaType,
        mediaUrl: finalMediaUrl,
        thumbnailUrl: finalThumbnailUrl,
        eventDate: new Date(eventDate).toISOString(),
        eventStartTime,
        priceAr,
        priceEn,
        location: {
          ...editingEvent.location,
          nameAr: locationNameAr,
          nameEn: locationNameEn,
          addressAr: addressAr || 'القاهرة، مصر',
          addressEn: addressEn || 'Cairo, Egypt',
          googleMapsUrl: googleMapsUrl || 'https://maps.google.com/?q=30.0444,31.2357',
          lat: parseCoordinates(googleMapsUrl).lat,
          lng: parseCoordinates(googleMapsUrl).lng,
          governorateAr: governorateAr || 'القاهرة',
          governorateEn: governorateEn || 'Cairo',
          areaAr: areaAr || 'الزمالك',
          areaEn: areaEn || 'Zamalek'
        },
        contact: {
          ...editingEvent.contact,
          organizerName: organizerName.trim() || editingEvent.contact?.organizerName || user?.name || 'إدارة DWM للرقص',
          phone,
          whatsapp,
        },
        position: position !== undefined ? (Number(position) || 0) : (editingEvent.position || 0),
        adNumber: adNumber || editingEvent.adNumber,
        showViewsCount
      };

      updateEvent(updatedEv);

      // Also update the original submission in `ad_submissions` if it exists!
      try {
        const subId = editingEvent.id.startsWith('ad_') || editingEvent.id.startsWith('sub_') ? editingEvent.id : null;
        if (subId) {
          const adDocRef = doc(db, 'ad_submissions', subId);
          const adDocSnap = await getDoc(adDocRef);
          if (adDocSnap.exists()) {
            const subData = adDocSnap.data() as AdSubmission;
            const updatedSub: AdSubmission = {
              ...subData,
              titleAr: updatedEv.titleAr,
              titleEn: updatedEv.titleEn,
              mediaUrl: updatedEv.mediaUrl,
              eventData: updatedEv
            };
            await saveAdSubmissionToFirestore(updatedSub);
          }
        }
      } catch (subErr) {
        console.warn('Could not update matching ad submission in Firestore:', subErr);
      }

      setEditingEvent(null);
    } else {
      // Admins publish directly; guests and regular users create a pending submission for admin review.
      if (user?.isAdmin || isAdminUnlocked) {
        const createdEvent = addNewEvent({
          seoIndexable: true,
          titleAr: adTitleAr,
          titleEn: adTitleEn,
          descriptionAr: adDescriptionAr,
          descriptionEn: adDescriptionEn,
          category: category as AdCategory,
          subcategory,
          styles: selectedStyles,

          searchKeywords: normalizedSearchKeywords,
          mediaType,
          mediaUrl: finalMediaUrl,
          thumbnailUrl: finalThumbnailUrl,
          eventDate: new Date(eventDate).toISOString(),
          eventStartTime,
          priceAr,
          priceEn,
          location: {
            nameAr: locationNameAr,
            nameEn: locationNameEn,
            addressAr: addressAr || 'القاهرة، مصر',
            addressEn: addressEn || 'Cairo, Egypt',
            googleMapsUrl: googleMapsUrl || 'https://maps.google.com/?q=30.0444,31.2357',
            lat: parseCoordinates(googleMapsUrl).lat,
            lng: parseCoordinates(googleMapsUrl).lng,
            governorateAr: governorateAr || 'القاهرة',
            governorateEn: governorateEn || 'Cairo',
            areaAr: areaAr || 'الزمالك',
            areaEn: areaEn || 'Zamalek'
          },
          contact: {
            phone,
            whatsapp,
            organizerName: organizerName.trim() || user?.name || 'إدارة DWM للرقص'
          },
          isFeatured: false,
          isWeeklyPromo: false,
          position: position !== undefined ? (Number(position) || 0) : 0,
          adNumber: adNumber || `ADM-${Date.now()}`,
          adType,
          showViewsCount,
          createdByAdmin: user?.isAdmin || false,
          creatorId: user?.id,
          creatorName: user?.name
        });
      } else {
        const submissionId = `guest-submission-${Date.now()}`;
        const submittedEventData: Partial<DanceEvent> = {
          titleAr: adTitleAr || (isSingleLanguageFreeAd ? '' : 'إعلان تجريبي جديد'),
          titleEn: adTitleEn || (isSingleLanguageFreeAd ? '' : 'New Event Announcement'),
          descriptionAr: adDescriptionAr || '',
          descriptionEn: adDescriptionEn || '',
          category: category as AdCategory,
          subcategory,
          styles: selectedStyles,

          searchKeywords: normalizedSearchKeywords,
          mediaType,
          mediaUrl: finalMediaUrl,
          thumbnailUrl: finalThumbnailUrl,
          eventDate: new Date(eventDate).toISOString(),
          eventStartTime,
          priceAr,
          priceEn,
          location: {
            nameAr: locationNameAr,
            nameEn: locationNameEn,
            addressAr: addressAr || governorateAr || 'القاهرة، مصر',
            addressEn: addressEn || governorateEn || 'Cairo, Egypt',
            googleMapsUrl,
            lat: parseCoordinates(googleMapsUrl).lat,
            lng: parseCoordinates(googleMapsUrl).lng,
            governorateAr: governorateAr || 'القاهرة',
            governorateEn: governorateEn || 'Cairo',
            areaAr: areaAr || 'الزمالك',
            areaEn: areaEn || 'Zamalek'
          },
          contact: {
            phone,
            whatsapp,
            organizerName: organizerName.trim() || 'معلن جديد'
          },
          adType: adType || 'standard',
          showViewsCount,
          creatorId: user?.id,
          creatorName: user?.name
        };

        const pendingSubmission: AdSubmission = {
          id: submissionId,
          createdSource: 'guest_submission',
          invoiceNumber: `GUEST-${Date.now()}`,
          advertiserId: user?.id,
          advertiserName: organizerName.trim() || 'معلن زائر',
          phone: phone || whatsapp || '',
          titleAr: submittedEventData.titleAr || '',
          titleEn: submittedEventData.titleEn || '',
          category: submittedEventData.category as AdSubmission['category'],
          subcategory: submittedEventData.subcategory,
          styles: submittedEventData.styles || [],
          mediaType,
          mediaUrl: finalMediaUrl,
          pricing: {
            days: subscriptionDays,
            subtotal: pricing.subtotal,
            videoSurcharge: pricing.videoSurcharge,
            total: pricing.total
          },
          adType: adType || 'standard',
          marketerCode: verifiedMarketer?.code,
          marketerId: verifiedMarketer?.marketerId,
          attributionSource: verifiedMarketer ? 'code' : undefined,
          contentLangMode: contentLangMode || (isSingleLanguageFreeAd ? 'ar' : 'both'),
          status: 'pending',
          userRead: false,
          submittedAt: new Date().toISOString(),
          eventData: submittedEventData
        };

        await saveAdSubmissionToFirestore(pendingSubmission);
      }
    }

    setIsUploadingMedia(false);
    try {
      localStorage.removeItem(CREATE_AD_DRAFT_KEY);
    } catch (e) {}
    onComplete();
  };

  const toggleStyle = (style: DanceStyle) => {
    if (selectedStyles.includes(style)) {
      setSelectedStyles(selectedStyles.filter(s => s !== style));
    } else {
      setSelectedStyles([...selectedStyles, style]);
    }
  };

  // Format expiration string
  const formatExpirationNotice = () => {
    try {
      const dateObj = new Date(eventDate);
      const dayNameAr = dateObj.toLocaleDateString('ar-EG', { weekday: 'long' });
      const dateStr = dateObj.toLocaleDateString('ar-EG', { day: 'numeric', month: 'long', year: 'numeric' });
      const dayNameEn = dateObj.toLocaleDateString('en-US', { weekday: 'long' });
      const dateStrEn = dateObj.toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric' });

      return lang === 'ar'
        ? `${dayNameAr} ${dateStr} الساعة 11:00 مساءً بتوقيت مصر`
        : `${dayNameEn}, ${dateStrEn} at 11:00 PM Egypt Time`;
    } catch {
      return eventDate;
    }
  };

  if (step === 'payment') {
    return (
      <EventPaymentCheckout
        lang={lang}
        user={user}
        pricing={pricing}
        titleAr={titleAr}
        titleEn={titleEn}
        mediaType={mediaType}
        expirationNotice={formatExpirationNotice()}
        initialPhone={phone}
        category={category}
        subcategory={subcategory}
        styles={selectedStyles}
        mediaUrl={mediaUrl}
        pendingFile={pendingFile}
        cloudinaryConfig={{ cloudName: cloudinaryCloudName, uploadPreset: cloudinaryUploadPreset }}
        adType={adType as 'vip' | 'standard' | 'free'}
        contentLangMode={contentLangMode}
        eventData={{
          titleAr: adTitleAr || (isSingleLanguageFreeAd ? '' : 'سهرة سالسا وباتشاتا ملكية جديدة'),
          titleEn: adTitleEn || (isSingleLanguageFreeAd ? '' : 'Royal Salsa & Bachata Night'),
          descriptionAr: adDescriptionAr || (isSingleLanguageFreeAd ? '' : 'انضموا إلينا في سهرة لاتينية فاخرة بمشاركة نخبة المدربين والمحترفين في الوطن العربي.'),
          descriptionEn: adDescriptionEn || (isSingleLanguageFreeAd ? '' : 'Join us for an exclusive Latin night with top instructors and professionals from across the region.'),
          category: category as AdCategory,
          subcategory,
          styles: selectedStyles,

          searchKeywords: normalizedSearchKeywords,
          mediaType,
          mediaUrl: generatedMediaUrl,
          thumbnailUrl: generatedThumbnailUrl,
          eventDate: new Date(eventDate).toISOString(),
          eventStartTime,
          priceAr,
          priceEn,
          location: {
            nameAr: locationNameAr,
            nameEn: locationNameEn,
            addressAr: addressAr || 'القاهرة، مصر',
            addressEn: addressEn || 'Cairo, Egypt',
            googleMapsUrl: googleMapsUrl || 'https://maps.google.com/?q=30.0444,31.2357',
            lat: parseCoordinates(googleMapsUrl).lat,
            lng: parseCoordinates(googleMapsUrl).lng,
            governorateAr: governorateAr || 'القاهرة',
            governorateEn: governorateEn || 'Cairo',
            areaAr: areaAr || 'الزمالك',
            areaEn: areaEn || 'Zamalek'
          },
          contact: {
            phone,
            whatsapp,
            organizerName: organizerName.trim() || user?.name || 'إدارة DWM للرقص'
          },
          isFeatured: false,
          isWeeklyPromo: false,
          showViewsCount,
          adType
        }}
        onBack={() => {
          setStep('form');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onReviewTerms={() => setShowTermsModal(true)}
        onSuccessComplete={handleFinalPublish}
      />
    );
  }

  return (
    <div className="w-full max-w-3xl mx-auto pt-2 pb-36 sm:pb-44" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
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
              <p className="text-xs sm:text-sm text-amber-100/90 dark:text-neutral-300 mt-1.5 leading-relaxed max-w-xl font-medium">
                {lang === 'ar'
                  ? 'أنت الآن في صفحة إضافة إعلان جديد في منصة CityEve. قم بملء البيانات التالية لنشر فعاليتك أو دورتك التدريبية.'
                  : 'You are now creating a new ad on CityEve. Fill in the fields below to publish your event or workshop.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleCancelClick}
            className="flex items-center gap-2 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/20 px-4 py-2.5 text-xs font-bold transition-all self-end sm:self-center shrink-0 shadow-md backdrop-blur-sm"
          >
            <ArrowLeft className={`h-4 w-4 ${lang === 'ar' ? 'rotate-180' : ''}`} />
            <span>{lang === 'ar' ? 'عودة للرئيسية' : 'Back to Explore'}</span>
          </button>
        </div>
      </motion.div>

      {hasRestoredDraft && !editingEvent && (
        <div className="mb-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 rounded-2xl border border-emerald-400/40 bg-emerald-50 p-4 text-sm text-emerald-950 dark:bg-emerald-500/10 dark:text-emerald-100">
          <div>
            <p className="font-bold">{lang === 'ar' ? 'تمت استعادة مسودة إعلانك.' : 'Your ad draft was restored.'}</p>
            <p className="mt-1 text-xs opacity-80">{lang === 'ar' ? 'يمكنك إكمال البيانات من حيث توقفت.' : 'You can continue from where you stopped.'}</p>
          </div>
          <button type="button" onClick={clearSavedDraft} className="rounded-xl border border-emerald-600/30 px-3 py-2 text-xs font-bold hover:bg-emerald-100 dark:hover:bg-emerald-500/20">
            {lang === 'ar' ? 'إلغاء المسودة والبدء من جديد' : 'Discard draft and start over'}
          </button>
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
                  {lang === 'ar' ? 'نوع الإعلان المطلوب' : 'Select Ad Type'}
                </h3>
                <p className="text-[11px] text-neutral-600 dark:text-neutral-300">
                  {lang === 'ar' ? 'اختر مستوى الظهور والتمييز لإعلانك' : 'Choose visibility tier for your ad'}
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

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3">
            {/* VIP Ad Card */}
            <button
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
                      {lang === 'ar' ? 'إعلان VIP مميز' : 'VIP Featured'}
                    </span>
                  </div>
                  {adType === 'vip' ? (
                    <CheckCircle className="h-5 w-5 text-amber-600 dark:text-amber-400 shrink-0" />
                  ) : (
                    <div className="w-4 h-4 rounded-full border border-neutral-400 dark:border-neutral-500 shrink-0" />
                  )}
                </div>
                <p className={`text-[11px] sm:text-xs leading-relaxed ${adType === 'vip' ? 'text-neutral-800 dark:text-neutral-200' : 'text-neutral-600 dark:text-neutral-300'}`}>
                  {lang === 'ar' ? 'يظهر في أول 6 نتائج بالصدارة لأقصى عدد مشاهدات.' : 'Appears in the first 6 top results for maximum reach.'}
                </p>
              </div>
              <div className="mt-2 pt-1.5 border-t border-black/5 dark:border-white/10 flex items-center justify-between">
                <span className="text-[10px] font-bold text-amber-900 dark:text-amber-300 bg-amber-500/20 dark:bg-amber-500/20 px-2 py-0.5 rounded-md border border-amber-400/30 dark:border-amber-400/40">
                  {lang === 'ar' ? '👑 أولوية الصدارة' : '👑 Top Priority'}
                </span>
              </div>
            </button>

            {/* Standard Ad Card */}
            <button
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
                      {lang === 'ar' ? 'إعلان عادي' : 'Standard Ad'}
                    </span>
                  </div>
                  {adType === 'standard' ? (
                    <CheckCircle className="h-5 w-5 text-[#5B0813] dark:text-amber-400 shrink-0" />
                  ) : (
                    <div className="w-4 h-4 rounded-full border border-neutral-400 dark:border-neutral-500 shrink-0" />
                  )}
                </div>
                <p className={`text-[11px] sm:text-xs leading-relaxed ${adType === 'standard' ? 'text-neutral-800 dark:text-neutral-200' : 'text-neutral-600 dark:text-neutral-300'}`}>
                  {lang === 'ar' ? 'يظهر بشكل قياسي في قائمة الفعاليات وفقاً للتاريخ.' : 'Appears standardly in the events list by date.'}
                </p>
              </div>
              <div className="mt-2 pt-1.5 border-t border-black/5 dark:border-white/10 flex items-center justify-between">
                <span className="text-[10px] font-bold text-[#5B0813] dark:text-amber-300 bg-[#5B0813]/10 dark:bg-amber-500/20 px-2 py-0.5 rounded-md border border-[#78101F]/30 dark:border-amber-400/40">
                  {lang === 'ar' ? '⚡ ظهور قياسي' : '⚡ Standard'}
                </span>
              </div>
            </button>

            {/* Free Ad Card */}
            <button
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
                <p className={`text-[11px] sm:text-xs leading-relaxed ${adType === 'free' ? 'text-neutral-800 dark:text-neutral-200' : 'text-neutral-600 dark:text-neutral-300'}`}>
                  {lang === 'ar' ? 'عنوان، تفاصيل، صورة واحدة، قسم، تاريخ ومكان، بدون فيديو.' : 'Title, details, one image, category, date and venue. No video.'}
                </p>
              </div>
              <div className="mt-2 pt-1.5 border-t border-black/5 dark:border-white/10 flex items-center justify-between">
                <span className="text-[10px] font-bold text-emerald-900 dark:text-emerald-300 bg-emerald-500/20 dark:bg-emerald-500/20 px-2 py-0.5 rounded-md border border-emerald-400/30 dark:border-emerald-400/40">
                  {lang === 'ar' ? '⏳ إعلان 1 أسبوعياً' : '⏳ 1 per week'}
                </span>
              </div>
            </button>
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
                      ? (lang === 'ar' ? 'إعلان VIP مميز' : 'VIP Featured') 
                      : adType === 'standard' 
                      ? (lang === 'ar' ? 'إعلان عادي' : 'Standard Ad') 
                      : (lang === 'ar' ? 'إعلان مجاني' : 'Free Ad')}
                  </span>
                </div>
              </div>
              <button
                type="button"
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
            <div className={`flex items-center justify-between sm:justify-end gap-1.5 sm:gap-2 flex-1 min-w-0 ${isSingleLanguageFreeAd ? 'flex-wrap' : ''}`}>
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-xs font-bold text-neutral-700 dark:text-neutral-300 shrink-0">
                  {lang === 'ar' ? 'لغة المحتوى:' : 'Language:'}
                </span>

                {contentLangMode && !isEditingLangMode && !isSingleLanguageFreeAd ? (
                  <div className="flex items-center gap-1 px-2 py-1 rounded-lg border border-amber-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-xs font-black text-neutral-900 dark:text-white shadow-xs">
                    <span>{contentLangMode === 'ar' ? '🇸🇦' : contentLangMode === 'en' ? '🇬🇧' : '🌐'}</span>
                    <span className="truncate">
                      {contentLangMode === 'ar' 
                        ? (lang === 'ar' ? 'عربي فقط' : 'Arabic Only') 
                        : contentLangMode === 'en' 
                        ? (lang === 'ar' ? 'إنجليزي فقط' : 'English Only') 
                        : (lang === 'ar' ? 'عربي وإنجليزي' : 'Arabic & English')}
                    </span>
                  </div>
                ) : (
                  /* Inline Language Selection Pills directly on the same line */
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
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
                      <span>🇸🇦</span>
                      <span className="hidden xs:inline">{lang === 'ar' ? 'عربي فقط' : 'Arabic'}</span>
                      <span className="xs:hidden">{lang === 'ar' ? 'عربي' : 'AR'}</span>
                    </button>

                    <button
                      type="button"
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
                      <span>🇬🇧</span>
                      <span className="hidden xs:inline">{lang === 'ar' ? 'إنجليزي فقط' : 'English'}</span>
                      <span className="xs:hidden">{lang === 'ar' ? 'إنجليزي' : 'EN'}</span>
                    </button>

                    {!isSingleLanguageFreeAd && <button
                      type="button"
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
                      <span>🌐</span>
                      <span className="hidden xs:inline">{lang === 'ar' ? 'عربي وإنجليزي' : 'Both'}</span>
                      <span className="xs:hidden">{lang === 'ar' ? 'كلاهما' : 'Both'}</span>
                    </button>}
                  </div>
                )}
              </div>

              {isSingleLanguageFreeAd && (
                <p className="basis-full text-[11px] leading-relaxed text-amber-800 dark:text-amber-300 sm:text-right" role="note">
                  {lang === 'ar'
                    ? 'الإعلان المجاني بلغة واحدة فقط. الإعلان باللغتين متاح في الإعلان المدفوع.'
                    : 'Free ads can use one language only. Bilingual ads are available with a paid ad.'}
                </p>
              )}

              {contentLangMode && !isEditingLangMode && !isSingleLanguageFreeAd && (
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
            {lang === 'ar' ? 'يرجى اختيار لغة محتوى الإعلان' : 'Please Select Ad Content Language'}
          </h4>
          <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-300 max-w-md mx-auto">
            {isSingleLanguageFreeAd
              ? (lang === 'ar' ? 'الإعلان المجاني بلغة واحدة فقط. الإعلان باللغتين متاح في الإعلان المدفوع.' : 'Free ads can use one language only. Bilingual ads are available with a paid ad.')
              : (lang === 'ar' ? 'اختر لغة الإعلان من الشريط أعلاه (عربي فقط، إنجليزي فقط، أو كلاهما) لفتح حقول النموذج المخصصة.' : 'Choose the ad language from the bar above (Arabic Only, English Only, or Both) to open the tailored form.')}
          </p>
        </div>
      ) : adType && contentLangMode ? (
        <>
          {createTab === 'preview' && (
        <div className="space-y-6 animate-fadeIn text-right mb-12" dir={previewLang === 'ar' ? 'rtl' : 'ltr'}>
          
          {/* Preview Controls Header Block */}
          <div className="rounded-3xl border border-neutral-800 bg-neutral-900 p-6 shadow-xl space-y-4">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div className="text-right">
                <h4 className="text-base sm:text-lg font-black text-white flex items-center justify-start gap-2">
                  <Eye className="h-5 w-5 text-amber-400 animate-pulse" />
                  <span>
                    {lang === 'ar' 
                      ? '📱 المعاينة التفاعلية الكاملة كما يظهر للجمهور' 
                      : '📱 Complete Interactive Public Preview'}
                  </span>
                </h4>
                <p className="text-xs text-neutral-400 mt-1">
                  {lang === 'ar' 
                    ? 'هذا عرض حقيقي ومطابق تماماً لكيفية ظهور إعلانك للجمهور في صفحة الخلاصة والبحث. جميع الأزرار والروابط تعمل للمعاينة والتدقيق.' 
                    : 'This is a high-fidelity real-time simulation of your event exactly as visitors will see it. Test interactive components instantly.'}
                </p>
              </div>

              {/* Language Switcher for Preview Card rendering */}
              <div className="flex items-center gap-2 bg-neutral-950 p-1.5 rounded-2xl border border-neutral-800 shrink-0 self-center">
                <span className="text-[10px] font-black text-neutral-500 uppercase tracking-wider px-2 font-mono">
                  {lang === 'ar' ? 'لغة المعاينة:' : 'Preview Lang:'}
                </span>
                {(!isSingleLanguageFreeAd || contentLangMode === 'ar') && <button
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
                  العربية (AR)
                </button>}
                {(!isSingleLanguageFreeAd || contentLangMode === 'en') && <button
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
                  English (EN)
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
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 text-right">
            
            {/* LEFT: Feed Card Preview */}
            <div className="lg:col-span-6 flex flex-col items-center justify-start space-y-4">
              <span className="text-[11px] font-black tracking-wider uppercase text-neutral-500 font-mono">
                {lang === 'ar' ? '🔍 مظهر الإعلان في بطاقة الخلاصة والشبكة:' : '🔍 Live feed card representation:'}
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
                    event={{
                      id: 'user-preview-id',
                      titleAr: adTitleAr.trim() || (isSingleLanguageFreeAd ? '' : (lang === 'ar' ? 'سهرة سالسا فخمة في الزمالك' : 'Luxury Salsa Night in Zamalek')),
                      titleEn: adTitleEn.trim() || (isSingleLanguageFreeAd ? '' : 'Luxury Salsa Night in Zamalek'),
                      descriptionAr: adDescriptionAr.trim() || (isSingleLanguageFreeAd ? '' : (lang === 'ar' ? 'اكتب تفاصيل الفعالية، المدربين، نوع الموسيقى، شروط الحضور...' : 'Event details and description goes here...')),
                      descriptionEn: adDescriptionEn.trim() || (isSingleLanguageFreeAd ? '' : 'Event details and description goes here...'),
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
                      eventStartTime,
                      priceAr: priceAr.trim(),
                      priceEn: priceEn.trim(),
                      location: {
                        nameAr: locationNameAr.trim() || 'أستوديو الرقص - الزمالك',
                        nameEn: locationNameEn.trim() || 'Dance Studio - Zamalek',
                        addressAr: addressAr.trim() || 'القاهرة، مصر',
                        addressEn: addressEn.trim() || 'Cairo, Egypt',
                        googleMapsUrl: googleMapsUrl.trim(),
                        lat: 30.0444,
                        lng: 31.2357,
                        governorateAr: governorateAr.trim() || 'القاهرة',
                        governorateEn: governorateEn.trim() || 'Cairo',
                        areaAr: areaAr.trim() || 'الزمالك',
                        areaEn: areaEn.trim() || 'Zamalek'
                      },
                      contact: {
                        phone: phone.trim() || '+201011223344',
                        whatsapp: whatsapp.trim() || '201011223344',
                        organizerName: organizerName.trim() || user?.name || 'الإدارة'
                      },
                      likesCount: 15,
                      viewsCount: 128,
                      showViewsCount: showViewsCount,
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
                    {lang === 'ar' ? '🔍 فحص الجاهزية والبيانات الفنية للإعلان' : '🔍 Composed Blueprint & Verification'}
                  </span>
                </h5>

                <div className="space-y-3.5 text-xs text-neutral-300 text-right">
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
                    <span className="text-neutral-400">{lang === 'ar' ? 'السعر المدخل للراقصين:' : 'Ticket / Price Tag:'}</span>
                    <span className="font-bold text-amber-400 bg-amber-500/10 border border-amber-500/30 px-2.5 py-0.5 rounded-lg">
                      {previewLang === 'ar' ? priceAr : priceEn}
                    </span>
                  </div>

                  {/* Event Date */}
                  <div className="flex items-center justify-between gap-2 p-2 rounded-xl bg-neutral-950/60 border border-neutral-800/60">
                    <span className="text-neutral-400">{lang === 'ar' ? 'تاريخ الحفلة أو الكورس:' : 'Scheduled Date:'}</span>
                    <span className="font-mono font-black text-white">{eventDate || '⚠️ لم يحدد بعد / Missing'}</span>
                  </div>

                  {/* Location map coordinates status */}
                  <div className="flex items-center justify-between gap-2 p-2 rounded-xl bg-neutral-950/60 border border-neutral-800/60">
                    <span className="text-neutral-400">{lang === 'ar' ? 'تثبيت إحداثيات الخريطة (GPS):' : 'GPS Map Coordinates:'}</span>
                    {googleMapsUrl ? (
                      <span className="text-[10px] font-mono bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 px-2 py-0.5 rounded animate-pulse">
                        DETECTED OK ✔
                      </span>
                    ) : (
                      <span className="text-[10px] font-mono bg-amber-500/10 text-amber-400 border border-amber-500/30 px-2 py-0.5 rounded">
                        DEFAULTED CAIRO
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Helper tips and direct save prompt */}
              <div className="rounded-2xl border border-neutral-800 bg-neutral-950/40 p-5 text-xs text-neutral-400 leading-relaxed space-y-2">
                <p className="font-bold text-white">
                  {lang === 'ar' ? '💡 هل كل شيء يبدو ممتازاً وجاهزاً؟' : '💡 Everything looks clean?'}
                </p>
                <p>
                  {lang === 'ar' 
                    ? 'بإمكانك المراجعة والتعديل اللانهائي. إذا كانت الأبعاد والألوان والنصوص صحيحة ومضبوطة تماماً، يمكنك النقر مباشرة على زر "نموذج البيانات" أو استخدام الأزرار أدناه للمتابعة حتى الدفع والنشر.' 
                    : 'Verify spacing and text fitting. If you are satisfied with both translations, use the buttons below to return to the form or complete publication.'}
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
                  <span>{lang === 'ar' ? 'العودة لتعديل البيانات' : 'Back to Editing'}</span>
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
          className="rounded-3xl border border-amber-500/30 dark:border-[#78101F]/60 bg-gradient-to-b from-white via-amber-50/20 to-white dark:from-[#42030A]/60 dark:via-neutral-900/95 dark:to-neutral-950 shadow-2xl p-6 sm:p-8 space-y-8 backdrop-blur-xl"
        >
        {!category ? (
          <div className="border-b border-amber-200/60 dark:border-white/10 pb-5">
            <h3 className="text-lg font-bold text-neutral-900 dark:text-white flex items-center gap-2">
              <Tag className="h-5 w-5 text-amber-600 dark:text-amber-400" />
              <span>{lang === 'ar' ? 'اختر القسم الرئيسي للإعلان' : 'Choose the Main Ad Category'}</span>
            </h3>
            <p className="text-xs text-neutral-600 dark:text-neutral-300 mt-1">
              {lang === 'ar' ? 'بعد اختيار القسم ستظهر التصنيفات الخاصة به فقط.' : 'Its matching subcategories will appear after you choose a category.'}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-4">
              {AD_CATEGORIES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectCategory(item.id)}
                  className="min-h-12 py-3 px-4 rounded-xl text-sm font-bold transition-all border text-start cursor-pointer bg-white text-neutral-800 border-neutral-200 hover:border-amber-400 hover:bg-amber-50/50 dark:bg-neutral-900 dark:text-neutral-200 dark:border-neutral-700/80 dark:hover:border-amber-400/50"
                >
                  {lang === 'ar' ? item.ar : item.en}
                </button>
              ))}
            </div>
          </div>
        ) : !isClassificationComplete ? (
          <div className="border-b border-amber-200/60 dark:border-white/10 pb-5 space-y-4">
            <button
              type="button"
              onClick={returnToMainCategories}
              className="inline-flex items-center gap-2 text-xs font-bold text-[#78101F] hover:text-amber-600 dark:text-amber-400 dark:hover:text-amber-300 transition-colors"
            >
              <ArrowLeft className={`h-4 w-4 ${lang === 'ar' ? 'rotate-180' : ''}`} />
              <span>{lang === 'ar' ? 'العودة إلى الأقسام الرئيسية' : 'Back to main categories'}</span>
            </button>
            <div>
              <h3 className="text-lg font-bold text-neutral-900 dark:text-white">
                {lang === 'ar' ? selectedCategory?.ar : selectedCategory?.en}
              </h3>
              <p className="text-xs text-neutral-600 dark:text-neutral-300 mt-1">
                {lang === 'ar' ? 'اختر التصنيف الفرعي المناسب *' : 'Choose the matching subcategory *'}
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {selectedCategory?.subcategories.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectSubcategory(item.id)}
                  className="min-h-11 py-2.5 px-4 rounded-xl text-xs sm:text-sm font-bold transition-all border text-start cursor-pointer bg-white text-neutral-800 border-neutral-200 hover:border-amber-400 hover:bg-amber-50/50 dark:bg-neutral-900 dark:text-neutral-200 dark:border-neutral-700/80 dark:hover:border-amber-400/50"
                >
                  {lang === 'ar' ? item.ar : item.en}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="border-b border-amber-200/60 dark:border-white/10 pb-5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-bold text-neutral-500 dark:text-neutral-400 mb-1">
                {lang === 'ar' ? 'تصنيف الإعلان المختار' : 'Selected Ad Classification'}
              </p>
              <h3 className="text-sm sm:text-base font-extrabold text-neutral-900 dark:text-white truncate">
                {lang === 'ar' ? `${selectedCategory?.ar} ← ${selectedSubcategory?.ar}` : `${selectedCategory?.en} → ${selectedSubcategory?.en}`}
              </h3>
            </div>
            <button
              type="button"
              onClick={returnToMainCategories}
              className="shrink-0 inline-flex items-center gap-1.5 rounded-lg border border-amber-300/70 px-2.5 py-2 text-[11px] font-bold text-[#78101F] hover:bg-amber-50 dark:border-amber-500/40 dark:text-amber-400 dark:hover:bg-amber-500/10 transition-colors"
            >
              <ArrowLeft className={`h-3.5 w-3.5 ${lang === 'ar' ? 'rotate-180' : ''}`} />
              <span>{lang === 'ar' ? 'تغيير' : 'Change'}</span>
            </button>
          </div>
        )}

        {classificationError && (
          <p role="alert" className="rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 dark:border-red-900/70 dark:bg-red-950/30 dark:text-red-300">
            {classificationError}
          </p>
        )}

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
            <h4 className="text-sm font-bold text-[#78101F] dark:text-amber-400 font-mono tracking-wider uppercase">
              {lang === 'ar' ? '1. عنوان الفعالية' : '1. Event Title'}
            </h4>
            
            <div className={`grid grid-cols-1 ${contentLangMode === 'both' ? 'sm:grid-cols-2' : ''} gap-4`}>
              {(contentLangMode === 'ar' || contentLangMode === 'both') && (
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-semibold text-neutral-800 dark:text-neutral-300">
                      {lang === 'ar' ? 'عنوان الإعلان (بالعربية)' : 'Title (Arabic)'} <span className="text-amber-500">*</span>
                    </label>
                    {contentLangMode === 'both' && (
                      <button
                        type="button"
                        onClick={() => handleTranslate(titleEn, 'ar', setTitleAr, 'titleAr')}
                        disabled={!titleEn || isTranslating === 'titleAr'}
                        className="flex items-center gap-1.5 px-2 py-1 text-[10px] font-bold rounded-lg bg-amber-50 border border-amber-200 text-amber-800 hover:bg-amber-100 dark:bg-neutral-900 dark:border-neutral-800 dark:text-amber-400 dark:hover:bg-neutral-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                      >
                        {isTranslating === 'titleAr' ? <Loader2 className="h-3 w-3 animate-spin" /> : <Languages className="h-3 w-3" />}
                        {lang === 'ar' ? 'ترجمة من الإنجليزية' : 'Translate from English'}
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={titleAr}
                    onChange={e => setTitleAr(e.target.value)}
                    placeholder={lang === 'ar' ? titlePlaceholder.ar : titlePlaceholder.en}
                    className={`w-full rounded-xl border ${urlRegex.test(titleAr) ? 'border-red-500 bg-red-950/20 text-red-500' : 'border-neutral-200 bg-white text-neutral-900 focus:border-[#78101F] dark:border-neutral-800 dark:bg-neutral-950 dark:text-white dark:focus:border-amber-500'} py-3 px-4 text-xs sm:text-sm outline-none transition-colors shadow-inner`}
                  />
                </div>
              )}
              {(contentLangMode === 'en' || contentLangMode === 'both') && (
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-semibold text-neutral-800 dark:text-neutral-300">
                      {lang === 'ar' ? 'عنوان الإعلان (بالإنجليزية)' : 'Title (English)'} <span className="text-amber-500">*</span>
                    </label>
                    {contentLangMode === 'both' && (
                      <button
                        type="button"
                        onClick={() => handleTranslate(titleAr, 'en', setTitleEn, 'titleEn')}
                        disabled={!titleAr || isTranslating === 'titleEn'}
                        className="flex items-center gap-1.5 px-2 py-1 text-[10px] font-bold rounded-lg bg-amber-50 border border-amber-200 text-amber-800 hover:bg-amber-100 dark:bg-neutral-900 dark:border-neutral-800 dark:text-amber-400 dark:hover:bg-neutral-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                      >
                        {isTranslating === 'titleEn' ? <Loader2 className="h-3 w-3 animate-spin" /> : <Languages className="h-3 w-3" />}
                        {lang === 'ar' ? 'ترجمة من العربية' : 'Translate from Arabic'}
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={titleEn}
                    onChange={e => setTitleEn(e.target.value)}
                    placeholder="e.g. Cairo Summer Music & Arts Festival"
                    className={`w-full rounded-xl border ${urlRegex.test(titleEn) ? 'border-red-500 bg-red-950/20 text-red-500' : 'border-neutral-200 bg-white text-neutral-900 focus:border-[#78101F] dark:border-neutral-800 dark:bg-neutral-950 dark:text-white dark:focus:border-amber-500'} py-3 px-4 text-xs sm:text-sm outline-none transition-colors shadow-inner`}
                  />
                </div>
              )}
            </div>
          </div>

          {/* Description AR / EN */}
          <div className="space-y-4 border-t border-amber-200/60 dark:border-white/10 pt-6">
            <h4 className="text-sm font-bold text-[#78101F] dark:text-amber-400 font-mono tracking-wider uppercase">
              {lang === 'ar' ? '2. التفاصيل ومواعيد الحضور' : '2. Details & Schedule'}
            </h4>
            
            <div className={`grid grid-cols-1 ${contentLangMode === 'both' ? 'sm:grid-cols-2' : ''} gap-4`}>
              {(contentLangMode === 'ar' || contentLangMode === 'both') && (
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-semibold text-neutral-800 dark:text-neutral-300">
                      {lang === 'ar' ? 'الوصف والمميزات (بالعربية)' : 'Description (Arabic)'}
                    </label>
                    {contentLangMode === 'both' && (
                      <button
                        type="button"
                        onClick={() => handleTranslate(descEn, 'ar', setDescAr, 'descAr')}
                        disabled={!descEn || isTranslating === 'descAr'}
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
                      if (e.target.value.length <= 500) {
                        setDescAr(e.target.value);
                      }
                    }}
                    maxLength={500}
                    placeholder={lang === 'ar' ? 'تفاصيل الحفلة، أسماء المدربين، التعليمات، وقواعد اللبس (Dress Code)...' : 'Party details, instructor names, guidelines, dress code...'}
                    className={`w-full rounded-xl border ${urlRegex.test(descAr) ? 'border-red-500 bg-red-950/20 text-red-500' : 'border-neutral-200 bg-white text-neutral-900 focus:border-[#78101F] dark:border-neutral-800 dark:bg-neutral-950 dark:text-white dark:focus:border-amber-500'} py-3 px-4 text-xs sm:text-sm outline-none transition-colors shadow-inner leading-relaxed`}
                  />
                  <div className="flex justify-between items-center mt-1 px-1">
                    <span className={`text-[11px] transition-colors duration-200 ${500 - descAr.length <= 50 ? 'text-red-500 font-bold' : 'text-amber-700 dark:text-amber-400 font-medium'}`}>
                      {lang === 'ar' 
                        ? `الحد الأقصى 500 حرف | الحروف المتبقية: ${500 - descAr.length}` 
                        : `Maximum 500 characters | Remaining: ${500 - descAr.length} characters`}
                    </span>
                    {500 - descAr.length === 0 && (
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
                    <label className="block text-xs font-semibold text-neutral-800 dark:text-neutral-300">
                      {lang === 'ar' ? 'الوصف والمميزات (بالإنجليزية)' : 'Description (English)'}
                    </label>
                    {contentLangMode === 'both' && (
                      <button
                        type="button"
                        onClick={() => handleTranslate(descAr, 'en', setDescEn, 'descEn')}
                        disabled={!descAr || isTranslating === 'descEn'}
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
                      if (e.target.value.length <= 500) {
                        setDescEn(e.target.value);
                      }
                    }}
                    maxLength={500}
                    placeholder="Party details, instructor names, guidelines, dress code..."
                    className={`w-full rounded-xl border ${urlRegex.test(descEn) ? 'border-red-500 bg-red-950/20 text-red-500' : 'border-neutral-200 bg-white text-neutral-900 focus:border-[#78101F] dark:border-neutral-800 dark:bg-neutral-950 dark:text-white dark:focus:border-amber-500'} py-3 px-4 text-xs sm:text-sm outline-none transition-colors shadow-inner leading-relaxed`}
                  />
                  <div className="flex justify-between items-center mt-1 px-1">
                    <span className={`text-[11px] transition-colors duration-200 ${500 - descEn.length <= 50 ? 'text-red-500 font-bold' : 'text-amber-700 dark:text-amber-400 font-medium'}`}>
                      {lang === 'ar' 
                        ? `الحد الأقصى 500 حرف | الحروف المتبقية: ${500 - descEn.length}` 
                        : `Maximum 500 characters | Remaining: ${500 - descEn.length} characters`}
                    </span>
                    {500 - descEn.length === 0 && (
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
                {lang === 'ar' ? 'كلمات تساعد المستخدمين في العثور على الإعلان' : 'Search phrases that help users find this ad'}
              </h4>
              <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
                {lang === 'ar' ? 'افصل بين كل كلمة أو عبارة بالفاصلة «،» أو "," فقط؛ المسافات داخل العبارة مسموحة.' : 'Separate each word or phrase with «،» or "," only; spaces are allowed inside a phrase.'}
              </p>
            </div>
            <label className="block text-sm font-semibold text-neutral-700 dark:text-neutral-200">
              {lang === 'ar' ? 'الكلمات والعبارات (حتى 15، افصل بينها بالفاصلة العربية «،» أو الإنجليزية ",")' : 'Words and phrases (up to 15, separated by the Arabic comma «،» or English comma ",")'}
              <input
                type="text"
                value={searchKeywordsText}
                onChange={e => setSearchKeywordsText(e.target.value)}
                placeholder={lang === 'ar' ? 'مثال: حفلات مصر، حفلات لاتيني، سهرات القاهرة' : 'Example: Egypt parties, Latin parties, Cairo nightlife'}
                className="mt-2 w-full rounded-xl border border-neutral-300 bg-white px-4 py-3 text-sm text-neutral-900 outline-none transition focus:border-pink-500 dark:border-neutral-700 dark:bg-neutral-900 dark:text-white"
              />
            </label>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              {normalizedSearchKeywords.length}/15 {lang === 'ar' ? 'عبارة — تُستخدم للبحث داخل CityEve فقط.' : 'phrases — used for search inside CityEve only.'}
            </p>
          </div>
          )}
          {/* Section 3: Media Only */}
          <div className="space-y-4 border-t border-amber-200/60 dark:border-white/10 pt-6">
            <h4 className="text-sm font-bold text-[#78101F] dark:text-amber-400 font-mono tracking-wider uppercase">
              {lang === 'ar' ? '3. الوسائط فقط' : '3. Media Only'}
            </h4>

            <div className="space-y-4 bg-white dark:bg-neutral-950/60 p-4 sm:p-5 rounded-2xl border border-neutral-200 dark:border-neutral-800/80 shadow-sm">
              {isFreeAd ? (
                <p className="text-sm font-bold text-neutral-900 dark:text-white">
                  {lang === 'ar' ? 'صورة واحدة للإعلان المجاني' : 'One image for your free ad'}
                </p>
              ) : (<>
              <label className="block text-xs font-semibold text-neutral-800 dark:text-neutral-200 flex items-center justify-between">
                <span>{lang === 'ar' ? 'نوع وسائط البانر (فيديو / صورة):' : 'Banner Media Type (Video / Image):'}</span>
                {mediaType === 'video' && (
                  <span className="text-[11px] font-mono bg-amber-500/15 text-[#78101F] dark:bg-amber-500/20 dark:text-amber-300 px-2 py-0.5 rounded-lg border border-amber-500/30">
                    {lang === 'ar' ? '⚡ يضاف 20% لقيمة الاشتراك للإعلان الفيديو' : '⚡ +20% surcharge for video ads'}
                  </span>
                )}
              </label>

              {/* Media Type Buttons */}
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setMediaType('image')}
                  className={`flex-1 flex items-center justify-center gap-2 py-3 rounded-xl text-xs sm:text-sm font-bold border transition-all cursor-pointer ${
                    mediaType === 'image' 
                      ? 'bg-gradient-to-r from-[#5B0813] via-[#78101F] to-[#5B0813] text-amber-300 border-[#78101F] shadow-md dark:bg-amber-500/20 dark:text-amber-300 dark:border-amber-500' 
                      : 'bg-amber-50/40 text-neutral-800 border-neutral-200 hover:bg-amber-50 dark:bg-neutral-900 dark:text-neutral-400 dark:border-neutral-800 dark:hover:text-white'
                  }`}
                >
                  <ImageIcon className="h-4 w-4 text-amber-400" />
                  <span>{lang === 'ar' ? 'صورة إعلانية عالية الجودة' : 'High-Res Image'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMediaType('video')}
                  className={`flex-1 flex items-center justify-center gap-2 py-3 rounded-xl text-xs sm:text-sm font-bold border transition-all cursor-pointer ${
                    mediaType === 'video' 
                      ? 'bg-gradient-to-r from-[#5B0813] via-[#78101F] to-[#5B0813] text-amber-300 border-[#78101F] shadow-md dark:bg-amber-500/20 dark:text-amber-300 dark:border-amber-500' 
                      : 'bg-amber-50/40 text-neutral-800 border-neutral-200 hover:bg-amber-50 dark:bg-neutral-900 dark:text-neutral-400 dark:border-neutral-800 dark:hover:text-white'
                  }`}
                >
                  <Video className="h-4 w-4 text-amber-400" />
                  <span>{lang === 'ar' ? 'فيديو قصير إعلاني (+20%)' : 'Promo Video Loop (+20%)'}</span>
                </button>
              </div>

              </>)}
              {/* Upload source options */}
              <div className="space-y-3 pt-1">
                <label className="block text-xs font-semibold text-neutral-800 dark:text-neutral-300">
                  {lang === 'ar'
                    ? `اختر مصدر تحميل ${mediaType === 'image' ? 'الصورة' : 'الفيديو'} الإعلاني:`
                    : `Select ${mediaType === 'image' ? 'Image' : 'Video'} Source:`}
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Camera Option */}
                  <button
                    type="button"
                    onClick={() => cameraInputRef.current?.click()}
                    className="flex items-center gap-3.5 p-3.5 rounded-2xl bg-amber-50/40 dark:bg-neutral-900/90 border border-neutral-200 dark:border-neutral-800 hover:border-amber-500 hover:bg-amber-50 dark:hover:bg-neutral-800 transition-all text-left group cursor-pointer shadow-sm"
                  >
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-[#78101F] dark:bg-amber-500/15 dark:text-amber-400 border border-amber-500/30 group-hover:scale-110 transition-transform shadow">
                      <Camera className="h-5 w-5" />
                    </div>
                    <div>
                      <span className="block text-xs sm:text-sm font-bold text-neutral-900 dark:text-white group-hover:text-[#78101F] dark:group-hover:text-amber-300 transition-colors">
                        {lang === 'ar' ? 'التقاط من الكاميرا' : 'Capture from Camera'}
                      </span>
                      <span className="block text-[11px] text-neutral-500 dark:text-neutral-400 font-mono mt-0.5">
                        {lang === 'ar' ? 'تصوير مباشر الآن' : 'Take photo/video now'}
                      </span>
                    </div>
                  </button>

                  {/* File / Studio Option */}
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex items-center gap-3.5 p-3.5 rounded-2xl bg-amber-50/40 dark:bg-neutral-900/90 border border-neutral-200 dark:border-neutral-800 hover:border-amber-500 hover:bg-amber-50 dark:hover:bg-neutral-800 transition-all text-left group cursor-pointer shadow-sm"
                  >
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-[#78101F] dark:bg-amber-500/15 dark:text-amber-400 border border-amber-500/30 group-hover:scale-110 transition-transform shadow">
                      <FolderOpen className="h-5 w-5" />
                    </div>
                    <div>
                      <span className="block text-xs sm:text-sm font-bold text-neutral-900 dark:text-white group-hover:text-[#78101F] dark:group-hover:text-amber-300 transition-colors">
                        {lang === 'ar' ? 'ملف من الموبايل أو الكمبيوتر' : 'File from Mobile / PC'}
                      </span>
                      <span className="block text-[11px] text-neutral-500 dark:text-neutral-400 font-mono mt-0.5">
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
                  onChange={handleFileUpload}
                  className="hidden"
                />
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={mediaType === 'image' ? 'image/*' : 'video/*'}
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
                
                {uploadError && (
                  <div className="mt-2 p-3.5 rounded-2xl bg-red-500/10 border border-red-500/30 flex items-start gap-2 text-xs text-red-500 dark:text-red-400 font-bold leading-relaxed animate-fade-in">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{uploadError}</span>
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

                {/* Helpful native video compressor tip */}
                {mediaType === 'video' && !isUploadingMedia && (
                  <div className="p-3 bg-amber-50/60 dark:bg-amber-500/5 border border-amber-200 dark:border-amber-500/10 rounded-xl text-[11px] text-neutral-800 dark:text-neutral-400 space-y-1 font-sans animate-fade-in mt-1">
                    <span className="font-bold text-[#78101F] dark:text-amber-400">💡 {lang === 'ar' ? 'نصيحة ذهبية لسرعة فائقة:' : 'Golden speed tip:'}</span>
                    <p className="leading-relaxed">
                      {lang === 'ar'
                        ? 'لرفع الفيديوهات من الموبايل بسرعة البرق، يُنصح دائماً بأن لا تزيد مدة الفيديو عن 15 ثانية وأن يكون حجمه صغيراً. يمكنك ضغطه في ثوانٍ بمجرد إرساله لنفسك على الواتساب ثم حفظه، حيث يقوم واتساب بضغط الفيديوهات تلقائياً لنسبة تزيد عن 90% مع الحفاظ على وضوحها التام!'
                        : 'For lightning-fast mobile uploads, keep video under 15 seconds. You can instantly compress it by sending it to yourself on WhatsApp first and saving it; WhatsApp automatically compresses videos by over 90% while keeping excellent clarity!'}
                    </p>
                  </div>
                )}

              </div>

              
              <div className="mt-4 p-4 rounded-xl bg-red-50 dark:bg-red-950/20 border border-red-300 dark:border-red-500/30">
                <div className="flex items-start gap-2">
                  <ShieldCheck className="h-5 w-5 text-red-500 mt-0.5 shrink-0" />
                  <div className="text-xs text-red-600 dark:text-red-400 font-bold leading-relaxed">
                    {lang === 'ar' ? (
                      <>
                        <p className="text-red-600 dark:text-red-500 font-black mb-1">⚠️ تحذير أمني هام:</p>
                        <p>غير مسموح بإضافة روابط خارجية للصور أو الفيديوهات. يجب رفع الملفات مباشرة من جهازك.</p>
                        <p className="mt-1">يقوم النظام الآلي بفحص جميع الملفات المرفوعة بدقة. يُمنع منعاً باتاً رفع أي ملفات تحتوي على فيروسات، برمجيات خبيثة، أو أكواد ضارة (باتشات). في حال اكتشاف أي مخالفة، سيتم حظر حسابك نهائياً واتخاذ الإجراءات القانونية.</p>
                      </>
                    ) : (
                      <>
                        <p className="text-red-600 dark:text-red-500 font-black mb-1">⚠️ SECURITY WARNING:</p>
                        <p>External media links are not allowed. You must upload files directly from your device.</p>
                        <p className="mt-1">Our automated system rigorously scans all uploaded files. It is strictly prohibited to upload any files containing viruses, malware, or malicious code (patches). Any violation will result in a permanent account ban and legal action.</p>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Visual Media Preview */}
              {mediaUrl && (
                <div className="mt-3 relative rounded-2xl overflow-hidden border border-amber-300 dark:border-amber-500/30 bg-white dark:bg-neutral-900/90 p-2 shadow-xl">
                  <div className="text-[11px] font-mono text-[#78101F] dark:text-amber-400 mb-2 flex items-center justify-between px-1">
                    <span>{lang === 'ar' ? '👁️ معاينة الوسائط المختارة:' : '👁️ Media Preview:'}</span>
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

          {/* Dance styles are only relevant to explicitly compatible subcategories. */}
          {shouldShowDanceStyles && <div className="space-y-4 border-t border-amber-200/60 dark:border-white/10 pt-6">
            <h4 className="text-sm font-bold text-[#78101F] dark:text-amber-400 font-mono tracking-wider uppercase">
              {lang === 'ar' ? 'أنماط الرقص (اختياري)' : 'Dance Styles (Optional)'}
            </h4>
            <div className="bg-white dark:bg-neutral-950/60 p-4 sm:p-5 rounded-2xl border border-neutral-200 dark:border-neutral-800/80 space-y-2 shadow-sm">
              <label className="block text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                {lang === 'ar' ? 'اختر نمط أو أكثر لسهولة تصنيف الإعلان والوصول إليه:' : 'Select one or more styles for easy filtering:'}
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
            <h4 className="text-sm font-bold text-[#78101F] dark:text-amber-400 font-mono tracking-wider uppercase">
              {isFreeAd ? (lang === 'ar' ? '4. الموعد والمكان' : '4. Date & Venue') : (lang === 'ar' ? '5. الموعد، التذاكر، والموقع' : '5. Date, Tickets & Venue')}
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-neutral-800 dark:text-neutral-300 mb-1.5 flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-[#78101F] dark:text-amber-400" />
                  <span>{lang === 'ar' ? 'تاريخ الفعالية — اختره من التقويم' : 'Event Date — choose it from the calendar'}</span>
                </label>
                <input
                  type="date"
                  value={eventDate}
                  onChange={e => setEventDate(e.target.value)}
                  className={`w-full rounded-xl border ${mapsUrlError ? 'border-red-500 bg-red-950/20' : 'border-neutral-200 bg-white text-neutral-900 focus:border-[#78101F] dark:border-neutral-800 dark:bg-neutral-950 dark:text-white dark:focus:border-amber-500'} py-3 px-4 text-xs sm:text-sm font-mono outline-none transition-colors shadow-inner`}
                />
              </div>
              <EventStartTimeField lang={lang} value={eventStartTime} onChange={setEventStartTime} />
              {!isFreeAd && (
              <div>
                <label className="block text-xs font-semibold text-neutral-800 dark:text-neutral-300 mb-1.5 flex items-center gap-1.5">
                  <DollarSign className="h-3.5 w-3.5 text-[#78101F] dark:text-amber-400" />
                  <span>{lang === 'ar' ? 'سعر التذكرة / الاشتراك (اختياري)' : 'Ticket / Course Price (Optional)'}</span>
                </label>
                {contentLangMode === 'both' ? (
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={priceAr}
                      onChange={e => setPriceAr(e.target.value)}
                      placeholder={lang === 'ar' ? 'اختياري — اتركه فارغًا إذا لا يوجد سعر' : 'Optional — leave blank if there is no price'}
                      className="w-full rounded-xl border border-neutral-200 bg-white text-neutral-900 focus:border-[#78101F] dark:border-neutral-800 dark:bg-neutral-950 dark:text-white dark:focus:border-amber-500 py-3 px-3 text-xs sm:text-sm font-mono placeholder-neutral-400 dark:placeholder-neutral-600 outline-none"
                    />
                    <input
                      type="text"
                      value={priceEn}
                      onChange={e => setPriceEn(e.target.value)}
                      placeholder={lang === 'ar' ? 'اختياري — اتركه فارغًا إذا لا يوجد سعر' : 'Optional — leave blank if there is no price'}
                      className="w-full rounded-xl border border-neutral-200 bg-white text-neutral-900 focus:border-[#78101F] dark:border-neutral-800 dark:bg-neutral-950 dark:text-white dark:focus:border-amber-500 py-3 px-3 text-xs sm:text-sm font-mono outline-none"
                    />
                  </div>
                ) : contentLangMode === 'ar' ? (
                  <input
                    type="text"
                    value={priceAr}
                    onChange={e => setPriceAr(e.target.value)}
                    placeholder={lang === 'ar' ? 'اختياري — اتركه فارغًا إذا لا يوجد سعر' : 'Optional — leave blank if there is no price'}
                    className="w-full rounded-xl border border-neutral-200 bg-white text-neutral-900 focus:border-[#78101F] dark:border-neutral-800 dark:bg-neutral-950 dark:text-white dark:focus:border-amber-500 py-3 px-4 text-xs sm:text-sm font-mono outline-none"
                  />
                ) : (
                  <input
                    type="text"
                    value={priceEn}
                    onChange={e => setPriceEn(e.target.value)}
                    placeholder={lang === 'ar' ? 'اختياري — اتركه فارغًا إذا لا يوجد سعر' : 'Optional — leave blank if there is no price'}
                    className="w-full rounded-xl border border-neutral-200 bg-white text-neutral-900 focus:border-[#78101F] dark:border-neutral-800 dark:bg-neutral-950 dark:text-white dark:focus:border-amber-500 py-3 px-4 text-xs sm:text-sm font-mono outline-none"
                  />
                )}
              </div>
              )}
            </div>

            {/* Special Expiration Notice Box */}
            <div className="rounded-2xl bg-amber-50 border border-amber-200 dark:bg-amber-500/10 dark:border-amber-500/30 p-4 flex items-start gap-3">
              <Clock className="h-5 w-5 text-[#78101F] dark:text-amber-400 shrink-0 mt-0.5 animate-pulse" />
              <div className="text-xs space-y-1">
                <span className="font-bold text-[#78101F] dark:text-amber-300 block">
                  {lang === 'ar' ? '⚡ قاعدة انتهاء ظهور الإعلان:' : '⚡ Ad Auto-Expiration Rule:'}
                </span>
                <p className="text-neutral-800 dark:text-neutral-300 leading-relaxed font-medium">
                  {lang === 'ar' 
                    ? `ينتهي ظهور هذا الإعلان في مساء يوم الحدث الموافق (${formatExpirationNotice()}) أو بانتهاء مدة الاشتراك المحجوزة أيهما أقرب.`
                    : `This ad will expire on the evening of the event date (${formatExpirationNotice()}) or at the end of your booked subscription duration.`}
                </p>
              </div>
            </div>

            <div className={`grid grid-cols-1 ${contentLangMode === 'both' ? 'sm:grid-cols-2' : ''} gap-4 pt-2`}>
              {(contentLangMode === 'ar' || contentLangMode === 'both') && (
                <div>
                  <label className="block text-xs font-semibold text-neutral-800 dark:text-neutral-300 mb-1.5 flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-[#78101F] dark:text-amber-400" />
                    <span>{lang === 'ar' ? 'اسم المكان / الأستوديو (بالعربية)' : 'Venue Name (Arabic)'}</span>
                  </label>
                  <input
                    type="text"
                    value={locationNameAr}
                    onChange={e => setLocationNameAr(e.target.value)}
                    placeholder={lang === 'ar' ? 'مثال: استوديو الرقص - الزمالك' : 'e.g. Dance Studio - Zamalek'}
                    className="w-full rounded-xl border border-neutral-200 bg-white text-neutral-900 focus:border-[#78101F] dark:border-neutral-800 dark:bg-neutral-950 dark:text-white dark:focus:border-amber-500 py-3 px-4 text-xs sm:text-sm outline-none"
                  />
                </div>
              )}
              {(contentLangMode === 'en' || contentLangMode === 'both') && (
                <div>
                  <label className="block text-xs font-semibold text-neutral-800 dark:text-neutral-300 mb-1.5 flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-[#78101F] dark:text-amber-400" />
                    <span>{lang === 'ar' ? 'اسم المكان / الأستوديو (بالإنجليزية)' : 'Venue Name (English)'}</span>
                  </label>
                  <input
                    type="text"
                    value={locationNameEn}
                    onChange={e => setLocationNameEn(e.target.value)}
                    placeholder={lang === 'ar' ? 'مثال: Dance Studio - Zamalek' : 'e.g. Dance Studio - Zamalek'}
                    className="w-full rounded-xl border border-neutral-200 bg-white text-neutral-900 focus:border-[#78101F] dark:border-neutral-800 dark:bg-neutral-950 dark:text-white dark:focus:border-amber-500 py-3 px-4 text-xs sm:text-sm outline-none"
                  />
                </div>
              )}
            </div>

            <div className={`grid grid-cols-1 ${contentLangMode === 'both' ? 'sm:grid-cols-2' : ''} gap-4 pt-2`}>
              {(contentLangMode === 'ar' || contentLangMode === 'both') && (
                <div>
                  <label className="block text-xs font-semibold text-neutral-800 dark:text-neutral-300 mb-1.5 flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-[#78101F] dark:text-amber-400" />
                    <span>{lang === 'ar' ? 'العنوان بالتفصيل (بالعربية)' : 'Detailed Address (Arabic)'}</span>
                  </label>
                  <input
                    type="text"
                    value={addressAr}
                    onChange={e => setAddressAr(e.target.value)}
                    placeholder={lang === 'ar' ? 'مثال: العين السخنة، البحر الأحمر' : 'e.g. Ain Sokhna, Red Sea'}
                    className="w-full rounded-xl border border-neutral-200 bg-white text-neutral-900 focus:border-[#78101F] dark:border-neutral-800 dark:bg-neutral-950 dark:text-white dark:focus:border-amber-500 py-3 px-4 text-xs sm:text-sm outline-none"
                  />
                </div>
              )}
              {(contentLangMode === 'en' || contentLangMode === 'both') && (
                <div>
                  <label className="block text-xs font-semibold text-neutral-800 dark:text-neutral-300 mb-1.5 flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-[#78101F] dark:text-amber-400" />
                    <span>{lang === 'ar' ? 'العنوان بالتفصيل (بالإنجليزية)' : 'Detailed Address (English)'}</span>
                  </label>
                  <input
                    type="text"
                    value={addressEn}
                    onChange={e => setAddressEn(e.target.value)}
                    placeholder={lang === 'ar' ? 'مثال: Ain Sokhna, Red Sea' : 'e.g. Ain Sokhna, Red Sea'}
                    className="w-full rounded-xl border border-neutral-200 bg-white text-neutral-900 focus:border-[#78101F] dark:border-neutral-800 dark:bg-neutral-950 dark:text-white dark:focus:border-amber-500 py-3 px-4 text-xs sm:text-sm outline-none"
                  />
                </div>
              )}
            </div>

            <div className={`grid grid-cols-1 ${contentLangMode === 'both' ? 'sm:grid-cols-2' : ''} gap-4 pt-2`}>
              {(contentLangMode === 'ar' || contentLangMode === 'both') && (
                <div>
                  <label className="block text-xs font-semibold text-[#78101F] dark:text-amber-400 mb-1.5 flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-[#78101F] dark:text-amber-400" />
                    <span>{lang === 'ar' ? '📍 المحافظة (بالعربية) - مثل: القاهرة' : 'Governorate (Arabic)'}</span>
                  </label>
                  <input
                    type="text"
                    value={governorateAr}
                    onChange={e => setGovernorateAr(e.target.value)}
                    placeholder="مثال: القاهرة"
                    className="w-full rounded-xl border border-neutral-200 bg-white text-neutral-900 focus:border-[#78101F] dark:border-neutral-800 dark:bg-neutral-950 dark:text-white dark:focus:border-amber-400 py-3 px-4 text-xs sm:text-sm outline-none"
                  />
                </div>
              )}
              {(contentLangMode === 'en' || contentLangMode === 'both') && (
                <div>
                  <label className="block text-xs font-semibold text-[#78101F] dark:text-amber-400 mb-1.5 flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-[#78101F] dark:text-amber-400" />
                    <span>{lang === 'ar' ? '📍 المحافظة (بالإنجليزية)' : 'Governorate (English)'}</span>
                  </label>
                  <input
                    type="text"
                    value={governorateEn}
                    onChange={e => setGovernorateEn(e.target.value)}
                    placeholder="e.g. Cairo"
                    className="w-full rounded-xl border border-neutral-200 bg-white text-neutral-900 focus:border-[#78101F] dark:border-neutral-800 dark:bg-neutral-950 dark:text-white dark:focus:border-amber-400 py-3 px-4 text-xs sm:text-sm outline-none"
                  />
                </div>
              )}
            </div>

            <div className={`grid grid-cols-1 ${contentLangMode === 'both' ? 'sm:grid-cols-2' : ''} gap-4 pt-2`}>
              {(contentLangMode === 'ar' || contentLangMode === 'both') && (
                <div>
                  <label className="block text-xs font-semibold text-[#78101F] dark:text-amber-400 mb-1.5 flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-[#78101F] dark:text-amber-400" />
                    <span>{lang === 'ar' ? '📍 المنطقة / الحي (بالعربية) - مثل: الزمالك' : 'Area / District (Arabic)'}</span>
                  </label>
                  <input
                    type="text"
                    value={areaAr}
                    onChange={e => setAreaAr(e.target.value)}
                    placeholder="مثال: الزمالك"
                    className="w-full rounded-xl border border-neutral-200 bg-white text-neutral-900 focus:border-[#78101F] dark:border-neutral-800 dark:bg-neutral-950 dark:text-white dark:focus:border-amber-400 py-3 px-4 text-xs sm:text-sm outline-none"
                  />
                </div>
              )}
              {(contentLangMode === 'en' || contentLangMode === 'both') && (
                <div>
                  <label className="block text-xs font-semibold text-[#78101F] dark:text-amber-400 mb-1.5 flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-[#78101F] dark:text-amber-400" />
                    <span>{lang === 'ar' ? '📍 المنطقة / الحي (بالإنجليزية)' : 'Area / District (English)'}</span>
                  </label>
                  <input
                    type="text"
                    value={areaEn}
                    onChange={e => setAreaEn(e.target.value)}
                    placeholder="e.g. Zamalek"
                    className="w-full rounded-xl border border-neutral-200 bg-white text-neutral-900 focus:border-[#78101F] dark:border-neutral-800 dark:bg-neutral-950 dark:text-white dark:focus:border-amber-400 py-3 px-4 text-xs sm:text-sm outline-none"
                  />
                </div>
              )}
            </div>

            <div className="pt-2">
              <label className="block text-xs font-semibold text-neutral-800 dark:text-neutral-300 mb-1.5 flex items-center gap-1.5">
                <Compass className="h-3.5 w-3.5 text-[#78101F] dark:text-amber-400 animate-pulse" />
                <span>{lang === 'ar' ? 'رابط موقع جوجل ماب (Google Maps Link)' : 'Google Maps Location Link'}</span>
              </label>
              <input
                type="url"
                value={googleMapsUrl}
                onChange={e => setGoogleMapsUrl(e.target.value)}
                placeholder={lang === 'ar' ? 'ضع هنا رابط موقع الحدث من خرائط جوجل ماب' : 'Paste Google Maps location link here'}
                className={`w-full rounded-xl border ${mapsUrlError ? 'border-red-500 bg-red-950/20 text-red-500' : 'border-neutral-200 bg-white text-neutral-900 focus:border-[#78101F] dark:border-neutral-800 dark:bg-neutral-950 dark:text-white dark:focus:border-amber-500'} py-3 px-4 text-xs sm:text-sm font-mono outline-none transition-colors shadow-inner`}
              />
              {mapsUrlError && (
                <p className="mt-2 text-xs font-bold text-red-500 flex items-center gap-1">
                  <AlertCircle className="h-3.5 w-3.5" />
                  {lang === 'ar' ? 'هذا الرابط غير صحيح. يجب أن يكون رابطاً رسمياً من خرائط جوجل.' : 'Invalid link. Must be an official Google Maps link.'}
                </p>
              )}
              <p className="mt-1.5 text-[11px] text-neutral-600 dark:text-neutral-400 leading-relaxed font-sans">
                {lang === 'ar'
                  ? '💡 انسخ رابط الموقع الجغرافي من تطبيق Google Maps وضعه هنا، ليتيح للزوار الانتقال الفوري لمكانك بضغطة زر واحدة!'
                  : '💡 Simply copy and paste the Google Maps location share link here, so attendees can navigate to your event instantly!'}
              </p>
            </div>

            <div className="pt-2 space-y-4">
              {!isFreeAd && <>
              <div>
                <label className="block text-xs font-semibold text-neutral-800 dark:text-neutral-300 mb-1.5 flex items-center gap-1.5">
                  <UserCheck className="h-3.5 w-3.5 text-[#78101F] dark:text-amber-400" />
                  <span>{lang === 'ar' ? 'اسم المنظم أو الجهة المنظمة' : 'Organizer / Academy Name'}</span>
                </label>
                <input
                  type="text"
                  value={organizerName}
                  onChange={e => setOrganizerName(e.target.value)}
                  placeholder={lang === 'ar' ? 'أدخل اسم المنظم أو الأكاديمية...' : 'e.g. DWM Dance Academy'}
                  className="w-full rounded-xl border border-neutral-200 bg-white text-neutral-900 focus:border-[#78101F] dark:border-neutral-800 dark:bg-neutral-950 dark:text-white dark:focus:border-amber-500 py-3 px-4 text-xs sm:text-sm outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-neutral-800 dark:text-neutral-300 mb-1.5 flex items-center gap-1.5">
                    <Phone className="h-3.5 w-3.5 text-[#78101F] dark:text-amber-400" />
                    <span>{lang === 'ar' ? 'رقم الهاتف للاستفسار' : 'Contact Phone'}</span>
                  </label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={e => setPhone(e.target.value)}
                    placeholder={lang === 'ar' ? 'مثال: 01012345678' : 'e.g. +20 101 234 5678'}
                    dir="ltr"
                    className="w-full rounded-xl border border-neutral-200 bg-white text-neutral-900 focus:border-[#78101F] dark:border-neutral-800 dark:bg-neutral-950 dark:text-white dark:focus:border-amber-500 py-3 px-4 text-xs sm:text-sm font-mono outline-none text-left"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-neutral-800 dark:text-neutral-300 mb-1.5 flex items-center gap-1.5">
                    <Phone className="h-3.5 w-3.5 text-green-500 dark:text-green-400" />
                    <span>{lang === 'ar' ? 'رقم الواتساب للحجز المباشر' : 'WhatsApp Number'}</span>
                  </label>
                  <input
                    type="tel"
                    value={whatsapp}
                    onChange={e => setWhatsapp(e.target.value)}
                    placeholder={lang === 'ar' ? 'مثال: 01012345678' : 'e.g. +20 101 234 5678'}
                    dir="ltr"
                    className="w-full rounded-xl border border-neutral-200 bg-white text-neutral-900 focus:border-[#78101F] dark:border-neutral-800 dark:bg-neutral-950 dark:text-white dark:focus:border-amber-500 py-3 px-4 text-xs sm:text-sm font-mono outline-none text-left"
                  />
                </div>
              </div>

              </>}
              {/* Views Count Privacy Setting - only for unlocked admin editing an existing ad */}
          {editingEvent && (user?.isAdmin || user?.email === 'waelvts@gmail.com') && isAdminUnlocked && (
              <div className="pt-2">
                <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/80 dark:bg-neutral-900/50 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <label className="text-xs sm:text-sm font-bold text-neutral-900 dark:text-white flex items-center gap-2">
                      <Eye className="h-4 w-4 text-blue-500 shrink-0" />
                      <span>{lang === 'ar' ? 'إظهار زر وعدد المشاهدات لجمهور التطبيق' : 'Show Views Count Button to App Users'}</span>
                    </label>
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400 leading-relaxed max-w-xl">
                      {lang === 'ar'
                        ? 'عند التفعيل (ON)، سيظهر زر وعداد المشاهدات لجميع مستخدمي التطبيق على بطاقة الإعلان. عند الإيقاف (OFF)، سيتم إخفاء العداد عن الجمهور وسيبقى متاحاً لك وللإدارة فقط.'
                        : 'When ON, the views counter badge is shown to all users on your ad card. When OFF, it is hidden from the public and visible only to you and the admin.'}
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
            <h4 className="text-sm font-bold text-[#78101F] dark:text-amber-400 font-mono tracking-wider uppercase flex items-center justify-between">
              <span>{lang === 'ar' ? '6. نظام ومدة الاشتراك (Ad Subscription Plan)' : '6. Ad Subscription Plan'}</span>
              <span className="text-xs text-neutral-500 dark:text-neutral-400 font-sans font-normal">
                {lang === 'ar' ? 'أقل مدة اشتراك أسبوع (7 أيام)' : 'Min. 1 Week (7 Days)'}
              </span>
            </h4>

            <div className="rounded-3xl bg-white dark:bg-neutral-950/90 border border-neutral-200 dark:border-neutral-800 p-5 sm:p-6 space-y-5 shadow-sm">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <label className="block text-xs sm:text-sm font-bold text-neutral-900 dark:text-white mb-1">
                    {lang === 'ar' ? `اختر مدة اشتراك الإعلان (${adType === 'vip' ? 'مميز' : 'عادي'}) (بالأيام):` : `Select Ad Duration (${adType === 'vip' ? 'VIP' : 'Standard'}) (in Days):`}
                  </label>
                  <p className="text-xs text-neutral-600 dark:text-neutral-400">
                    {(lang === 'ar'
                          ? `الأسبوع الأول 7 أيام بقيمة ${pricing.basePrice} ج.م، وكل يوم إضافي بزيادة ${pricing.extraDayRate} ج.م`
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
                      setSubscriptionDays(subscriptionDays + 1);
                    }}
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
                  <span>{lang === 'ar' ? 'إجمالي قيمة اشتراك الإعلان:' : 'Total Ad Subscription Fee:'}</span>
                  <span className="font-mono bg-amber-500/10 border border-amber-500/30 text-[#78101F] dark:bg-amber-500/15 dark:border-amber-500/30 dark:text-amber-400 px-3 py-1 rounded-xl">
                    {pricing.total} {lang === 'ar' ? 'جنيه مصري (EGP)' : 'EGP'}
                  </span>
                </div>
              </div>
            </div>
          </div>
          )}
          {/* Optional marketer attribution for paid ad submissions. */}
          {!editingEvent && !isFreeAd && (
            <div className="space-y-3 border-t border-amber-200/60 dark:border-white/10 pt-6">
              <div className="rounded-3xl border border-emerald-500/25 bg-emerald-500/5 p-5 sm:p-6 shadow-sm">
                <div className="flex items-start gap-3">
                  <Tag className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <div className="min-w-0 flex-1">
                    <label htmlFor="marketer-code" className="block text-sm font-black text-neutral-900 dark:text-white">
                      {lang === 'ar' ? 'هل لديك كود مسوق؟ (اختياري)' : 'Do you have a marketer code? (Optional)'}
                    </label>
                    <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                      {lang === 'ar' ? 'اترك الخانة فارغة إذا لم يكن لديك كود، وستكمل إضافة الإعلان بصورة طبيعية.' : 'Leave this empty if you do not have a code; your ad submission will continue normally.'}
                    </p>
                    <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                      <input
                        id="marketer-code"
                        type="text"
                        value={marketerCodeInput}
                        onChange={(event) => {
                          const value = event.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 32);
                          setMarketerCodeInput(value);
                          setVerifiedMarketer(null);
                          setMarketerCodeStatus('idle');
                        }}
                        placeholder={lang === 'ar' ? 'مثال: MKT-ABC123' : 'Example: MKT-ABC123'}
                        autoComplete="off"
                        dir="ltr"
                        className="h-12 min-w-0 flex-1 rounded-xl border border-neutral-200 bg-white px-4 font-mono text-sm font-black tracking-wider text-neutral-900 outline-none focus:border-emerald-500 dark:border-neutral-700 dark:bg-neutral-950 dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          const code = marketerCodeInput.trim().toUpperCase();
                          if (!code) return;
                          setMarketerCodeStatus('checking');
                          try {
                            const result = await validateMarketerCode(code);
                            setVerifiedMarketer({ code: result.code, marketerId: result.marketerId });
                            setMarketerCodeStatus('valid');
                          } catch {
                            setVerifiedMarketer(null);
                            setMarketerCodeStatus('invalid');
                          }
                        }}
                        disabled={!marketerCodeInput.trim() || marketerCodeStatus === 'checking'}
                        className="h-12 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 text-xs font-black text-emerald-700 hover:bg-emerald-500/20 disabled:cursor-wait disabled:opacity-60 dark:border-emerald-500/30 dark:text-emerald-300 dark:hover:bg-emerald-500/20"
                      >
                        {marketerCodeStatus === 'checking'
                          ? (lang === 'ar' ? 'جارٍ التحقق...' : 'Checking...')
                          : (lang === 'ar' ? 'تحقق من الكود' : 'Verify code')}
                      </button>
                      {marketerCodeInput && (
                        <button
                          type="button"
                          onClick={() => {
                            setMarketerCodeInput('');
                            setVerifiedMarketer(null);
                            setMarketerCodeStatus('idle');
                          }}
                          className="h-12 rounded-xl border border-neutral-300 px-4 text-xs font-black text-neutral-600 hover:bg-neutral-100 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800"
                        >
                          {lang === 'ar' ? 'مسح الكود' : 'Clear code'}
                        </button>
                      )}
                    </div>
                    {marketerCodeStatus === 'checking' && <p className="mt-2 text-xs font-bold text-amber-600 dark:text-amber-400">{lang === 'ar' ? 'جارٍ التحقق من الكود...' : 'Checking code...'}</p>}
                    {marketerCodeStatus === 'valid' && <p className="mt-2 text-xs font-bold text-emerald-600 dark:text-emerald-400">✓ {lang === 'ar' ? 'كود المسوق فعال.' : 'Marketer code is active.'}</p>}
                    {marketerCodeStatus === 'invalid' && <p className="mt-2 text-xs font-bold text-red-600 dark:text-red-400">{lang === 'ar' ? 'الكود غير صحيح أو المسوق غير نشط. امسح الكود للمتابعة بدونه.' : 'The code is invalid or inactive. Clear it to continue without a code.'}</p>}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Ad Placement Number & Ad Identifier - Admin Only */}
          {editingEvent && (user?.isAdmin || user?.email === 'waelvts@gmail.com') && isAdminUnlocked && (
            <div className="space-y-6 border-t border-amber-200/60 dark:border-white/5 pt-6 animate-fadeIn">
              <div className="flex items-center gap-2">
                <Lock className="h-4 w-4 text-[#78101F] dark:text-amber-500" />
                <h4 className="text-sm font-black text-[#78101F] dark:text-amber-400 font-mono tracking-wider uppercase">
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
                  {lang === 'ar' ? 'يُرسل الإعلان للإدارة للمراجعة قبل ظهوره للجمهور.' : 'Your ad is sent to the administration for review before it appears publicly.'}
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
                    if (isUploadingMedia || hasUrlViolation || mapsUrlError) return;
                    handleFinalPublish();
                  }}
                  disabled={isUploadingMedia || hasUrlViolation || mapsUrlError}
                  className={`w-full sm:w-auto min-w-[280px] rounded-2xl py-3 px-8 text-sm font-extrabold transition-all flex items-center justify-center gap-3 border ${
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
                    if (hasUrlViolation || mapsUrlError) return;
                    setCreateTab('preview');
                    setPreviewAlert(null);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  disabled={hasUrlViolation || mapsUrlError}
                  className={`w-full sm:w-auto min-w-[280px] rounded-2xl py-3 px-8 text-sm font-extrabold transition-all flex items-center justify-center gap-3 border ${
                    hasUrlViolation
                      ? 'hidden pointer-events-none'
                      : agreedToTerms
                      ? 'bg-gradient-to-r from-[#5B0813] via-[#78101F] to-[#5B0813] text-amber-300 hover:brightness-110 shadow-2xl border-amber-400/40 cursor-pointer'
                      : 'bg-neutral-800/80 text-neutral-500 border-neutral-700/60 cursor-not-allowed opacity-60'
                  }`}
                >
                  <Eye className={`h-5 w-5 shrink-0 ${'text-amber-300'}`} />
                  <span>
                    {lang === 'ar' ? 'معاينة الإعلان وتدقيق البيانات' : 'Preview Ad & Verify Details'}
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
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-6 bg-neutral-950/90 backdrop-blur-sm overflow-y-auto">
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
