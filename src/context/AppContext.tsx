import { showInterest } from '../lib/pushPrompt';
import { recordEventView } from '../lib/useViewCount';
import { watchAdminInbox } from '../lib/adminInboxRefresh';
import { applyReads, bellItems, hideFromBell, listenReads, receiptKey, saveReads } from '../lib/notificationReads';
import { isLocalQa } from '../lib/localQa';
import { adminApi, detachAdminDevice } from '../lib/adminAlerts';
import { requestedEventId, requestedLanguage } from '../utils/seoUrl';
import { adDisplayTier } from '../../shared/adPricing.js';
import { adLanguageForDisplay, eventSupportsLanguage, resolveEventLanguage } from '../../shared/adLanguage.js';
import { reserveAdReference } from '../lib/adChangeRequests';
import { adLifecycleVersion, adRenewalDeadline, getPublishedAdState, verifiedAdExpiry } from '../../shared/eventExpiry.js';
import { recordAdReportAction } from '../lib/adReporting';
import React, { createContext, useContext, useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { DanceCategory, DanceEvent, Language, NotificationItem, TabType, ThemeMode, UserProfile, SupportMessage, DanceStyle, EventBooking, AdSubmission, AccountTier } from '../types';
import { DEFAULT_NEUTRAL_AVATAR } from '../utils/avatars';
import confetti from 'canvas-confetti';
import {
  auth,
  getUserByEmailFromFirestore,
  subscribeToEvents,
  subscribeToNotifications,
  subscribeToSupportMessages,
  saveEventToFirestore,
  saveUserToFirestore,
  setEventFavorite,
  saveNotificationToFirestore,
  saveSupportMessageToFirestore,
  checkAndSeedEvents,
  countImagelessAds,
  logoutWithFirebase,
  updateAppAssets,
  subscribeToAppAssets,
  checkAndSeedPricingConfig,
  updatePricingConfigToFirestore,
  subscribeToPricingConfig, fetchPricingConfigOnce,
  DEFAULT_PRICING_CONFIG,
  logAnalyticsEvent,
  saveBookingToFirestore,
  createBookingToFirestore,
  subscribeToBookings,
  subscribeToAdSubmissions,
  deleteBookingFromFirestore,
} from '../lib/firebase';
import { PricingConfig } from '../types';
import { MODERN_FEATURED_EVENTS } from '../data/defaultEvents';
import { isNotificationForUser } from '../lib/liveNotifications';

const ACTIVE_TAB_STORAGE_KEY = 'cityeve:last-active-tab';
const RESTORABLE_TABS: TabType[] = ['explore', 'parties', 'courses', 'trips', 'profile', 'create_ad', 'admin', 'edit_ad_admin', 'verification'];
import { 
  subscribeUserToPush, 
  unsubscribeUserFromPush, 
  showTestNotification,
  showNotificationItem, 
  playNotificationChime,
  sendBroadcastPushNotification,
  deviceAlertsEnabled,
  pushPreferenceKey,
  pushPreferenceChanged,
  syncPushLanguage
} from '../lib/pushNotifications';

export type GuestAlertReason = 'contact' | 'post_ad' | 'book' | 'favorite' | 'scan_qr' | 'default';

interface AppContextType {
  lang: Language;
  setLang: (lang: Language) => void;
  theme: ThemeMode;
  setTheme: (theme: ThemeMode) => void;
  activeTab: TabType;
  setActiveTab: (tab: TabType) => void;
  adminSelectedUserId: string | null;
  setAdminSelectedUserId: (id: string | null) => void;
  selectedCategory: DanceCategory;
  setSelectedCategory: (cat: DanceCategory) => void;
  feedViewMode: 'modern' | 'classic';
  setFeedViewMode: (mode: 'modern' | 'classic') => void;
  events: DanceEvent[];
  activeEvents: DanceEvent[];
  adVisibilityNow: number;
  eventsVerified: boolean;
  user: UserProfile | null;
  loginUser: (name: string, email: string, avatar?: string, customId?: string, password?: string, accountTier?: AccountTier) => void | Promise<void>;
  logoutUser: () => void;
  updateUserFavorites: (styles: any[]) => void;
  updateUserAvatar: (avatar: string) => void;
  updateUserProfile: (name: string, phone: string, favoriteStyles: DanceStyle[], accountTier?: AccountTier) => void;
  toggleLikeEvent: (eventId: string, eventElement?: HTMLElement) => void;
  clearAllLikedEvents: () => void;
  bookTicket: (eventId: string) => void;
  addNewEvent: (newEv: Omit<DanceEvent, 'id' | 'likesCount' | 'uploadDate'>) => Promise<DanceEvent>;
  announcePublishedAd: (event: Pick<DanceEvent, 'id' | 'titleAr' | 'titleEn' | 'descriptionAr' | 'descriptionEn' | 'mediaUrl' | 'mediaType' | 'thumbnailUrl' | 'adType'>) => void;
  updateEvent: (updatedEv: DanceEvent, editSchedule?: boolean) => Promise<boolean>;
  togglePauseEvent: (eventId: string) => void;
  updateEventPosition: (eventId: string, position: number) => void;
  editingEvent: DanceEvent | null;
  setEditingEvent: (ev: DanceEvent | null) => void;
  selectedViewsEvent: DanceEvent | null;
  setSelectedViewsEvent: (ev: DanceEvent | null) => void;
  adReport: { event: DanceEvent; returnTab: TabType; scrollY: number } | null;
  openAdReport: (event: DanceEvent) => void;
  recordEventView: (eventId: string) => void;
  notifications: NotificationItem[];
  bellNotifications: NotificationItem[];
  dismissNotifications: (items: NotificationItem[]) => Promise<void>;
  setNotifications: React.Dispatch<React.SetStateAction<NotificationItem[]>>;
  activePushToast: NotificationItem | null;
  setActivePushToast: (item: NotificationItem | null) => void;
  triggerPushToast: (item: NotificationItem) => void;
  unreadCount: number;
  refreshAdminInbox: () => void;
  forgetRequestAlert: (id: string) => void;
  markAdminAlertRead: (key: string) => void;
  markNotificationRead: (item: NotificationItem) => Promise<void>;
  markAllNotificationsAsRead: () => void;
  pushEnabled: boolean;
  togglePushNotifications: () => void;
  openGuestAlert: (reason?: GuestAlertReason) => void;
  closeGuestAlert: () => void;
  guestAlertState: { isOpen: boolean; reason: GuestAlertReason };
  supportMessages: SupportMessage[];
  sendSupportMessage: (messageText: string) => Promise<{ refNumber: string; msgId: string }>;
  replyToSupportMessage: (msgId: string, replyText: string) => Promise<boolean>;
  openSupportModal: () => void;
  closeSupportModal: () => void;
  isSupportModalOpen: boolean;
  cleanUpDuplicateAds: () => Promise<number>;
  isAdminUnlocked: boolean;
  setIsAdminUnlocked: (val: boolean) => void;
  isAdminLockModalOpen: boolean;
  setIsAdminLockModalOpen: (val: boolean) => void;
  appAssets: any;
  updateBrandingAssets: (assets: any) => Promise<boolean>;
  pricingConfig: PricingConfig;
  updatePricingConfig: (config: PricingConfig) => Promise<boolean>;
  loadPricingConfig: () => Promise<void>;
  bookings: EventBooking[];
  userAdSubmissions: AdSubmission[];
  submitBooking: (bookingData: {
    eventId: string;
    bookingOccurrenceId?: string;
    eventTitleAr: string;
    eventTitleEn: string;
    bookingMode?: 'priced' | 'name_only';
    eventPrice: number;
    userName: string;
    userPhone: string;
    numberOfIndividuals: number;
    totalAmount: number;
    receiptImage: string;
    marketerCode?: string;
    eventDate?: string;
  }) => Promise<EventBooking | null>;
  approveBooking: (bookingId: string, barcodeUrl: string, accessCode: string, discountAmount: number, adminNotes?: string) => Promise<boolean>;
  rejectBooking: (bookingId: string, adminNotes?: string) => Promise<boolean>;
  deleteBooking: (bookingId: string) => Promise<boolean>;
  cancelBooking: (bookingId: string) => Promise<boolean>;
  deleteAllBookings: () => Promise<boolean>;
  selectedBookingEvent: DanceEvent | null;
  setSelectedBookingEvent: (event: DanceEvent | null) => void;
  customAlert: {
    isOpen: boolean;
    message: string;
    type: 'success' | 'error' | 'info';
  };
  triggerAlert: (msg: string) => void;
  closeCustomAlert: () => void;
  customConfirm: {
    isOpen: boolean;
    message: string;
    resolve: ((val: boolean) => void) | null;
  };
  triggerConfirm: (msg: string) => Promise<boolean>;
  isLoadingEvents: boolean;
  loadingEventsError: 'slow' | 'offline' | null;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

const STORAGE_KEYS = {
  EVENTS: 'dwm_events_v1',
  USER: 'dwm_user_v1',
  NOTIFICATIONS: 'dwm_notifs_v1',
  LANG: 'dwm_lang_v1',
  THEME: 'dwm_theme_v1',
  SUPPORT_MESSAGES: 'dwm_support_msgs_v1',
  FEED_VIEW_MODE: 'cityeve_feed_view_mode_v1'
};

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [preferredLang, setLangState] = useState<Language>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.LANG);
    return (saved === 'en' || saved === 'ar') ? saved : 'ar';
  });

  const [theme, setThemeState] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.THEME);
    return (saved === 'light' || saved === 'dark' || saved === 'system') ? saved : 'dark';
  });

  const [isAdminUnlocked, setIsAdminUnlocked] = useState(false);
  const [isAdminLockModalOpen, setIsAdminLockModalOpen] = useState(false);

  const [feedViewMode, setFeedViewModeState] = useState<'modern' | 'classic'>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.FEED_VIEW_MODE);
      if (saved === 'classic' || saved === 'modern') return saved;
    } catch (e) {}
    return 'classic';
  });

  const setFeedViewMode = (mode: 'modern' | 'classic') => {
    setFeedViewModeState(mode);
    try {
      localStorage.setItem(STORAGE_KEYS.FEED_VIEW_MODE, mode);
    } catch (e) {}
    logAnalyticsEvent(`view_mode_${mode}`);
  };

  const [activeTab, setActiveTab] = useState<TabType>(() => {
    try {
      const savedTab = localStorage.getItem(ACTIVE_TAB_STORAGE_KEY) as TabType | null;
      if (savedTab && RESTORABLE_TABS.includes(savedTab)) return savedTab;
    } catch (e) {}
    return 'explore';
  });
  const [adminSelectedUserId, setAdminSelectedUserId] = useState<string | null>(null);

  const handleSetActiveTab = useCallback((tab: TabType) => {
    setActiveTab(tab);
    logAnalyticsEvent(`tab_${tab}`);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(ACTIVE_TAB_STORAGE_KEY, activeTab);
    } catch (e) {}
  }, [activeTab]);

  // Automatically switch tab and close modal once unlocked to prevent race conditions
  useEffect(() => {
    if (isAdminUnlocked) {
      setActiveTab('admin');
      setIsAdminLockModalOpen(false);
    }
  }, [isAdminUnlocked]);

  const [selectedCategory, setSelectedCategory] = useState<DanceCategory>('all');
  const [pushEnabled, setPushEnabled] = useState<boolean>(() => {
    return localStorage.getItem(pushPreferenceKey) === 'true';
  });

  const [guestAlertState, setGuestAlertState] = useState<{ isOpen: boolean; reason: GuestAlertReason }>({
    isOpen: false,
    reason: 'default'
  });

  const openGuestAlert = (reason: GuestAlertReason = 'default') => {
    setGuestAlertState({ isOpen: true, reason });
  };

  const closeGuestAlert = () => {
    setGuestAlertState(prev => ({ ...prev, isOpen: false }));
  };

  const [customAlert, setCustomAlert] = useState<{
    isOpen: boolean;
    message: string;
    type: 'success' | 'error' | 'info';
  }>({
    isOpen: false,
    message: '',
    type: 'info'
  });

  const [customConfirm, setCustomConfirm] = useState<{
    isOpen: boolean;
    message: string;
    resolve: ((val: boolean) => void) | null;
  }>({
    isOpen: false,
    message: '',
    resolve: null
  });

  const triggerConfirm = (msg: string): Promise<boolean> => {
    return new Promise((resolve) => {
      setCustomConfirm({
        isOpen: true,
        message: msg,
        resolve: (val: boolean) => {
          resolve(val);
          setCustomConfirm({
            isOpen: false,
            message: '',
            resolve: null
          });
        }
      });
    });
  };

  const triggerAlert = (msg: string) => {
    let type: 'success' | 'error' | 'info' = 'info';
    const lowerMsg = msg.toLowerCase();
    if (
      msg.includes('✅') || 
      msg.includes('🎉') || 
      msg.includes('نجاح') || 
      msg.includes('بنجاح') || 
      msg.includes('تم ') || 
      lowerMsg.includes('success') || 
      lowerMsg.includes('done') || 
      lowerMsg.includes('saved') || 
      lowerMsg.includes('published')
    ) {
      type = 'success';
    } else if (
      msg.includes('❌') || 
      msg.includes('⚠️') || 
      msg.includes('فشل') || 
      msg.includes('خطأ') || 
      msg.includes('عذراً') || 
      lowerMsg.includes('fail') || 
      lowerMsg.includes('error') || 
      lowerMsg.includes('warn') || 
      lowerMsg.includes('invalid')
    ) {
      type = 'error';
    }
    setCustomAlert({
      isOpen: true,
      message: msg,
      type
    });
  };

  const closeCustomAlert = () => {
    setCustomAlert(prev => ({ ...prev, isOpen: false }));
  };

  useEffect(() => {
    const originalAlert = window.alert;
    window.alert = (msg: any) => {
      triggerAlert(String(msg));
    };
    return () => {
      window.alert = originalAlert;
    };
  }, []);

  // Events in state with fast LocalStorage fallback to eliminate cold-start loading delays
  const [events, setEvents] = useState<DanceEvent[]>(() => {
    try {
      const cached = localStorage.getItem('dwm_cached_events_v2');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {}
    return [];
  });
  const [landing, setLanding] = useState(() => ({
    eventId: typeof window === 'undefined' ? null : requestedEventId(),
    language: typeof window === 'undefined' ? null : requestedLanguage(),
  }));
  const landingEvent = landing.eventId ? events.find(event => event.id === landing.eventId) : undefined;
  const lang = landingEvent
    ? adLanguageForDisplay(landingEvent, landing.language ?? preferredLang)
    : landing.language ?? preferredLang;

  const [isLoadingEvents, setIsLoadingEvents] = useState<boolean>(() => {
    try {
      const cached = localStorage.getItem('dwm_cached_events_v2');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) return false;
      }
    } catch (e) {}
    return true;
  });
  const [loadingEventsError, setLoadingEventsError] = useState<'slow' | 'offline' | null>(null);

  const [editingEvent, setEditingEvent] = useState<DanceEvent | null>(null);

  // User state
  const [user, setUser] = useState<UserProfile | null>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.USER);
      if (saved !== null) {
        const parsed = JSON.parse(saved);
        if (parsed && parsed.avatar && parsed.avatar.includes('unsplash.com/photo-')) {
          parsed.avatar = DEFAULT_NEUTRAL_AVATAR;
        }
        return parsed;
      }
    } catch (e) {}
    return null;
  });

  // Notifications
  const [standardNotifications, setNotifications] = useState<NotificationItem[]>([]);
  const [notificationAuthUid, setNotificationAuthUid] = useState(auth.currentUser?.uid);
  const [adminItems, setAdminItems] = useState<NotificationItem[]>([]);
  const adminUid = user?.isAdmin && notificationAuthUid === user.id ? notificationAuthUid : undefined;
  const readOwner = user ? (notificationAuthUid === user.id ? user.id : undefined) : (notificationAuthUid ? undefined : null);
  const [receipts, setReceipts] = useState<{ owner: string | null; keys: Set<string> }>();
  useEffect(() => {
    setReceipts(undefined);
    if (readOwner === undefined) return;
    return listenReads(readOwner, keys => setReceipts({ owner: readOwner, keys }), () => {
      triggerAlert(lang === 'ar' ? 'تعذّرت مزامنة قراءة الإشعارات.' : 'Could not sync read status.');
    });
  }, [readOwner]);
  const rawNotifications = adminUid && adminItems.length
    ? [...adminItems.filter(n => n.userId === adminUid), ...standardNotifications].sort((a,b) => Date.parse(b.date) - Date.parse(a.date))
    : standardNotifications;
  const receiptKeys = receipts && receipts.owner === readOwner ? receipts.keys : undefined;
  const notifications = applyReads(rawNotifications, receiptKeys ?? new Set<string>());
  // Admin management must retain the full list, even for messages hidden from the admin's own bell.
  const bellNotifications = receiptKeys ? bellItems(notifications, receiptKeys)
    .filter(n => isNotificationForUser(n, user?.id, lang, user?.isAdmin)) : [];
  const dismissNotifications = async (items: NotificationItem[]) => {
    if (!readOwner || !receiptKeys) throw new Error('ACCOUNT_NOT_READY');
    const visible = new Set(bellNotifications.map(receiptKey));
    if (items.some(n => !visible.has(receiptKey(n)))) throw new Error('NOT_VISIBLE');
    await hideFromBell(readOwner, items);
  };
  const adminInbox = useRef<ReturnType<typeof watchAdminInbox> | null>(null);
  const refreshAdminInbox = useCallback(() => { void adminInbox.current?.openBell(); }, []);
  useEffect(() => {
    setAdminItems([]);
    if (!adminUid || isLocalQa) return;
    let cancelled = false;
    let since: string | undefined;
    const watcher = watchAdminInbox(async () => {
      try {
        const { items } = await adminApi('list', { since });
        if (cancelled || !items.length) return;
        const latest = items.map((n: NotificationItem) => ({
          ...n, userId: adminUid, read: localStorage.getItem('admin-read-' + adminUid + n.id) === '1'
        }));
        if (!since || latest[0].date > since) since = latest[0].date;
        setAdminItems(previous => Array.from(new Map([...previous, ...latest].map(n => [n.id, n])).values())
          .sort((a,b) => b.date.localeCompare(a.date)).slice(0, 50));
      } catch (error) {
        if (cancelled) return;
        const code = String(error);
        if (code.includes('ALERT_REQUEST_403') || code.includes('ALERT_REQUEST_401') || code.includes('LOGIN_REQUIRED')) {
          since = undefined;
          setAdminItems([]);
          if (code.includes('ALERT_REQUEST_403')) void detachAdminDevice().catch(() => {});
        }
        // Keep the existing cursor on transient failures instead of fetching all 50 again.
        throw error;
      }
    });
    adminInbox.current = watcher;
    return () => {
      cancelled = true;
      watcher.stop();
      adminInbox.current = null;
    };
  }, [adminUid]);
  const [activePushToast, setActivePushToast] = useState<NotificationItem | null>(null);
  const notificationViewer = useRef({ userId: user?.id, lang, isAdmin: user?.isAdmin === true });

  useEffect(() => {
    notificationViewer.current = { userId: user?.id, lang, isAdmin: user?.isAdmin === true };
    setActivePushToast(current => current && isNotificationForUser(current, user?.id, lang, user?.isAdmin) ? current : null);
  }, [user?.id, user?.isAdmin, lang]);

  const triggerPushToast = (item: NotificationItem) => {
    playNotificationChime();
    setActivePushToast(item);
  };

  // Support Messages & Modal
  const [supportMessages, setSupportMessages] = useState<SupportMessage[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.SUPPORT_MESSAGES);
      if (saved) return JSON.parse(saved);
    } catch (e) {}
    return [];
  });

  const [isSupportModalOpen, setIsSupportModalOpen] = useState(false);
  const openSupportModal = () => setIsSupportModalOpen(true);
  const closeSupportModal = () => setIsSupportModalOpen(false);

  const [bookings, setBookings] = useState<EventBooking[]>([]);
  const [userAdSubmissions, setUserAdSubmissions] = useState<AdSubmission[]>([]);
  const [selectedBookingEvent, setSelectedBookingEvent] = useState<DanceEvent | null>(null);
  const [selectedViewsEvent, setSelectedViewsEvent] = useState<DanceEvent | null>(null);
  const [adReport, setAdReport] = useState<AppContextType['adReport']>(null);
  const openAdReport = (event: DanceEvent) => {
    if (!user?.isAdmin) return;
    setAdReport({ event, returnTab: activeTab, scrollY: window.scrollY });
    setActiveTab('ad_reports');
    window.scrollTo(0, 0);
  };
  // App Assets / Branding state loaded from localStorage immediately, then synced with Firestore
  const [appAssets, setAppAssets] = useState<any>(() => {
    try {
      const cached = localStorage.getItem('cityeve_app_assets');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed && typeof parsed === 'object') {
          // Preload banner image if present in cache
          if (parsed.app_hero_banner_url) {
            const preloadImg = new Image();
            preloadImg.src = parsed.app_hero_banner_url;
          }
          return parsed;
        }
      }
    } catch (e) {
      // LocalStorage fallback
    }
    return {
      id: 'current_branding',
      app_icon_url: 'https://res.cloudinary.com/dynasmcaj/image/upload/fbyjfjq8equle5pl7kwz.png',
      app_logo_url: 'https://res.cloudinary.com/dynasmcaj/image/upload/v1785834025/r5uj8nyeht88n4wqdihq.png',
      appNameAr: 'CityEve',
      appNameEn: 'CityEve',
      whatsappSupport: '201012345678',
      instagramUrl: 'https://instagram.com/dancewithme_luxury',
      promoTitleAr: 'فيديو الأسبوع الحصري المميز VIP',
      promoTitleEn: 'EXCLUSIVE WEEKLY VIP FEATURED VIDEO',
      promoSubtitleAr: 'إعلان خاص',
      promoSubtitleEn: 'SPECIAL AD',
      promoBadgeAr: 'فيديو الأسبوع الحصري',
      promoBadgeEn: 'Weekly Featured Video'
    };
  });

  useEffect(() => {
    for (const link of document.querySelectorAll<HTMLLinkElement>('link[rel="icon"], link[rel="shortcut icon"], link[rel="apple-touch-icon"]')) {
      const isApple = link.rel === 'apple-touch-icon';
      const icon = isApple ? appAssets?.app_icon_url : (appAssets?.app_header_icon_url || appAssets?.app_icon_url);
      if (!icon || typeof icon !== 'string') continue;
      let sized: URL;
      try { sized = new URL(icon); } catch { continue; }
      if (sized.protocol !== 'https:') continue;
      const size = isApple ? 180 : 32;
      if (sized.hostname === 'res.cloudinary.com' && sized.pathname.includes('/image/upload/')) {
        sized.pathname = sized.pathname.replace('/image/upload/', '/image/upload/c_pad,b_transparent,w_' + size + ',h_' + size + ',f_png/');
      }
      link.href = sized.href;
      if (link.rel === 'icon' && 'caches' in window) {
        // Reuse the branding already loaded by the page for admin push notifications.
        void caches.open('cityeve-admin-binding').then(cache =>
          cache.put('/__admin_icon__', new Response(JSON.stringify({ icon })))
        ).catch(() => {});
      }
    }
  }, [appAssets?.app_icon_url, appAssets?.app_header_icon_url]);

  const [pricingConfig, setPricingConfig] = useState<PricingConfig>(DEFAULT_PRICING_CONFIG);

  const updateBrandingAssets = async (newAssets: any): Promise<boolean> => {
    // Freeze the legacy header image before the first install-icon-only change.
    // Existing documents remain compatible without a public database migration.
    const changes = { ...newAssets };
    if (changes.app_icon_url && !changes.app_header_icon_url && !appAssets?.app_header_icon_url) {
      changes.app_header_icon_url = appAssets?.app_icon_url || 'https://res.cloudinary.com/dynasmcaj/image/upload/fbyjfjq8equle5pl7kwz.png';
    }
    const success = await updateAppAssets(changes);
    if (success) {
      setAppAssets((prev: any) => {
        const updated = { ...prev, ...changes };
        try {
          localStorage.setItem('cityeve_app_assets', JSON.stringify(updated));
        } catch (e) {}
        return updated;
      });
    }
    return success;
  };

  
  const loadPricingConfig = async () => {
    const config = await fetchPricingConfigOnce();
    if (config) {
      setPricingConfig(config);
    }
  };

  const updatePricingConfig = async (newConfig: PricingConfig): Promise<boolean> => {
    const success = await updatePricingConfigToFirestore(newConfig);
    if (success) {
      setPricingConfig(newConfig);
    }
    return success;
  };

  useEffect(() => {
    const sync = (event: Event) => {
      const { userId, accountReference } = (event as CustomEvent).detail;
      setUser(previous => previous?.id === userId && previous && previous.accountReference !== accountReference
        ? { ...previous, accountReference } : previous);
    };
    window.addEventListener('cityeve-reference', sync);
    return () => window.removeEventListener('cityeve-reference', sync);
  }, []);

  // Save other state to localStorage whenever state changes

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(user));
    } catch (e) {}
  }, [user]);

  useEffect(() => {
    try {
      localStorage.removeItem(STORAGE_KEYS.NOTIFICATIONS);
    } catch (e) {}
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.SUPPORT_MESSAGES, JSON.stringify(supportMessages));
    } catch (e) {}
  }, [supportMessages]);

  useEffect(() => {
    const refresh = () => setPushEnabled(localStorage.getItem(pushPreferenceKey) === 'true');
    window.addEventListener(pushPreferenceChanged, refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener(pushPreferenceChanged, refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);

  useEffect(() => {
    syncPushLanguage(preferredLang).catch(error => console.warn('Push language sync failed:', error));
  }, [preferredLang]);

  // Connect to Firebase Firestore Database for real-time synchronization
  useEffect(() => {
    // Log app loads / page views
    logAnalyticsEvent('total_page_views');

    // Clean up stale events cache
    try {
      localStorage.removeItem(STORAGE_KEYS.EVENTS);
    } catch (e) {}

    // Track unique sessions per day using localStorage
    try {
      const todayStr = new Date().toISOString().split('T')[0];
      const lastSessionDate = localStorage.getItem('dwm_session_date');
      if (lastSessionDate !== todayStr) {
        localStorage.setItem('dwm_session_date', todayStr);
        logAnalyticsEvent('unique_sessions');
      }

      // Track PWA installs / standalone app usage
      const isStandalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone;
      if (isStandalone && !localStorage.getItem('dwm_pwa_tracked')) {
        localStorage.setItem('dwm_pwa_tracked', 'true');
        logAnalyticsEvent('pwa_installs');
      }
    } catch (e) {}

    // Track appinstalled browser event
    const handleAppInstalled = () => {
      try {
        localStorage.setItem('dwm_pwa_tracked', 'true');
        logAnalyticsEvent('pwa_installs');
      } catch (e) {}
    };
    window.addEventListener('appinstalled', handleAppInstalled);

    // 1. Check and seed initial data if Firestore database is empty
    checkAndSeedEvents([]);
    // Branding is read from the live snapshot only; never reset saved assets at startup.
    

    let isInitialLoad = true;
    let loadingTimeout = setTimeout(() => {
      setLoadingEventsError(!navigator.onLine ? 'offline' : 'slow');
    }, 8000);

    // 2. Subscribe to live events collection
    const unsubEvents = subscribeToEvents((liveEvents, verified) => {
      clearTimeout(loadingTimeout);
      const items = liveEvents || [];
      setEvents(items);
      setEventsVerified(verified);
      try {
        if (items.length > 0) {
          localStorage.setItem('dwm_cached_events_v2', JSON.stringify(items));
        }
      } catch (e) {}
      setIsLoadingEvents(false);
      setLoadingEventsError(null);
      
    });

    // 2b. Subscribe to live app assets collection
    const unsubAssets = subscribeToAppAssets((liveAssets) => {
      if (liveAssets) {
        setAppAssets(liveAssets);
        try {
          localStorage.setItem('cityeve_app_assets', JSON.stringify(liveAssets));
          if (liveAssets.app_hero_banner_url) {
            const preloadImg = new Image();
            preloadImg.src = liveAssets.app_hero_banner_url;
          }
        } catch (e) {}
      }
    });

    

    // 4. Subscribe to live support messages collection
    const unsubSupport = subscribeToSupportMessages((liveMsgs) => {
      setSupportMessages(liveMsgs || []);
    });

    // 5. Listen to Firebase Auth state changes for session persistence across reloads
    const unsubAuth = onAuthStateChanged(auth, async (firebaseUser) => {
      if (!firebaseUser) setIsAdminUnlocked(false);
      setNotificationAuthUid(firebaseUser?.uid);
      void detachAdminDevice(firebaseUser?.uid).catch(() => {});
      if (firebaseUser && firebaseUser.email) {
        const adminEmail = ((import.meta as any).env.VITE_ADMIN_EMAIL?.trim().toLowerCase()) || 'waelvts@gmail.com';
        const isUserAdmin = firebaseUser.email.trim().toLowerCase() === adminEmail;
        const existing = await getUserByEmailFromFirestore(firebaseUser.email);
        if (existing) {
          if (existing.isSuspended) {
            console.warn('Authenticated user is suspended. Signing out.');
            await logoutWithFirebase();
            setUser(null);
            try {
              localStorage.removeItem(STORAGE_KEYS.USER);
            } catch (e) {}
            alert(lang === 'ar' ? '⚠️ هذا الحساب معطل مؤقتاً من قبل الإدارة.' : '⚠️ This account is temporarily suspended by the administration.');
            return;
          }
          const updatedUser = { ...existing, isAdmin: isUserAdmin || existing.isAdmin };
          setUser(updatedUser);
          try {
            localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(updatedUser));
          } catch (e) {}
        } else {
          try {
            const saved = localStorage.getItem(STORAGE_KEYS.USER);
            if (saved) {
              const parsed = JSON.parse(saved);
              if (parsed && parsed.email?.toLowerCase() === firebaseUser.email.toLowerCase()) {
                if (parsed.isSuspended) {
                  await logoutWithFirebase();
                  setUser(null);
                  localStorage.removeItem(STORAGE_KEYS.USER);
                  return;
                }
                const updatedParsed = { ...parsed, isAdmin: isUserAdmin || parsed.isAdmin };
                setUser(updatedParsed);
              }
            }
          } catch (e) {}
        }
      } else {
        // If there's no active Firebase user, we DO NOT clear the localStorage session.
        // This is crucial in iframe environments (like AI Studio previews) where
        // Firebase Auth is often blocked from accessing third-party storage/IndexedDB,
        // and would otherwise repeatedly log the user out on every page reload.
        console.log('Firebase Auth state changed to null. Keeping LocalStorage session if active.');
      }
    });

    return () => {
      clearTimeout(loadingTimeout);
      unsubEvents();
      unsubAssets();
      unsubSupport();
      unsubAuth();
    };
  }, []);

  useEffect(() => {
    const viewerId = notificationAuthUid === user?.id ? user?.id : undefined;
    setNotifications([]);
    setActivePushToast(null);
    const unsubNotifs = subscribeToNotifications((currentList, newNotifications) => {
      setNotifications(currentList);
      setActivePushToast(current => current && currentList.some(item => item.id === current.id) ? current : null);

      const viewer = notificationViewer.current;
      const incoming = newNotifications.filter(item => isNotificationForUser(item, viewer.userId, viewer.lang, viewer.isAdmin));
      if (!incoming.length) return;
      triggerPushToast(incoming[0]);
      if (deviceAlertsEnabled()) {
        for (const item of incoming) {
          // Publication alerts use Web Push only. Keep the in-app toast for every tier.
          if (item.id === `notif-new-${item.relatedEventId}`) continue;
          void showNotificationItem(item, viewer.lang);
        }
      }
    }, viewerId, viewerId !== undefined && user?.isAdmin === true);
    return unsubNotifs;
  }, [notificationAuthUid, user?.id, user?.isAdmin]);

  // Update HTML direction and language
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.LANG, preferredLang);
  }, [preferredLang]);

  // Update Theme mode (light / dark / system)
  useEffect(() => {
    const applyTheme = () => {
      let isDark = true;
      if (theme === 'system') {
        isDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      } else {
        isDark = theme === 'dark';
      }
      if (isDark) {
        document.documentElement.classList.add('dark');
        document.documentElement.classList.remove('light');
        document.body.classList.add('dark');
        document.body.classList.remove('light');
      } else {
        document.documentElement.classList.add('light');
        document.documentElement.classList.remove('dark');
        document.body.classList.add('light');
        document.body.classList.remove('dark');
      }
    };

    applyTheme();
    localStorage.setItem(STORAGE_KEYS.THEME, theme);

    if (theme === 'system') {
      const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
      const listener = () => applyTheme();
      mediaQuery.addEventListener('change', listener);
      return () => mediaQuery.removeEventListener('change', listener);
    }
  }, [theme]);

  // 5b. Subscribe to live bookings based on the logged-in user
  useEffect(() => {
    if (!user) {
      setBookings([]);
      return;
    }
    const unsubBookings = subscribeToBookings(
      (liveBookings) => {
        setBookings((liveBookings || []).filter(booking => !booking.deletedFromBookingsAt));
      },
      user.id,
      user.isAdmin === true
    );
    const unsubAds = subscribeToAdSubmissions((ads) => setUserAdSubmissions(ads || []), user.id, false);
    return () => {
      unsubBookings();
      unsubAds();
    };
  }, [user]);

  const setLang = (newLang: Language) => {
    setLangState(newLang);
    setLanding({ eventId: null, language: null });

    // Keep the visible URL in sync with the user's language choice.
    // This is especially important when a user opens an English event
    // link from WhatsApp and then switches the site back to Arabic.
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (newLang === 'en') {
        url.searchParams.set('lang', 'en');
      } else {
        url.searchParams.delete('lang');
      }
      window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    }
  };

  const setTheme = (newTheme: ThemeMode) => {
    setThemeState(newTheme);
  };

  const [adVisibilityNow, setAdVisibilityNow] = useState(Date.now);
  const [eventsVerified, setEventsVerified] = useState(false);
  useEffect(() => {
    const update = () => setAdVisibilityNow(Date.now());
    const current = Date.now();
    const next = events.reduce((earliest, event) => {
      const expiry = verifiedAdExpiry(event);
      return expiry > current ? Math.min(earliest, expiry) : earliest;
    }, current + 60_000);
    const timer = window.setTimeout(update, Math.max(1, next - current));
    window.addEventListener('focus', update);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', update);
    };
  }, [events, adVisibilityNow]);

  const activeEvents = useMemo(() => {
    const filtered = events.filter(event => getPublishedAdState(event, adVisibilityNow) === 'active' && eventSupportsLanguage(event, lang));
    const result = [...filtered].sort((a, b) => {
      const posA = a.position !== undefined && a.position !== null && a.position > 0 ? a.position : 999999;
      const posB = b.position !== undefined && b.position !== null && b.position > 0 ? b.position : 999999;
      
      const tier = adDisplayTier(a) - adDisplayTier(b);
      if (tier) return tier;
      if (posA !== posB) {
        return posA - posB;
      }
      
      return new Date(b.uploadDate).getTime() - new Date(a.uploadDate).getTime();
    });

    return result;
  }, [events, adVisibilityNow, lang]);

  const cleanUpDuplicateAds = countImagelessAds;

  const unreadCount = bellNotifications.filter(n => !n.read).length;

  // Actions
  const loginUser = async (name: string, email: string, avatar?: string, customId?: string, password?: string, accountTier?: AccountTier) => {
    const cleanEmail = email.trim().toLowerCase();
    
    // SECURITY CHECK: Ensure the provided email matches the authenticated Firebase user
    // This prevents malicious users from hijacking accounts by modifying the email field
    if (auth.currentUser && auth.currentUser.email && auth.currentUser.email.toLowerCase() !== cleanEmail) {
      console.error("Security violation: Email mismatch.", auth.currentUser.email, cleanEmail);
      throw new Error("Security violation: Cannot login with an email that does not match your authentication provider.");
    }
    
    const adminEmail = ((import.meta as any).env.VITE_ADMIN_EMAIL?.trim().toLowerCase()) || 'waelvts@gmail.com';
    const isUserAdmin = cleanEmail === adminEmail;
    const existing = await getUserByEmailFromFirestore(cleanEmail);
    const chosenRequestedTier = accountTier && accountTier !== 'free' ? accountTier : undefined;

    if (existing) {
      if (existing.isSuspended) {
        const err = new Error(lang === 'ar' ? 'هذا الحساب معطل مؤقتاً من قبل الإدارة' : 'This account is temporarily suspended by the administration.');
        (err as any).code = 'auth/user-suspended';
        throw err;
      }
      const restored: UserProfile = {
        ...existing,
        name: name || existing.name || 'VIP Member',
        avatar: avatar || existing.avatar || DEFAULT_NEUTRAL_AVATAR,
        isAdmin: isUserAdmin || existing.isAdmin ? true : false,
        accountTier: isUserAdmin ? 'vip' : (existing.accountTier || 'free'),
        requestedTier: chosenRequestedTier && (existing.accountTier === 'free' || !existing.accountTier) ? chosenRequestedTier : existing.requestedTier
      };
      if (password) {
        restored.password = password;
      }
      setUser(restored);
      saveUserToFirestore(restored);
      return;
    }

    try {
      const saved = localStorage.getItem(STORAGE_KEYS.USER);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && parsed.email?.toLowerCase() === cleanEmail) {
          const restored: UserProfile = {
            ...parsed,
            name: name || parsed.name || 'VIP Member',
            avatar: avatar || parsed.avatar || DEFAULT_NEUTRAL_AVATAR,
            isAdmin: isUserAdmin ? true : parsed.isAdmin,
            accountTier: isUserAdmin ? 'vip' : (parsed.accountTier || 'free'),
            requestedTier: chosenRequestedTier && (parsed.accountTier === 'free' || !parsed.accountTier) ? chosenRequestedTier : parsed.requestedTier
          };
          if (password) {
            restored.password = password;
          }
          setUser(restored);
          saveUserToFirestore(restored);
          return;
        }
      }
    } catch (e) {}

    const newUser: UserProfile = {
      id: customId || `user-${Date.now()}`,
      name: name.trim() || (lang === 'ar' ? 'عضو جديد' : 'New Member'),
      email: cleanEmail,
      phone: '+201000000000',
      avatar: avatar || DEFAULT_NEUTRAL_AVATAR,
      favoriteStyles: ['Salsa', 'Bachata'],
      likedEventIds: [],
      bookedEventIds: [],
      isAdmin: isUserAdmin,
      accountTier: isUserAdmin ? 'vip' : 'free',
      requestedTier: isUserAdmin ? undefined : chosenRequestedTier,
      createdAt: new Date().toISOString()
    };
    if (password) {
      newUser.password = password;
    }
    setUser(newUser);
    saveUserToFirestore(newUser);
  };

  const updateUserAvatar = (avatar: string) => {
    if (!user) return;
    const updated = { ...user, avatar };
    setUser(updated);
    saveUserToFirestore(updated);
  };

  const logoutUser = () => {
    setIsAdminUnlocked(false);
    setUser(null);
    logoutWithFirebase().catch(e => console.error('Error during logout:', e));
  };

  const updateUserFavorites = (styles: any[]) => {
    if (!user) return;
    const updated = { ...user, favoriteStyles: styles };
    setUser(updated);
    saveUserToFirestore(updated);
  };

  const updateUserProfile = (name: string, phone: string, favoriteStyles: DanceStyle[], accountTier?: AccountTier) => {
    if (!user) return;
    let newTier = user.accountTier || 'free';
    let newRequestedTier = user.requestedTier;

    if (accountTier) {
      if (user.isAdmin) {
        newTier = accountTier;
        newRequestedTier = undefined;
      } else {
        if (accountTier === 'free') {
          newTier = 'free';
          newRequestedTier = undefined;
        } else if (accountTier !== user.accountTier) {
          // If requesting paid tier, keep active tier as current tier (e.g. free) and record requestedTier
          newRequestedTier = accountTier;
        }
      }
    }

    const updated: UserProfile = {
      ...user,
      name,
      phone,
      favoriteStyles,
      accountTier: newTier,
      requestedTier: newRequestedTier
    };
    setUser(updated);
    saveUserToFirestore(updated);
  };

  const pendingFavorites = useRef(new Set<string>());

  const updateFavorite = async (userId: string, eventId: string, favorite: boolean) => {
    const key = JSON.stringify([userId, eventId]);
    if (pendingFavorites.current.has(key)) return false;
    pendingFavorites.current.add(key);
    try {
      await setEventFavorite(userId, eventId, favorite);
      setUser(current => current?.id === userId ? {
        ...current,
        likedEventIds: favorite
          ? [...new Set([...current.likedEventIds, eventId])]
          : current.likedEventIds.filter(id => id !== eventId),
      } : current);
      return true;
    } catch (error) {
      console.warn('Favorite update failed:', error);
      return false;
    } finally {
      pendingFavorites.current.delete(key);
    }
  };

  const toggleLikeEvent = async (eventId: string, eventElement?: HTMLElement) => {
    if (events.find(event => event.id === eventId)?.adType === 'free' && !user?.likedEventIds.includes(eventId)) return;
    if (!user) {
      openGuestAlert('favorite');
      return;
    }
    const favorite = !user.likedEventIds.includes(eventId);
    const changed = await updateFavorite(user.id, eventId, favorite);
    if (!changed || !favorite) return;
    showInterest(eventId, true);
    const rect = eventElement?.getBoundingClientRect();
    try {
      confetti({
        particleCount: rect ? 35 : 40,
        spread: rect ? 60 : 70,
        origin: rect ? {
          x: (rect.left + rect.width / 2) / window.innerWidth,
          y: (rect.top + rect.height / 2) / window.innerHeight,
        } : { y: 0.6 },
        colors: ['#f59e0b', '#fbbf24', '#ef4444', '#ffffff'],
      });
    } catch {}
  };

  const clearAllLikedEvents = async () => {
    if (!user) return;
    for (const eventId of user.likedEventIds) await updateFavorite(user.id, eventId, false);
  };

  const bookTicket = (eventId: string) => {
    const ev = events.find(e => e.id === eventId);
    if (!ev || ev.showBookingButton !== true || getPublishedAdState(ev) !== 'active') return;
    if (!user?.isAdmin) recordAdReportAction(eventId, 'booking');
    if (!user) {
      openGuestAlert('book');
      return;
    }
    setSelectedBookingEvent(ev);
  };

  const submitBooking = async (bookingData: {
    eventId: string;
    bookingOccurrenceId?: string;
    eventTitleAr: string;
    eventTitleEn: string;
    bookingMode?: 'priced' | 'name_only';
    eventPrice: number;
    userName: string;
    userPhone: string;
    numberOfIndividuals: number;
    totalAmount: number;
    receiptImage: string;
    marketerCode?: string;
    eventDate?: string;
  }): Promise<EventBooking | null> => {
    if (!user) {
      openGuestAlert('book');
      return null;
    }

    const refNumber = `DWM-BKG-${Math.floor(100000 + Math.random() * 900000)}`;
    const id = `booking_${Date.now()}`;

    const newBooking: EventBooking = {
      id,
      eventId: bookingData.eventId,
      bookingOccurrenceId: bookingData.bookingOccurrenceId,
      bookingMode: bookingData.bookingMode || 'priced',
      eventTitleAr: bookingData.eventTitleAr,
      eventTitleEn: bookingData.eventTitleEn,
      eventPrice: bookingData.eventPrice,
      userId: user.id,
      userName: bookingData.userName,
      userPhone: bookingData.userPhone,
      numberOfIndividuals: bookingData.numberOfIndividuals,
      totalAmount: bookingData.totalAmount,
      receiptImage: bookingData.receiptImage,
      status: 'pending',
      refNumber,
      submittedAt: new Date().toISOString(),
      eventDate: bookingData.eventDate,
      marketerCode: bookingData.marketerCode || '',
    };

    const savedBooking = await createBookingToFirestore(newBooking);
    if (savedBooking) {
      setBookings(prev => {
        if (prev.some(b => b.id === newBooking.id || (b.refNumber && b.refNumber === newBooking.refNumber))) {
          return prev;
        }
        return [savedBooking, ...prev];
      });

      // Add to user's booked event IDs
      if (!user.bookedEventIds.includes(bookingData.eventId)) {
        const updatedUser = {
          ...user,
          bookedEventIds: [...user.bookedEventIds, bookingData.eventId]
        };
        setUser(updatedUser);
        saveUserToFirestore(updatedUser);
      }


      try {
        confetti({
          particleCount: 100,
          spread: 80,
          origin: { y: 0.6 }
        });
      } catch (e) {}

      return savedBooking;
    }
    return null;
  };

  const approveBooking = async (
    bookingId: string, 
    barcodeUrl: string, 
    accessCode: string, 
    discountAmount: number, 
    adminNotes?: string
  ): Promise<boolean> => {
    if (!user || !user.isAdmin) return false;

    const bkg = bookings.find(b => b.id === bookingId);
    if (!bkg) return false;

    const finalAmount = Math.max(0, bkg.totalAmount - discountAmount);

    const updatedBooking: EventBooking = {
      ...bkg,
      status: 'approved',
      commissionStatus: (bkg.marketerCommissionAmount || 0) > 0 ? 'available' : 'none',
        userRead: false,
      barcodeUrl,
      accessCode: accessCode || `DWM-AC-${Math.floor(1000 + Math.random() * 9000)}`,
      discountAmount,
      adminNotes,
      reviewedAt: new Date().toISOString()
    };

    const success = await saveBookingToFirestore(updatedBooking);
    if (success) {
      setBookings(prev => prev.map(b => b.id === bookingId ? updatedBooking : b));

      

      return true;
    }
    return false;
  };

  const rejectBooking = async (bookingId: string, adminNotes?: string): Promise<boolean> => {
    if (!user || !user.isAdmin) return false;

    const bkg = bookings.find(b => b.id === bookingId);
    if (!bkg) return false;

    const updatedBooking: EventBooking = {
      ...bkg,
      status: 'rejected',
      commissionStatus: (bkg.marketerCommissionAmount || 0) > 0 ? 'reversed' : 'none',
        userRead: false,
      adminNotes,
      reviewedAt: new Date().toISOString()
    };

    const success = await saveBookingToFirestore(updatedBooking);
    if (success) {
      setBookings(prev => prev.map(b => b.id === bookingId ? updatedBooking : b));

      

      return true;
    }
    return false;
  };

  const deleteBooking = async (bookingId: string): Promise<boolean> => {
    if (!user) return false;
    const bkg = bookings.find(b => b.id === bookingId);
    if (!bkg) return false;

    const success = await deleteBookingFromFirestore(bookingId);
    if (success) {
      setBookings(prev => prev.filter(b => b.id !== bookingId));

      // Check if there are other bookings for the same event
      const otherBookings = bookings.filter(b => b.id !== bookingId && b.userId === user.id && b.eventId === bkg.eventId);
      if (otherBookings.length === 0) {
        const updatedUser = {
          ...user,
          bookedEventIds: user.bookedEventIds.filter(id => id !== bkg.eventId)
        };
        setUser(updatedUser);
        saveUserToFirestore(updatedUser);
      }
      return true;
    }
    return false;
  };

  const cancelBooking = async (bookingId: string): Promise<boolean> => {
    if (!user) return false;
    const bkg = bookings.find(b => b.id === bookingId);
    if (!bkg) return false;

    const updatedBooking: EventBooking = {
      ...bkg,
      status: 'cancelled',
      commissionStatus: (bkg.marketerCommissionAmount || 0) > 0 ? 'reversed' : 'none',
      userRead: false,
      cancelledAt: new Date().toISOString()
    };

    const success = await saveBookingToFirestore(updatedBooking);
    if (success) {
      setBookings(prev => prev.map(b => b.id === bookingId ? updatedBooking : b));
      return true;
    }
    return false;
  };

  const deleteAllBookings = async (): Promise<boolean> => {
    if (!user) return false;
    const myBookings = bookings.filter(b => b.userId === user.id);
    if (myBookings.length === 0) return true;

    let allSuccess = true;
    for (const bkg of myBookings) {
      const success = await deleteBookingFromFirestore(bkg.id);
      if (!success) {
        allSuccess = false;
      }
    }

    if (allSuccess) {
      setBookings(prev => prev.filter(b => b.userId !== user.id));
      const updatedUser = {
        ...user,
        bookedEventIds: []
      };
      setUser(updatedUser);
      saveUserToFirestore(updatedUser);
      return true;
    }
    return false;
  };

  const addNewEvent = async (newEv: Partial<DanceEvent>): Promise<DanceEvent> => {
    if (!user?.id) throw new Error('UNAUTHENTICATED');
    const eventId = newEv.id || `ev-${crypto.randomUUID()}`;
    const submissionId = newEv.adSubmissionId || `sub-adm-${eventId}`;
    const eventDate = newEv.eventDate || '';
    const expiry = verifiedAdExpiry(newEv);
    if (!Number.isFinite(expiry) || expiry <= Date.now()) throw new Error('INVALID_AD_EXPIRY');
    const eventRef = await reserveAdReference(eventId);

    const createdEvent: DanceEvent = {
      category: 'party',
      styles: [],
      mediaType: 'image',
      mediaUrl: 'https://images.unsplash.com/photo-1545224144-b38cd309ef69?auto=format&fit=crop&w=1200&q=80',
      thumbnailUrl: 'https://images.unsplash.com/photo-1545224144-b38cd309ef69?auto=format&fit=crop&w=1200&q=80',
      priceAr: '',
      priceEn: '',
      location: {
        nameAr: '', nameEn: '', addressAr: '', addressEn: '', googleMapsUrl: '',
        lat: null, lng: null, governorateAr: '', governorateEn: '', areaAr: '', areaEn: ''
      },
      contact: { organizerName: '', phone: '', whatsapp: '' },
      ...newEv,
      id: eventId,
      adSubmissionId: submissionId,
      creatorId: user.id,
      eventRef,
      likesCount: 0,
      viewsCount: newEv.viewsCount || 1,
      eventDate,
      lifecycleVersion: adLifecycleVersion,
      lifecycleDueAt: new Date(adRenewalDeadline(expiry)).toISOString(),
      uploadDate: new Date().toISOString()
    } as DanceEvent;

    const submission: AdSubmission = {
      id: submissionId, eventRef, invoiceNumber: `DWM-ADM-${eventRef}`, advertiserId: user.id, advertiserName: user.name,
      phone: createdEvent.contact.phone || '', titleAr: createdEvent.titleAr, titleEn: createdEvent.titleEn,
      contentLangMode: createdEvent.contentLangMode, descriptionAr: createdEvent.descriptionAr, descriptionEn: createdEvent.descriptionEn,
      category: createdEvent.category, styles: createdEvent.styles, mediaType: createdEvent.mediaType, mediaUrl: createdEvent.mediaUrl,
      pricing: { days: createdEvent.adDurationDays || 0, subtotal: 0, videoSurcharge: 0, total: 0 },
      status: 'approved', submittedAt: createdEvent.uploadDate, reviewedAt: createdEvent.uploadDate, eventData: createdEvent,
    };
    if (!await saveEventToFirestore(createdEvent, { publish: true, submission })) throw new Error('AD_PUBLISH_FAILED');
    setEvents(prev => [createdEvent, ...prev.filter(e => e.id !== createdEvent.id)]);
    announcePublishedAd(createdEvent);
    return createdEvent;
  };

  const announcePublishedAd: AppContextType['announcePublishedAd'] = (createdEvent) => {
    const arabic = eventSupportsLanguage(createdEvent, 'ar');
    const english = eventSupportsLanguage(createdEvent, 'en');
    const notification: NotificationItem = {
      id: `notif-new-${createdEvent.id}`,
      publicAnnouncement: true,
      contentLangMode: resolveEventLanguage(createdEvent).mode ?? undefined,
      titleAr: arabic ? `🔥 إعلان جديد: ${createdEvent.titleAr}` : '',
      titleEn: english ? `🔥 New ad: ${createdEvent.titleEn}` : '',
      messageAr: arabic ? createdEvent.descriptionAr : '',
      messageEn: english ? createdEvent.descriptionEn : '',
      date: new Date().toISOString(),
      read: false,
      type: 'new_party',
      relatedEventId: createdEvent.id,
    };
    void saveNotificationToFirestore(notification);
    if (createdEvent.adType !== 'vip') return;
    void sendBroadcastPushNotification({
      titleAr: notification.titleAr, titleEn: notification.titleEn,
      bodyAr: notification.messageAr, bodyEn: notification.messageEn,
      image: createdEvent.mediaType === 'video' ? createdEvent.thumbnailUrl : createdEvent.mediaUrl,
      eventId: createdEvent.id, tag: notification.id,
    }).then(result => {
      if (!result.success) console.warn('VIP notification failed:', result.error);
    });
  };

  const togglePauseEvent = (eventId: string) => {
    setEvents(prev => {
      const updated = prev.map(ev => {
        if (ev.id === eventId) {
          const newEv = { ...ev, isPaused: !ev.isPaused };
          saveEventToFirestore(newEv, { field: 'isPaused' });
          return newEv;
        }
        return ev;
      });
      return updated;
    });
  };

  const updateEventPosition = (eventId: string, position: number) => {
    setEvents(prev => {
      const updated = prev.map(ev => {
        if (ev.id === eventId) {
          const newEv = { ...ev, position };
          saveEventToFirestore(newEv, { field: 'position' });
          return newEv;
        }
        return ev;
      });
      return updated;
    });
  };

  const updateEvent = async (updatedEv: DanceEvent, editSchedule = false) => {
    const saved = await saveEventToFirestore(updatedEv, editSchedule
      ? { editSchedule, expectedEvent: editingEvent?.id === updatedEv.id ? editingEvent : undefined }
      : { field: 'position' });
    if (saved) setEvents(prev => prev.map(ev => ev.id === updatedEv.id
      ? editSchedule ? { ...updatedEv, viewsCount: ev.viewsCount, likesCount: ev.likesCount } : { ...ev, position: updatedEv.position }
      : ev));
    return saved;
  };

  const markKeys = async (keys: string[]) => {
    if (!keys.length) return;
    try {
      if (readOwner === undefined) throw new Error('ACCOUNT_NOT_READY');
      await saveReads(readOwner, keys);
    } catch {
      triggerAlert(lang === 'ar' ? 'تعذّر حفظ حالة القراءة. راجع تسجيل الدخول والاتصال وحاول تاني.' : 'Could not save read status. Check your sign-in and connection.');
    }
  };
  const markRead = (items: NotificationItem[]) => markKeys(items
    .filter(n => !n.read && isNotificationForUser(n, user?.id, lang, user?.isAdmin)).map(receiptKey));
  const markNotificationRead = (item: NotificationItem) => markRead([item]);
  const markAdminAlertRead = (key: string) => {
    if (adminUid) void markKeys(['admin:' + key]);
  };

  // A device push can open a fresh tab before the account and inbox have loaded.
  useEffect(() => {
    if (!receiptKeys) return;
    const url = new URL(window.location.href);
    const id = url.searchParams.get('readNotice');
    if (!id) return;
    const item = notifications.find(n => !n.adminTarget && n.id === id && isNotificationForUser(n, user?.id, lang, user?.isAdmin));
    if (!item) return;
    url.searchParams.delete('readNotice');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    void markNotificationRead(item);
  }, [receiptKeys, standardNotifications, lang, user?.id]);
  const markAllNotificationsAsRead = () => { void markRead(bellNotifications); };

  const updatingPushPreference = useRef(false);
  const togglePushNotifications = async () => {
    if (updatingPushPreference.current) return;
    updatingPushPreference.current = true;
    try {
      if (localStorage.getItem(pushPreferenceKey) === 'true') {
        await detachAdminDevice().catch(() => {});
        if (!await unsubscribeUserFromPush()) {
          triggerAlert(lang === 'ar' ? 'تعذّر إيقاف إشعارات الجهاز. حاول مرة أخرى.' : 'Could not turn off device alerts. Please try again.');
        }
      } else {
        const result = await subscribeUserToPush(preferredLang);
        if (result.success) void showTestNotification(lang).catch(error => console.warn('Test alert failed:', error));
        else if (result.message) triggerAlert(result.message);
      }
    } finally {
      updatingPushPreference.current = false;
    }
  };

  const sendSupportMessage = async (messageText: string): Promise<{ refNumber: string; msgId: string }> => {
    if (!user) {
      openGuestAlert('contact');
      throw new Error('User not logged in');
    }
    const refNumber = `#DWM-${Math.floor(100000 + Math.random() * 900000)}`;
    const msgId = `sup_${Date.now()}`;
    const newMsg: SupportMessage = {
      id: msgId,
      refNumber,
      userId: user.id,
      userName: user.name,
      userEmail: user.email,
      userPhone: user.phone || '01000000000',
      userAvatar: user.avatar,
      message: messageText,
      status: 'pending',
      createdAt: new Date().toISOString()
    };

    if (!await saveSupportMessageToFirestore(newMsg)) throw new Error('SUPPORT_SAVE_FAILED');
    setSupportMessages(prev => [newMsg, ...prev.filter(msg => msg.id !== msgId)]);

    

    return { refNumber, msgId };
  };

  const replyToSupportMessage = async (msgId: string, replyText: string): Promise<boolean> => {
    const targetMsg = supportMessages.find(m => m.id === msgId);
    if (!targetMsg) return false;

    const updatedMsg: SupportMessage = {
      ...targetMsg,
      status: 'replied',
      userRead: false,
      replyText,
      repliedAt: new Date().toISOString()
    };

    setSupportMessages(prev => prev.map(m => m.id === msgId ? updatedMsg : m));
    await saveSupportMessageToFirestore(updatedMsg);

    

    return true;
  };

  return (
    <AppContext.Provider value={{
      lang,
      setLang,
      theme,
      setTheme,
      activeTab,
      setActiveTab: handleSetActiveTab,
      adminSelectedUserId,
      setAdminSelectedUserId,
      selectedCategory,
      setSelectedCategory,
      feedViewMode,
      setFeedViewMode,
      events,
      activeEvents,
      adVisibilityNow,
      eventsVerified,
      user,
      loginUser,
      logoutUser,
      updateUserFavorites,
      updateUserAvatar,
      updateUserProfile,
      toggleLikeEvent,
      clearAllLikedEvents,
      bookTicket,
      addNewEvent,
      announcePublishedAd,
      updateEvent,
      togglePauseEvent,
      updateEventPosition,
      editingEvent,
      setEditingEvent,
      selectedViewsEvent,
      setSelectedViewsEvent,
      adReport,
      openAdReport,
      recordEventView,
      notifications,
      bellNotifications,
      dismissNotifications,
      setNotifications,
      activePushToast: activePushToast && receiptKeys?.has('hidden:' + receiptKey(activePushToast)) ? null : activePushToast,
      setActivePushToast,
      triggerPushToast,
      unreadCount,
      refreshAdminInbox,
      forgetRequestAlert: (id: string) => setAdminItems(items => items.filter(n => n.adminTarget?.kind !== 'ad' || n.adminTarget.key !== id)),
      markAdminAlertRead,
      markNotificationRead,
      markAllNotificationsAsRead,
      pushEnabled,
      togglePushNotifications,
      openGuestAlert,
      closeGuestAlert,
      guestAlertState,
      supportMessages,
      sendSupportMessage,
      replyToSupportMessage,
      openSupportModal,
      closeSupportModal,
      isSupportModalOpen,
      cleanUpDuplicateAds,
      isAdminUnlocked,
      setIsAdminUnlocked,
      isAdminLockModalOpen,
      setIsAdminLockModalOpen,
      appAssets,
      updateBrandingAssets,
      pricingConfig,
      updatePricingConfig,
      loadPricingConfig,
      bookings,
      userAdSubmissions,
      submitBooking,
      approveBooking,
      rejectBooking,
      deleteBooking,
      cancelBooking,
      deleteAllBookings,
      selectedBookingEvent,
      setSelectedBookingEvent,
      customAlert,
      triggerAlert,
      closeCustomAlert,
      customConfirm,
      triggerConfirm,
      isLoadingEvents,
      loadingEventsError
    }}>
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) throw new Error('useApp must be used within AppProvider');
  return context;
};
