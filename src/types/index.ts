export type DanceCategory = 'all' | 'party' | 'course' | 'trip' | 'exhibition' | 'services' | 'jobs';

export type AdContentLanguage = import('../../shared/adLanguage.js').AdContentLanguage;

export type DanceStyle = 
  | 'Salsa' 
  | 'Bachata' 
  | 'Kizomba' 
  | 'Merengue' 
  | 'Tango' 
  | 'Zouk' 
  | 'Cha-Cha' 
  | 'Reggaeton' 
  | 'Ballroom' 
  | 'Mix & Latin' 
  | 'Arabic & Oriental';

export const ALL_DANCE_STYLES: DanceStyle[] = [
  'Salsa',
  'Bachata',
  'Kizomba',
  'Merengue',
  'Tango',
  'Zouk',
  'Cha-Cha',
  'Reggaeton',
  'Ballroom',
  'Mix & Latin',
  'Arabic & Oriental'
];

export function getStyleLabel(style: string, lang: string = 'ar'): string {
  if (style === 'Arabic & Oriental') {
    return lang === 'ar' ? 'منوعات عربي و شرقى' : 'Arabic & Oriental';
  }
  return style;
}

export interface ContactInfo {
  phone: string;
  whatsapp: string;
  instagram?: string;
  organizerName: string;
}

export interface LocationInfo {
  nameAr: string;
  nameEn: string;
  addressAr: string;
  addressEn: string;
  googleMapsUrl: string;
  lat: number | null;
  lng: number | null;
  governorateAr?: string;
  governorateEn?: string;
  areaAr?: string;
  areaEn?: string;
}

export interface PricingConfig {
  vip: {
    basePrice: number;
    extraDayPrice: number;
    videoSurchargePercentage: number;
  };
  standard: {
    basePrice: number;
    extraDayPrice: number;
    videoSurchargePercentage: number;
  };
  free: {
    basePrice: number;
    extraDayPrice: number;
    videoSurchargePercentage: number;
  };
}

export interface TicketStaffMember {
  id: string;
  name: string;
  pin: string; // 4 digits
  gateNumber?: string;
  isActive: boolean;
  createdAt: string;
}

export interface SecurityStaffSettings {
  mode: 'anyone' | 'restricted';
  staffList: TicketStaffMember[]; // max 2 in free plan
}

export interface DanceEvent {
  edition?: string;
  editionExpired?: boolean;
  previewEdition?: string;
  previewLikesCount?: number;
  retiredEditions?: string[];
  previewRetiredEditions?: string[];
  editionCleanupPending?: boolean;
  previewCleanupPending?: boolean;
  id: string;
  contentLangMode?: AdContentLanguage;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  category: 'party' | 'course' | 'trip' | 'exhibition' | 'services' | 'jobs';
  subcategory?: string;
  styles: DanceStyle[];
  /** Optional phrases used by CityEve's internal search. */
  searchKeywords?: string[];
  mediaType: 'video' | 'image';
  mediaUrl: string;
  thumbnailUrl?: string;
  retiredMediaUrls?: string[];
  uploadDate: string; // ISO string e.g. "2026-07-01T10:00:00Z"
  adSubmissionId?: string;
  adMediaPolicyVersion?: 2;
  adExpiresAt?: string;
  adDurationDays?: number;
  adPurgeStarted?: boolean;
  renewalRequestId?: string | null;
  renewalFormSubmitted?: boolean;
  bookingOccurrenceId?: string;
  lifecycleVersion?: number;
  lifecycleDueAt?: string | null;
  lifecycleLeaseUntil?: string | null;
  lifecycleToken?: string;
  lifecycleIssue?: string | null;
  /** Compatibility fields on documents created before ad lifecycle version 2. */
  archiveSubmissionId?: string;
  archiveExpiresAt?: string;
  archivePurgeStarted?: boolean;
  archivedAt?: string;
  isArchived?: boolean;
  eventDate: string;  // ISO string e.g. "2026-07-15T21:00:00Z"
  eventStartTime?: string; // Optional HH:mm in Africa/Cairo
  eventEndDate?: string;
  eventEndTime?: string;
  endDate?: string; // Previously recorded end timestamp
  priceAr: string;
  priceEn: string;
  location: LocationInfo;
  contact: ContactInfo;
  likesCount: number;
  viewsCount?: number;
  showViewsCount?: boolean;
  /** Admin-granted permission for the ad owner to see the views counter. */
  showViewsCountToAdvertiser?: boolean;
  isFeatured?: boolean;
  isWeeklyPromo?: boolean;
  isExpiredBy15DaysRule?: boolean; // Calculated or manually overridden
  isEmpty?: boolean;
  isPaused?: boolean;
  advertiserPausedAt?: string | null;
  position?: number;
  adNumber?: string;
  adType?: 'vip' | 'standard' | 'free';
  eventRef?: number;
  staffSettings?: SecurityStaffSettings;
  showBookingButton?: boolean;
  adminBookingPrice?: number | null;
  bookingOriginalPrice?: number;
  offerDate?: string;
  offerTime?: string;
  offerEndsAt?: number;
  bookingSubtextAr?: string;
  bookingSubtextEn?: string;
  organizerId?: string;
  createdByAdmin?: boolean;
  creatorId?: string;
  creatorName?: string;
  /** Only approved/published events should be included in search engine sitemaps. */
  seoIndexable?: boolean;
  /** Required audit source for newly created event documents. */
  createdSource?: 'admin' | 'approved_submission';
}

export type AccountTier = 'free' | 'featured' | 'vip';
export type MarketerStatus = 'active' | 'paused' | 'inactive';
export type MarketerWalletStatus = 'active' | 'withdrawals_paused' | 'frozen' | 'closed';

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  phone: string;
  avatar: string;
  favoriteStyles: DanceStyle[];
  likedEventIds: string[];
  bookedEventIds: string[];
  isAdmin: boolean;
  createdAt: string;
  password?: string;
  isSuspended?: boolean;
  accountTier?: AccountTier;
  requestedTier?: AccountTier;
  accountReference?: string;
  isMarketer?: boolean;
  marketerStatus?: MarketerStatus;
  marketerCode?: string;
  marketerActivatedAt?: string;
  marketerUpdatedAt?: string;
  marketerStatusReason?: string;
  marketerStatusMessage?: string;
  marketerStatusChangedAt?: string;
  marketerWalletStatus?: MarketerWalletStatus;
  marketerWalletReason?: string;
  marketerWalletUpdatedAt?: string;
}

export interface NotificationItem {
  managedPush?: boolean;
  adminTarget?: { kind: 'change' | 'booking' | 'support' | 'ad'; key: string };
  id: string;
  publicAnnouncement?: boolean;
  contentLangMode?: AdContentLanguage;
  userId?: string;
  titleAr: string;
  titleEn: string;
  messageAr: string;
  messageEn: string;
  date: string;
  read: boolean;
  type: 'new_party' | 'course_alert' | 'trip' | 'system' | 'expiry_warning' | 'support_reply';
  relatedEventId?: string;
  targetEventId?: string;
  refNumber?: string;
}

export interface AdSubmission {
  id: string;
  eventRef?: number;
  invoiceNumber: string;
  adMediaPolicyVersion?: 2;
  advertiserId?: string;
  advertiserName: string;
  phone: string;
  titleAr: string;
  titleEn: string;
  descriptionAr?: string;
  descriptionEn?: string;
  category: 'party' | 'course' | 'trip' | 'exhibition' | 'services' | 'jobs';
  subcategory?: string;
  styles: DanceStyle[];
  /** Optional phrases used by CityEve's internal search. */
  searchKeywords?: string[];
  mediaType: 'image' | 'video';
  mediaUrl: string;
  thumbnailUrl?: string;
  retiredMediaUrls?: string[];
  amount?: number;
  pricing: {
    days: number;
    subtotal: number;
    videoSurcharge: number;
    total: number;
  };
  adType?: 'vip' | 'standard' | 'free';
  contentLangMode?: AdContentLanguage;
  receiptImage?: string;
  receiptUrl?: string;
  retiredReceiptUrls?: string[];
  termsAcceptance?: { version: string; acceptedAt: string };
  createdSource?: 'guest_submission' | 'user_submission' | 'admin';
  status: 'pending' | 'approved' | 'rejected' | 'archived';
  userRead?: boolean;
  submittedAt: string;
  reviewedAt?: string;
  rejectionPolicyVersion?: 1;
  rejectedAt?: string;
  rejectionDueAt?: string | null;
  rejectionReason?: string;
  rejectionFinal?: boolean;
  resubmissionCount?: number;
  rejectionPurgeStarted?: boolean;
  expiresAt?: string;
  archivedAt?: string;
  previousMediaUrl?: string;
  renewalCount?: number;
  /** Marks a pending submission that is requesting a renewal rather than a new ad. */
  renewalRequest?: boolean;
  mediaChangeRequest?: boolean;
  eventData?: Partial<DanceEvent>;
  staffSettings?: SecurityStaffSettings;
}

export interface AdRenewalDraft {
  submission: AdSubmission;
  event: DanceEvent;
}

export interface AdChangeRequest {
  id: string;
  advertiserId: string;
  targetId: string;
  requestType: 'edit' | 'renew' | 'republish' | 'reactivate';
  status: 'pending' | 'approved' | 'rejected';
  proposedData: Partial<AdSubmission>;
  renewalDetails?: boolean;
  submittedAt: string;
  reviewedAt?: string;
  reviewedBy?: string;
  reviewNote?: string;
}

export interface SupportMessage {
  id: string;
  refNumber: string;
  userId: string;
  userName: string;
  userEmail: string;
  userPhone: string;
  userAvatar?: string;
  message: string;
  status: 'pending' | 'replied';
  userRead?: boolean;
  replyText?: string;
  reply?: string;
  createdAt: string;
  repliedAt?: string;
}

export interface EventBooking {
  createdAt?: string;
  notes?: string;
  deletedFromBookingsAt?: string;
  id: string;
  eventId: string;
  bookingOccurrenceId?: string;
  bookingMode?: 'priced' | 'name_only';
  eventTitleAr: string;
  eventTitleEn: string;
  eventPrice: number;
  userId: string;
  userName: string;
  userPhone: string;
  numberOfIndividuals: number;
  totalAmount: number;
  originalTotalAmount?: number;
  marketingDiscountAmount?: number;
  receiptImage: string;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  marketerCode?: string;
  marketerId?: string;
  marketerRuleId?: string;
  marketerRuleReason?: string;
  marketerCommissionAmount?: number;
  commissionStatus?: 'none' | 'pending' | 'available' | 'reversed';
  commissionLedgerId?: string;
  marketingRuleSnapshot?: Record<string, unknown> | null;
  userRead?: boolean;
  refNumber: string;
  submittedAt: string;
  reviewedAt?: string;
  barcodeUrl?: string;
  accessCode?: string;
  specialCode?: string;
  confirmationLanguage?: 'ar' | 'en';
  discountAmount?: number;
  adminNotes?: string;
  eventDate?: string;
  attended?: boolean;
  attendedAt?: string;
  attendedByStaffName?: string;
  attendedByStaffPin?: string;
  attendedByGateNumber?: string;
  cancelledAt?: string;
}

export interface AppAssets {
  id?: string;
  app_icon_url?: string;
  app_logo_url?: string;
  app_hero_banner_url?: string;
  app_hero_banner_url_en?: string;
  app_hero_banner_mobile_url?: string;
  app_hero_banner_mobile_url_en?: string;
  appNameAr?: string;
  appNameEn?: string;
  whatsappSupport?: string;
  instagramUrl?: string;
  promoTitleAr?: string;
  promoTitleEn?: string;
  promoSubtitleAr?: string;
  promoSubtitleEn?: string;
  promoBadgeAr?: string;
  promoBadgeEn?: string;
}

export type Language = 'ar' | 'en';
export type ThemeMode = 'light' | 'dark' | 'system';
export type TabType = 'about_us' | 'explore' | 'parties' | 'courses' | 'trips' | 'profile' | 'create_ad' | 'admin' | 'edit_ad_admin' | 'verification' | 'ad_reports';
