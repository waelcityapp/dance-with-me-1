import { useEffect, useRef, useState } from 'react';

const adInputClass = "block h-12 w-full min-w-0 rounded-xl border border-neutral-300 bg-white px-3 text-base text-neutral-900 outline-none transition-colors focus:border-[#78101F] focus:ring-2 focus:ring-[#78101F]/15 dark:border-neutral-700 dark:bg-neutral-950 dark:text-white dark:focus:border-amber-400 dark:focus:ring-amber-400/20";
const adLabelClass = "block min-w-0 space-y-2 text-sm font-semibold leading-relaxed text-neutral-800 dark:text-neutral-200";

const displayDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) ? value.split('-').reverse().join('/') : '';

export function DayMonthYearField({ lang, value, onChange, required = false, label }: {
  lang: 'ar' | 'en'; value: string; onChange: (value: string) => void; required?: boolean; label: string;
}) {
  const [text, setText] = useState(() => displayDate(value));
  const lastValue = useRef(value);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (lastValue.current !== value) {
      lastValue.current = value;
      setText(displayDate(value));
      field.current?.setCustomValidity('');
    }
  }, [value]);
  const invalidMessage = lang === 'ar' ? 'اكتب تاريخ صحيح: يوم / شهر / سنة.' : 'Enter a valid date: day / month / year.';
  return (
    <label className={adLabelClass}>
      <span>{label}</span>
      <input ref={field} data-ad-date type="text" dir="ltr" inputMode="numeric" autoComplete="off"
        placeholder={lang === 'ar' ? 'يوم/شهر/سنة' : 'DD/MM/YYYY'} required={required} value={text}
        onChange={event => {
          const digits = event.target.value.replace(/[٠-٩]/g, n => String(n.charCodeAt(0) - 1632))
            .replace(/[۰-۹]/g, n => String(n.charCodeAt(0) - 1776)).replace(/[^0-9]/g, '').slice(0, 8);
          const next = [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean).join('/');
          setText(next);
          let iso = '';
          if (digits.length === 8) {
            const day = digits.slice(0, 2), month = digits.slice(2, 4), year = digits.slice(4);
            const candidate = year + '-' + month + '-' + day;
            const parsed = new Date(candidate + 'T00:00:00Z');
            if (Number(year) > 0 && Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === candidate) iso = candidate;
          }
          event.target.setCustomValidity(digits && !iso ? invalidMessage : '');
          lastValue.current = iso;
          onChange(iso);
        }}
        className={adInputClass + " tabular-nums text-center"} />
    </label>
  );
}

export function EventStartTimeField({ lang, value, onChange, adCreation = false }: {
  lang: 'ar' | 'en';
  value: string;
  onChange: (value: string) => void;
  adCreation?: boolean;
}) {
  return (
    <label className={adCreation ? adLabelClass : "block space-y-2 self-start text-xs font-semibold"}>
      <span>{adCreation ? (lang === 'ar' ? 'الوقت (اختياري)' : 'Time (optional)') : (lang === 'ar' ? 'وقت البداية بتوقيت القاهرة (اختياري)' : 'Start time in Cairo (optional)')}</span>
      <input
        type="time"
        dir="ltr"
        value={value}
        onChange={event => onChange(event.target.value)}
        className={adCreation ? adInputClass + " tabular-nums" : "w-full rounded-xl border border-neutral-300 bg-neutral-50 px-4 py-3 text-sm text-neutral-900 dark:border-neutral-800 dark:bg-neutral-950 dark:text-white"}
      />
    </label>
  );
}

export function EventEndFields({ lang, date, time, onDateChange, onTimeChange, required = false, dayMonthYear = false }: {
  lang: 'ar' | 'en'; date: string; time: string; required?: boolean; dayMonthYear?: boolean;
  onDateChange: (value: string) => void; onTimeChange: (value: string) => void;
}) {
  const input = 'w-full rounded-xl border border-neutral-300 bg-neutral-50 px-4 py-3 text-sm text-neutral-900 dark:border-neutral-800 dark:bg-neutral-950 dark:text-white';
  return <div className={dayMonthYear ? "grid grid-cols-1 gap-4 sm:grid-cols-2 sm:col-span-2" : "grid gap-3 sm:grid-cols-2"}>
    {dayMonthYear ? <DayMonthYearField lang={lang} value={date} onChange={onDateChange} required={required}
      label={dayMonthYear
        ? (required ? (lang === 'ar' ? 'التاريخ (مطلوب)' : 'Date (required)') : (lang === 'ar' ? 'التاريخ (اختياري)' : 'Date (optional)'))
        : (required ? (lang === 'ar' ? 'تاريخ النهاية (مطلوب)' : 'End date (required)')
          : (lang === 'ar' ? 'تاريخ النهاية (لو مختلف عن البداية)' : 'End date (if different from the start date)'))} /> : (
    <label className="block space-y-2 text-xs font-semibold">
      <span>{dayMonthYear
        ? (required ? (lang === 'ar' ? 'التاريخ (مطلوب)' : 'Date (required)') : (lang === 'ar' ? 'التاريخ (اختياري)' : 'Date (optional)'))
        : (required ? (lang === 'ar' ? 'تاريخ الانتهاء (إلزامي)' : 'End date (required)')
          : (lang === 'ar' ? 'تاريخ النهاية (إذا اختلف عن يوم البداية)' : 'End date (if different from the start date)'))}</span>
      <input type="date" dir="ltr" required={required} value={date} onChange={event => onDateChange(event.target.value)} className={input} />
    </label>
    )}
    <label className={dayMonthYear ? adLabelClass : "block space-y-2 text-xs font-semibold"}>
      <span>{dayMonthYear ? (lang === 'ar' ? 'الوقت (اختياري)' : 'Time (optional)') : (lang === 'ar' ? 'وقت النهاية بتوقيت القاهرة (اختياري)' : 'End time in Cairo (optional)')}</span>
      <input type="time" dir="ltr" value={time} onChange={event => onTimeChange(event.target.value)} className={dayMonthYear ? adInputClass + " tabular-nums" : input} />
    </label>
  </div>;
}
