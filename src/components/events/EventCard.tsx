import { BookingClicks } from './BookingClicks';
import { savedKey } from '../../lib/adEdition';
import { EventSocial } from './EventSocial';
import { OfferPrice } from '../BookingOffer';
import { byName } from '../../../shared/approvalBooking.js';
import { showInterest } from '../../lib/pushPrompt';
import { useAdVisibility } from '../../lib/useViewCount';
import { cairoEventStart } from '../../../shared/eventStartTime.js';
import { getPublishedAdState, isPublishedAdExpired, recordedEventDate } from '../../../shared/eventExpiry.js';
import React, { useRef, useState, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { DanceEvent, getStyleLabel } from '../../types';
import { Volume2, VolumeX, MapPin, Calendar, Star, Share2, Phone, MessageCircle, Clock, CheckCircle, ShieldAlert, Trash2, Edit, Pause, Play, Maximize2, Eye, EyeOff, BarChart3, Crown, Sparkles, UserCheck, User, BellRing, Smartphone, Radio, ZoomIn } from 'lucide-react';
import { motion } from 'motion/react';
import { formatDate, getDaysRemainingBeforeExpiry } from '../../utils/dateUtils';
import { isGoogleDriveUrl, getGoogleDrivePreviewUrl, getSafePlayableVideoUrl } from '../../lib/mediaUtils';
import { FullscreenVideoModal } from './FullscreenVideoModal';
import { EventImageLightboxModal } from './EventImageLightboxModal';
import { useBroadcast } from '../modals/BroadcastPushModal';
import { recordAdReportAction } from '../../lib/adReporting';
import { logAnalyticsEvent } from '../../lib/firebase';
import { getVideoLimitMessage, getVideoViewerKey, reserveVideoPlay } from '../../lib/videoPlaybackLimit';

interface EventCardProps {
  event: DanceEvent;
  index?: number;
  onOpenMap: (event: DanceEvent) => void;
  onOpenShare: (event: DanceEvent) => void;
  overrideAdType?: 'vip' | 'standard' | 'free';
  isFavoritesTab?: boolean;
  hideAdminControls?: boolean;
  isHighlighted?: boolean;
  isAdPreview?: boolean;
  previewLanguage?: 'ar' | 'en';
}

export const EventCard: React.FC<EventCardProps> = ({ event, index, onOpenMap, onOpenShare, overrideAdType, isFavoritesTab, hideAdminControls, isHighlighted, isAdPreview, previewLanguage }) => {
  const { 
    lang: appLanguage,
    toggleLikeEvent, 
    user, 
    bookTicket, 
    openGuestAlert, 
    togglePauseEvent,
    setEditingEvent,
    setActiveTab,
    setAdminSelectedUserId,
    setSelectedViewsEvent,
    openAdReport
  } = useApp();

  const lang = previewLanguage || appLanguage;
  const eventDate = recordedEventDate(event);
  const start = cairoEventStart(eventDate.slice(0, 10), event.eventStartTime);
  const startLabel = start && new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-US', {
    timeZone: 'Africa/Cairo', hour: 'numeric', minute: '2-digit',
  }).format(new Date(start));
  const displayAdType = overrideAdType || event.adType;
  const active = getPublishedAdState(event) === 'active';

  const { reportCardRef, viewCount } = useAdVisibility(event, user, active && !isAdPreview);
  // URL conversion alone cannot distinguish an image from a playable video.
  const mediaUrl = event.mediaUrl?.trim() || '';
  const drivePreview = isGoogleDriveUrl(mediaUrl);
  const videoMedia = event.mediaType
    ? event.mediaType === 'video'
    : /^data:video\//i.test(mediaUrl) || /\.(mp4|webm|mov|m4v|ogv|ogg|avi|mkv)$/i.test(mediaUrl.split(/[?#]/, 1)[0])
      || /\/video\/upload\//i.test(mediaUrl);
  const videoSrc = !drivePreview && videoMedia ? getSafePlayableVideoUrl(mediaUrl) : '';

  const videoRef = useRef<HTMLVideoElement>(null);
  const playbackCountedRef = useRef(false);

  const viewerKey = getVideoViewerKey(user?.id);
  const contactPhone = event.contact?.phone?.trim();
  const contactWhatsapp = event.contact?.whatsapp?.replace(/\D/g, '');
  const [shareTarget, setShareTarget] = useState<HTMLSpanElement | null>(null);
  const [isMuted, setIsMuted] = useState(true);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isFullscreenVideoOpen, setIsFullscreenVideoOpen] = useState(false);
  const [aspectRatioClass, setAspectRatioClass] = useState('aspect-[16/10]');
  const [imageAspectRatioClass, setImageAspectRatioClass] = useState('aspect-[16/10]');
  const [showAdminTools, setShowAdminTools] = useState(false);
  const [isDescExpanded, setIsDescExpanded] = useState(false);
  const openBroadcast = useBroadcast();
  const [isLightboxOpen, setIsLightboxOpen] = useState(false);

  useEffect(() => {
    playbackCountedRef.current = false;
  }, [event.id, viewerKey]);

  const startVideoPlayback = () => {
    if (!videoRef.current) return;
    if (!isAdPreview && !playbackCountedRef.current) {
      const reservation = reserveVideoPlay(event.id, viewerKey);
      if (!reservation.allowed) {
        videoRef.current.pause();
        setIsPlaying(false);
        alert(getVideoLimitMessage(lang === 'ar'));
        return;
      }
      playbackCountedRef.current = true;
    }
    videoRef.current.play().then(() => setIsPlaying(true)).catch(() => {});
  };

  useEffect(() => {
    playbackCountedRef.current = false;
    setAspectRatioClass('aspect-[16/10]');
    setImageAspectRatioClass('aspect-[16/10]');
  }, [event.mediaUrl]);

  const openFullscreenVideo = (e?: React.MouseEvent) => {
    if (e) {
      e.stopPropagation();
      e.preventDefault();
    }
    if (videoRef.current) {
      videoRef.current.pause();
      setIsPlaying(false);
    }
    setIsFullscreenVideoOpen(true);
  };

  const toggleMute = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (videoRef.current) {
      videoRef.current.muted = !isMuted;
      setIsMuted(!isMuted);
    }
  };

  const togglePlay = (e?: React.MouseEvent) => {
    if (e) {
      e.stopPropagation();
      e.preventDefault();
    }
    if (videoRef.current) {
      if (videoRef.current.paused || videoRef.current.ended) {
        startVideoPlayback();
      } else {
        videoRef.current.pause();
        setIsPlaying(false);
      }
    }
  };

  const isLiked = user?.likedEventIds.includes(savedKey(event));
  const expiryInfo = getDaysRemainingBeforeExpiry(event);
  const isExpired = isPublishedAdExpired(event);

  const categoryLabels: Record<string, { ar: string; en: string; color: string }> = {
    party: { ar: 'حفلة وسهرة', en: 'Party & Social', color: 'bg-purple-500/20 text-purple-300 border-purple-500/30' },
    course: { ar: 'كورس متخصّص', en: 'Masterclass', color: 'bg-sky-500/20 text-sky-300 border-sky-500/30' },
    trip: { ar: 'رحلة / معسكر', en: 'Dance Camp', color: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' },
    exhibition: { ar: 'معارض ومؤتمرات', en: 'Exhibition & Conference', color: 'bg-rose-500/20 text-rose-300 border-rose-500/30' }
  };

  const currentCat = categoryLabels[event.category] || categoryLabels.party;

  return (
    <motion.div
      ref={reportCardRef}
      id={`event-${event.id}`}
      layout
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.95 }}
      transition={{ duration: 0.3 }}
      className={`group relative flex flex-col overflow-hidden rounded-3xl border transition-all duration-300 hover:-translate-y-1.5 ${
        isHighlighted
          ? 'ring-4 ring-amber-500 shadow-[0_0_60px_rgba(245,158,11,0.5)] border-amber-400 scale-[1.01] z-30'
          : isExpired
            ? 'border-neutral-200 dark:border-white/5 bg-white/70 dark:bg-neutral-900/60 opacity-80 shadow-md dark:shadow-[0_15px_35px_rgba(0,0,0,0.5)]'
            : displayAdType === 'vip'
              ? 'border-amber-400/60 dark:border-amber-500/40 bg-white dark:bg-neutral-900 shadow-xl shadow-amber-500/10 dark:shadow-[0_22px_48px_rgba(245,158,11,0.12)] hover:border-amber-500 dark:hover:border-amber-400/80 hover:shadow-2xl'
              : 'border-neutral-200 dark:border-white/10 bg-white dark:bg-neutral-900 shadow-lg dark:shadow-[0_22px_48px_rgba(0,0,0,0.7)] hover:border-neutral-300 dark:hover:border-white/25 hover:shadow-xl'
      }`}
    >

      {/* Follow the card's rounded corners without changing its content width. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-30 overflow-hidden rounded-[inherit]">
        {['start-0 border-e', 'end-0 border-s'].map(side => (
          <div key={side} className={`absolute inset-y-0 w-1.5 ${side} ${
            isExpired
              ? 'border-transparent bg-neutral-700 dark:bg-neutral-800'
              : displayAdType === 'vip'
                ? 'bg-gradient-to-b from-[#5B0813] via-[#8B1528] to-[#5B0813] border-amber-400/50 shadow-[0_0_12px_rgba(120,16,31,0.7)]'
                : 'bg-gradient-to-b from-[#5B0813] via-[#78101F] to-[#5B0813] border-[#78101F]/60 shadow-[0_0_8px_rgba(91,8,19,0.5)]'
          }`} />
        ))}
        <div className={`absolute inset-x-0 bottom-0 h-6 rounded-b-[inherit] border-x-[6px] border-b-[3px] ${
          isExpired ? 'border-neutral-700 dark:border-neutral-800' : 'border-[#5B0813]'
        }`} />
      </div>

      {/* Topmost accent border line */}
      <div className={`h-1 w-full shrink-0 bg-gradient-to-r ${
        displayAdType === 'vip' 
          ? 'from-amber-600 via-amber-400 to-amber-500 animate-pulse' 
          : 'from-neutral-400 via-neutral-300 to-neutral-400 dark:from-neutral-700 dark:via-neutral-500 dark:to-neutral-600'
      }`} />

      {/* Top Header Labeling to mark beginning of the ad container */}
      <div className={`px-4 py-2.5 min-h-[40px] flex items-center justify-between text-[11px] font-black tracking-wide uppercase border-b select-none shrink-0 ${
        displayAdType === 'vip'
          ? 'bg-gradient-to-r from-amber-500/15 via-amber-500/5 to-transparent border-amber-500/20 text-amber-700 dark:text-amber-400'
          : 'bg-neutral-100/70 dark:bg-neutral-950/40 border-neutral-200 dark:border-white/5 text-neutral-500 dark:text-neutral-400'
      }`} dir={lang === 'ar' ? 'rtl' : 'ltr'}>
        <div className="flex items-center gap-1.5">
          {displayAdType === 'vip' ? (
            <>
              <Crown className="h-3.5 w-3.5 text-amber-500 animate-pulse" />
              <span>{lang === 'ar' ? 'إعلان VIP' : 'VIP AD'}</span>
            </>
          ) : displayAdType === 'standard' ? (
            <span>{lang === 'ar' ? 'إعلان مميز' : 'Featured ad'}</span>
          ) : null}
        </div>
        <div className="text-[10px] font-mono opacity-60">
          {event.adNumber ? `${lang === 'ar' ? 'رقم الإعلان' : 'AD'} #${event.adNumber}` : ''}
        </div>
      </div>

      {/* Floating Top Badges at the Media boundary (centered vertically on the line) */}
      <div className="absolute top-[40px] -translate-y-1/2 inset-x-2.5 z-30 flex items-center justify-between pointer-events-none">
        <div className="flex items-center gap-1.5 pointer-events-auto">
          <span className={`rounded-lg px-2.5 py-0.5 text-[10px] font-bold border backdrop-blur-md shadow-md ${currentCat.color}`}>
            {lang === 'ar' ? currentCat.ar : currentCat.en}
          </span>
          {user?.isAdmin && !hideAdminControls && !isAdPreview && (
            <span 
              className="flex h-6 px-2 items-center justify-center rounded-lg bg-neutral-950/90 border border-amber-500/30 text-[10px] font-extrabold text-amber-400 font-mono shadow-md backdrop-blur-sm" 
              title={lang === 'ar' ? 'الترتيب في الصفحة' : 'Page order'}
            >              #{typeof index === 'number' && !Number.isNaN(index) ? index + 1 : ''}
              {typeof event.position === 'number' && !Number.isNaN(event.position) && event.position !== 999999 && event.position !== 0 && (
                <span className="text-[10px] text-neutral-400 font-bold ml-1">
                  ({event.position})
                </span>
              )}
              {(index === undefined || Number.isNaN(index)) && (event.position === undefined || Number.isNaN(event.position) || event.position === 999999 || event.position === 0) && '-'}            </span>
          )}
        </div>

        {/* Expiry Timer Badge */}
        {!isExpired && (
          <span className="flex items-center gap-1 rounded-lg bg-neutral-950/80 px-2.5 py-0.5 text-[10px] font-mono font-bold text-amber-400 border border-neutral-800 backdrop-blur-md pointer-events-auto shadow-md">
            <Clock className="h-2.5 w-2.5 text-amber-400" />
            <span>{lang === 'ar' ? `ينتهي بعد: ${expiryInfo.days > 0 ? `${expiryInfo.days} يوم` : `${expiryInfo.hours} ساعة`}` : `${expiryInfo.days > 0 ? `${expiryInfo.days}d` : `${expiryInfo.hours}h`} left`}</span>
          </span>
        )}
      </div>

      {/* Expired Ribbon Warning if expired */}
      {isExpired && (
        <div className="absolute top-0 inset-x-0 z-30 bg-red-600 py-1 px-4 text-center text-xs font-bold text-white shadow-md backdrop-blur-sm flex items-center justify-center gap-1.5">
          <ShieldAlert className="h-4 w-4" />
          <span>
            {lang === 'ar'
              ? 'انتهت مدة عرض الإعلان'
              : 'This ad has expired'}
          </span>
        </div>
      )}





      {/* Admin Floating Control Toolbar */}
      {user?.isAdmin && !hideAdminControls && !isAdPreview && (
        <div className="absolute top-14 left-4 right-4 z-30 flex flex-wrap gap-2 justify-end pointer-events-none">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              e.preventDefault();
              setShowAdminTools((open) => !open);
            }}
            aria-expanded={showAdminTools}
            aria-label={lang === 'ar' ? (showAdminTools ? 'إخفاء أدوات الإدارة' : 'إظهار أدوات الإدارة') : (showAdminTools ? 'Hide admin tools' : 'Show admin tools')}
            title={lang === 'ar' ? (showAdminTools ? 'إخفاء أدوات الإدارة' : 'إظهار أدوات الإدارة') : (showAdminTools ? 'Hide admin tools' : 'Show admin tools')}
            className="pointer-events-auto flex h-10 items-center gap-1.5 rounded-xl border border-amber-500/50 bg-neutral-950/90 px-3 text-xs font-bold text-amber-400 shadow-md hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
          >
            <span aria-hidden="true">{showAdminTools ? '×' : '⋯'}</span>
            <span>{lang === 'ar' ? 'أدوات الإدارة' : 'Admin tools'}</span>
          </button>
          {showAdminTools && (
          <div className="pointer-events-auto flex flex-wrap gap-2 bg-neutral-950/40 p-1.5 rounded-2xl backdrop-blur-md border border-white/10 shadow-xl">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                e.preventDefault();
                setShowAdminTools(false);
                openAdReport(event);
              }}
              className="flex h-9 items-center gap-1.5 rounded-xl border border-blue-400/50 bg-blue-700 px-2.5 text-xs font-bold text-white hover:bg-blue-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400"
            >
              <BarChart3 aria-hidden="true" className="h-4 w-4" />
              {lang === 'ar' ? 'تقارير' : 'Reports'}
            </button>
            {/* Position Display */}
            <div 
              className="flex h-9 px-3 items-center justify-center rounded-xl bg-neutral-950/80 border border-amber-500/50 text-[11px] font-black text-amber-400 font-mono shadow-md select-all"
              title={lang === 'ar' ? 'الترتيب في الصفحة والموضع' : 'Page order & position'}
            >
              #{typeof index === 'number' && !Number.isNaN(index) ? index + 1 : ''}
              {typeof event.position === 'number' && !Number.isNaN(event.position) && event.position !== 999999 && event.position !== 0 && (
                <span className="text-[10px] text-neutral-400 font-bold ml-1">
                  ({event.position})
                </span>
              )}
              {(index === undefined || Number.isNaN(index)) && (event.position === undefined || Number.isNaN(event.position) || event.position === 999999 || event.position === 0) && '-'}
            </div>
            {/* Creator Profile Button */}
            {event.creatorId && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                  setAdminSelectedUserId(event.creatorId!);
                  setActiveTab('admin');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="flex h-9 w-9 items-center justify-center rounded-xl bg-purple-600 hover:bg-purple-500 text-white shadow-md transition-all border border-purple-500/30 hover:scale-105 active:scale-95 cursor-pointer"
                title={lang === 'ar' ? 'عرض ملف منشئ الإعلان' : 'View Ad Creator Profile'}
              >
                <User className="h-4.5 w-4.5 stroke-[2.5]" />
              </button>
            )}
            {/* Broadcast Push Alert Button (Admin Only) */}
            <button
              onClick={(e) => {
                e.stopPropagation();
                e.preventDefault();
                openBroadcast(event);
              }}
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-tr from-amber-600 to-amber-500 hover:from-amber-500 hover:to-amber-400 text-neutral-950 shadow-md transition-all border border-amber-400/50 hover:scale-105 active:scale-95 cursor-pointer"
              title={lang === 'ar' ? 'بث إشعار فوري لشاشات الموبايل (مثل الواتساب 📱)' : 'Broadcast Push Notification to Mobile Screens'}
            >
              <BellRing className="h-4.5 w-4.5 stroke-[2.5] animate-bounce" />
            </button>
            {/* Pause / Resume button */}
            <button
              onClick={(e) => {
                e.stopPropagation();
                e.preventDefault();
                togglePauseEvent(event.id);
              }}
              className={`flex h-9 w-9 items-center justify-center rounded-xl shadow-md transition-all border hover:scale-105 active:scale-95 cursor-pointer ${
                event.isPaused 
                  ? 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-500/30' 
                  : 'bg-amber-500 hover:bg-amber-400 text-neutral-950 border-amber-400/30'
              }`}
              title={event.isPaused 
                ? (lang === 'ar' ? 'إعادة تشغيل الإعلان' : 'Resume Ad') 
                : (lang === 'ar' ? 'إيقاف مؤقت للإعلان' : 'Pause Ad')
              }
            >
              {event.isPaused ? <Play className="h-4.5 w-4.5 fill-current" /> : <Pause className="h-4.5 w-4.5 fill-current" />}
            </button>
            {/* Edit button */}
            <button
              onClick={(e) => {
                e.stopPropagation();
                e.preventDefault();
                setEditingEvent(event);
                setActiveTab('edit_ad_admin');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 hover:bg-blue-500 text-white shadow-md transition-all border border-blue-500/30 hover:scale-105 active:scale-95 cursor-pointer"
              title={lang === 'ar' ? 'تعديل الإعلان' : 'Edit Ad'}
            >
              <Edit className="h-4.5 w-4.5 stroke-[2.5]" />
            </button>

          </div>
          )}
        </div>
      )}

      {/* Banner Media Section (Video or Image) */}
      <div className={`relative w-full overflow-hidden bg-neutral-950 transition-all duration-500 ${drivePreview || videoSrc ? aspectRatioClass : imageAspectRatioClass}`}>
        {/* Paused Overlay with 'X' mark */}
        {event.isPaused && (
          <div className="absolute inset-0 z-20 bg-neutral-950/80 backdrop-blur-[2px] flex flex-col items-center justify-center gap-2">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-red-600/20 text-red-500 border border-red-500/40 shadow-xl">
              <span className="text-2xl font-black font-sans leading-none">X</span>
            </div>
            <span className="text-xs font-extrabold text-red-400 uppercase tracking-wider px-2.5 py-1 bg-red-950/60 border border-red-800/40 rounded-lg">
              {lang === 'ar' ? 'موقوف مؤقتاً (مخفي عن المستخدمين)' : 'Temporarily Paused (Hidden from users)'}
            </span>
          </div>
        )}
        {drivePreview ? (
          <iframe
            src={getGoogleDrivePreviewUrl(event.mediaUrl) || event.mediaUrl}
            className="h-full w-full border-0 bg-neutral-950"
            allow="encrypted-media; picture-in-picture"
            referrerPolicy="no-referrer"
          />
        ) : videoSrc ? (
          <video
            ref={videoRef}
            src={videoSrc}
            poster={event.thumbnailUrl || undefined}
            playsInline
            muted={isMuted}
            loop={false}
            onPlay={() => setIsPlaying(true)}
            onPause={() => setIsPlaying(false)}
            onEnded={() => {
              playbackCountedRef.current = false;
              setIsPlaying(false);
            }}
            onLoadedMetadata={(e) => {
              const video = e.currentTarget;
              if (video.videoHeight > video.videoWidth) {
                setAspectRatioClass('aspect-[9/16] max-h-[500px] sm:max-h-[550px]');
              } else {
                setAspectRatioClass('aspect-[16/10]');
              }
            }}
            className="h-full w-full object-contain transition-transform duration-700 group-hover:scale-[1.01]"
          />
        ) : (
          <div 
            className="relative w-full cursor-pointer group/img overflow-hidden flex items-center justify-center bg-neutral-950"
            onClick={() => setIsLightboxOpen(true)}
            title={lang === 'ar' ? 'اضغط لعرض وتكبير الصورة بالكامل' : 'Click to view full image'}
          >
            <img
              src={event.mediaUrl}
              alt={lang === 'ar' ? event.titleAr : event.titleEn}
              onLoad={(e) => {
                const image = e.currentTarget;
                const ratio = image.naturalWidth / image.naturalHeight;
                setImageAspectRatioClass(ratio >= 1.2 ? 'aspect-video' : ratio <= 0.85 ? 'aspect-[4/5] max-h-[720px]' : 'aspect-square max-h-[680px]');
              }}
              decoding="async"
              className="w-full h-full object-contain transition-transform duration-700 group-hover:scale-[1.02] block"
            />
            {/* Subtle Zoom Pill Badge */}
            <div className="absolute bottom-2.5 right-2.5 z-20 flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-neutral-950/75 hover:bg-neutral-950/90 text-white text-[11px] font-bold backdrop-blur-md border border-white/15 shadow-lg transition-all transform opacity-80 group-hover/img:opacity-100 group-hover/img:scale-105">
              <ZoomIn className="h-3.5 w-3.5 text-amber-400" />
              <span>{lang === 'ar' ? 'تكبير الصورة' : 'Full View'}</span>
            </div>
          </div>
        )}
        {videoSrc && (
          <button
            type="button"
            onClick={(e) => togglePlay(e)}
            className={`absolute inset-0 z-10 flex items-center justify-center bg-black/5 transition-opacity cursor-pointer group/play ${isPlaying ? 'opacity-0 hover:opacity-100' : 'opacity-100'}`}
            aria-label={isPlaying ? (lang === 'ar' ? 'إيقاف الفيديو' : 'Pause video') : (lang === 'ar' ? 'تشغيل الفيديو' : 'Play video')}
          >
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-neutral-950/80 text-white backdrop-blur-md border border-white/10 group-hover/play:scale-110 transition-transform">
              {isPlaying ? <Pause className="h-7 w-7 fill-current" /> : <Play className="h-7 w-7 fill-current ms-1" />}
            </span>
          </button>
        )}
      </div>
        <div className="flex flex-1 flex-col p-2.5 sm:p-3.5 relative z-10 bg-white dark:bg-neutral-900 border-t border-neutral-200 dark:border-neutral-800 transition-colors">
          {/* Content Box (Title, Price, description) */}
          <div className="mb-2.5">
            <h3 className="mb-1 text-xs sm:text-sm font-black tracking-tight text-neutral-900 dark:text-white line-clamp-2 leading-snug">
              {lang === 'ar' ? event.titleAr : event.titleEn}
            </h3>
            {/* Price Badge */}
            {!(event.showBookingButton && event.adminBookingPrice) && (event.priceAr || event.priceEn) && (
              <div className="mb-2 inline-block rounded-md bg-amber-500/10 px-2 py-0.5 border border-amber-500/30">
                <span className="text-[11px] font-black tracking-wide text-amber-700 dark:text-amber-400">
                  {lang === 'ar' ? event.priceAr : event.priceEn}
                </span>
              </div>
            )}
          <p className={`text-[15px] text-neutral-700 dark:text-neutral-200 leading-[1.6] font-[Arial,system-ui,sans-serif] ${isDescExpanded ? '' : 'line-clamp-2'}`}>
            {lang === 'ar' ? (event.descriptionAr || event.descriptionEn) : (event.descriptionEn || event.descriptionAr)}
          </p>
          {((lang === 'ar' ? (event.descriptionAr || event.descriptionEn) : (event.descriptionEn || event.descriptionAr)) || '').length > 120 && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                e.preventDefault();
                if (!isDescExpanded && active && !isAdPreview) showInterest(event.id);
                setIsDescExpanded(!isDescExpanded);
              }}
              className="mt-1 text-[10px] font-bold text-amber-700 dark:text-amber-400 hover:text-amber-800 dark:hover:text-amber-300 transition-colors cursor-pointer flex items-center gap-1 focus:outline-none bg-amber-500/10 hover:bg-amber-500/20 px-2 py-0.5 rounded-md border border-amber-500/20 hover:border-amber-500/40"
            >
              <span>
                {isDescExpanded 
                  ? (lang === 'ar' ? 'عرض تفاصيل أقل ⬆️' : 'Show less details ⬆️') 
                  : (lang === 'ar' ? 'مزيد من التفاصيل... ⬇️' : 'More details... ⬇️')
                }
              </span>
            </button>
          )}
        </div>

        {/* Date, Organizer & Location Details */}
        <div className="space-y-1 mb-2.5 rounded-xl bg-white dark:bg-neutral-950 p-2 sm:p-2.5 border border-neutral-200 dark:border-neutral-800 text-[11px] sm:text-xs shadow-2xs transition-colors">
          {/* Event Date */}
          {eventDate && <div className="flex items-center gap-2.5 text-neutral-950 dark:text-neutral-200">
            <Calendar className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span className="font-bold">{formatDate(eventDate, lang)}{startLabel && ` · ${startLabel}`}</span>
          </div>}

          {/* Organizer Name */}
          {event.contact?.organizerName && (
            <div className="flex items-center gap-2.5 text-neutral-950 dark:text-neutral-200">
              <UserCheck className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <div className="flex items-center gap-1.5 overflow-hidden">
                <span className="text-neutral-500 dark:text-neutral-400 font-medium shrink-0">{lang === 'ar' ? 'المنظم:' : 'Organizer:'}</span>
                <span className="font-bold text-neutral-950 dark:text-white truncate">{event.contact.organizerName}</span>
              </div>
            </div>
          )}

          {/* Venue, Area & Governorate */}
          {(event.location?.nameAr || event.location?.nameEn || event.location?.addressAr || event.location?.addressEn || event.location?.areaAr || event.location?.areaEn || event.location?.governorateAr || event.location?.governorateEn || event.location?.googleMapsUrl?.trim()) && <div 
            onClick={() => {
              if (!event.location?.googleMapsUrl?.trim()) return;
              onOpenMap(event);
              if (!isAdPreview) logAnalyticsEvent('clicks_maps');
            }}
            className="flex items-start justify-between gap-2 text-neutral-950 dark:text-neutral-300 hover:text-amber-600 dark:hover:text-amber-400 cursor-pointer group/map transition-colors pt-1 border-t border-neutral-100 dark:border-neutral-800/60"
          >
            <div className="flex items-start gap-2.5 overflow-hidden min-w-0">
              <MapPin className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5 group-hover/map:scale-110 transition-transform" />
              <div className="flex flex-col min-w-0">
                <span className="truncate underline decoration-neutral-300 dark:decoration-neutral-700 group-hover/map:decoration-amber-500 font-bold leading-tight">
                  {lang === 'ar' ? event.location.nameAr : event.location.nameEn}
                </span>
                {(event.location?.areaAr || event.location?.governorateAr || event.location?.areaEn || event.location?.governorateEn || event.location?.addressAr || event.location?.addressEn) && (
                  <span className="text-[11px] text-neutral-600 dark:text-neutral-400 font-semibold mt-0.5 leading-tight">
                    {lang === 'ar' 
                      ? [event.location?.areaAr, event.location?.governorateAr].filter(Boolean).join(' - ') || event.location?.addressAr
                      : [event.location?.areaEn, event.location?.governorateEn].filter(Boolean).join(' - ') || event.location?.addressEn
                    }
                  </span>
                )}
              </div>
            </div>
            {event.location?.googleMapsUrl && event.location.googleMapsUrl.trim().length > 0 && (
              <span className="text-xs sm:text-sm text-neutral-950 font-black shrink-0 bg-amber-400 border border-amber-500 px-3 py-1.5 rounded-xl tracking-wide font-sans mt-0.5 shadow-sm inline-flex items-center gap-1.5">
                <MapPin className="h-4 w-4" />
                {lang === 'ar' ? 'استخدم الخريطة' : 'Use Map'}
              </span>
            )}
          </div>}
        </div>

        {/* Admin Event Reference Number Badge */}
        {user?.isAdmin && !hideAdminControls && !isAdPreview && event.eventRef && (
          <div className="mb-3 px-3 py-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-500/20 text-indigo-900 dark:text-indigo-400 font-mono text-xs flex items-center justify-between">
            <span className="font-semibold">{lang === 'ar' ? 'الرقم المرجعي (أدمن فقط):' : 'Reference Number (Admin Only):'}</span>
            <span className="font-bold bg-white dark:bg-indigo-500/10 text-neutral-950 dark:text-indigo-300 px-2 py-0.5 rounded border border-indigo-200 dark:border-indigo-500/30">{event.eventRef}</span>
          </div>
        )}

        {/* Admin Event Creator Info Badge */}
        {user?.isAdmin && !hideAdminControls && !isAdPreview && (
          <div 
            onClick={(e) => {
              if (event.creatorId) {
                e.preventDefault();
                e.stopPropagation();
                setAdminSelectedUserId(event.creatorId);
                setActiveTab('admin');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }
            }}
            className={`mb-3 px-3 py-1.5 rounded-xl bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-500/20 text-purple-900 dark:text-purple-400 font-sans text-xs flex flex-col gap-1 transition-all ${event.creatorId ? 'cursor-pointer hover:bg-purple-100 dark:hover:bg-purple-900/50 hover:border-purple-500/50 active:scale-[0.98]' : ''}`}
          >
            <span className="font-semibold flex items-center justify-between">
              <span>{lang === 'ar' ? 'معلومات الإنشاء (أدمن فقط):' : 'Creation Info (Admin Only):'}</span>
              {event.creatorId && (
                <User className="w-3.5 h-3.5" />
              )}
            </span>
            <span className="font-bold text-[11px] bg-white dark:bg-purple-500/10 text-neutral-950 dark:text-purple-300 px-2 py-1 rounded border border-purple-200 dark:border-purple-500/30">
              {event.createdByAdmin === true || (!event.creatorId && (event.contact.organizerName === 'إدارة DWM للرقص' || event.contact.organizerName === 'الإدارة')) 
                ? (lang === 'ar' ? 'تم إنشاء هذا الإعلان بواسطة الإدارة' : 'This ad was created by Management')
                : (lang === 'ar' 
                    ? `تم إنشاء هذا الإعلان بواسطة المستخدم (${event.creatorName || event.contact.organizerName})` 
                    : `This ad was created by User (${event.creatorName || event.contact.organizerName})`)
              }
            </span>
          </div>
        )}

        {/* Admin Direct Mobile Push Broadcast Bar */}
        {user?.isAdmin && !hideAdminControls && !isAdPreview && (
          <div className="mb-3 px-3.5 py-2.5 rounded-2xl bg-gradient-to-r from-amber-500/15 via-amber-500/5 to-transparent border border-amber-500/30 flex items-center justify-between gap-2 shadow-sm">
            <div className="flex items-center gap-2 text-xs text-amber-900 dark:text-amber-300 font-bold">
              <Smartphone className="w-4 h-4 text-amber-500 shrink-0" />
              <span>{lang === 'ar' ? 'إشعار شاشات الموبايل (Push):' : 'Broadcast Lock Screen Push:'}</span>
            </div>
            <button
              onClick={(e) => {
                e.stopPropagation();
                e.preventDefault();
                openBroadcast(event);
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-neutral-950 font-black text-xs shadow-md transition-all hover:scale-105 active:scale-95 cursor-pointer shrink-0"
              title={lang === 'ar' ? 'إرسال إشعار فوري لجميع المستخدمين على شاشات الموبايل' : 'Broadcast to all user mobile screens'}
            >
              <BellRing className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'إرسال إشعار للمستخدمين 📱' : 'Send Push Alert 📱'}</span>
            </button>
          </div>
        )}

        {/* Action Buttons Bar: Views & Icons on Row 1, Full-width Book Now on Row 2 */}
        <div className="pt-2 sm:pt-2.5 border-t border-neutral-200 dark:border-neutral-800 mt-auto space-y-2">
          {/* Row 1: Views Counter + All Action Icons (Phone, WhatsApp, Share, Favorite) */}
          <div className="flex items-center justify-between gap-1.5 sm:gap-2 w-full">
            {/* Views Counter Badge */}
            {(() => {
              const isAdmin = !!user?.isAdmin;
              const isViewsVisible = event.showViewsCountToAdvertiser === true;
              const canAdvertiserView = Boolean(user?.id && event.creatorId === user.id && isViewsVisible);
              if (isAdPreview || (!isAdmin && !canAdvertiserView)) return null;

              if (isAdmin) {
                return (
                  <button
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      if (isAdPreview) return;
                      setSelectedViewsEvent(event);
                    }}
                    className={`flex h-10 items-center justify-center gap-1.5 rounded-xl px-2.5 sm:px-3 text-xs font-bold transition-all cursor-pointer active:scale-95 shadow-2xs shrink-0 ${
                      !isViewsVisible
                        ? 'bg-neutral-500/10 hover:bg-neutral-500/20 text-neutral-500 dark:text-neutral-400 border border-dashed border-neutral-400/40 hover:border-neutral-400/60'
                        : 'bg-blue-500/10 hover:bg-blue-500/20 text-blue-600 dark:text-blue-400 border border-blue-500/20 hover:border-blue-500/40'
                    }`}
                    title={
                      !isViewsVisible
                        ? (lang === 'ar' ? '🔒 عداد المشاهدات متاح للإدارة فقط - انقر لعرض تقرير الإحصائيات 📊' : '🔒 Views count is admin-only - Click for analytics 📊')
                        : (lang === 'ar' ? 'انقر لعرض تفاصيل وإحصائيات مشاهدات الإعلان (خاص بالإدارة) 📊' : 'Click to view ad views analytics (Admin only) 📊')
                    }
                  >
                    {!isViewsVisible ? (
                      <EyeOff className="h-4 w-4 shrink-0 text-neutral-500 dark:text-neutral-400" />
                    ) : (
                      <Eye className="h-4 w-4 shrink-0 text-blue-500" />
                    )}
                    <span className="text-[11px] sm:text-xs font-bold">
                      {lang === 'ar' ? 'عدد المشاهدات' : 'Views'}
                    </span>
                    <span className="font-mono font-black">{viewCount}</span>
                    {!isViewsVisible && (
                      <span className="text-[9px] font-bold px-1 py-0.5 rounded bg-neutral-200 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 leading-none">
                        {lang === 'ar' ? 'مخفي' : 'Hidden'}
                      </span>
                    )}
                  </button>
                );
              }

              // Only the authorized advertiser sees this count (without the admin report).
              return (
                <div
                  className="flex h-10 items-center justify-center gap-1.5 rounded-xl px-2.5 sm:px-3 text-xs font-bold bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20 shadow-2xs select-none shrink-0"
                  title={lang === 'ar' ? `عدد المشاهدات: ${viewCount}` : `Views: ${viewCount}`}
                >
                  <Eye className="h-4 w-4 shrink-0 text-blue-500" />
                  <span className="text-[11px] sm:text-xs font-bold text-neutral-700 dark:text-neutral-300">
                    {lang === 'ar' ? 'عدد المشاهدات' : 'Views'}
                  </span>
                  <span className="font-mono font-black text-blue-600 dark:text-blue-400">{viewCount}</span>
                </div>
              );
            })()}

            {/* Action Icons Group: Phone, WhatsApp, Share, Favorite */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 ms-auto">
              {contactPhone && (
                <button
                  type="button"
                  disabled={isAdPreview}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!user?.isAdmin) recordAdReportAction(event.id, 'phone');
                    if (!user) {
                      openGuestAlert('contact');
                      return;
                    }
                    logAnalyticsEvent('clicks_phone');
                    window.location.href = `tel:${contactPhone}`;
                  }}
                  className="flex h-10 w-10 items-center justify-center rounded-xl bg-neutral-100 dark:bg-neutral-900 text-neutral-700 dark:text-neutral-300 hover:bg-amber-500/20 hover:text-amber-600 dark:hover:text-amber-400 border border-neutral-200 dark:border-neutral-800 transition-all font-bold cursor-pointer shrink-0"
                  title={lang === 'ar' ? 'اتصال' : 'Call'}
                >
                  <Phone className="h-4 w-4" />
                </button>
              )}

              {contactWhatsapp && (
                <button
                  onClick={(e) => {
                    e.preventDefault();
                    if (isAdPreview) return;
                    if (!user?.isAdmin) recordAdReportAction(event.id, 'whatsapp');
                    if (!user) {
                      openGuestAlert('contact');
                      return;
                    }
                    logAnalyticsEvent('clicks_whatsapp');
                    const url = `https://wa.me/${contactWhatsapp}?text=${encodeURIComponent(lang === 'ar' ? `مرحباً، استفسار بخصوص: ${event.titleAr}` : `Hello, inquiry about: ${event.titleEn}`)}`;
                    window.open(url, '_blank', 'noopener,noreferrer');
                  }}
                  className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 dark:bg-neutral-900 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-600 hover:text-white border border-emerald-200 dark:border-neutral-800 transition-all font-bold cursor-pointer shrink-0"
                  title={lang === 'ar' ? 'واتساب للمنظم' : 'WhatsApp Organizer'}
                >
                  <MessageCircle className="h-4 w-4" />
                </button>
              )}

              {/* Share */}
              <motion.button
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
                onClick={() => onOpenShare(event)}
                className="relative flex h-10 w-10 items-center justify-center rounded-xl bg-neutral-100 dark:bg-neutral-900 text-neutral-600 dark:text-neutral-400 hover:bg-amber-500/20 hover:text-amber-600 dark:hover:text-amber-400 border border-neutral-200 dark:border-neutral-800 transition-all cursor-pointer shrink-0"
                title={lang === 'ar' ? 'مشاركة الإعلان' : 'Share'}
              >
                <span ref={setShareTarget} />
                <Share2 className="h-4 w-4" />
              </motion.button>

              {/* Favorite / Remove from Favorites */}
              {isFavoritesTab ? (
                <motion.button
                  whileHover={{ scale: 1.05 }}
                  whileTap={{ scale: 0.95 }}
                  onClick={(e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    if (!isAdPreview) toggleLikeEvent(event.id);
                  }}
                  className="flex h-10 items-center gap-1.5 rounded-xl px-3 text-xs font-bold border border-red-500/30 bg-red-600/10 text-red-500 hover:bg-red-600 hover:text-white transition-all cursor-pointer shrink-0"
                  title={lang === 'ar' ? 'إزالة من المفضلة' : 'Remove from Favorites'}
                >
                  <Trash2 className="h-4 w-4 text-red-500 group-hover:text-white" />
                  <span>{lang === 'ar' ? 'إزالة' : 'Remove'}</span>
                </motion.button>
              ) : displayAdType !== 'free' ? (
                <motion.button
                  whileHover={{ scale: 1.05 }}
                  whileTap={{ scale: 0.95 }}
                  aria-pressed={!!isLiked}
                  aria-label={lang === 'ar' ? 'المفضلة' : 'Favorite'}
                  onClick={(e) => { if (!isAdPreview) toggleLikeEvent(event.id, e.currentTarget); }}
                  className={`flex h-10 items-center gap-1.5 rounded-xl px-2.5 sm:px-3 text-xs font-bold border transition-all cursor-pointer shrink-0 ${
                    isLiked
                      ? 'bg-amber-100 text-amber-500 border-amber-400 dark:bg-amber-950 shadow-md'
                      : 'bg-neutral-100 dark:bg-neutral-900 text-neutral-500 dark:text-neutral-300 hover:text-amber-500 border-neutral-200 dark:border-neutral-700'
                  }`}
                >
                  <Star className={`h-4 w-4 ${isLiked ? 'fill-current' : ''}`} />
                  <span className="font-mono">{String(event.likesCount || 0)}</span>
                </motion.button>
              ) : null}
            </div>
          </div>

          {active && !isAdPreview && <EventSocial card={reportCardRef} shareTarget={shareTarget} edition={event.edition} eventId={event.id} lang={lang} />}

          {/* Row 2: Book Now & Price/Promo Subtext (Full Width) */}
          {active && event.showBookingButton === true && (() => {
            const rawSubtext = lang === 'ar'
              ? (event.bookingSubtextAr || event.priceAr || event.bookingSubtextEn || event.priceEn)
              : (event.bookingSubtextEn || event.priceEn || event.bookingSubtextAr || event.priceAr);
            const cleanSubtext = (event.priceAr?.trim() || event.priceEn?.trim()) && rawSubtext && String(rawSubtext).trim() !== '0' ? String(rawSubtext).trim() : null;

            return (
              <div className="w-full flex flex-col items-center gap-1 pt-0.5">
                <div className="flex items-center gap-1 w-full">
                <motion.button
                  whileHover={{ scale: 1.01 }}
                  whileTap={{ scale: 0.98 }}
                  onClick={() => { if (!isAdPreview) bookTicket(event.id); }}
                  className="flex-1 min-w-0 flex h-11 items-center justify-center rounded-xl px-4 text-sm font-black transition-all bg-amber-500 text-neutral-950 hover:bg-amber-400 active:scale-[0.99] shadow-sm hover:shadow-md cursor-pointer"
                >
                  <span>{byName(event) ? (lang === 'ar' ? 'احجز باسمك' : 'Book by name') : (lang === 'ar' ? 'احجز الآن' : 'Book Now')}</span>
                </motion.button>
                  {user?.isAdmin && !isAdPreview && !hideAdminControls &&
                    user.email?.trim().toLowerCase() === ((import.meta as any).env.VITE_ADMIN_EMAIL?.trim().toLowerCase() || 'waelvts@gmail.com') &&
                    <BookingClicks key={event.id} eventId={event.id} ar={lang === 'ar'} />}
                </div>
                {event.adminBookingPrice != null ? <OfferPrice event={event} lang={lang} note /> : cleanSubtext && (
                  <span className="text-[11px] font-extrabold text-amber-700 dark:text-amber-400 text-center max-w-full leading-tight break-words" title={cleanSubtext}>
                    {cleanSubtext}
                  </span>
                )}
              </div>
            );
          })()}
        </div>
      </div>

      {/* Fullscreen Video Modal for ultimate player experience */}
      <FullscreenVideoModal
        isOpen={isFullscreenVideoOpen}
        onClose={() => setIsFullscreenVideoOpen(false)}
        videoUrl={event.mediaUrl}
        posterUrl={event.thumbnailUrl || undefined}
        titleAr={event.titleAr}
        titleEn={event.titleEn}
        videoId={event.id}
        viewerKey={isAdPreview ? undefined : viewerKey}
        initialPlaybackCounted={playbackCountedRef.current}
      />
      {/* Event Image Fullscreen Lightbox Modal */}
      <EventImageLightboxModal
        isOpen={isLightboxOpen}
        onClose={() => setIsLightboxOpen(false)}
        imageUrl={event.mediaUrl}
        titleAr={event.titleAr}
        titleEn={event.titleEn}
      />
    </motion.div>
  );
};
