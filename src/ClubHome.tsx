import ShareElite from './ShareElite';
import { useEffect, useState } from 'react';
import { ShieldCheck, Search, Star, MapPin, BadgeCheck, ChevronDown, Crown } from 'lucide-react';

const sectionIds = ['individuals', 'membership', 'organizations'];
function currentSection() {
  const hash = typeof window === 'undefined' ? '' : window.location.hash.slice(1);
  return hash === 'venues' ? 0 : sectionIds.indexOf(hash);
}

const examples = [
  ['دار القمر','Dar El Qamar','الهرم، الجيزة','Haram, Giza','مطعم','Restaurant','photo-1517248135467-4c7edcad34c4',4.8,4.6],
  ['شرفة النيل','Nile Terrace','الزمالك، القاهرة','Zamalek, Cairo','كافيه','Café','photo-1442512595331-e89e73853f31',4.5,4.9],
  ['ليالي البحر','Sea Nights','ستانلي، الإسكندرية','Stanley, Alexandria','قاعة حفلات','Music hall','photo-1516450360452-9312f5e86fc7',4.7,4.4],
] as const;

export default function ClubHome({ en, owner }: { en: boolean; owner: boolean }) {
  const t = (ar:string, english:string) => en ? english : ar;
  const [query, search] = useState('');
  const [tab, choose] = useState(currentSection);
  useEffect(() => {
    function openSection() {
      choose(currentSection());
      window.scrollTo(0, 0);
    }
    window.addEventListener('hashchange', openSection);
    return () => window.removeEventListener('hashchange', openSection);
  }, []);
  function selectTab(index: number) {
    choose(index);
    window.history.replaceState(window.history.state, '', '#'+sectionIds[index]);
  }
  const normalize = (s:string) => s.toLowerCase().replace(/[إأآ]/g,'ا').replace(/ة/g,'ه').trim();
  const places = examples.filter(row => normalize(row.slice(0,6).join(' ')).includes(normalize(query)));
  const tabs = [t('دليل الأماكن','Venues'),t('عضويتي','Membership'),t('شركاء CityEve Elite','Partners')];
  const gold = 'text-[#efca81]';
  const linkStyle = 'inline-block py-2 font-bold text-[#f6d28a] underline decoration-[#efca81]/60 underline-offset-4 hover:text-white focus-visible:outline focus-visible:outline-offset-4';
  return <main dir={en?'ltr':'rtl'} lang={en?'en':'ar'} className="min-h-dvh bg-[#210912] text-[#fff8ec]">
    <header className="border-b border-white/15">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-5">
        <div dir="ltr" className="flex items-center gap-2 text-lg font-bold text-[#efca81] md:text-2xl"><ShieldCheck/> CityEve Elite</div>
        <strong className="rounded-xl border border-[#efca81]/50 bg-[#efca81]/10 px-4 py-2 text-center text-lg text-[#ffda88]">{t('الموقع تحت التأسيس – قريبًا','Under construction – Coming soon')}</strong>
        <ShareElite en={en} />
      </div>
    </header>
    <div className="mx-auto max-w-6xl px-4 pb-16">
      {tab < 0 ? <>
      <section className="my-7 grid overflow-hidden rounded-3xl border border-[#efca81]/30 bg-gradient-to-bl from-[#64192c] to-[#300c18] md:grid-cols-2">
        <div className="self-center p-6 lg:p-10">
          <p className={'mb-4 flex items-center gap-3 font-bold '+gold}><span className="h-px w-10 bg-current"/>{t('قريبًا في مصر','Coming soon to Egypt')}</p>
          <h1 className="text-3xl font-bold leading-relaxed lg:text-4xl lg:leading-relaxed">{t('عضوية واحدة','One membership')}<br/><span className={gold}>{t('ثقة متبادلة أينما ذهبت','Mutual trust wherever you go')}</span></h1>
          <p className="mt-4 leading-8 text-[#f9e3df]">{t('تخيّل إنك بتحجز في مطعم أو حفلة خاصة، وبدل ما تبعت حسابك على فيسبوك أو إنستجرام، المكان يطلب رقم عضويتك. وإنت كمان تقدر تتأكد من المكان قبل ما تحجز. ده المستقبل اللي بنبنيه في CityEve Elite.','Imagine booking a table or a private event with your membership number instead of sharing your Facebook or Instagram profile. You can check the venue before you book, too. That’s what we’re building at CityEve Elite.')}</p>
        </div>
        <img src="/elite-nile.webp" width="602" height="416" alt={t('مطعم على النيل عند الغروب','A riverside restaurant on the Nile at dusk')} className="h-full w-full object-cover"/>
      </section>
      <div className="grid gap-5 md:grid-cols-6">
        {[
          ['identity',t('عضويتك تعرّف بيك','Your number, your privacy'),t('رقمك الشخصي هيرتبط بهويتك الموثّقة. عند الدخول، هيقدر فريق الاستقبال في المكان الشريك يطابق صورتك مع عضويتك من غير ما يطّلع على حساباتك الشخصية.','Your number will link to your verified identity. Partner staff will be able to match your photo to your membership without browsing your social profiles.')],
          ['reviews',t('الثقة في الاتجاهين','Trust goes both ways'),t('ابحث باسم المكان أو برقم عضوية المطعم أو منظّم الحفلة. هتشوف تقييم إدارة CityEve Elite المستقل جنب تقييمات الزوار السابقين، وتعرف مستوى الخدمة والنظافة ومدى الالتزام بالأسعار المعلنة ومصداقية المنظّم.','Look up a venue by name or enter a restaurant or organizer’s membership number. Compare independent Elite assessments with past guests’ reviews of service, cleanliness, advertised prices and organizer reliability.')],
          ['world',t('رقم عضوية واحد بلا حدود','One number across borders'),t('رؤيتنا إن نفس رقم عضويتك يفضل معاك في مصر وأي بلد تزوره، طالما المكان أو منظّم الحفلة من شركاء CityEve Elite.','Our goal is for the same number to work in Egypt and anywhere you travel with a CityEve Elite partner venue or organizer.')],
          ['jazz',t('امتيازات تليق بعضويتك','Invitations for your tier'),t('هتقدر تكتشف أماكن شريكة جديدة وتوصلك دعوات خاصة لحفلات وفعاليات مخصّصة لفئة عضويتك.','Discover new partner venues and receive private invitations to concerts and events for your membership tier.')],
          ['trust',t('الثقة لا تُشترى','Trust is earned'),t('لو حصلت مشكلة، الإدارة هتراجع الشكوى. استمرار العضوية هيعتمد على الالتزام والاحترام، سواء للأفراد أو الأماكن، مهما كانت قيمة الاشتراك.','If an issue arises, our team will hear both sides. Members and venues must uphold the same standards of respect regardless of how much they pay.')],
        ].map(([photo,title,body],i)=><article key={photo} className={'overflow-hidden rounded-3xl border border-[#efca81]/20 bg-[#37101d] '+(i<2?'md:col-span-3':'md:col-span-2')}>
          <img src={'/elite-'+photo+'.webp'} width="602" height="416" alt="" loading="lazy" className="aspect-[1.65] w-full object-cover"/>
          <div className="p-6">
            <h2 className={'flex items-center gap-3 text-xl font-bold '+gold}><span aria-hidden="true" className="font-serif text-base italic opacity-75">0{i+1}</span>{title}</h2>
            <p className="mt-3 leading-8 text-[#f9e3df]">{body}</p>
          </div>
        </article>)}
      </div>
      <div className="my-8 grid grid-cols-2 items-center gap-x-4 gap-y-3 text-center md:grid-cols-[1fr_auto_1fr] md:gap-x-6">
        <a href="#individuals" className={linkStyle+' text-sm leading-7 md:text-base'}>
          {t('أهمية العضوية الشخصية للأفراد','Membership benefits for individuals')}
        </a>
        <div className="order-first col-span-2 md:order-none md:col-span-1">
          <p dir="ltr" className={'font-serif text-3xl '+gold}>CityEve Elite</p>
          <p className="mt-2 text-lg">{t('مستقبل الثقة بين الأشخاص والأماكن','The future of trust between people and venues')}</p>
          <div className="flex flex-wrap items-center justify-center gap-x-2 text-sm sm:text-base">
            <strong className={gold}>{t('قريبًا في مصر','Coming soon to Egypt')}</strong>
            <span aria-hidden="true" className={gold}>–</span>
            <a href="/" className={linkStyle}>{t('العودة إلى CityEve','Back to CityEve')}</a>
          </div>
        </div>
        <a href="#organizations" className={linkStyle+' text-sm leading-7 md:text-base'}>
          {t('أهمية العضوية للمؤسسات ومنظمي الفعاليات','Membership benefits for organizations and event organizers')}
        </a>
      </div>
      </> : <>
      <a href="#overview" className={linkStyle+' mt-4'}>{t('العودة إلى CityEve Elite','Back to CityEve Elite')}</a>
      {tab===0 && <section className="my-6 grid items-center gap-7 rounded-3xl border border-[#edc56d]/25 bg-[radial-gradient(ellipse_at_top_left,#853349,#4b1023_60%,#350d19)] p-4 sm:p-6 md:grid-cols-[1fr_340px] md:p-10">
        <div>
          <p className={'mb-3 text-sm '+gold}>{t('ثقة متبادلة بين الأعضاء والأماكن','Mutual trust between members and venues')}</p>
          <h1 className="text-3xl font-bold leading-snug md:text-5xl">{t('اعرف المكان قبل ما تروح','Know the venue before you go')}</h1>
          <p className="mt-4 max-w-lg leading-8 text-[#f9e3df]">{t('راجع تقييم الأعضاء وتقييم إدارة CityEve Elite كل واحد لوحده. وعند الدخول، المكان يقدر يتأكد من عضويتك من غير ما تطلب منه يراجع حساباتك الشخصية.','Compare member and Elite reviews. Venues can check your membership at the door without asking for your social profiles.')}</p>
        </div>
        <button onClick={()=>selectTab(1)} className="mx-auto flex aspect-[1.8] w-full max-w-[340px] flex-col justify-between rounded-2xl border border-[#f6d38d]/70 bg-[linear-gradient(125deg,#130f17,#392635_55%,#181018)] p-3 sm:p-5 text-start shadow-xl transition hover:-translate-y-1">
          <span className={'flex items-center justify-between font-bold '+gold}><span dir="ltr">CityEve Elite</span><span className="flex items-center gap-2"><Crown size={19}/> VIP</span></span>
          <span dir="ltr" className="text-2xl tracking-[.2em] text-[#ffe1a8]">1 000 001</span>
          <span className="flex items-center justify-between gap-2 text-xs sm:text-sm">{t('بطاقة تجريبية','Sample card')}<span className={gold}>{t('عرض العضوية','View membership')}</span></span>
        </button>
      </section>}
      <nav className="flex justify-between gap-1 border-b border-white/15 sm:justify-start sm:gap-8">
        {tabs.map((name,i)=><button key={name} aria-pressed={tab===i} onClick={()=>selectTab(i)} className="scroll-mt-6 border-b-2 border-transparent px-1 py-4 text-sm font-bold text-white/75 aria-pressed:border-[#efca81] aria-pressed:text-[#efca81] md:text-lg">{name}</button>)}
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
        <div className="mx-auto flex aspect-[1.8] w-full max-w-[340px] flex-col justify-between rounded-2xl border border-[#f6d38d]/70 bg-[linear-gradient(125deg,#130f17,#392635_55%,#181018)] p-5 text-start shadow-xl">
          <span className={'flex items-center justify-between font-bold '+gold}><span dir="ltr">CityEve Elite</span><span className="flex items-center gap-2"><Crown size={19}/> VIP</span></span>
          <span dir="ltr" className="text-2xl tracking-[.2em] text-[#ffe1a8]">1 000 001</span>
          <span className="flex items-center justify-between text-sm">{t('بطاقة تجريبية','Sample card')}</span>
        </div>
          <p>{t('عضوية CityEve Elite منفصلة عن حساب CityEve. الانضمام يتطلب اسمك الحقيقي وصورة شخصية حديثة. عند الدخول، يطابق موظف المكان صورتك برقم العضوية.','Elite membership requires a real name and recent photo, separate from your CityEve account. Staff check your photo against your membership number.')}</p>
          <p>{t('العضويات مجانية ومميزة وVIP. فئة الاشتراك بتحدد الدعوات المتاحة، ومش بتأثر على مراجعة الشكاوى.','Free, Premium and VIP tiers determine invitations. Every complaint gets the same review regardless of tier.')}</p>
        </> : <>
          <p>{t('بعد مراجعة المكان وتفعيل اشتراكه، يقدر فريق الاستقبال يتحقق من العضوية ويسجّل الزيارة. العضو يقيّم المكان، والمكان يقدر يرفع بلاغ مرتبط بالزيارة للإدارة.','Once the venue is approved and subscribed, staff can verify memberships and record visits. Members review the venue and staff can submit a visit-specific report.')}</p>
          <p>{t('الإدارة بتراجع البلاغ وبتسمع رد الطرفين قبل اتخاذ قرار.','CityEve Elite reviews reports and hears both sides before deciding.')}</p>
        </>}
        <button onClick={()=>selectTab(0)} className="rounded-full bg-[#ffe4a8] px-5 py-2 font-bold text-[#490d19]">{tabs[0]}</button>
      </section>}
      </>}
    </div>
  </main>;
}
