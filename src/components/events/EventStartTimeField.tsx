const adInputClass = "block h-12 w-full min-w-0 rounded-xl border border-neutral-300 bg-white px-3 text-base text-neutral-900 outline-none transition-colors focus:border-[#78101F] focus:ring-2 focus:ring-[#78101F]/15 dark:border-neutral-700 dark:bg-neutral-950 dark:text-white dark:focus:border-amber-400 dark:focus:ring-amber-400/20";
const adLabelClass = "block min-w-0 space-y-2 text-sm font-semibold leading-relaxed text-neutral-800 dark:text-neutral-200";

export function EventStartTimeField({ lang, value, onChange, adCreation = false }: {
  lang: 'ar' | 'en'; value: string; onChange: (value: string) => void; adCreation?: boolean;
}) {
  const input = adCreation ? adInputClass + " tabular-nums" : "w-full rounded-xl border border-neutral-300 bg-neutral-50 px-4 py-3 text-sm text-neutral-900 dark:border-neutral-800 dark:bg-neutral-950 dark:text-white";
  return (
    <label className={adCreation ? adLabelClass : "block space-y-2 self-start text-xs font-semibold"}>
      <span>{adCreation ? (lang === 'ar' ? 'الوقت (اختياري)' : 'Time (optional)') : (lang === 'ar' ? 'وقت البداية بتوقيت القاهرة (اختياري)' : 'Start time in Cairo (optional)')}</span>
      <input type="time" dir="ltr" value={value} onChange={event => onChange(event.target.value)} className={input} />
    </label>
  );
}

export function EventEndFields({ lang, date, time, onDateChange, onTimeChange, required = false, adCreation = false }: {
  lang: 'ar' | 'en'; date: string; time: string; required?: boolean; adCreation?: boolean;
  onDateChange: (value: string) => void; onTimeChange: (value: string) => void;
}) {
  const input = adCreation ? adInputClass + " tabular-nums" : "w-full rounded-xl border border-neutral-300 bg-neutral-50 px-4 py-3 text-sm text-neutral-900 dark:border-neutral-800 dark:bg-neutral-950 dark:text-white";
  return (
    <div className={adCreation ? "grid grid-cols-1 gap-3 sm:grid-cols-2" : "grid gap-3 sm:grid-cols-2"}>
      <label className={adCreation ? adLabelClass : "block space-y-2 text-xs font-semibold"}>
        <span>{adCreation
          ? (required ? (lang === 'ar' ? 'التاريخ (مطلوب)' : 'Date (required)') : (lang === 'ar' ? 'التاريخ (اختياري)' : 'Date (optional)'))
          : (required ? (lang === 'ar' ? 'تاريخ الانتهاء (إلزامي)' : 'End date (required)')
            : (lang === 'ar' ? 'تاريخ النهاية (إذا اختلف عن يوم البداية)' : 'End date (if different from the start date)'))}</span>
        <input type="date" dir="ltr" required={required} value={date} onChange={event => onDateChange(event.target.value)} className={input} />
      </label>
      <label className={adCreation ? adLabelClass : "block space-y-2 text-xs font-semibold"}>
        <span>{adCreation ? (lang === 'ar' ? 'الوقت (اختياري)' : 'Time (optional)') : (lang === 'ar' ? 'وقت النهاية بتوقيت القاهرة (اختياري)' : 'End time in Cairo (optional)')}</span>
        <input type="time" dir="ltr" value={time} onChange={event => onTimeChange(event.target.value)} className={input} />
      </label>
    </div>
  );
}
