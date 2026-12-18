import type { EventBooking } from '../types';
import { specialCode } from '../../shared/bookingSpecialCode.js';

export function BookingSpecialCode({ booking, lang }: {
  booking: Pick<EventBooking, 'status' | 'specialCode'>;
  lang: string;
}) {
  const code = booking.status === 'approved' && specialCode(booking.specialCode);
  if (!code) return null;
  return (
    <div dir={lang === 'ar' ? 'rtl' : 'ltr'} className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl border border-amber-400/50 bg-amber-50 px-3 py-2 text-amber-950 dark:bg-amber-950 dark:text-amber-100">
      <span className="text-xs font-bold">{lang === 'ar' ? 'رقم الكود الخاص' : 'Special code number'}</span>
      <bdi dir="ltr" className="min-w-0 select-all break-all font-mono text-lg font-black tracking-wide">{code}</bdi>
    </div>
  );
}
