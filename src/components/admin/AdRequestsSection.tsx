import { rejectionDeadline, adResubmissionCount, maxAdResubmissions } from '../../../shared/adRejection.js';
import { hasAdPublicationIdentity, findLinkedPublishedAd, getAdSubmissionState } from '../../../shared/eventExpiry.js';
import { adStateLabel } from '../../utils/adStateLabel';
import { useMemo, useState, type ReactNode } from 'react';
import { Check, ChevronDown, FileText, Image as ImageIcon, RefreshCw, X } from 'lucide-react';
import { resolveSubmissionLanguage } from '../../../shared/adLanguage.js';
import { getSubcategoriesForCategory } from '../../data/categoriesConfig';
import { OfferFields, OfferPrice } from '../BookingOffer';
import { approvalBooking, ticketOffer, offerIssue } from '../../../shared/approvalBooking.js';
import { type BookingChoice, getAdSubmissionReviewKind } from '../../lib/reviewAdSubmission';
import type { AdChangeRequest, AdSubmission, DanceEvent, Language } from '../../types';

export type RequestLoadState = 'loading' | 'ready' | 'error';
type Decision = 'approve' | 'reject';
type RequestStatus = Exclude<AdSubmission['status'], 'archived'> | 'unknown';
type Filter = RequestStatus | 'all';

type ReviewItem =
  | { kind: 'submission'; submission: AdSubmission }
  | { kind: 'change'; request: AdChangeRequest; submission?: AdSubmission };

interface Props {
  lang: Language;
  submissions: AdSubmission[];
  events: DanceEvent[];
  now: number;
  changeRequests: AdChangeRequest[];
  submissionState: RequestLoadState;
  changeState: RequestLoadState;
  showChanges: boolean;
  onSelectView: (showChanges: boolean) => void;
  onRefresh: () => void;
  activeDecision: string | null;
  positions: Record<string, number | ''>;
  onPositionChange: (id: string, value: number | '') => void;
  onDeleteRequest: (sub: AdSubmission) => void;
  onReviewSubmission: (sub: AdSubmission, decision: Decision, rejection?: { reason: string; final: boolean }, booking?: BookingChoice) => void;
  onReviewChange: (request: AdChangeRequest, decision: Decision) => void;
  onOpenReceipt: (url: string) => void;
}

const states = ['pending', 'approved', 'rejected', 'unknown'] as const;
const categories = {
  party: { ar: 'الحفلات والسهرات', en: 'Parties & Socials' },
  course: { ar: 'الكورسات وورش العمل', en: 'Courses & Workshops' },
  trip: { ar: 'الرحلات والمعسكرات', en: 'Trips & Camps' },
  exhibition: { ar: 'المعارض والمؤتمرات', en: 'Exhibitions & Conferences' },
  services: { ar: 'الشركات والخدمات', en: 'Companies & Services' },
  jobs: { ar: 'الوظائف', en: 'Jobs' },
};
const copy = {
  ar: {
    newAds: 'طلبات الإعلانات', changes: 'طلبات التعديل والتجديد', all: 'الكل', pending: 'قيد المراجعة',
    approved: 'المقبولة', rejected: 'المرفوضة', unknown: 'حالة غير معروفة',
    loading: 'جاري تحميل الطلبات من Firebase…', error: 'تعذر تأكيد الطلبات من Firebase. أعد المحاولة.',
    empty: 'لا توجد طلبات في هذه الحالة.', retry: 'إعادة المحاولة', refresh: 'تحديث',
    preview: 'عرض التفاصيل والمعاينة', receipt: 'عرض الإيصال', approve: 'قبول ونشر', reject: 'رفض',
    approveChange: 'قبول الطلب', position: 'الترتيب', advertiser: 'المعلن', category: 'القسم الرئيسي',
    subcategory: 'القسم الفرعي', amount: 'المبلغ', days: 'المدة بالأيام', renewal: 'تجديد',
    edit: 'تعديل', renew: 'تجديد', republish: 'إعادة نشر', reactivate: 'إعادة تفعيل',
    current: 'الإعلان الحالي', proposed: 'التغيير المطلوب',
    mediaEdit: 'تعديل وسائط',
    vip: 'VIP', standard: 'مميز', free: 'مجاني', unknownType: 'نوع غير محدد', untitled: 'طلب بلا عنوان',
    missingPreview: 'لا يوجد محتوى مرفق للمعاينة.', parentMissing: 'تعذر عرض بيانات الإعلان الأصلي.', ticket: 'سعر التذكرة',
  },
  en: {
    newAds: 'Ad submissions', changes: 'Change & renewal requests', all: 'All', pending: 'Pending',
    approved: 'Approved', rejected: 'Rejected', unknown: 'Unknown status',
    loading: 'Loading requests from Firebase…', error: 'Could not confirm requests from Firebase. Please try again.',
    empty: 'No requests with this status.', retry: 'Retry', refresh: 'Refresh',
    preview: 'Details and preview', receipt: 'View receipt', approve: 'Approve & publish', reject: 'Reject',
    approveChange: 'Approve request', position: 'Position', advertiser: 'Advertiser', category: 'Main category',
    subcategory: 'Subcategory', amount: 'Amount', days: 'Duration in days', renewal: 'Renewal',
    edit: 'Edit', renew: 'Renew', republish: 'Republish', reactivate: 'Reactivate',
    current: 'Current ad', proposed: 'Requested change',
    mediaEdit: 'Media edit',
    vip: 'VIP', standard: 'Featured', free: 'Free', unknownType: 'Unspecified type', untitled: 'Untitled request',
    missingPreview: 'No content attached for preview.', parentMissing: 'The original ad details could not be shown.', ticket: 'Ticket price',
  },
};
const languageLabels = {
  ar: { ar: 'عربي فقط', en: 'إنجليزي فقط', both: 'عربي وإنجليزي', unresolved: 'تحتاج تأكيد اللغة' },
  en: { ar: 'Arabic only', en: 'English only', both: 'Arabic and English', unresolved: 'Language needs confirmation' },
};
const statusClasses = {
  pending: 'bg-amber-100 text-amber-900 dark:bg-amber-500/15 dark:text-amber-200',
  approved: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-500/15 dark:text-emerald-200',
  rejected: 'bg-rose-100 text-rose-900 dark:bg-rose-500/15 dark:text-rose-200',
  unknown: 'bg-slate-100 text-slate-700 dark:bg-neutral-800 dark:text-neutral-200',
};
const buttonStyle = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600 disabled:cursor-wait disabled:opacity-50';
const outlineStyle = `${buttonStyle} border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:bg-neutral-800`;

function itemStatus(item: ReviewItem): RequestStatus {
  const status = item.kind === 'change' ? item.request.status : item.submission.status;
  return status === 'archived' ? 'approved' : states.find(state => state === status) ?? 'unknown';
}

function itemDate(item: ReviewItem) {
  return item.kind === 'change' ? item.request.submittedAt : item.submission.submittedAt;
}

function localizedTitle(ad: Partial<AdSubmission> | undefined, lang: Language) {
  if (!ad) return '';
  const arabic = ad.eventData?.titleAr ?? ad.titleAr;
  const english = ad.eventData?.titleEn ?? ad.titleEn;
  const { mode } = resolveSubmissionLanguage(ad);
  if (mode === 'ar') return arabic || '';
  if (mode === 'en') return english || '';
  return (lang === 'ar' ? arabic || english : english || arabic) || '';
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <div className="min-w-0">
    <dt className="text-xs text-slate-500 dark:text-neutral-400">{label}</dt>
    <dd className="mt-1 break-words text-sm font-semibold text-slate-800 dark:text-neutral-100">{children || '—'}</dd>
  </div>;
}

function ClassificationFields({ ad, lang }: { ad?: Partial<AdSubmission>; lang: Language }) {
  const labels = copy[lang];
  const category = ad?.eventData?.category || ad?.category;
  const subcategory = ad?.eventData?.subcategory || ad?.subcategory;
  const subcategoryLabel = category && subcategory
    ? getSubcategoriesForCategory(category).find(entry => entry.id === subcategory)?.[lang === 'ar' ? 'labelAr' : 'labelEn'] || subcategory
    : subcategory;
  const language = resolveSubmissionLanguage(ad || {});
  const languageLabel = languageLabels[lang][language.mode ?? 'unresolved'];
  const type = ad?.adType || ad?.eventData?.adType;
  const displayType = type === 'free' || type === 'vip' || type === 'standard' ? labels[type]
    : ad?.pricing?.total === 0 && ad.createdSource !== 'admin' ? labels.free : labels.unknownType;

  return <>
    <Field label={lang === 'ar' ? 'نوع الإعلان' : 'Ad type'}>{displayType}</Field>
    <Field label={lang === 'ar' ? 'اللغة' : 'Language'}>{language.source === 'content' ? `${languageLabel} ${lang === 'ar' ? '(مستنتجة)' : '(inferred)'}` : languageLabel}</Field>
    <Field label={labels.category}>{category && (categories[category]?.[lang] || category)}</Field>
    <Field label={labels.subcategory}>{subcategoryLabel}</Field>
  </>;
}

function AdPreview({ ad, lang }: { ad?: Partial<AdSubmission>; lang: Language }) {
  const event = ad?.eventData;
  const url = ad?.mediaUrl || event?.mediaUrl;
  const title = localizedTitle(ad, lang);
  const { mode } = resolveSubmissionLanguage(ad || {});
  const descriptions = [
    mode === 'en' ? '' : event?.descriptionAr ?? ad?.descriptionAr,
    mode === 'ar' ? '' : event?.descriptionEn ?? ad?.descriptionEn,
  ];
  const price = event?.showBookingButton && event.adminBookingPrice ? <OfferPrice event={event} lang={lang} /> : lang === 'ar' ? event?.priceAr || event?.priceEn : event?.priceEn || event?.priceAr;
  return <div className="space-y-2">
    {title && <p className="font-semibold" dir="auto">{title}</p>}
    {price && <p className="text-sm text-slate-600 dark:text-neutral-300">{copy[lang].ticket} <bdi>{price}</bdi></p>}
    {(lang === 'ar' ? descriptions : [descriptions[1], descriptions[0]]).map((description, index) => description && (
      <p key={index} className="break-words whitespace-pre-wrap text-sm text-slate-600 dark:text-neutral-300" dir="auto">{description}</p>
    ))}
    {url && ((ad?.mediaType || event?.mediaType) === 'video'
      ? <video className="w-full max-h-64 rounded-lg bg-black object-contain" src={url} controls playsInline preload="metadata" poster={event?.thumbnailUrl || ad?.thumbnailUrl} />
      : <img className="w-full max-h-64 rounded-lg bg-slate-100 object-contain dark:bg-neutral-800" src={url} alt={title || copy[lang].preview} />)}
    {!url && !title && !price && !descriptions.some(Boolean) && <p className="text-sm text-slate-500 dark:text-neutral-400">{copy[lang].missingPreview}</p>}
  </div>;
}

function RequestCard({ item, props }: { item: ReviewItem; props: Props }) {
  const [open, setOpen] = useState(false);
  const [booking, setBooking] = useState<BookingChoice>({ mode: 'off', amount: '' });
  const validBooking = booking.mode === 'priced' ? ticketOffer(booking.amount, booking.discount, false, booking) : approvalBooking(booking.mode);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectFinal, setRejectFinal] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const { lang, activeDecision, positions, onPositionChange, onReviewSubmission, onReviewChange, onOpenReceipt } = props;
  const labels = copy[lang];
  const { submission } = item;
  const change = item.kind === 'change' ? item.request : undefined;
  const proposed = change?.proposedData;
  const id = change?.id || submission?.id || '';
  const status = itemStatus(item);
  const busy = activeDecision === (change ? `change-${id}` : id);
  const isRenewal = Boolean(change && change.requestType !== 'edit');
  const selected = isRenewal ? proposed : submission || proposed;
  const receipt = selected?.receiptImage || selected?.receiptUrl;
  const submissionKind = submission && getAdSubmissionReviewKind(submission);
  const isSubmission = item.kind === 'submission';
  const amount = selected?.pricing?.total ?? selected?.amount;
  const day = new Date(itemDate(item) || '');
  const title = localizedTitle(selected, lang) || localizedTitle(submission, lang) || labels.untitled;
  const canApprove = Boolean(submission && (!isRenewal || change?.renewalDetails));
  const rejectedNew = isSubmission && submissionKind === 'new' && status === 'rejected' && Boolean(submission);
  const rejectedDeadline = rejectedNew ? rejectionDeadline(submission) : NaN;
  const issue = offerIssue(validBooking, submission?.eventData, booking.noteAr, booking.noteEn);
  const decide = (decision: Decision) => {
    if (change) onReviewChange(change, decision);
    else if (submission) onReviewSubmission(submission, decision, decision === 'reject' && submissionKind === 'new' ? { reason: rejectFinal ? '' : rejectReason.trim(), final: rejectFinal } : undefined,
      decision === 'approve' && submissionKind === 'new' ? booking : undefined);
  };

  return <article id={'admin-request-' + id} aria-label={title} className="min-w-0 rounded-2xl border border-slate-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
    <div className="space-y-4 p-4 sm:p-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="break-words text-base font-bold text-slate-900 dark:text-white" dir="auto">{title}</h3>
          <p className="mt-1 break-all text-xs text-slate-500 dark:text-neutral-400">
            {[selected?.invoiceNumber || id, !Number.isNaN(day.getTime()) ? day.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-GB', { timeZone: 'Africa/Cairo' }) : ''].filter(Boolean).join(' · ')}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {(change || submissionKind === 'renewal' || submissionKind === 'media-edit') && (
            <span className="rounded-full bg-sky-100 px-2.5 py-1 text-xs font-semibold text-sky-900 dark:bg-sky-500/15 dark:text-sky-200">
              {change ? labels[change.requestType] : submissionKind === 'media-edit' ? labels.mediaEdit : labels.renewal}
            </span>
          )}
          <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${statusClasses[status]}`}>{labels[status]}</span>
          {submission && (change || status === 'approved') && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs dark:bg-neutral-800">
            {adStateLabel(getAdSubmissionState(submission, findLinkedPublishedAd(props.events, submission, props.submissions), props.now), lang)}
          </span>}
        </div>
      </header>
      <dl className="grid grid-cols-2 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-3 lg:grid-cols-4 dark:border-neutral-800">
        <Field label={labels.advertiser}>{submission?.advertiserName || change?.advertiserId}</Field>
        <ClassificationFields ad={selected} lang={lang} />
        {typeof amount === 'number' && <Field label={labels.amount}>{new Intl.NumberFormat(lang === 'ar' ? 'ar-EG' : 'en-EG', { style: 'currency', currency: 'EGP' }).format(amount)}</Field>}
        {selected?.pricing?.days ? <Field label={labels.days}>{selected.pricing.days}</Field> : null}
        {isRenewal && change?.renewalDetails && <Field label={lang === 'ar' ? 'الموعد المقترح' : 'Proposed schedule'}>
          {[proposed?.eventData?.eventDate?.slice(0, 10), proposed?.eventData?.eventStartTime, proposed?.eventData?.eventEndDate, proposed?.eventData?.eventEndTime].filter(Boolean).join(' · ')}
        </Field>}
      </dl>
      {rejectedNew && submission && <section className="space-y-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-950 dark:border-rose-800 dark:bg-rose-950/20 dark:text-rose-100">
        {submission.rejectionPolicyVersion === 1 ? <>
          <p className="font-semibold">{submission.rejectionFinal ? (lang === 'ar' ? 'رفض نهائي بدون إبداء أسباب' : 'Final rejection without a stated reason') : (lang === 'ar' ? 'رفض مع إتاحة التصحيح' : 'Rejected with corrections allowed')}</p>
          {!submission.rejectionFinal && <><p><strong>{lang === 'ar' ? 'سبب الرفض: ' : 'Reason: '}</strong><span className="break-words" dir="auto">{submission.rejectionReason}</span></p>
            <p>{lang === 'ar' ? 'المحاولات المتبقية: ' : 'Remaining resubmissions: '}{Math.max(0, maxAdResubmissions - adResubmissionCount(submission))} / {maxAdResubmissions}</p></>}
        </> : <p>{lang === 'ar' ? 'رفض سابق — لم يُسجل سبب الرفض في النظام القديم.' : 'Legacy rejection — the previous system did not record a reason.'}</p>}
        {Number.isFinite(rejectedDeadline) ? <p>{lang === 'ar' ? 'موعد استحقاق الحذف النهائي: ' : 'Permanent deletion due: '}<bdi>{new Date(rejectedDeadline).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-GB', { timeZone: 'Africa/Cairo' })}</bdi>
          {rejectedDeadline <= props.now && <span className="ms-2 font-semibold">{lang === 'ar' ? 'مستحق للحذف' : 'Due for deletion'}</span>}</p>
          : <p>{lang === 'ar' ? 'تاريخ قرار الرفض غير مسجل؛ لا يمكن تحديد موعد الحذف بدقة.' : 'The rejection date is missing; the deletion deadline cannot be determined reliably.'}</p>}
      </section>}
      <details onToggle={e => setOpen(e.currentTarget.open)} className="group rounded-xl bg-slate-50 dark:bg-neutral-950">
        <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm font-semibold text-slate-700 focus-visible:outline-2 focus-visible:outline-amber-600 dark:text-neutral-200 [&::-webkit-details-marker]:hidden">
          {labels.preview}<ChevronDown className="size-4 shrink-0 transition-transform group-open:rotate-180" aria-hidden="true" />
        </summary>
        {open && <div className="space-y-3 border-t border-slate-200 p-3 dark:border-neutral-800">
          {submission?.phone && <p className="text-sm">
            {lang === 'ar' ? 'هاتف المعلن' : 'Advertiser phone'} <bdi>{submission.phone}</bdi>
          </p>}
          {change
            ? <div className="grid gap-4 sm:grid-cols-2">
                <section><h4 className="mb-2 text-sm font-bold">{labels.current}</h4><AdPreview ad={submission} lang={lang} /></section>
                <section className="space-y-2">
                  <h4 className="text-sm font-bold">{labels.proposed}</h4>
                  <AdPreview ad={proposed} lang={lang} />
                  {proposed && <dl className="grid grid-cols-2 gap-2"><ClassificationFields ad={proposed} lang={lang} /></dl>}
                </section>
              </div>
            : <AdPreview ad={submission} lang={lang} />}
        </div>}
      </details>
      {isRenewal && status === 'pending' && !change?.renewalDetails && <p className="text-sm text-amber-700 dark:text-amber-300">
        {lang === 'ar' ? 'طلب قديم. يلزم استكمال النموذج قبل الاعتماد.' : 'Legacy request. The renewal form must be completed before approval.'}
      </p>}
      {(isSubmission || receipt || status === 'pending') && <footer className="flex flex-wrap items-end gap-2">
        {submission && isSubmission && submissionKind === 'new' && !hasAdPublicationIdentity(submission)
          && (status === 'pending' || status === 'rejected') &&
          <button type="button" disabled={!!activeDecision} onClick={() => props.onDeleteRequest(submission)}
            className={`${outlineStyle} border-rose-300 text-rose-700 dark:text-rose-300`}>
            {lang === 'ar' ? 'حذف الطلب وكل وسائطه' : 'Delete request and all media'}
          </button>}
        {receipt && <button type="button" className={outlineStyle} onClick={() => onOpenReceipt(receipt)}>
          <ImageIcon className="size-4" aria-hidden="true" />{labels.receipt}
        </button>}
        {status === 'pending' && <>
          {!change && submissionKind === 'new' && <label className="text-xs font-medium text-slate-600 dark:text-neutral-300">
            {labels.position}
            <input type="number" min="1" step="1" value={positions[id] ?? (submission?.eventData?.position || '')} disabled={Boolean(activeDecision)}
              onChange={e => onPositionChange(id, e.currentTarget.value === '' ? '' : e.currentTarget.valueAsNumber)}
              className="mt-1 block h-10 w-24 rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-900 dark:border-neutral-700 dark:bg-neutral-900 dark:text-white" />
          </label>}
          {!change && submissionKind === 'new' && <fieldset disabled={Boolean(activeDecision)} className="basis-full rounded-xl border border-amber-300 bg-amber-50/60 p-3 text-sm dark:bg-amber-950/20">
            <legend className="px-2 font-bold">{lang === 'ar' ? 'إعدادات الحجز عند النشر · للإدارة فقط' : 'Booking at publication · Admin only'}</legend>
            <div className="flex flex-wrap gap-2">
              {(['off', 'name_only', 'priced'] as const).map((mode, i) => (
                <label key={mode} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 ${booking.mode === mode ? 'border-amber-500 bg-amber-100 text-amber-950' : 'border-slate-300 dark:border-neutral-600'}`}>
                  <input type="radio" name={`booking-${id}`} checked={booking.mode === mode} className="accent-amber-700"
                    onChange={() => setBooking({ mode, amount: '' })} />
                  {(lang === 'ar' ? ['بدون حجز', 'حجز بالاسم', 'حجز مدفوع'] : ['No booking', 'Book by name', 'Paid booking'])[i]}
                </label>
              ))}
            </div>
            {booking.mode === 'priced' && <>
              <OfferFields event={submission?.eventData} noteAr={booking.noteAr} noteEn={booking.noteEn} value={booking} change={fields => setBooking({ ...booking, ...fields })} lang={lang} />
              {(['noteAr', 'noteEn'] as const).map(key => <label key={key} className="mt-2 block">
                {lang === 'ar' ? 'ملاحظة إضافية بدون سعر أو موعد خصم' : 'Extra note without price or deadline'} ({key === 'noteAr' ? 'عربي' : 'English'})
                <input dir={key === 'noteAr' ? 'rtl' : 'ltr'} value={booking[key] ?? ''} maxLength={180}
                  placeholder={key === 'noteAr' ? 'الحجز للفرد فقط' : 'Individual bookings only'}
                  onChange={e => setBooking({ ...booking, [key]: e.currentTarget.value })}
                  className="mt-1 block w-full rounded-lg border bg-white p-2 text-slate-900" />
              </label>)}
            </>}
            {booking.mode === 'name_only' && <p className="mt-2 text-xs">{lang === 'ar' ? 'لن يطلب الموقع دفعًا أو إيصالًا حتى لو الإعلان فيه سعر.' : 'No payment or receipt, even if the ad lists a price.'}</p>}
          </fieldset>}
          <div className="ms-auto flex flex-wrap gap-2">
            {!change && submissionKind === 'new' ? <>
              <button type="button" className={`${outlineStyle} text-rose-700 dark:text-rose-300`} disabled={Boolean(activeDecision)} onClick={() => { setRejectFinal(false); setRejectOpen(true); }}>
                <X className="size-4" aria-hidden="true" />{lang === 'ar' ? 'رفض مع ذكر السبب' : 'Reject with reason'}
              </button>
              <button type="button" className={`${outlineStyle} text-rose-700 dark:text-rose-300`} disabled={Boolean(activeDecision)} onClick={() => { setRejectFinal(true); setRejectReason(''); setRejectOpen(true); }}>
                {lang === 'ar' ? 'رفض بدون إبداء أسباب' : 'Reject without giving a reason'}
              </button>
            </> : <button type="button" className={`${outlineStyle} text-rose-700 dark:text-rose-300`} disabled={Boolean(activeDecision)} onClick={() => decide('reject')}>
              <X className="size-4" aria-hidden="true" />{labels.reject}
            </button>}
            {canApprove && <button type="button" className={`${buttonStyle} bg-emerald-700 text-white hover:bg-emerald-800`} disabled={Boolean(activeDecision) || !!issue} onClick={() => decide('approve')}>
              <Check className="size-4" aria-hidden="true" />{change || submissionKind !== 'new' ? labels.approveChange : labels.approve}
            </button>}
          </div>
          {!change && submissionKind === 'new' && rejectOpen && <section className="basis-full space-y-3 rounded-xl border border-rose-300 bg-rose-50 p-3 dark:border-rose-800 dark:bg-rose-950/20">
            <h4 className="text-sm font-semibold">{rejectFinal ? (lang === 'ar' ? 'تأكيد الرفض بدون إبداء أسباب' : 'Confirm rejection without a reason') : (lang === 'ar' ? 'رفض مع ذكر السبب' : 'Reject with reason')}</h4>
            {!rejectFinal && <label className="block text-sm">
              {lang === 'ar' ? 'سبب الرفض (إلزامي)' : 'Rejection reason (required)'}
              <textarea value={rejectReason} onChange={e => setRejectReason(e.currentTarget.value)} maxLength={1000} rows={3}
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white p-2 dark:border-neutral-700 dark:bg-neutral-900" />
            </label>}
            {rejectFinal && <p className="text-xs">{lang === 'ar' ? 'سيصل للمعلن رفض الإعلان فقط، ولن يستطيع تعديله أو إرساله مرة أخرى.' : 'The advertiser receives only the rejection and cannot edit or resubmit.'}</p>}
            <div className="flex flex-wrap gap-2">
              <button type="button" className={outlineStyle} onClick={() => { setRejectOpen(false); setRejectFinal(false); setRejectReason(''); }}>{lang === 'ar' ? 'إلغاء' : 'Cancel'}</button>
              <button type="button" className={`${buttonStyle} bg-rose-700 text-white`} disabled={Boolean(activeDecision) || (!rejectFinal && !rejectReason.trim())} onClick={() => decide('reject')}>{lang === 'ar' ? 'تأكيد الرفض' : 'Confirm rejection'}</button>
            </div>
          </section>}
          {busy && <span role="status" className="basis-full text-xs text-slate-500 dark:text-neutral-400">{lang === 'ar' ? 'جاري حفظ القرار…' : 'Saving decision…'}</span>}
          {!submission && <p className="basis-full text-xs text-slate-500 dark:text-neutral-400">{labels.parentMissing}</p>}
        </>}

      </footer>}
    </div>
  </article>;
}

export function AdRequestsSection(props: Props) {
  const { lang, submissions, changeRequests, showChanges, onSelectView, submissionState, changeState, onRefresh, activeDecision } = props;
  const [adFilter, setAdFilter] = useState<Filter>('pending');
  const [changeFilter, setChangeFilter] = useState<Filter>('pending');
  const labels = copy[lang];
  const state = showChanges
    ? changeState === 'error' || submissionState === 'error' ? 'error' : changeState === 'ready' && submissionState === 'ready' ? 'ready' : 'loading'
    : submissionState;
  const filter = showChanges ? changeFilter : adFilter;
  const items = useMemo(() => {
    if (!showChanges) return submissions.filter(submission => getAdSubmissionReviewKind(submission) === 'new')
      .map((submission): ReviewItem => ({ kind: 'submission', submission }));
    const byId = new Map(submissions.map(submission => [submission.id, submission]));
    return [
      ...submissions.filter(submission => getAdSubmissionReviewKind(submission) === 'media-edit')
        .map((submission): ReviewItem => ({ kind: 'submission', submission })),
      ...changeRequests.map((request): ReviewItem => ({ kind: 'change', request, submission: byId.get(request.targetId) })),
    ].sort((a, b) => (Date.parse(itemDate(b) || '') || 0) - (Date.parse(itemDate(a) || '') || 0));
  }, [showChanges, submissions, changeRequests]);
  const counts = { all: items.length, pending: 0, approved: 0, rejected: 0, unknown: 0 };
  items.forEach(item => { counts[itemStatus(item)] += 1; });
  const filters: Filter[] = ['pending', 'approved', 'rejected'];
  if (counts.unknown || filter === 'unknown') filters.push('unknown');
  filters.push('all');
  const visible = filter === 'all' ? items : items.filter(item => itemStatus(item) === filter);

  return <section aria-label={lang === 'ar' ? 'إدارة طلبات الإعلانات' : 'Manage Ad Requests'} dir={lang === 'ar' ? 'rtl' : 'ltr'} className="space-y-4 text-slate-900 dark:text-neutral-100">
    <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-3 sm:p-4 dark:border-neutral-800 dark:bg-neutral-900">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label={lang === 'ar' ? 'نوع الطلب' : 'Request type'} className="flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1 dark:bg-neutral-950">
          {[false, true].map(view => <button type="button" key={String(view)} aria-pressed={showChanges === view}
            onClick={() => onSelectView(view)}
            className={`${buttonStyle} ${showChanges === view ? 'bg-white text-slate-900 shadow-sm dark:bg-neutral-800 dark:text-white' : 'text-slate-600 hover:text-slate-900 dark:text-neutral-400 dark:hover:text-neutral-100'}`}>
            {view ? labels.changes : labels.newAds}
          </button>)}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={outlineStyle} disabled={state === 'loading' || Boolean(activeDecision)} onClick={onRefresh}>
            <RefreshCw className={`size-4 ${state === 'loading' ? 'animate-spin' : ''}`} aria-hidden="true" />
            {state === 'error' ? labels.retry : labels.refresh}
          </button>
        </div>
      </div>
      <div role="group" aria-label={lang === 'ar' ? 'حالة الطلب' : 'Request status'} className="flex flex-wrap gap-1.5 border-t border-slate-100 pt-3 dark:border-neutral-800">
        {filters.map(key => <button type="button" key={key} aria-pressed={filter === key}
          onClick={() => showChanges ? setChangeFilter(key) : setAdFilter(key)}
          className={`${buttonStyle} ${filter === key ? 'bg-amber-100 text-amber-950 dark:bg-amber-500/20 dark:text-amber-100' : 'text-slate-600 hover:bg-slate-100 dark:text-neutral-400 dark:hover:bg-neutral-800'}`}>
          {labels[key]} <span className="rounded-md bg-black/5 px-1.5 text-xs tabular-nums dark:bg-white/10">{state === 'ready' ? counts[key] : '—'}</span>
        </button>)}
      </div>
    </div>
    {state !== 'ready' || visible.length === 0
      ? <div role={state === 'error' ? 'alert' : 'status'} className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center text-sm text-slate-600 dark:border-neutral-800 dark:bg-neutral-900/40 dark:text-neutral-300">
          {state === 'loading' ? <RefreshCw className="mx-auto mb-2 size-5 animate-spin" aria-hidden="true" /> : <FileText className="mx-auto mb-2 size-5" aria-hidden="true" />}
          {state === 'loading' ? labels.loading : state === 'error' ? labels.error : labels.empty}
        </div>
      : <div className="space-y-3">
          {visible.map(item => <RequestCard key={item.kind === 'change' ? `change-${item.request.id}` : `ad-${item.submission.id}-${item.submission.submittedAt}`} item={item} props={props} />)}
        </div>}
  </section>;
}
