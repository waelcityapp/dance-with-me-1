import { normalizeAdContent } from '../../../shared/adLanguage.js';
import { prepareLifecycleUpload, uploadLifecycleMedia } from '../../utils/cloudinary';
import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  CreditCard, 
  Upload, 
  FileText, 
  ShieldCheck, 
  AlertCircle, 
  Phone, 
  User, 
  Calendar, 
  DollarSign, 
  Image as ImageIcon, 
  Video, 
  ArrowRight, 
  ArrowLeft, 
  Sparkles, 
  Clock, 
  Lock, 
  CheckCircle, 
  Copy, 
  Check,
  X,
  FileCheck
} from 'lucide-react';
import { hasValidSubmissionEnd } from '../../../shared/eventExpiry.js';
import { auth, saveAdSubmissionToFirestore, saveNotificationToFirestore } from '../../lib/firebase';
import { submitAdChangeRequest } from '../../lib/adChangeRequests';
import type { AdSubmission, DanceEvent, DanceStyle, UserProfile } from '../../types';

export interface EventPaymentCheckoutProps {
  lang: 'ar' | 'en';
  user: UserProfile | null;
  pricing: {
    basePrice: number;
    days: number;
    extraDays: number;
    extraPrice: number;
    subtotal: number;
    videoSurcharge: number;
    videoSurchargePercentage: number;
    total: number;
  };
  mediaType: 'image' | 'video';
  expirationNotice: string;
  initialPhone?: string;
  category?: 'party' | 'course' | 'trip' | 'exhibition' | 'services' | 'jobs';
  subcategory?: string;
  styles?: DanceStyle[];
  mediaUrl?: string;
  pendingFile?: File | null;
  eventData?: Partial<DanceEvent>;
  adType?: 'vip' | 'standard' | 'free';
  contentLangMode?: 'both' | 'ar' | 'en' | null;
  renewalTargetId?: string;
  mediaAdId: string;
  onBack: () => void;
  onReviewTerms?: () => void;
  onSuccessComplete: () => void;
}

export const EventPaymentCheckout: React.FC<EventPaymentCheckoutProps> = ({
  lang,
  user,
  pricing,
  mediaType,
  expirationNotice,
  initialPhone = '',
  category,
  subcategory,
  styles = [],
  mediaUrl = '',
  pendingFile = null,
  eventData,
  adType = 'standard',
  contentLangMode,
  renewalTargetId, mediaAdId,
  onBack,
  onReviewTerms,
  onSuccessComplete
}) => {
  const [invoiceNumber, setInvoiceNumber] = useState<string>('');
  const [phone, setPhone] = useState<string>(initialPhone);
  const [receiptImage, setReceiptImage] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);
  const [showSuccessModal, setShowSuccessModal] = useState<boolean>(false);
  const [showSubmissionConfirmation, setShowSubmissionConfirmation] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState('');
  const [uploadedMedia, setUploadedMedia] = useState('');
  const [uploadedReceipt, setUploadedReceipt] = useState<{ image: string; url: string } | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number>(0);

  const performMediaUpload = async (file: File): Promise<string> => {
    const { url, formData } = await prepareLifecycleUpload(file, 'ad', mediaAdId);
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
  };

  useEffect(() => {
    // Generate unique reference invoice number
    const randomNum = Math.floor(100000 + Math.random() * 900000);
    setInvoiceNumber(`DWM-INV-${randomNum}`);
  }, []);

  // Phone validation: at least 10 digits, digits and optional leading + or 0
  const cleanPhone = phone.replace(/[\s\-\(\)]/g, '');
  const isPhoneValid = cleanPhone.length >= 10 && /^\+?\d+$/.test(cleanPhone);
  
  const isFormValid = isPhoneValid && (pricing.total === 0 || receiptImage !== null);

  const handleCopyPhone = () => {
    navigator.clipboard.writeText('01010764256');
    setCopied(true);
    setTimeout(() => setCopied(false), 3000);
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
          const canvas = document.createElement('canvas');
          const MAX_WIDTH = 1200;
          const MAX_HEIGHT = 1200;
          let width = img.width;
          let height = img.height;

          if (width > height) {
            if (width > MAX_WIDTH) {
              height *= MAX_WIDTH / width;
              width = MAX_WIDTH;
            }
          } else {
            if (height > MAX_HEIGHT) {
              width *= MAX_HEIGHT / height;
              height = MAX_HEIGHT;
            }
          }

          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, 0, 0, width, height);
            // Compress with JPEG at 70% quality
            const compressedDataUrl = canvas.toDataURL('image/jpeg', 0.7);
            setReceiptImage(compressedDataUrl);
          } else {
            setReceiptImage(e.target!.result as string);
          }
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

  const handleSubmitReview = async () => {
    if (!isFormValid || isSubmitting) return;
    const actor = auth.currentUser;
    if (!actor) {
      setSubmitError(lang === 'ar' ? 'سجّل الدخول قبل إرسال الإعلان.' : 'Sign in before submitting the ad.');
      return;
    }
    let content;
    try {
      content = normalizeAdContent(contentLangMode, eventData);
    } catch {
      setSubmitError(lang === 'ar' ? 'أكمل العنوان والوصف بكل لغة مختارة قبل الإرسال.' : 'Complete the title and description in each selected language before submitting.');
      return;
    }
    if (!hasValidSubmissionEnd(eventData)) {
      alert(lang === 'ar' ? 'ارجع إلى بيانات الإعلان وحدد تاريخ انتهاء صالحًا قبل الإرسال.' : 'Return to the ad form and enter a valid end date before submitting.');
      return;
    }
    setIsSubmitting(true);
    setSubmitError('');
    
    let finalMediaUrl = mediaUrl;
    if (pendingFile) {
      try {
        finalMediaUrl = uploadedMedia || await performMediaUpload(pendingFile);
        setUploadedMedia(finalMediaUrl);
      } catch (err: any) {
        alert(lang === 'ar' ? `❌ فشل رفع الوسائط: ${err.message}` : `❌ Media upload failed: ${err.message}`);
        setIsSubmitting(false);
        return;
      }
    }

    if (!finalMediaUrl) {
      finalMediaUrl = mediaType === 'video' 
        ? 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4'
        : 'https://images.unsplash.com/photo-1545224144-b38cd309ef69?auto=format&fit=crop&w=1200&q=80';
    }

    // Handle thumbnail for video
    let finalThumbnailUrl = finalMediaUrl;
    if (mediaType === 'video' && finalMediaUrl.includes('cloudinary.com')) {
      finalThumbnailUrl = finalMediaUrl.replace(/\.[^.]+$/, '.jpg');
    } else if (mediaType === 'video') {
      finalThumbnailUrl = 'https://images.unsplash.com/photo-1545224144-b38cd309ef69?auto=format&fit=crop&w=1200&q=80';
    }

    const advName = user?.name || (lang === 'ar' ? 'معلن CityEve' : 'CityEve advertiser');
    const submissionId = mediaAdId;
    let receiptForAd = receiptImage;
    if (receiptImage?.startsWith('data:image/')) {
      try {
        const blob = await (await fetch(receiptImage)).blob();
        receiptForAd = uploadedReceipt?.image === receiptImage ? uploadedReceipt.url
          : await uploadLifecycleMedia(new File([blob], 'ad-receipt', { type: blob.type }), 'ad-receipt', mediaAdId);
        if (!receiptForAd) throw new Error('RECEIPT_UPLOAD_FAILED');
        setUploadedReceipt({ image: receiptImage, url: receiptForAd });
      } catch (error) {
        console.error('Ad receipt upload failed:', error);
        alert(lang === 'ar' ? 'تعذر حفظ إيصال الإعلان. حاول مرة أخرى.' : 'Could not save the ad receipt. Please try again.');
        setIsSubmitting(false);
        return;
      }
    }
    const invNum = invoiceNumber || `DWM-INV-${Math.floor(1000 + Math.random() * 9000)}`;
    
    const submissionData: AdSubmission = {
      id: submissionId,
      adMediaPolicyVersion: 2,
      invoiceNumber: invNum,
      advertiserId: actor.uid,
      advertiserName: advName,
      phone,
      ...content,
      category: category || 'party',
      subcategory,
      styles,
      mediaType,
      mediaUrl: finalMediaUrl,
      pricing: {
        days: pricing.days,
        subtotal: pricing.subtotal,
        videoSurcharge: pricing.videoSurcharge,
        total: pricing.total
      },
      receiptImage: receiptForAd || undefined,
      status: 'pending',
      submittedAt: new Date().toISOString(),
      termsAcceptance: {
        version: '2026-09-16',
        acceptedAt: new Date().toISOString()
      },
      adType: adType as ('vip' | 'standard' | 'free'),
      eventData: {
        ...eventData,
        ...content,
        adType: adType,
        mediaUrl: finalMediaUrl,
        thumbnailUrl: finalThumbnailUrl,
        createdByAdmin: user?.isAdmin || false,
        creatorId: actor.uid,
        creatorName: user?.name,
      }
    };

    if (renewalTargetId) {
      try {
        await submitAdChangeRequest(renewalTargetId, 'renew', { ...submissionData });
        setShowSuccessModal(true);
      } catch (error) {
        const code = error instanceof Error ? error.message : '';
        const messages: Record<string, [string, string]> = {
          RENEWAL_WINDOW_CLOSED: ['انتهت مهلة التجديد. لم يُرسل الطلب.', 'The renewal window has ended. The request was not sent.'],
          RENEWAL_PRICE_CHANGED: ['تغيّر السعر. ارجع للنموذج للتحقق من السعر، ولو حوّلت بالفعل راجع الإدارة قبل أي تحويل إضافي.', 'The price changed. Return to the form to check the new price. If you already paid, check with the admin before sending any additional payment.'],
          INVALID_RENEWAL_SCHEDULE: ['راجع موعد الفعالية واختر بداية جديدة صالحة لو انتهت الفعالية السابقة.', 'Check the event schedule. If the former event ended, choose a new start.'],
          INVALID_RENEWAL_RECEIPT: ['ارفع صورة إيصال جديدة لهذا الطلب.', 'Upload a new payment receipt for this request.'],
          INVALID_RENEWAL_MEDIA: ['راجع نوع الوسائط وارفع ملفًا من النموذج عند الحاجة.', 'Check the media type and upload a file from the form if needed.'],
          FREE_RENEWAL_LIMIT: ['تم طلب إعلان مجاني خلال آخر 7 أيام.', 'A free ad was requested in the past 7 days.'],
          EXCLUSIVE_AD_ADMIN_ONLY: ['تجديد الإعلان الحصري من خلال الإدارة فقط.', 'Only the site admin can renew an exclusive ad.'],
        };
        setSubmitError((messages[code] || ['تعذّر إرسال طلب التجديد. راجع البيانات وحاول مرة أخرى.', 'Could not send the renewal request. Check the details and try again.'])[lang === 'ar' ? 0 : 1]);
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    try {
      if (!await saveAdSubmissionToFirestore(submissionData)) throw new Error('AD_MEDIA_OR_SAVE_FAILED');
      await Promise.race([
        saveNotificationToFirestore({
          id: `notif_${Date.now()}`,
          titleAr: '🚀 إعلان جديد قيد المراجعة',
          titleEn: '🚀 New ad submission',
          messageAr: `تم استلام الفاتورة رقم ${invNum} من ${advName} بمبلغ ${pricing.total} جنيه. يرجى المراجعة من لوحة التحكم.`,
          messageEn: `Received invoice ${invNum} from ${advName} for ${pricing.total} EGP. Please review in Admin Panel.`,
          date: new Date().toISOString(),
          read: false,
          type: 'system',
          relatedEventId: submissionId
        }),
        new Promise(resolve => setTimeout(resolve, 2000))
      ]);


    } catch (err) {
      console.warn('Could not submit ad:', err);
      setSubmitError(lang === 'ar' ? 'تعذّر حفظ الإعلان. تأكد من رفع الوسائط من هذا النموذج وحاول مجددًا.'
        : 'Could not save the ad. Upload media from this form and try again.');
      setIsSubmitting(false);
      return;
    }

    setIsSubmitting(false);
    setShowSuccessModal(true);
  };

  const advertiserName = user?.name || (lang === 'ar' ? 'معلن CityEve' : 'CityEve advertiser');
  const displayTitle = (lang === 'ar' ? eventData?.titleAr || eventData?.titleEn : eventData?.titleEn || eventData?.titleAr) || '';

  return (
    <div className="w-full max-w-3xl mx-auto pt-2 pb-[calc(6rem+env(safe-area-inset-bottom))] sm:pb-36" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      {submitError && <p role="alert" className="mb-4 rounded-xl border border-red-400 bg-red-50 p-3 text-sm text-red-900 dark:bg-red-950 dark:text-red-200">{submitError}</p>}
      {/* Final submission confirmation */}
      <AnimatePresence>
        {showSubmissionConfirmation && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 overflow-y-auto bg-black/80 backdrop-blur-md">
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 12 }}
              className="w-full max-w-md rounded-3xl border border-amber-500/40 bg-white dark:bg-neutral-950 p-6 shadow-2xl"
            >
              <div className="flex items-start gap-3">
                <div className="h-11 w-11 shrink-0 rounded-2xl bg-amber-500/15 flex items-center justify-center text-[#78101F] dark:text-amber-400">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-lg font-extrabold text-neutral-900 dark:text-white">
                    {lang === 'ar' ? 'تأكيد إرسال الإعلان' : 'Confirm Ad Submission'}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">
                    {lang === 'ar'
                      ? 'سيُرسل إعلانك إلى الإدارة للمراجعة ولن يظهر للجمهور قبل الاعتماد. باستمرارك، أنت توافق على الشروط والأحكام وسياسة المحتوى.'
                      : 'Your ad will be sent to the administration for review and will not appear publicly before approval. By continuing, you agree to the terms, conditions, and content policy.'}
                  </p>
                </div>
              </div>
              <div className="mt-5 flex flex-col-reverse sm:flex-row gap-3">
                <button type="button" onClick={() => setShowSubmissionConfirmation(false)} className="flex-1 rounded-xl border border-neutral-200 dark:border-neutral-800 py-3 text-sm font-bold text-neutral-700 dark:text-neutral-200">
                  {lang === 'ar' ? 'رجوع' : 'Back'}
                </button>
                <button type="button" onClick={() => { setShowSubmissionConfirmation(false); handleSubmitReview(); }} className="flex-1 rounded-xl bg-gradient-to-r from-[#5B0813] via-[#78101F] to-[#5B0813] py-3 text-sm font-extrabold text-amber-300 border border-amber-400/40">
                  {lang === 'ar' ? 'إرسال للمراجعة' : 'Send for Review'}
                </button>
              </div>
              {onReviewTerms && (
                <button type="button" onClick={() => { setShowSubmissionConfirmation(false); onReviewTerms(); }} className="mt-4 w-full text-xs font-bold text-[#78101F] underline underline-offset-2 dark:text-amber-400">
                  {lang === 'ar' ? 'مراجعة الشروط والأحكام' : 'Review terms & conditions'}
                </button>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Success Modal */}
      <AnimatePresence>
        {showSuccessModal && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 overflow-y-auto bg-black/80 backdrop-blur-md">
            <motion.div
              initial={{ opacity: 0, scale: 0.8, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.8, y: 20 }}
              className="w-full max-w-lg rounded-3xl border-2 border-amber-500/50 bg-white dark:bg-neutral-950 p-6 sm:p-8 shadow-2xl text-center relative overflow-hidden"
            >
              <div className="absolute -top-24 -right-24 w-48 h-48 bg-amber-500/20 rounded-full blur-3xl pointer-events-none" />
              <div className="absolute -bottom-24 -left-24 w-48 h-48 bg-[#78101F]/20 rounded-full blur-3xl pointer-events-none" />

              <div className="mx-auto mb-5 flex h-20 w-20 items-center justify-center rounded-full bg-gradient-to-tr from-[#5B0813] via-[#78101F] to-[#5B0813] text-amber-300 shadow-xl border border-amber-400/40">
                <CheckCircle className="h-10 w-10 stroke-[2.5]" />
              </div>

              <h3 className="text-xl sm:text-2xl font-extrabold text-neutral-900 dark:text-white mb-3 tracking-tight">
                {lang === 'ar' ? 'تم استلام طلب إعلانك بنجاح!' : 'Ad Submission Received!'}
              </h3>

              <div className="rounded-2xl bg-amber-500/15 border border-amber-500/40 p-4.5 my-5 text-sm sm:text-base font-bold text-[#78101F] dark:text-amber-300 leading-relaxed shadow-inner">
                {lang === 'ar' ? (
                  <span>سوف تتلقى إشعاراً على حسابك الخاص بالفاتورة رقم <strong className="font-mono text-neutral-900 dark:text-white bg-amber-100 dark:bg-black/40 px-2 py-0.5 rounded border border-amber-500/30 inline-block mt-1">{invoiceNumber}</strong></span>
                ) : (
                  <span>You will receive a notification on your account regarding invoice <strong className="font-mono text-neutral-900 dark:text-white bg-amber-100 dark:bg-black/40 px-2 py-0.5 rounded border border-amber-500/30 inline-block mt-1">{invoiceNumber}</strong></span>
                )}
              </div>

              <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-300 leading-relaxed mb-6">
                {renewalTargetId
                  ? (lang === 'ar' ? 'تم إرسال طلب التجديد. يبدأ العرض مجددًا بعد موافقة الإدارة.' : 'Your renewal has been submitted. Publication resumes after admin approval.')
                  : (lang === 'ar' ? 'أُرسل الإعلان إلى الإدارة للمراجعة.' : 'Your ad was sent for review.')}
              </p>

              <div className="flex items-center justify-center gap-2 text-xs font-mono text-neutral-600 dark:text-neutral-400 mb-6 bg-neutral-100 dark:bg-neutral-900/80 py-2.5 px-4 rounded-xl border border-neutral-200 dark:border-white/5">
                <Clock className="h-4 w-4 text-[#78101F] dark:text-amber-400 shrink-0" />
                <span>{lang === 'ar' ? 'سيتم مراجعة إعلانك ونشره فور الموافقة عليه.' : 'Your ad will be reviewed and published once approved.'}</span>
              </div>

              <motion.button
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                onClick={onSuccessComplete}
                className="w-full rounded-2xl bg-gradient-to-r from-[#5B0813] via-[#78101F] to-[#5B0813] py-4 px-6 text-base font-extrabold text-amber-300 hover:brightness-110 shadow-xl border border-amber-400/40 transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                <Sparkles className="h-5 w-5 fill-current" />
                <span>{lang === 'ar' ? 'متابعة والعودة للرئيسية' : 'Continue & Return Home'}</span>
              </motion.button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Main Payment Card */}
      <motion.div
        initial={{ opacity: 0, y: 15 }}
        animate={{ opacity: 1, y: 0 }}
        className="rounded-3xl border border-amber-500/30 dark:border-amber-500/30 bg-gradient-to-b from-white via-amber-50/20 to-white dark:from-[#42030A]/60 dark:via-neutral-900/95 dark:to-neutral-950 p-6 sm:p-8 shadow-2xl space-y-7 relative overflow-hidden"
      >
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-96 h-32 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />

        {/* Top Header */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-neutral-200 dark:border-white/10 pb-5 relative z-10">
          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-tr from-[#5B0813] via-[#78101F] to-[#5B0813] text-amber-300 shadow-lg border border-amber-400/30 shrink-0">
              <FileText className="h-6 w-6 stroke-[2.5]" />
            </div>
            <div>
              <h3 className="text-lg sm:text-xl font-extrabold text-neutral-900 dark:text-white flex items-center gap-2">
                <span>{lang === 'ar' ? 'صفحة الدفع للمعاينة وتأكيد الإعلان' : 'Payment Review & Checkout'}</span>
                <span className="text-xs px-2.5 py-0.5 rounded-full bg-gradient-to-r from-[#5B0813] to-[#78101F] text-amber-300 border border-amber-400/40 font-mono font-bold">
                  {adType === 'vip' ? 'VIP' : adType === 'free' ? (lang === 'ar' ? 'مجاني' : 'Free') : (lang === 'ar' ? 'مميز' : 'Featured')}
                </span>
              </h3>
              <p className="text-xs text-[#78101F] dark:text-amber-400/90 font-bold mt-0.5">
                {lang === 'ar' ? 'راجع التكلفة وارفع إيصال التحويل' : 'Check the cost and upload the transfer receipt'}
              </p>
            </div>
          </div>

          <button
            onClick={onBack}
            className="flex items-center gap-2 rounded-xl bg-neutral-100 dark:bg-neutral-800/90 px-4 py-2.5 text-xs font-bold text-neutral-700 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-700 hover:text-neutral-950 dark:hover:text-white transition-all border border-neutral-200 dark:border-neutral-700/60 self-end sm:self-center shrink-0 cursor-pointer"
          >
            <ArrowLeft className={`h-4 w-4 ${lang === 'ar' ? 'rotate-180' : ''}`} />
            <span>{lang === 'ar' ? 'الرجوع لتعديل الإعلان' : 'Back to Edit Ad'}</span>
          </button>
        </div>

        {/* Invoice Summary Box (شكل الفاتورة باختصار) */}
        <div className="rounded-2xl bg-amber-50/50 dark:bg-neutral-950/90 border border-amber-200/70 dark:border-neutral-800/80 p-5 sm:p-6 space-y-4 shadow-xl relative z-10">
          <div className="flex items-center justify-between border-b border-amber-200/60 dark:border-white/10 pb-3">
            <div className="flex items-center gap-2">
              <FileCheck className="h-5 w-5 text-[#78101F] dark:text-amber-400" />
              <h4 className="text-sm sm:text-base font-extrabold text-neutral-900 dark:text-white">
                {lang === 'ar' ? 'شكل الفاتورة باختصار (Invoice Summary)' : 'Invoice Summary'}
              </h4>
            </div>
            <div className="text-xs font-mono font-bold text-[#78101F] dark:text-amber-400 bg-amber-100 dark:bg-amber-500/10 px-3 py-1 rounded-lg border border-amber-300 dark:border-amber-500/30">
              {invoiceNumber || 'DWM-INV-XXXX'}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
            {/* Advertiser Name */}
            <div className="p-3.5 rounded-xl bg-white dark:bg-neutral-900/60 border border-amber-100 dark:border-white/5 space-y-1 shadow-sm">
              <span className="text-[11px] text-neutral-500 dark:text-neutral-400 flex items-center gap-1.5 font-medium">
                <User className="h-3.5 w-3.5 text-[#78101F] dark:text-amber-400/80" />
                <span>{lang === 'ar' ? 'اسم المعلن:' : 'Advertiser Name:'}</span>
              </span>
              <span className="text-sm font-bold text-neutral-900 dark:text-white block truncate">
                {advertiserName}
              </span>
            </div>

            {/* Reference Invoice Number */}
            <div className="p-3.5 rounded-xl bg-white dark:bg-neutral-900/60 border border-amber-100 dark:border-white/5 space-y-1 shadow-sm">
              <span className="text-[11px] text-neutral-500 dark:text-neutral-400 flex items-center gap-1.5 font-medium">
                <FileText className="h-3.5 w-3.5 text-[#78101F] dark:text-amber-400/80" />
                <span>{lang === 'ar' ? 'رقم الفاتورة المرجعي:' : 'Reference Invoice #:'}</span>
              </span>
              <span className="text-sm font-mono font-extrabold text-[#78101F] dark:text-amber-400 block">
                {invoiceNumber || 'DWM-INV-XXXX'}
              </span>
            </div>

            {/* Ad Duration */}
            <div className="p-3.5 rounded-xl bg-white dark:bg-neutral-900/60 border border-amber-100 dark:border-white/5 space-y-1 shadow-sm">
              <span className="text-[11px] text-neutral-500 dark:text-neutral-400 flex items-center gap-1.5 font-medium">
                <Calendar className="h-3.5 w-3.5 text-[#78101F] dark:text-amber-400/80" />
                <span>{lang === 'ar' ? 'مدة الإعلان:' : 'Ad Duration:'}</span>
              </span>
              <span className="text-sm font-bold text-neutral-900 dark:text-white block">
                {pricing.days} {lang === 'ar' ? 'أيام' : 'Days'} 
                <span className="text-xs font-normal text-neutral-500 dark:text-neutral-400 block mt-0.5">{expirationNotice ? (lang === 'ar' ? `ينتهي العرض في موعد أقصاه ${expirationNotice}` : `Display ends no later than ${expirationNotice}`) : ''}</span>
              </span>
            </div>

            {/* Media Type */}
            <div className="p-3.5 rounded-xl bg-white dark:bg-neutral-900/60 border border-amber-100 dark:border-white/5 space-y-1 shadow-sm">
              <span className="text-[11px] text-neutral-500 dark:text-neutral-400 flex items-center gap-1.5 font-medium">
                {mediaType === 'video' ? (
                  <Video className="h-3.5 w-3.5 text-[#78101F] dark:text-amber-400/80" />
                ) : (
                  <ImageIcon className="h-3.5 w-3.5 text-[#78101F] dark:text-amber-400/80" />
                )}
                <span>{lang === 'ar' ? 'نوع الوسائط المستخدمة:' : 'Media Types Used:'}</span>
              </span>
              <span className="text-sm font-bold text-neutral-900 dark:text-white block">
                {mediaType === 'video' 
                  ? (lang === 'ar' ? 'فيديو ترويجي (Video)' : 'Promotional Video')
                  : (lang === 'ar' ? 'صورة وبوستر (Image)' : 'Event Banner Image')}
              </span>
            </div>
          </div>

          {/* Price Breakdown */}
          <div className="mt-4 pt-4 border-t border-amber-200/60 dark:border-white/10 space-y-2 text-xs sm:text-sm">
            <div className="flex justify-between items-center text-neutral-700 dark:text-neutral-300">
              <span>{lang === 'ar' ? `تكلفة مدة الاشتراك (${pricing.days} أيام):` : `Subscription cost (${pricing.days} days):`}</span>
              <span className="font-mono font-semibold">{pricing.subtotal} {lang === 'ar' ? 'ج.م' : 'EGP'}</span>
            </div>

            {pricing.videoSurcharge > 0 && (
              <div className="flex justify-between items-center text-[#78101F] dark:text-amber-300 font-bold">
                <span>{lang === 'ar' ? `رسوم الفيديو (+${pricing.videoSurchargePercentage}%):` : `Video surcharge (+${pricing.videoSurchargePercentage}%):`}</span>
                <span className="font-mono font-semibold">+{pricing.videoSurcharge} {lang === 'ar' ? 'ج.م' : 'EGP'}</span>
              </div>
            )}

            <div className="flex justify-between items-center pt-3 border-t border-amber-200/60 dark:border-white/10 text-base sm:text-lg font-black text-neutral-900 dark:text-amber-400">
              <span className="flex items-center gap-2">
                <DollarSign className="h-5 w-5 text-[#78101F] dark:text-amber-400" />
                <span>{lang === 'ar' ? 'إجمالي التكلفة المطلوب سدادها:' : 'Total Cost Payable:'}</span>
              </span>
              <span className="font-mono bg-gradient-to-r from-[#5B0813] via-[#78101F] to-[#5B0813] text-amber-300 px-3.5 py-1.5 rounded-xl shadow-md font-extrabold border border-amber-400/30">
                {pricing.total} {lang === 'ar' ? 'ج.م' : 'EGP'}
              </span>
            </div>
          </div>
        </div>

        {/* Mobile Number Input Section */}
        <div className="space-y-2.5 relative z-10">
          <label className="flex items-center justify-between text-xs sm:text-sm font-bold text-neutral-900 dark:text-white">
            <span className="flex items-center gap-2">
              <Phone className="h-4 w-4 text-[#78101F] dark:text-amber-400" />
              <span>{lang === 'ar' ? 'رقم الموبايل للتواصل ومتابعة الفاتورة:' : 'Mobile Number for Invoice Follow-up:'}</span>
              <span className="text-red-500">*</span>
            </span>
            {phone && !isPhoneValid && (
              <span className="text-xs text-red-500 font-medium">
                {lang === 'ar' ? '⚠️ أضف رقم موبايل صحيح (10 أرقام على الأقل)' : '⚠️ Enter a valid phone number (10+ digits)'}
              </span>
            )}
          </label>
          <div className="relative">
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder={lang === 'ar' ? 'مثال: 01012345678' : 'e.g., 01012345678'}
              className={`w-full rounded-2xl bg-white dark:bg-neutral-950/90 border px-4 py-3.5 text-sm font-mono text-neutral-900 dark:text-white placeholder-neutral-400 dark:placeholder-neutral-600 focus:outline-none transition-all shadow-sm ${
                !phone 
                  ? 'border-neutral-300 dark:border-neutral-800 focus:border-amber-500' 
                  : isPhoneValid 
                    ? 'border-emerald-500/60 focus:border-emerald-400 bg-emerald-50/50 dark:bg-emerald-950/10' 
                    : 'border-red-500/60 focus:border-red-400 bg-red-50/50 dark:bg-red-950/10'
              }`}
            />
            {isPhoneValid && (
              <div className="absolute top-1/2 -translate-y-1/2 left-4 rtl:left-auto rtl:right-4 text-emerald-600 dark:text-emerald-400 flex items-center gap-1 text-xs font-bold">
                <Check className="h-4 w-4 stroke-[3]" />
                <span>{lang === 'ar' ? 'صحيح' : 'Valid'}</span>
              </div>
            )}
          </div>
          <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
            {lang === 'ar' 
              ? 'سيتم استخدام هذا الرقم للتواصل معك عبر واتساب أو الهاتف في حال وجود استفسار بخصوص إيصال الدفع.' 
              : 'This number will be used to contact you via WhatsApp or phone regarding your payment receipt.'}
          </p>
        </div>

        {/* Important Payment Instructions Box */}
        {pricing.total > 0 && (
          <div className="rounded-2xl bg-gradient-to-r from-amber-500/15 via-amber-500/10 to-[#78101F]/15 dark:from-amber-500/15 dark:via-neutral-950 dark:to-[#42030A]/30 border-2 border-amber-500/40 dark:border-amber-500/50 p-5 text-neutral-800 dark:text-neutral-200 space-y-3.5 shadow-xl relative z-10">
            <div className="flex items-center gap-2.5 text-[#78101F] dark:text-amber-400 font-extrabold text-sm sm:text-base">
              <ShieldCheck className="h-5 w-5 shrink-0" />
              <span>{lang === 'ar' ? 'تعليمات الدفع الهامة:' : 'Important Payment Instructions:'}</span>
            </div>
            <p className="text-sm sm:text-base leading-relaxed text-neutral-900 dark:text-neutral-100 font-medium">
              {lang === 'ar' ? (
                <span>
                  يرجى تسديد المبلغ المطلوب (<strong className="text-[#78101F] dark:text-amber-300 font-mono font-bold">{pricing.total} ج.م</strong>) عن طريق التحويل انستاباي (InstaPay) او فودافون كاش على الرقم{' '}
                  <strong className="font-mono text-neutral-950 dark:text-amber-300 bg-amber-100 dark:bg-neutral-950 px-2.5 py-1 rounded-lg border border-amber-400/60 dark:border-amber-500/40 inline-flex items-center gap-1.5 mx-1 font-bold select-all">
                    01010764256
                  </strong>{' '}
                  مع ارفاق صورة واضحة لايصال الدفع فى الخانة المبينة هنا.
                </span>
              ) : (
                <span>
                  Please pay the required amount (<strong className="text-[#78101F] dark:text-amber-300 font-mono font-bold">{pricing.total} EGP</strong>) via InstaPay or Vodafone Cash transfer to the number{' '}
                  <strong className="font-mono text-neutral-950 dark:text-amber-300 bg-amber-100 dark:bg-neutral-950 px-2.5 py-1 rounded-lg border border-amber-400/60 dark:border-amber-500/40 inline-flex items-center gap-1.5 mx-1 font-bold select-all">
                    01010764256
                  </strong>{' '}
                  and attach a clear image of the payment receipt in the field indicated below.
                </span>
              )}
            </p>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-amber-500/20">
              <button
                type="button"
                onClick={handleCopyPhone}
                className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#5B0813] via-[#78101F] to-[#5B0813] text-amber-300 hover:brightness-110 px-4 py-2 text-xs font-extrabold transition-all shadow-md border border-amber-400/40 cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="h-4 w-4 stroke-[3]" />
                    <span>{lang === 'ar' ? 'تم نسخ الرقم بنجاح!' : 'Number Copied!'}</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" />
                    <span>{lang === 'ar' ? 'نسخ رقم التحويل (01010764256)' : 'Copy Transfer Number (01010764256)'}</span>
                  </>
                )}
              </button>

              <div className="flex items-center gap-2 text-xs text-[#78101F] dark:text-amber-300/80 font-mono font-bold">
                <span>🟢 InstaPay</span>
                <span>•</span>
                <span>🔴 Vodafone Cash</span>
              </div>
            </div>
          </div>
        )}

        {/* Upload Receipt Image Dropzone (إمكانية رفع الصورة) */}
        {pricing.total > 0 && (
          <div className="space-y-2.5 relative z-10">
            <label className="flex items-center justify-between text-xs sm:text-sm font-bold text-neutral-900 dark:text-white">
              <span className="flex items-center gap-2">
                <Upload className="h-4 w-4 text-[#78101F] dark:text-amber-400" />
                <span>{lang === 'ar' ? 'إرفاق صورة واضحة لإيصال الدفع (سكرين شوت التحويل):' : 'Upload Clear Image of Payment Receipt:'}</span>
                <span className="text-red-500">*</span>
              </span>
              {receiptImage && (
                <span className="text-xs text-emerald-600 dark:text-emerald-400 font-bold flex items-center gap-1">
                  <Check className="h-3.5 w-3.5 stroke-[3]" />
                  <span>{lang === 'ar' ? 'تم الرفع' : 'Uploaded'}</span>
                </span>
              )}
            </label>

            {!receiptImage ? (
              <div className="space-y-4">
                <div
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onDrop={handleDrop}
                  className={`border-2 border-dashed rounded-3xl p-8 text-center transition-all cursor-pointer flex flex-col items-center justify-center gap-3.5 bg-amber-50/20 dark:bg-neutral-950/60 hover:bg-amber-50/40 dark:hover:bg-neutral-950 shadow-sm ${
                    isDragging 
                      ? 'border-amber-500 bg-amber-500/10 scale-[1.01]' 
                      : 'border-amber-300/70 dark:border-neutral-700 hover:border-amber-500'
                  }`}
                >
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleFileChange}
                    className="hidden"
                    id="receipt-upload-input"
                  />
                  <label htmlFor="receipt-upload-input" className="cursor-pointer flex flex-col items-center gap-3 w-full">
                    <div className="h-16 w-16 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-[#78101F] dark:text-amber-400 shadow-lg group-hover:scale-110 transition-transform">
                      <Upload className="h-8 w-8 animate-bounce" />
                    </div>
                    <div>
                      <span className="text-sm sm:text-base font-bold text-neutral-900 dark:text-white block">
                        {lang === 'ar' ? 'اضغط لاختيار صورة الإيصال أو اسحب الملف هنا' : 'Click to upload receipt image or drag file here'}
                      </span>
                      <span className="text-xs text-neutral-500 dark:text-neutral-400 mt-1 block font-mono">
                        {lang === 'ar' ? 'يدعم صور PNG, JPG, JPEG (صورة واضحة لعملية التحويل)' : 'Supports PNG, JPG, JPEG (Clear screenshot of transfer)'}
                      </span>
                    </div>
                  </label>
                </div>

                {!renewalTargetId && <div className="space-y-1.5">
                  <label className="text-[11px] font-black text-neutral-600 dark:text-neutral-400">
                    {lang === 'ar' ? 'أو أدخل رابط الإيصال مباشرة (URL):' : 'Or enter receipt URL directly:'}
                  </label>
                  <input
                    type="url"
                    value={receiptImage || ''}
                    onChange={(e) => setReceiptImage(e.target.value)}
                    placeholder="https://example.com/receipt.jpg"
                    className="w-full bg-white dark:bg-neutral-900/50 border border-neutral-300 dark:border-neutral-800 rounded-xl px-4 py-3 text-sm text-neutral-900 dark:text-white placeholder-neutral-400 dark:placeholder-neutral-600 focus:outline-none focus:border-amber-500/50 focus:ring-1 focus:ring-amber-500/50 transition-all font-mono"
                    dir="ltr"
                  />
                </div>}
              </div>
            ) : (
              <div className="rounded-2xl border border-amber-500/40 bg-white dark:bg-neutral-950 p-4 space-y-3 shadow-md">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs text-emerald-600 dark:text-emerald-400 font-bold">
                    <CheckCircle className="h-4 w-4 stroke-[2.5]" />
                    <span>{lang === 'ar' ? 'تم إرفاق صورة إيصال الدفع بنجاح' : 'Payment receipt attached successfully'}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReceiptImage(null)}
                    className="flex items-center gap-1.5 text-xs text-red-500 hover:text-red-600 dark:text-red-400 dark:hover:text-red-300 bg-red-500/10 hover:bg-red-500/20 px-3 py-1.5 rounded-xl border border-red-500/30 transition-colors cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>{lang === 'ar' ? 'حذف وتغيير الصورة' : 'Remove & Change'}</span>
                  </button>
                </div>

                <div className="relative max-h-80 rounded-xl overflow-hidden border border-neutral-200 dark:border-neutral-800 bg-neutral-100 dark:bg-neutral-900 flex items-center justify-center">
                  <img src={receiptImage} alt="Payment Receipt Preview" className="max-h-80 w-auto object-contain" />
                </div>
              </div>
            )}
          </div>
        )}

        {/* Action Button Section (زر ارسال الاعلان الى المراجعة) */}
        <div className="pt-4 space-y-3 relative z-10">
          <motion.button
            whileHover={isFormValid ? { scale: 1.01 } : {}}
            whileTap={isFormValid ? { scale: 0.98 } : {}}
            type="button"
            disabled={!isFormValid || isSubmitting}
            onClick={() => setShowSubmissionConfirmation(true)}
            className={`w-full rounded-2xl py-4.5 px-6 text-base sm:text-lg font-extrabold transition-all flex items-center justify-center gap-3 border ${
              isFormValid
                ? 'bg-gradient-to-r from-[#5B0813] via-[#78101F] to-[#5B0813] text-amber-300 hover:brightness-110 shadow-2xl border-amber-400/40 cursor-pointer'
                : 'bg-neutral-800 text-neutral-500 border-neutral-700/60 cursor-not-allowed opacity-60'
            }`}
          >
            {isSubmitting ? (
              <div className="flex flex-col items-center gap-2">
                <div className="flex items-center gap-2">
                  <div className="w-5 h-5 border-2 border-amber-300 border-t-transparent rounded-full animate-spin" />
                  <span>{lang === 'ar' ? 'جاري إرسال الإعلان وإيصال الدفع...' : 'Submitting Ad & Receipt...'}</span>
                </div>
                {uploadProgress > 0 && uploadProgress < 100 && (
                  <div className="w-full max-w-xs h-1.5 bg-black/20 rounded-full mt-2 overflow-hidden">
                    <div 
                      className="h-full bg-amber-300 transition-all duration-300" 
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                )}
              </div>
            ) : (
              <>
                <Sparkles className={`h-6 w-6 shrink-0 ${isFormValid ? 'fill-current animate-spin-slow text-amber-300' : 'text-neutral-600'}`} />
                <span>
                  {lang === 'ar'
                    ? `إرسال الإعلان إلى المراجعة (${pricing.total} ج.م)`
                    : `Send Ad for Review (${pricing.total} EGP)`}
                </span>
              </>
            )}
          </motion.button>

          {!isFormValid && (
            <div className="rounded-xl bg-red-500/10 border border-red-500/30 p-3 flex items-center justify-center gap-2 text-xs text-red-600 dark:text-red-300 font-medium text-center">
              <AlertCircle className="h-4 w-4 shrink-0 text-red-500 dark:text-red-400" />
              <span>
                {lang === 'ar'
                  ? '⚠️ لتفعيل زر "إرسال الإعلان إلى المراجعة"، يرجى إدخال رقم موبايل صحيح وإرفاق صورة إيصال الدفع'
                  : '⚠️ To unlock "Send Ad for Review", please enter a valid mobile number and attach your payment receipt image'}
              </span>
            </div>
          )}

          <div className="rounded-xl bg-amber-50/60 dark:bg-neutral-950/80 border border-amber-200 dark:border-neutral-800/80 p-3.5 flex items-center justify-center gap-2.5 text-xs text-neutral-700 dark:text-neutral-300 text-center font-medium">
            <Clock className="h-4 w-4 text-[#78101F] dark:text-amber-400 shrink-0" />
            <span>
              {lang === 'ar'
                ? 'يتم مراجعة الاعلان خلال 1 الى 24 ساعة من ارسال الايصال'
                : 'The ad will be reviewed within 1 to 24 hours of submitting the receipt.'}
            </span>
          </div>
        </div>
      </motion.div>
    </div>
  );
};
