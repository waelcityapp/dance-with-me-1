import { useApp } from '../../context/AppContext';
import React, { useState } from 'react';
import { campaignTime, requestCampaign, type Campaign } from '../../lib/broadcasts';

export function BroadcastHistory({ ar }: { ar: boolean }) {
  const { user } = useApp();
  return user?.isAdmin === true ? <History key={user.id} ar={ar} /> : null;
}

function History({ ar }: { ar: boolean }) {
  const [items, setItems] = useState<Campaign[]>();
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(false);
  const [failed, setFailed] = useState(false);
  async function read(before?: number) {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      const page = await requestCampaign<{items: Campaign[]}>({action:'history', before});
      setItems(previous => before ? [...(previous || []), ...page.items] : page.items);
      setMore(page.items.length === 25);
    } catch { setFailed(true); }
    finally { setBusy(false); }
  }
  const btn = 'rounded-xl border border-amber-500/50 py-2 px-4 font-bold text-sm disabled:opacity-60';
  return <section className="space-y-3 rounded-2xl bg-neutral-900 p-4 text-white" aria-busy={busy}>
    <div className="flex items-center justify-between gap-2">
      <h3 className="font-bold">{ar ? 'سجل الإشعارات المرسلة' : 'Broadcast history'}</h3>
      <button className={btn} disabled={busy} onClick={() => read()}>{busy ? '…' : items ? (ar ? 'تحديث' : 'Refresh') : (ar ? 'عرض السجل' : 'View history')}</button>
    </div>
    {failed && <p role="alert">{ar ? 'تعذّر تحميل السجل. حاول مرة أخرى.' : 'Unable to load history. Try again.'}</p>}
    {items && <p className="text-sm text-neutral-300">{ar ? 'يشمل الإرسال اليدوي منذ تفعيل السجل. التوقيت بتوقيت القاهرة.' : 'Manual broadcasts since logging began. Times are in Cairo time.'}</p>}
    {items?.length === 0 && <p>{ar ? 'لا توجد عمليات بعد.' : 'No broadcasts yet.'}</p>}
    {items?.map(item => {
      const r = item.result;
      return <article key={item.id} className="space-y-2 border-t border-white/15 pt-3 text-sm [overflow-wrap:anywhere]">
        <div className="flex flex-wrap gap-2 justify-between text-neutral-300">
          <span>{item.eventId ? (ar ? 'إعلان ' : 'Ad ') + (item.eventRef || item.eventId) : (ar ? 'تنبيه عام' : 'General alert')}</span>
          <time>{campaignTime(item.created, ar)}</time>
        </div>
        <strong className="block" dir="auto">{ar ? item.titleAr || item.titleEn : item.titleEn || item.titleAr}</strong>
        {r ? <p className={r.failCount || !r.totalSubscribers ? 'text-amber-300' : 'text-emerald-300'}>
          {ar ? 'المستهدف' : 'Targeted'} {r.totalSubscribers} · {ar ? 'قبلته الخدمة' : 'Accepted'} {r.sentCount} · {ar ? 'فشل' : 'Failed'} {r.failCount}
        </p> : <p>{!item.mobile ? (ar ? 'دون إرسال للأجهزة' : 'No device push') :
          item.state === 'sending' && Date.now() - item.created < 900000
            ? (ar ? 'جارٍ المعالجة' : 'Processing') : (ar ? 'النتيجة غير مؤكدة' : 'Unconfirmed')}</p>}
        <small className="text-neutral-400">{item.preview && (ar ? 'معاينة · ' : 'Preview · ')}{item.id}</small>
      </article>;
    })}
    {more && <button className={btn} disabled={busy} onClick={() => read(items?.at(-1)?.created)}>{ar ? 'عرض المزيد' : 'Show more'}</button>}
  </section>;
}
