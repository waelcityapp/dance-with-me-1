import { useEffect, useMemo, useRef, useState } from 'react';
import { auth } from '../../lib/firebase';
import type { UserProfile } from '../../types';

type Entry = {id:string; installedAt:number|null};
type Page = {preview:boolean; total:number; items:Entry[]; next:string|null};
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
  const date = new Intl.DateTimeFormat(ar ? 'ar-EG' : 'en-GB', {timeZone:'Africa/Cairo', dateStyle:'long'});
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
  const button = 'rounded-xl px-4 py-2 text-sm font-bold bg-amber-400 text-neutral-950 disabled:opacity-60';
  return <section dir={ar?'rtl':'ltr'} aria-busy={busy} className="rounded-2xl border border-amber-500/40 p-4 space-y-3 bg-white text-neutral-900 dark:bg-neutral-900 dark:text-white text-start">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-lg font-bold">{t('تثبيتات التطبيق','App installations')}</h3>
      <button type="button" className={button} disabled={busy} onClick={() => load()}>
        {busy ? t('جارٍ التحميل…','Loading…') : data ? t('تحديث','Refresh') : t('عرض الحسابات','Show accounts')}
      </button>
    </div>
    <div className="grid grid-cols-2 gap-2 text-sm">
      <div className="rounded-xl bg-neutral-100 dark:bg-neutral-800 p-3">{t('العداد القديم','Legacy events')}
        <strong className="block mt-1 text-2xl">{Number.isSafeInteger(legacy) ? legacy : '—'}</strong></div>
      <div className="rounded-xl bg-neutral-100 dark:bg-neutral-800 p-3">{t('حسابات استخدمت التطبيق المثبّت أو ثبّتته','Accounts using or installing the app')}
        <strong className="block mt-1 text-2xl">{data?.total ?? '—'}</strong></div>
    </div>
    <p className="text-xs opacity-80">{t('العداد القديم يسجّل أحداثًا قد تتكرر، لذلك لا نضيفه لعدد الحسابات.','Legacy events may repeat and are excluded from the account count.')}</p>
    {failed && <p role="alert">{t('تعذّر جلب الحسابات. حاول مرة أخرى.','Could not fetch accounts. Try again.')}</p>}
    {data?.preview && <p className="text-sm font-bold">{t('العداد القديم من الموقع الرئيسي. قائمة الحسابات للمعاينة فقط.','Legacy events are from production. Accounts are preview only.')}</p>}
    {data && <table className="w-full table-fixed text-sm">
      <thead><tr><th className="py-2 text-start">{t('الاسم','Name')}</th><th className="text-start">{t('تاريخ التثبيت','Installation date')}</th></tr></thead>
      <tbody>{data.items.map(row => <tr key={row.id} className="border-t border-neutral-500/30">
        <td className="py-3 pe-2 break-words" dir="auto">{names.get(row.id) || t('الاسم غير متاح','Name unavailable')}</td>
        <td>{row.installedAt === null ? t('غير معروف','Unknown') : date.format(row.installedAt)}</td>
      </tr>)}</tbody>
    </table>}
    {data?.next && <button type="button" className={button} disabled={busy} onClick={() => load(data.next!)}>{t('عرض المزيد','Show more')}</button>}
  </section>;
}
