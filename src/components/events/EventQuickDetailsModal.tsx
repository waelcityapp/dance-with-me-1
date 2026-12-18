import { useAdVisibility } from '../../lib/useViewCount';
import { savedKey } from '../../lib/adEdition';
import { EventSocial } from './EventSocial';
import { OfferPrice } from '../BookingOffer';
import { byName } from '../../../shared/approvalBooking.js';
import { adLanguageForDisplay, resolveEventLanguage } from '../../../shared/adLanguage.js';
import { getPublishedAdState, recordedEventDate } from '../../../shared/eventExpiry.js';
import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  X, MapPin, Calendar, Clock, DollarSign, Phone, MessageCircle, 
  Share2, Star, ExternalLink, Ticket, Sparkles, Volume2, VolumeX,
  Play, Pause, Maximize2, ShieldAlert, CheckCircle, UserCheck
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { recordAdReportAction } from '../../lib/adReporting';
import { DanceEvent, getStyleLabel } from '../../types';
import { formatDate } from '../../utils/dateUtils';
import { getSafePlayableVideoUrl } from '../../lib/mediaUtils';
import { FullscreenVideoModal } from './FullscreenVideoModal';
import { getVideoLimitMessage, getVideoViewerKey, reserveVideoPlay } from '../../lib/videoPlaybackLimit';

interface EventQuickDetailsModalProps {
  event: DanceEvent | null;
  onClose: () => void;
  onOpenMap: (event: DanceEvent) => void;
  onOpenShare: (event: DanceEvent) => void;
}

export const EventQuickDetailsModal: React.FC<EventQuickDetailsModalProps> = ({
  event,
  onClose,
  onOpenMap,
  onOpenShare,
}) => {
  const { lang: appLanguage, user, toggleLikeEvent, setSelectedBookingEvent, openGuestAlert } = useApp();
  const [isMuted, setIsMuted] = useState(true);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isFullscreenVideoOpen, setIsFullscreenVideoOpen] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const playbackCountedRef = useRef(false);
  const viewerKey = getVideoViewerKey(user?.id);

  const lang = event ? adLanguageForDisplay(event, appLanguage) : appLanguage;
  const unresolved = event ? resolveEventLanguage(event).mode === null : false;
  const title = event ? lang === 'ar' ? event.titleAr || (unresolved ? event.titleEn : '')
    : event.titleEn || (unresolved ? event.titleAr : '') : '';
  const description = event ? lang === 'ar' ? event.descriptionAr || (unresolved ? event.descriptionEn : '')
    : event.descriptionEn || (unresolved ? event.descriptionAr : '') : '';

  const startVideoPlayback = () => {
    if (!videoRef.current) return;
    if (!playbackCountedRef.current) {
      const reservation = reserveVideoPlay(event?.id || '', viewerKey);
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

  const { reportCardRef } = useAdVisibility(event, user, !!event && getPublishedAdState(event) === 'active', true);
  useEffect(() => {
    playbackCountedRef.current = false;
  }, [event, viewerKey]);

  if (!event) return null;

  const canBook = event.showBookingButton === true && getPublishedAdState(event) === 'active';
  const isLiked = user?.likedEventIds.includes(savedKey(event));
  const mediaUrl = event.mediaUrl || event.thumbnailUrl || '';
  const isVideo = event.mediaType === 'video' || /\.(mp4|webm|ogg|mov)$/i.test(mediaUrl);
  const playableVideoUrl = isVideo ? getSafePlayableVideoUrl(mediaUrl) : '';

  const recordInteraction = (click: React.MouseEvent<HTMLButtonElement>, action: 'booking' | 'phone' | 'whatsapp') => {
    click.stopPropagation();
    if (!user?.isAdmin) recordAdReportAction(event.id, action);
  };

  const handleBookClick = (click: React.MouseEvent<HTMLButtonElement>) => {
    if (!canBook) return;
    recordInteraction(click, 'booking');
    onClose();
    setSelectedBookingEvent(event);
  };

  const handlePhoneClick = (click: React.MouseEvent<HTMLButtonElement>) => {
    if (event.contact?.phone) {
      recordInteraction(click, 'phone');
      window.location.href = `tel:${event.contact.phone}`;
    }
  };

  const handleWhatsAppClick = (click: React.MouseEvent<HTMLButtonElement>) => {
    if (event.contact?.whatsapp) {
      recordInteraction(click, 'whatsapp');
      const cleanPhone = event.contact.whatsapp.replace(/\D/g, '');
      const defaultText = encodeURIComponent(
        lang === 'ar' 
          ? `مرحباً، أود الاستفسار والحجز بخصوص فعالية: "${title}" المعروضة في سيتي إيف.`
          : `Hello, I would like to inquire/book regarding event: "${title}" on CityEve.`
      );
      window.open(`https://wa.me/${cleanPhone}?text=${defaultText}`, '_blank');
    }
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-md overflow-y-auto">
        <motion.div ref={reportCardRef}
          initial={{ opacity: 0, scale: 0.95, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 20 }}
          transition={{ duration: 0.2 }}
          className="relative w-full max-w-2xl bg-neutral-900 border border-neutral-800 rounded-3xl overflow-hidden shadow-2xl my-auto text-neutral-100 flex flex-col max-h-[90vh]"
        >
          {/* Header Bar with Close Button */}
          <div className="sticky top-0 z-20 flex items-center justify-between px-5 py-3.5 bg-neutral-900/90 backdrop-blur-md border-b border-neutral-800">
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                {event.category === 'party' && (lang === 'ar' ? '🎉 حفلة وسهرة' : '🎉 Party')}
                {event.category === 'course' && (lang === 'ar' ? '🎓 كورس تدريبي' : '🎓 Masterclass')}
                {event.category === 'trip' && (lang === 'ar' ? '🌴 رحلة سياحية' : '🌴 Trip & Retreat')}
                {event.category === 'exhibition' && (lang === 'ar' ? '🏛️ معرض ومؤتمر' : '🏛️ Exhibition')}
                {!event.category && (lang === 'ar' ? '✨ فعالية مميزة' : '✨ Featured Event')}
              </span>
              {event.adType === 'vip' && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-gradient-to-r from-amber-500 to-yellow-400 text-neutral-950">
                  VIP ⭐
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => onOpenShare(event)}
                className="p-2 rounded-full bg-neutral-800 hover:bg-neutral-700 text-neutral-300 hover:text-white transition-colors"
                title={lang === 'ar' ? 'مشاركة' : 'Share'}
              >
                <Share2 className="h-4 w-4" />
              </button>
              {event.adType !== 'free' && <button
                aria-pressed={!!isLiked}
                onClick={() => toggleLikeEvent(event.id)}
                className={`p-2 rounded-full bg-neutral-800 hover:bg-neutral-700 transition-colors ${
                  isLiked ? 'text-amber-400' : 'text-neutral-300 hover:text-amber-400'
                }`}
                title={lang === 'ar' ? 'المفضلة' : 'Favorite'}
              >
                <Star className={`h-4 w-4 ${isLiked ? 'fill-current' : ''}`} />
              </button>}
              <button
                onClick={onClose}
                className="p-2 rounded-full bg-neutral-800 hover:bg-neutral-700 text-neutral-300 hover:text-white transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          {/* Scrollable Modal Body */}
          <div className="overflow-y-auto p-4 sm:p-6 space-y-5">
            {/* Media Box */}
            <div className="relative w-full aspect-video rounded-2xl overflow-hidden bg-neutral-950 border border-neutral-800 shadow-inner group">
              {isVideo ? (
                <>
                  <video
                    ref={videoRef}
                    src={playableVideoUrl}
                    poster={event.thumbnailUrl}
                    className="w-full h-full object-contain"
                    loop={false}
                    muted={isMuted}
                    playsInline
                    onPlay={() => setIsPlaying(true)}
                    onPause={() => setIsPlaying(false)}
                    onEnded={() => {
                      playbackCountedRef.current = false;
                      setIsPlaying(false);
                    }}
                    onClick={() => {
                      if (videoRef.current) {
                        if (isPlaying) {
                          videoRef.current.pause();
                          setIsPlaying(false);
                        } else {
                          startVideoPlayback();
                        }
                      }
                    }}
                  />
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (isPlaying) {
                        videoRef.current?.pause();
                      } else {
                        startVideoPlayback();
                      }
                    }}
                    className={`absolute inset-0 flex items-center justify-center bg-black/5 transition-opacity cursor-pointer ${isPlaying ? 'opacity-0 hover:opacity-100' : 'opacity-100'}`}
                    aria-label={isPlaying ? (lang === 'ar' ? 'إيقاف الفيديو' : 'Pause video') : (lang === 'ar' ? 'تشغيل الفيديو' : 'Play video')}
                  >
                    <span className="flex h-14 w-14 items-center justify-center rounded-full bg-black/70 text-white border border-white/10">
                      {isPlaying ? <Pause className="h-7 w-7 fill-current" /> : <Play className="h-7 w-7 fill-current ms-1" />}
                    </span>
                  </button>
                  {/* Video Controls Overlay */}
                  <div className="absolute bottom-3 inset-x-3 flex items-center justify-between pointer-events-auto">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        if (videoRef.current) {
                          videoRef.current.muted = !isMuted;
                          setIsMuted(!isMuted);
                        }
                      }}
                      className="p-2 rounded-xl bg-black/60 backdrop-blur-md text-white hover:bg-black/80 transition-colors"
                    >
                      {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4 text-amber-400" />}
                    </button>

                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsFullscreenVideoOpen(true);
                      }}
                      className="p-2 rounded-xl bg-black/60 backdrop-blur-md text-white hover:bg-black/80 transition-colors"
                    >
                      <Maximize2 className="h-4 w-4" />
                    </button>
                  </div>
                </>
              ) : (
                <img
                  src={mediaUrl}
                  alt={title}
                  className="w-full h-full object-contain"
                  loading="lazy"
                />
              )}
            </div>

            {/* Title & Styles */}
            <div className="space-y-2">
              <h2 className="text-xl sm:text-2xl font-black text-white leading-tight">
                {title}
              </h2>

              {event.styles && event.styles.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {event.styles.map((st, i) => (
                    <span
                      key={i}
                      className="px-2.5 py-0.5 rounded-lg text-xs font-semibold bg-neutral-800 text-amber-300 border border-neutral-700"
                    >
                      {getStyleLabel(st, lang)}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {getPublishedAdState(event) === 'active' && <EventSocial card={reportCardRef} edition={event.edition} eventId={event.id} lang={lang} />}

            {/* Key Event Metadata Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {/* Date & Time */}
              <div className="flex items-center gap-3 p-3 rounded-2xl bg-neutral-950/60 border border-neutral-800">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/10 text-amber-400 shrink-0">
                  <Calendar className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-[11px] text-neutral-400 font-bold">
                    {lang === 'ar' ? 'التاريخ والوقت' : 'Date & Time'}
                  </div>
                  <div className="text-xs sm:text-sm font-black text-neutral-200">
                    {formatDate(recordedEventDate(event), lang)}
                    {event.eventStartTime && ` • ${event.eventStartTime}`}
                  </div>
                </div>
              </div>

              {/* Price */}
              <div className="flex items-center gap-3 p-3 rounded-2xl bg-neutral-950/60 border border-neutral-800">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-400 shrink-0">
                  <DollarSign className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-[11px] text-neutral-400 font-bold">
                    {lang === 'ar' ? 'سعر التذكرة / الدخول' : 'Entry / Ticket Price'}
                  </div>
                  <div className="text-xs sm:text-sm font-black text-emerald-400">
                    {event.showBookingButton && event.adminBookingPrice ? <OfferPrice event={event} lang={lang} note /> : lang === 'ar' ? (event.priceAr || event.priceEn || 'حجز بالاسم') : (event.priceEn || event.priceAr || 'Book by name')}
                  </div>
                </div>
              </div>

              {/* Location */}
              {(event.location?.nameAr || event.location?.nameEn || event.location?.addressAr || event.location?.addressEn || event.location?.areaAr || event.location?.areaEn || event.location?.governorateAr || event.location?.governorateEn || event.location?.googleMapsUrl?.trim()) && <div className="flex items-center justify-between p-3 rounded-2xl bg-neutral-950/60 border border-neutral-800 sm:col-span-2">
                <div className="flex items-center gap-3 overflow-hidden">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-500/10 text-red-400 shrink-0">
                    <MapPin className="h-5 w-5" />
                  </div>
                  <div className="overflow-hidden">
                    <div className="text-[11px] text-neutral-400 font-bold">
                      {lang === 'ar' ? 'الموقع والعنوان' : 'Venue & Location'}
                    </div>
                    <div className="text-xs sm:text-sm font-black text-neutral-200 truncate">
                      {lang === 'ar' 
                        ? (event.location?.nameAr || event.location?.addressAr || '')
                        : (event.location?.nameEn || event.location?.addressEn || '')}
                    </div>
                    {(event.location?.areaAr || event.location?.governorateAr || event.location?.areaEn || event.location?.governorateEn) && (
                      <div className="text-[11px] text-neutral-400 font-semibold mt-0.5">
                        📍 {lang === 'ar'
                          ? [event.location?.areaAr, event.location?.governorateAr].filter(Boolean).join(' - ')
                          : [event.location?.areaEn, event.location?.governorateEn].filter(Boolean).join(' - ')
                        }
                      </div>
                    )}
                  </div>
                </div>
                {event.location?.googleMapsUrl?.trim() && <button
                  onClick={() => onOpenMap(event)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-xs font-bold text-amber-400 shrink-0 transition-colors"
                >
                  <span>{lang === 'ar' ? 'الخريطة' : 'Map'}</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </button>}
              </div>}
            </div>

            {/* Description */}
            {description?.trim() && (
              <div className="p-4 rounded-2xl bg-neutral-950/40 border border-neutral-800/80 space-y-2">
                <h4 className="text-xs font-bold text-neutral-400 uppercase tracking-wider">
                  {lang === 'ar' ? 'تفاصيل الفعالية' : 'Event Description'}
                </h4>
                <p className="text-xs sm:text-sm text-neutral-300 leading-relaxed whitespace-pre-line">
                  {description}
                </p>
              </div>
            )}

            {/* Organizer Info */}
            {event.contact && (event.contact.organizerName || event.contact.phone || event.contact.whatsapp) && (
              <div className="flex items-center justify-between p-3.5 rounded-2xl bg-neutral-950/60 border border-neutral-800">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/10 text-amber-400 font-black text-sm">
                    <UserCheck className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="text-[10px] text-neutral-400 font-bold">{lang === 'ar' ? 'المنظم المعتمد' : 'Organizer'}</div>
                    <div className="text-xs font-black text-white">{event.contact.organizerName}</div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {event.contact.whatsapp && (
                    <button
                      onClick={handleWhatsAppClick}
                      className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white transition-colors"
                    >
                      <MessageCircle className="h-4 w-4" />
                      <span>{lang === 'ar' ? 'واتساب' : 'WhatsApp'}</span>
                    </button>
                  )}
                  {event.contact.phone && (
                    <button
                      onClick={handlePhoneClick}
                      className="p-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-200 transition-colors"
                      title={lang === 'ar' ? 'اتصال هاتفياً' : 'Call'}
                    >
                      <Phone className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Sticky Bottom Actions Bar */}
          {canBook && <div className="sticky bottom-0 z-20 flex items-center gap-3 p-4 bg-neutral-900/95 backdrop-blur-md border-t border-neutral-800">
            <button
              onClick={handleBookClick}
              className="flex-1 flex items-center justify-center gap-2 py-3.5 px-6 rounded-2xl bg-gradient-to-r from-[#5B0813] via-[#78101F] to-[#5B0813] text-amber-300 font-black text-sm sm:text-base shadow-xl border border-amber-400/40 hover:brightness-110 transition-all cursor-pointer"
            >
              <Ticket className="h-5 w-5" />
              <span>{byName(event) ? (lang === 'ar' ? 'احجز باسمك' : 'Book by name') : (lang === 'ar' ? 'احجز تذكرتك الآن' : 'Book Your Ticket Now')}</span>
            </button>
          </div>}
        </motion.div>
      </div>

      {/* Fullscreen Video Modal if triggered */}
      {isFullscreenVideoOpen && isVideo && (
        <FullscreenVideoModal
          videoUrl={playableVideoUrl}
          posterUrl={event.thumbnailUrl}
          isOpen
          titleAr={event.titleAr}
          titleEn={event.titleEn}
          videoId={event.id}
          viewerKey={viewerKey}
          initialPlaybackCounted={playbackCountedRef.current}
          onClose={() => setIsFullscreenVideoOpen(false)}
        />
      )}
    </AnimatePresence>
  );
};
