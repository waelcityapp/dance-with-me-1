import React, { useEffect, useState } from 'react';
import { auth } from '../../lib/firebase';

type Report={daily:{date:string;users:number;views:number}[];users:number;views:number;events:Record<string,number>;channels:{source:string;medium:string;sessions:number}[];updatedAt:string;days:number};
export function GoogleAnalyticsReport({lang}:{lang:string}) {
  const ar=lang==='ar';
  const [data,setData]=useState<Report|null>(null);
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(true);
  const [revision,setRevision]=useState(0);
  useEffect(()=>{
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
    <p className="text-xs opacity-80">{tr('آخر 10 أيام بتوقيت مصر، للموقع الرئيسي فقط. بيانات المعاينة والعدادات القديمة منفصلة. التقارير ليست لحظية.','Last 10 days in Egypt time, production host only. Preview and legacy counters are separate. Reports are not real-time.')}</p>
    {loading&&<p>{tr('جارٍ تحميل التقرير…','Loading report…')}</p>}
    {error&&<p role="alert" className="text-amber-700 dark:text-amber-300 text-sm">{tr('تعذر قراءة التقرير؛ لم يتم اعتبار الأرقام صفرًا.','Report unavailable; missing data is not counted as zero.')} <span dir="ltr">{error}</span></p>}
    {data&&<>
      <div className="grid grid-cols-2 gap-3"><div className="rounded-xl border p-3"><p className="text-xs">{tr('إجمالي المستخدمين','Total users')}</p><strong className="text-2xl">{data.users}</strong></div><div className="rounded-xl border p-3"><p className="text-xs">{tr('المشاهدات','Views')}</p><strong className="text-2xl">{data.views}</strong></div></div>
      <div className="space-y-2">{data.daily.map(day=><div key={day.date} className="grid grid-cols-3 gap-2 border-b border-neutral-500/20 py-2 text-sm"><span dir="ltr">{day.date}</span><span>{day.users} {tr('مستخدم','users')}</span><span>{day.views} {tr('مشاهدة','views')}</span></div>)}</div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-sm">{[['clicks_whatsapp','واتساب','WhatsApp'],['clicks_phone','اتصال','Phone'],['clicks_maps','خرائط','Maps']].map(([key,a,b])=><div className="border rounded-lg p-2" key={key}>{tr(a,b)}: {data.events['cityeve_'+key]||0}</div>)}</div>
      <h4 className="font-bold text-sm">{tr('مصادر الزيارات','Traffic sources')}</h4>
      {data.channels.map((item,i)=><div key={i} className="flex justify-between text-sm gap-2"><span dir="ltr">{item.source} / {item.medium}</span><span>{item.sessions}</span></div>)}
      <p className="text-xs opacity-70">{tr('آخر جلب للتقرير:','Report fetched:')} {new Date(data.updatedAt).toLocaleString(ar?'ar-EG':'en-GB',{timeZone:'Africa/Cairo'})}</p>
    </>}
  </section>;
}
