import React, { useEffect, useRef, useState } from 'react';
import { Eye, RefreshCw, Share2, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { auth } from '../../lib/firebase';
import { requestViews, publishTotal } from '../../lib/useViewCount';
import type { DanceEvent } from '../../types';

type Props = {
  isOpen: boolean; onClose: () => void; event: DanceEvent | null;
  onShare?: (event: DanceEvent) => void;
};
type Report = {
  preview: boolean; history: number; guests: number; members: number; unique: number; total: number;
  next: string | null;
  items: { avatar?: string; name: string; reference: string; last: number; count: number; installed: boolean }[];
};

export function AdViewsDetailsModal(props: Props) {
  const { lang, user } = useApp();
  const { event } = props;
  if (!props.isOpen || !event || !user?.isAdmin || auth.currentUser?.uid !== user.id) return null;
  return <ViewDialog {...props} event={event} key={JSON.stringify([event.id, event.edition, user.id])}
    owner={user.id} ar={lang === 'ar'} />;
}

function ViewDialog({ event, owner, ar, onClose, onShare }: Props & { event: DanceEvent; owner: string; ar: boolean }) {
  const t = (a: string, b: string) => ar ? a : b;
  const [data, setData] = useState<Report>();
  const [busy, setBusy] = useState(true);
  const [locked, setLocked] = useState(false);
  const [error, setError] = useState(false);
  const photoDialog = useRef<HTMLDialogElement>(null);
  const [photo, setPhoto] = useState<{ src: string; name: string } | null>(null);
  // Keep only explicitly requested images mounted for the lifetime of this report.
  const [photos, setPhotos] = useState<Record<string, 'loading' | 'loaded' | 'failed'>>({});
  function showPhoto(row: Report['items'][number]) {
    const src = row.avatar || '';
    setPhoto({ src, name: row.name });
    if (src) setPhotos(previous => previous[src] ? previous : { ...previous, [src]: 'loading' });
    photoDialog.current?.showModal();
  }
  function photoStatus(src: string, status: 'loaded' | 'failed') {
    setPhotos(previous => ({ ...previous, [src]: status }));
  }
  const request = useRef<AbortController | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const date = new Intl.DateTimeFormat(ar ? 'ar-EG-u-nu-latn' : 'en-GB', {
    timeZone: 'Africa/Cairo', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true,
  });
  async function load(cursor?: string, code?: string) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    setBusy(true);
    setError(false);
    try {
      if (code) {
        const account = auth.currentUser;
        if (account?.uid !== owner) return;
        const token = await account.getIdToken();
        if (signal.aborted || account !== auth.currentUser) return;
        const result = await fetch('/api/admin-unlock', { method: 'POST', signal, cache: 'no-store',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
          body: JSON.stringify({ code }) });
        if (!result.ok) throw Error('UNLOCK_FAILED');
      }
      const page: Report = await requestViews(event.id, event.edition, owner, 'viewers', cursor, signal);
      if (signal.aborted || auth.currentUser?.uid !== owner) return;
      if (!cursor) publishTotal(event.id, event.edition, owner, page.total);
      setData(prev => cursor && prev ? { ...prev, items: [...prev.items, ...page.items], next: page.next } : page);
      setLocked(false);
    } catch (err) {
      if (signal.aborted) return;
      if (err instanceof Error && err.message === '423') {
        setLocked(true);
        setData(undefined);
        setError(!!code);
      } else {
        if (err instanceof Error && ['401', '403', '409', 'SESSION_CHANGED'].includes(err.message)) setData(undefined);
        setError(true);
      }
    } finally { if (!signal.aborted) setBusy(false); }
  }
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    void load();
    return () => { request.current?.abort(); el.close(); };
  }, []);
  const title = (ar ? event.titleAr : event.titleEn) || event.titleAr || event.titleEn;
  const venue = (ar ? event.location?.nameAr : event.location?.nameEn) || event.location?.nameAr || event.location?.nameEn;
  const button = 'rounded-xl px-3 py-2 font-bold text-sm bg-neutral-100 dark:bg-neutral-800 disabled:opacity-50';
  return <dialog ref={dialog} dir={ar ? 'rtl' : 'ltr'} aria-labelledby="views-title" onCancel={onClose}
    onClick={e => { if (e.target === dialog.current) onClose(); }}
    className="m-auto w-[94vw] max-w-xl rounded-3xl bg-white text-neutral-900 shadow-xl backdrop:bg-black/70 dark:bg-neutral-950 dark:text-white">
    <div className="flex max-h-[88dvh] flex-col text-start">
      <header className="flex items-center gap-3 border-b border-neutral-500/20 p-4">
        <Eye className="shrink-0 text-amber-600 dark:text-amber-400" />
        <div className="min-w-0 grow">
          <h2 id="views-title" className="font-black">{t('مشاهدات الإعلان', 'Ad views')}</h2>
          <p className="truncate text-sm">{title}</p>
          <p className="truncate text-xs text-neutral-500 dark:text-neutral-400">{venue && <>{venue} · </>}{event.adType === 'vip' ? 'VIP' : event.adType === 'free' ? t('مجاني','Free') : t('مميز','Featured')}</p>
        </div>
        <button type="button" onClick={onClose} className={button} aria-label={t('إغلاق','Close')}><X size={18}/></button>
      </header>
      <div className="space-y-4 overflow-y-auto p-4" aria-busy={busy}>
        {locked && <form className="space-y-3" onSubmit={e => {
          e.preventDefault();
          const code = String(new FormData(e.currentTarget).get('code') || '').trim();
          e.currentTarget.reset();
          if (code) void load(undefined, code);
        }}>
          <label className="block font-bold">{t('أدخل كود الإدارة لعرض المشاهدين','Enter the admin code to see viewers')}
            <input name="code" required type="password" autoComplete="off" className="mt-2 block w-full rounded-xl border border-neutral-500 bg-transparent p-3" />
          </label>
          <button className={button} disabled={busy}>{t('عرض التقرير','View report')}</button>
        </form>}
        {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{locked ? t('تعذّر فتح التقرير. راجع الكود وحاول مجددًا.','Could not unlock. Check the code and retry.') : t('تعذّر تحديث التقرير. حاول مرة أخرى.','Unable to refresh. Please retry.')}</p>}
        {busy && <p role="status" className="text-sm">{t('جارٍ التحميل…','Loading…')}</p>}
        {data && <>
          {data.preview && <p className="text-xs font-bold text-amber-800 dark:text-amber-300">{t('معاينة · المشاهدات الجديدة تجريبية ولا تغيّر عداد الرئيسية.','Preview · New views are isolated from production.')}</p>}
          <div className="rounded-2xl bg-amber-50 p-4 text-center text-amber-950 dark:bg-amber-400/10 dark:text-amber-100">
            <p className="text-sm font-bold">{t('إجمالي المشاهدات','Total views')}</p>
            <strong className="text-4xl tabular-nums">{data.total.toLocaleString('en')}</strong>
            <p className="mt-1 text-sm">{t('السجل السابق','Historical')} {data.history} · {t('المشاهدات الجديدة','New views')} {data.members + data.guests}</p>
          </div>
          <div className="grid grid-cols-2 gap-2 text-sm font-semibold">
            <div className="rounded-xl bg-neutral-100 p-3 dark:bg-neutral-900">{t('مشاهدات المسجّلين','Member views')}<strong className="block text-2xl">{data.members}</strong></div>
            <div className="rounded-xl bg-neutral-100 p-3 dark:bg-neutral-900">{t('مشاهدات الزوار','Guest views')}<strong className="block text-2xl">{data.guests}</strong></div>
          </div>
          <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">{t('التفاصيل تخص القياس الجديد فقط. تُحسب المشاهدة عند ظهور نصف الإعلان لمدة ثانيتين متصلتين، مرة في جلسة التبويب. الأوقات بتوقيت القاهرة.', 'Breakdown covers new views only. At least half the ad must be visible for two continuous seconds, once per tab session. Times are in Cairo.')}</p>
          <h3 className="font-black">{t('الحسابات المشاهِدة بدون تكرار','Distinct registered viewers')} · {data.unique}</h3>
          <ul className="divide-y divide-neutral-500/20">
            {data.items.map((row, index) => <li key={index} className="flex items-center gap-3 py-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-2">
                  <bdi className="font-bold [overflow-wrap:anywhere]">{row.name || t('اسم غير متاح','Name unavailable')}</bdi>
                  <bdi dir="ltr" className="text-xs text-neutral-500 dark:text-neutral-400">{row.reference}</bdi>
                  <button type="button" onClick={() => showPhoto(row)}
                    className="rounded-lg px-2 py-1 text-xs font-bold text-amber-800 underline underline-offset-2 hover:bg-amber-100 focus-visible:outline focus-visible:outline-2 dark:text-amber-300 dark:hover:bg-amber-400/15">
                    {t('إظهار الصورة','Show photo')}
                  </button>
                </div>
                <p className="mt-1 text-xs">{t('آخر مشاهدة','Last view')} · {date.format(row.last)}</p>
                <p className={row.installed ? 'text-xs text-emerald-700 dark:text-emerald-300' : 'text-xs text-neutral-500 dark:text-neutral-400'}>
                  {row.installed ? t('سبق رصد تثبيت','Installation recorded') : t('لم يُرصد تثبيت','No install recorded')}
                </p>
              </div>
              <span className="inline-flex items-center gap-1 rounded-xl bg-neutral-100 px-3 py-2 font-bold dark:bg-neutral-800" aria-label={t('عدد المشاهدات','View count')}><Eye size={15}/>{row.count}</span>
            </li>)}
          </ul>
          {!data.unique && <p className="text-sm">{t('لم تُسجّل مشاهدة من حساب بعد.','No member views yet.')}</p>}
          {data.next && <button type="button" className={button} disabled={busy} onClick={() => load(data.next!)}>{t('عرض المزيد','Show more')}</button>}
        </>}
      </div>
      <footer className="flex flex-wrap justify-between gap-2 border-t border-neutral-500/20 p-3">
        {!locked && <button className={button} disabled={busy} onClick={() => load()}><RefreshCw className="inline" size={15}/> {t('تحديث','Refresh')}</button>}
        {onShare && <button className={button} onClick={() => { onClose(); onShare(event); }}><Share2 className="inline" size={15}/> {t('مشاركة الإعلان','Share ad')}</button>}
      </footer>
    </div>
    <dialog ref={photoDialog} aria-label={t('صورة الحساب','Account photo')}
      onCancel={e => e.stopPropagation()}
      onClick={e => { e.stopPropagation(); if (e.target === photoDialog.current) photoDialog.current?.close(); }}
      className="m-auto w-[92vw] max-w-lg overflow-hidden rounded-2xl bg-white text-neutral-900 shadow-xl backdrop:bg-black/80 dark:bg-neutral-950 dark:text-white">
      <header className="flex items-center justify-between gap-2 border-b border-neutral-500/20 p-3">
        <div className="min-w-0">
          <p className="text-sm font-bold">{t('صورة الحساب','Account photo')}</p>
          <bdi className="block break-words text-sm">{photo?.name}</bdi>
        </div>
        <button type="button" onClick={() => photoDialog.current?.close()} className={button}
          aria-label={t('إغلاق الصورة','Close photo')}><X size={20}/></button>
      </header>
      <div className="p-3 text-center">
        {photo && !photo.src && <p role="status" className="p-4">{t('لا توجد صورة للحساب','No account photo')}</p>}
        {photo?.src && photos[photo.src] === 'loading' && <p role="status" className="p-4">{t('جارٍ تحميل الصورة…','Loading photo…')}</p>}
        {photo?.src && photos[photo.src] === 'failed' && <p role="alert" className="p-4">{t('تعذّر تحميل الصورة','Unable to load photo')}</p>}
        {Object.entries(photos).map(([src, status]) =>
          <img key={src} src={src} referrerPolicy="no-referrer" alt={t('صورة الحساب','Account photo')}
            onLoad={() => photoStatus(src, 'loaded')} onError={() => photoStatus(src, 'failed')}
            className={src === photo?.src && status === 'loaded' ? 'mx-auto max-h-[68dvh] w-full object-contain' : 'hidden'}/>
        )}
      </div>
    </dialog>
  </dialog>;
}
