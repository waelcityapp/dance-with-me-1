import React, { useEffect, useState } from 'react';
import { auth } from '../../lib/firebase';

type Report={daily:{date:string;users:number;views:number}[];users:number;views:number;events:Record<string,number>;channels:{source:string;medium:string;sessions:number}[];updatedAt:string;days:number};
type LiveReport={users:number;users5:number;views:number;updatedAt:string;minutes:number};
function RealtimeCard({lang}:{lang:string}) {
  const ar=lang==='ar';
  const tr=(a:string,b:string)=>ar?a:b;
  const [data,setData]=useState<LiveReport|null>(null);
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(false);
  const [revision,setRevision]=useState(0);
  useEffect(()=>{
    if(revision===0)return;
    let active=true;
    const controller=new AbortController();
    setLoading(true);setError('');
    (async()=>{
      const token=await auth.currentUser?.getIdToken();
      if(!token)throw new Error('LOGIN_REQUIRED');
      const response=await fetch('/api/analytics-report?mode=realtime',{headers:{Authorization:'Bearer '+token},signal:controller.signal,cache:'no-store'});
      const body=await response.json();
      if(!response.ok)throw new Error(body.error||'GA_REALTIME_UNAVAILABLE');
      if(!Number.isFinite(body.users)||!Number.isFinite(body.users5)||!Number.isFinite(body.views)||body.minutes!==30)throw new Error('GA_REALTIME_UNAVAILABLE');
      if(active)setData(body);
    })().catch(e=>{if(active)setError(String(e.message||'GA_REALTIME_UNAVAILABLE'));}).finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;controller.abort();};
  },[revision]);
  return <section className="rounded-xl border border-emerald-500/40 p-4 space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 className="font-bold text-emerald-700 dark:text-emerald-300">{tr('حركة الموقع — آخر 5 و30 دقيقة','Site activity — last 5 and 30 minutes')}</h4>
      <button type="button" disabled={loading} onClick={()=>setRevision(v=>v+1)} className="rounded-lg border px-3 py-2 text-sm disabled:opacity-50">{tr('تحديث الآن','Refresh now')}</button>
    </div>
    <p className="text-xs opacity-80">{tr('الزوار النشطون في تدفق الموقع خلال الفترة المحددة، وقد تشمل الأرقام زيارات المعاينة. المشاهدات للموقع الرئيسي فقط.','Active users in the website stream during each period; preview traffic may be included. Views are production-only.')}</p>
    {loading&&<p className="text-sm">{tr('جارٍ جلب البيانات…','Loading…')}</p>}
    {error&&<p role="alert" className="text-sm text-amber-700 dark:text-amber-300">{tr('تعذر جلب البيانات اللحظية.','Realtime data unavailable.')} <span dir="ltr">{error}</span></p>}
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
      <div className="rounded-lg border p-3"><p className="text-xs">{tr('زوار آخر 5 دقائق','Visitors — last 5 minutes')}</p><strong className="text-2xl text-emerald-600 dark:text-emerald-400">{data?.users5??'—'}</strong></div>
      <div className="rounded-lg border p-3"><p className="text-xs">{tr('زوار آخر 30 دقيقة','Visitors — last 30 minutes')}</p><strong className="text-2xl">{data?.users??'—'}</strong></div>
      <div className="rounded-lg border p-3"><p className="text-xs">{tr('مشاهدات آخر 30 دقيقة','Views — last 30 minutes')}</p><strong className="text-2xl">{data?.views??'—'}</strong></div>
    </div>
    {data&&<p className="text-xs opacity-70">{error?tr('آخر بيانات ناجحة:','Last successful data:'):tr('آخر جلب:','Last fetched:')} {new Date(data.updatedAt).toLocaleString(ar?'ar-EG':'en-GB',{timeZone:'Africa/Cairo'})}</p>}
    <p className="text-xs opacity-70">{tr('تحديث يدوي؛ تخزين مؤقت حتى 30 ثانية.','Manual refresh; cached for up to 30 seconds.')}</p>
  </section>;
}

export function GoogleAnalyticsReport({lang}:{lang:string}) {
  const ar=lang==='ar';
  const [data,setData]=useState<Report|null>(null);
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(false);
  const [revision,setRevision]=useState(0);
  useEffect(()=>{
    if(revision===0)return;
    let active=true;
    const controller=new AbortController();
    setLoading(true);setError('');
    (async()=>{
      const token=await auth.currentUser?.getIdToken();
      if(!token)throw new Error('LOGIN_REQUIRED');
      const response=await fetch('/api/analytics-report',{headers:{Authorization:'Bearer '+token},signal:controller.signal,cache:'no-store'});
      const body=await response.json();
      if(!response.ok)throw new Error(body.error||'GA_REPORT_UNAVAILABLE');
      if(active)setData(body);
    })().catch(e=>{if(active)setError(String(e.message||'GA_REPORT_UNAVAILABLE'));}).finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;controller.abort();};
  },[revision]);
  const tr=(a:string,b:string)=>ar?a:b;
  return <section className="rounded-2xl border border-cyan-500/40 bg-white dark:bg-neutral-900 p-4 space-y-4 text-neutral-900 dark:text-neutral-100">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-bold">{tr('إحصائيات Google Analytics — النظام الجديد','Google Analytics — new reporting')}</h3>
      <button type="button" disabled={loading} onClick={()=>setRevision(v=>v+1)} className="rounded-lg border px-3 py-2 text-sm disabled:opacity-50">{tr('تحديث','Refresh')}</button>
    </div>
    <RealtimeCard lang={lang} />
    <p className="text-xs opacity-80">{tr('آخر 10 أيام بتوقيت مصر، للموقع الرئيسي فقط. زيارات المعاينة غير محسوبة. التقارير ليست لحظية.','Last 10 days in Egypt time, production host only. Preview traffic is excluded. Reports are not real-time.')}</p>
    {!data&&!loading&&!error&&<p className="text-sm opacity-70">{tr('اضغط تحديث لجلب التقرير.','Press Refresh to load the report.')}</p>}
    {loading&&<p>{tr('جارٍ تحميل التقرير…','Loading report…')}</p>}
    {error&&<p role="alert" className="text-amber-700 dark:text-amber-300 text-sm">{tr('تعذر قراءة التقرير؛ لم يتم اعتبار الأرقام صفرًا.','Report unavailable; missing data is not counted as zero.')} <span dir="ltr">{error}</span></p>}
    {data&&<>
      <div className="grid grid-cols-2 gap-3"><div className="rounded-xl border p-3"><p className="text-xs">{tr('إجمالي المستخدمين','Total users')}</p><strong className="text-2xl">{data.users}</strong></div><div className="rounded-xl border p-3"><p className="text-xs">{tr('المشاهدات','Views')}</p><strong className="text-2xl">{data.views}</strong></div></div>
      <div className="space-y-3">
        <h4 className="font-bold">{tr('حركة الزوار والمشاهدات اليومية','Daily visitors and views')}</h4>
        {!data.daily.length&&<p className="text-sm opacity-70">{tr('لا توجد بيانات يومية متاحة حتى الآن.','No daily data available yet.')}</p>}
        {[...data.daily].reverse().map(day=>{
          const max=Math.max(1,...data.daily.flatMap(d=>[d.users,d.views]));
          return <div key={day.date} className="grid grid-cols-[auto_1fr] sm:grid-cols-[120px_1fr] gap-3 items-center border-b border-neutral-500/20 pb-3 text-sm">
            <span dir="ltr" className="font-medium">{day.date}</span><div className="space-y-2">
              <div className="flex items-center gap-2"><div className="flex-1 h-2 rounded bg-neutral-200 dark:bg-neutral-700"><div className="h-2 rounded bg-cyan-500" style={{width:day.users/max*100+'%'}}/></div><span>{day.users} {tr('زائر','users')}</span></div>
              <div className="flex items-center gap-2"><div className="flex-1 h-2 rounded bg-neutral-200 dark:bg-neutral-700"><div className="h-2 rounded bg-pink-500" style={{width:day.views/max*100+'%'}}/></div><span>{day.views} {tr('مشاهدة','views')}</span></div>
            </div></div>;
        })}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-sm">{[['clicks_whatsapp','واتساب','WhatsApp'],['clicks_phone','اتصال','Phone'],['clicks_maps','خرائط','Maps']].map(([key,a,b])=><div className="border rounded-lg p-2" key={key}>{tr(a,b)}: {data.events['cityeve_'+key]||0}</div>)}</div>
      <div className="grid grid-cols-2 gap-2 text-sm">
        <div className="border rounded-lg p-3">{tr('متوسط المشاهدات لكل مستخدم','Views per user')}: {data.users?(data.views/data.users).toFixed(1):'—'}</div>
        <div className="border rounded-lg p-3">{tr('أحداث تثبيت التطبيق أو استخدامه المثبت','PWA install / standalone events')}: {data.events.cityeve_pwa_installs||0}</div>
      </div>
      <h4 className="font-bold text-sm">{tr('الأقسام والتصنيفات — عدد الاختيارات','Sections and categories — selections')}</h4>
      {Object.entries(data.events).filter(([key])=>/^cityeve_(tab_|explore_cat_|explore_sub_|view_mode_|style_)/.test(key)).sort((a,b)=>b[1]-a[1]).map(([key,value])=><div key={key} className="flex justify-between gap-2 text-sm"><span dir="ltr">{key.replace(/^cityeve_/,'').replaceAll('_',' ')}</span><strong>{value}</strong></div>)}
      <h4 className="font-bold text-sm">{tr('مصادر الزيارات','Traffic sources')}</h4>
      {!data.channels.length&&<p className="text-sm opacity-70">{tr('لا توجد مصادر متاحة حتى الآن.','No sources available yet.')}</p>}
      {data.channels.map((item,i)=><div key={i} className="flex justify-between text-sm gap-2"><span dir="ltr">{item.source} / {item.medium}</span><span>{item.sessions}</span></div>)}
      <p className="text-xs opacity-70">{tr('آخر جلب للتقرير:','Report fetched:')} {new Date(data.updatedAt).toLocaleString(ar?'ar-EG':'en-GB',{timeZone:'Africa/Cairo'})}</p>
    </>}
  </section>;
}
