import { useEffect, useRef, useState } from 'react';
import { adminReportRequest } from '../../lib/adReporting';

type Report = {
  unique: number; accounts: number; guests: number; presses: number; next?: string;
  rows: { name: string; reference: string; last: number; count: number }[];
};

export function BookingClicks({ eventId, ar }: { eventId: string; ar: boolean }) {
  const badge = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef<AbortController | null>(null);
  const [unique, setUnique] = useState<number>();
  const [report, setReport] = useState<Report>();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const title = ar ? 'ضغطات زر الحجز' : 'Booking clicks';

  async function load(details: boolean, cursor?: string) {
    pending.current?.abort();
    const controller = pending.current = new AbortController();
    setFailed(false);
    setBusy(true);
    try {
      const data = await adminReportRequest<Report>({ eventId, action: 'booking_clicks', details, cursor }, controller.signal);
      if (controller.signal.aborted) return;
      setUnique(data.unique);
      if (details) setReport(old => cursor && old ? { ...data, rows: [...old.rows, ...data.rows] } : data);
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  useEffect(() => {
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      if (!pending.current) void load(false);
    });
    observer.observe(badge.current!);
    return () => { observer.disconnect(); pending.current?.abort(); pending.current = null; };
  }, [eventId]);

  return <>
    <button type="button" ref={badge} title={title} aria-label={title + ' ' + (unique ?? '')}
      className="shrink-0 rounded-xl h-11 px-2 text-xs font-bold bg-amber-100 text-amber-950 dark:bg-amber-950 dark:text-amber-100"
      onClick={e => { e.stopPropagation(); dialog.current?.showModal(); void load(true); }}>
      {ar ? 'أفراد' : 'Unique'} {unique ?? (failed ? '!' : '…')}
    </button>
    <dialog ref={dialog} dir={ar ? 'rtl' : 'ltr'} aria-label={title}
      onClick={e => e.stopPropagation()} onClose={() => { pending.current?.abort(); setReport(undefined); setBusy(false); }}
      className="m-auto max-h-[85dvh] w-[92vw] max-w-md overflow-y-auto rounded-2xl p-4 bg-white text-neutral-900 dark:bg-neutral-900 dark:text-neutral-100 backdrop:bg-black/60 text-start text-sm">
      <div className="flex items-center justify-between gap-2">
        <strong>{title}</strong>
        <button type="button" className="p-2 underline" disabled={busy} onClick={() => load(true)}>{ar ? 'تحديث' : 'Refresh'}</button>
        <button type="button" className="p-2" onClick={() => dialog.current?.close()}>{ar ? 'إغلاق' : 'Close'}</button>
      </div>
      <p className="my-2 text-xs opacity-80">{ar
        ? 'من بدء التتبع الجديد فقط. كل حساب مرة، والزوار تقديريًا حسب المتصفح. الضغط لا يعني تأكيد الحجز.'
        : 'Since tracking began. Each account counts once, guests are estimated by browser. Clicks do not confirm bookings.'}</p>
      {report && <>
        <p className="rounded-lg bg-amber-500/15 p-3 font-bold">{ar ? 'إجمالي الضغطات' : 'Total clicks'} {report.presses}<br/>
          {ar ? 'حسابات' : 'Accounts'} {report.accounts} · {ar ? 'متصفحات زوار' : 'Guest browsers'} {report.guests}</p>
        {report.rows.map((row, i) => <div key={i} className="border-b border-neutral-500/30 py-3 break-words">
          <bdi>{row.name || (ar ? 'حساب بدون اسم' : 'Unnamed account')}</bdi> <bdi>{row.reference}</bdi>
          <div className="text-xs mt-1">{ar ? 'الضغطات' : 'Clicks'} {row.count} · {ar ? 'آخر ضغطة بتوقيت القاهرة' : 'Last click (Cairo)'} {new Date(row.last).toLocaleString(ar ? 'ar-EG' : 'en-GB', { timeZone: 'Africa/Cairo' })}</div>
        </div>)}
        {report.next && <button type="button" className="p-3 underline" disabled={busy} onClick={() => load(true, report.next)}>{ar ? 'عرض المزيد' : 'Load more'}</button>}
      </>}
      {busy && <p>{ar ? 'جارٍ التحميل…' : 'Loading…'}</p>}
      {failed && <p role="alert">{ar ? 'تعذّر التحميل، اضغط تحديث.' : 'Could not load. Tap Refresh.'}</p>}
    </dialog>
  </>;
}
