import { auth } from './lib/firebase';
import {EliteReminder} from './EliteReminder';
import { usePanelReload } from './lib/panelReload';
import type { AdRenewalDraft } from './types';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { requestedEventId } from './utils/seoUrl';
import { useCampaignLinkOpen } from './lib/adReporting';
import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { AppProvider, useApp } from './context/AppContext';
import { Header } from './components/navbar/Header';
import { BottomNav } from './components/navbar/BottomNav';
import { HomeFeed } from './components/home/HomeFeed';
import { ProfileView } from './components/profile/ProfileView';
import { CreateEventPage } from './components/events/CreateEventPage';
import { MapModal } from './components/modals/MapModal';
import { ShareModal } from './components/modals/ShareModal';
import { AuthModal } from './components/modals/AuthModal';
import { AuthPage } from './components/auth/AuthPage';
import { NotificationsModal } from './components/modals/NotificationsModal';
import { PersonalNotificationsModal } from './components/modals/PersonalNotificationsModal';
import { PwaInstallModal } from './components/modals/PwaInstallModal';
import { GuestAlertModal } from './components/modals/GuestAlertModal';
import { SupportModal } from './components/modals/SupportModal';
import { AdminLockModal } from './components/modals/AdminLockModal';
import { BookingModal } from './components/modals/BookingModal';
import { CustomAlertModal } from './components/modals/CustomAlertModal';
import { CustomConfirmModal } from './components/modals/CustomConfirmModal';
import { PushPermissionPrompt } from './components/pwa/PushPermissionPrompt';
import { BroadcastProvider } from './components/modals/BroadcastPushModal';
import { FloatingNotificationBanner } from './components/pwa/FloatingNotificationBanner';
import { AdViewsDetailsModal } from './components/modals/AdViewsDetailsModal';
import { AdReportPage } from './components/admin/AdReportPage';
import { AdminPanel } from './components/admin/AdminPanel';
import { MarketersManagement } from './components/admin/MarketersManagement';
import { MarketerAdminWorkspace } from './components/admin/MarketerAdminWorkspace';
import { MarketerWalletPage } from './components/marketer/MarketerWalletPage';
import { MainHeroHeaderBanner } from './components/home/MainHeroHeaderBanner';
import { AboutUsPage } from './components/about/AboutUsPage';
import { Megaphone } from 'lucide-react';
import { motion } from 'motion/react';
import { DanceEvent, AccountTier, DanceCategory, TabType } from './types';

import { AdminEditEventPage } from './components/admin/AdminEditEventPage';
import { VerificationView } from './components/verification/VerificationView';
import { AttendeeCheckinHandler } from './components/verification/AttendeeCheckinHandler';

const isRestorableTab = (tab: unknown): tab is TabType => ['explore', 'parties', 'courses', 'trips', 'profile', 'create_ad', 'verification'].includes(String(tab));

const AppContent: React.FC = () => {
  const { 
    lang, 
    setSelectedCategory,
    activeTab, 
    setActiveTab, 
    user, 
    openGuestAlert, 
    guestAlertState, 
    closeGuestAlert, 
    isSupportModalOpen, 
    closeSupportModal, 
    setEditingEvent, 
    editingEvent, 
    feedViewMode,
    markNotificationRead,
    activePushToast,
    setActivePushToast,
    selectedViewsEvent,
    adReport,
    setSelectedViewsEvent,
    isAdminUnlocked,
    setIsAdminUnlocked,
    setIsAdminLockModalOpen
  } = useApp();
  useCampaignLinkOpen(!user?.isAdmin);
  const [resumeAnalytics, setResumeAnalytics] = usePanelReload(
    user?.isAdmin ? user.id : undefined, isAdminUnlocked, setIsAdminUnlocked, setIsAdminLockModalOpen
  );
  useEffect(() => {
    if (activeTab === 'admin') setResumeAnalytics(false);
  }, [activeTab, setResumeAnalytics]);

  const [adminWorkspace, setAdminWorkspace] = useState<'main' | 'marketers'>('main');
  const [marketersGridTarget, setMarketersGridTarget] = useState<HTMLElement | null>(null);
  const [marketerWalletOpen, setMarketerWalletOpen] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (user?.isAdmin && params.get('openAdmin') === '1') {
      params.delete('openAdmin');
      history.replaceState(history.state,'',location.pathname+'?'+params.toString()+location.hash);
      setActiveTab('admin');
      return;
    }
    const key = params.get('adminAlert');
    if (!user?.isAdmin || !key || !/^[a-f0-9]{64}$/.test(key)) return;
    if (isAdminUnlocked) setActiveTab('admin');
    else setIsAdminLockModalOpen(true);
  }, [user?.isAdmin, isAdminUnlocked, setActiveTab, setIsAdminLockModalOpen]);

  // Handle hardware / browser back button on mobile
  const lastBackPressRef = useRef<number>(0);

  useEffect(() => {
    // Check if initial URL contains verification code parameter or install trigger
    const urlParams = new URLSearchParams(window.location.search);
    const requestedCategory = urlParams.get('category') as DanceCategory | null;
    const validCategories: DanceCategory[] = ['all', 'party', 'course', 'trip', 'exhibition', 'services', 'jobs'];
    if (requestedCategory && validCategories.includes(requestedCategory)) {
      setSelectedCategory(requestedCategory);
      setActiveTab('explore');
    }
    if (urlParams.get('verify')) {
      setActiveTab('verification');
    }
    if (requestedEventId()) {
      setActiveTab('explore');
    }
    if (
      urlParams.get('install') || 
      urlParams.get('pwa') || 
      urlParams.get('action') === 'install' ||
      window.location.hash === '#install'
    ) {
      setIsInstallOpen(true);
    }
  }, []); // Apply entry links once per session, never again on PIN unlock.

  useEffect(() => {
    const openWallet = () => {
      setMarketerWalletOpen(true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    };
    window.addEventListener('OPEN_MARKETER_WALLET', openWallet);
    return () => window.removeEventListener('OPEN_MARKETER_WALLET', openWallet);
  }, []);

  useEffect(() => {
    if (activeTab !== 'profile' && marketerWalletOpen) {
      setMarketerWalletOpen(false);
    }
  }, [activeTab, marketerWalletOpen]);

  useEffect(() => {
    if (activeTab !== 'admin' && adminWorkspace !== 'main') {
      setAdminWorkspace('main');
    }
  }, [activeTab, adminWorkspace]);

  useEffect(() => {
    if (activeTab !== 'admin' || adminWorkspace !== 'main' || !user?.isAdmin) {
      setMarketersGridTarget(null);
      return;
    }

    let cancelled = false;
    let attempts = 0;
    const locateModulesGrid = () => {
      if (cancelled) return;
      const headings = Array.from(document.querySelectorAll('h3'));
      const heading = headings.find((node) => {
        const text = node.textContent?.trim() || '';
        return text === 'أقسام ووحدات التحكم' || text === 'Control Modules';
      });
      const section = heading?.parentElement?.parentElement;
      const grid = section ? Array.from(section.children).find((el) => el.classList.contains('grid')) as HTMLElement | undefined : undefined;
      if (grid) {
        setMarketersGridTarget(grid);
        const countLabel = heading?.parentElement?.querySelector('span');
        if (countLabel) {
          countLabel.textContent = lang === 'ar' ? '12 وحدة متكاملة' : '12 Modules';
        }
        return;
      }
      attempts += 1;
      if (attempts < 20) window.setTimeout(locateModulesGrid, 100);
    };

    window.setTimeout(locateModulesGrid, 0);
    return () => {
      cancelled = true;
    };
  }, [activeTab, adminWorkspace, user?.isAdmin, lang]);

  useEffect(() => {
    const state = window.history.state as { cityeveTab?: TabType } | null;
    const historyTab = activeTab === 'admin' || activeTab === 'edit_ad_admin' ? 'explore' : activeTab;
    if (state?.cityeveTab === historyTab) return;
    const nextState = { ...(state || {}), cityeveTab: historyTab };
    if (state?.cityeveTab) {
      window.history.pushState(nextState, '', window.location.href);
    } else {
      window.history.replaceState(nextState, '', window.location.href);
    }
  }, [activeTab]);

  useEffect(() => {
    const handlePopState = (event: PopStateEvent) => {
      const previousTab = event.state?.cityeveTab;
      if (previousTab === 'ad_reports' && adReport && user?.isAdmin) {
        setActiveTab('ad_reports');
        window.scrollTo(0, 0);
      } else if (isRestorableTab(previousTab)) {
        setActiveTab(previousTab);
      } else if (activeTab !== 'explore') {
        setActiveTab('explore');
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, [activeTab, setActiveTab, adReport, user?.isAdmin]);

  const wasInAdReport = useRef(false);
  useEffect(() => {
    if (activeTab === 'ad_reports') {
      wasInAdReport.current = true;
      if (!user?.isAdmin || !adReport) setActiveTab('explore');
    } else if (wasInAdReport.current) {
      wasInAdReport.current = false;
      if (adReport && activeTab === adReport.returnTab) {
        requestAnimationFrame(() => {
          const card = document.getElementById(`event-${adReport.event.id}`);
          if (card) card.scrollIntoView({ block: 'center' });
          else window.scrollTo(0, adReport.scrollY);
        });
      }
    }
  }, [activeTab, adReport, setActiveTab, user?.isAdmin]);

  // Modal States
  const [selectedMapEvent, setSelectedMapEvent] = useState<DanceEvent | null>(null);
  const [selectedShareEvent, setSelectedShareEvent] = useState<DanceEvent | null>(null);
  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const [isPersonalNotifOpen, setIsPersonalNotifOpen] = useState(false);
  const [isInstallOpen, setIsInstallOpen] = useState(false);
  const [adRenewalDraft, setAdRenewalDraft] = useState<AdRenewalDraft | null>(null);
  const [createAdInitialType, setCreateAdInitialType] = useState<'vip' | 'standard' | 'free' | null>(null);
  const authPageMode = window.location.pathname === '/register' ? 'register' : window.location.pathname === '/login' ? 'login' : null;
  const authParams = new URLSearchParams(window.location.search);
  const returnEvent = authParams.get('returnEvent');
  const authDestination = authParams.get('returnTo') === 'bronze'
    ? '/elite?view=bronze-application&lang=' + (authParams.get('lang') === 'en' ? 'en' : 'ar')
    : returnEvent ? '/?event=' + encodeURIComponent(returnEvent) : '/';
  const openLoginPage = () => window.location.assign('/login' + (authPageMode ? window.location.search : ''));

  useEffect(() => {
    if (authPageMode && user) window.location.replace(authDestination);
  }, [authPageMode, user, authDestination]);

  const handleOpenCreateAd = (type?: 'vip' | 'standard' | 'free' | null) => {
    if (!user) {
      openGuestAlert('post_ad');
    } else {
      setEditingEvent(null);
      setAdRenewalDraft(null);
      setCreateAdInitialType(type || null);
      setActiveTab('create_ad');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  // Entry from the static guide. Wait for the existing session before opening the usual flow.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.pathname !== '/' || url.searchParams.get('action') !== 'create-ad') return;
    let cancelled = false;
    void auth.authStateReady().then(() => {
      if (cancelled || (auth.currentUser && !user)) return;
      url.searchParams.delete('action');
      window.history.replaceState(window.history.state, '', url);
      handleOpenCreateAd();
    });
    return () => { cancelled = true; };
  }, [user]);

  const openRenewal = (draft: AdRenewalDraft) => {
    setEditingEvent(null);
    setCreateAdInitialType(null);
    setAdRenewalDraft(draft);
    setActiveTab('create_ad');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const closeAdForm = () => {
    setCreateAdInitialType(null);
    setAdRenewalDraft(null);
    setActiveTab(adRenewalDraft ? 'profile' : 'explore');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const marketersModuleCard = marketersGridTarget ? createPortal(
    <motion.div
      whileHover={{ scale: 1.015 }}
      whileTap={{ scale: 0.985 }}
      onClick={() => {
        setAdminWorkspace('marketers');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }}
      className="rounded-2xl border border-neutral-200 dark:border-neutral-800 hover:border-orange-500/70 dark:hover:border-orange-400/60 bg-white dark:bg-neutral-900 p-3 sm:p-3.5 shadow-2xs hover:shadow-xs transition-all cursor-pointer flex flex-col justify-between group h-auto min-h-[96px] sm:min-h-[108px]"
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
    >
      <div className="flex items-center justify-between gap-1.5">
        <div className="h-8 w-8 rounded-xl flex items-center justify-center shrink-0 bg-orange-500/10 text-orange-500">
          <Megaphone className="h-4 w-4" />
        </div>
        <span className="text-[10px] font-black px-1.5 py-0.5 rounded-md leading-tight bg-orange-100 dark:bg-orange-500/20 text-orange-800 dark:text-orange-300">
          {lang === 'ar' ? 'تسويق' : 'MARKETING'}
        </span>
      </div>
      <div className="mt-2">
        <h4 className="text-xs sm:text-sm font-extrabold text-neutral-900 dark:text-white group-hover:text-orange-600 dark:group-hover:text-orange-400 transition-colors leading-tight">
          {lang === 'ar' ? 'قسم المسوقين' : 'Marketers Section'}
        </h4>
        <p className="text-[10px] sm:text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5 line-clamp-1">
          {lang === 'ar' ? 'البحث عن المسوقين وتفعيل أو إيقاف الحسابات' : 'Search, activate & pause marketer accounts'}
        </p>
      </div>
      <div className="mt-1 flex items-center justify-end text-[10px] font-black text-orange-600 dark:text-orange-400 gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
        <span>{lang === 'ar' ? 'فتح ➔' : 'Open ➔'}</span>
      </div>
    </motion.div>,
    marketersGridTarget
  ) : null;

  if (authPageMode) {
    if (user) return null;
    return (
      <div className="min-h-screen bg-[#fdfdfd] font-sans text-neutral-900 transition-colors duration-200 dark:bg-neutral-950 dark:text-neutral-100">
        <Header onOpenNotifications={() => window.location.assign('/')} onOpenAuth={openLoginPage} onOpenInstallModal={() => window.location.assign('/?install=1')} showAboutUs />
        <AuthPage mode={authPageMode} onClose={() => window.location.assign(authDestination)} />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#fdfdfd] dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100 flex flex-col font-sans selection:bg-amber-500/30 selection:text-amber-600 dark:selection:text-amber-300 transition-colors duration-200">
      {/* Sticky Luxury Header */}
      <Header
        onOpenNotifications={() => setIsNotifOpen(true)}
        onOpenAuth={openLoginPage}
        onOpenInstallModal={() => setIsInstallOpen(true)}
        showAboutUs
      />

      {user?.id&&(!activeTab||activeTab==='explore'||activeTab==='parties'||activeTab==='courses'||activeTab==='trips')&&<EliteReminder key={user.id} uid={user.id} en={lang==='en'}/>}
      {/* Top Hero Canvas with Curved Oval Bottom Edge */}
      {(!activeTab || activeTab === 'explore' || activeTab === 'parties' || activeTab === 'courses' || activeTab === 'trips') && (
        <div className="relative w-full">
          <div className="w-full bg-[#FBF3E2] dark:bg-neutral-950 transition-colors duration-200">
            <MainHeroHeaderBanner
              onOpenInstallModal={() => setIsInstallOpen(true)}
              onExploreClick={() => {
                const el = document.getElementById('search-section') || document.getElementById('events-feed');
                if (el) {
                  el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                } else {
                  window.scrollTo({ top: 400, behavior: 'smooth' });
                }
              }}
              onPostAdClick={() => handleOpenCreateAd()}
            />
          </div>
        </div>
      )}

      {/* Main Body Content */}
      <main className={`flex-1 w-full max-w-5xl mx-auto px-2 sm:px-4 pb-20 ${(!activeTab || activeTab === 'explore' || activeTab === 'parties' || activeTab === 'courses' || activeTab === 'trips') ? 'pt-0.5 sm:pt-1' : 'pt-2.5'}`}>
        {activeTab === 'ad_reports' && user?.isAdmin && adReport ? (
          <AdReportPage
            key={adReport.event.id}
            event={adReport.event}
            onBack={() => window.history.back()}
          />
        ) : activeTab === 'verification' ? (
          <VerificationView />
        ) : activeTab === 'about_us' ? (
          <AboutUsPage />
        ) : marketerWalletOpen ? (
          <MarketerWalletPage onBack={() => {
            setMarketerWalletOpen(false);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }} />
        ) : (
          <>
            {activeTab === 'profile' && (
              <ProfileView
                onOpenCreateModal={handleOpenCreateAd}
                onOpenRenewal={openRenewal}
                onOpenAuth={openLoginPage}
                onOpenMap={(ev) => setSelectedMapEvent(ev)}
                onOpenShare={(ev) => setSelectedShareEvent(ev)}
              />
            )}
            {activeTab === 'create_ad' && (
              <CreateEventPage
                key={JSON.stringify([user?.id, user?.isAdmin, adRenewalDraft?.submission.id, createAdInitialType])}
                initialAdType={createAdInitialType}
                renewal={adRenewalDraft}
                onComplete={closeAdForm}
                onCancel={closeAdForm}
              />
            )}
            {user?.isAdmin && isAdminUnlocked && activeTab === 'admin' && (
              adminWorkspace === 'marketers' ? (
                <MarketerAdminWorkspace onBack={() => setAdminWorkspace('main')} />
              ) : (
                <>
                  <AdminPanel initialAnalytics={resumeAnalytics} />
                  {marketersModuleCard}
                </>
              )
            )}
            {user?.isAdmin && isAdminUnlocked && activeTab === 'edit_ad_admin' && (
              <AdminEditEventPage
                key={editingEvent?.id || 'edit_ad'}
                onComplete={() => {
                  setActiveTab('admin');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                onCancel={() => {
                  setActiveTab('admin');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              />
            )}
            {activeTab !== 'profile' && activeTab !== 'create_ad' && activeTab !== 'admin' && activeTab !== 'edit_ad_admin' && (
              <HomeFeed
                onOpenMap={(ev) => setSelectedMapEvent(ev)}
                onOpenShare={(ev) => setSelectedShareEvent(ev)}
                onOpenCreate={handleOpenCreateAd}
                onOpenInstallModal={() => setIsInstallOpen(true)}
              />
            )}
          </>
        )}
      </main>

      {/* iOS-Style Floating Bottom Navigation Bar */}
      <BottomNav onOpenPersonalNotifications={() => setIsPersonalNotifOpen(true)} />

      {/* Interactive Modals */}
      <MapModal
        event={selectedMapEvent}
        onClose={() => setSelectedMapEvent(null)}
      />

      <ShareModal
        event={selectedShareEvent}
        onClose={() => setSelectedShareEvent(null)}
      />

      <NotificationsModal
        isOpen={isNotifOpen}
        onClose={() => setIsNotifOpen(false)}
      />

      <PersonalNotificationsModal
        isOpen={isPersonalNotifOpen}
        onClose={() => setIsPersonalNotifOpen(false)}
      />

      <PwaInstallModal
        isOpen={isInstallOpen}
        onClose={() => setIsInstallOpen(false)}
      />

      <GuestAlertModal
        isOpen={guestAlertState.isOpen}
        reason={guestAlertState.reason}
        onClose={closeGuestAlert}
        onOpenAuth={openLoginPage}
      />

      <SupportModal
        isOpen={isSupportModalOpen}
        onClose={closeSupportModal}
      />

      {user?.isAdmin && <AdminLockModal />}
      <div hidden={isInstallOpen}>
        <BookingModal onOpenInstallModal={() => setIsInstallOpen(true)} />
      </div>
      <CustomAlertModal />
      <CustomConfirmModal />
      <PushPermissionPrompt />
      <FloatingNotificationBanner 
        notification={activePushToast} 
        onClose={() => setActivePushToast(null)} 
        onOpenNotification={async (notif) => {
          await markNotificationRead(notif);
          if (notif.relatedEventId || notif.targetEventId) {
            window.location.assign(`/e/${encodeURIComponent(notif.relatedEventId || notif.targetEventId || '')}?lang=${lang}`);
          }
        }}
      />
      {user?.isAdmin && (
        <AdViewsDetailsModal
          isOpen={!!selectedViewsEvent}
          event={selectedViewsEvent}
          onClose={() => setSelectedViewsEvent(null)}
          onShare={(ev) => setSelectedShareEvent(ev)}
        />
      )}
      <AttendeeCheckinHandler />
    </div>
  );
};

export default function App() {
  return (
    <AppProvider>
      <BroadcastProvider><AppContent /></BroadcastProvider>
    </AppProvider>
  );
}
