import type { ReactNode } from 'react';
import { BronzeProfile } from './BronzeProfile';
import { previewHost, bronzeLink } from './bronzePreview';
import { DemoPortrait, BronzeCard } from './EliteCards';
import { startVisit, viewSection } from './lib/eliteVisit';
import EliteCards, { GoldSample } from './EliteCards';
import ShareElite from './ShareElite';
import { useEffect, useRef, useState } from 'react';
import { ShieldCheck, Search, Star, MapPin, BadgeCheck, ChevronDown, Users, Building2, Mic, MicOff } from 'lucide-react';

const sectionIds = ['individuals', 'membership', 'organizations'];
function currentSection() {
  const hash = typeof window === 'undefined' ? '' : window.location.hash.slice(1);
  if(hash==='overview')return -2;
  return hash === 'venues' ? 0 : sectionIds.indexOf(hash);
}

const examples = [
  ['دار القمر','Dar El Qamar','الهرم، الجيزة','Haram, Giza','مطعم','Restaurant','photo-1517248135467-4c7edcad34c4',4.8,4.6,'شريك محلي','Local partner','P 1000001'],
  ['شرفة النيل','Nile Terrace','الزمالك، القاهرة','Zamalek, Cairo','كافيه','Café','photo-1442512595331-e89e73853f31',4.5,4.9,'شريك متعدد الفروع','Multi-branch partner','P 1000002'],
  ['ليالي البحر','Sea Nights','ستانلي، الإسكندرية','Stanley, Alexandria','قاعة حفلات','Music hall','photo-1516450360452-9312f5e86fc7',4.7,4.4,'شريك فعاليات','Events partner','P 1000003'],
  ['مجموعة النيل','Nile Group','القاهرة','Cairo','مؤسسة','Organization','photo-1497366754035-f200968a6e72',4.6,4.7,'شريك مؤسسي','Institutional partner','P 1000004'],
] as const;

type VoiceRecognition = { lang: string; interimResults: boolean; onresult: ((event: any) => void) | null; onerror: (() => void) | null; onend: (() => void) | null; start: () => void; stop: () => void; abort: () => void };

export default function ClubHome({ en, owner, pass, application, canFinish }: { canFinish:boolean; application:string; en: boolean; owner: boolean; pass?:ReactNode }) {
  const t = (ar:string, english:string) => en ? english : ar;
  const demo = previewHost && new URLSearchParams(location.search).get('demo') === 'bronze';
  useEffect(startVisit, []);
  const [query, search] = useState('');
  const [membershipPrompt, setMembershipPrompt] = useState('');
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState('');
  const voice = useRef<VoiceRecognition | null>(null);
  const VoiceAPI = typeof window === 'undefined' ? undefined : (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  useEffect(() => () => { voice.current?.abort(); voice.current = null; }, []);
  function searchByVoice() {
    if (voice.current) { voice.current.stop(); return; }
    if (!VoiceAPI) return;
    const recognition: VoiceRecognition = new VoiceAPI();
    voice.current = recognition;
    recognition.lang = en ? 'en-US' : 'ar-EG';
    recognition.interimResults = false;
    recognition.onresult = event => { search(event.results[0][0].transcript); setVoiceError(''); };
    recognition.onerror = () => setVoiceError(t('تعذر البحث الصوتي، تأكد من إذن الميكروفون وحاول تاني.','Voice search failed. Check microphone permission and try again.'));
    recognition.onend = () => { voice.current = null; setListening(false); };
    setVoiceError(''); setListening(true);
    try { recognition.start(); } catch { voice.current = null; setListening(false); setVoiceError(t('تعذر تشغيل البحث الصوتي.','Could not start voice search.')); }
  }
  const [section, choose] = useState(currentSection);
  useEffect(() => {
    function openSection() {
      choose(currentSection());
      window.scrollTo(0, 0);
    }
    window.addEventListener('hashchange', openSection);
    return () => window.removeEventListener('hashchange', openSection);
  }, []);
  const member=!!pass&&!demo;
  const cardUrl='/elite?view=bronze-application&lang='+(en?'en':'ar');
  const tab=member&&(section===-1||section===1)?0:section===-2?-1:section;
  const showStatus=section===-1&&!!application&&!demo;
  useEffect(()=>viewSection(tab),[tab]);
  function selectTab(index: number) {
    if(member&&index===1){location.assign(cardUrl);return}
    choose(index);
    window.history.replaceState(window.history.state, '', '#'+sectionIds[index]);
  }
  const normalize = (s:string) => s.toLowerCase().replace(/[إأآ]/g,'ا').replace(/ة/g,'ه').trim();
  const places = examples.filter(row => normalize([...row.slice(0,6), ...row.slice(9)].join(' ')).includes(normalize(query)));
  const tabs = [t('دليل الشركاء','Partner directory'),(member||demo)?t('عضويتي','My membership'):t('العضويات ومتابعة الطلبات','Memberships and existing applications')];
  const gold = 'text-[#efca81]';
  const linkStyle = 'inline-block py-2 font-bold text-[#f6d28a] underline decoration-[#efca81]/60 underline-offset-4 hover:text-white focus-visible:outline focus-visible:outline-offset-4';
  return <main dir={en?'ltr':'rtl'} lang={en?'en':'ar'} className="min-h-dvh bg-[#210912] text-[#fff8ec]">
    <header className="border-b border-white/15">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-5">
        <div dir="ltr" className="flex items-center gap-2 text-lg font-bold text-[#efca81] md:text-2xl"><ShieldCheck/> CityEve Elite</div>
        <button type="button" onClick={()=>selectTab(1)} className="rounded-xl border border-[#efca81]/50 bg-[#efca81]/10 px-4 py-2 text-center text-lg text-[#ffda88]">{member?t('عضويتي','My membership'):t('انتهى التقديم المجاني للبرونزية','Free Bronze applications have ended')}</button>
        {demo ? <button type="button" onClick={()=>{selectTab(1);window.scrollTo(0,0)}} className="flex items-center gap-2 text-[#ffda99]">
          <span className="relative size-12 overflow-hidden rounded-full border-[3px] border-[#da9564]"><DemoPortrait/></span>{t('ملفي الشخصي','My profile')}
        </button> : <ShareElite en={en} />}
      </div>
    </header>
    <div className="mx-auto max-w-6xl px-4 pb-16">
    {canFinish&&!showStatus && <a className="block bg-green-50 p-4 text-center font-bold text-green-950 underline" href={'/elite?view=bronze-application&lang='+(en?'en':'ar')}>
      {en?'Preliminary approval · Complete your details and review the charter':'تمت الموافقة المبدئية · استكمل بياناتك وراجع ميثاق العضوية'}
    </a>}
      {showStatus ? <section className="mx-auto mt-10 max-w-xl space-y-5 rounded-3xl border border-[#efca81]/30 bg-[#401222] px-5 py-9 text-center shadow-xl">
        <p className={gold}>{t('طلب العضوية البرونزية','Bronze membership application')}</p>
        <h1 className="text-2xl font-bold">{application==='submitted'?t('طلبك بانتظار الاعتماد النهائي','Awaiting final approval'):application==='pending'?t('طلبك قيد المراجعة','Your application is under review'):application==='initial'?t('تمت الموافقة المبدئية على طلبك','Preliminary approval granted'):t('بانتظار استكمال البيانات','Awaiting further details')}</h1>
        <a className="inline-block rounded-xl bg-[#efca81] px-6 py-3 font-bold text-[#290610]" href={cardUrl}>{['initial','incomplete'].includes(application)?t('استكمال البيانات','Complete details'):t('متابعة الطلب','View application')}</a>
        <a className={'block '+linkStyle} href="#overview">{t('استكشف CityEve Elite','Explore CityEve Elite')}</a>
      </section> : tab < 0 ? <>
      <nav aria-label={t('أهمية العضوية','Membership benefits')} className="mt-5 grid grid-cols-2 items-center gap-4 text-center">
        <a href="#individuals" className={linkStyle+' text-sm leading-7 md:text-base'}>{t('أهمية العضوية الشخصية للأفراد','Membership benefits for individuals')}</a>
        <a href="#organizations" className={linkStyle+' text-sm leading-7 md:text-base'}>{t('أهمية العضوية لأصحاب المؤسسات والأنشطة ومنظمي الفعاليات','Membership benefits for organization and business owners and event organizers')}</a>
      </nav>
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
          {t('أهمية العضوية لأصحاب المؤسسات والأنشطة ومنظمي الفعاليات','Membership benefits for organization and business owners and event organizers')}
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
        {member ? <div className="mx-auto block w-full max-w-[340px] rounded-2xl transition hover:-translate-y-1">
          {pass}
          <a href={cardUrl} className={'mt-3 block text-center text-sm font-bold '+gold}>{t('عرض العضوية','View membership')}</a>
        </div> : <button onClick={()=>selectTab(1)} className="mx-auto w-full max-w-[340px] rounded-2xl transition hover:-translate-y-1">
          {demo ? <BronzeCard en={en}/> : <GoldSample en={en}/>}
          <span className="mt-3 flex justify-between text-sm">{t('بطاقة تجريبية','Sample card')}<span className={gold}>{t('عرض العضوية','View membership')}</span></span>
        </button>}
      </section>}
      {tab!==2 && <nav className="flex justify-center gap-8 border-b border-white/15 sm:justify-start sm:gap-8">
        {tabs.map((name,i)=><button key={name} aria-pressed={tab===i} onClick={()=>selectTab(i)} className="scroll-mt-6 border-b-2 border-transparent px-1 py-4 text-sm font-bold text-white/75 aria-pressed:border-[#efca81] aria-pressed:text-[#efca81] md:text-lg">{name}</button>)}
      </nav>}
      {tab===0 && !owner ? <section className="my-7 space-y-3">
        <h2 className="text-xl font-bold text-[#efca81]">{t('دليل الشركاء قريبًا','Partner directory coming soon')}</h2>
        <p>{t('هتقدر تبحث باسم المكان أو المنطقة وتشوف تقييم الأعضاء وتقييم الإدارة قبل الزيارة.','Search by venue or area and compare member and management ratings before visiting.')}</p>
      </section> : tab===0 ? <>
        <div className="my-6 flex flex-wrap items-center justify-between gap-4">
          <h2 className="text-xl font-bold">{t('دليل الشركاء · بيانات تجريبية','Partner directory · Sample data')}</h2>
          <label className="flex w-full items-center gap-3 rounded-full border border-white/25 bg-white/5 px-4 py-3 focus-within:border-[#efca81] sm:max-w-sm"><Search size={20} className={gold}/><input type="search" value={query} onChange={e=>search(e.target.value)} aria-label={t('بحث الأماكن','Search venues')} placeholder={t('اسم المكان أو المنطقة','Venue or area')} className="min-w-0 flex-1 bg-transparent text-white outline-none placeholder:text-white/65"/>{VoiceAPI && <button type="button" onClick={searchByVoice} aria-label={listening?t('إيقاف البحث الصوتي','Stop voice search'):t('البحث بالصوت','Search by voice')} aria-pressed={listening} className="rounded-full p-2 text-[#efca81] hover:bg-white/10">{listening?<MicOff size={20}/>:<Mic size={20}/>}</button>}</label>
        </div>
        {voiceError && <p role="alert" className="mb-4 text-sm text-[#ffcfb7]">{voiceError}</p>}
        <div className="grid items-start gap-5 md:grid-cols-3">
          {places.map(([ar,name,area,city,type,kind,photo,club,members,partnerAr,partnerEn,partnerId])=><article key={name} className="overflow-hidden rounded-2xl border border-white/15 bg-[#371320]">
            <div className="h-40 bg-[#672336] bg-cover bg-center" style={{backgroundImage:'url(https://images.unsplash.com/'+photo+'?auto=format&fit=crop&w=800&q=80)'}}/>
            <div className="p-5">
              <h3 className="flex items-center gap-2 text-xl font-bold">{t(ar,name)}<BadgeCheck size={20} className={gold}/></h3>
              <p className="mt-1 text-sm font-semibold text-[#efca81]">{t(partnerAr,partnerEn)}</p><div className="mt-2"><span className="block text-xs text-white/75">{t('رقم العضوية','Membership number')}</span><bdi dir="ltr" className="mt-1 inline-block text-2xl font-bold tracking-wide text-[#ffda88] sm:text-3xl">{partnerId}</bdi></div>
              <p className="mt-2 flex items-center gap-1 text-sm text-white/75"><MapPin size={15}/>{t(area,city)} · {t(type,kind)}</p>
              <div className="my-4 grid grid-cols-2 border-y border-white/10 py-4">
                {[club,members].map((score,i)=><div key={i} className="text-sm">{i?t('تقييم الأعضاء','Members'):t('تقييم الإدارة','Elite review')}<strong className={'mt-1 flex items-center gap-2 text-xl '+gold}><Star size={16} fill="currentColor"/>{score}</strong></div>)}
              </div>
              <details><summary className="flex cursor-pointer list-none items-center justify-between text-sm">{t('مزيد من التفاصيل','More details')}<ChevronDown size={16}/></summary>
                <p className="mt-3 text-sm leading-7 text-white/75">{t('مراجعة الإدارة الشهرية تشمل النظافة وجودة الخدمة ووضوح الأسعار. تقييم الأعضاء يعكس تجربتهم بعد الزيارة.','Monthly reviews cover cleanliness, service and price transparency. Members rate their own visit.')}</p>
                <button type="button" onClick={()=>setMembershipPrompt(partnerId)} className="mt-4 w-full rounded-xl border border-[#efca81]/60 px-4 py-3 text-sm font-bold text-[#ffda88] hover:bg-white/10 focus-visible:outline focus-visible:outline-offset-4">{t('الدخول لصفحة المعلن','Visit partner page')}</button>
                {membershipPrompt===partnerId && <div role="status" className="mt-3 rounded-xl border border-[#efca81]/30 bg-[#210912] p-4 text-sm leading-7"><p>{demo?t('هذه العضوية للمعاينة فقط.','This membership is for preview only.'):t('الدخول لصفحة المعلن يتطلب عضوية شخصية في CityEve Elite.','A personal CityEve Elite membership is required to visit the partner page.')}</p><p className="mt-1 text-white/70">{t('صفحات الشركاء قيد التجهيز.','Partner pages are under development.')}</p><button type="button" onClick={()=>selectTab(1)} className={linkStyle}>{tabs[1]}</button></div>}
              </details>
            </div>
          </article>)}
        </div>
        {!places.length && <p className="py-8 text-center">{t('مفيش نتائج في الدليل التجريبي.','No matches in this sample directory.')} <button className="underline" onClick={()=>search('')}>{t('عرض الكل','Show all')}</button></p>}
      </> : tab===1 && demo ? <BronzeProfile en={en}/> : tab===1 ? <section className="mx-auto mt-6 max-w-4xl space-y-4 leading-8">
          <h2 className={'text-2xl font-bold '+gold}>{t('عضويتك الشخصية','Your personal membership')}</h2>
          <p>{t('قد تطلب بعض الأماكن رقم عضويتك عند الدخول. عند التحقق من عضويتك، قد يظهر للمكان فئة اشتراكك وصورتك الشخصية وتقييم إدارة CityEve Elite لك وتقييم المكان لك، لمساعدته على التأكد من هويتك وعضويتك.','Some venues may ask for your membership number on entry. When checking your membership, the venue may see your membership tier, photo, CityEve Elite management rating and venue rating to help verify your identity and membership.')}</p>
          {previewHost && owner && <a href={bronzeLink(en?'en':'ar')} className={linkStyle}>{t('معاينة ملف عضو برونزي','Preview a Bronze profile')}</a>}
          <EliteCards en={en}/>
          <p>{t('فئة عضويتك بتحدد الدعوات المتاحة ليك. تقييم الثقة ومراجعة الشكاوى مستقلين عن قيمة الاشتراك.','Your tier determines invitations. Trust ratings and complaint reviews are independent of your subscription.')}</p>
      </section> : <section className="mt-6 space-y-5">
        <div className="grid overflow-hidden rounded-3xl border border-[#efca81]/30 bg-gradient-to-bl from-[#702238] to-[#2e0b18] md:grid-cols-2">
          <div className="self-center p-6 lg:p-10">
            <p className={'mb-3 font-bold '+gold}>{t('عضوية المؤسسات ومنظّمي الفعاليات','Membership for venues and event organizers')}</p>
            <h1 className="text-3xl font-bold leading-relaxed lg:text-4xl lg:leading-relaxed">{t('ثقة ضيوفك بتبدأ قبل ما يوصلوا','Guest trust starts before arrival')}</h1>
            <p className="mt-4 leading-8 text-[#f9e3df]">{t('سواء بتدير مطعم أو بتنظّم حفلة، ضيوفك هيقدروا يتعرّفوا على نشاطك برقم عضويتك ويشوفوا تجارب اللي سبقوهم. وعند الدخول، فريقك هيقدر يتأكد من عضوية كل ضيف مع احترام خصوصيته.','Whether you run a restaurant or organize concerts, guests will be able to look you up by membership number and read about past visits. At the door, your team will be able to check each guest’s membership while respecting their privacy.')}</p>
          </div>
          <img src="/elite-jazz.webp" alt={t('فرقة جاز في حفل خاص','A jazz band at a private event')} className="aspect-video w-full object-cover md:h-full md:aspect-auto"/>
        </div>
        <section aria-label={t('بطاقة عضوية تجريبية للمؤسسات','Sample organization membership card')} className="grid items-center gap-6 rounded-3xl border border-[#efca81]/25 bg-[#37101d] p-6 md:grid-cols-2 md:p-8">
          <div>
            <p className={'text-sm font-bold '+gold}>{t('عضوية المؤسسات والمنظمين','Organizations & organizers')}</p>
            <h2 className="mt-2 text-2xl font-bold">{t('هوية واحدة لنشاطك','One identity for your business')}</h2>
            <p className="mt-3 leading-8 text-[#f9e3df]">{t('بطاقة تجريبية توضح شكل عضوية المكان أو منظّم الفعاليات داخل شبكة CityEve Elite.','A sample card illustrating a venue or event organizer membership in the CityEve Elite network.')}</p>
            <p className="mt-3 text-sm text-[#efca81]">{t('الاسم ورقم العضوية للتوضيح فقط.','The name and membership number are for illustration only.')}</p>
          </div>
          <div dir="ltr" className="relative isolate mx-auto aspect-[1.78] w-full max-w-[410px] overflow-hidden rounded-2xl border border-[#d2aa67] bg-[linear-gradient(130deg,#151a20,#303642_45%,#11151b)] p-[7%] text-left text-[#f0d19a] shadow-2xl [container-type:inline-size]">
            <div aria-hidden="true" className="absolute inset-[4%] rounded-xl border border-[#d2aa67]/35"/>
            <Building2 aria-hidden="true" strokeWidth={0.7} className="absolute -right-[2%] top-[15%] size-[42cqw] text-[#e6bd75]/15"/>
            <div className="relative flex h-full flex-col justify-between">
              <div className="flex items-center gap-2 font-serif text-[5.4cqw] font-semibold"><ShieldCheck className="size-[5cqw]"/>CityEve Elite</div>
              <div><p className="text-[3cqw] font-bold uppercase tracking-[.18em] text-[#d2aa67]">Venue &amp; Organizer</p><p className="mt-[2%] font-serif text-[6cqw]">{en?'Sample Organization':'مؤسسة تجريبية'}</p></div>
              <div className="flex items-end justify-between"><span className="font-mono text-[4cqw] tracking-[.12em]">ORG 000 001</span><span className="rounded-full border border-[#d2aa67]/60 px-[2.5cqw] py-[1cqw] text-[3cqw] font-bold">{en?'SAMPLE':'تجريبي'}</span></div>
            </div>
          </div>
        </section>
        <div className="grid gap-4 sm:grid-cols-2">
            {([
              [Star,t('سمعة مكانك من تجربة ضيوفك','Your venue through your guests’ eyes'),t('هيظهر تقييم الزوّار جنب مراجعة إدارة Elite المستقلة، عشان الضيف يقدر يقارن جودة الخدمة والنظافة والالتزام بالأسعار المعلنة.','Guest ratings will appear alongside an independent Elite review covering service, cleanliness and whether prices match what you advertise.')],
              [Users,t('اسمك كمنظّم يفضل معاك','Your reputation follows your events'),t('حتى لو كل حفلة في مكان مختلف، الجمهور هيقدر يبحث برقم عضويتك كمنظّم ويعرف مدى التزامك بالمواعيد والتفاصيل المعلنة.','Even when the venue changes, guests will be able to look up your organizer number and see how closely past events matched advertised times and details.')],
              [BadgeCheck,t('استقبال يحترم الخصوصية','Private check-in'),t('فريق الاستقبال هيطابق صورة الضيف برقم عضويته ويسجّل الزيارة من غير ما يطلب حساباته على مواقع التواصل.','Staff will match the guest’s photo to their membership number and record the visit without asking for social media profiles.')],
              [ShieldCheck,t('حق الرد للطرفين','Both sides get a say'),t('لو حصل خلاف، هتقدر ترفع بلاغ مرتبط بالزيارة. إدارة Elite هتراجع التفاصيل وتسمع منك ومن الضيف قبل ما تاخد قرار.','If a dispute arises, you’ll be able to report it against the visit. Elite will hear from you and the guest before making a decision.')],
            ] as const).map(([Icon,title,body],i)=><article key={i} className="rounded-2xl border border-white/10 bg-[#371320] p-5 sm:p-6">
              <span className={'mb-3 inline-flex rounded-xl bg-[#efca81]/10 p-3 '+gold}><Icon size={22}/></span>
              <h2 className={'text-lg font-bold '+gold}>{title}</h2>
              <p className="mt-2 text-sm leading-7 text-[#f9e3df]">{body}</p>
            </article>)}
          </div>
          <div className="grid gap-4 rounded-2xl border border-[#efca81]/25 bg-[#efca81]/5 p-5 sm:grid-cols-[1fr_auto] sm:items-center sm:p-6">
            <div>
              <h2 className={'text-lg font-bold '+gold}>{t('شراكة تبدأ بالمراجعة','A partnership starts with a review')}</h2>
              <p className="mt-1 text-sm leading-7 text-[#f9e3df]">{t('تخضع المؤسسات والمنظمون لمراجعة قبل الانضمام. تفاصيل الاشتراك والمزايا وآلية التقديم ستُعلن عند اكتمال التأسيس.','Organizations and event organizers are reviewed before joining. Membership details, benefits and application steps will be announced once the service is ready.')}</p>
            </div>
            <span className="whitespace-nowrap rounded-full border border-[#efca81]/40 px-4 py-2 text-sm font-bold text-[#ffda88]">{t('التفاصيل قريبًا','Details coming soon')}</span>
          </div>
      </section>}
      </>}
    </div>
  </main>;
}
