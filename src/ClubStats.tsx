import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { auth } from './lib/firebase';

type Stats = { total: number; guests: number; users: {name: string; clicks: number; first: number; last: number}[] };
type Result = {time:number} & ({kind:'range';data:Stats}|{kind:'marketing';data:Report});
const periods=['today','week','month','all'];

export default function ClubStats({en}:{en:boolean}) {
  const [open,setOpen]=useState(-1);
  const [ranges,setRanges]=useState<Record<number,string>>({});
  const [cache,setCache]=useState<Record<string,Result|null>>({});
  const pending=useRef(new Map<string,AbortController>());
  useEffect(()=>()=>{
    pending.current.forEach(controller=>controller.abort());
    pending.current.clear();
  },[]);
  const titles=en?['Visit overview','Admin referrals','Visit sources','Sharing activity','Membership interest','Member referrals','Membership button clicks']:
    ['نظرة عامة على الزيارات','نتائج مشاركات الإدارة','مصادر الزيارات','إحصائيات المشاركة','الاهتمام بفئات العضوية','نتائج مشاركات المستخدمين','إحصائيات زر العضوية'];
  const date = new Intl.DateTimeFormat(en?'en-GB':'ar-EG',{timeZone:'Africa/Cairo',dateStyle:'short',timeStyle:'medium'});
  const range=ranges[open]||'today';
  const kind=(index:number)=>index===6?'range':'marketing';
  const result=cache[kind(open)+'='+range];

  async function load(index:number,period:string,force=false){
    const type=kind(index);
    const key=type+'='+period;
    const user=auth.currentUser;
    if(!user || pending.current.has(key))return;
    const saved=cache[key];
    if(!force && saved && Date.now()-saved.time<300000 &&
      date.formatToParts(saved.time).find(p=>p.type==='day')?.value===date.formatToParts(Date.now()).find(p=>p.type==='day')?.value)return;
    const controller=new AbortController();
    pending.current.set(key,controller);
    setCache(old=>{const next={...old};delete next[key];return next;});
    let entry:Result|null=null;
    try {
      const token=await user.getIdToken();
      if(controller.signal.aborted || auth.currentUser!==user)return;
      const response=await fetch('/api/club?'+key,{cache:'no-store',signal:controller.signal,headers:{Authorization:'Bearer '+token}});
      if(!response.ok)throw Error();
      const data=await response.json();
      entry={kind:type,data,time:Date.now()};
    }catch{ /* Show retry for the affected report only. */ }
    finally{
      if(pending.current.get(key)===controller)pending.current.delete(key);
    }
    if(!controller.signal.aborted && auth.currentUser===user)setCache(old=>({...old,[key]:entry}));
  }
  return <section className="mt-6 space-y-2 border-t border-[#edc56d]/40 pt-5 text-start">
    {titles.map((title,i)=><div key={i} className="rounded-xl border border-[#edc56d]/30 bg-black/15">
      <h2><button type="button" aria-expanded={open===i} onClick={()=>{
        if(open===i)return setOpen(-1);
        setOpen(i);
        void load(i,ranges[i]||'today');
      }} className="flex w-full items-center justify-between gap-2 rounded-xl px-4 py-4 text-start font-bold text-[#ffe4a8] hover:bg-white/5 aria-expanded:bg-white/10">
        {title}<ChevronDown size={18} className={open===i?'rotate-180':''}/>
      </button></h2>
      {open===i && <div className="p-3 sm:p-4">
        <div className="grid grid-cols-4 gap-1 text-sm">
          {periods.map((key,j)=><button key={key} aria-pressed={range===key}
            className="rounded-lg bg-white/10 py-3 aria-pressed:bg-[#ffe4a8] aria-pressed:text-[#490d19]"
            onClick={()=>{setRanges(old=>({...old,[i]:key}));void load(i,key);}}>
            {(en?['Today','Week','Month','All']:['اليوم','الأسبوع','الشهر','الكل'])[j]}</button>)}
        </div>
        <div className="my-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-white/80">{result && <>{en?'Updated (Cairo)':'آخر تحديث بتوقيت القاهرة'} <bdi>{date.format(result.time)}</bdi></>}</span>
          <button disabled={result===undefined} onClick={()=>void load(i,range,true)} className="p-2 text-sm text-[#ffe4a8] underline disabled:opacity-50">{en?'Refresh':'تحديث'}</button>
        </div>
        {result===undefined?<p role="status">{en?'Updating data…':'جارٍ تحديث البيانات…'}</p>:
          !result?<p role="alert">{en?'Could not load data. Try refreshing.':'تعذّر تحميل البيانات. جرّب التحديث.'}</p>:
          result.kind==='range'?<Clicks en={en} stats={result.data} date={date}/>:<Marketing en={en} data={result.data} index={i}/>}
      </div>}
    </div>)}
  </section>;
}

function Clicks({en,stats,date}:{en:boolean;stats:Stats;date:Intl.DateTimeFormat}){
  return <>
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
  </>;
}

type Report={ownerShares:{visits:number;unique:number;accounts:{name:string;visits:number}[];channels:{channel:string;visits:number;unique:number}[]};total:number;sources:Record<string,number>;sections:number[];shares:number;copies:number;sent:number;seconds:number;people:{name:string;sent:number;visits:number}[]};
function Marketing({en,data:d,index}:{en:boolean;data:Report;index:number}){
  const t=(ar:string,eng:string)=>en?eng:ar;
  const channels:Record<string,string>={cityeve:'CityEve',whatsapp:'WhatsApp',facebook:'Facebook',instagram:'Instagram',copy:t('نسخ الرابط','Copied link'),share:t('مشاركة عامة','Other apps'),search:t('محركات البحث','Search engines'),direct:t('مباشر أو غير معروف','Direct or unknown')};
  const referred=['whatsapp','facebook','instagram','copy','share'].reduce((sum,k)=>sum+d.sources[k],0);
  function group(rows:[string,number][]){
    return <section className="mt-5 rounded-2xl bg-black/20 p-4">
      {rows.map(([label,count])=><div key={label} className="flex justify-between gap-2 border-t border-white/10 py-2 text-sm"><span>{label}</span><b>{count}</b></div>)}
    </section>;
  }
  return <>
    {index===0 && <div className="grid grid-cols-2 gap-2 text-center">{[t('الزيارات','Visits'),t('متوسط التصفح بالثواني','Mean visible seconds')].map((label,i)=>
      <div key={label} className="rounded-xl bg-black/20 p-3 text-sm">{label}<strong className="block text-2xl text-[#efca81]">{i?d.seconds:d.total}</strong></div>)}</div>}
    {index===1 && <section className="my-5 rounded-2xl border border-[#efca81]/50 bg-black/20 p-4">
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
    </section>}
    {index===2 && group(Object.entries(channels).map(([k,v])=>[v,d.sources[k]]))}
    {index===3 && group([[t('فتح قائمة المشاركة','Share menu opens'),d.shares],[t('إجراءات المشاركة والنسخ','Share and copy actions'),d.sent],[t('منها نسخ ناجح','Successful copies'),d.copies],[t('زيارات من قنوات المشاركة','Visits via sharing channels'),referred]])}
    {index===4 && group([[t('عضوية الأفراد','Individuals'),d.sections[0]],[t('المؤسسات ومنظمو الفعاليات','Organizations and events'),d.sections[2]],[t('عرض بطاقات العضوية','Membership cards'),d.sections[1]]])}
    {index===5 && <div className="max-h-64 overflow-auto">{d.people.map((p,i)=><div key={i} className="flex flex-wrap justify-between gap-2 border-t border-white/15 py-3 text-sm">
      <bdi className="break-all">{p.name||t('بدون اسم','Unnamed')}</bdi><span>{t('إجراءات','Actions')} {p.sent} · {t('زيارات','Visits')} {p.visits}</span></div>)}
      {!d.people.length && t('لا توجد مشاركات مسجّلة في الفترة دي.','No member activity in this period.')}</div>}
  </>;
}
