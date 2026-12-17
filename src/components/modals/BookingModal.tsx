import { auth } from '../../lib/firebase';
import type { DanceEvent } from '../../types';
import { getPublishedAdState } from '../../../shared/eventExpiry.js';
import { maxBookingQuantity, bookingQuantity } from '../../../shared/bookingQuantity.js';
import { offerExpired } from '../../../shared/offerExpiry.js';
import { OfferPrice, useOfferExpired } from '../BookingOffer';
import { byName } from '../../../shared/approvalBooking.js';
import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  X, User, Phone, Users, CheckCircle, Upload,
  Camera, Ticket, QrCode, AlertTriangle, Info, Calendar, Clock, ExternalLink
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { fetchMarketingQuote, validateMarketerCode } from '../../lib/marketerCodeApi';
import { uploadLifecycleMedia } from '../../utils/cloudinary';

const draftKey = 'cityeve.pendingPayment.v1';
type Draft = {
  id: string; owner: string; event: string; identity: string; started: number; until: number;
  name: string; phone: string; individuals: number; code: string;
};

function paymentIdentity(event: DanceEvent) {
  return JSON.stringify([event.id, event.bookingOccurrenceId, event.eventDate, event.eventStartTime,
    event.adminBookingPrice, event.bookingOriginalPrice, event.priceAr, event.priceEn, offerExpired(event)]);
}

function paymentDraft(): Draft | null {
  try {
    const draft = JSON.parse(localStorage.getItem(draftKey) || 'null');
    if (draft?.until > Date.now()) return draft;
    if (draft) localStorage.removeItem(draftKey);
  } catch { /* Manual upload still works when browser storage is blocked. */ }
  return null;
}

function forgetPayment(id: string) {
  if (id && paymentDraft()?.id === id) localStorage.removeItem(draftKey);
}

function receiptPreview(image: HTMLImageElement) {
  const ratio = Math.min(1, 1200 / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(image.width * ratio));
  canvas.height = Math.max(1, Math.floor(image.height * ratio));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.7);
}

function showInstallTip() {
  if (!/android/i.test(navigator.userAgent) || window.matchMedia('(display-mode: standalone)').matches ||
      document.referrer.startsWith('android-app://')) return false;
  try { return localStorage.getItem('dwm_pwa_tracked') !== 'true'; }
  catch { return true; }
}

export const BookingModal: React.FC<{ onOpenInstallModal: () => void }> = ({ onOpenInstallModal }) => {
  const [recommendInstall, setRecommendInstall] = useState(showInstallTip);
  useEffect(() => {
    const hide = () => setRecommendInstall(false);
    window.addEventListener('appinstalled', hide);
    return () => window.removeEventListener('appinstalled', hide);
  }, []);

  const { 
    selectedBookingEvent, 
    setSelectedBookingEvent, 
    lang, 
    submitBooking,
    user, events, isLoadingEvents, triggerConfirm
  } = useApp();

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [individuals, setIndividuals] = useState(1);
  const [receiptImage, setReceiptImage] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [bookingResult, setBookingResult] = useState<any | null>(null);
  const [marketerCodeInput, setMarketerCodeInput] = useState('');
  const [marketerCodeStatus, setMarketerCodeStatus] = useState<'idle' | 'checking' | 'valid' | 'invalid'>('idle');
  const [customerDiscount, setCustomerDiscount] = useState(0);
  const [quoteWarning, setQuoteWarning] = useState(false);

  const localExpired = useOfferExpired(selectedBookingEvent);
  const [serverExpired, setServerExpired] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const expired = localExpired || serverExpired;
  const needsConsent = expired && !accepted;
  useEffect(() => {
    if (!needsConsent) return;
    setReceiptImage(null);
    setCustomerDiscount(0);
    setMarketerCodeStatus('idle');
    setQuoteWarning(false);
  }, [needsConsent]);

  const pending = React.useRef<(Draft & {image: string}) | null>(null);
  const draftId = React.useRef('');
  const [incoming] = useState(() => location.hash.match(/^#receipt=([a-z0-9-]+)$/)?.[1]);
  const claimed = React.useRef(false);
  const [shared, setShared] = useState<{file: File; created: number} | null>(null);
  const [shareError, setShareError] = useState(false);
  const [reviewReceipt, setReviewReceipt] = useState(false);

  useEffect(() => {
    const draft = paymentDraft();
    if (draft) {
      const timer = window.setTimeout(() => forgetPayment(draft.id), Math.max(0, draft.until - Date.now()));
      return () => clearTimeout(timer);
    }
  }, [user?.id]);

  useEffect(() => {
    if (!incoming || claimed.current) return;
    claimed.current = true;
    history.replaceState(history.state, '', location.pathname + location.search);
    const worker = navigator.serviceWorker?.controller;
    if (!worker || incoming === 'invalid') return setShareError(true);
    const channel = new MessageChannel();
    const timer = window.setTimeout(() => {
      channel.port1.close();
      setShareError(true);
    }, 8000);
    channel.port1.onmessage = async ({data}) => {
      clearTimeout(timer);
      channel.port1.close();
      try { await auth.authStateReady(); } catch { return setShareError(true); }
      const draft = paymentDraft();
      if (data?.file instanceof File && draft && auth.currentUser?.uid === draft.owner) setShared(data);
      else setShareError(true);
    };
    worker.postMessage({ type: 'claim-receipt', key: incoming }, [channel.port2]);
  }, [incoming]);

  useEffect(() => {
    if (!shared) return;
    const fail = () => { setShared(null); setShareError(true); };
    const draft = paymentDraft();
    if (!draft || draft.started > shared.created || selectedBookingEvent || (user && user.id !== draft.owner)) return fail();
    const event = events.find(item => item.id === draft.event);
    if (!user || !event || isLoadingEvents) {
      const timer = window.setTimeout(fail, Math.max(0, shared.created + 30000 - Date.now()));
      return () => clearTimeout(timer);
    }
    if (!event.showBookingButton || byName(event) || getPublishedAdState(event) !== 'active' ||
        paymentIdentity(event) !== draft.identity) return fail();
    let cancelled = false;
    const image = new Image();
    const url = URL.createObjectURL(shared.file);
    image.onerror = () => { if (!cancelled) fail(); };
    image.onload = () => {
      if (cancelled) return;
      if (auth.currentUser?.uid !== draft.owner || paymentDraft()?.id !== draft.id || paymentIdentity(event) !== draft.identity) return fail();
      try {
        const preview = receiptPreview(image);
        if (!preview) return fail();
        pending.current = {...draft, image: preview};
        forgetPayment(draft.id);
        setShared(null);
        setSelectedBookingEvent(event);
      } catch { fail(); }
    };
    image.src = url;
    return () => { cancelled = true; URL.revokeObjectURL(url); };
  }, [shared, user, events, isLoadingEvents, selectedBookingEvent, setSelectedBookingEvent]);

  useEffect(() => {
    if (reviewReceipt && receiptImage) document.getElementById('shared-receipt-note')?.scrollIntoView({block: 'center'});
  }, [reviewReceipt, receiptImage]);

  // Reset local state when modal opens/closes
  useEffect(() => {
    if (selectedBookingEvent) {
      setServerExpired(false);
      setAccepted(offerExpired(selectedBookingEvent));
      const saved = pending.current;
      pending.current = null;
      setReviewReceipt(!!saved);
      setName(saved?.name ?? '');
      setPhone(saved?.phone ?? '');
      setIndividuals(saved?.individuals ?? 1);
      setReceiptImage(saved?.image ?? null);
      setBookingResult(null);
      setIsSubmitting(false);
      setMarketerCodeInput(saved?.code ?? '');
      setMarketerCodeStatus('idle');
      setCustomerDiscount(0);
      setQuoteWarning(false);
    }
  }, [selectedBookingEvent]);

  useEffect(() => {
    if (!selectedBookingEvent) return;
    // Clipboard Paste Listener (Ctrl+V / Long Press Paste anywhere in modal)
    const handlePaste = (e: ClipboardEvent) => {
      if (e.clipboardData && e.clipboardData.files.length > 0) {
        const file = e.clipboardData.files[0];
        if (file.type.startsWith('image/')) {
          readImageFile(file);
        }
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [selectedBookingEvent]);

  useEffect(() => {
    if (needsConsent || !selectedBookingEvent || marketerCodeStatus !== 'valid' || !marketerCodeInput.trim()) return;
    let cancelled = false;
    fetchMarketingQuote(marketerCodeInput.trim(), selectedBookingEvent.id, individuals)
      .then((quote) => { if (!cancelled) { setCustomerDiscount(quote.customerDiscount); setQuoteWarning(quote.ruleReason === 'no_applicable_rule'); } })
      .catch(() => { if (!cancelled) { setCustomerDiscount(0); setQuoteWarning(true); setMarketerCodeStatus('invalid'); } });
    return () => { cancelled = true; };
  }, [needsConsent, individuals, marketerCodeStatus, marketerCodeInput, selectedBookingEvent?.id]);

  if (!selectedBookingEvent || selectedBookingEvent.showBookingButton !== true) {
    return shareError ? (
      <button role="alert" className="fixed bottom-20 inset-x-4 mx-auto max-w-md z-[120] rounded-xl p-4 bg-zinc-900 text-white shadow-xl" onClick={() => setShareError(false)}>
        {lang === 'ar' ? 'تعذّر ربط الإيصال بالحجز. ارجع إلى الحجز وأرفق الصورة يدويًا دون تكرار الدفع. ×' : 'Could not match the receipt. Return to your booking and attach it manually. Do not pay again. ×'}
      </button>
    ) : null;
  }

  // Extract event price and parse it to numerical value
  const parsePrice = (priceStrAr: string, priceStrEn: string): number => {
    const cleanAr = priceStrAr?.replace(/[^\d]/g, '') || '';
    const cleanEn = priceStrEn?.replace(/[^\d]/g, '') || '';
    const val = parseInt(cleanAr) || parseInt(cleanEn) || 0;
    return val;
  };

  const basePrice = (expired ? selectedBookingEvent.bookingOriginalPrice : selectedBookingEvent.adminBookingPrice) ?? parsePrice(selectedBookingEvent.priceAr, selectedBookingEvent.priceEn);
  const nameOnlyBooking = byName(selectedBookingEvent);
  const totalAmount = Math.round(basePrice * individuals * 100) / 100;
  const customerTotal = Math.max(0, totalAmount - customerDiscount);

  const isPhoneValid = phone.trim().length >= 11 && /^\d+$/.test(phone.trim());
  const isNameValid = name.trim().split(' ').filter(Boolean).length >= 2;
  const isMarketerCodeValid = !marketerCodeInput.trim() || (marketerCodeStatus === 'valid' && !quoteWarning);
  const isFormValid = !needsConsent && (nameOnlyBooking || (basePrice > 0 && receiptImage !== null && isMarketerCodeValid)) && isNameValid && isPhoneValid && !isSubmitting;

  const INSTAPAY_LINK = 'https://ipn.eg/S/wael1011/instapay/2dvaYQ';

  const rememberPayment = () => {
    if (!user || user.id !== auth.currentUser?.uid || nameOnlyBooking || !navigator.serviceWorker?.controller) return;
    try {
      const started = Date.now();
      const draft: Draft = {
        id: crypto.randomUUID(), owner: user.id, event: selectedBookingEvent.id,
        identity: paymentIdentity(selectedBookingEvent), started, until: started + 20 * 60000,
        name, phone, individuals, code: marketerCodeInput
      };
      localStorage.setItem(draftKey, JSON.stringify(draft));
      draftId.current = draft.id;
      const id = draft.id;
      window.setTimeout(() => forgetPayment(id), 20 * 60000);
    } catch { /* Keep the payment link and manual upload usable. */ }
  };
  const closeBooking = () => {
    forgetPayment(draftId.current);
    setSelectedBookingEvent(null);
  };

  const handleVerifyMarketerCode = async () => {
    const code = marketerCodeInput.trim().toUpperCase();
    if (!code) {
      setMarketerCodeStatus('idle');
      return;
    }
    setMarketerCodeStatus('checking');
    try {
      await validateMarketerCode(code);
      const quote = await fetchMarketingQuote(code, selectedBookingEvent.id, individuals);
      if (!expired && offerExpired(selectedBookingEvent)) return;
      setCustomerDiscount(quote.customerDiscount);
      setQuoteWarning(quote.ruleReason === 'no_applicable_rule');
      setMarketerCodeStatus('valid');
    } catch {
      setCustomerDiscount(0);
      setQuoteWarning(true);
      setMarketerCodeStatus('invalid');
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      readImageFile(file);
    }
  };

  const readImageFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      if (e.target?.result) {
        const img = new Image();
        img.onload = () => {
          setReceiptImage(receiptPreview(img) ?? (e.target!.result as string));
        };
        img.src = e.target.result as string;
      }
    };
    reader.readAsDataURL(file);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      const file = e.dataTransfer.files[0];
      if (file.type.startsWith('image/')) {
        readImageFile(file);
      }
    }
  };

  const uploadReceiptForBooking = async (dataUrl: string): Promise<string> => {
    if (!dataUrl.startsWith('data:')) return dataUrl;
    const response = await fetch(dataUrl);
    const blob = await response.blob();
    const file = new File([blob], 'booking-receipt.jpg', { type: blob.type || 'image/jpeg' });
    const uploadedUrl = await uploadLifecycleMedia(file, 'booking-receipt');
    if (!uploadedUrl) throw new Error('RECEIPT_UPLOAD_FAILED');
    return uploadedUrl;
  };

  const handleSubmit = async () => {
    const lostOffer = () => {
      if (expired || !offerExpired(selectedBookingEvent)) return false;
      setServerExpired(true);
      return true;
    };
    if (!isFormValid || lostOffer()) return;

    const confirmMessage = nameOnlyBooking
      ? (isArabic ? 'هل تريد إرسال طلب الحجز باسمك ورقم هاتفك وعدد الأفراد؟ لا يوجد سعر أو طلب دفع لهذا الحجز حالياً.' : 'Send your booking request with your name, phone and number of people? No price or payment is requested at this stage.')
      : (isArabic ? 'هل توافق على سياسات الدفع والاسترداد وتريد إرسال طلب الحجز؟' : 'Do you agree to the payment and refund policies and want to send your booking request?');

    const confirmed = await triggerConfirm(confirmMessage);
    if (!confirmed || lostOffer()) {
      return;
    }

    setIsSubmitting(true);

    try {
      const receiptForBooking = nameOnlyBooking ? '' : await uploadReceiptForBooking(receiptImage!);
      if (lostOffer()) return;
      const result = await submitBooking({
        eventId: selectedBookingEvent.id,
        bookingOccurrenceId: selectedBookingEvent.bookingOccurrenceId,
        eventTitleAr: selectedBookingEvent.titleAr,
        eventTitleEn: selectedBookingEvent.titleEn,
        bookingMode: nameOnlyBooking ? 'name_only' : 'priced',
        eventPrice: basePrice,
        userName: name.trim(),
        userPhone: phone.trim(),
        numberOfIndividuals: individuals,
        totalAmount: totalAmount,
        receiptImage: receiptForBooking,
        eventDate: selectedBookingEvent.eventDate,
        marketerCode: nameOnlyBooking ? undefined : marketerCodeInput.trim() || undefined
      });

      if (result) {
        forgetPayment(draftId.current);
        setBookingResult(result);
      } else {
        alert(lang === 'ar' ? 'حدث خطأ أثناء إرسال الحجز، يرجى المحاولة لاحقاً.' : 'An error occurred while sending booking, please try again.');
      }
    } catch (err) {
      if (err instanceof Error && err.message === 'OFFER_EXPIRED') {
        setAccepted(false);
        setServerExpired(true);
        return;
      }
      console.error(err);
      alert(lang === 'ar' ? 'حدث خطأ غير متوقع.' : 'An unexpected error occurred.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const isArabic = lang === 'ar';
  const policyText = isArabic
    ? 'يمكنك الإلغاء قبل بدء الفعالية بأكثر من 48 ساعة واسترداد المبلغ بعد خصم 5% من إجمالي الحجز كرسوم تحويل وإدارة. إذا تبقّت 48 ساعة أو أقل، لا يمكن الإلغاء أو استرداد المبلغ.'
    : 'Cancel more than 48 hours before the event for a refund minus a 5% transfer and administration fee on the booking total. With 48 hours or less remaining, cancellations and refunds are unavailable.';

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-2 sm:p-5 bg-black/65 backdrop-blur-sm">
      <motion.div 
        initial={{ opacity: 0, scale: 0.95, y: 15 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 15 }}
        className="relative flex flex-col max-h-[calc(100dvh-2.5rem)] max-sm:max-h-[calc(100dvh-1rem)] w-full max-w-2xl bg-white dark:bg-zinc-950 border border-neutral-200 dark:border-zinc-800 rounded-2xl shadow-2xl overflow-hidden"
        dir={isArabic ? 'rtl' : 'ltr'}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-2.5 shrink-0 border-b border-neutral-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <Ticket className="w-6 h-6 text-amber-500" />
            <h3 className="text-lg font-bold text-neutral-900 dark:text-zinc-100 font-sans">
              {nameOnlyBooking ? (isArabic ? 'طلب حجز بالاسم' : 'Name-only booking request') : (isArabic ? 'حجز التذاكر' : 'Book tickets')}
            </h3>
          </div>
          <button 
            onClick={closeBooking}
            aria-label={isArabic ? 'إغلاق' : 'Close'}
            className="p-3 rounded-lg text-neutral-500 dark:text-zinc-400 hover:text-neutral-900 dark:hover:text-zinc-100 hover:bg-neutral-200 dark:hover:bg-zinc-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Content */}
        <div className="p-3 sm:p-5 min-h-0 overflow-y-auto overscroll-contain">
          {!bookingResult && needsConsent ? (
            <section role="alert" className="space-y-4 text-center text-neutral-900 dark:text-white">
              <h3 className="font-bold">{isArabic ? 'انتهى الخصم أثناء الحجز' : 'The offer expired during booking'}</h3>
              <p>{isArabic ? 'سعر الفرد الآن' : 'Price per ticket now'} {basePrice} {isArabic ? 'ج.م' : 'EGP'} × {individuals} = <strong>{totalAmount} {isArabic ? 'ج.م' : 'EGP'}</strong></p>
              <p>{isArabic ? 'راجع المبلغ قبل المتابعة. لو حوّلت بالفعل، تواصل مع الإدارة قبل أي تحويل إضافي.' : 'Check the amount. If you already paid, contact support before sending more money.'}</p>
              {isSubmitting ? <p>{isArabic ? 'جارٍ التحقق من الطلب…' : 'Checking request…'}</p> : <>
                <button type="button" className="block w-full rounded-xl bg-amber-400 p-3 font-bold text-black" onClick={() => setAccepted(true)}>{isArabic ? 'أوافق على السعر الجديد وأتابع' : 'Accept new price and continue'}</button>
                <button type="button" onClick={closeBooking}>{isArabic ? 'إلغاء الحجز' : 'Cancel booking'}</button>
              </>}
            </section>
          ) : !bookingResult ? (
            <div className="space-y-5">
              <section className="rounded-2xl bg-gradient-to-br from-zinc-900 to-[#30263b] text-white p-4 [overflow-wrap:anywhere]">
                <div className="flex gap-3 items-center">
                  <div className="size-16 sm:size-20 rounded-xl overflow-hidden shrink-0 ring-1 ring-white/20">
                    {selectedBookingEvent.mediaType === 'video' ? (
                      <video
                        src={selectedBookingEvent.mediaUrl}
                        className="w-full h-full object-cover"
                        muted
                        playsInline
                      />
                    ) : (
                      <img
                        src={selectedBookingEvent.mediaUrl}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    )}
                  </div>
                  <div className="min-w-0 space-y-1.5">
                    <h4 className="text-lg font-bold leading-snug">
                      {isArabic ? selectedBookingEvent.titleAr || selectedBookingEvent.titleEn : selectedBookingEvent.titleEn || selectedBookingEvent.titleAr}
                    </h4>
                    <div className="flex items-center gap-2 text-sm text-zinc-200">
                      <Calendar className="size-4 text-amber-300 shrink-0" />
                      {new Date(selectedBookingEvent.eventDate).toLocaleDateString(isArabic ? 'ar-EG' : 'en-US', {
                        weekday: 'long', month: 'long', day: 'numeric'
                      })}
                    </div>
                  </div>
                </div>
                {!nameOnlyBooking && (
                  <div className="mt-3 border-t border-dashed border-white/25 pt-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="text-sm text-zinc-200">{isArabic ? 'سعر الفرد' : 'Per person'}</span>
                    <div className="flex-1 min-w-[9rem] [&>span]:justify-start [&_strong]:text-2xl [&_strong]:text-amber-300 [&_del]:text-zinc-300 [&_span_span]:text-start [&_span_span]:text-sm">
                      {selectedBookingEvent.adminBookingPrice != null
                        ? <OfferPrice event={serverExpired ? { adminBookingPrice: basePrice } : selectedBookingEvent} lang={lang} note />
                        : isArabic ? (selectedBookingEvent.priceAr || selectedBookingEvent.priceEn || 'السعر غير محدد') : (selectedBookingEvent.priceEn || selectedBookingEvent.priceAr || 'Price not specified')}
                    </div>
                  </div>
                )}
              </section>

              {!nameOnlyBooking && basePrice <= 0 && (
                <p role="alert" className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-700 dark:text-amber-300">
                  {isArabic ? 'لا يمكن إرسال طلب الحجز قبل تحديد سعر التذكرة. يرجى التواصل مع المنظّم.' : 'Booking is unavailable until a ticket price is set. Please contact the organizer.'}
                </p>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
              {/* Form Input: Name */}
              <div className="space-y-2">
                <label htmlFor="booking-name" className="text-sm font-medium text-neutral-700 dark:text-zinc-300 flex items-center gap-2">
                  <User className="w-4 h-4 text-amber-500" />
                  {isArabic ? 'الاسم ثنائي' : 'First and last name'}
                  <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <input id="booking-name" autoComplete="name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={isArabic ? 'اكتب اسمك الثنائي' : 'Enter your first and last name'}
                    className="w-full p-3 pl-4 pr-4 bg-white dark:bg-zinc-950 border border-neutral-200 dark:border-zinc-800 rounded-xl text-neutral-900 dark:text-zinc-100 placeholder-neutral-500 dark:placeholder-zinc-400 focus:outline-none focus:ring-2 focus:ring-amber-500 transition text-base"
                  />
                </div>
                {name && !isNameValid && (
                  <p className="text-xs text-amber-500/90 flex items-center gap-1">
                    <Info className="w-3 h-3" />
                    {isArabic ? 'يرجى كتابة الاسم ثنائياً على الأقل للتأكيد' : 'Please enter at least a first and last name'}
                  </p>
                )}
              </div>

              {/* Form Input: Phone */}
              <div className="space-y-2">
                <label htmlFor="booking-tel" className="text-sm font-medium text-neutral-700 dark:text-zinc-300 flex items-center gap-2">
                  <Phone className="w-4 h-4 text-amber-500" />
                  {isArabic ? 'رقم الموبايل للتواصل' : 'Mobile Number for Contact'}
                  <span className="text-red-500">*</span>
                </label>
                <input id="booking-tel" autoComplete="tel"
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder={'01XXXXXXXXX'}
                  className="w-full p-3 pl-4 pr-4 bg-white dark:bg-zinc-950 border border-neutral-200 dark:border-zinc-800 rounded-xl text-neutral-900 dark:text-zinc-100 placeholder-neutral-500 dark:placeholder-zinc-400 focus:outline-none focus:ring-2 focus:ring-amber-500 transition text-base text-left"
                  dir="ltr"
                />
                {phone && !isPhoneValid && (
                  <p className="text-xs text-red-500/90 flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3" />
                    {isArabic ? 'يرجى إدخال رقم هاتف صحيح مكون من 11 رقم' : 'Please enter a valid 11-digit mobile number'}
                  </p>
                )}
              </div>

              </div>

              {!nameOnlyBooking && (<>
              {/* Marketer Code: Manual validation only */}
              <div className="space-y-2">
                <label htmlFor="booking-code" className="text-sm font-medium text-neutral-700 dark:text-zinc-300 flex items-center gap-2">
                  <Ticket className="w-4 h-4 text-amber-500" />
                  {isArabic ? 'كود المسوق (اختياري)' : 'Marketer Code (Optional)'}
                </label>
                <div className="flex gap-2">
                  <input id="booking-code" autoComplete="off"
                    type="text"
                    value={marketerCodeInput}
                    onChange={(e) => {
                      setMarketerCodeInput(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 32));
                      setCustomerDiscount(0);
                      setQuoteWarning(false);
                      setMarketerCodeStatus('idle');
                    }}
                    placeholder={isArabic ? 'أدخل الكود' : 'Enter code'}
                    className="min-w-0 flex-1 p-3 bg-white dark:bg-zinc-950 border border-neutral-200 dark:border-zinc-800 rounded-xl text-neutral-900 dark:text-zinc-100 placeholder-neutral-500 dark:placeholder-zinc-400 focus:outline-none focus:ring-2 focus:ring-amber-500 transition text-base"
                    dir="ltr"
                  />
                  <button
                    type="button"
                    onClick={handleVerifyMarketerCode}
                    disabled={!marketerCodeInput.trim() || marketerCodeStatus === 'checking'}
                    className="rounded-xl border border-amber-500/50 bg-amber-500/10 px-4 py-3 text-sm font-bold text-amber-900 dark:text-amber-300 transition hover:bg-amber-500/20 disabled:cursor-not-allowed disabled:text-zinc-600 dark:disabled:text-zinc-300"
                  >
                    {marketerCodeStatus === 'checking'
                      ? (isArabic ? 'جارٍ التحقق...' : 'Checking...')
                      : (isArabic ? 'تحقق' : 'Verify')}
                  </button>
                </div>
                {marketerCodeStatus === 'valid' && !quoteWarning && (
                  <p className="text-xs font-semibold text-emerald-400 flex items-center gap-1">
                    <CheckCircle className="w-3.5 h-3.5" />
                    {isArabic ? 'الكود فعال' : 'Code is active'}
                  </p>
                )}
                {marketerCodeStatus === 'valid' && quoteWarning && (
                  <p className="text-xs font-semibold text-amber-600 dark:text-amber-400" role="alert">
                    {isArabic ? 'الكود فعال، لكن لا يوجد اتفاق حجز ينطبق على هذه الفعالية. لن يُطبّق خصم؛ راجع الإدارة قبل الدفع.' : 'The code is active, but no booking agreement applies to this event. No discount will be applied; check with the organizer before paying.'}
                  </p>
                )}
                {marketerCodeStatus === 'invalid' && (
                  <p className="text-xs font-semibold text-red-400 flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    {isArabic ? 'الكود غير فعال أو غير موجود' : 'Code is inactive or not found'}
                  </p>
                )}
              </div>

              </>)}

              {/* Individuals Selector & Pricing */}
              <div className="grid grid-cols-1 sm:grid-cols-[auto_1fr] items-end gap-4">
                <div className="space-y-2">
                  <label className="text-sm font-medium text-neutral-700 dark:text-zinc-300 flex items-center gap-2">
                    <Users className="w-4 h-4 text-amber-500" />
                    {isArabic ? 'عدد الأفراد' : 'Number of Individuals'}
                  </label>
                  <div className="flex items-center gap-3 bg-white dark:bg-zinc-950 border border-neutral-200 dark:border-zinc-800 rounded-xl p-1.5 w-full sm:w-44">
                    <button
                      type="button"
                      disabled={individuals <= 1}
                      onClick={() => setIndividuals(prev => Math.max(1, prev - 1))}
                      aria-label={isArabic ? 'إزالة فرد' : 'Remove one person'}
                      className="size-11 flex items-center justify-center bg-neutral-100 dark:bg-zinc-900 text-neutral-700 dark:text-zinc-300 hover:bg-neutral-200 dark:hover:bg-zinc-800 disabled:opacity-40 disabled:hover:bg-neutral-100 dark:bg-zinc-900 rounded-lg font-bold text-lg transition"
                    >
                      -
                    </button>
                    <span className="flex-1 text-center font-mono font-bold text-neutral-900 dark:text-zinc-100">
                      {individuals}
                    </span>
                    <button
                      type="button"
                      disabled={individuals >= maxBookingQuantity}
                      onClick={() => setIndividuals(prev => bookingQuantity(prev + 1))}
                      aria-label={isArabic ? 'إضافة فرد' : 'Add one person'}
                      className="size-11 flex items-center justify-center bg-neutral-100 dark:bg-zinc-900 text-neutral-700 dark:text-zinc-300 hover:bg-neutral-200 dark:hover:bg-zinc-800 rounded-lg font-bold text-lg transition"
                    >
                      +
                    </button>
                  </div>
                </div>

                {!nameOnlyBooking && <div className="bg-white dark:bg-zinc-950 border border-neutral-200 dark:border-zinc-800 rounded-xl p-4 flex flex-col justify-center">
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-neutral-500 dark:text-zinc-400">
                      {isArabic ? 'قيمة الحجز للفرد:' : 'Price per person:'}
                    </span>
                    <span className="font-bold text-neutral-800 dark:text-zinc-200 font-mono">
                      {basePrice} {isArabic ? 'ج.م' : 'EGP'}
                    </span>
                  </div>
                  {customerDiscount > 0 && (
                    <div className="flex justify-between items-center mt-2 pt-2 border-t border-neutral-200 dark:border-zinc-800/60">
                      <span className="text-sm text-emerald-600 dark:text-emerald-400 font-medium">
                        {isArabic ? 'خصم كود المسوق:' : 'Marketer code discount:'}
                      </span>
                      <span className="font-bold text-emerald-600 dark:text-emerald-400 font-mono">
                        -{customerDiscount} {isArabic ? 'ج.م' : 'EGP'}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between items-center mt-2 pt-2 border-t border-neutral-200 dark:border-zinc-800/60">
                    <span className="text-sm text-neutral-900 dark:text-zinc-100 font-medium">
                      {isArabic ? 'إجمالي المبلغ المستحق:' : 'Total Amount Due:'}
                    </span>
                    <span className="text-xl font-bold text-amber-800 dark:text-amber-300">
                      {customerTotal} {isArabic ? 'ج.م' : 'EGP'}
                    </span>
                  </div>
                </div>}
              </div>

              {!nameOnlyBooking && (<>
              <a
                onClick={rememberPayment}
                href={INSTAPAY_LINK}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-2 rounded-xl bg-violet-800 hover:bg-violet-900 text-white py-3.5 font-bold transition"
              >
                {isArabic ? 'الدفع بإنستاباي' : 'Pay with InstaPay'}
                <ExternalLink className="size-4" aria-hidden="true" />
              </a>

              {recommendInstall && !receiptImage && (
                <p className="-mt-2 text-center text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">
                  {isArabic
                    ? 'نوصي بتثبيت CityEve لتسهيل مشاركة إيصال إنستاباي. '
                    : 'We recommend installing CityEve to make sharing your InstaPay receipt easier. '}
                  <strong>{isArabic ? 'التثبيت اختياري.' : 'Installation is optional.'}</strong>{' '}
                  {isArabic ? 'يمكنك إرفاق الإيصال وإتمام الحجز من هنا.' : 'You can attach your receipt and book here.'}
                  <a
                    href="/?install=1"
                    onClick={e => { e.preventDefault(); onOpenInstallModal(); }}
                    className="block w-fit mx-auto py-2 font-semibold text-blue-700 dark:text-blue-300 underline underline-offset-4"
                  >
                    {isArabic ? 'كيف أثبّت التطبيق؟' : 'How do I install the app?'}
                  </a>
                </p>
              )}

              {reviewReceipt && receiptImage && (
                <p id="shared-receipt-note" role="status" className="rounded-xl p-3 text-sm bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100">
                  {isArabic ? 'تم إرفاق الإيصال. راجع الحفلة والمبلغ قبل إرسال الطلب. لا تدفع مرة أخرى.' : 'Receipt attached. Check the event and amount before submitting. Do not pay again.'}
                  {marketerCodeInput && marketerCodeStatus !== 'valid' && (isArabic ? ' أعد التحقق من كود المسوق.' : ' Verify your marketer code again.')}
                </p>
              )}
              {/* Receipt File Upload */}
              <div className="space-y-2">
                <label className="text-sm font-medium text-neutral-700 dark:text-zinc-300 flex items-center gap-2">
                  <Upload className="w-4 h-4 text-amber-500" />
                  {isArabic ? 'إرفاق صورة إيصال الدفع' : 'Attach Transfer Receipt Screenshot'}
                  <span className="text-red-500">*</span>
                </label>

                <div 
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onDrop={handleDrop}
                  className={`border-2 border-dashed rounded-xl p-6 text-center transition flex flex-col items-center justify-center cursor-pointer ${
                    isDragging ? 'border-amber-500 bg-amber-500/5' : 'border-neutral-200 dark:border-zinc-800 hover:border-zinc-700 bg-white dark:bg-zinc-950'
                  }`}
                >
                  <input
                    id="receipt-file-input"
                    type="file"
                    accept="image/*"
                    onChange={handleFileChange}
                    className="hidden"
                  />

                  {receiptImage ? (
                    <div className="w-full space-y-4">
                      <div className="relative w-40 h-40 mx-auto rounded-lg overflow-hidden border border-neutral-200 dark:border-zinc-800">
                        <img 
                          src={receiptImage} 
                          alt="Receipt Preview" 
                          className="w-full h-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => { setReviewReceipt(false); setReceiptImage(null); }}
                          className="absolute top-1 right-1 p-1 bg-black/70 hover:bg-black rounded-full text-neutral-700 dark:text-zinc-300 hover:text-white transition"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                      <p className="text-xs text-neutral-500 dark:text-zinc-400 font-sans">
                        {isArabic ? '✅ تم تحميل الإيصال بنجاح. يمكنك استبداله بالضغط مجدداً.' : '✅ Receipt loaded successfully. Click below to replace.'}
                      </p>
                      <button
                        type="button"
                        onClick={() => document.getElementById('receipt-file-input')?.click()}
                        className="py-1 px-3 bg-neutral-100 dark:bg-zinc-900 hover:bg-neutral-200 dark:hover:bg-zinc-800 text-neutral-800 dark:text-zinc-200 rounded-lg text-xs transition"
                      >
                        {isArabic ? 'تغيير الصورة' : 'Change Image'}
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-3" onClick={() => document.getElementById('receipt-file-input')?.click()}>
                      <div className="p-3 bg-neutral-100 dark:bg-zinc-900 rounded-full w-12 h-12 flex items-center justify-center mx-auto text-neutral-500 dark:text-zinc-400">
                        <Camera className="w-6 h-6" />
                      </div>
                      <p className="text-sm font-sans text-neutral-700 dark:text-zinc-300">
                        {isArabic ? 'اختر صورة إيصال الدفع أو صوّره بالكاميرا' : 'Choose a payment receipt image or take a photo of the receipt'}
                      </p>
                      <p className="text-xs text-neutral-400 dark:text-zinc-500 font-sans">
                        {isArabic ? 'يدعم الصور فقط (JPG, PNG, WEBP)' : 'Supports image formats only (JPG, PNG, WEBP)'}
                      </p>
                    </div>
                  )}
                </div>
              </div>

              </>)}

              {/* Submit Action */}
              <button
                type="button"
                disabled={!isFormValid || isSubmitting}
                onClick={handleSubmit}
                className="w-full py-3.5 bg-amber-500 hover:bg-amber-600 disabled:bg-neutral-200 dark:disabled:bg-zinc-800 disabled:text-neutral-600 dark:disabled:text-zinc-300 text-black font-bold rounded-xl transition flex items-center justify-center gap-2"
              >
                {isSubmitting ? (
                  <>
                    <svg className="animate-spin h-5 w-5 text-black" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                    </svg>
                    <span>{isArabic ? 'جاري تأكيد البيانات...' : 'Processing details...'}</span>
                  </>
                ) : (
                  <>
                    <CheckCircle className="w-5 h-5" />
                    <span>{isArabic ? 'إرسال طلب الحجز' : 'Send Booking Request'}</span>
                  </>
                )}
              </button>
              {!nameOnlyBooking && (
                <details
                  className="text-sm text-zinc-700 dark:text-zinc-200"
                  onToggle={e => {
                    if (e.currentTarget.open) e.currentTarget.scrollIntoView({ block: 'nearest' });
                  }}
                >
                  <summary className="list-none cursor-pointer text-center py-2 font-medium underline underline-offset-4 text-blue-700 dark:text-blue-300 marker:hidden [&::-webkit-details-marker]:hidden">
                    {isArabic ? 'الاطلاع على سياسات الدفع والاسترداد' : 'View payment and refund policies'}
                  </summary>
                  <div className="rounded-xl bg-zinc-100 dark:bg-zinc-900 p-4 space-y-3 leading-relaxed">
                    <p>{isArabic
                      ? 'حوّل إجمالي الحجز عبر إنستاباي، ثم أرفق صورة إيصال التحويل وأرسل طلب الحجز.'
                      : 'Pay the booking total via InstaPay, attach a screenshot of the receipt, then send your booking request.'}</p>
                    <p>{policyText}</p>
                    <p>{isArabic
                      ? 'تُحذف صورة الإيصال نهائيًا بعد 24 ساعة من موعد الفعالية. احتفظ بلقطة شاشة للتذكرة وكود الدخول.'
                      : 'The receipt image is permanently deleted 24 hours after the event. Keep a screenshot of your ticket and entry code.'}</p>
                  </div>
                </details>
              )}
            </div>
          ) : (
            /* Success View: Ticket Graphics */
            <div className="space-y-6 flex flex-col items-center py-4">
              <div className="w-16 h-16 bg-emerald-500/10 rounded-full border border-emerald-500/30 flex items-center justify-center text-emerald-500">
                <CheckCircle className="w-10 h-10" />
              </div>

              <div className="text-center space-y-1.5">
                <h4 className="text-xl font-bold text-neutral-900 dark:text-zinc-100">
                  {isArabic ? 'تم إرسال طلب الحجز بنجاح!' : 'Booking Request Sent Successfully!'}
                </h4>
                <p className="text-sm text-neutral-500 dark:text-zinc-400">
                  {isArabic 
                    ? 'جاري مراجعة الدفع من قِبل المشرفين وسوف يتم تفعيل تذكرتك قريباً.' 
                    : 'Admins are verifying your payment, your ticket will be activated shortly.'}
                </p>
              </div>

              {/* Graphic Ticket Card */}
              <div className="w-full max-w-sm bg-white dark:bg-zinc-950 border border-neutral-200 dark:border-zinc-800 rounded-2xl overflow-hidden relative shadow-lg">
                {/* Sideline red accent for style */}
                <div className="absolute top-0 bottom-0 left-0 w-1.5 bg-red-600"></div>

                {/* Ticket header */}
                <div className="p-4 border-b border-neutral-200 dark:border-zinc-800/60 bg-neutral-100 dark:bg-zinc-900/40 flex justify-between items-center">
                  <span className="text-xs font-mono font-bold text-amber-500 tracking-wider">
                    {bookingResult.refNumber}
                  </span>
                  <span className="text-[10px] bg-amber-500/10 text-amber-400 border border-amber-500/20 py-0.5 px-2 rounded font-sans">
                    {isArabic ? 'قيد المراجعة' : 'Pending Review'}
                  </span>
                </div>

                {/* Ticket Details */}
                <div className="p-5 space-y-4">
                  <div className="space-y-1">
                    <span className="text-[10px] text-neutral-400 dark:text-zinc-500 uppercase tracking-wider block">
                      {isArabic ? 'اسم الفعالية' : 'Event'}
                    </span>
                    <h5 className="text-sm font-bold text-neutral-900 dark:text-zinc-100 line-clamp-1">
                      {isArabic ? bookingResult.eventTitleAr : bookingResult.eventTitleEn}
                    </h5>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <span className="text-[10px] text-neutral-400 dark:text-zinc-500 uppercase tracking-wider block">
                        {isArabic ? 'اسم الحاجز' : 'Name'}
                      </span>
                      <span className="text-xs text-neutral-700 dark:text-zinc-300 font-medium font-sans">
                        {bookingResult.userName}
                      </span>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[10px] text-neutral-400 dark:text-zinc-500 uppercase tracking-wider block">
                        {isArabic ? 'رقم الهاتف' : 'Phone'}
                      </span>
                      <span className="text-xs text-neutral-700 dark:text-zinc-300 font-mono">
                        {bookingResult.userPhone}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <span className="text-[10px] text-neutral-400 dark:text-zinc-500 uppercase tracking-wider block">
                        {isArabic ? 'الأفراد' : 'Guests'}
                      </span>
                      <span className="text-xs text-neutral-700 dark:text-zinc-300 font-medium font-sans">
                        {bookingResult.numberOfIndividuals} {isArabic ? 'أفراد' : 'people'}
                      </span>
                    </div>
                    {bookingResult.bookingMode !== 'name_only' && <div className="space-y-1">
                      <span className="text-[10px] text-neutral-400 dark:text-zinc-500 uppercase tracking-wider block">
                        {isArabic ? 'المبلغ الإجمالي' : 'Total Price'}
                      </span>
                      <span className="text-xs font-mono font-bold text-amber-500">
                        {bookingResult.totalAmount} {isArabic ? 'ج.م' : 'EGP'}
                      </span>
                    </div>}
                  </div>
                </div>

                {/* Dotted separator with ticket cuts on sides */}
                <div className="relative flex items-center justify-center px-4 my-2">
                  <div className="absolute left-[-8px] w-4 h-4 rounded-full bg-neutral-100 dark:bg-zinc-900 border-r border-neutral-200 dark:border-zinc-800"></div>
                  <div className="w-full border-t border-dashed border-neutral-200 dark:border-zinc-800"></div>
                  <div className="absolute right-[-8px] w-4 h-4 rounded-full bg-neutral-100 dark:bg-zinc-900 border-l border-neutral-200 dark:border-zinc-800"></div>
                </div>

                {/* Booking Submitted Status Badge (QR code generated in user profile upon approval) */}
                <div className="p-5 flex flex-col items-center justify-center bg-neutral-100 dark:bg-zinc-900/30 text-center space-y-3">
                  <div className="w-16 h-16 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
                    <Clock className="w-8 h-8 animate-pulse" />
                  </div>
                  <div className="space-y-1">
                    <span className="text-xs font-bold text-amber-400 block">
                      {isArabic ? '⏳ تم استلام الطلب وبانتظار موافقة الإدارة' : '⏳ Booking Received - Pending Admin Review'}
                    </span>
                    <p className="text-[11px] text-neutral-500 dark:text-zinc-400 max-w-xs mx-auto leading-relaxed">
                      {bookingResult.bookingMode === 'name_only'
                        ? (isArabic ? 'طلب الحجز باسمك قيد مراجعة الإدارة. لا يلزم إرسال مبلغ أو إيصال الآن.' : 'Your name-only booking is pending review. No payment or receipt is needed now.')
                        : isArabic
                        ? 'سيتم إصدار وتفعيل رمز الـ QR وكود الدخول الخاص بك في ملفك الشخصي فور مراجعة الإيصال والموافقة.' 
                        : 'Your activation QR code and passcode will be issued in your profile as soon as the receipt is verified.'}
                    </p>
                  </div>
                </div>
              </div>

              {/* Informative notification statement */}
              <div className="p-4 bg-white dark:bg-zinc-950 border border-neutral-200 dark:border-zinc-800/80 rounded-xl max-w-md text-center flex gap-2 items-start">
                <Info className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                <p className="text-xs text-neutral-500 dark:text-zinc-400 text-start leading-relaxed">
                  {bookingResult.bookingMode === 'name_only'
                    ? (isArabic ? 'ستجد طلبك في حسابك الشخصي، وسنبلغك بعد مراجعته.' : 'You can find this request in your profile and will be notified after review.')
                    : isArabic
                    ? 'سوف تجد إشعاراً في حسابك الشخصي وقريباً كود الدخول الخاص بك والباركود بعد تأكيد المسؤولين لمراجعة إيصال التحويل المرفق.' 
                    : 'You will receive an in-app notification and your access passcode as soon as our administrators verify your attached transfer receipt.'}
                </p>
              </div>

              {/* Back to Home button */}
              <button
                type="button"
                onClick={closeBooking}
                className="py-2.5 px-6 bg-neutral-200 dark:bg-zinc-800 hover:bg-zinc-700 dark:hover:bg-zinc-700 text-neutral-800 dark:text-zinc-200 hover:text-white rounded-xl text-sm transition font-sans font-medium"
              >
                {isArabic ? 'العودة للصفحة الرئيسية' : 'Return to Home Page'}
              </button>
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
};
