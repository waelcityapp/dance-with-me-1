import {useEffect,useState,useRef, type ComponentType, type ReactNode} from 'react';
import {Star,UserRound,FilePenLine,Bell,ScrollText,Settings,ChevronDown} from 'lucide-react';
import {choices,terms} from '../shared/bronzeCharter.js';
import {parties} from '../shared/bronzeFields.js';

type Request=(action:string,body?:object,after?:string,signal?:AbortSignal)=>Promise<any>;
type Rating={venues:number;count:number;scores:number[]};
type Values={ar:string;en:string;country:string;phone:string;job:string;social:string;governorate:string;area:string;interests:string[]};
export type Profile=Values&{revision:string;pending:boolean;ratings:Rating|null;lastDecision?:{approve:boolean;reason:string}};
const labels={ar:['الاسم الثنائي بالعربي','Full name in Arabic'],en:['الاسم الثنائي بالإنجليزي','Full name in English'],country:['الجنسية','Nationality'],phone:['رقم الموبايل','Mobile number'],job:['المهنة أو مجال العمل','Occupation'],social:['الحالة الاجتماعية','Marital status'],governorate:['المحافظة','Governorate'],area:['المنطقة','Area']};
const protectedKeys=['ar','en','phone','country'] as const;
const directKeys=['job','social','governorate','area'] as const;
const criteria=[['الحفاظ على ممتلكات المكان','Care for venue property'],['الالتزام بقواعد المكان','Venue rules'],['التعامل والاحترام','Respectful conduct'],['سداد المستحقات','Payment reliability']];
const field='block w-full min-w-0 rounded-xl border border-stone-300 bg-white px-3 py-3 text-base text-stone-950';
const button='min-h-12 rounded-xl bg-[#52162b] px-4 py-3 font-bold text-white ring-1 ring-amber-600/50 disabled:opacity-50 dark:bg-[#7d3249]';
const surface='min-w-0 rounded-2xl border border-[#cba687]/40 bg-white shadow-sm dark:bg-[#351421]';
const date=(at:number,en:boolean)=>new Date(at).toLocaleString(en?'en-GB':'ar-EG',{timeZone:'Africa/Cairo'});
const lang=(en:boolean)=>(ar:string,eng:string)=>en?eng:ar;
export function Scores({en,r,admin=false}:{en:boolean;r:Rating|null;admin?:boolean}){
  const t=lang(en);
  if(!r&&admin)return <p>{t("لا توجد تقييمات مسجلة","No ratings recorded")}</p>;
  if(!r||(!admin&&r.venues<3))return <p className="text-sm leading-6">{t('لا توجد تقييمات كافية حتى الآن. يظهر تقييمك بعد مشاركة ٣ أماكن مختلفة على الأقل.','Not enough ratings yet. Your score appears after at least three different venues have rated you.')}</p>;
  const avg=r.scores.reduce((a,b)=>a+b,0)/4;
  return <div className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <bdi className="text-3xl font-bold">{avg.toFixed(1)} / 5</bdi>
      <span className="rounded-full bg-amber-100 px-3 py-1 text-sm font-bold text-amber-950">{t('مستوى الثقة','Trust level')} · {avg>=4.5?t('ممتاز','Excellent'):avg>=4?t('جيد جدًا','Very good'):avg>=3?t('جيد','Good'):t('يحتاج تحسين','Needs improvement')}</span>
    </div>
    <p className="text-sm">{r.count} {t('تقييم من','ratings from')} {r.venues} {t('أماكن مختلفة','different venues')}</p>
    {criteria.map((names,i)=><div key={i}>
      <div className="mb-1 flex justify-between gap-2 text-sm"><span>{names[en?1:0]}</span><bdi>{r.scores[i].toFixed(1)} / 5</bdi></div>
      <div className="h-1.5 overflow-hidden rounded-full bg-stone-200"><div className="h-full rounded-full bg-[#b2792b]" style={{width:r.scores[i]*20+'%'}}/></div>
    </div>)}
    {Math.max(...r.scores)-Math.min(...r.scores)>0.01&&<p className="text-sm leading-6">{t('أعلى تقييم','Highest score')} · {criteria[r.scores.indexOf(Math.max(...r.scores))][en?1:0]}<br/>{t('فرصة للتحسين','Room to improve')} · {criteria[r.scores.indexOf(Math.min(...r.scores))][en?1:0]}</p>}
    <p className="text-xs">{t('لكل مكان نفس الوزن مهما كان عدد الزيارات.','Each venue has equal weight regardless of visit count.')}</p>
  </div>
}
type PhotoInput=ComponentType<{preparing?:(flag:boolean)=>void;en:boolean;value:string;change:(v:string)=>void;busy:boolean}>;
function ChangeForm({data,en,direct,request,saved,Photo}:{data:Profile;en:boolean;direct:boolean;request:Request;saved:(v:Profile)=>void;Photo:PhotoInput}){
  const [loading,prepare]=useState(false);
  const [v,edit]=useState(data),[photo,pick]=useState(''),[busy,wait]=useState(false),[msg,say]=useState('');
  const t=lang(en),i=en?1:0;
  useEffect(()=>{
    edit(old=>{
      const keys=direct?[...directKeys,'interests' as const]:protectedKeys;
      if(keys.some(k=>JSON.stringify(old[k])!==JSON.stringify(data[k])))return old;
      return data;
    });
  },[data.revision,direct]);
  const last=data.lastDecision;
  if(!direct&&data.pending)return <p role="status">{t('طلب التعديل قيد المراجعة. بطاقتك الحالية تظل سارية ببياناتها الحالية.','Change request pending. Your current card and details remain valid.')}</p>;
  return <form className="grid min-w-0 gap-4" onSubmit={async e=>{
    e.preventDefault();if(busy||loading)return;
    if(data.revision!==v.revision){say(t('تغيّرت البيانات. حدّث الصفحة قبل التعديل.','Your details changed. Refresh before editing.'));return}
    const fields=Object.fromEntries((direct?[...directKeys,'interests' as const]:protectedKeys).map(k=>[k,v[k]]));
    wait(true);say('');
    try{
      const next=await request(direct?'profileSave':'profileRequest',{fields,photo,revision:v.revision});
      edit(next);pick('');saved(next);say(t('تم حفظ التعديلات.','Changes saved.'));
    }catch(err:any){
      const names=Array.isArray(err.fields)?err.fields.map((k:keyof typeof labels)=>labels[k]?.[i]).join(' · '):'';
      say(names?t('راجع الحقول التالية ','Check these fields ')+names:err.message==='UNCHANGED'?t('لم تغيّر أي بيانات.','No changes made.'):err.message==='409'?t('البيانات تغيّرت. حدّث الصفحة.','Details changed. Refresh the page.'):t('تعذّر الحفظ. راجع الاتصال والصورة ثم حاول تاني.','Could not save. Check your connection and photo, then retry.'));
    }finally{wait(false)}
  }}>
    {!direct&&last&&<p className="break-words rounded-xl bg-amber-50 p-3 text-amber-950">{last.approve?t('تم اعتماد آخر تعديل.','Last change approved.'):t('سبب رفض آخر تعديل · ','Last request declined · ')+last.reason}</p>}
    <p className="text-sm leading-6">{direct?t('التغييرات هنا تُحفظ مباشرة.','These changes take effect immediately.'):t('اكتب اسمين فقط بكل لغة كما سيظهران على البطاقة. التغيير بعد موافقة الإدارة والتحقق من أي رقم جديد. تغيير الاسم أو الصورة قد يتطلب إعادة التوثيق.','Use two names in each language as shown on the card. Changes require approval and any new phone must be checked. Name or photo changes may require identity review.')}</p>
    <fieldset disabled={busy} className="grid min-w-0 gap-3 sm:grid-cols-2">
      {(direct?directKeys:protectedKeys).map(k=><label key={k} className="min-w-0 space-y-1 text-sm font-semibold"><span>{labels[k][i]}</span>
        {k==='social'?<select required className={field} value={v.social} onChange={e=>edit({...v,social:e.target.value})}>
          <option value="">{t('اختر','Select')}</option>{Object.entries(choices).map(([k,n])=><option key={k} value={k}>{(n as string[])[i]}</option>)}</select>:
        <input type={k==='phone'?'tel':'text'} required={k!=='job'} maxLength={k==='phone'?22:k==='country'?70:k==='governorate'?80:100} dir={k==='ar'?'rtl':k==='phone'||k==='en'?'ltr':'auto'} className={field} value={v[k]} onChange={e=>edit({...v,[k]:e.target.value})}/>}
      </label>)}
    </fieldset>
    {direct?<fieldset disabled={busy} className="grid min-w-0 grid-cols-2 gap-2">
      <legend className="mb-2 font-bold">{t('الحفلات المفضلة','Preferred events')}</legend>
      {parties.map(([key,ar,eng])=>{
        const on=v.interests.includes(key);
        return <label key={key} className={'flex min-h-11 items-center gap-2 rounded-xl border p-2 text-sm '+(on?'border-green-600 bg-green-50 text-green-950':'border-stone-300')}>
          <input type="checkbox" checked={on} className="size-4 shrink-0 accent-green-700" onChange={()=>edit({...v,interests:on?v.interests.filter(x=>x!==key):[...v.interests,key]})}/>{t(ar,eng)}</label>
      })}
    </fieldset>:<Photo preparing={prepare} en={en} value={photo} change={pick} busy={busy}/>}
    <button disabled={busy||loading} className={button}>{busy||loading?'…':direct?t('حفظ البيانات','Save details'):t('إرسال التعديل للمراجعة','Submit changes for review')}</button>
    <span role="status">{msg}</span>
  </form>
}

export function MemberProfile({en,data,active,pass,inbox,count,request,saved,Photo}:{en:boolean;data:Profile;active:boolean;pass:ReactNode;inbox:ReactNode;count:number;request:Request;saved:(v:Profile)=>void;Photo:PhotoInput}){
  const t=lang(en),locale=en?'en':'ar';
  const [published,publish]=useState(data.ratings);
  const items=[
    [UserRound,t('بياناتي الشخصية','Personal details'),active?<ChangeForm direct {...{data,en,request,saved,Photo}}/>:null],
    [FilePenLine,t('طلب تعديل بيانات العضوية','Request membership changes'),active?<ChangeForm direct={false} {...{data,en,request,saved,Photo}}/>:null],
    [Bell,t('تنبيهات العضوية','Membership alerts')+' · '+count,inbox],
    [ScrollText,t('ميثاق العضوية','Membership charter'),<ol className="list-decimal space-y-3 ps-5 text-sm leading-7">{terms.map((n,i)=><li key={i}>{n[en?1:0]}</li>)}</ol>],
    [Settings,t('إعدادات العضوية','Membership settings'),<a className="block rounded-xl border border-amber-700 p-3 font-bold" href={'/elite?view=bronze-application&alerts=1&lang='+locale}>{t('إدارة إشعارات هذا الجهاز','Manage device notifications')}</a>]
  ] as const;
  return <main lang={locale} dir={en?'ltr':'rtl'} className="min-h-dvh bg-[#f8f4ee] px-3 pb-16 pt-4 text-[#3d1722] dark:bg-[#1d0911] dark:text-[#fff4e4] sm:px-6 sm:pt-7">
    <div className="mx-auto max-w-[1080px]">
      <a className="inline-flex min-h-10 items-center gap-2 text-sm font-semibold underline underline-offset-4" href={'/elite?lang='+locale+'#individuals'}>{t('العودة إلى دليل الشركاء','Back to partner directory')}</a>
      <h1 className="mb-5 mt-2 text-center text-xl font-bold sm:text-3xl lg:text-start">{t('عضويتي في CityEve Elite','My CityEve Elite membership')}</h1>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,440px)_minmax(0,1fr)] lg:gap-7">
        <div className="mx-auto w-full min-w-0 max-w-[440px] sm:rounded-3xl sm:border sm:border-amber-800/20 sm:bg-white/50 sm:p-4 sm:dark:bg-[#351421]">{pass}{active&&<Visits en={en} active={active} request={request} refreshRating={publish}/>}</div>
        <div className="mx-auto w-full min-w-0 max-w-2xl space-y-3">
          <section className={surface+' space-y-3 p-4 sm:p-5'}>
            <h2 className="flex items-center gap-2 font-bold"><Star className="size-5 fill-amber-400 text-amber-600"/>{t('تقييمي لدى الأماكن','My venue ratings')}</h2>
            <Scores en={en} r={published}/>
          </section>
          {data.pending&&<p className="rounded-xl bg-amber-100 p-3 text-center text-sm text-amber-950">{t('طلب تعديل عضويتك قيد المراجعة','Your changes are awaiting review')}</p>}
          {items.map(([Icon,title,body],i)=>body&&<details key={i} className={surface+' group'}>
            <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-3 font-bold [&::-webkit-details-marker]:hidden">
              <Icon className="size-5 shrink-0 text-[#b37a40]"/><span className="min-w-0 flex-1">{title}</span><ChevronDown className="size-4 shrink-0 group-open:rotate-180"/>
            </summary>
            <div className="border-t border-amber-800/15 p-4">{body}</div>
          </details>)}
        </div>
      </div>
    </div>
  </main>
}

type Change={id:string;number:number;before:Values;after:Values;photo:boolean;newPhoto:boolean;verified:boolean;at:number;revision:string;request:string};
type PortraitView=ComponentType<{compact?:boolean;id:string;en:boolean;change?:string}>;
function Compare({row,en,request,Portrait,complete}:{row:Change;en:boolean;request:Request;Portrait:PortraitView;complete:(ok:boolean)=>void}){
  const [busy,wait]=useState(false),[msg,say]=useState(''),[decision,choose]=useState(''),[reason,explain]=useState(''),[phone,confirm]=useState(false),[identity,select]=useState('');
  const t=lang(en);
  const review=row.verified&&(row.newPhoto||row.before.ar!==row.after.ar||row.before.en!==row.after.en);
  const checked=row.before.phone!==row.after.phone;
  const approve=decision==='approve';
  return <article className="min-w-0 space-y-4 rounded-2xl border border-stone-300 bg-white p-4 text-stone-950">
    <h2 className="font-bold">{row.before.ar} · <bdi>{row.number}</bdi> · {date(row.at,en)}</h2>
    <div className="grid grid-cols-2 gap-3 text-center text-sm font-bold"><div>{t('الحالي','Current')}</div><div>{t('المطلوب','Requested')}</div></div>
    {row.newPhoto&&<div className="grid grid-cols-2 justify-items-center gap-3">
      {row.photo?<Portrait en={en} id={row.id}/>:<span>—</span>}<Portrait en={en} id={row.id} change={row.request}/>
    </div>}
    {protectedKeys.map(k=><div key={k} className={'rounded-xl p-2 '+(row.after[k]!==row.before[k]?'bg-amber-100':'bg-stone-50')}>
      <div className="text-center text-xs font-bold">{labels[k][en?1:0]}</div>
      <div className="grid grid-cols-2 gap-3 break-words text-center"><bdi>{row.before[k]}</bdi><bdi>{row.after[k]}</bdi></div>
    </div>)}
    <div className="flex flex-wrap gap-3"><button disabled={busy} className={button} onClick={()=>choose('approve')}>{t('مراجعة للاعتماد','Review approval')}</button>
      <button disabled={busy} className="rounded-xl border border-red-700 p-3 text-red-800" onClick={()=>choose('reject')}>{t('رفض التعديل','Decline changes')}</button></div>
    {decision&&<form className="grid gap-3" onSubmit={async e=>{
      e.preventDefault();if(busy)return;
      wait(true);say('');
      try{await request('changeReview',{id:row.id,revision:row.revision,request:row.request,approve,phoneChecked:phone,identity,reason:approve?'':reason});complete(approve)}
      catch{say(t('تعذّر الحفظ. حدّث القائمة وراجع البيانات.','Could not save. Refresh and review the request.'))}finally{wait(false)}
    }}>
      {approve&&checked&&<label><input required type="checkbox" checked={phone} onChange={e=>confirm(e.target.checked)}/> {t('تحققت من رقم الموبايل الجديد مع العضو','I verified the new number with the member')}</label>}
      {approve&&review&&<select required className={field} aria-label={t('قرار التوثيق','Verification decision')} value={identity} onChange={e=>select(e.target.value)}>
        <option value="">{t('اختر قرار توثيق الهوية','Choose verification status')}</option>
        <option value="review">{t('طلب إعادة التوثيق','Require new verification')}</option>
        <option value="keep">{t('تأكدت من الهوية · الاحتفاظ بالعلامة','Identity confirmed · Keep badge')}</option>
      </select>}
      {!approve&&<label>{t('سبب الرفض الظاهر للعضو','Reason shown to the member')}<textarea className={field} required maxLength={400} value={reason} onChange={e=>explain(e.target.value)}/></label>}
      <button className={button} disabled={busy||(!approve&&!reason.trim())}>{busy?'…':approve?t('اعتماد التغييرات','Approve changes'):t('تأكيد رفض التعديل','Confirm decline')}</button>
      <button type="button" disabled={busy} onClick={()=>choose('')}>{t('إلغاء','Cancel')}</button>
    </form>}
    <p role="alert">{msg}</p>
  </article>
}
type DirectoryRow={id:string;number?:number;name?:string;phone?:string;photo?:boolean;photoVersion?:string;completion?:{ar:string;en:string};before?:{ar:string;en:string;phone:string};after?:{ar:string;en:string;phone:string}};
function normalized(value:unknown){
  return String(value??'').toLowerCase().replace(/[٠-٩۰-۹]/g,c=>String(c.charCodeAt(0)%16))
    .replace(/[أإآ]/g,'ا').replace(/ى/g,'ي').replace(/[\s()+.\-ـ\u064B-\u065F]/g,'');
}
export function matchesMember(row:DirectoryRow,query:string){
  const term=normalized(query);
  const phone=(s:string)=>s.replace(/^(?:0020|20|0)(?=1\d{1,9}$)/,'');
  return [row.name,row.completion?.ar,row.completion?.en,row.before?.ar,row.before?.en,row.after?.ar,row.after?.en,row.number].some(v=>normalized(v).includes(term)) ||
    [row.phone,row.before?.phone,row.after?.phone].some(v=>v&&(normalized(v).includes(term)||(/^\d{4,}$/.test(term)&&phone(normalized(v)).includes(phone(term)))));
}
export function MoreMembers({en,busy,auto,load}:{en:boolean;busy:boolean;auto:boolean;load:()=>void}){
  const button=useRef<HTMLButtonElement>(null);
  const latest=useRef(load);
  latest.current=load;
  useEffect(()=>{
    const target=button.current;
    if(!target||!auto||busy||!window.IntersectionObserver)return;
    let active=true;
    const observer=new IntersectionObserver(entries=>{
      if(active&&entries.some(e=>e.isIntersecting)&&!document.hidden){
        active=false;observer.disconnect();latest.current();
      }
    },{rootMargin:'0px 0px 100px 0px'});
    observer.observe(target);
    return ()=>{active=false;observer.disconnect()};
  },[auto,busy]);
  return <button ref={button} type="button" disabled={busy} className="w-full rounded-xl border p-3 font-bold" onClick={load}>
    {busy?(en?'Loading…':'جارٍ التحميل…'):auto?(en?'Load more':'تحميل المزيد'):(en?'Search the next page':'البحث في الصفحة التالية')}
  </button>
}
export function DirectorySearch({en,value,change}:{en:boolean;value:string;change:(s:string)=>void}){
  const title=en?'Name, membership number or phone':'الاسم أو رقم العضوية أو التليفون';
  return <input type="search" dir="auto" aria-label={title} placeholder={title} value={value} onChange={e=>change(e.target.value)}
    className="w-full rounded-xl border border-stone-300 bg-white p-3 text-base text-stone-950 focus:ring-2 focus:ring-amber-600 dark:bg-stone-900 dark:text-white"/>;
}
export function DirectoryItem({row,en,Portrait,children}:{row:DirectoryRow;en:boolean;Portrait:PortraitView;children:ReactNode}){
  const [open,toggle]=useState(false);
  const [view,show]=useState(false);
  const trigger=useRef<HTMLButtonElement>(null);
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const el=trigger.current;
    if(!el||!window.IntersectionObserver){show(true);return}
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(x=>x.isIntersecting)){show(true);observer.disconnect()}
    },{rootMargin:'150px'});
    observer.observe(el);return ()=>observer.disconnect();
  },[]);
  useEffect(()=>{
    if(!open)return;
    const modal=dialog.current!;
    const overflow=document.body.style.overflow;
    document.body.style.overflow='hidden';
    modal.showModal();
    return ()=>{document.body.style.overflow=overflow;modal.close();trigger.current?.focus({preventScroll:true})};
  },[open]);
  const name=(en?row.before?.en:row.before?.ar)||row.name||row.completion?.ar||'—';
  return <div>
    <button type="button" ref={trigger} aria-haspopup="dialog" aria-expanded={open} onClick={()=>toggle(true)}
      className="flex w-full items-center gap-3 rounded-xl border border-stone-300 bg-white px-3 py-2 text-start text-stone-950 hover:border-amber-600 dark:bg-stone-900 dark:text-white">
      <span className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-full bg-stone-200 text-stone-600">
        {view&&(row.photoVersion||row.photo)?<Portrait compact id={row.id} en={en}/>:<UserRound size={20}/>}
      </span>
      <bdi className="min-w-0 flex-1 truncate font-bold">{name}</bdi>
      {row.number&&<bdi dir="ltr" className="font-mono text-sm font-bold tabular-nums">{row.number}</bdi>}
      <ChevronDown size={16} aria-hidden="true"/>
    </button>
    {open&&<dialog ref={dialog} aria-label={name} dir={en?'ltr':'rtl'} onCancel={e=>{e.preventDefault();toggle(false)}}
      className="m-auto max-h-[90dvh] w-[94vw] max-w-3xl overflow-y-auto overscroll-contain rounded-2xl bg-stone-100 p-0 backdrop:bg-black/60">
      <header className="sticky top-0 z-10 flex items-center justify-between gap-2 bg-[#471225] px-4 py-2 text-white">
        <bdi className="truncate">{name}</bdi><button className="shrink-0 rounded-lg border px-4 py-2" onClick={()=>toggle(false)}>{en?'Close':'إغلاق'} ×</button>
      </header>
      <div className="p-2">{children}</div>
    </dialog>}
  </div>
}
export function ChangeQueue({en,request,Portrait,refreshCounts,count}:{count?:number;refreshCounts:()=>void;en:boolean;request:Request;Portrait:PortraitView}){
  const t=lang(en);
  const [query,search]=useState('');
  const [rows,set]=useState<Change[]>([]),[next,page]=useState(''),[busy,wait]=useState(true),[note,say]=useState('');
  async function read(after=''){
    wait(true);say('');
    try{const x=await request('changes',undefined,after);set(old=>after?[...old,...x.rows]:x.rows);page(x.next)}
    catch{say(t('تعذر تحميل الطلبات','Could not load requests'))}finally{wait(false)}
  }
  useEffect(()=>{void read()},[]);
  const matches=rows.filter(row=>matchesMember(row,query));
  return <div className="space-y-4">
    <p className="font-bold">{t('الإجمالي','Total')} {next?(count??'…'):rows.length}</p>
    <DirectorySearch en={en} value={query} change={search}/>
    {!busy&&rows.length>0&&!matches.length&&!next&&<p>{t('لا توجد نتائج','No matches')}</p>}
    <button className="underline" disabled={busy} onClick={()=>{refreshCounts();void read()}}>{t('تحديث','Refresh')}</button>
    <p role="status">{busy?'…':note||(!rows.length&&!next?t('لا توجد طلبات تعديل معلّقة','No pending changes'):'')}</p>
    {matches.map(row=><DirectoryItem key={row.request} row={row} Portrait={Portrait} en={en}><Compare key={row.request+row.revision} {...{row,en,request,Portrait}} complete={ok=>{
      refreshCounts();set(list=>list.filter(x=>x.id!==row.id));say(ok?t('تم اعتماد التغيير','Change approved'):t('تم رفض التعديل والاحتفاظ بالبيانات الحالية','Declined. Existing details retained.'))
    }}/></DirectoryItem>)}
    {next&&<MoreMembers key={next} en={en} busy={busy} auto={!query.trim()&&!note} load={()=>void read(next)}/>} 
  </div>
}

type Visit={visit:string;venue:string;at:number;scores:number[]};
export function VenueReviews({id,en,request,active,expanded=false,onSaved}:{expanded?:boolean;onSaved?:(r:Rating)=>void;id:string;en:boolean;request:Request;active:boolean}){
  const t=lang(en);
  const [rows,set]=useState<Visit[]>(),[next,page]=useState(''),[busy,wait]=useState(false),[note,say]=useState('');
  async function read(after=''){
    wait(true);
    try{const x=await request('ratingList',{id},after);set(old=>after?[...(old||[]),...x.rows]:x.rows);page(x.next)}
    catch{say(t('تعذر تحميل التقييمات','Could not load ratings'))}finally{wait(false)}
  }
  const [opened,show]=useState(expanded);
  return <details open={expanded||undefined} className="rounded-xl border border-amber-800/30 p-3" onToggle={e=>{if(e.currentTarget.open)show(true)}}>
    <summary className="cursor-pointer font-bold">{t('الحضور وتقييمات الأماكن · للإدارة','Check-ins and venue ratings · Admin')}</summary>
    <div className="mt-3 space-y-3">
      {opened&&<Visits key={id} {...{id,en,request,active}} refresh={()=>void read()} refreshRating={r=>{if(r)onSaved?.(r)}}/>}
      <p role="status">{busy?'…':note}</p>
      {rows?.length===0&&t('لا توجد تقييمات مسجلة','No ratings recorded')}
      {rows?.map((r,i)=><div key={i} className="break-words rounded-xl bg-stone-100 p-3 text-sm">
        <b>{r.venue} · {r.visit}</b><p>{date(r.at,en)}</p>
        {criteria.map((n,j)=><p key={j}>{j===0&&!/^[a-f0-9-]{36}$/.test(r.visit)?t("الالتزام بالحجوزات","Reservation reliability"):n[en?1:0]} · {r.scores[j]}/5</p>)}
      </div>)}
      {next&&<button disabled={busy} onClick={()=>read(next)}>{t('المزيد','More')}</button>}
    </div>
  </details>
}

const venueCriteria=[['الخدمة','Service'],['النظافة','Cleanliness'],['الاحترام','Respect'],['الأمان والخصوصية','Safety and privacy'],['القيمة مقابل السعر','Value for money']];
function Visits({id,en,request,active,refresh,refreshRating}:{id?:string;en:boolean;request:Request;active:boolean;refresh?:()=>void;refreshRating?:(r:any)=>void}){
  const t=lang(en),desk=!!id,action=desk?'deskVisits':'visits';
  const [rows,set]=useState<any[]>([]),[more,page]=useState(false),[busy,wait]=useState(false),[msg,say]=useState('');
  const [now,tick]=useState(Date.now()),[offset,sync]=useState(0);
  const [pinError,mark]=useState('');
  const [visible,visibleNow]=useState(!document.hidden);
  const pending=!desk&&visible&&rows.find(v=>v.pin&&!v.confirmed&&!v.closed&&v.until>now)?.id;
  useEffect(()=>{
    if(!pending)return;
    const controller=new AbortController();
    const {signal}=controller;
    let timer:number;
    async function watch(){
      let delay=300;
      try{
        const {state,now:server}=await request('visits',{op:'watch',visit:pending},'',signal);
        if(signal.aborted)return;
        if(state){
          sync(server-Date.now());tick(server);
          set(old=>old.map(v=>v.id===pending?{...v,...state,pin:null}:v));
          return;
        }
      }catch{delay=4000}
      if(!signal.aborted)timer=window.setTimeout(watch,delay);
    }
    void watch();
    return ()=>{controller.abort();window.clearTimeout(timer)}
  },[pending,request]);
  const labels=desk?criteria:venueCriteria;
  const time=(ms:number)=>new Date(ms).toLocaleString(en?'en-GB':'ar-EG',{timeZone:'Africa/Cairo'});
  const left=(ms:number)=>[3600,60,1].map((x,i)=>String(Math.floor(Math.max(0,ms-now)/1000/x)%(i?60:100)).padStart(2,'0')).join(':');
  const messages:Record<string,string>={
    sent:t('تم إنشاء الكود. اطلبه من العضو من صفحة عضويتي.','Code created. Ask the member to open My membership.'),
    duplicate:t('يوجد طلب حديث أو زيارة لنفس المكان خلال ٦ ساعات.','Recent request or check-in at this venue within six hours.'),
    name:t('الكود مرتبط باسم مكان آخر.','Code already belongs to a different venue.'),
    wrong:t('الكود خاطئ، راجع الأرقام الستة وحاول تاني.','Incorrect code. Check the six digits and try again.'),locked:t('الكود خاطئ. انتهت محاولات التأكيد.','Incorrect code. Attempt limit reached.'),
    confirmed:t('تم تأكيد الحضور.','Attendance confirmed.'),denied:t('تم رفض الطلب.','Request declined.'),
    saved:t('تم حفظ تقييمك.','Your rating was saved.')
  };
  async function run(payload:any={},before?:number){
    if(busy)return;
    wait(true);say('');
    try{
      if(payload.op){
        const r=await request(action,{id,...payload});
        if(r.result==='wrong'){mark(payload.visit);return}
        mark('');
        say(messages[r.result]);
        if(['wrong','duplicate','name'].includes(r.result))return;
      }
      const r=await request(action,{id,before});
      sync(r.now-Date.now());tick(r.now);page(r.more);
      set(old=>before?[...old,...r.rows]:r.rows);
      refreshRating?.(r.ratings);
      if(desk)refresh?.();
    }catch(e:any){say(e.message==='409'?t('انتهت المهلة أو تغيّرت حالة الطلب. حدّث الزيارات.','Expired or changed. Refresh visits.'):t('تعذر تحديث الزيارات. راجع الاتصال وحدّث القائمة.','Unable to update. Check connection and refresh.'))}
    finally{wait(false)}
  }
  useEffect(()=>{void run()},[id]);
  useEffect(()=>{
    const resume=()=>{visibleNow(!document.hidden);if(!document.hidden&&!desk&&!busy)void run()};
    document.addEventListener('visibilitychange',resume);
    return ()=>document.removeEventListener('visibilitychange',resume)
  });
  useEffect(()=>{
    if(!rows.length)return;
    const timer=setInterval(()=>tick(Date.now()+offset),1000);
    return ()=>clearInterval(timer)
  },[offset,rows]);
  return <section className="my-3 min-w-0 space-y-3 rounded-2xl border border-amber-700/40 p-3 text-sm dark:bg-[#32101d] dark:text-white">
    <div className="flex flex-wrap items-center justify-between gap-2"><strong>{desk?t('تسجيل الحضور والزيارات','Check-in and visits'):t('حضوري وتقييم الأماكن','My visits and venue ratings')}</strong>
    <button type="button" disabled={busy} className="min-h-11 underline" onClick={()=>run()}>{t('تحديث الزيارات','Refresh visits')}</button></div>
    {desk&&active&&<form className="grid gap-2" onSubmit={e=>{
      e.preventDefault();const d=new FormData(e.currentTarget);void run({op:'start',code:d.get('code'),name:d.get('name')})
    }}>
      <label>{t('كود المكان الثابت','Stable venue code')}<input name="code" required maxLength={70} className={field}/></label>
      <label>{t('اسم المكان كما سيظهر للعضو','Venue name shown to member')}<input name="name" required maxLength={80} className={field}/></label>
      <button className={button} disabled={busy}>{t('طلب تأكيد الحضور','Request check-in')}</button>
    </form>}
    <p role="status" className="font-bold">{busy?'…':msg}</p>
    {!busy&&!rows.length&&!msg&&t('لا توجد زيارات.','No visits yet.')}
    {rows.map(v=>{
      const open=v.confirmed+7200000,end=open+172800000;
      return <article className="space-y-2 break-words rounded-xl border border-amber-700/30 p-3" key={v.id}>
        <b>{v.name} {desk&&' · '+v.code}</b>
        <p>{v.confirmed?t('حضور مؤكد','Confirmed'):t('طلب حضور','Request')} · {time(v.confirmed||v.at)} {t('بتوقيت القاهرة','Cairo time')}</p>
        {v.closed?(v.closed==='denied'?t('رفض العضو الحضور','Declined by member'):t('انتهت المحاولات','Attempt limit reached')):!v.confirmed?
          now>=v.until?t('انتهت صلاحية الطلب','Request expired'):
          <><p>{t('صلاحية الكود','Code expires in')} <bdi dir="ltr">{left(v.until)}</bdi></p>
          {desk?<form noValidate className="grid gap-2" onSubmit={e=>{
            e.preventDefault();const pin=String(new FormData(e.currentTarget).get('pin')).replace(/[٠-٩]/g,x=>String(x.charCodeAt(0)-1632));
            if(!/^\d{6}$/.test(pin)){mark(v.id);return}
            mark('');
            void run({op:'confirm',visit:v.id,pin})
          }}>
            <label>{t('كود العضو','Member code')}<input className={field} required name="pin" aria-invalid={pinError===v.id} onInput={()=>mark("")} dir="ltr" autoComplete="off" inputMode="numeric" pattern="[0-9٠-٩]{6}" maxLength={6}/></label>
            {pinError===v.id&&<p role="alert" className="rounded-lg bg-red-50 p-2 font-bold text-red-800 dark:bg-red-950 dark:text-red-200">{messages.wrong}</p>}
            <button className={button} disabled={busy||!active}>{t('تأكيد الحضور','Confirm attendance')}</button>
          </form>:<><p>{t('أعطِ الكود للمسؤول فقط وأنت في المكان لتأكيد حضورك.','Only share this code with staff in person to confirm attendance.')}</p>
          <strong dir="ltr" className="block text-center text-3xl tracking-widest">{v.pin}</strong>
          <button className="min-h-11 underline" disabled={busy} onClick={()=>run({op:'deny',visit:v.id})}>{t('لم أتواجد بالمكان','I was not there')}</button></>}</>:
          now<open?<p>{t('يفتح التقييم بعد','Rating opens in')} <bdi dir="ltr">{left(open)}</bdi></p>:
          now>=end?<p>{t('انتهت فترة التقييم','Rating period closed')}</p>:
          <><p>{t('تظل التقييمات مخفية حتى نهاية المهلة بعد','Reviews stay hidden until the window closes in')} <bdi dir="ltr">{left(end)}</bdi></p>
          {v.done?t('تم إرسال تقييمك','Rating submitted'):active&&<form className="grid gap-2" onSubmit={e=>{
            e.preventDefault();const d=new FormData(e.currentTarget);
            void run({op:'rate',visit:v.id,scores:labels.map((_,i)=>Number(d.get('s'+i)))})
          }}>
            {labels.map((n,i)=><label key={i} className="flex items-center justify-between gap-1">{n[en?1:0]}
            <select required name={'s'+i} defaultValue="" className="min-h-11 rounded-lg bg-white px-2 text-black"><option value="">—</option>{[1,2,3,4,5].map(x=><option key={x} value={x}>{x}/5</option>)}</select></label>)}
            <button disabled={busy} className={button}>{desk?t('تقييم العضو باسم المكان','Rate member for venue'):t('تقييم المكان','Rate venue')}</button>
          </form>}</>}
        {desk&&v.review&&<div><b>{t('تقييم العضو للمكان','Member review of venue')}</b>{venueCriteria.map((n,i)=><p key={i}>{n[en?1:0]} · {v.review[i]}/5</p>)}</div>}
      </article>
    })}
    {more&&<button disabled={busy} onClick={()=>run({},rows[rows.length-1].at)}>{t('زيارات أقدم','Older visits')}</button>}
  </section>
}
