import { useEffect, useState } from 'react';
import { auth } from './lib/firebase';

type Stats = { total: number; guests: number; users: {name: string; clicks: number; first: number; last: number}[] };
export default function ClubStats({ en }: { en: boolean }) {
  const [marketing,setMarketing]=useState(true);
  const [range, setRange] = useState('today');
  const [refresh, reload] = useState(0);
  const [stats, setStats] = useState<(Stats & Report) | null>();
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
      const response = await fetch('/api/club?' + (marketing?'marketing':'range')+'='+range, {
        cache: 'no-store', signal: controller.signal, headers: { Authorization: 'Bearer ' + token },
      });
      if (!response.ok) throw Error();
      return response.json();
    }
    load().catch(() => null).then(data => {
      if (!controller.signal.aborted && auth.currentUser === user) setStats(data);
    });
    return () => controller.abort();
  }, [range, refresh, marketing]);
  return <section className="mt-7 border-t border-[#edc56d]/40 pt-5 text-start">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap gap-3">{[true,false].map(mode=><button key={String(mode)} aria-pressed={mode}
        className="border-b-2 border-transparent py-2 font-bold aria-pressed:border-[#efca81] aria-pressed:text-[#efca81]"
        onClick={()=>{if(mode!==marketing){setStats(undefined);setMarketing(mode);}}}>
        {mode?(en?'Visitors & marketing':'تحليلات الزوار والتسويق'):(en?'Elite button clicks':'ضغطات زر العضوية')}</button>)}</div>
      <button className="px-2 py-2 text-sm text-[#ffe4a8] underline" onClick={() => reload(v => v + 1)}>{en ? 'Refresh' : 'تحديث'}</button>
    </div>
    <div className="my-4 grid grid-cols-4 gap-1 text-sm">
      {['today','week','month','all'].map((key,i) => <button key={key} aria-pressed={range === key}
        className="rounded-lg bg-white/10 py-3 aria-pressed:bg-[#ffe4a8] aria-pressed:text-[#490d19]"
        onClick={() => setRange(key)}>{(en ? ['Today','Week','Month','All'] : ['اليوم','الأسبوع','الشهر','الكل'])[i]}</button>)}
    </div>
    {stats === undefined ? (en ? 'Loading…' : 'جارٍ التحميل…') : !stats ?
      (en ? 'Could not load counts. Try refreshing.' : 'تعذّر تحميل الإحصائيات. جرّب التحديث.') : marketing ? <Marketing en={en} data={stats}/> : <>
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

type Report={ownerShares:{visits:number;unique:number;accounts:{name:string;visits:number}[];channels:{channel:string;visits:number;unique:number}[]};total:number;sources:Record<string,number>;sections:number[];shares:number;copies:number;sent:number;seconds:number;people:{name:string;sent:number;visits:number}[]};
function Marketing({en,data:d}:{en:boolean;data:Report}){
  const t=(ar:string,eng:string)=>en?eng:ar;
  const channels:Record<string,string>={cityeve:'CityEve',whatsapp:'WhatsApp',facebook:'Facebook',instagram:'Instagram',copy:t('نسخ الرابط','Copied link'),share:t('مشاركة عامة','Other apps'),search:t('محركات البحث','Search engines'),direct:t('مباشر أو غير معروف','Direct or unknown')};
  const referred=['whatsapp','facebook','instagram','copy','share'].reduce((sum,k)=>sum+d.sources[k],0);
  function group(title:string,rows:[string,number][]){
    return <section className="mt-5 rounded-2xl bg-black/20 p-4">
      <h3 className="mb-2 font-bold text-[#ffe4a8]">{title}</h3>
      {rows.map(([label,count])=><div key={label} className="flex justify-between gap-2 border-t border-white/10 py-2 text-sm"><span>{label}</span><b>{count}</b></div>)}
    </section>;
  }
  return <>
    <div className="grid grid-cols-2 gap-2 text-center">{[t('الزيارات','Visits'),t('متوسط التصفح بالثواني','Mean visible seconds')].map((label,i)=>
      <div key={label} className="rounded-xl bg-black/20 p-3 text-sm">{label}<strong className="block text-2xl text-[#efca81]">{i?d.seconds:d.total}</strong></div>)}</div>
    <section className="my-5 rounded-2xl border border-[#efca81]/50 bg-black/20 p-4">
      <h3 className="mb-3 font-bold text-[#ffe4a8]">{t('نتائج مشاركات الإدارة','Admin referrals')}</h3>
      <table className="w-full text-center text-sm">
        <thead><tr><th className="text-start">{t('القناة','Channel')}</th><th>{t('الزيارات','Visits')}</th><th>{t('زوار فريدون','Unique visitors')}</th></tr></thead>
        <tbody>{d.ownerShares.channels.map(row=><tr key={row.channel} className="border-t border-white/10">
          <td className="py-2 text-start">{channels[row.channel]}</td><td>{row.visits}</td><td>{row.unique}</td>
        </tr>)}</tbody>
        <tfoot className="border-t border-[#efca81]/40 font-bold text-[#ffe4a8]"><tr><td className="pt-2 text-start">{t('الإجمالي','Total')}</td><td>{d.ownerShares.visits}</td><td>{d.ownerShares.unique}</td></tr></tfoot>
      </table>
      <p className="my-3 text-xs leading-5 text-white/80">{t('ضمن إجمالي زيارات الموقع. بنحسب كل حساب أو متصفح مرة واحدة في الإجمالي حتى لو دخل من أكتر من قناة.','Included in site visits. Each account or guest browser counts once across all channels.')}</p>
      <details><summary className="cursor-pointer text-sm">{t('الحسابات المسجّلة التي زارت من روابطك','Signed-in visitors from your links')} ({d.ownerShares.accounts.length})</summary>
        <div className="max-h-52 overflow-auto">{d.ownerShares.accounts.map((a,i)=><div key={i} className="flex justify-between gap-2 py-2 text-sm"><bdi className="break-all">{a.name||t('بدون اسم','Unnamed')}</bdi><span>{a.visits} {t('زيارة','visits')}</span></div>)}</div>
      </details>
    </section>
    {group(t('مصادر الزيارات','Visit sources'),Object.entries(channels).map(([k,v])=>[v,d.sources[k]]))}
    {group(t('المشاركة','Sharing'),[[t('فتح قائمة المشاركة','Share menu opens'),d.shares],[t('إجراءات المشاركة والنسخ','Share and copy actions'),d.sent],[t('منها نسخ ناجح','Successful copies'),d.copies],[t('زيارات من قنوات المشاركة','Visits via sharing channels'),referred]])}
    {group(t('المهتمون بكل قسم','Visitors by interest'),[[t('عضوية الأفراد','Individuals'),d.sections[0]],[t('المؤسسات ومنظمو الفعاليات','Organizations and events'),d.sections[2]],[t('عرض بطاقات العضوية','Membership cards'),d.sections[1]]])}
    <h3 className="mb-2 mt-5 font-bold text-[#ffe4a8]">{t('نتائج مشاركة الحسابات','Member referrals')}</h3>
    <div className="max-h-64 overflow-auto">{d.people.map((p,i)=><div key={i} className="flex flex-wrap justify-between gap-2 border-t border-white/15 py-3 text-sm">
      <bdi className="break-all">{p.name||t('بدون اسم','Unnamed')}</bdi><span>{t('إجراءات','Actions')} {p.sent} · {t('زيارات','Visits')} {p.visits}</span></div>)}
      {!d.people.length && t('لا توجد مشاركات مسجّلة في الفترة دي.','No member activity in this period.')}</div>
    <p className="mt-4 text-xs leading-6 text-white/75">{t('بتوقيت القاهرة. الزيارة هي فتح الصفحة، والاهتمام يُحسب مرة لكل حساب أو متصفح في كل قسم. المدة تقديرية عند إخفاء الصفحة. مصدر الرابط تقديري وفتح تطبيق المشاركة لا يؤكد الإرسال.','Cairo time. Visits count page loads. Interests count each account or browser once per section. Visible time is estimated when leaving. Sources are approximate. Opening an app does not confirm delivery.')}</p>
  </>;
}
