import type { DanceEvent } from '../types';
import { ticketOffer } from '../../shared/approvalBooking.js';

export type OfferInput = { amount: string; discount?: string };
export function offerFromEvent(event?: DanceEvent | null): OfferInput {
  return { amount: String(event?.bookingOriginalPrice || (event?.adminBookingPrice ?? '')),
    discount: event?.bookingOriginalPrice ? String(event.adminBookingPrice) : '' };
}

export function OfferFields({ value, change, lang, optional = false }: {
  value: OfferInput; change: (next: OfferInput) => void; lang: string; optional?: boolean
}) {
  const ar = lang === 'ar';
  const result = ticketOffer(value.amount, value.discount, optional);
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
    {optional && <p className="text-xs">{ar ? 'صفر للحجز بالاسم. ترك الخانتين فارغتين يستخدم سعر الإعلان.' : 'Zero for name only. Leave both blank to use the ad price.'}</p>}
    {!result ? <p role="alert" className="text-xs font-bold text-rose-600 dark:text-rose-400">{ar ? 'أدخل سعرًا أصليًا موجبًا، وسعرًا بعد الخصم أقل منه وأكبر من صفر. استخدم منزلتين عشريتين كحد أقصى.' : 'Enter a positive original price and a lower positive sale price, with up to two decimal places.'}</p>
      : !!result.adminBookingPrice && <p className="font-bold">{ar ? 'الحجز للفرد' : 'Per ticket'} · <OfferPrice event={result} lang={lang} /></p>}
  </div>;
}

export function OfferPrice({ event, lang, note = false }: {
  event: Pick<DanceEvent, 'adminBookingPrice' | 'bookingOriginalPrice' | 'bookingSubtextAr' | 'bookingSubtextEn'>; lang: string; note?: boolean
}) {
  const ar = lang === 'ar';
  const currency = ar ? 'ج.م' : 'EGP';
  const text = ar ? event.bookingSubtextAr || event.bookingSubtextEn : event.bookingSubtextEn || event.bookingSubtextAr;
  return <span className="inline-flex flex-wrap items-baseline justify-center gap-x-2 gap-y-1">
    {!!event.bookingOriginalPrice && <del className="text-xs font-medium opacity-75 decoration-2">{event.bookingOriginalPrice} {currency}</del>}
    {!!event.adminBookingPrice && <strong>{event.adminBookingPrice} {currency}</strong>}
    {note && text?.trim() && <span className="basis-full whitespace-normal break-words text-center text-xs font-medium">{text}</span>}
  </span>;
}
