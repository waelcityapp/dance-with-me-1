import {deviceAlertsEnabled,syncPushLanguage} from '../../lib/pushNotifications';
import {accountChanged,deviceAction} from '../../eliteDevice';
import { auth } from '../../lib/firebase';
import { onAuthStateChanged } from 'firebase/auth';
import React, { useState, useRef, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { 
  Bell, Sparkles, CheckCircle, Sun, Moon, Monitor, 
  Share2, Smartphone, Crown, Mail, ScanLine, Settings, X,
  ChevronLeft, ChevronRight, Check
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

interface HeaderProps {
  elite?: boolean;
  verifiedOwner?: string;
  onOpenNotifications: () => void;
  onOpenAuth: () => void;
  onOpenInstallModal?: () => void;
  showAboutUs?: boolean;
}

export const Header: React.FC<HeaderProps> = ({ 
  elite = false,
  verifiedOwner,
  onOpenNotifications, 
  onOpenAuth, 
  onOpenInstallModal,
  showAboutUs
}) => {
  const { 
    lang, setLang, 
    theme, setTheme, 
    unreadCount, 
    setActiveTab, 
    user, 
    openGuestAlert, 
    openSupportModal, 
    isAdminUnlocked, 
    setIsAdminLockModalOpen, 
    appAssets, 
    feedViewMode, 
    setFeedViewMode 
  } = useApp();

  const [copied, setCopied] = useState(false);
  useEffect(()=>{
    let sync=()=>{};
    const focus=()=>sync();
    const stop=onAuthStateChanged(auth,actor=>{
    sync=()=>{};
    void accountChanged(actor?.uid||'').catch(()=>{});
    if(deviceAlertsEnabled())void syncPushLanguage(lang==='en'?'en':'ar').catch(()=>{});
    if(!actor)return;
    sync=()=>{
      if(auth.currentUser===actor&&'Notification' in window&&Notification.permission==='granted')
        void deviceAction(lang==='en','auto').catch(()=>{});
    };
    sync();
    });
    window.addEventListener('focus',focus);
    return ()=>{stop();window.removeEventListener('focus',focus)};
  },[lang,elite]);
  const [showToolsMenu, setShowToolsMenu] = useState(false);
  const [checkedOwner, setEliteOwner] = useState('');
  useEffect(() => {
    setEliteOwner('');
    if (elite || !user?.isAdmin) return;
    let version = 0;
    const verify = async (actor: typeof auth.currentUser) => {
      const current = ++version;
      setEliteOwner('');
      if (!actor || actor.uid !== user.id || !actor.emailVerified) return;
      try {
        const token = await actor.getIdToken();
        const response = await fetch('/api/club', {cache:'no-store',headers:{Authorization:'Bearer '+token}});
        if (response.ok && (await response.json()).title && current === version && auth.currentUser === actor) setEliteOwner(actor.uid);
      } catch { /* Keep private links hidden while offline. */ }
    };
    const stop = onAuthStateChanged(auth, verify);
    const retry = () => void verify(auth.currentUser);
    window.addEventListener('online',retry);
    return () => {version++; stop(); window.removeEventListener('online',retry);};
  }, [elite, user?.id, user?.isAdmin]);
  const eliteOwner = elite ? verifiedOwner : checkedOwner;
  const toolsMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (toolsMenuRef.current && !toolsMenuRef.current.contains(event.target as Node)) {
        setShowToolsMenu(false);
      }
    };
    if (showToolsMenu) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [showToolsMenu]);

  const handleShareApp = async () => {
    const shareUrl = 'https://cityeve.online/';
    const shareData = {
      title: lang === 'ar' ? 'CityEve - بوابة الحفلات والفعاليات اللاتينية' : 'CityEve - Latin Dance & Events Portal',
      text: lang === 'ar' ? 'اكتشف أفضل الحفلات والمعارض والكورسات على CityEve!' : 'Discover top parties, expos, and dance courses on CityEve!',
      url: shareUrl,
    };
    try {
      if (navigator.share) {
        await navigator.share(shareData);
      } else {
        await navigator.clipboard.writeText(shareUrl);
        setCopied(true);
        setTimeout(() => setCopied(false), 3000);
      }
    } catch (err) {
      try {
        await navigator.clipboard.writeText(shareUrl);
        setCopied(true);
        setTimeout(() => setCopied(false), 3000);
      } catch (e) {}
    }
  };

  const handleContactApp = () => {
    if (!user) {
      openGuestAlert('contact');
      return;
    }
    openSupportModal();
  };

  const handleScanQrClick = () => {
    if (!user) {
      openGuestAlert('scan_qr');
      return;
    }
    if (elite) return window.location.assign('/?verify=scan&lang='+lang);
    window.history.pushState({}, '', '/?verify=scan');
    setActiveTab('verification');
  };

  return (
    <header className="sticky top-0 z-50 w-full border-b border-[#d4af67]/55 bg-[#fffaf0]/95 backdrop-blur-xl transition-all duration-300 shadow-[0_8px_28px_rgba(66,3,10,0.08)] text-[#5b0d18]">
      <div className="mx-auto flex items-center justify-between max-w-6xl px-3 sm:px-6 h-16 gap-2 relative">
        {elite ? <a href={'/?lang='+lang} className="font-serif text-lg font-bold sm:text-2xl" dir="ltr">CityEve</a> : <>
        <div 
          className="flex items-center gap-2.5 sm:gap-3 cursor-pointer select-none group shrink-0"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          title="CityEve"
        >
          <motion.div 
            whileHover={{ scale: 1.06 }}
            whileTap={{ scale: 0.95 }}
            className="flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-2xl overflow-hidden border border-[#d4af67] shadow-sm bg-[#fffaf0] shrink-0"
          >
            <img 
              src={appAssets?.app_header_icon_url || appAssets?.app_icon_url || "https://res.cloudinary.com/dynasmcaj/image/upload/fbyjfjq8equle5pl7kwz.png"} 
              alt="CityEve Logo" 
              className="h-full w-full object-cover"
            />
          </motion.div>
          
          <div className="flex flex-col justify-center">
            <div className="flex items-center gap-1.5">
              <span className="flex h-2 w-2 rounded-full bg-emerald-600 animate-pulse" />
              <h1 className="font-serif text-lg sm:text-xl font-semibold tracking-tight text-[#5b0d18] leading-none">
                {appAssets?.appNameEn || appAssets?.appNameAr || "CityEve"}
              </h1>
            </div>
            <span className="font-sans text-[10px] text-[#8b4a45] font-semibold tracking-wide leading-tight mt-0.5">
              {lang === 'ar' ? 'سيتي إيف · دليل الفعاليات' : 'Events & Nightlife'}
            </span>
          </div>
        </div>

        {/* Center: About Us Button */}
        {showAboutUs && (
          <div className="hidden md:flex items-center justify-center mx-auto px-1">
            <motion.a
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              href={lang === 'en' ? '/about?lang=en' : '/about'}
              className="flex items-center justify-center px-3 py-2 sm:px-4 text-[#6b101c] hover:text-[#42030A] underline underline-offset-4 hover:decoration-2 cursor-pointer text-[11px] sm:text-xs font-medium whitespace-nowrap"
              title={lang === 'ar' ? 'عن التطبيق والمنصة' : 'About Platform'}
            >
              {lang === 'ar' ? 'من نحن' : 'About Us'}
            </motion.a>
          </div>
        )}

        </>}
        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0 ms-auto">

          {/* Language Switcher Pill */}
          <div className="flex items-center rounded-xl border border-[#D4AF37]/60 bg-[#42030A] p-0.5 text-xs text-white shadow-sm">
            <button
              onClick={() => setLang('ar')}
              className={`px-2 sm:px-2.5 py-1 rounded-lg transition-all font-black text-[11px] sm:text-xs cursor-pointer ${
                lang === 'ar'
                  ? 'bg-amber-400 text-neutral-950 shadow-sm'
                  : 'text-[#E8D3C0] hover:text-white'
              }`}
            >
              عربي
            </button>
            <button
              onClick={() => setLang('en')}
              className={`px-2 sm:px-2.5 py-1 rounded-lg transition-all font-black text-[11px] sm:text-xs cursor-pointer ${
                lang === 'en'
                  ? 'bg-amber-400 text-neutral-950 shadow-sm'
                  : 'text-[#E8D3C0] hover:text-white'
              }`}
            >
              EN
            </button>
          </div>

          {/* Notifications Bell */}
          <motion.button
            whileHover={{ scale: 1.06 }}
            whileTap={{ scale: 0.94 }}
            onClick={onOpenNotifications}
            className="relative flex h-10 w-10 items-center justify-center rounded-xl border border-[#D4AF37]/60 bg-[#42030A] text-amber-200 hover:text-white transition-all cursor-pointer shadow-sm shrink-0"
            aria-label={lang === 'ar' ? `الإشعارات غير المقروءة ${unreadCount}` : `${unreadCount} unread notifications`}
            title={lang === 'ar' ? 'الإشعارات' : 'Notifications'}
          >
            <Bell className="h-4.5 w-4.5" />
            {unreadCount > 0 && (
              <span dir="ltr" className="absolute -top-1 -end-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[11px] font-bold leading-none text-white ring-2 ring-[#42030A]">
                {unreadCount}
              </span>
            )}
          </motion.button>

          {/* Settings & Tools Dropdown Button Wrapper */}
          <div className="relative" ref={toolsMenuRef}>
            <motion.button
              whileHover={{ scale: 1.06 }}
              whileTap={{ scale: 0.94 }}
              aria-expanded={showToolsMenu}
              onClick={() => setShowToolsMenu(prev => !prev)}
              className={`group flex h-10 w-10 items-center justify-center rounded-xl border transition-all cursor-pointer shadow-md shrink-0 ${
                showToolsMenu 
                  ? 'border-amber-400 bg-amber-400 text-neutral-950 shadow-lg shadow-amber-500/20' 
                  : 'border-[#D4AF37] bg-[#42030A] text-amber-300 hover:text-white hover:bg-[#52040D] hover:border-amber-300'
              }`}
              title={lang === 'ar' ? 'الإعدادات والأدوات' : 'Settings & Tools'}
            >
              {showToolsMenu ? (
                <X className="h-5 w-5 stroke-[2.5]" />
              ) : (
                <Settings className="h-5 w-5 stroke-[2.2] transition-transform duration-300 group-hover:rotate-45" />
              )}
            </motion.button>

            {/* Floating Dropdown Menu */}
            <AnimatePresence>
              {showToolsMenu && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.95, y: -6 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95, y: -6 }}
                  transition={{ duration: 0.16, ease: 'easeOut' }}
                  className="absolute end-0 top-full mt-2 w-72 max-w-[calc(100vw-2rem)] sm:w-84 max-h-[min(80vh,560px)] flex flex-col rounded-2xl border-2 border-amber-400/40 bg-gradient-to-b from-[#4A030C]/98 via-[#380208]/98 to-[#240105]/98 text-white p-3 shadow-2xl backdrop-blur-2xl z-50 ring-1 ring-black/40 overflow-hidden"
                >
                  {/* Decorative ambient background glow */}
                  <div className="absolute -top-12 -right-12 w-28 h-28 bg-amber-500/15 rounded-full blur-2xl pointer-events-none" />
                  <div className="absolute -bottom-12 -left-12 w-28 h-28 bg-[#78101F]/30 rounded-full blur-2xl pointer-events-none" />

                  {/* Dropdown Header (Pinned at Top) */}
                  <div className="flex items-center justify-between px-2 py-1.5 border-b border-[#78101F]/60 mb-2 relative z-10 shrink-0">
                    <div className="flex items-center gap-2">
                      <div className="flex h-6 w-6 items-center justify-center rounded-lg bg-amber-400/20 text-amber-300 border border-amber-400/30">
                        <Settings className="h-3.5 w-3.5" />
                      </div>
                      <span className="text-xs font-black text-white tracking-wide">
                        {lang === 'ar' ? 'الإعدادات والأدوات' : 'Settings & Tools'}
                      </span>
                    </div>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-amber-400/15 text-amber-300 border border-amber-400/30 font-bold">
                      CityEve
                    </span>
                  </div>

                  {/* Scrollable Content Container (Scrolls Up & Down seamlessly) */}
                  <div 
                    className="flex-1 overflow-y-auto overscroll-contain pr-1 pl-1 space-y-2.5 relative z-10 [scrollbar-width:thin] [scrollbar-color:rgba(245,158,11,0.4)_transparent]"
                    style={{
                      scrollbarWidth: 'thin',
                      scrollbarColor: 'rgba(245, 158, 11, 0.4) transparent'
                    }}
                  >
                    <a className="block md:hidden rounded-xl border border-amber-500/50 p-3 text-center font-bold" href={lang === 'en' ? '/about?lang=en' : '/about'}>{lang === 'ar' ? 'من نحن' : 'About Us'}</a>
                    <a className="block rounded-xl border border-amber-500/50 p-3 text-center font-bold" href={'/elite?view=bronze-application&lang='+lang}>{lang==='ar'?'عضويتي في CityEve Elite':'My CityEve Elite membership'}</a>
                    {user&&<a className="block rounded-xl border border-amber-500/50 p-3 text-center font-bold" href={'/elite?view=bronze-application&alerts=1&lang='+lang}>{lang==='ar'?'إشعارات العضوية':'Membership notifications'}</a>}
                    {/* Section 1: Appearance & Theme */}
                    <div className="p-2 rounded-xl bg-[#240105]/70 border border-[#78101F]/50 shadow-inner">
                      <div className="flex items-center justify-between text-[11px] font-bold text-[#E8D3C0] mb-1.5 px-1">
                        <span>{lang === 'ar' ? 'مظهر التطبيق' : 'Appearance'}</span>
                        <span className="text-[10px] text-amber-300/80 font-mono font-bold">
                          {theme === 'light' ? (lang === 'ar' ? 'نهاري' : 'Light') : theme === 'dark' ? (lang === 'ar' ? 'ليلي' : 'Dark') : (lang === 'ar' ? 'تلقائي' : 'Auto')}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-[#180104] border border-[#78101F]/60 text-xs">
                        <button
                          onClick={() => setTheme('light')}
                          className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-md font-bold text-xs transition-all cursor-pointer ${
                            theme === 'light'
                              ? 'bg-gradient-to-r from-amber-400 to-amber-500 text-neutral-950 shadow-md'
                              : 'text-[#E8D3C0] hover:text-white hover:bg-white/5'
                          }`}
                        >
                          <Sun className="h-3.5 w-3.5" />
                          <span className="text-[11px]">{lang === 'ar' ? 'نهاري' : 'Light'}</span>
                        </button>
                        <button
                          onClick={() => setTheme('dark')}
                          className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-md font-bold text-xs transition-all cursor-pointer ${
                            theme === 'dark'
                              ? 'bg-gradient-to-r from-amber-400 to-amber-500 text-neutral-950 shadow-md'
                              : 'text-[#E8D3C0] hover:text-white hover:bg-white/5'
                          }`}
                        >
                          <Moon className="h-3.5 w-3.5" />
                          <span className="text-[11px]">{lang === 'ar' ? 'ليلي' : 'Dark'}</span>
                        </button>
                        <button
                          onClick={() => setTheme('system')}
                          className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-md font-bold text-xs transition-all cursor-pointer ${
                            theme === 'system'
                              ? 'bg-gradient-to-r from-amber-400 to-amber-500 text-neutral-950 shadow-md'
                              : 'text-[#E8D3C0] hover:text-white hover:bg-white/5'
                          }`}
                        >
                          <Monitor className="h-3.5 w-3.5" />
                          <span className="text-[11px]">{lang === 'ar' ? 'تلقائي' : 'Auto'}</span>
                        </button>
                      </div>
                    </div>

                    {/* Section 2: Quick Tools & Actions */}
                    <div className="space-y-1">
                      <div className="text-[10px] font-black text-amber-400/70 uppercase tracking-wider px-1 pt-1">
                        {lang === 'ar' ? 'أدوات المنصة' : 'Platform Tools'}
                      </div>

                      {/* Share App Item */}
                      <button
                        onClick={() => {
                          handleShareApp();
                          setShowToolsMenu(false);
                        }}
                        className="w-full flex items-center justify-between p-2 rounded-xl text-left rtl:text-right transition-all hover:bg-amber-400/10 hover:border-amber-400/30 border border-transparent group cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5">
                          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-300 group-hover:scale-105 transition-transform">
                            {copied ? <Check className="h-4 w-4 text-emerald-400 stroke-[3]" /> : <Share2 className="h-4 w-4" />}
                          </div>
                          <div>
                            <div className="text-xs font-bold text-white group-hover:text-amber-300 transition-colors">
                              {copied ? (lang === 'ar' ? 'تم نسخ الرابط!' : 'Link Copied!') : (lang === 'ar' ? 'مشاركة التطبيق' : 'Share App')}
                            </div>
                            <div className="text-[10px] text-[#E8D3C0]/70">
                              {lang === 'ar' ? 'مشاركة المنصة مع الأصدقاء' : 'Share platform with friends'}
                            </div>
                          </div>
                        </div>
                        {lang === 'ar' ? (
                          <ChevronLeft className="h-3.5 w-3.5 text-[#E8D3C0]/50 group-hover:text-amber-300 group-hover:-translate-x-0.5 transition-all" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5 text-[#E8D3C0]/50 group-hover:text-amber-300 group-hover:translate-x-0.5 transition-all" />
                        )}
                      </button>

                      {/* Contact App Item */}
                      <button
                        onClick={() => {
                          handleContactApp();
                          setShowToolsMenu(false);
                        }}
                        className="w-full flex items-center justify-between p-2 rounded-xl text-left rtl:text-right transition-all hover:bg-amber-400/10 hover:border-amber-400/30 border border-transparent group cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5">
                          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-500/15 border border-blue-500/30 text-blue-300 group-hover:scale-105 transition-transform">
                            <Mail className="h-4 w-4" />
                          </div>
                          <div>
                            <div className="text-xs font-bold text-white group-hover:text-amber-300 transition-colors">
                              {lang === 'ar' ? 'مراسلة الإدارة والدعم' : 'Message Support'}
                            </div>
                            <div className="text-[10px] text-[#E8D3C0]/70">
                              {lang === 'ar' ? 'تواصل مع فريق CityEve' : 'Contact CityEve team'}
                            </div>
                          </div>
                        </div>
                        {lang === 'ar' ? (
                          <ChevronLeft className="h-3.5 w-3.5 text-[#E8D3C0]/50 group-hover:text-amber-300 group-hover:-translate-x-0.5 transition-all" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5 text-[#E8D3C0]/50 group-hover:text-amber-300 group-hover:translate-x-0.5 transition-all" />
                        )}
                      </button>

                      {/* Scan QR Item */}
                      <button
                        onClick={() => {
                          handleScanQrClick();
                          setShowToolsMenu(false);
                        }}
                        className="w-full flex items-center justify-between p-2 rounded-xl text-left rtl:text-right transition-all hover:bg-amber-400/10 hover:border-amber-400/30 border border-transparent group cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5">
                          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 group-hover:scale-105 transition-transform">
                            <ScanLine className="h-4 w-4" />
                          </div>
                          <div>
                            <div className="text-xs font-bold text-white group-hover:text-amber-300 transition-colors">
                              {lang === 'ar' ? 'مسح باركود التذكرة' : 'Scan Ticket QR'}
                            </div>
                            <div className="text-[10px] text-[#E8D3C0]/70">
                              {lang === 'ar' ? 'التحقق من تذاكر الفعاليات' : 'Verify entry tickets'}
                            </div>
                          </div>
                        </div>
                        {lang === 'ar' ? (
                          <ChevronLeft className="h-3.5 w-3.5 text-[#E8D3C0]/50 group-hover:text-amber-300 group-hover:-translate-x-0.5 transition-all" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5 text-[#E8D3C0]/50 group-hover:text-amber-300 group-hover:translate-x-0.5 transition-all" />
                        )}
                      </button>

                      {/* Install App on Device Item */}
                      {onOpenInstallModal && (
                        <button
                          onClick={() => {
                            onOpenInstallModal();
                            setShowToolsMenu(false);
                          }}
                          className="w-full flex items-center justify-between p-2 rounded-xl text-left rtl:text-right transition-all hover:bg-amber-400/10 hover:border-amber-400/30 border border-transparent group cursor-pointer"
                        >
                          <div className="flex items-center gap-2.5">
                            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-purple-500/15 border border-purple-500/30 text-purple-300 group-hover:scale-105 transition-transform">
                              <Smartphone className="h-4 w-4" />
                            </div>
                            <div>
                              <div className="text-xs font-bold text-white group-hover:text-amber-300 transition-colors">
                                {lang === 'ar' ? 'تثبيت التطبيق على جهازك' : 'Install App on Device'}
                              </div>
                              <div className="text-[10px] text-[#E8D3C0]/70">
                                {lang === 'ar' ? 'تثبيت سريع للوصول المباشر' : 'Add to home screen'}
                              </div>
                            </div>
                          </div>
                          {lang === 'ar' ? (
                            <ChevronLeft className="h-3.5 w-3.5 text-[#E8D3C0]/50 group-hover:text-amber-300 group-hover:-translate-x-0.5 transition-all" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5 text-[#E8D3C0]/50 group-hover:text-amber-300 group-hover:translate-x-0.5 transition-all" />
                          )}
                        </button>
                      )}
                    </div>

                    {/* Section 3: Admin & Management (if user is admin) */}
                    {user?.isAdmin && (
                      <div className="space-y-1 pt-1 border-t border-[#78101F]/40">
                        <div className="text-[10px] font-black text-amber-400/70 uppercase tracking-wider px-1">
                          {lang === 'ar' ? 'الإدارة والتحكم' : 'Management'}
                        </div>
                        <button
                          onClick={() => {
                            if (elite) return window.location.assign('/?openAdmin=1&lang='+lang);
                            if (isAdminUnlocked) {
                              setActiveTab('admin');
                              window.scrollTo({ top: 0, behavior: 'smooth' });
                            } else {
                              setIsAdminLockModalOpen(true);
                            }
                            setShowToolsMenu(false);
                          }}
                          className="w-full flex items-center justify-between p-2 rounded-xl text-left rtl:text-right transition-all bg-gradient-to-r from-amber-500/15 to-transparent hover:from-amber-500/25 border border-amber-400/30 group cursor-pointer"
                        >
                          <div className="flex items-center gap-2.5">
                            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-tr from-amber-400 to-yellow-400 text-neutral-950 font-black shadow-md group-hover:scale-105 transition-transform">
                              <Crown className="h-4 w-4 stroke-[2.5]" />
                            </div>
                            <div>
                              <div className="text-xs font-black text-amber-300 group-hover:text-amber-200 transition-colors">
                                {lang === 'ar' ? 'لوحة إدارة CityEve' : 'CityEve Administration'}
                              </div>
                              <div className="text-[10px] text-[#E8D3C0]/80">
                                {lang === 'ar' ? 'إدارة الإعلانات والمستخدمين' : 'Manage platform & users'}
                              </div>
                            </div>
                          </div>
                          {lang === 'ar' ? (
                            <ChevronLeft className="h-3.5 w-3.5 text-amber-300 group-hover:-translate-x-0.5 transition-all" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5 text-amber-300 group-hover:translate-x-0.5 transition-all" />
                          )}
                        </button>
                        {eliteOwner && eliteOwner === user?.id && <a href={'/club?view=admin&lang='+lang} className="flex w-full items-center gap-2.5 rounded-xl border border-amber-400/30 bg-[#4b1023] p-2 text-xs font-bold text-[#ffe4a8]">
                          <Crown className="size-8 shrink-0 rounded-lg bg-[#efca81] p-2 text-[#4b1023]"/>
                          {lang==='ar'?'لوحة إدارة CityEve Elite':'CityEve Elite Administration'}
                        </a>}
                      </div>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>
    </header>
  );
};
