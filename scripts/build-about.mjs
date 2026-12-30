import {writeFileSync, readFileSync} from 'node:fs';

const site='https://cityeve.online';
const logo='https://res.cloudinary.com/dynasmcaj/image/upload/fbyjfjq8equle5pl7kwz.png';
const card='https://res.cloudinary.com/dynasmcaj/image/upload/c_crop,w_976,h_976,g_center,r_270/c_scale,w_510/b_rgb:470b19,c_lpad,w_1200,h_630,g_center,f_jpg,q_94/v1796048160/t2coozvquwt2o2fmx5d3.jpg';
const categories=[
 ['parties','الحفلات والسهرات','Parties & nightlife','موسيقى حية وسهرات شرقية ولاتينية، من السالسا للباتشاتا.','Live music, Egyptian nights, salsa and bachata.','M9 18V5l12-3v13M9 5v4l12-3M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0M21 15a3 3 0 1 1-6 0 3 3 0 0 1 6 0'],
 ['trips','الرحلات والمعسكرات','Trips & camps','رحلات اليوم الواحد والسفاري والتخييم والمهرجانات.','Day trips, desert safaris, camping and festivals.','M12 22s8-8 8-13a8 8 0 1 0-16 0c0 5 8 13 8 13ZM15 9a3 3 0 1 1-6 0 3 3 0 1 1 6 0'],
 ['courses','الكورسات وورش العمل','Courses & workshops','تعلّم الرقص أو الموسيقى واكتشف ورش الفنون واللياقة.','Learn dance or music, or find art and fitness classes.','M2 8l10-5 10 5-10 5ZM6 10v7q6 5 12 0v-7M22 8v8'],
 ['exhibitions','المعارض والمؤتمرات','Exhibitions & conferences','معارض فنية وتجارية ولقاءات مهنية ومؤتمرات.','Art exhibitions, trade shows and professional meetups.','M3 9l9-6 9 6ZM5 12v6m5-6v6m4-6v6m5-6v6M2 21h20'],
 ['services','خدمات الفعاليات','Event services','ابحث عن قاعة أو فريق تصوير أو تجهيزات صوت وإضاءة وضيافة.','Find venues, photographers, sound, lighting and catering.','M3 7h5l2-3h4l2 3h5v13H3ZM16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0'],
 ['jobs','فرص العمل','Event jobs','فرص للفنانين والمدربين وفرق التنظيم والتسويق والتقنيين.','Roles for artists, instructors, organisers, marketers and technicians.','M3 7h18v13H3ZM8 7V4h8v3M3 12q9 5 18 0M12 13v3']
];
const questions=[
 ['ما هو موقع سيتي إيف؟','What is CityEve?','دليل للفعاليات في مصر يجمع الجمهور والمنظمين وأصحاب الأماكن ومقدمي الخدمات في مكان واحد.','An events guide for Egypt connecting guests, organisers, venues and service providers.'],
 ['هل استخدام سيتي إيف مجاني؟','Is CityEve free to use?','تصفح الإعلانات مجاني. لكل فعالية شروطها وسعرها، وللمنظمين خيارات نشر حسب المتاح.','Browsing is free. Each event has its own terms and price. Listing options vary.'],
 ['إزاي أعرف حفلات القاهرة اليوم؟','How do I find concerts in Cairo today?','من الرئيسية اختار «حفلات وسهرات»، ثم «اليوم»، وحدّد القاهرة من «المحافظة / المنطقة».','On the home page, select parties, filter by today and choose Cairo in the area filter.'],
 ['فين ألاقي مواعيد السهرات في مصر؟','Where can I check nightlife dates in Egypt?','افتح قسم الحفلات والسهرات وراجع تاريخ كل إعلان ومكانه. تقدر كمان تصفّي النتائج من الرئيسية حسب الأسبوع أو الشهر.','Check dates and venues in Parties & nightlife. Use the home page to filter by week or month.'],
 ['إزاي أحجز حفلة؟','How do I book?','لو زر «احجز الآن» متاح، اتبع التعليمات وأرفق إيصال الدفع لو مطلوب. إرسال الطلب مش تأكيد للحجز. لو مفيش زر حجز، راجع طريقة التواصل في الإعلان.','Use Book now when available and attach proof of payment if requested. A request does not confirm your booking. Otherwise follow the contact instructions in the listing.'],
 ['إزاي أتواصل مع المنظم؟','How can I contact an organiser?','استخدم زر الاتصال أو واتساب حسب المتاح في الإعلان. ممكن يُطلب منك تسجيل الدخول.','Use the call or WhatsApp button when provided. You may need to sign in.'],
 ['إزاي أعلن عن حفلتي أو رحلتي؟','How can I list a party or trip?','سجّل دخولك واضغط على «أضف فعاليتك». اختار نوع الإعلان المتاح، وأضف التفاصيل والصور ثم أرسل الإعلان للمراجعة.','Sign in, choose Add your event, select an available listing type, add details and images, then submit for review.'],
 ['هل أقدر أعلن عن كورس أو معرض؟','Can I list a course or exhibition?','أيوه، اختار القسم المناسب ووضّح الموعد والمكان وطريقة الاشتراك.','Yes. Choose the relevant category and include the date, venue and registration details.'],
 ['هل لازم أحمّل تطبيق؟','Do I need to download an app?','تقدر تفتح سيتي إيف مباشرة من متصفح الموبايل أو الكمبيوتر.','Open CityEve in your mobile or desktop browser.'],
 ['ما هي عضوية سيتي إيف إيليت؟','What is CityEve Elite membership?','عضوية مرتبطة بهوية موثّقة هدفها تسهيل التعارف والتحقق المتبادل بين الأعضاء والأماكن المشاركة. تقديم الطلب لا يعني قبوله.','An identity-verified membership designed to support mutual checks between members and participating venues. Applications are subject to approval.'],
 ['إزاي بتتم مراجعة الإعلانات؟','How are listings reviewed?','الإدارة بتراجع الإعلان قبل الموافقة على نشره. راجع تفاصيل الحجز والإلغاء مع المنظم قبل الدفع.','The team reviews submissions before publication. Check booking and cancellation terms with the organiser before paying.']
];
const privacy=readFileSync('scripts/about-privacy.json','utf8');
for(const lang of ['ar','en']){
 const en=lang==='en', t=(a,b)=>en?b:a, q=en?'?lang=en':'', url=site+'/about'+q;
 const title=t('ما هو سيتي إيف؟ | CityEve – دليل الحفلات والرحلات في مصر','What is CityEve? | Parties, trips and events in Egypt');
 const desc=t('سيتي إيف (CityEve) دليل الحفلات والسهرات والرحلات والفعاليات في مصر. اعرف المواعيد والأماكن وطرق الحجز، أو انشر فعاليتك بنفسك.','CityEve is a guide to parties, nightlife, trips and events in Egypt. Find dates, venues and booking options or list your own event.');
 const home='/?lang='+lang, add=home+'&amp;action=create-ad', elite='/elite?lang='+lang;
 const privacyText=JSON.parse(privacy)[lang];
 const data={'@context':'https://schema.org','@graph':[
 {'@type':'AboutPage',url,name:title,description:desc,inLanguage:lang,about:{'@id':site+'/#organization'},isPartOf:{'@type':'WebSite',name:'CityEve',url:site+'/'}},
 {'@type':'Organization','@id':site+'/#organization',name:'CityEve',alternateName:['سيتي إيف','City Eve','سيتي ايف'],url:site,logo}
 ]};
 const icon=d=>`<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="${d}"/></svg>`;
 const arrow=t('←','→');
 const html=`<!doctype html>
<html lang="${lang}" dir="${t('rtl','ltr')}"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><meta name="description" content="${desc}">
<link rel="icon" href="${logo}"><link rel="canonical" href="${url}">
<link rel="alternate" hreflang="ar" href="${site}/about"><link rel="alternate" hreflang="en" href="${site}/about?lang=en"><link rel="alternate" hreflang="x-default" href="${site}/about">
<meta property="og:site_name" content="CityEve"><meta property="og:type" content="website"><meta property="og:url" content="${url}">
<meta property="og:title" content="${title}"><meta property="og:description" content="${desc}"><meta property="og:image" content="${card}"><meta property="og:image:alt" content="CityEve · سيتي إيف">
<meta name="twitter:card" content="summary_large_image">
<script type="application/ld+json">${JSON.stringify(data)}</script>
<script>
function applyTheme(mode){
 document.documentElement.dataset.theme=mode==='system'?(matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light'):mode;
}
try{applyTheme(localStorage.getItem('dwm_theme_v1')||'dark')}catch{applyTheme('system')}
</script>
<style>${readFileSync('scripts/about.css','utf8')}</style></head>
<body><header><nav><a class="brand" href="${home}"><img width="38" height="38" alt="" src="${logo}">CityEve</a>
<a href="${home}" class="back">${t('الرئيسية','Home')}</a>
<a href="${t('/about?lang=en','/about')}" lang="${t('en','ar')}">${t('English','العربية')}</a>
<button hidden id="mode" aria-label="${t('الوضع الليلي','Dark mode')}">${icon('M21 13A9 9 0 1 1 11 3a8 8 0 0 0 10 10Z')}</button></nav></header>
<main><section class="hero">
<div><small>${t('دليلك للفعاليات في مصر','Your guide to events in Egypt')}</small>
<h1>${t('ما هو سيتي إيف؟','What is CityEve?')}</h1><p>${desc}</p>
<div class="actions"><a class="primary" href="${home}&amp;category=all">${t('اكتشف الفعاليات','Explore events')} ${arrow}</a><a href="${add}">${t('أضف فعاليتك','Add your event')}</a></div></div>
<div class="art" aria-hidden="true"><div class="ticket"><b>CityEve</b><i>✦</i><span>EGYPT &nbsp; • &nbsp; EVENTS</span></div></div></section>
<section><h2>${t('بتدور على إيه؟','What are you looking for?')}</h2>
<div class="grid">${categories.map(([slug,ar,eng,a,b,d])=>`<a href="/categories/${slug}.html${q}">${icon(d)}<strong>${t(ar,eng)} <span>${arrow}</span></strong><p>${t(a,b)}</p></a>`).join('')}</div></section>
<section class="pair"><article><small>${t('للمنظّمين','For organisers')}</small>
<h2>${t('انشر فعاليتك بنفسك','List your own event')}</h2>
<p>${t('اختار نوع الإعلان، وضيف الصور والموعد والموقع ووسائل التواصل. لو الإعلان المجاني متاح هتلاقيه ضمن الاختيارات. بعد مراجعة الإدارة وموافقتها، هيظهر إعلانك للجمهور.','Choose a listing type and add photos, dates, location and contact details. Free listings appear among the options when available. Your event goes live after review and approval.')}</p>
<p>${t('مع الحجز الإلكتروني، تقدر تراجع طلبات الحجز وإيصالات الدفع وتحدّد صلاحيات فريق الدخول للتحقق من التذاكر باستخدام رمز QR.','With online booking, you can review requests and receipts and assign staff permissions for QR ticket checks.')}</p>
<a href="${add}">${t('أضف فعاليتك الآن','Add your event')} ${arrow}</a></article>
<article class="elite"><small>${t('للأعضاء والأماكن','For members and venues')}</small><h2 dir="ltr">CityEve Elite</h2>
<p>${t('الثقة بتبدأ من الطرفين. هدف عضوية سيتي إيف إيليت إن المكان يقدر يتحقق من عضوية ضيفه، والعضو يقدر يتعرّف على الأماكن المعتمدة قبل الزيارة.','Trust goes both ways. CityEve Elite aims to help venues verify a guest’s membership and help members identify approved venues before visiting.')}</p>
<p>${t('اعرف خطوات التقديم ومراجعة الهوية قبل إرسال طلب العضوية.','Read how applications and identity checks work before applying.')}</p>
<a href="${elite}">${t('اكتشف CityEve Elite','Explore CityEve Elite')} ${arrow}</a></article></section>
<section><h2>${t('الأسئلة الشائعة','Frequently asked questions')}</h2>
${[...questions.map(([a,b,c,d])=>[t(a,b),t(c,d)]),privacyText].map(([label,...answers],i)=>`<details${i===questions.length?' id="privacy"':''}><summary>${label}</summary>${answers.map(p=>'<p>'+p+'</p>').join('')}</details>`).join('')}</section>
<footer><a href="${home}">${t('العودة للرئيسية','Back to home')} ${arrow}</a><a href="#privacy">${privacyText[0]}</a></footer></main>
<script>
const mode=document.getElementById('mode');
const sync=()=>mode.setAttribute('aria-pressed',String(document.documentElement.dataset.theme==='dark'));
mode.hidden=false;sync();
mode.onclick=()=>{const next=document.documentElement.dataset.theme==='dark'?'light':'dark';applyTheme(next);sync();try{localStorage.setItem('dwm_theme_v1',next)}catch{}};
function privacyLink(){if(location.hash==='#privacy')document.getElementById('privacy').open=true}
addEventListener('hashchange',privacyLink);privacyLink();
</script></body></html>`;
 writeFileSync('dist/about-'+lang+'.html',html);
}
