import {useRef,useState,type ComponentType} from 'react';
import {Scanner} from '@yudiel/react-qr-scanner';
import {ScanLine,BadgeCheck} from 'lucide-react';
import {Scores,VenueReviews} from './MemberProfile';
import {choices} from '../shared/bronzeCharter.js';
import {parties} from '../shared/bronzeFields.js';

type Member={
  id:string;number:number;ar:string;en:string;status:string;verified:boolean;photo:boolean;tier:string;
  joined:number;expiresAt:number;phone:string;years?:number;gender:string;country:string;social:string;
  job:string;governorate:string;area:string;interests:string[];
  scores:{venues:number;count:number;scores:number[]}|null;
};
type Props={en:boolean;request:(action:string,body?:object,after?:string)=>Promise<any>;
  Portrait:ComponentType<{id:string;en:boolean}>};
const blank=()=>Array<string>(8).fill('');
const digits=(s:string)=>s.replace(/[٠-٩۰-۹]/g,d=>String(d.charCodeAt(0)%16)).replace(/[\s-]/g,'');
const primary='min-h-12 rounded-xl bg-[#50152b] px-4 py-3 font-bold text-white disabled:opacity-50';
const panel='min-w-0 space-y-4 rounded-2xl border border-amber-800/20 bg-white p-4 text-[#351623] shadow-sm sm:p-6';

export default function MemberLookup({en,request,Portrait}:Props){
  const t=(ar:string,english:string)=>en?english:ar;
  const [boxes,set]=useState(blank),[camera,scan]=useState(false),[member,display]=useState<Member>();
  const [busy,wait]=useState(false),[error,fail]=useState('');
  const inputs=useRef<(HTMLInputElement|null)[]>([]),locked=useRef(false);
  const top=useRef<HTMLDivElement>(null);
  const focus=(i:number)=>{inputs.current[i]?.focus();inputs.current[i]?.select()};
  const reveal=()=>requestAnimationFrame(()=>top.current?.scrollIntoView({block:'start'}));
  async function find(number:string,key?:string){
    if(locked.current)return;
    locked.current=true;scan(false);wait(true);fail('');
    try{
      const result=await request('memberLookup',{number,key});
      display(result);reveal();
    }catch(e:any){
      fail(e.message==='404'?t('لم نجد عضوية مطابقة. راجع الرقم أو امسح البطاقة مرة أخرى.','No matching membership. Check the number or scan again.'):
        ['403','401'].includes(e.message)?t('سجّل الدخول بحساب الإدارة.','Sign in as an administrator.'):t('تعذر البحث. تحقق من الاتصال وأعد المحاولة.','Lookup failed. Check your connection and retry.'));
    }finally{locked.current=false;wait(false)}
  }
  function read(raw:string){
    if(locked.current)return;
    const value=digits(raw);
    if(/^\d{8,15}$/.test(value)){void find(value);return}
    try{
      const url=new URL(raw);
      const parts=/^#(\d{8,15})\.([a-f0-9-]{36})$/i.exec(url.hash);
      if(url.origin===location.origin&&url.pathname==='/elite'&&url.searchParams.get('view')==='verify'&&parts){
        void find(parts[1],parts[2]);return;
      }
    }catch{/* Never navigate to scanned content. */}
    scan(false);fail(t('الرمز غير صالح. استخدم بطاقة CityEve Elite.','Invalid code. Scan a CityEve Elite card.'));
  }
  function fill(index:number,raw:string){
    if(locked.current)return;
    const value=digits(raw);
    if(!/^\d{0,8}$/.test(value)){fail(t('أدخل ٨ أرقام فقط.','Enter exactly 8 digits.'));return}
    const start=value.length===8?0:index;
    if(start+value.length>8)return;
    const next=boxes.slice();fail('');
    if(!value)next[start]='';
    else [...value].forEach((n,i)=>{next[start+i]=n});
    set(next);
    if(next.every(Boolean)){void find(next.join(''));return}
    if(value)focus(start+value.length<8?start+value.length:next.indexOf(''));
  }
  const date=(at:number)=>at?new Date(at).toLocaleDateString(en?'en-GB':'ar-EG',{timeZone:'Africa/Cairo'}):'—';
  const active=member?.status==='approved'&&member.expiresAt>Date.now();
  return <div ref={top} dir={en?'ltr':'rtl'} className="min-w-0 scroll-mt-20 space-y-4">
    {!member?<section className={panel+' mx-auto max-w-lg'}>
      <button type="button" disabled={busy} aria-expanded={camera} className={primary+' flex w-full items-center justify-center gap-2'} onClick={()=>{fail('');scan(!camera)}}>
        <ScanLine size={21}/>{camera?t('إغلاق الكاميرا','Close camera'):t('مسح الباركود أو QR بالكاميرا','Scan barcode or QR with camera')}
      </button>
      {camera&&<div className="overflow-hidden rounded-xl bg-black">
        <Scanner formats={['code_128','qr_code']} constraints={{facingMode:{ideal:'environment'}}}
          onScan={codes=>{if(codes[0])read(codes[0].rawValue)}}
          onError={()=>{scan(false);fail(t('تعذر فتح الكاميرا. راجع الإذن أو أدخل رقم العضوية يدويًا.','Camera unavailable. Check permissions or enter the number below.'))}}/>
      </div>}
      <form className="space-y-4" onSubmit={e=>{e.preventDefault();if(boxes.every(Boolean))void find(boxes.join(''))}}>
        <fieldset disabled={busy} className="min-w-0">
          <legend className="mb-3 font-bold">{t('أو أدخل رقم العضوية من اليسار لليمين','Or enter the membership number')}</legend>
          <div dir="ltr" className="grid grid-cols-8 gap-1 sm:gap-2">
            {boxes.map((v,i)=><input key={i} ref={el=>{inputs.current[i]=el}} type="text" inputMode="numeric" autoComplete="off" value={v}
              aria-label={t('الخانة رقم ','Digit ')+(i+1)} className="h-12 w-full min-w-0 rounded-lg border border-stone-400 bg-stone-50 p-0 text-center font-mono text-xl font-bold text-stone-950 focus:ring-2 focus:ring-amber-600"
              onFocus={e=>e.target.select()} onClick={e=>e.currentTarget.select()} onPaste={e=>{e.preventDefault();fill(i,e.clipboardData.getData('text'))}}
              onChange={e=>fill(i,e.target.value)}
              onKeyDown={e=>{
                if(e.key==='Backspace'&&!v&&i){e.preventDefault();fill(i-1,'');focus(i-1)}
                if(e.key==='ArrowLeft'&&i){e.preventDefault();focus(i-1)}
                if(e.key==='ArrowRight'&&i<7){e.preventDefault();focus(i+1)}
              }}/>)}
          </div>
        </fieldset>
        <p className="text-sm">{t('الصق الرقم كاملًا أو اكتب الخانات الثماني للبحث تلقائيًا.','Paste the full number or enter all eight digits for automatic lookup.')}</p>
        <div className="flex gap-3"><button className={primary+' flex-1'} disabled={busy||!boxes.every(Boolean)}>{busy?t('جارٍ البحث…','Searching…'):t('بحث','Search')}</button>
          <button type="button" className="px-3 underline" disabled={busy} onClick={()=>{set(blank());fail('');focus(0)}}>{t('مسح الرقم','Clear')}</button></div>
      </form>
      {error&&<p role="alert" className="text-red-800">{error}</p>}
    </section>:<>
      <button className={primary} onClick={()=>{display(undefined);set(blank());fail('');reveal()}}>{t('بحث عن عضوية أخرى','Look up another member')}</button>
      <article className={panel}>
        <div className="flex flex-wrap items-center gap-4">
          {member.photo?<Portrait id={member.id} en={en}/>:t('بدون صورة','No photo')}
          <div className="min-w-0 flex-1 basis-40 space-y-1 break-words">
            <h2 dir="auto" className="text-xl font-bold">{member.ar}</h2><p dir="auto">{member.en}</p>
            <p>{member.tier==='bronze'?t('برونزية','Bronze'):member.tier} · <bdi>{member.number}</bdi></p>
            <strong className={active?'text-green-800':'text-red-800'}>{active?t('عضوية سارية','Active membership'):t('عضوية منتهية','Expired membership')}</strong>
            <p className="flex items-center gap-1">{member.verified?<><BadgeCheck className="text-blue-700"/>{t('هوية موثّقة','Identity verified')}</>:t('هوية غير موثّقة','Identity unverified')}</p>
          </div>
        </div>
        <p className="rounded-xl bg-amber-50 p-3 text-sm">{t('طابق صورة العضو مع الشخص الحاضر. البحث بالرقم وحده لا يؤكد هويته.','Match the photo to the visitor. A number alone does not confirm identity.')}</p>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {[[t('الانضمام','Joined'),date(member.joined)],[t('الانتهاء','Expires'),date(member.expiresAt)],
          [t('الموبايل','Mobile'),member.phone],[t('الجنسية','Nationality'),member.country],[t('المهنة','Occupation'),member.job],
          [t('السن التقريبي','Approx. age'),member.years],[t('المحافظة','Governorate'),member.governorate],[t('المنطقة','Area'),member.area],
          [t('الحالة الاجتماعية','Marital status'),choices[member.social as keyof typeof choices]?.[en?1:0]],
          [t('الجنس','Gender'),member.gender==='male'?t('ذكر','Male'):member.gender==='female'?t('أنثى','Female'):'—']
          ].map(([label,value])=><div key={label} className="min-w-0 break-words"><dt className="text-xs text-stone-600">{label}</dt><dd className="font-bold"><bdi>{value||'—'}</bdi></dd></div>)}
        </dl>
        <p>{t('الحفلات المفضلة','Preferred events')} · {parties.filter(p=>member.interests.includes(p[0])).map(p=>p[en?2:1]).join(en?', ':'، ')||'—'}</p>
      </article>
      <section className={panel}>
        <h2 className="text-lg font-bold">{t('تقييمات العضو','Member ratings')}</h2>
        <Scores en={en} admin r={member.scores}/>
        {member.scores&&member.scores.venues<3&&<p className="text-sm">{t('تقييم أولي للإدارة فقط حتى مشاركة ٣ أماكن.','Preliminary score for admins only until three venues contribute.')}</p>}
        <VenueReviews key={member.id} id={member.id} en={en} request={request} active={active} expanded onSaved={scores=>display(old=>old?.id===member.id?{...old,scores}:old)}/>
      </section>
    </>}
  </div>
}
