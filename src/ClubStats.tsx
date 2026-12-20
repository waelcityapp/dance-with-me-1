import { useEffect, useState } from 'react';
import { auth } from './lib/firebase';

type Stats = { total: number; guests: number; users: {name: string; clicks: number; first: number; last: number}[] };
export default function ClubStats({ en }: { en: boolean }) {
  const [range, setRange] = useState('today');
  const [refresh, reload] = useState(0);
  const [stats, setStats] = useState<Stats | null>();
  const date = new Intl.DateTimeFormat(en ? 'en-GB' : 'ar-EG', {
    timeZone: 'Africa/Cairo', dateStyle: 'short', timeStyle: 'short',
  });
  useEffect(() => {
    const user = auth.currentUser;
    if (!user) return;
    const controller = new AbortController();
    setStats(undefined);
    async function load() {
      const token = await user!.getIdToken();
      const response = await fetch('/api/club?range=' + range, {
        cache: 'no-store', signal: controller.signal, headers: { Authorization: 'Bearer ' + token },
      });
      if (!response.ok) throw Error();
      return response.json();
    }
    load().catch(() => null).then(data => {
      if (!controller.signal.aborted && auth.currentUser === user) setStats(data);
    });
    return () => controller.abort();
  }, [range, refresh]);
  return <section className="mt-7 border-t border-[#edc56d]/40 pt-5 text-start">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-lg font-bold">{en ? 'Elite button clicks' : 'ضغطات زر CityEve Elite'}</h2>
      <button className="px-2 py-2 text-sm text-[#ffe4a8] underline" onClick={() => reload(v => v + 1)}>{en ? 'Refresh' : 'تحديث'}</button>
    </div>
    <div className="my-4 grid grid-cols-4 gap-1 text-sm">
      {['today','week','month','all'].map((key,i) => <button key={key} aria-pressed={range === key}
        className="rounded-lg bg-white/10 py-3 aria-pressed:bg-[#ffe4a8] aria-pressed:text-[#490d19]"
        onClick={() => setRange(key)}>{(en ? ['Today','Week','Month','All'] : ['اليوم','الأسبوع','الشهر','الكل'])[i]}</button>)}
    </div>
    {stats === undefined ? (en ? 'Loading…' : 'جارٍ التحميل…') : !stats ?
      (en ? 'Could not load counts. Try refreshing.' : 'تعذّر تحميل الإحصائيات. جرّب التحديث.') : <>
      <dl className="grid grid-cols-3 gap-2 text-center">
        {[stats.total,stats.users.length,stats.guests].map((value,i) => <div key={i} className="rounded-xl bg-black/20 py-3">
          <dt className="text-xs">{(en ? ['Clicks','Accounts','Guests ≈'] : ['الضغطات','الحسابات','زوار تقريبًا'])[i]}</dt>
          <dd className="mt-1 text-2xl font-bold text-[#edc56d]">{value}</dd>
        </div>)}
      </dl>
      <p className="my-3 text-xs leading-5 text-white/75">{en ? 'Cairo time · Week starts Saturday. Guests are estimated by browser.' : 'بتوقيت القاهرة · الأسبوع بيبدأ السبت. عدد الزوار تقديري حسب المتصفح.'}</p>
      <div className="max-h-96 overflow-auto">
        {stats.users.map((u,i) => <div key={i} className="border-t border-white/15 py-3">
          <div className="flex justify-between gap-2 font-bold"><bdi className="break-all">{u.name || (en ? 'Unnamed account' : 'حساب بدون اسم')}</bdi><span className="shrink-0 text-[#ffe4a8]">{en ? 'Clicks' : 'الضغطات'} {u.clicks}</span></div>
          <div className="mt-1 flex flex-wrap justify-between gap-1 text-xs">
            <span>{en ? 'First' : 'أول ضغطة'} {date.format(u.first)}</span>
            <span>{en ? 'Last' : 'آخر ضغطة'} {date.format(u.last)}</span>
          </div>
        </div>)}
        {!stats.users.length && <p className="text-sm">{en ? 'No signed-in clicks in this period.' : 'مفيش ضغطات من حسابات مسجّلة في الفترة دي.'}</p>}
      </div>
    </>}
  </section>;
}
