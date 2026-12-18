import type { EventBooking } from '../types';
import { specialCode } from '../../shared/bookingSpecialCode.js';

export function BookingSpecialCode({ booking, lang, personal = false }: {
  booking: Pick<EventBooking, 'status' | 'specialCode'>;
  lang: string;
  personal?: boolean;
}) {
  const code = booking.status === 'approved' && specialCode(booking.specialCode);
  if (!code) return null;
  if (personal) return (
    <div lang={lang} dir={lang === 'ar' ? 'rtl' : 'ltr'}
      className="mx-3 my-3 flex min-w-0 flex-col items-center gap-1 rounded-2xl border border-amber-400 bg-amber-50 px-3 py-3 text-center text-amber-950 dark:border-amber-400/60 dark:bg-amber-950 dark:text-amber-100">
      <span className="text-lg font-extrabold leading-snug sm:text-xl">
        {lang === 'ar' ? 'رقم الكود الخاص بك' : 'Your Private Code No.'}
      </span>
      <bdi dir="ltr" className="max-w-full select-all break-all font-mono text-4xl font-black tracking-wider text-[#791524] dark:text-amber-300 sm:text-5xl">{code}</bdi>
    </div>
  );
  return (
    <div dir={lang === 'ar' ? 'rtl' : 'ltr'} className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl border border-amber-400/50 bg-amber-50 px-3 py-2 text-amber-950 dark:bg-amber-950 dark:text-amber-100">
      <span className="text-xs font-bold">{lang === 'ar' ? 'رقم الكود الخاص' : 'Special code number'}</span>
      <bdi dir="ltr" className="min-w-0 select-all break-all font-mono text-lg font-black tracking-wide">{code}</bdi>
    </div>
  );
}
