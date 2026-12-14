import { useEffect, useState } from 'react';
import { offerExpired } from '../../shared/offerExpiry.js';
import type { DanceEvent } from '../types';
import { ticketOffer } from '../../shared/approvalBooking.js';

export type OfferInput = { amount: string; discount?: string; offerDate?: string; offerTime?: string };
export function offerFromEvent(event?: DanceEvent | null): OfferInput {
  return { offerDate: event?.offerDate, offerTime: event?.offerTime, amount: String(event?.bookingOriginalPrice || (event?.adminBookingPrice ?? '')),
    discount: event?.bookingOriginalPrice ? String(event.adminBookingPrice) : '' };
}

export function OfferFields({ value, change, lang, optional = false }: {
  value: OfferInput; change: (next: OfferInput) => void; lang: string; optional?: boolean
}) {
  const ar = lang === 'ar';
  const result = ticketOffer(value.amount, value.discount, optional, value);
  return <div className="space-y-2 pt-2 text-sm">
    <div className="grid gap-2 sm:grid-cols-2">
      {(['amount', 'discount'] as const).map(key => <label key={key}>
        {key === 'amount' ? (ar ? 'السعر الأصلي للفرد (ج.م)' : 'Original price per person (EGP)')
          : (ar ? 'السعر بعد الخصم (اختياري)' : 'Discounted price (optional)')}
        <input inputMode="decimal" dir="ltr" value={value[key] ?? ''} placeholder={key === 'amount' ? '500' : '400'}
          onChange={e => change({ ...value, [key]: e.currentTarget.value })}
          className="mt-1 block w-full rounded-lg border bg-white p-2 text-slate-900" />
      </label>)}
    </div>
    {value.discount?.trim() && <div className="grid gap-2 sm:grid-cols-2">
      <label>{ar ? 'تاريخ انتهاء الخصم (اختياري)' : 'Offer end date (optional)'}
        <input type="date" className="mt-1 block w-full rounded-lg border bg-white p-2 text-slate-900" value={value.offerDate || ''}
          onChange={e => change({ ...value, offerDate: e.target.value, offerTime: e.target.value ? value.offerTime : '' })} />
      </label>
      <label>{ar ? 'الساعة بتوقيت القاهرة (اختياري)' : 'Cairo time (optional)'}
        <input type="time" className="mt-1 block w-full rounded-lg border bg-white p-2 text-slate-900 disabled:opacity-50" disabled={!value.offerDate}
          value={value.offerTime || ''} onChange={e => change({ ...value, offerTime: e.target.value })} />
      </label>
      <p className="text-xs sm:col-span-2">{ar ? 'بدون ساعة ينتهي الخصم بنهاية اليوم. بدون تاريخ يستمر حتى إلغائه أو انتهاء الإعلان.' : 'Leave time blank for end of day, or date blank for no automatic expiry.'}</p>
      {offerExpired(result) && <p className="text-amber-600">{ar ? 'انتهى الموعد، سيُطبق السعر الأصلي.' : 'Deadline passed. Original price applies.'}</p>}
    </div>}
    {optional && <p className="text-xs">{ar ? 'صفر للحجز بالاسم. ترك الخانتين فارغتين يستخدم سعر الإعلان.' : 'Zero for name only. Leave both blank to use the ad price.'}</p>}
    {!result ? <p role="alert" className="text-xs font-bold text-rose-600 dark:text-rose-400">{ar ? 'أدخل سعرًا أصليًا موجبًا، وسعرًا بعد الخصم أقل منه وأكبر من صفر. استخدم منزلتين عشريتين كحد أقصى.' : 'Enter a positive original price and a lower positive sale price, with up to two decimal places.'}</p>
      : !!result.adminBookingPrice && <p className="font-bold">{ar ? 'الحجز للفرد' : 'Per ticket'} · <OfferPrice event={result} lang={lang} /></p>}
  </div>;
}

// Wake only at the deadline, or when a suspended tab becomes visible.
export function useOfferExpired(event?: Pick<DanceEvent, 'bookingOriginalPrice' | 'offerEndsAt'> | null) {
  const deadline = event?.bookingOriginalPrice && event.offerEndsAt;
  const [, refresh] = useState(0);
  useEffect(() => {
    if (!deadline) return;
    let timer: number;
    const check = () => {
      window.clearTimeout(timer);
      const delay = deadline - Date.now();
      if (delay <= 0) refresh(n => n + 1);
      else timer = window.setTimeout(check, Math.min(delay, 2147483647));
    };
    check();
    document.addEventListener('visibilitychange', check);
    return () => { window.clearTimeout(timer); document.removeEventListener('visibilitychange', check); };
  }, [deadline]);
  return offerExpired(event);
}

export function OfferPrice({ event, lang, note = false }: {
  event: Pick<DanceEvent, 'adminBookingPrice' | 'bookingOriginalPrice' | 'offerEndsAt' | 'offerDate' | 'offerTime' | 'bookingSubtextAr' | 'bookingSubtextEn'>; lang: string; note?: boolean
}) {
  const ar = lang === 'ar';
  const expired = useOfferExpired(event);
  const currency = ar ? 'ج.م' : 'EGP';
  if (expired) return <strong>{event.bookingOriginalPrice} {currency}</strong>;
  const text = ar ? event.bookingSubtextAr || event.bookingSubtextEn : event.bookingSubtextEn || event.bookingSubtextAr;
  return <span className="inline-flex flex-wrap items-baseline justify-center gap-x-2 gap-y-1">
    {!!event.bookingOriginalPrice && <del className="text-xs font-medium opacity-75 decoration-2">{event.bookingOriginalPrice} {currency}</del>}
    {!!event.adminBookingPrice && <strong>{event.adminBookingPrice} {currency}</strong>}
    {event.offerDate && !!event.bookingOriginalPrice && <span className="basis-full text-center text-xs font-medium">
      {ar ? 'الخصم حتى ' : 'Offer until '}{!event.offerTime && (ar ? 'نهاية يوم ' : 'end of ')}
      <bdi>{event.offerDate.split('-').reverse().join('/')}</bdi> <bdi>{event.offerTime}</bdi> {ar ? 'بتوقيت القاهرة' : 'Cairo time'}
    </span>}
    {note && text?.trim() && <span className="basis-full whitespace-normal break-words text-center text-xs font-medium">{text}</span>}
  </span>;
}
