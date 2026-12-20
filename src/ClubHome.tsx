import ShareElite from './ShareElite';
import { useState } from 'react';
import { ShieldCheck, Search, Star, MapPin, BadgeCheck, ChevronDown, Crown } from 'lucide-react';

const examples = [
  ['دار القمر','Dar El Qamar','الهرم، الجيزة','Haram, Giza','مطعم','Restaurant','photo-1517248135467-4c7edcad34c4',4.8,4.6],
  ['شرفة النيل','Nile Terrace','الزمالك، القاهرة','Zamalek, Cairo','كافيه','Café','photo-1442512595331-e89e73853f31',4.5,4.9],
  ['ليالي البحر','Sea Nights','ستانلي، الإسكندرية','Stanley, Alexandria','قاعة حفلات','Music hall','photo-1516450360452-9312f5e86fc7',4.7,4.4],
] as const;

export default function ClubHome({ en, owner }: { en: boolean; owner: boolean }) {
  const t = (ar:string, english:string) => en ? english : ar;
  const [query, search] = useState('');
  const [tab, choose] = useState(0);
  const normalize = (s:string) => s.toLowerCase().replace(/[إأآ]/g,'ا').replace(/ة/g,'ه').trim();
  const places = examples.filter(row => normalize(row.slice(0,6).join(' ')).includes(normalize(query)));
  const tabs = [t('دليل الأماكن','Venues'),t('عضويتي','Membership'),t('شركاء CityEve Elite','Partners')];
  const gold = 'text-[#efca81]';
  return <main dir={en?'ltr':'rtl'} lang={en?'en':'ar'} className="min-h-dvh bg-[#210912] text-[#fff8ec]">
    <header className="border-b border-white/15">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-5">
        <div dir="ltr" className="flex items-center gap-2 text-lg font-bold text-[#efca81] md:text-2xl"><ShieldCheck/> CityEve Elite</div>
        <strong className="rounded-xl border border-[#efca81]/50 bg-[#efca81]/10 px-4 py-2 text-center text-lg text-[#ffda88]">{t('الموقع تحت التأسيس – قريبًا','Under construction – Coming soon')}</strong>
        <ShareElite en={en} />
      </div>
    </header>
    <div className="mx-auto max-w-6xl px-4 pb-16">
      <section className="my-6 grid items-center gap-7 rounded-3xl border border-[#edc56d]/25 bg-[radial-gradient(ellipse_at_top_left,#853349,#4b1023_60%,#350d19)] p-6 md:grid-cols-[1fr_340px] md:p-10">
        <div>
          <p className={'mb-3 text-sm '+gold}>{t('ثقة متبادلة بين الأعضاء والأماكن','Mutual trust between members and venues')}</p>
          <h1 className="text-3xl font-bold leading-snug md:text-5xl">{t('اعرف المكان قبل ما تروح','Know the venue before you go')}</h1>
          <p className="mt-4 max-w-lg leading-8 text-[#f9e3df]">{t('راجع تقييم الأعضاء وتقييم إدارة CityEve Elite كل واحد لوحده. وعند الدخول، المكان يقدر يتأكد من عضويتك من غير ما تطلب منه يراجع حساباتك الشخصية.','Compare member and Elite reviews. Venues can check your membership at the door without asking for your social profiles.')}</p>
        </div>
        <button onClick={()=>choose(1)} className="mx-auto flex aspect-[1.8] w-full max-w-[340px] flex-col justify-between rounded-2xl border border-[#f6d38d]/70 bg-[linear-gradient(125deg,#130f17,#392635_55%,#181018)] p-5 text-start shadow-xl transition hover:-translate-y-1">
          <span className={'flex items-center justify-between font-bold '+gold}><span dir="ltr">CityEve Elite</span><span className="flex items-center gap-2"><Crown size={19}/> VIP</span></span>
          <span dir="ltr" className="text-2xl tracking-[.2em] text-[#ffe1a8]">1 000 001</span>
          <span className="flex items-center justify-between text-sm">{t('بطاقة تجريبية','Sample card')}<span className={gold}>{t('عرض العضوية','View membership')}</span></span>
        </button>
      </section>
      <nav className="flex justify-between gap-1 border-b border-white/15 sm:justify-start sm:gap-8">
        {tabs.map((name,i)=><button key={name} aria-pressed={tab===i} onClick={()=>choose(i)} className="border-b-2 border-transparent px-1 py-4 text-sm font-bold text-white/75 aria-pressed:border-[#efca81] aria-pressed:text-[#efca81] md:text-lg">{name}</button>)}
      </nav>
      {tab===0 && !owner ? <section className="my-7 space-y-3">
        <h2 className="text-xl font-bold text-[#efca81]">{t('دليل الأماكن قريبًا','Venue directory coming soon')}</h2>
        <p>{t('هتقدر تبحث باسم المكان أو المنطقة وتشوف تقييم الأعضاء وتقييم الإدارة قبل الزيارة.','Search by venue or area and compare member and management ratings before visiting.')}</p>
      </section> : tab===0 ? <>
        <div className="my-6 flex flex-wrap items-center justify-between gap-4">
          <h2 className="text-xl font-bold">{t('دليل الأماكن · بيانات تجريبية','Venues · Sample data')}</h2>
          <label className="flex w-full items-center gap-3 rounded-full border border-white/25 bg-white/5 px-4 py-3 focus-within:border-[#efca81] sm:max-w-sm"><Search size={20} className={gold}/><input type="search" value={query} onChange={e=>search(e.target.value)} aria-label={t('بحث الأماكن','Search venues')} placeholder={t('اسم المكان أو المنطقة','Venue or area')} className="min-w-0 flex-1 bg-transparent text-white outline-none placeholder:text-white/65"/></label>
        </div>
        <div className="grid items-start gap-5 md:grid-cols-3">
          {places.map(([ar,name,area,city,type,kind,photo,club,members])=><article key={name} className="overflow-hidden rounded-2xl border border-white/15 bg-[#371320]">
            <div className="h-40 bg-[#672336] bg-cover bg-center" style={{backgroundImage:'url(https://images.unsplash.com/'+photo+'?auto=format&fit=crop&w=800&q=80)'}}/>
            <div className="p-5">
              <h3 className="flex items-center gap-2 text-xl font-bold">{t(ar,name)}<BadgeCheck size={20} className={gold}/></h3>
              <p className="mt-2 flex items-center gap-1 text-sm text-white/75"><MapPin size={15}/>{t(area,city)} · {t(type,kind)}</p>
              <div className="my-4 grid grid-cols-2 border-y border-white/10 py-4">
                {[club,members].map((score,i)=><div key={i} className="text-sm">{i?t('تقييم الأعضاء','Members'):t('تقييم الإدارة','Elite review')}<strong className={'mt-1 flex items-center gap-2 text-xl '+gold}><Star size={16} fill="currentColor"/>{score}</strong></div>)}
              </div>
              <details><summary className="flex cursor-pointer list-none items-center justify-between text-sm">{t('تفاصيل التقييم','Review details')}<ChevronDown size={16}/></summary>
                <p className="mt-3 text-sm leading-7 text-white/75">{t('مراجعة الإدارة الشهرية تشمل النظافة وجودة الخدمة ووضوح الأسعار. تقييم الأعضاء يعكس تجربتهم بعد الزيارة.','Monthly reviews cover cleanliness, service and price transparency. Members rate their own visit.')}</p>
              </details>
            </div>
          </article>)}
        </div>
        {!places.length && <p className="py-8 text-center">{t('مفيش نتائج في الدليل التجريبي.','No matches in this sample directory.')} <button className="underline" onClick={()=>search('')}>{t('عرض الكل','Show all')}</button></p>}
      </> : <section className="mt-6 max-w-3xl space-y-4 leading-8">
        <h2 className={'text-2xl font-bold '+gold}>{tab===1?t('عضويتك وسجل الزيارات','Membership and visits'):t('انضم بمكانك إلى CityEve Elite','Bring your venue to CityEve Elite')}</h2>
        {tab===1 ? <>
          <p>{t('عضوية CityEve Elite منفصلة عن حساب CityEve. الانضمام يتطلب اسمك الحقيقي وصورة شخصية حديثة. عند الدخول، يطابق موظف المكان صورتك برقم العضوية.','Elite membership requires a real name and recent photo, separate from your CityEve account. Staff check your photo against your membership number.')}</p>
          <p>{t('العضويات مجانية ومميزة وVIP. فئة الاشتراك بتحدد الدعوات المتاحة، ومش بتأثر على مراجعة الشكاوى.','Free, Premium and VIP tiers determine invitations. Every complaint gets the same review regardless of tier.')}</p>
        </> : <>
          <p>{t('بعد مراجعة المكان وتفعيل اشتراكه، يقدر فريق الاستقبال يتحقق من العضوية ويسجّل الزيارة. العضو يقيّم المكان، والمكان يقدر يرفع بلاغ مرتبط بالزيارة للإدارة.','Once the venue is approved and subscribed, staff can verify memberships and record visits. Members review the venue and staff can submit a visit-specific report.')}</p>
          <p>{t('الإدارة بتراجع البلاغ وبتسمع رد الطرفين قبل اتخاذ قرار.','CityEve Elite reviews reports and hears both sides before deciding.')}</p>
        </>}
        <button onClick={()=>choose(0)} className="rounded-full bg-[#ffe4a8] px-5 py-2 font-bold text-[#490d19]">{tabs[0]}</button>
      </section>}
      <a href="/" className="mt-8 inline-block text-[#efca81] underline">{t('العودة إلى CityEve','Back to CityEve')}</a>
    </div>
  </main>;
}
