import {lazy,Suspense} from 'react';
import {ScanLine} from 'lucide-react';
import {ChangeQueue} from './MemberProfile';
import { clearAdminLists, QueueBadge, Review,bronzeRequest,Portrait } from './BronzeMembership';
import ClubStats from './ClubStats';
import ShareElite from './ShareElite';
import { useState, useEffect, useRef, useCallback } from 'react';
import { LayoutDashboard, Users, Store, ShieldCheck, MessagesSquare, Star, Wallet, Megaphone, Search, ArrowUpRight, RotateCcw, ChevronDown } from 'lucide-react';

const MemberLookup=lazy(()=>import('./MemberLookup'));
const icons = [LayoutDashboard, Users, Store, MessagesSquare, Star, Wallet, Megaphone];
type Entry = [number,string,string,string,string,string];
const entries: Entry[] = [
  [3,'C-084','اختلاف سعر الفاتورة','Bill discrepancy','دار القمر · زيارة 18 ديسمبر · في انتظار رد المكان','Dar El Qamar · Dec 18 visit · Awaiting venue response'],
  [1,'1000001','مريم عادل','Mariam Adel','VIP · مراجعة الصورة الشخصية قبل التفعيل','VIP · Review photo before activation'],
  [2,'P-026','شرفة النيل','Nile Terrace','الزمالك · طلب شراكة لمدة ٣ شهور','Zamalek · Three-month partnership request'],
  [4,'R-012','دار القمر','Dar El Qamar','مراجعة ديسمبر · الإدارة 4.8 ★ · الأعضاء 4.6 ★','December review · Elite 4.8 ★ · Members 4.6 ★'],
  [3,'C-083','اعتراض على تقييم زيارة','Visit rating appeal','ليالي البحر · وصل رد العضو والمكان','Sea Nights · Both parties responded'],
  [5,'S-035','ليالي البحر','Sea Nights','طلب فترة تجريبية لشهر بقرار الإدارة','One-month trial request for owner review'],
  [6,'A-011','دعوة خاصة لأعضاء VIP','Private VIP invitation','القاهرة · ٨٢ مشتركًا وافقوا على الإشعارات · لم تُرسل','Cairo · 82 opted-in recipients · Unsent'],
  [1,'2100246','عمر حسن','Omar Hassan','مميز · مراجعة التجديد الشهري','Premium · Monthly renewal review'],
  [2,'P-027','ليالي البحر','Sea Nights','الإسكندرية · مراجعة بيانات الفرع','Alexandria · Verify branch information'],
  [4,'R-014','شرفة النيل','Nile Terrace','الإدارة 4.5 ★ · الأعضاء 4.9 ★ · موعد المراجعة الشهرية','Elite 4.5 ★ · Members 4.9 ★ · Monthly review due'],
  [5,'S-036','دار القمر','Dar El Qamar','اشتراك شريك · تجديد ٦ شهور','Partner subscription · Six-month renewal'],
  [6,'A-012','إعلان شرفة النيل','Nile Terrace listing','إعلان للمميزين فقط · بدون إشعارات','Premium listing only · No notifications'],
];
export default function ClubAdmin({en}:{en:boolean}) {
  const t = (ar:string,eng:string) => en ? eng : ar;
  const labels = en ? ['Overview','Bronze membership requests','Partner venues','Complaints & appeals','Monthly reviews','Subscriptions','Ads & alerts','Business membership requests','Current memberships (individuals)','Identity verification requests','Membership changes','Awaiting final approval','Membership lookup'] :
    ['نظرة عامة','طلبات العضوية البرونزية','الأماكن الشريكة','الشكاوى والاعتراضات','التقييمات الشهرية','الاشتراكات','الإعلانات والإشعارات','طلبات العضوية التجارية','العضويات الحالية (أفراد)','طلبات توثيق الهوية','طلبات تعديل العضوية','بانتظار الاعتماد النهائي','البحث عن عضوية'];
  const [tab,select] = useState(new URLSearchParams(location.search).get('stage')==='lookup'?12:new URLSearchParams(location.search).get('stage')==='submitted'?11:-1);
  const [counts,setCounts]=useState<Record<string,number>>({});
  const [stale,markStale]=useState(false);
  const version=useRef(0);
  useEffect(()=>()=>clearAdminLists(),[]);
  const refreshCounts=useCallback(async()=>{
    const n=++version.current;
    try{
      const result=await bronzeRequest('queueCounts');
      if(n===version.current){setCounts(result);markStale(false)}
    }catch{if(n===version.current)markStale(true)}
  },[]);
  useEffect(()=>{
    const refresh=()=>{if(!document.hidden)void refreshCounts()};
    refresh();
    const timer=window.setInterval(refresh,60000);
    document.addEventListener('visibilitychange',refresh);
    return ()=>{version.current++;clearInterval(timer);document.removeEventListener('visibilitychange',refresh)};
  },[refreshCounts]);
  const queue:Record<number,string>={1:'pending',11:'submitted',9:'identityPending',10:'changes'};
  const [filter,setFilter] = useState(0);
  const [query,search] = useState('');
  const [states,update] = useState<Record<string,number>>({});
  const [open,expand] = useState('');
  const status = en ? ['Pending','In review','Reviewed'] : ['بانتظار المراجعة','قيد المراجعة','تمت المراجعة'];
  const go = (area:number, mode=0) => {select(area);setFilter(mode);search('');expand('');};
  const subset = entries.filter(row=>!tab || row[0]===tab);
  const count = (n:number) => subset.filter(row=>(states[row[1]]||0)===n).length;
  const rows = subset.filter(row=>(!filter || (states[row[1]]||0)===filter-1) &&
    row.slice(1).join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  const lang = en?'en':'ar';
  return <main lang={lang} dir={en?'ltr':'rtl'} className="min-h-dvh bg-[#f8f5f1] font-sans text-[#341b26] lg:flex">
    <aside className="flex shrink-0 flex-col bg-[linear-gradient(160deg,#551329,#260912)] px-4 py-5 text-[#fff6ed] lg:w-64 lg:px-5 lg:py-9">
      <div className="flex items-center gap-3 px-2"><ShieldCheck size={34} className="text-[#f2ca82]"/><div><b dir="ltr" className="text-xl text-[#f2ca82]">CityEve Elite</b><p className="text-sm">{t('لوحة الإدارة','Administration')}</p></div></div>
      <button type="button" aria-pressed={tab===12} onClick={()=>go(12)} className="mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#ffdda5] px-3 py-3 text-sm font-bold text-[#471225] aria-pressed:ring-2 aria-pressed:ring-white">
        <ScanLine className="size-5 shrink-0"/>{t('مسح الباركود أو إدخال رقم العضوية','Scan barcode or enter member number')}
      </button>
      <nav className="mt-5 flex gap-1 overflow-auto lg:mt-12 lg:flex-col">
        <button aria-pressed={tab===-1} onClick={()=>go(-1)} className="shrink-0 whitespace-nowrap rounded-xl px-3 py-3 text-start text-sm font-bold aria-pressed:bg-[#f6d69c] aria-pressed:text-[#471225]">{t('تحليلات الزوار والتسويق','Visitors & marketing')}</button>
        {[0,1,11,10,9,7,8,2,3,4,5,6].map(i=>{
        const title=labels[i];
        const Icon=icons[i] || Users;
        return <button key={title} aria-pressed={tab===i} onClick={()=>go(i)} className="flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-3 py-3 text-sm font-semibold lg:whitespace-normal lg:text-start hover:bg-white/10 aria-pressed:bg-[#f6d69c] aria-pressed:text-[#471225]"><Icon className="shrink-0" size={18}/><span>{title}</span><QueueBadge value={counts[queue[i]]} en={en}/></button>;
      })}</nav>
      {stale&&<button className="p-2 text-sm underline" onClick={()=>void refreshCounts()}>{t('تعذر تحديث الأعداد · إعادة المحاولة','Counts unavailable · Retry')}</button>}
      <div className="mt-5 flex gap-4 px-2 text-sm lg:mt-auto lg:flex-col lg:pt-10">
        <a className="flex items-center gap-2 hover:underline" href={'/elite?lang='+lang}><ArrowUpRight size={16}/>{t('موقع CityEve Elite','Elite home')}</a>
        <a className="hover:underline" href="/">{t('العودة إلى الرئيسية','Back to home')}</a>
      </div>
    </aside>
    <section className="mx-auto min-w-0 max-w-7xl flex-1 px-4 py-6 md:p-9">
      {tab===-1 ? <div className="mx-auto max-w-2xl rounded-3xl bg-[linear-gradient(145deg,#761e32,#290610)] p-5 text-center text-[#fff8e9] shadow-lg md:p-9">
        <ShieldCheck className="mx-auto mb-4 size-12 text-[#edc56d]"/>
        <h1 className="text-3xl font-bold text-[#edc56d]">CityEve Elite</h1>
        <p className="mx-auto mt-4 max-w-md leading-7">{t('شبكة ثقة متبادلة بين الأشخاص والأماكن، تقوم على الهوية الموثّقة والمسؤولية المشتركة.','A network of trust between people and places, built on verified identity and shared accountability.')}</p>
        <ClubStats en={en}/>
        <div className="my-6"><ShareElite en={en}/></div>
        <nav className="flex flex-wrap justify-center gap-3">
          <a className="rounded-full border border-[#edc56d] px-4 py-3" href={'/elite?lang='+lang}>{t('الانتقال إلى CityEve Elite','Go to CityEve Elite')}</a>
          <a className="rounded-full bg-[#ffe4a8] px-4 py-3 font-bold text-[#490d19]" href="/">{t('العودة إلى الرئيسية','Back to home')}</a>
        </nav>
      </div> : <>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-extrabold">{labels[tab]}</h1>
        {![1,8,9,10,11,12].includes(tab)&&<button onClick={()=>{update({});go(0)}} className="flex items-center gap-2 rounded-full border border-[#d8c8bf] bg-white px-4 py-2 text-sm"><RotateCcw size={15}/>{t('إعادة التجربة','Reset demo')}</button>}
      </header>
      {tab===12?<Suspense fallback={<p role="status">…</p>}><MemberLookup en={en} request={bronzeRequest} Portrait={Portrait}/></Suspense>:tab===10?<ChangeQueue count={counts.changes} refreshCounts={refreshCounts} en={en} request={bronzeRequest} Portrait={Portrait}/>:tab===1 || tab===11 || tab===8 || tab===9 ? <Review counts={counts} refreshCounts={refreshCounts} finalOnly={tab===11} identity={tab===9} key={tab} approved={tab===8||tab===9} en={en}/> : <>
      <p className="mt-2 text-sm leading-6 text-[#765e63]">{t('بيانات تجريبية · التغييرات مؤقتة وتختفي عند تحديث الصفحة.','Sample data · Changes reset on page reload.')}</p>
      <div className="my-6 grid grid-cols-2 gap-3 xl:grid-cols-4">
        {[subset.length,count(0),count(1),count(2)].map((value,i)=><button key={i} onClick={()=>setFilter(i)} aria-pressed={filter===i} className="rounded-2xl border border-[#e8ded6] bg-white p-4 text-start shadow-sm aria-pressed:border-[#58132b] aria-pressed:bg-[#58132b] aria-pressed:text-[#ffe1a7] sm:p-5">
          <span className="text-sm font-semibold">{i?status[i-1]:t('كل الطلبات','All requests')}</span>
          <strong className="mt-3 block text-3xl tabular-nums">{value}</strong>
        </button>)}
      </div>
      <section className="rounded-2xl border border-[#e8ded6] bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4 p-5">
          <h2 className="text-lg font-bold">{t('قائمة المتابعة','Review queue')} · {rows.length}</h2>
          <label className="flex w-full items-center gap-2 rounded-xl bg-[#f8f5f1] px-3 py-2.5 text-sm focus-within:ring-2 focus-within:ring-[#8f5365] sm:w-72"><Search size={18}/><input type="search" aria-label={t('بحث','Search')} value={query} onChange={e=>search(e.target.value)} placeholder={t('الاسم أو رقم الطلب أو العضوية','Name, request or member ID')} className="min-w-0 flex-1 bg-transparent outline-none"/></label>
        </div>
        {rows.map(([area,id,ar,name,details,description])=>{
          const Icon=icons[area], phase=states[id]||0;
          return <article key={id} className="border-t border-[#f0e9e4]">
            <button onClick={()=>expand(open===id?'':id)} aria-expanded={open===id} className="flex w-full items-center gap-3 px-4 py-4 text-start hover:bg-[#fcfaf8] sm:px-6">
              <span className="hidden rounded-xl bg-[#f7ebef] p-3 text-[#792942] sm:block"><Icon size={20}/></span>
              <span className="min-w-0 flex-1"><b className="block text-sm md:text-base">{t(ar,name)}</b><span className="text-xs text-[#755e65]">{labels[area]} · <bdi>{id}</bdi></span></span>
              <span className={'rounded-full px-2 py-1.5 text-xs font-semibold '+['bg-[#fff2cd] text-[#805310]','bg-[#e9efff] text-[#344d87]','bg-[#ddf5e9] text-[#176041]'][phase]}>{status[phase]}</span>
              <ChevronDown size={16} className={open===id?'rotate-180':''}/>
            </button>
            {open===id && <div className="bg-[#fbf7f4] p-5 text-sm leading-7">
              <p>{t(details,description)}</p>
              {area===3 && <p>{t('تسجيل المراجعة لا يغيّر تقييم أي طرف أو حالة عضويته.','Recording a review does not affect ratings or membership.')}</p>}
              <div className="mt-3 flex flex-wrap gap-2">{status.map((_,i)=>i!==phase && <button key={i} onClick={()=>{update({...states,[id]:i});setFilter(0)}} className="rounded-lg border border-[#772640] px-3 py-1 font-bold text-[#641c36] hover:bg-[#641c36] hover:text-white">{(en?['Return to queue','Start review','Mark reviewed']:['إعادة للانتظار','بدء المراجعة','تحديد كمُراجَع'])[i]}</button>)}</div>
            </div>}
          </article>;
        })}
        {!rows.length && <p className="p-8 text-center">{t('لا توجد طلبات مطابقة.','No matching requests.')} <button onClick={()=>go(tab)} className="underline">{t('عرض الكل','Show all')}</button></p>}
      </section>
      </>}
      </>}
    </section>
  </main>;
}
