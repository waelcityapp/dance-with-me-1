export function EventStartTimeField({ lang, value, onChange }: {
  lang: 'ar' | 'en';
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="block space-y-2 self-start text-xs font-semibold">
      <span>{lang === 'ar' ? 'وقت البداية بتوقيت القاهرة (اختياري)' : 'Start time in Cairo (optional)'}</span>
      <input
        type="time"
        dir="ltr"
        value={value}
        onChange={event => onChange(event.target.value)}
        className="w-full rounded-xl border border-neutral-300 bg-neutral-50 px-4 py-3 text-sm text-neutral-900 dark:border-neutral-800 dark:bg-neutral-950 dark:text-white"
      />
    </label>
  );
}

export function EventEndFields({ lang, date, time, onDateChange, onTimeChange, required = false }: {
  lang: 'ar' | 'en'; date: string; time: string; required?: boolean;
  onDateChange: (value: string) => void; onTimeChange: (value: string) => void;
}) {
  const input = 'w-full rounded-xl border border-neutral-300 bg-neutral-50 px-4 py-3 text-sm text-neutral-900 dark:border-neutral-800 dark:bg-neutral-950 dark:text-white';
  return <div className="grid gap-3 sm:grid-cols-2">
    <label className="block space-y-2 text-xs font-semibold">
      <span>{required ? (lang === 'ar' ? 'تاريخ الانتهاء (إلزامي)' : 'End date (required)')
        : (lang === 'ar' ? 'تاريخ النهاية (إذا اختلف عن يوم البداية)' : 'End date (if different from the start date)')}</span>
      <input type="date" dir="ltr" required={required} value={date} onChange={event => onDateChange(event.target.value)} className={input} />
    </label>
    <label className="block space-y-2 text-xs font-semibold">
      <span>{lang === 'ar' ? 'وقت النهاية بتوقيت القاهرة (اختياري)' : 'End time in Cairo (optional)'}</span>
      <input type="time" dir="ltr" value={time} onChange={event => onTimeChange(event.target.value)} className={input} />
    </label>
  </div>;
}
