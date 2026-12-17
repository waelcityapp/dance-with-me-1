import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bell, Loader2, Send, Smartphone, X } from 'lucide-react';
import { adLocales } from '../../../shared/adLanguage.js';
import { broadcastReport } from '../../../shared/broadcastReport.js';
import { useApp } from '../../context/AppContext';
import type { DanceEvent } from '../../types';
import { formatDate } from '../../utils/dateUtils';
import { subscribeUserToPush } from '../../lib/pushNotifications';
import { campaignTime, requestCampaign, testOnDevice, type Campaign, type Inspection, type Outcome } from '../../lib/broadcasts';
import { BroadcastReport } from '../BroadcastReport';

type Target = DanceEvent | null;
type Locale = 'ar' | 'en';
const Broadcast = createContext<(event: Target) => void>(() => {});
export const useBroadcast = () => useContext(Broadcast);

export function BroadcastProvider({ children }: React.PropsWithChildren) {
  const { user } = useApp();
  const [session, setSession] = useState<{ owner: string; event: Target }>();
  const open = React.useCallback((event: Target) => {
    if (user?.isAdmin) setSession(current => current ?? { owner: user.id, event });
  }, [user?.id, user?.isAdmin]);
  useEffect(() => {
    if (session && (!user?.isAdmin || session.owner !== user.id)) setSession(undefined);
  }, [user?.id, user?.isAdmin, session]);
  return <Broadcast.Provider value={open}>
    {children}
    {session && user?.isAdmin && user.id === session.owner && createPortal(
      <Composer event={session.event} onClose={() => setSession(undefined)} />, document.body)}
  </Broadcast.Provider>;
}

function defaults(event: Target, locale: Locale) {
  if (!event) return { title: '', body: '' };
  const ar = locale === 'ar';
  const name = ar ? event.titleAr : event.titleEn;
  const description = ar ? event.descriptionAr : event.descriptionEn;
  const place = ar ? event.location?.nameAr || event.location?.areaAr || event.location?.governorateAr : event.location?.nameEn;
  const date = formatDate(event.eventDate, locale);
  return {
    title: ('🔥 ' + (name || (ar ? 'فعالية جديدة' : 'New event'))).slice(0, 240),
    body: [(description || name || '').replace(/\s+/g, ' ').slice(0, 120), date, place].filter(Boolean).join(' · ').slice(0, 240),
  };
}

const secondary = 'rounded-xl px-3 py-2.5 text-sm font-bold border border-zinc-400/50 hover:bg-zinc-500/10 disabled:opacity-50';
const primary = 'rounded-xl px-4 py-3 text-sm font-bold bg-amber-400 text-zinc-950 hover:bg-amber-300 disabled:opacity-50 inline-flex items-center justify-center gap-2';
const input = 'mt-1 w-full rounded-xl border border-zinc-300 bg-white dark:bg-zinc-950 dark:border-zinc-700 p-3 text-base font-normal focus:ring-2 focus:ring-amber-500';
const options = [
  ['system','تنبيه عام','General'], ['new_party','حفلة جديدة','New party'], ['course_alert','كورس','Course'],
  ['trip','رحلة أو مهرجان','Trip or festival'], ['expiry_warning','تنبيه هام','Important alert'],
];

function Composer({ event, onClose }: { event: Target; onClose: () => void }) {
  const { lang } = useApp();
  const ar = lang === 'ar';
  const t = (arabic: string, english: string) => ar ? arabic : english;
  const locales: Locale[] = event ? adLocales(event) as Locale[] : ['ar', 'en'];
  const [locale, setLocale] = useState<Locale>(locales.includes(lang) ? lang : locales[0]);
  const [texts, setTexts] = useState(() => ({ ar: defaults(event,'ar'), en: defaults(event,'en') }));
  const [mobile, setMobile] = useState(true);
  const [type, setType] = useState('system');
  const [phase, setPhase] = useState<'edit'|'review'|'sending'|'report'>('edit');
  const [result, setResult] = useState<Campaign>();
  const [info, setInfo] = useState<Inspection>();
  const [message, setMessage] = useState('');
  const [ack, setAck] = useState(false);
  const [working, setWorking] = useState(false);
  const id = useRef('');
  const lock = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const image = event?.mediaType === 'video' ? event.thumbnailUrl : event?.mediaUrl;
  const current = texts[locale];
  const disabled = working || phase === 'sending';
  const recent = info?.last && Date.now() - info.last.created < 900000 ? info.last : null;
  const valid = (l: Locale) => !!(texts[l].title.trim() && texts[l].body.trim());
  const preview = info?.preview;
  const inspect = () => requestCampaign<Inspection>({ action:'inspect', eventId:event?.id });

  useEffect(() => {
    const node = dialog.current!;
    const focus = document.activeElement;
    const prior = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    node.showModal();
    let disposed = false;
    const timer = setTimeout(() => {
      inspect().then(data => { if (!disposed) setInfo(data); })
        .catch(() => { if (!disposed) setMessage(t('تعذّر تحميل بيانات الإرسال. أعد المحاولة.', 'Unable to load broadcast details. Try again.')); });
    }, 0);
    return () => {
      disposed = true;
      clearTimeout(timer);
      node.close();
      document.body.style.overflow = prior;
      if (focus instanceof HTMLElement && focus.isConnected) focus.focus({ preventScroll:true });
    };
  }, []);

  useEffect(() => {
    body.current?.scrollTo(0, 0);
    dialog.current?.querySelector<HTMLElement>('h2')?.focus({preventScroll:true});
  }, [phase]);

  async function device(activate: boolean) {
    if (lock.current) return;
    lock.current = true;
    setWorking(true);
    setMessage('');
    try {
      if (activate) {
        const enabled = await subscribeUserToPush(lang);
        setMessage(enabled.message || (enabled.success ? t('تم تفعيل الجهاز','Device enabled') : t('تعذّر التفعيل','Activation failed')));
        setInfo(await inspect());
      } else {
        await testOnDevice(current.title.trim(), current.body.trim(), locale, image, event?.id);
        setMessage(t('طُلب عرض التجربة على هذا الجهاز فقط. لم نرسل للمشتركين.', 'Requested a local test only. No subscribers were contacted.'));
      }
    } catch { setMessage(t('تعذّرت التجربة. راجع إذن الإشعارات وتثبيت التطبيق.', 'Check notification permission and app installation.')); }
    finally { lock.current = false; setWorking(false); }
  }

  function review() {
    const missing = locales.find(l => !valid(l));
    if (missing) {
      setLocale(missing);
      setMessage(t('أكمل عنوان الإشعار ونصه باللغة المحددة.', 'Complete both fields in this language.'));
      return;
    }
    setMessage('');
    setAck(false);
    setPhase('review');
  }

  async function submit(checkOnly = false) {
    if (lock.current || !info || (!checkOnly && (phase !== 'review' || (recent && !ack)))) return;
    lock.current = true;
    setPhase('sending');
    setMessage('');
    let reviewAgain = false;
    try {
      if (!id.current) id.current = crypto.randomUUID();
      const data = await requestCampaign<Outcome>(checkOnly ? {action:'status', id:id.current} : {
        action:'send', id:id.current, eventId:event?.id, edition:event?.edition, type, mobile,
        confirmPrevious: ack ? recent?.id : undefined,
        titleAr: locales.includes('ar') ? texts.ar.title : '', bodyAr: locales.includes('ar') ? texts.ar.body : '',
        titleEn: locales.includes('en') ? texts.en.title : '', bodyEn: locales.includes('en') ? texts.en.body : '',
      });
      if (data.record) setResult(data.record);
      else if (!checkOnly && data.last) {
        setInfo({...info, last:data.last});
        setAck(false);
        setMessage(t('حدث إرسال آخر. راجع آخر عملية قبل المتابعة.', 'Another broadcast was started. Review the latest status.'));
        reviewAgain = true;
        return;
      } else if (data.error === 'AD_CHANGED') {
        setMessage(t('تغيّر الإعلان أو لغته. أغلق النافذة وافتح الإعلان من جديد.', 'The ad or its language changed. Reopen it.'));
      } else if (data.error === 'PUSH_DISABLED') {
        setMessage(t('إرسال إشعارات الأجهزة غير مفعّل.', 'Device broadcasts are disabled.'));
      } else throw Error('UNCONFIRMED');
    } catch {
      setMessage(t('تعذّر تأكيد النتيجة. تحقق من الحالة أو السجل قبل أي إرسال جديد.', 'Result unconfirmed. Check status or history before sending again.'));
    } finally {
      lock.current = false;
      setPhase(reviewAgain ? 'review' : 'report');
    }
  }

  const report = result?.state === 'complete' ? broadcastReport(true, result.result, lang, event ? 'event' : 'general') : null;
  if (report && result?.preview) report.inbox = t('حُفظت العملية في سجل المعاينة فقط. لم يتغيّر جرس الموقع الرئيسي.', 'Recorded in preview history only. The live bell was not changed.');
  const heading = phase === 'report' ? t('تقرير الإرسال','Broadcast report') : phase === 'sending' ? t('متابعة الإرسال','Sending status') :
    phase === 'review' ? t('مراجعة قبل الإرسال','Review broadcast') : event ? t('إشعار الإعلان','Ad notification') : t('تنبيه عام','General alert');

  return <dialog ref={dialog} aria-labelledby="broadcast-heading" dir={ar?'rtl':'ltr'}
    onCancel={e => { e.preventDefault(); if (!disabled) onClose(); }}
    className="m-auto w-[min(36rem,96vw)] max-w-none max-h-[94dvh] rounded-3xl bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-2xl backdrop:bg-black/70 overflow-hidden">
    <div className="flex max-h-[94dvh] flex-col text-start [overflow-wrap:anywhere]">
      <header className="flex items-center justify-between gap-3 border-b border-zinc-400/25 p-4">
        <div className="flex gap-3 items-center">
          <Bell className="text-amber-600 dark:text-amber-400 shrink-0"/>
          <div><h2 tabIndex={-1} id="broadcast-heading" className="font-bold text-lg outline-none">{heading}</h2>
            {event && <p className="text-sm line-clamp-2">{event.eventRef ? '#' + event.eventRef + ' · ' : ''}{ar ? event.titleAr || event.titleEn : event.titleEn || event.titleAr}</p>}
          </div>
        </div>
        <button className="p-2 shrink-0 disabled:opacity-40" disabled={disabled} onClick={onClose} aria-label={t('إغلاق','Close')}><X/></button>
      </header>
      <div ref={body} className="overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4 text-sm leading-relaxed">
        {preview && <p className="rounded-xl p-3 bg-amber-100 text-amber-950">{t('وضع المعاينة فقط. الإرسال لأجهزة المعاينة دون نشر في جرس الموقع الرئيسي.', 'Preview devices only. Nothing will be published to the live bell.')}</p>}
        {phase === 'sending' ? <div role="status" className="text-center py-8 space-y-3">
          <Loader2 className="animate-spin mx-auto text-amber-500"/>
          <strong>{t('جارٍ التحقق من العملية…','Processing request…')}</strong>
          <p>{t('اترك النافذة مفتوحة حتى ظهور النتيجة.','Keep this window open until the result appears.')}</p>
        </div> : phase === 'report' ? <>
          {report ? <BroadcastReport report={report}/> : result && <p role="status">{t('النتيجة لم تتأكد بعد. لا تكرر الإرسال.', 'Not confirmed yet. Do not resend.')}</p>}
          {result?.result && result.result.totalSubscribers > 0 && <p>{t('نسبة قبول الخدمة','Provider acceptance')} <b>{(100 * result.result.sentCount / result.result.totalSubscribers).toFixed(1)}%</b> · {t('القبول لا يضمن وصول الإشعار لكل هاتف.','Acceptance does not guarantee delivery.')}</p>}
          <p className="text-xs">{t('رقم العملية','Operation ID')} <bdi>{id.current}</bdi></p>
          {!report && <button className={secondary} onClick={() => submit(true)}>{t('تحقق من الحالة دون إعادة الإرسال','Check status without resending')}</button>}
        </> : <>
          <div className="flex flex-wrap gap-2 items-center justify-between">
            <span>{t('الأجهزة النشطة','Active devices')} <b>{info?.active ?? '—'}</b></span>
            <span>{locales.length === 2 ? t('حسب لغة الجهاز المسجلة','By saved language') : locales[0] === 'ar' ? 'العربية' : 'English'}</span>
          </div>
          {!info && message && <button className={secondary} onClick={() => inspect().then(data => {setInfo(data);setMessage('');}).catch(()=>{})}>{t('إعادة المحاولة','Retry')}</button>}
          {info?.last && <p>{t('آخر عملية بتوقيت القاهرة','Last operation, Cairo time')} · {campaignTime(info.last.created, ar)}</p>}
          {phase === 'edit' && !event && <>
            <label className="block">{t('نوع التنبيه','Alert type')}
              <select className={input} value={type} onChange={e=>setType(e.target.value)}>
                {options.map(([value,arabic,english])=><option key={value} value={value}>{t(arabic,english)}</option>)}
              </select>
            </label>
            <label className="flex gap-2 items-center"><input className="size-5" type="checkbox" checked={mobile} onChange={e=>setMobile(e.target.checked)}/>{t('إرسال للأجهزة أيضًا','Also send to devices')}</label>
          </>}
          {phase === 'edit' && locales.length > 1 && <div className="flex gap-2">
            {locales.map(l=><button key={l} aria-pressed={locale===l} className={locale===l ? primary : secondary} onClick={()=>{setLocale(l);setMessage('');}}>{l==='ar'?'العربية':'English'}</button>)}
          </div>}
          {phase === 'edit' && <>
            <label className="block font-bold">{t('عنوان الإشعار','Title')}
              <input dir={locale==='ar'?'rtl':'ltr'} className={input} maxLength={240} value={current.title} onChange={e=>setTexts({...texts,[locale]:{...current,title:e.target.value}})}/>
            </label>
            <label className="block font-bold">{t('نص الإشعار','Message')}
              <textarea dir={locale==='ar'?'rtl':'ltr'} className={input} rows={3} maxLength={240} value={current.body} onChange={e=>setTexts({...texts,[locale]:{...current,body:e.target.value}})}/>
            </label>
          </>}
          {(phase==='edit' ? [locale] : locales).map(l=><article key={l} dir={l==='ar'?'rtl':'ltr'} className="rounded-2xl p-4 bg-zinc-100 dark:bg-zinc-800 text-start">
            <p className="text-xs font-bold text-zinc-600 dark:text-zinc-300">CityEve · {l==='ar'?'معاينة':'Preview'}</p>
            {image && image.startsWith('https://') && <img className="size-14 rounded-xl object-cover float-end ms-2" src={image} alt=""/>}
            <p className="font-bold mt-2">{texts[l].title}</p>
            <p className="whitespace-pre-line">{texts[l].body}</p>
            <div className="clear-both"/>
          </article>)}
          <p>{event ? t('يفتح الإشعار صفحة الإعلان. لن يظهر في جرس التنبيهات العامة.', 'Opens the ad. Excluded from the public bell.') :
            preview ? t('الوجهة التجريبية هي الصفحة الرئيسية.', 'Test destination is the homepage.') :
            mobile ? t('الإرسال إلى الجرس والأجهزة المؤهلة.', 'Send to the bell and eligible devices.') : t('النشر في الجرس فقط.', 'Publish to the bell only.')}</p>
          {mobile && info && !info.enabled && <p role="alert">{t('الإرسال للأجهزة غير مفعّل على هذه النسخة.', 'Device push is disabled in this environment.')}</p>}
          {phase==='edit' && mobile && <div className="flex flex-wrap gap-2">
            <button className={secondary} disabled={disabled || !valid(locale)} onClick={()=>device(false)}><Smartphone size={16} className="inline"/> {t('تجربة على جهازي فقط','Test on my device only')}</button>
            <button className={secondary} disabled={disabled} onClick={()=>device(true)}>{t('تفعيل إشعارات جهازي','Enable my device')}</button>
          </div>}
          {phase==='review' && mobile && info?.active === 0 && <p className="text-amber-800 dark:text-amber-200">
            {t('لا توجد أجهزة نشطة حاليًا. لن يصل إشعار للهاتف.', 'No active devices. No device notification will be delivered.')}
          </p>}
          {phase==='review' && recent && <label className="flex items-start gap-3 rounded-xl p-3 text-amber-950 bg-amber-100">
            {recent.state!=='sending' && <input type="checkbox" className="size-5 shrink-0" checked={ack} onChange={e=>setAck(e.target.checked)}/>}
            {recent.state==='sending' ? t('توجد عملية قيد التنفيذ. راجع السجل أولًا.', 'A broadcast is in progress. Check history first.') :
              t('تم الإرسال خلال آخر 15 دقيقة. أؤكد أنني أريد بدء عملية جديدة.', 'Sent within 15 minutes. I intend to start another broadcast.')}
          </label>}
        </>}
        {message && <p role="status" ref={node => { node?.scrollIntoView({block:'nearest'}); }} className="rounded-xl p-3 bg-sky-100 text-sky-950">{message}</p>}
      </div>
      <footer className="shrink-0 flex flex-wrap gap-2 p-3 border-t border-zinc-400/25 justify-end">
        {phase==='review' && <button className={secondary} onClick={()=>setPhase('edit')}>{t('تعديل','Edit')}</button>}
        {phase==='edit' && <button className={primary} disabled={disabled || !info || (mobile && !info.enabled)} onClick={review}>{t('مراجعة الإشعار','Review notification')}</button>}
        {phase==='review' && <button className={primary} disabled={!!recent && !ack} onClick={()=>submit()}><Send size={16}/>{mobile ? t('تأكيد الإرسال','Confirm send') : t('تأكيد النشر','Confirm publication')}</button>}
        {phase==='report' && <button className={primary} onClick={onClose}>{t('إغلاق التقرير','Close report')}</button>}
      </footer>
    </div>
  </dialog>;
}
