import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, RefreshCw, Smartphone, Users } from 'lucide-react';
import { auth } from '../../lib/firebase';
import type { UserProfile } from '../../types';

type Entry = {id:string; installedAt:number|null; firstSeenAt?:number|null};
type Page = {preview:boolean; total:number; installs:number; items:Entry[]; next:string|null};
type Props = {lang:string; users:UserProfile[]; legacy?:number; adminId:string};

export function InstallReport({lang, users, legacy, adminId}: Props) {
  const ar = lang === 'ar';
  const t = (a:string, b:string) => ar ? a : b;
  const [data, setData] = useState<Page>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const names = useMemo(() => new Map(users.map(u => [u.id, u.name])), [users]);
  const date = new Intl.DateTimeFormat(ar ? 'ar-EG-u-nu-latn' : 'en-GB', {timeZone:'Africa/Cairo', dateStyle:'long'});
  async function load(after?:string) {
    const account = auth.currentUser;
    if (busy || !account || account.uid !== adminId) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setFailed(false);
    try {
      const token = await account.getIdToken();
      if (controller.signal.aborted || auth.currentUser?.uid !== adminId) return;
      const response = await fetch('/api/installations' + (after ? '?after=' + encodeURIComponent(after) : ''), {
        headers:{Authorization:'Bearer ' + token}, cache:'no-store', signal:controller.signal,
      });
      if (!response.ok) throw Error();
      const page: Page = await response.json();
      if (controller.signal.aborted || auth.currentUser?.uid !== adminId) return;
      setData(prev => after && prev ? {...prev, items:[...prev.items,...page.items], next:page.next} : page);
    } catch { if (!controller.signal.aborted) setFailed(true); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }
  const baseline = typeof legacy === 'number' && Number.isSafeInteger(legacy) && legacy >= 0 ? legacy : null;
  const cumulative = baseline !== null && data && Number.isSafeInteger(data.installs) ? baseline + data.installs : null;
  const button = 'inline-flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-bold bg-amber-400 text-neutral-950 hover:bg-amber-300 disabled:opacity-60 cursor-pointer';
  return <section dir={ar?'rtl':'ltr'} aria-busy={busy} className="@container rounded-2xl border border-neutral-200 bg-white text-neutral-900 shadow-sm dark:bg-neutral-900 dark:border-neutral-700 dark:text-white text-start">
    <header className="flex flex-wrap items-center justify-between gap-2 p-4">
      <h3 className="flex items-center gap-2 font-bold text-base @[400px]:text-lg">
        <Smartphone size={20} className="text-amber-600 dark:text-amber-400" aria-hidden="true"/>
        {t('تثبيتات التطبيق','App installations')}
      </h3>
      <button type="button" className={button} disabled={busy} onClick={() => load()}>
        <RefreshCw size={15} aria-hidden="true" className={busy?'animate-spin':''}/>
        {busy ? t('تحميل…','Loading…') : data ? t('تحديث','Refresh') : t('عرض الحسابات','Show accounts')}
      </button>
    </header>
    <div className="mx-4 rounded-xl bg-amber-50 dark:bg-amber-400/10 border border-amber-200 dark:border-amber-500/30 p-4 flex flex-wrap items-center justify-between gap-3">
      <div>
        <p className="text-sm font-semibold">{t('إجمالي التثبيتات المسجّلة','Total recorded installs')}</p>
        <strong className="block text-4xl font-black tabular-nums mt-1">{cumulative ?? '—'}</strong>
      </div>
      <div className="grid grid-cols-2 gap-4 text-sm">
        <div className="border-e pe-4 border-amber-500/40">{t('السجل السابق','Legacy events')}
          <span className="block text-xl font-bold tabular-nums">{baseline ?? '—'}</span></div>
        <div>{t('تثبيتات جديدة','New installs')}
          <span className="block text-xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums" dir="ltr" style={{textAlign:ar?'right':'left'}}>{data ? '+' + data.installs : '—'}</span></div>
      </div>
    </div>
    <div className="px-4 py-3 text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
      {data?.preview && <p className="font-bold mb-1">{t('معاينة فقط • التثبيتات الجديدة هنا تجريبية ولا تغيّر عداد الموقع الرئيسي.','Preview only • New installs here do not change production totals.')}</p>}
      {t('السجل السابق قد يتضمن تكرارًا. فتح تطبيق مثبّت من قبل لا يزيد الإجمالي.','Legacy events may repeat. Opening an existing installation does not increase the total.')}
    </div>
    {failed && <p role="alert" className="px-4 pb-3 text-sm">{t('تعذّر جلب الحسابات. حاول مرة أخرى.','Could not fetch accounts. Try again.')}</p>}
    {data && <div className="border-t border-neutral-200 dark:border-neutral-700">
      <h4 className="flex items-center gap-2 px-4 pt-4 pb-1 font-bold text-sm">
        <Users size={17} aria-hidden="true"/>{t('الحسابات المعروفة','Known accounts')}
        <span className="rounded-full bg-neutral-100 px-2 dark:bg-neutral-800 tabular-nums">{data.total}</span>
      </h4>
      {!data.items.length && <p className="p-4 text-sm">{t('لم تُسجّل حسابات بعد.','No accounts recorded yet.')}</p>}
      <ul className="mx-4 divide-y divide-neutral-200 dark:divide-neutral-700">
        {data.items.map(row => {
          const timestamp = row.installedAt ?? row.firstSeenAt;
          const name = names.get(row.id)?.trim() || t('الاسم غير متاح','Name unavailable');
          return <li key={row.id} className="flex items-center gap-3 py-4">
            <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-full bg-amber-100 text-amber-900 dark:bg-amber-500/15 dark:text-amber-300 text-lg font-bold">
              {Array.from(name)[0].toUpperCase()}
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-2 @[440px]:flex-row @[440px]:items-center @[440px]:justify-between @[440px]:gap-5">
              <span className="min-w-0 text-base font-bold [overflow-wrap:anywhere]"><bdi>{name}</bdi></span>
              <div className="flex shrink-0 items-center gap-2 text-sm">
                <CalendarDays size={17} aria-hidden="true" className="text-neutral-500 dark:text-neutral-400"/>
                <div>
                  <div className="text-xs text-neutral-600 dark:text-neutral-400">{row.installedAt != null ? t('تاريخ التثبيت','Installation date') : t('أول رصد للتطبيق المثبّت','First detected use')}</div>
                  <span className="font-semibold">{timestamp == null ? t('غير معروف','Unknown') : date.format(timestamp)}</span>
                </div>
              </div>
            </div>
          </li>;
        })}
      </ul>
      {data.next && <button type="button" className={button+' mx-4 mb-4'} disabled={busy} onClick={() => load(data.next!)}>{t('عرض المزيد','Show more')}</button>}
    </div>}
  </section>;
}
