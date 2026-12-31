import {MoreMembers,DirectoryItem,DirectorySearch,matchesMember,MemberProfile,VenueReviews,type Profile} from './MemberProfile';
import {alertIssue,reportAlert,deviceAction,registered,optedOut} from './eliteDevice';
import {eliteNotices} from '../shared/eliteNotices.js';
import { BronzePass, identityLabel } from './BronzePass';
import { choices, terms, validate, version } from '../shared/bronzeCharter.js';
import { bronzeFields, parties } from '../shared/bronzeFields.js';
import { useState, useEffect } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from './lib/firebase';

type DeliveryRecord={kind:string;at:number;mail:string;notification:string};
type Entry = {lastDelivery?:DeliveryRecord;profile?:Profile;generalDeviceState?:string;deviceState?:string;pilotOwner?:boolean;first?:boolean;notices?:{kind:string;at:number}[];identityRevision?:string;identityState?:string;identityAt?:number;identityReason?:string;identityRequested?:number;reviewedAt?:number;card?:{identityRevision?:string;identityState?:string;identityVerified?:boolean;ar:string;en:string;joined:number;photo:boolean;key:string};delivery?:{mail:string;notification:string};pushKey?:string;ownerEntry?:boolean;canFinish?:boolean;completion?:Completion;updatedAt?:number;revision?:string;submitted?:boolean;hasPhoto?:boolean;incomplete?:boolean;approxAge?:number;gender?:string;governorate?:string;area?:string;interests?:string[];createdAt:number;reason?:string;photoVersion?:string;id:string; name:string; phone:string; status:string; number?:number; expiresAt?:number};
// Admin-only, in-memory cache. Discard on account changes, exit, refresh or edits.
let adminUser:typeof auth.currentUser=null;
let generation=0;
type AdminPage={rows:Entry[];next:string|null;totals?:{total:number;verified:number};active:boolean;mailReady:boolean;pushKey:string;cleanup:boolean};
const lists=new Map<string,AdminPage>();
const photos=new Map<string,Promise<Blob>>();
export function clearAdminLists(){
  generation++; lists.clear(); photos.clear(); adminUser=null;
}
function session(){
  if(adminUser!==auth.currentUser){clearAdminLists();adminUser=auth.currentUser}
  return generation;
}
async function directoryPage(stage:string,after:string,reuse:boolean,previous:Entry[],counts?:{total:number;verified:number}):Promise<AdminPage>{
  const stamp=session();
  const old=lists.get(stage);
  if(reuse&&old)return old;
  const data=await request(stage,undefined,after);
  const result=after
    ? {...data,rows:[...previous,...data.rows],totals:counts}:data;
  if(result.totals && result.rows.length>=result.totals.total)result.next=null;
  if(stamp===generation)lists.set(stage,result);
  return result;
}
function portraitBlob(id:string,change?:string){
  session();
  const key=JSON.stringify([id,change]);
  const cached=photos.get(key);
  if(cached)return cached;
  const pending=request(change?'changePhoto':'photo',{id,request:change});
  if(photos.size>=80)photos.delete(photos.keys().next().value!);
  photos.set(key,pending);
  pending.catch(()=>{if(photos.get(key)===pending)photos.delete(key)});
  return pending;
}
async function request(action:string, body?:object, after='', signal?:AbortSignal) {
  const user = auth.currentUser;
  if (!user) throw Error('401');
  const res = await fetch('/api/club?bronze='+action+'&after='+encodeURIComponent(after), {
    method: body ? 'POST' : 'GET', cache:'no-store',signal,
    headers:{Authorization:'Bearer '+await user.getIdToken(), 'Content-Type':'application/json'},
    body: JSON.stringify(body),
  }).catch(()=>{throw Error('network')});
  if(user!==auth.currentUser) throw Error('401');
  if(!res.ok) {
    const data=await res.json().catch(()=>null);
    throw Object.assign(Error(data?.stage || String(res.status)),{fields:data?.errors});
  }
  if(body&&['retryApproval','correctApplication','review','identityReview','changeReview','mode'].includes(action))clearAdminLists();
  return (action==='changePhoto'||action==='photo'||action==='myPhoto')?res.blob():res.json();
}

function details(row:Entry,en:boolean) {
  if(row.status==='new')return en?'Free Bronze applications have ended.':'انتهى التقديم المجاني للعضوية البرونزية.';
  if(row.status==='submitted')return en?'Details and charter saved. Awaiting final approval.':'تم حفظ البيانات والموافقة على الميثاق. طلبك بانتظار الاعتماد النهائي.';
  if(row.status==='initial')return en?'Preliminary approval granted':'تمت الموافقة المبدئية';
  if(row.status==='incomplete')return en?'Awaiting remaining details':'في انتظار استكمال البيانات';
  if (row.status==='pending') return en?'Application awaiting approval':'طلبك في انتظار موافقة الإدارة';
  if (row.status==='rejected') return en?'Application declined':'لم تتم الموافقة على طلبك';
  if (row.status==='expired') return en?'Membership expired':'انتهت صلاحية العضوية';
  const date = new Date(row.expiresAt!).toLocaleDateString(en?'en-GB':'ar-EG',{timeZone:'Africa/Cairo'});
  return (en?'Bronze #':'البرونزية رقم ')+row.number+(en?' · Valid until ':' · سارية حتى ')+date;
}

const labels={name:['الاسم بالكامل','Full name'],phone:['رقم الموبايل','Mobile number'],gender:['الجنس','Gender'],approxAge:['السن التقريبي بالسنوات','Approximate age in years'],governorate:['محافظة السكن','Governorate'],area:['منطقة السكن','Area']};
const messages:Record<string,[string,string]> = {
  gender:['اختار الجنس.','Select a gender.'], approxAge:['اكتب السن بالسنوات كرقم صحيح من 1 إلى 125، مثل ٣٠.','Enter your age in whole years (1–125), e.g. 30.'],
  governorate:['اكتب المحافظة في حدود 80 حرف.','Enter a governorate up to 80 characters.'],
  area:['اكتب المنطقة في حدود 100 حرف.','Enter an area up to 100 characters.'],
  photo:['اختار صورة شخصية واضحة قبل الإرسال.','Choose your portrait before submitting.'],
  PHOTO_CONFIG:['رفع الصور الخاصة غير مفعّل على هذه النسخة. لم تُرفع الصورة ولم يُرسل الطلب. تواصل مع الإدارة.','Private photo uploads are not configured here. No photo or application was submitted. Contact support.'],
  PHOTO_PREPARE:['تعذر تجهيز مساحة حفظ الصورة. لم يبدأ الرفع. حاول لاحقًا.','Could not prepare photo storage. Upload did not start. Try later.'],
  PHOTO_UPLOAD:['تعذر رفع الصورة لخدمة الصور. لم يُحفظ الطلب. حاول مرة أخرى.','Photo upload failed. The application was not saved. Try again.'],
  PHOTO_CONFIRM:['لم تؤكد خدمة الصور الحفظ الخاص للصورة. لم يُرسل الطلب.','Private photo storage could not be confirmed. Application not submitted.'],
  APPLICATION_SAVE:['تم رفع الصورة لكن تعذر حفظ الطلب. أعد المحاولة.','Photo upload succeeded but the application could not be saved. Please retry.'],
  '409':['حالة الطلب اتغيّرت. حدّث الصفحة لمراجعة آخر بيانات محفوظة.','Application changed. Refresh to see its current status.'],
  '502':['تعذر تأكيد رفع الصورة وحفظ الطلب. أعد المحاولة أو تواصل مع الإدارة.','Upload or submission failed. Retry or contact support.'],
  nameRequired:['اكتب اسمك بالكامل.','Enter your full name.'],
  nameLength:['الاسم لازم يكون من حرفين إلى 100 حرف.','Use 2–100 characters for your name.'],
  phoneRequired:['اكتب رقم الموبايل.','Enter your mobile number.'],
  digits:['اكتب الرقم من غير حروف. علامة + مسموحة في البداية فقط.','Use digits with an optional leading +.'],
  egypt:['رقم الموبايل المصري لازم يكون 11 رقم ويبدأ بـ 010 أو 011 أو 012 أو 015. مع +20 احذف أول صفر.','Egyptian mobiles need 11 digits starting with 010, 011, 012 or 015. Drop the first zero with +20.'],
  length:['رقم الموبايل لازم يكون من 8 إلى 15 رقم.','Enter 8 to 15 digits.'],
  '401':['انتهت صلاحية تسجيل الدخول. سجّل الدخول تاني.','Session expired. Sign in again.'],
  '403':['الحساب غير متاح للتقديم. راجع حالة حسابك أو تواصل مع الإدارة.','This account cannot apply. Check your account or contact support.'],
  '429':['محاولات كتير في وقت قصير. حاول بعد شوية.','Too many attempts. Try again later.'],
  '503':['خدمة العضوية غير متاحة مؤقتًا. حاول بعد شوية.','Membership service temporarily unavailable. Try again later.'],
  network:['تعذر الاتصال بخدمة العضوية. تحقق من الإنترنت وحاول تاني.','Cannot reach the membership service. Check your connection and retry.'],
  unknown:['تعذر تأكيد حالة الطلب. حدّث الصفحة للتحقق قبل إعادة المحاولة.','Could not confirm your application status. Refresh to check before retrying.']
};

const draftKey = 'cityeve:bronze:application:v1';
const emptyDraft = {revision:'',name:'',phone:'',gender:'',approxAge:'',governorate:'',area:'',interests:[] as string[]};
function readDraft(uid:string) {
  try {
    const draft = JSON.parse(sessionStorage.getItem(draftKey) || 'null');
    if (uid && draft?.uid === uid && typeof draft.name === 'string' && typeof draft.phone === 'string')
      {
        const {birth, ...rest}=draft;
        const restored={...emptyDraft,...rest,interests:Array.isArray(draft.interests)?draft.interests:[]};
        if(birth!==undefined)saveDraft(uid,restored);
        return restored as typeof emptyDraft;
      }
    sessionStorage.removeItem(draftKey);
  } catch { /* Storage may be disabled. */ }
  return emptyDraft;
}
function saveDraft(uid:string, values?:typeof emptyDraft) {
  try {
    if (values && Object.values(values).some(x=>x.length)) sessionStorage.setItem(draftKey, JSON.stringify({uid,...values}));
    else sessionStorage.removeItem(draftKey);
  } catch { /* Keep the form usable in memory. */ }
}

async function shrink(file:File){
  if(!file.type.startsWith('image/') || file.size>15*1024*1024)throw Error();
  const img=new Image(), url=URL.createObjectURL(file);
  try{
    img.src=url; await img.decode();
    const canvas=document.createElement('canvas');
    const scale=Math.min(1,1024/Math.max(img.naturalWidth,img.naturalHeight));
    canvas.width=Math.round(img.naturalWidth*scale);
    canvas.height=Math.round(img.naturalHeight*scale);
    const ctx=canvas.getContext('2d')!;
    ctx.fillStyle='white'; ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(img,0,0,canvas.width,canvas.height);
    const data=canvas.toDataURL('image/jpeg',0.84);
    if(data.length>1899999 || !data.startsWith('data:image/jpeg;base64,'))throw Error();
    return data;
  }finally{URL.revokeObjectURL(url)}
}
function PhotoPicker({en,value,change,busy,preparing}:{preparing?:(flag:boolean)=>void;en:boolean;value:string;change:(s:string)=>void;busy:boolean}){
  const [loading,setLoading]=useState(false);
  const [bad,setBad]=useState(false);
  async function pick(file?:File){
    if(!file)return;
    change('');setLoading(true);preparing?.(true);setBad(false);
    try{change(await shrink(file))}catch{setBad(true)}finally{setLoading(false);preparing?.(false)}
  }
  return <fieldset disabled={busy||loading} className="min-w-0 space-y-2">
    <legend className="font-bold">{en?'Recent portrait':'صورة شخصية حديثة'}</legend>
    <p className="text-sm">{en?'Use a clear face photo without filters or sunglasses for membership review.':'ارفع صورة حديثة وواضحة للوجه بدون فلاتر أو نظارة شمسية لمراجعة طلب العضوية.'}</p>
    {value && <img className="mx-auto h-44 max-w-full rounded-xl object-contain" src={value} alt={en?'Preview':'معاينة الصورة'}/>}
    <div className="flex flex-wrap gap-2">
      {[false,true].map(camera=><label key={String(camera)} className="cursor-pointer rounded-xl border border-amber-600/60 p-3 text-sm focus-within:ring-2">
        {camera?(en?'Camera':'التقاط صورة'):(value?(en?'Change photo':'تغيير الصورة'):(en?'Choose from device':'اختيار من الجهاز'))}
        <input type="file" name={camera?'camera':'photo'} accept="image/jpeg,image/png,image/webp" capture={camera?'user':undefined}
          className="sr-only" onChange={e=>{void pick(e.target.files?.[0]);e.target.value=''}}/>
      </label>)}
      {value && <button type="button" onClick={()=>change('')}>{en?'Remove':'إزالة'}</button>}
    </div>
    {loading && <p role="status">{en?'Preparing image…':'جارٍ تجهيز الصورة…'}</p>}
    {bad && <p role="alert">{en?'Choose a readable JPG, PNG or WebP up to 15 MB.':'تعذر فتح الصورة. اختر JPG أو PNG أو WebP حتى 15 ميجابايت.'}</p>}
  </fieldset>
}

export function Apply({en}:{en:boolean}) {
  const [editing,changeMode]=useState(false);
  const [draft,edit]=useState(emptyDraft);
  const [uid,identify]=useState('');
  const [row,set]=useState<Entry>();
  const settingsView=new URLSearchParams(location.search).get('alerts')==='1';
  useEffect(()=>{
    if(row?.pushKey&&row.status!=='new'&&auth.currentUser?.uid===uid)
      void deviceAction(en,'auto','member').catch(()=>{});
  },[row?.pushKey,row?.status,uid,en]);
  useEffect(()=>{
    if(!row||row.status==='new'||editing)return;
    const refresh=()=>{if(auth.currentUser?.uid===uid)request('status').then(x=>{set(prev=>prev?.status===x.status&&prev?.profile?.revision===x.profile?.revision&&prev?.profile?.ratings?.count===x.profile?.ratings?.count&&prev?.notices?.[0]?.at===x.notices?.[0]?.at&&prev?.card?.identityRevision===x.card?.identityRevision?prev:x)}).catch(()=>{})};
    const changed=(event:MessageEvent)=>{if(event.data?.type==='ELITE_STATUS_CHANGED')refresh()};
    navigator.serviceWorker?.addEventListener('message',changed);
    window.addEventListener('focus',refresh);
    return ()=>{window.removeEventListener('focus',refresh);navigator.serviceWorker?.removeEventListener('message',changed)};
  },[row?.status,uid,editing]);
  const [busy,wait]=useState(false);
  const [error,fail]=useState('');
  const [guest,login]=useState(false);
  const [issues,mark]=useState<Record<string,string>>({});
  const message=(key:string)=>(messages[key] || messages.unknown)[en?1:0];
  const [photo,setPhoto]=useState('');
  function update(key:keyof typeof emptyDraft,value:string|string[]){
    if(auth.currentUser?.uid!==uid)return;
    const next={...draft,[key]:value};
    edit(next); saveDraft(uid,next); mark(old=>({...old,[key]:''}));fail('');
  }
  const signin='/login?lang='+(en?'en':'ar')+'&returnTo=bronze';
  const [slowLoad, setSlowLoad] = useState(false);
  useEffect(()=>{
    if(guest || row || error) { setSlowLoad(false); return; }
    const timer = window.setTimeout(()=>setSlowLoad(true), 10000);
    return ()=>window.clearTimeout(timer);
  },[guest,row,error]);
  useEffect(()=>{
    let current=true;
    let lastUid:string|undefined;
    const stop=onAuthStateChanged(auth,user=>{
      const id=user?.uid || '';
      if(id===lastUid)return;
      lastUid=id;
      changeMode(false); setPhoto(""); identify(id); edit(readDraft(id)); wait(false);
      login(!user); set(undefined); fail(''); mark({});
      if(user) request('status').then(x=>{
        if(!current || user!==auth.currentUser)return;
        if(x.status==='pending'){
          const saved=readDraft(id);
          const restore=(saved as any).revision===x.revision;
          edit(restore?saved:{...emptyDraft,...x.fields,revision:x.revision});
          changeMode(x.incomplete||restore);
        }else if(x.status!=='new'){saveDraft(id);edit(emptyDraft)}
        set(x);
      })
        .catch(e=>{if(current && user===auth.currentUser)fail(e.message || 'unknown')});
    });
    return ()=>{current=false;stop()};
  },[]);
  if(settingsView&&row)return <main dir={en?'ltr':'rtl'} className="min-h-dvh bg-[#faf6ef] px-4 py-10 text-[#431522] dark:bg-[#210912] dark:text-white">
    <section className="mx-auto max-w-xl space-y-5 rounded-2xl border border-amber-600/40 bg-white p-6 dark:bg-[#391323]">
      <a className="underline" href={'/elite?view=bronze-application&lang='+(en?'en':'ar')}>{en?'My membership':'عضويتي'}</a>
      <h1 className="text-2xl font-bold">{en?'Membership notifications':'إشعارات العضوية'}</h1>
      {row.pushKey&&row.status!=='new'?<Device key={uid} en={en} pushKey={row.pushKey} owner={row.pilotOwner} refresh={()=>request("status").then(set).catch(()=>{})}/>:<p>{row.status==='new'?(en?'Free Bronze applications have ended.':'انتهى التقديم المجاني للعضوية البرونزية.'):(en?'Device alerts are currently unavailable.':'تنبيهات الجهاز غير متاحة حاليًا.')}</p>}
      <Inbox row={row} en={en}/>
    </section>
  </main>;
  if(row?.card && new URLSearchParams(location.search).get('identity')==='1')return <IdentityRequest key={uid} row={row} en={en}/>;
  if(row?.card&&row.profile)return <>
    {row.pushKey&&!optedOut(uid)&&<Device key={uid} prompt en={en} pushKey={row.pushKey}/>}
    <MemberProfile key={uid} en={en} data={row.profile} request={request} Photo={PhotoPicker} active={row.status==='approved'}
    saved={profile=>set(old=>old?{...old,profile}:old)}
    pass={<BronzePass card={row.card} number={row.number!} expires={row.expiresAt!} en={en} loadPhoto={()=>request('myPhoto',{})}/>}
    inbox={<Inbox row={row} en={en}/>} count={row.notices?.length||0}/></>;
  const field='mt-2 block w-full rounded-xl border border-neutral-300 bg-white p-3 text-base text-neutral-950 focus:outline-amber-600 aria-invalid:border-red-500';
  return <main className="min-h-dvh bg-[#f9f5f0] px-4 py-8 text-[#421b0e] dark:bg-[#210912] dark:text-white">
    <div className="mx-auto max-w-3xl">
      <a className="underline underline-offset-4" href={'/elite?lang='+(en?'en':'ar')+(row?.card?'#individuals':'#membership')}>{row?.card?(en?'Back to partner directory':'العودة إلى دليل الشركاء'):en?'Back to memberships':'العودة إلى العضويات'}</a>
      <h1 className="mt-8 text-2xl font-bold">{row?.card?(en?'My CityEve Elite membership':'عضويتي في CityEve Elite'):en?'Bronze membership application':'طلب العضوية البرونزية'}</h1>
      {guest && <p className="my-4">{en?'Free Bronze applications have ended.':'انتهى التقديم المجاني للعضوية البرونزية.'}</p>}

      {row?.delivery&&<p role="status">{deliveryText(row.delivery,en)}</p>}
      {row?.card ? <BronzePass key={uid} card={row.card} number={row.number!} expires={row.expiresAt!} en={en} loadPhoto={()=>request('myPhoto',{})}/> : guest ? <a className="inline-flex min-h-12 items-center rounded-xl bg-amber-200 px-5 font-bold text-neutral-950" href={signin}>{en?'Sign in to track an existing application':'سجّل الدخول لمتابعة طلب سابق'}</a>
      : row?.status==='pending' && editing ? <form noValidate className="grid gap-6 rounded-2xl border border-amber-700/30 bg-white p-5 dark:bg-[#37101d] sm:p-8" onSubmit={async e=>{
        e.preventDefault();
        if(busy || !uid || auth.currentUser?.uid!==uid)return;
        const form=e.currentTarget;
        const {errors,...fields}=bronzeFields(draft);
        if(!photo && !row.hasPhoto)Object.assign(errors,{photo:'photo'});
        mark(errors); fail('');
        const first=Object.keys(errors)[0];
        if(first){form.querySelector<HTMLInputElement>('[name="'+first+'"]')?.focus();return}
        wait(true);
        try {
          const result=await request('apply',{...fields,photo,revision:row.revision});
          if(!result.submitted)throw Error('409');
          if(auth.currentUser?.uid!==uid)return;
          saveDraft(uid); setPhoto(""); edit({...emptyDraft,...result.fields,revision:result.revision}); changeMode(false); set({...result,pushKey:row.pushKey,first:false,...(row.pushKey?{notices:[{kind:'pending',at:Date.now()},...(row.notices||[])].slice(0,20)}:{})});
        } catch(e:any){
          if(auth.currentUser?.uid!==uid)return;
          if(e.fields)mark(e.fields);else fail(e.message || 'unknown')
        } finally {if(auth.currentUser?.uid===uid)wait(false)}
      }}>
        {row.status==='pending' && <p className="rounded-xl bg-amber-100 p-3 text-amber-950">{row.incomplete?(en?'Your earlier Bronze application is incomplete. Complete it below.':'طلب البرونزية السابق غير مكتمل. استكمل البيانات وراجع رقم الموبايل.'):(en?'Editing the same pending application.':'بتعدّل نفس الطلب المعلّق.')} {row.hasPhoto && (en?'Your existing portrait will stay unless replaced.':'صورتك المحفوظة هتفضل موجودة لو ما اخترتش صورة بديلة.')}</p>}
        <fieldset disabled={busy} className="grid gap-5 sm:grid-cols-2">
          {(['name','phone','gender','approxAge','governorate','area'] as const).map(key=><div key={key} className="min-w-0">
            <label htmlFor={key}>{labels[key][en?1:0]}</label>
            {key==='gender'?<select id={key} name={key} required className={field} value={draft.gender} onChange={e=>update(key,e.target.value)}>
              <option value="">{en?'Select':'اختار'}</option><option value="male">{en?'Male':'ذكر'}</option><option value="female">{en?'Female':'أنثى'}</option>
            </select>:<input required id={key} name={key} type={key==='phone'?'tel':'text'}
              autoComplete={{name:'name',phone:'tel',approxAge:'off',governorate:'address-level1',area:'address-level2'}[key]}
              inputMode={key==='approxAge'?'numeric':undefined} placeholder={key==='approxAge'?(en?'e.g. 30':'مثال ٣٠'):undefined} dir={key==='phone'?'ltr':'auto'}
              aria-invalid={!!issues[key]} aria-describedby={key+'-error'} className={field+' min-w-0 max-w-full'} value={draft[key]} onChange={e=>update(key,e.target.value)}/>}
            <p id={key+'-error'} role="alert" className="mt-1 text-sm font-semibold text-red-700 dark:text-red-200">{issues[key] && message(issues[key])}</p>
          </div>)}
        </fieldset>
        <div>
          <PhotoPicker key={uid} en={en} busy={busy} value={photo} change={v=>{setPhoto(v);mark(old=>({...old,photo:''}))}}/>
          <p className="mt-2 text-sm">{en?'Only uploaded on submission. Reselect after refreshing.':'الصورة بتترفع عند الإرسال فقط. لو حدّثت الصفحة اختارها تاني.'}</p>
          {issues.photo && <p role="alert" className="font-bold text-red-700 dark:text-red-200">{message('photo')}</p>}
        </div>
        <fieldset disabled={busy}>
          <legend className="font-bold">{en?'Favorite parties · Optional, select any':'الحفلات المفضلة · اختياري، ممكن تختار أكتر من نوع'}</legend>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {parties.map(([id,ar,eng])=>{
              const on=draft.interests.includes(id);
              return <label key={id} className={'flex cursor-pointer items-center gap-2 rounded-xl border p-3 text-sm '+(on?'border-green-600 bg-green-100 text-green-950':'border-neutral-400/50')}>
                <input type="checkbox" checked={on} className="size-5 shrink-0 accent-green-700" onChange={()=>update('interests',on?draft.interests.filter(x=>x!==id):[...draft.interests,id])}/>
                {en?eng:ar}
              </label>
            })}
          </div>
        </fieldset>
        <button disabled={busy} className="rounded-xl bg-amber-200 p-3 font-bold text-neutral-950">{busy?(en?'Uploading and submitting…':'جارٍ رفع الصورة وإرسال الطلب…'):(en?'Save and resubmit':'حفظ التعديلات وإعادة الإرسال')}</button>
      </form> : row?.status==='pending' ? <section role="status" className="rounded-2xl border border-green-600 bg-green-50 p-6 text-center leading-8 text-green-950">
        <div className="text-3xl text-green-700">✓</div>
        <h2 className="text-xl font-bold">{row.submitted?(en?'Bronze application saved and sent for review':'تم حفظ طلب البرونزية وإرساله للمراجعة بنجاح'):(en?'Existing Bronze application awaiting review':'عندك طلب عضوية برونزية سابق بانتظار المراجعة')}</h2>
        <p>{en?'Last submission: ':'آخر إرسال '}{new Date(row.updatedAt||row.createdAt).toLocaleString(en?'en-GB':'ar-EG',{timeZone:'Africa/Cairo'})}</p>
        {row.submitted && <p>{en?'Expect a call within 48 hours.':'توقّع اتصالًا من مسؤول العضويات خلال 48 ساعة.'}</p>}
        <button type="button" className="font-bold underline" onClick={()=>changeMode(true)}>{en?'Review or edit application':'مراجعة وتعديل الطلب'}</button>
        <p>{en?'We’ll complete the remaining details after preliminary approval.':'يتم استكمال باقي البيانات بعد الموافقة المبدئية.'}</p>
      </section> : row?.canFinish ? <FinishBronze key={uid} row={row} en={en} done={set}/> : row ? <p role="status">{details(row,en)}</p> : !error && <div role="status">
        <p>{en?'Loading membership details…':'جارٍ تحميل بيانات العضوية…'}</p>
        {slowLoad && <button className="mt-3 underline" onClick={()=>location.reload()}>{en?'Taking too long? Try again':'التحميل اتأخر؟ أعد المحاولة'}</button>}
      </div>}
      {row?.pushKey&&['pending','initial','incomplete','submitted'].includes(row.status)&&!optedOut(uid)&&<Device key={uid} prompt first={!!row.first} en={en} pushKey={row.pushKey}/>}
      {row?.notices&&row.status!=='new'&&<Inbox en={en} row={row}/>}
      {error && <div role="alert" className="mt-4 text-red-700 dark:text-red-200">{message(error)}{' '}
        {error==='401'?<a href={signin} className="underline">{en?'Sign in':'تسجيل الدخول'}</a>:!row&&<button className="underline" onClick={()=>location.reload()}>{en?'Retry':'إعادة المحاولة'}</button>}
      </div>}
    </div>
  </main>;
}


function Portrait({id,en,change,compact}:{compact?:boolean;id:string;en:boolean;change?:string}){
  const [url,set]=useState('');
  const [large,zoom]=useState(false);
  const [failed,fail]=useState(false);
  const [attempt,retry]=useState(0);
  useEffect(()=>{
    let live=true,local='';
    fail(false);
    portraitBlob(id,change).then(blob=>{
      if(live){local=URL.createObjectURL(blob);set(local)}
    }).catch(()=>{if(live)fail(true)});
    return ()=>{live=false;if(local)URL.revokeObjectURL(local)};
  },[id,attempt,change]);
  if(compact)return url?<img alt="" className="size-11 object-cover" src={url}/>:<span>…</span>;
  if(failed)return <button className="underline" onClick={()=>retry(attempt+1)}>{en?'Image failed · Retry':'تعذر عرض الصورة · إعادة المحاولة'}</button>;
  return url?<button type="button" className="block max-w-full" onClick={()=>zoom(!large)} aria-expanded={large}>
    <img alt={en?'Applicant portrait':'صورة المتقدم'} src={url} className={'rounded-xl object-contain '+(large?'max-h-[75vh] w-full':'size-28')}/>
    <span className="text-xs underline">{large?(en?'Reduce':'تصغير'):(en?'Enlarge':'تكبير')}</span>
  </button>:<span>…</span>
}

type Act=(entry:Entry,decision:string,reason:string,photo:string)=>Promise<void>;
function WhatsAppReminder({row,phone,en,live}:{row:Entry;phone:string;en:boolean;live:boolean}){
  const [english,language]=useState(en);
  const t=(ar:string,eng:string)=>en?eng:ar;
  const [last,record]=useState(row.lastDelivery);
  useEffect(()=>record(row.lastDelivery),[row.lastDelivery]);
  const [sending,send]=useState(false);
  const [problem,problemText]=useState('');
  const approved=row.status==='approved';
  const finish=live&&['initial','incomplete'].includes(row.status);
  const alerts=live&&!approved&&!finish&&row.deviceState!=='on';
  const url=location.origin+'/elite?view=bronze-application&lang='+(english?'en':'ar')+(alerts?'&alerts=1':'');
  const message=english?
    'Welcome to CityEve Elite 👑\n\n'+(approved?'Your Bronze membership has been approved. Open your digital card.':finish?'Your Bronze application has preliminary approval. Please complete your details.':alerts?'We received your Bronze application. Enable notifications to follow your application and receive updates.':'We received your Bronze application. Follow its status from your account.')+'\n\nSign in with the account you used to apply. 👇\n'+url:
    'أهلًا بك في CityEve Elite 👑\n\n'+(approved?'تمت الموافقة النهائية على عضويتك البرونزية. افتح بطاقتك الرقمية.':finish?'تمت الموافقة المبدئية على طلب عضويتك البرونزية. من فضلك استكمل بياناتك.':alerts?'تم استلام طلب عضويتك البرونزية. فعّل الإشعارات لمتابعة حالة طلبك واستلام نتيجة المراجعة.':'تم استلام طلب عضويتك البرونزية. تقدر تتابع حالة طلبك من حسابك.')+'\n\nسجّل الدخول بنفس الحساب اللي قدّمت منه الطلب 👇\n'+url;
  return <div className="mt-3 space-y-2 text-sm">
    <div className="grid max-w-md gap-1 rounded-xl border border-stone-200 bg-stone-50 p-3 text-stone-900">
      {[[t('إشعارات CityEve العامة','CityEve general notifications'),row.generalDeviceState],[t('إشعارات العضوية','Membership notifications'),row.deviceState]].map(([label,state])=>
        <div key={label} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <span>{label}</span>
          <strong className={state==='on'?'text-green-800':state==='off'?'text-red-800':'text-stone-600'}>
            {state==='on'?t('🟢 مفعّلة','🟢 Enabled'):state==='off'?t('🔴 متوقفة','🔴 Off'):
            state==='denied'?t('🔴 الإذن مرفوض','🔴 Permission denied'):
            state==='unsupported'?t('⚪ الجهاز غير مدعوم','⚪ Unsupported'):
            state==='failed'?t('تعذّر التفعيل','Activation failed'):
            state==='none'||state==='later'?t('🟠 لم يتم التفعيل','🟠 Not enabled'):t('⚪ غير معروفة','⚪ Unknown')}
          </strong>
        </div>)}
    </div>
    {(approved||finish)&&<div className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-stone-900">
      <b>{t('آخر محاولة لإرسال الموافقة','Last approval notification')}</b>
      {last?<><p>{new Date(last.at).toLocaleString(en?'en-GB':'ar-EG',{timeZone:'Africa/Cairo'})}</p>
        <p>{deliveryText(last,en)}</p>
        <small>{t('قبول خدمة الإرسال لا يؤكد وصول الرسالة أو قراءتها.','Provider acceptance does not confirm receipt or reading.')}</small></>:<p>{t('لا توجد نتيجة مسجلة لهذه الموافقة.','No recorded result for this approval.')}</p>}
      {live&&last?.notification!=='accepted'&&<button type="button" disabled={sending} className="block rounded-lg border p-2 font-bold" onClick={async()=>{
        if(sending||!window.confirm(t('إرسال إشعار الموافقة لهذا العضو الآن؟','Send this member an approval alert now?')))return;
        send(true);problemText('');
        try{
          const outcome=await request('retryApproval',{id:row.id,expected:row.status,reviewedAt:row.reviewedAt});
          row.lastDelivery=outcome;
          record(outcome);
        }
        catch{problemText(t('تعذّر الإرسال. انتظر دقيقة وحدّث القائمة للتأكد من الحالة.','Unable to send. Wait a minute and refresh the list.'))}
        finally{send(false)}
      }}>{sending?'…':t('إعادة إرسال إشعار الموافقة','Retry approval alert')}</button>}
      <p role="status">{problem}</p>
    </div>}
    {['pending','initial','incomplete','submitted','approved'].includes(row.status)&&<>
      <p>{!live?t('وضع التجربة · رابط متابعة الطلب فقط','Pilot · Application status link only'):finish?t('رابط استكمال البيانات','Complete details link'):alerts?t('رابط تفعيل الإشعارات','Enable alerts link'):t('رابط متابعة الطلب','Application status link')}</p>
      <div className="flex flex-wrap items-center gap-2">
        <select className="rounded-lg border bg-white p-2" aria-label={t('لغة الرسالة','Message language')} value={english?'en':'ar'} onChange={e=>language(e.target.value==='en')}><option value="ar">عربي</option><option value="en">English</option></select>
        {/^\d{8,15}$/.test(phone)?<a className="rounded-lg bg-green-800 px-3 py-2 font-bold text-white" href={'https://wa.me/'+phone+'?text='+encodeURIComponent(message)} target="_blank" rel="noopener noreferrer">{t('تذكير عبر واتساب','WhatsApp reminder')}</a>:<span>{t('راجع رقم الموبايل','Check phone number')}</span>}
      </div>
    </>}
  </div>
}
type SavedCorrection=(patch:Partial<Entry>)=>void;
function CorrectionForm({row,en,close,saved}:{row:Entry;en:boolean;close:()=>void;saved:SavedCorrection}){
  const [saving,wait]=useState(false);
  const [warning,warn]=useState('');
  const t=(ar:string,eng:string)=>en?eng:ar;
  const style="mt-1 block w-full min-w-0 rounded-lg border border-stone-400 bg-white p-2 text-base text-neutral-950";
  const fields=[
    ['name','الاسم في الطلب','Application name',row.name],
    ['phone','الهاتف','Phone',row.phone],
    ['approxAge','السن التقريبي','Approximate age',String(row.approxAge??'')],
    ['governorate','المحافظة','Governorate',row.governorate],
    ['area','المنطقة','Area',row.area],
    ...(row.completion?[
      ['ar','الاسم الثنائي بالعربية','Arabic two-part name',row.completion.ar],
      ['en','الاسم الثنائي بالإنجليزية','English two-part name',row.completion.en],
      ['country','الجنسية','Nationality',row.completion.country],
      ['job','المهنة','Occupation',row.completion.job]
    ]:[])
  ] as string[][];
  return <form dir={en?'ltr':'rtl'} className="rounded-xl border border-amber-600 bg-stone-50 p-3 text-stone-950 dark:bg-stone-900 dark:text-white" onSubmit={async e=>{
    e.preventDefault();
    if(saving)return;
    const form=new FormData(e.currentTarget);
    const data={...Object.fromEntries(form),interests:form.getAll('interests')};
    const invalid=[...Object.keys(bronzeFields(data).errors),...(row.completion?validate(data).errors:[])];
    if(invalid.length){
      const labels=fields.filter(([key])=>invalid.includes(key)).map(([,ar,eng])=>t(ar,eng));
      warn(t('راجع البيانات المدخلة','Check your entries')+' '+labels.join('، '));return;
    }
    wait(true);warn('');
    try{
      const result=await request('correctApplication',{id:row.id,expected:row.status,revision:row.revision,fields:data});
      saved(result.patch);
    }catch(err){
      warn(err instanceof Error && err.message==='409'?t('الطلب اتغيّر. حدّث الصفحة وراجع البيانات.','Application changed. Refresh and review it.'):t('تعذّر الحفظ. راجع البيانات وحاول تاني.','Unable to save. Check the details and retry.'));
    }finally{wait(false)}
  }}>
    <h4 className="font-bold">{t('تعديل البيانات','Edit details')}</h4>
    <p className="mb-3 text-sm">{t('الحفظ يسجّل التعديلات دون الموافقة على الطلب.','Saving records the changes without approving the application.')}</p>
    <fieldset disabled={saving} className="grid min-w-0 gap-3 sm:grid-cols-2">
      {fields.map(([key,ar,eng,value])=><label key={key} className="min-w-0">{t(ar,eng)}
        <input className={style} name={key} dir={key==='phone'||key==='en'?'ltr':'auto'} defaultValue={value??''} required={key!=='job'} />
      </label>)}
      <label>{t('النوع','Gender')}<select className={style} name="gender" required defaultValue={row.gender||''}>
        <option value="">{t('اختر','Select')}</option><option value="male">{t('ذكر','Male')}</option><option value="female">{t('أنثى','Female')}</option>
      </select></label>
      {row.completion&&<label>{t('الحالة الاجتماعية','Marital status')}<select className={style} name="social" required defaultValue={row.completion.social}>
        {Object.entries(choices).map(([key,v])=><option key={key} value={key}>{v[en?1:0]}</option>)}
      </select></label>}
      <div className="sm:col-span-2"><b>{t('الحفلات المفضلة','Preferred events')}</b>
        <div className="flex flex-wrap gap-3">{parties.map(([key,ar,eng])=><label key={key}><input name="interests" type="checkbox" value={key} defaultChecked={row.interests?.includes(key)}/> {t(ar,eng)}</label>)}</div>
      </div>
      {warning&&<p role="alert" className="sm:col-span-2">{warning}</p>}
      <button className="rounded-lg bg-amber-200 p-3 font-bold text-black">{saving?'…':t('حفظ التعديلات','Save changes')}</button>
      <button type="button" onClick={close} className="rounded-lg border p-3">{t('إلغاء','Cancel')}</button>
    </fieldset>
  </form>
}
function RecordView({row,en,act,busy,publicMode,identity,saved}:{saved:SavedCorrection;identity?:boolean;publicMode?:boolean;row:Entry;en:boolean;act:Act;busy:boolean}){
  const [correcting,correct]=useState(false);
  const [decision,choose]=useState('');
  const [reason,explain]=useState('');
  const [photo,change]=useState('');
  const t=(ar:string,eng:string)=>en?eng:ar;
  const options:Record<string,string>={
    idApprove:t('اعتماد توثيق الهوية','Verify identity'),idHold:t('تأجيل للمراجعة','Defer review'),
    idDecline:t('رفض التوثيق','Decline verification'),idRevoke:t('سحب التوثيق','Withdraw verification'),
    initial:t('موافقة مبدئية','Preliminary approval'),incomplete:t('طلب استكمال البيانات','Awaiting further details'),
    approved:t('تأكيد اكتمال البيانات وإصدار العضوية لسنة','Confirm completion and issue one-year membership'),
    rejected:t('رفض وحذف الصورة','Decline and remove photo'),replace:t('رفع صورة بديلة','Replace photo'),
    removePhoto:t('حذف الصورة فقط','Remove photo only'),delete:t('حذف الطلب والصورة نهائيًا','Delete application and photo permanently')
  };
  const next:Record<string,string>={pending:'initial',initial:'incomplete',incomplete:'approved',submitted:'approved'};
  const phone=row.phone?.replace(/^00/,'').replace(/^0(?=1)/,'20').replace(/\D/g,'');
  const idActions=!(row.ownerEntry||publicMode)?[]:row.identityState==='verified'?['idRevoke']:
    ['pending','held'].includes(row.identityState||'')?[...(row.status==='approved'&&row.photoVersion?['idApprove']:[]),...(row.identityState==='pending'?['idHold']:[]),'idDecline']:[];
  const needsReason=['rejected','idRevoke','idDecline'].includes(decision);
  const actions=identity?idActions:[...(row.identityState==='verified'?idActions:[]),...(next[row.status]?[...(row.photoVersion&&!row.incomplete&&!((row.ownerEntry||publicMode)&&['initial','incomplete'].includes(row.status))?[next[row.status]]:[]),'rejected','delete']:[]),
    ...(row.status==='rejected'?[]:['replace',...(row.photoVersion?['removePhoto']:[])])];
  return <article className="space-y-3 rounded-2xl border border-amber-900/20 bg-white p-4 text-neutral-900">
    <div className="flex flex-wrap items-start gap-4">
      {row.photoVersion?<Portrait id={row.id} en={en}/>:<span>{t('بدون صورة','No photo')}</span>}
      <div className="min-w-0 flex-1 space-y-1">
        <h3 className="break-words text-lg font-bold">{row.name}</h3>
        <p className="font-bold text-amber-900">{t('برونزية','Bronze')} · {details(row,en)}</p>
        {row.incomplete && row.status==='pending' && <p className="text-red-800">{t('طلب غير مكتمل · في انتظار تحديث بيانات العضو','Incomplete · Awaiting applicant update')}</p>}
        {row.updatedAt && <p>{t('آخر تعديل ','Last edited ')}{new Date(row.updatedAt).toLocaleString(en?'en-GB':'ar-EG',{timeZone:'Africa/Cairo'})}</p>}
        <p>{new Date(row.createdAt).toLocaleString(en?'en-GB':'ar-EG',{timeZone:'Africa/Cairo'})}</p>
        <bdi dir="ltr">{row.phone}</bdi>
        {row.deviceState&&<WhatsAppReminder row={row} en={en} phone={phone} live={!!(row.ownerEntry||publicMode)}/>}
        <div className="flex flex-wrap gap-4 font-bold underline">
          <a href={'tel:'+row.phone}>{t('اتصال','Call')}</a>
          <a className="text-green-800" href={'https://wa.me/'+phone} target="_blank" rel="noreferrer">{t('واتساب','WhatsApp')}</a>
        </div>
      </div>
    </div>
    <p>{row.gender==='male'?t('ذكر','Male'):row.gender==='female'?t('أنثى','Female'):'—'} · {t('السن التقريبي ','Approximate age ')}{row.approxAge ?? '—'}</p>
    <p className="break-words">{row.governorate} · {row.area}</p>
    <p>{t('الحفلات المفضلة','Favorite parties')} · {parties.filter(p=>row.interests?.includes(p[0])).map(p=>p[en?2:1]).join(en?', ':'، ')||'—'}</p>
    {row.ownerEntry && ['initial','incomplete'].includes(row.status) && <a className="block font-bold underline" href={'/elite?view=bronze-application&lang='+(en?'en':'ar')}>{t('استكمال بيانات عضويتي','Complete my membership')}</a>}
    {row.completion && <section className="rounded-xl bg-stone-100 p-4 leading-7">
      <h4 className="font-bold">{t('بيانات الاستكمال','Submitted details')}</h4>
      <p>{row.completion.ar} · <bdi>{row.completion.en}</bdi></p>
      <p>{t('الجنسية','Nationality')} · {row.completion.country}</p>
      <p>{t('المهنة','Occupation')} · {row.completion.job||'—'}</p>
      <p>{t('الحالة الاجتماعية','Marital status')} · {choices[row.completion.social as keyof typeof choices]?.[en?1:0]}</p>
      <p>{t('إقرار بصحة البيانات وقبول الميثاق، إصدار ','Details confirmed and charter accepted, version ')}{row.completion.version} · {new Date(row.completion.acceptedAt).toLocaleString(en?'en-GB':'ar-EG',{timeZone:'Africa/Cairo'})}</p>
    </section>}
    {row.number&&<div className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-blue-950">
      <strong>{identityLabel(row.identityState,en)}</strong>
      {row.reviewedAt&&<p>{t('تاريخ العضوية','Joined')} · {new Date(row.reviewedAt).toLocaleDateString(en?'en-GB':'ar-EG',{timeZone:'Africa/Cairo'})}</p>}
      {row.identityRequested&&<p>{t('طلب التوثيق','Verification requested')} · {new Date(row.identityRequested).toLocaleString(en?'en-GB':'ar-EG',{timeZone:'Africa/Cairo'})}</p>}
      {row.identityReason&&<p className="break-words">{t('السبب الداخلي','Internal reason')} · {row.identityReason}</p>}
    </div>}
    {!identity&&row.number&&<VenueReviews en={en} id={row.id} request={request} active={row.status==='approved'}/>}
    {row.reason && <p className="break-words text-red-800">{t('سبب الرفض','Reason')} · {row.reason}</p>}
    {correcting ? <CorrectionForm row={row} en={en} close={()=>correct(false)} saved={patch=>{correct(false);saved(patch)}}/> :
    <fieldset disabled={busy} className="flex flex-wrap gap-2">
      {!identity&&!row.number&&['pending','initial','incomplete','submitted'].includes(row.status)&&
        <button type="button" className="rounded-lg bg-[#471225] p-2 font-bold text-white" onClick={()=>{choose('');correct(true)}}>{t('تعديل البيانات','Edit details')}</button>}
      {actions.map(a=><button key={a} onClick={()=>{choose(a);change('');explain('')}} className={'rounded-lg border p-2 text-sm font-semibold '+(['delete','removePhoto','rejected','idRevoke','idDecline'].includes(a)?'text-red-800':'text-green-900')}>{options[a]}</button>)}
    </fieldset>}
    {decision && <form className="grid gap-3 rounded-xl bg-stone-100 p-3" onSubmit={async e=>{
      e.preventDefault(); if(busy)return;
      await act(row,decision,reason,photo);
    }}>
      <b>{options[decision]}</b>
      {row.identityState==='verified'&&['replace','removePhoto'].includes(decision)&&<p>{t('سيتم إيقاف التوثيق لحين مراجعة جديدة.','This will clear verification until a new review.')}</p>}
      {needsReason && <label>{t('السبب مطلوب وسيُحفظ للإدارة','Reason required for the admin record')}<textarea required maxLength={500} className="block w-full rounded-lg border bg-white p-3" value={reason} onChange={e=>explain(e.target.value)}/></label>}
      {decision==='replace' && <PhotoPicker en={en} busy={busy} value={photo} change={change}/>}
      <div className="flex gap-4"><button disabled={busy||(needsReason&&!reason.trim())||(decision==='replace'&&!photo)} className="rounded-lg bg-[#471225] px-4 py-2 text-white disabled:opacity-50">{t('تأكيد','Confirm')}</button>
      <button type="button" disabled={busy} onClick={()=>choose('')}>{t('إلغاء','Cancel')}</button></div>
    </form>}
  </article>
}

export function QueueBadge({value,en}:{value?:number;en:boolean}){
  if(!value||value<1)return null;
  return <span className="ms-1 inline-flex min-h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-red-700 px-1.5 text-xs font-bold tabular-nums text-white ring-1 ring-white/60" aria-label={en?value+' pending requests':'طلبات بانتظار المراجعة '+value}>{value.toLocaleString(en?'en-GB':'ar-EG')}</span>
}
export function Review({en,approved,identity=false,finalOnly=false,counts,refreshCounts}:{en:boolean;approved:boolean;identity?:boolean;finalOnly?:boolean;counts:Record<string,number>;refreshCounts:()=>void}){
  const [settings,configure]=useState<{active:boolean;mailReady:boolean;pushKey:string}>();
  const [notice,report]=useState('');
  const [query,search]=useState('');
  const [totals,summary]=useState<{total:number;verified:number}>();
  const [filter,filterBy]=useState('all');
  const [stage,select]=useState(identity?'identityPending':approved?'approved':finalOnly?'submitted':'pending');
  const [rows,set]=useState<Entry[]>([]);
  const [next,page]=useState('');
  const [busy,wait]=useState(true);
  const [error,fail]=useState(false);
  const [cleanup,warn]=useState(false);
  const t=(ar:string,eng:string)=>en?eng:ar;
  async function read(after='',stageName=stage,reuse=false){
    wait(true);fail(false);
    try{
      const data=await directoryPage(stageName,after,reuse,rows,totals);
      if(!after)summary(data.totals);
      configure({active:data.active,mailReady:data.mailReady,pushKey:data.pushKey});
      set(data.rows);page(data.next||'');warn(data.cleanup);
    }catch{fail(true)}finally{wait(false)}
  }
  useEffect(()=>{void read('',stage,true)},[]);
  const act:Act=async(row,decision,reason,photo)=>{
    wait(true);fail(false);
    try{
      const result=await request(decision.startsWith('id')?'identityReview':'review',{id:row.id,identityRevision:row.identityRevision,revision:row.revision,expected:row.status==='expired'?'approved':row.status,decision,reason,photo,photoVersion:row.photoVersion});
      report(result.delivery?(decision==='idApprove'?t('تم توثيق الهوية. ','Identity verified. '):'')+deliveryText(result.delivery,en):decision.startsWith('id')?t('تم حفظ قرار التوثيق','Verification decision saved'):decision==='initial'?t('تمت الموافقة دون إرسال تنبيهات في وضع التجربة','Approved without alerts in test mode'):'');
      if(result.cleanup)warn(true);
      refreshCounts();
      await read();
    }catch{fail(true)}finally{wait(false)}
  };
  const total=next?totals?.total:rows.length;
  const verified=next?totals?.verified:rows.filter(r=>r.identityState==='verified').length;
  const filtered=approved&&!identity&&filter!=='all'?rows.filter(row=>(row.identityState==='verified')===(filter==='verified')):rows;
  const visible=filtered.filter(row=>matchesMember(row,query));
  return <section className="space-y-4 py-4">
    <div className="flex flex-wrap items-center gap-3 rounded-xl bg-[#471225] p-3 font-bold text-white">
      <span>{t('الإجمالي','Total')} {total??'…'}</span>
      {approved&&!identity&&<><span>{t('موثّقون','Verified')} {verified??'…'}</span>
      <span>{t('غير موثّقين','Unverified')} {total!=null&&verified!=null?total-verified:'…'}</span></>}
    </div>
    {finalOnly&&<BronzeTest en={en}/>}
    <DirectorySearch en={en} value={query} change={search}/>
    {next&&(query.trim()||filter!=='all')&&<p role="status">{t('نتائج ضمن الأعضاء المحمّلين','Matches in loaded records')} · {visible.length} / {rows.length}</p>}
    {!approved && !finalOnly && settings && <div className="grid gap-3 rounded-2xl border border-amber-600 bg-amber-50 p-4 text-stone-900">
      <strong>{t('استكمال البرونزية وتنبيهات الموافقة المبدئية','Bronze completion and approval alerts')}</strong>
      <label className="flex items-center gap-3 font-bold">
        <input type="checkbox" role="switch" disabled={busy} checked={settings.active} onChange={async e=>{
          const active=e.target.checked;
          if(active && !confirm(t('تفعيل الاستكمال للجميع وإرسال تنبيهات الموافقات الجديدة؟','Enable completion for all and notify newly approved applicants?')))return;
          wait(true);report('');
          try{await request('mode',{active});await read()}catch{fail(true)}finally{wait(false)}
        }}/>
        {settings.active?t('مفعّل للجميع','Live for all'):t('تجربة لحسابي فقط','Test on my account only')}
      </label>
      {!settings.mailReady && <small>{t('البريد متوقف لحين إعداد Resend','Email unavailable until Resend is configured')}</small>}
      <Device admin en={en} pushKey={settings.pushKey}/>
      <p role="status">{notice}</p>
    </div>}
    <nav className="flex flex-wrap gap-2">
      {identity&&[['identityPending','بانتظار المراجعة','Pending'],['identityHeld','مؤجلة','Deferred'],['identityVerified','موثّقة','Verified'],['identityDeclined','مرفوضة','Declined'],['identityRevoked','مسحوبة','Withdrawn']].map(([id,ar,eng])=>
        <button key={id} disabled={busy} aria-pressed={stage===id} className="rounded-xl border p-3 aria-pressed:bg-[#471225] aria-pressed:text-white" onClick={()=>{select(id);set([]);page('');report('');void read('',id,true)}}>{t(ar,eng)}<QueueBadge value={counts[id]} en={en}/></button>)}
      {approved&&!identity&&[['all','الكل','All'],['verified','موثّقون','Verified'],['other','غير موثّقين','Unverified']].map(([id,ar,eng])=>
        <button key={id} aria-pressed={filter===id} className="rounded-xl border p-3 aria-pressed:bg-[#471225] aria-pressed:text-white" onClick={()=>filterBy(id)}>{t(ar,eng)}</button>)}
      {!approved && !finalOnly && [['pending','بانتظار المراجعة','Pending'],['initial','موافقة مبدئية','Preliminary'],['incomplete','بانتظار البيانات','Awaiting details'],['submitted','بانتظار الاعتماد النهائي','Final review'],['rejected','المرفوضة','Declined']].map(([id,ar,eng])=>
        <button key={id} disabled={busy} aria-pressed={stage===id} className="rounded-xl border p-3 aria-pressed:bg-[#471225] aria-pressed:text-white" onClick={()=>{select(id);set([]);page('');void read('',id,true)}}>{t(ar,eng)}<QueueBadge value={counts[id]} en={en}/></button>)}
      <button disabled={busy} className="underline" onClick={()=>{clearAdminLists();refreshCounts();void read()}}>{t('تحديث','Refresh')}</button>
    </nav>
    {(approved||finalOnly)&&notice&&<p role="status" className="rounded-lg bg-blue-50 p-3 text-blue-950">{notice}</p>}
    {cleanup && <p className="rounded-lg bg-amber-100 p-3">{t('يوجد حذف صور لم يتم تأكيده بعد. ','Some photo deletions are unconfirmed. ')}
      <button disabled={busy} className="underline" onClick={async()=>{wait(true);fail(false);try{warn((await request('cleanup',{})).cleanup)}catch{fail(true)}finally{wait(false)}}}>{t('إعادة محاولة الحذف','Retry cleanup')}</button></p>}
    {error && <p role="alert">{t('تعذر إتمام العملية. حدّث القائمة وتأكد من الحالة قبل إعادة المحاولة.','Could not complete the action. Refresh to check before retrying.')}</p>}
    {busy && <p role="status">…</p>}
    {!busy&&!error&&!visible.length&&<p>{next?t('لا نتائج في البيانات المحمّلة حتى الآن.','No matches in loaded records yet.'):t('لا توجد سجلات حاليًا','No records yet')}</p>}
    <div className="space-y-2">{visible.map(row=><DirectoryItem key={stage+row.id+(row.photoVersion||'')} row={row} en={en} Portrait={Portrait}><RecordView saved={patch=>{
      set(old=>old.map(item=>item.id===row.id&&item.revision===row.revision?{...item,...patch}:item));
      report(Object.keys(patch).length?t('تم حفظ التعديلات دون تغيير حالة الطلب.','Changes saved. Application status unchanged.'):t('لم تتغير البيانات.','No changes.'));
    }} identity={identity} key={row.id+row.identityRevision+row.revision+stage+(row.photoVersion||'')} row={row} en={en} publicMode={settings?.active} act={act} busy={busy}/></DirectoryItem>)}</div>
    {next&&<MoreMembers key={stage+next} en={en} busy={busy} auto={!error&&!query.trim()&&filter==='all'} load={()=>void read(next)}/>} 
  </section>
}

type Completion={ar:string;en:string;country:string;social:string;job:string;version:string;acceptedAt:number};
function BronzeTest({en}:{en:boolean}){
  const t=(ar:string,english:string)=>en?english:ar;
  const [row,set]=useState<(Entry & {runId:string})|null>(null);
  const [state,stage]=useState('idle');
  async function start(){
    stage('busy');
    try{
      const first=await request('testStart',{});
      const next=await request('testInitial',{runId:first.runId});
      if(first.status!=='pending'||next.status!=='initial'||next.runId!==first.runId)throw Error();
      set(next);stage('form');
    }catch(e:any){stage(e.message==='completionDisabled'?'disabled':'failed')}
  }
  async function verify(){
    stage('busy');
    try{
      const receipt=await request('testInbox');
      if(!row || receipt.runId!==row.runId || receipt.status!=='submitted')throw Error();
      stage('received');
    }catch{stage('unconfirmed')}
  }
  return <section className="my-3 space-y-3 rounded-xl border border-amber-600 p-3">
    <strong>{t('اختبار الإدارة • طلب منفصل عن الأعضاء','Admin test • separate from members')}</strong>
    {state==='form'&&row?<FinishBronze en={en} row={row} testRun={row.runId} done={verify}/>:
      <button type="button" className="mx-2 rounded-lg bg-amber-200 p-2 text-stone-950" disabled={state==='busy'} onClick={state==='unconfirmed'?verify:start}>
        {state==='busy'?'…':state==='unconfirmed'?t('إعادة التحقق','Check again'):t('بدء اختبار الطلب','Start application test')}
      </button>}
    {state==='received'&&<p role="status">{t('وصل الطلب التجريبي إلى صندوق اختبار الإدارة بانتظار الاعتماد النهائي','Test submission received in the admin test inbox for final review')} · {row?.runId}</p>}
    {state==='disabled'&&<p role="alert">{t('استكمال بيانات الأعضاء متوقف. لم تتغير الإعدادات.','Member completion is disabled. Settings unchanged.')}</p>}
    {['failed','unconfirmed'].includes(state)&&<p role="alert">{t('لم يتم تأكيد وصول الطلب التجريبي','Test receipt not confirmed')}</p>}
  </section>
}

function FinishBronze({en,row,done,testRun}:{en:boolean;testRun?:string;row:Entry;done:(v:Entry)=>void}){
  const t=(ar:string,english:string)=>en?english:ar;
  const [open,show]=useState(false);
  const [busy,wait]=useState(false);
  const [error,fail]=useState('');
  const [correct,confirm]=useState(false);
  const [accept,agree]=useState(false);
  const controls='mt-2 block w-full rounded-xl border border-stone-300 bg-white p-3 text-base text-neutral-950';
  const gold='rounded-xl bg-amber-200 px-5 py-3 font-bold text-[#421b0e] disabled:opacity-50';
  const fields=[
    ['ar','الاسم الثنائي بالعربي','Two-part name in Arabic'],
    ['en','الاسم الثنائي بالإنجليزي','Two-part name in English'],
    ['country','الجنسية','Nationality'],
    ['job','المهنة أو مجال العمل (اختياري)','Occupation or field (optional)']
  ];
  if(!open)return <section className="space-y-4 rounded-2xl border border-amber-600/50 p-5">
    <h2 className="text-xl font-bold">{details(row,en)}</h2>
    <p>{t('استكمل بياناتك واقرأ الميثاق قبل إرسال طلبك للاعتماد النهائي.','Complete your details and read the charter before final review.')}</p>
    <button type="button" className={gold} onClick={()=>show(true)}>{t('استكمال بيانات العضوية','Complete membership details')}</button>
  </section>;
  return <form className="space-y-6 rounded-2xl border border-amber-600/40 bg-white p-4 dark:bg-[#37101d] sm:p-7" onSubmit={async e=>{
    e.preventDefault();
    if(!correct||!accept||busy)return;
    const form=e.currentTarget;
    const {fields:values,errors}=validate(Object.fromEntries(new FormData(form)));
    if(errors.length){
      const key=errors[0];
      fail(key==='ar'?t('اكتب اسمين بالعربي بينهما مسافة.','Enter two Arabic names separated by a space.'):
        key==='en'?t('اكتب اسمين بالإنجليزي بينهما مسافة.','Enter two English names separated by a space.'):
        t('راجع الجنسية والحالة الاجتماعية.','Check your nationality and marital status.'));
      form.querySelector<HTMLElement>('[name="'+key+'"]')?.focus();
      return;
    }
    fail('');wait(true);
    try{
      const result=await request(testRun?'testFinish':'finish',{...(testRun?{runId:testRun}:{}),...values,correct,accept,version,revision:row.revision});
      done({...result,pushKey:row.pushKey,notices:[{kind:'submitted',at:Date.now()},...(row.notices||[])].slice(0,20)});
    }catch(e:any){
      fail(e.message==='409'?t('تغيّرت حالة الطلب أو نقصت بياناته. حدّث الصفحة وراجع الطلب.','Request changed or incomplete. Refresh and check the application.'):t('لم نتمكن من تأكيد الحفظ. راجع حالة الطلب قبل المحاولة مجددًا.','Save not confirmed. Check your status before retrying.'));
    }finally{wait(false)}
  }}>
    <header><h2 className="text-xl font-bold">{t('استكمال بيانات العضوية البرونزية','Complete your Bronze membership')}</h2>
      <p className="mt-2">{t('مرحبًا، ','Welcome, ')}<bdi>{row.name}</bdi></p>
      <p className="mt-3 leading-relaxed">{t('يرجى كتابة اسمك الثنائي بالعربية والإنجليزية بالشكل الذي ترغب في ظهوره على بطاقة عضويتك الشخصية.','Enter your first and last names in Arabic and English exactly as you want them to appear on your membership card.')}</p></header>
    <fieldset disabled={busy} className="grid gap-4 sm:grid-cols-2">
      {fields.map(([key,ar,eng])=><label key={key}>{t(ar,eng)}
        <input name={key} defaultValue={testRun?({ar:'عضو تجريبي',en:'Test Member',country:'Egypt'} as Record<string,string>)[key]:undefined} required={key!=='job'} maxLength={key==='country'?70:100} dir={key==='ar'?'rtl':key==='en'?'ltr':'auto'} className={controls}/>
        {key==='job'&&<small>{t('معرفة مجال عملك تساعدنا في دعوتك للمناسبات والفعاليات التي تخص مجال عملك.','Your field helps us invite you to relevant professional events.')}</small>}
      </label>)}
      <label>{t('الحالة الاجتماعية','Marital status')}
        <select required className={controls} name="social" defaultValue={testRun?"single":""}>
          <option value="" disabled>{t('اختر','Select')}</option>
          {Object.entries(choices).map(([k,v])=><option key={k} value={k}>{v[en?1:0]}</option>)}
        </select>
      </label>
    </fieldset>
    <p className="text-sm">{t('المهنة والجنسية والحالة الاجتماعية للإدارة فقط. العضوية البرونزية لا تحمل علامة توثيق الهوية.','Only management sees occupation, nationality and marital status. Bronze does not carry an identity verification badge.')}</p>
    <section className="rounded-xl bg-amber-50 p-4 leading-7 text-stone-900">
      <h3 className="font-bold">{t('ميثاق عضوية CityEve Elite · الإصدار ','CityEve Elite membership charter · Version ')}{version}</h3>
      <p>{t('هدفنا بناء مجتمع قائم على الثقة المتبادلة والاحترام والمسؤولية بين الأعضاء والأماكن والمنظمين.','Our community is built on mutual trust, respect and responsibility among members, venues and organizers.')}</p>
      <ol className="mt-3 list-decimal space-y-2 ps-6">{terms.map((item,i)=><li key={i}>{item[en?1:0]}</li>)}</ol>
    </section>
    <fieldset disabled={busy} className="space-y-4">
      {([
        [correct, confirm, t('أقر بصحة جميع البيانات المقدمة.','I confirm that all the information I provided is accurate.')],
        [accept, agree, t('قرأت ميثاق العضوية وأوافق على جميع بنوده.','I have read the membership charter and agree to all its terms.')]
      ] as const).map(([checked, change, label], index) => (
        <button key={index} type="button" role="checkbox" aria-checked={checked}
          onClick={() => change(previous => !previous)}
          className={'flex w-full min-h-14 touch-manipulation items-center gap-3 rounded-xl border p-3 text-start font-bold focus-visible:ring-2 focus-visible:ring-amber-500 ' +
            (checked ? 'border-green-700 bg-green-700 text-white' : 'border-stone-400 bg-white text-stone-950 dark:bg-stone-900 dark:text-white')}>
          <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-lg border-2 border-current text-xl">
            {checked ? '✓' : ''}
          </span>
          <span className="min-w-0">{label}</span>
        </button>
      ))}
    </fieldset>
    <p role="status" className="text-sm font-bold">{!correct && !accept
      ? t('اضغط على البندين لتفعيل الإرسال.','Select both statements to enable submission.')
      : !correct ? t('يتبقى الإقرار بصحة البيانات.','Confirm the accuracy of your details.')
      : !accept ? t('يتبقى الموافقة على الميثاق.','Accept the membership charter.')
      : t('تم تحديد البندين. اضغط على إرسال البيانات.','Both selected. Submit your details.')}</p>
    {error&&<p role="alert" className="font-bold text-red-700 dark:text-red-200">{error}</p>}
    <button className={gold+' w-full'} disabled={busy||!correct||!accept}>{busy?'…':t('إرسال البيانات للاعتماد النهائي','Submit for final approval')}</button>
  </form>
}

function deliveryText(result:{mail:string;notification:string},en:boolean){
  const labels:Record<string,string>=en?{accepted:'Accepted by provider',unverified:'Verified email required',setup:'Not configured',device:'No device enabled',expired:'Subscription expired. Re-enable notifications.',key:'Push key rejected'}:
    {accepted:'قبلته خدمة الإرسال',unverified:'يلزم بريد موثّق',setup:'غير مهيأ',device:'لا يوجد جهاز مفعّل',expired:'انتهى اشتراك الجهاز. أعد تفعيل الإشعارات.',key:'رفضت خدمة الإشعارات مفتاح الإرسال'};
  const label=(key:string)=>key==='sending'?(en?'Awaiting result':'بانتظار النتيجة'):key==='skip'?(en?'Not sent':'لم يُرسل'):labels[key]||(en?'Failed':'تعذر الإرسال');
  return (en?'Push: ':'الإشعار: ')+label(result.notification)+(result.mail==='skip'?'':(en?' · Email: ':' · البريد: ')+label(result.mail));
}

function Inbox({en,row}:{en:boolean;row:Entry}){
  return <section className="mx-auto mt-6 max-w-xl rounded-2xl border border-amber-700/30 bg-white p-4 dark:bg-[#37101d]">
    <h2 className="font-bold">{en?'My membership alerts':'تنبيهات عضويتي'}</h2>
    {!row.notices?.length&&<p className="mt-2 text-sm">{en?'No new alerts yet.':'مفيش تنبيهات جديدة حاليًا.'}</p>}
    <ol className="divide-y divide-amber-700/20">{row.notices?.map(({kind,at},i)=><li className="py-3" key={at+'-'+i}>
      <p>{(eliteNotices as Record<string,string[]>)[kind]?.[en?1:0]}</p>
      <time className="text-xs opacity-75">{new Date(at).toLocaleString(en?'en-GB':'ar-EG',{timeZone:'Africa/Cairo'})}</time>
    </li>)}</ol>
  </section>
}
function Device({pushKey,en,first=false,admin=false,prompt=false,owner,refresh}:{first?:boolean;owner?:boolean;refresh?:()=>void;pushKey:string;en:boolean;admin?:boolean;prompt?:boolean}){
  const t=(ar:string,eng:string)=>en?eng:ar;
  const [note,show]=useState('');
  const [busy,wait]=useState(false);
  const [active,set]=useState<boolean>();
  const [dismissed,hide]=useState(false);
  useEffect(()=>{
    let live=true;
    const uid=auth.currentUser?.uid||'';
    async function check(){
      try{if(prompt&&!first&&Number(localStorage.getItem('elite-remind-later:'+uid))>Date.now()){hide(true);return}}catch{}
      if(prompt&&alertIssue())void reportAlert(alertIssue());
      if(!prompt&&!admin&&'Notification' in window&&Notification.permission==='granted')await deviceAction(en,'auto','member').catch(()=>{});
      const on=await registered(uid,admin).catch(()=>false);
      if(live)set(on);
    }
    void check();
    return ()=>{live=false};
  },[en,admin]);
  async function change(action:'enable'|'disable'|'test'){
    wait(true);show('');
    try{
      const result=await deviceAction(en,action,pushKey,admin);
      set(action!=='disable');
      if(result?.delivery){show(deliveryText(result.delivery,en));refresh?.()}
      if(prompt){show(t('تم تفعيل إشعارات العضوية على الجهاز ده.','Membership alerts enabled on this device.'));setTimeout(()=>hide(true),2200)}
    }catch(e:any){
      if(prompt)void reportAlert(alertIssue()||'failed');
      show(e.message==='429'?t('انتظر ٣٠ ثانية بين التجارب','Wait 30 seconds between tests'):
        e.message==='permission'?t('اسمح بالإشعارات من إعدادات المتصفح.','Allow notifications in browser settings.'):
        e.message==='unsupported'?t('المتصفح لا يدعم إشعارات الجهاز.','This browser does not support push.'):
        t('تعذّر تحديث إعدادات الجهاز. راجع الاتصال والأذونات.','Could not update the device. Check permissions and connection.'));
    }finally{wait(false)}
  }
  if(prompt&&(dismissed||active===undefined||(active&&!note)))return null;
  if(prompt&&active)return <p role="status" className="rounded-xl bg-green-100 p-4 text-center text-green-950">{note}</p>;
  if(prompt){
    const issue=alertIssue();
    const content=<section dir={en?'ltr':'rtl'} className="mx-auto max-w-md space-y-4 rounded-2xl border border-amber-600 bg-white p-5 text-center text-stone-950 shadow-lg dark:bg-[#35121e] dark:text-white">
      <h2 className="text-xl font-bold">{first?t('تم استلام طلب عضويتك بنجاح','Application received'):t('تابع تنبيهات عضويتك','Membership alerts')}</h2>
      <p>{issue==='unsupported'?t('افتح الرابط في Chrome أو Safari. على آيفون أضف الموقع للشاشة الرئيسية وافتحه منها.','Open in Chrome or Safari. On iPhone add to Home Screen and open from there.'):issue==='denied'?t('الإشعارات محظورة. اسمح بها من إعدادات الموقع في المتصفح ثم أعد المحاولة.','Allow notifications in browser site settings, then retry.'):t('فعّل الإشعارات واسمح بها في المتصفح علشان توصلك نتيجة المراجعة وتحديثات العضوية.','Enable notifications and allow them in your browser for membership updates.')}</p>
      <p className="text-sm">{t('تقدر تراجع النتيجة في «عضويتي» في أي وقت.','You can also check My membership anytime.')}</p>
      {issue!=='unsupported'&&<button type="button" disabled={busy} className="w-full rounded-xl bg-amber-200 p-3 font-bold text-stone-950" onClick={()=>change('enable')}>{busy?'…':t('تفعيل الإشعارات','Enable notifications')}</button>}
      <p role="status">{note}</p>
      <button type="button" className="p-2 underline" onClick={()=>{
        hide(true);void reportAlert(issue||'later');
        try{localStorage.setItem('elite-remind-later:'+auth.currentUser?.uid,String(Date.now()+86400000))}catch{}
      }}>{t('المتابعة بدون إشعارات','Continue without notifications')}</button>
    </section>;
    return first?<div role="dialog" aria-modal="true" aria-label={t('تنبيهات العضوية','Membership alerts')} className="fixed inset-0 z-[9999] grid place-items-center overflow-y-auto bg-black/60 p-4">{content}</div>:content;
  }
  return <section className="my-4 space-y-3 rounded-xl border border-amber-600/40 p-4">
    <strong>{admin?t('تنبيهات الإدارة لطلبات العضوية','Admin alerts for membership submissions'):prompt?t('تحب نبلّغك بنتيجة طلبك على الجهاز ده؟','Get application updates on this device?'):t('تنبيهات العضوية على هذا الجهاز','Membership alerts on this device')}</strong>
    {!prompt&&<p role="status">{active===undefined?'…':active?t('مفعّلة','Enabled'):t('متوقفة','Off')}</p>}
    {!admin&&<p className="text-sm">{t('تنبيهاتك محفوظة في «عضويتي» حتى لو أوقفت إشعارات الجهاز.','Updates stay in My membership even when device alerts are off.')}</p>}
    <div className="flex flex-wrap gap-3">
      <button type="button" className="rounded-xl bg-[#471225] px-4 py-2 font-bold text-white ring-1 ring-amber-500" disabled={busy||active===undefined||!pushKey} onClick={()=>change(active?'disable':'enable')}>{active?t('إيقاف','Disable'):t('تفعيل الإشعارات','Enable notifications')}</button>
      {owner&&active&&<button type="button" className="underline" disabled={busy} onClick={async()=>{
        wait(true);
        try{show(deliveryText(await request('testDelivery',{}),en))}
        catch(e:any){show(e.message==='429'?t('انتظر ٣٠ ثانية بين التجارب','Wait 30 seconds between tests'):t('تعذرت التجربة','Test failed'))}finally{wait(false)}
      }}>{t('اختبار البريد وكل أجهزتي','Test email and all my devices')}</button>}
      {prompt&&<button type="button" disabled={busy} onClick={()=>hide(true)}>{t('لاحقًا','Later')}</button>}
      {active&&<button type="button" className="rounded-xl border border-amber-600 px-3 py-2" disabled={busy} onClick={()=>change('test')}>{t('إرسال إشعار تجريبي','Send test notification')}</button>}
    </div>
    <p role="status">{busy?'…':note}</p>
  </section>
}
export { request as bronzeRequest, Portrait };

function IdentityRequest({row,en}:{row:Entry;en:boolean}){
  const [busy,wait]=useState(false);
  const [error,fail]=useState('');
  const [sent,done]=useState('');
  const t=(ar:string,eng:string)=>en?eng:ar;
  const state=sent&&sent===row.card?.identityRevision?'pending':row.card?.identityState;
  const link='/elite?view=bronze-application&lang='+(en?'en':'ar');
  return <main dir={en?'ltr':'rtl'} className="min-h-dvh bg-[#faf6ef] px-4 py-10 text-[#431522] dark:bg-[#210912] dark:text-white">
    <section className="mx-auto max-w-xl space-y-5 rounded-2xl border border-amber-600/40 bg-white p-6 leading-8 shadow-sm dark:bg-[#391323]">
      <a className="underline" href={link}>{t('العودة إلى بطاقتي','Back to my card')}</a>
      <h1 className="text-2xl font-bold">{t('طلب توثيق الهوية','Identity verification')}</h1>
      <p>{row.card?.[en?'en':'ar']} · <bdi>{row.number}</bdi></p>
      {state==='verified'||state==='pending'||state==='held'?<p role="status" className="rounded-xl bg-blue-50 p-4 font-bold text-blue-950">
        {state==='verified'?identityLabel(state,en):sent?t('تم إرسال طلب التوثيق للإدارة. طلبك قيد المراجعة.','Request sent. Your identity verification is under review.'):identityLabel('pending',en)}
      </p>:row.status!=='approved'||!row.card?.photo?<p>{t('يلزم وجود عضوية سارية وصورة شخصية. تواصل مع الإدارة.','An active membership and photo are required. Contact the team.')}</p>:<>
        <p>{t('علامة التوثيق بتوضح للأماكن المشاركة إن إدارة CityEve Elite تحققت من هويتك. التوثيق مجاني حاليًا.','The badge lets participating venues know that CityEve Elite has verified your identity. Verification is currently free.')}</p>
        <p>{t('هنراجع بيانات عضويتك الحالية وممكن نتواصل معاك. مش مطلوب ترفع أي مستندات دلوقتي. تغيير الاسم أو الصورة يتطلب مراجعة جديدة.','We will review your membership details and may contact you. No documents are required now. A name or photo change requires a new review.')}</p>
        <button disabled={busy} className="w-full rounded-xl bg-[#173e83] p-3 font-bold text-white disabled:opacity-50" onClick={async()=>{
          if(busy)return;
          wait(true);fail('');
          try{await request('identityRequest',{revision:row.card?.identityRevision});done(row.card?.identityRevision||'')}
          catch(e:any){fail(e.message==='409'?t('تغيّرت حالة الطلب. ارجع للبطاقة لمراجعتها.','Status changed. Return to your card.'):t('تعذر تأكيد الإرسال. راجع بطاقتك قبل المحاولة مجددًا.','Could not confirm submission. Check your card before retrying.'))}
          finally{wait(false)}
        }}>{busy?'…':t('إرسال طلب التوثيق','Submit verification request')}</button>
        {error&&<p role="alert">{error}</p>}
      </>}
    </section>
  </main>
}
