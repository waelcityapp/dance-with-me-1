import { bronzeFields } from '../shared/bronzeFields.js';
import { useState, useEffect } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from './lib/firebase';

type Entry = {id:string; name:string; phone:string; status:string; number?:number; expiresAt?:number};
async function request(action:string, body?:object, after='') {
  const user = auth.currentUser;
  if (!user) throw Error('401');
  const res = await fetch('/api/club?bronze='+action+'&after='+encodeURIComponent(after), {
    method: body ? 'POST' : 'GET', cache:'no-store',
    headers:{Authorization:'Bearer '+await user.getIdToken(), 'Content-Type':'application/json'},
    body: JSON.stringify(body),
  }).catch(()=>{throw Error('network')});
  if(user!==auth.currentUser) throw Error('401');
  if(!res.ok) {
    const data=await res.json().catch(()=>null);
    throw Object.assign(Error(String(res.status)),{fields:data?.errors});
  }
  return res.json();
}

function details(row:Entry,en:boolean) {
  if (row.status==='pending') return en?'Application awaiting approval':'طلبك في انتظار موافقة الإدارة';
  if (row.status==='rejected') return en?'Application declined':'لم تتم الموافقة على طلبك';
  if (row.status==='expired') return en?'Membership expired':'انتهت صلاحية العضوية';
  const date = new Date(row.expiresAt!).toLocaleDateString(en?'en-GB':'ar-EG',{timeZone:'Africa/Cairo'});
  return (en?'Bronze #':'البرونزية رقم ')+row.number+(en?' · Valid until ':' · سارية حتى ')+date;
}

const messages:Record<string,[string,string]> = {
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
const emptyDraft = {name:'', phone:''};
function readDraft(uid:string) {
  try {
    const draft = JSON.parse(sessionStorage.getItem(draftKey) || 'null');
    if (uid && draft?.uid === uid && typeof draft.name === 'string' && typeof draft.phone === 'string')
      return { name:draft.name, phone:draft.phone };
    sessionStorage.removeItem(draftKey);
  } catch { /* Storage may be disabled. */ }
  return emptyDraft;
}
function saveDraft(uid:string, values?:typeof emptyDraft) {
  try {
    if (values && (values.name || values.phone)) sessionStorage.setItem(draftKey, JSON.stringify({uid,...values}));
    else sessionStorage.removeItem(draftKey);
  } catch { /* Keep the form usable in memory. */ }
}

export function Apply({en}:{en:boolean}) {
  const [draft,edit]=useState(emptyDraft);
  const [uid,identify]=useState('');
  const [row,set]=useState<Entry>();
  const [busy,wait]=useState(false);
  const [error,fail]=useState('');
  const [guest,login]=useState(false);
  const [issues,mark]=useState<Record<string,string>>({});
  const message=(key:string)=>(messages[key] || messages.unknown)[en?1:0];
  const signin='/login?lang='+(en?'en':'ar');
  useEffect(()=>{
    let current=true;
    let lastUid:string|undefined;
    const stop=onAuthStateChanged(auth,user=>{
      const id=user?.uid || '';
      if(id===lastUid)return;
      lastUid=id;
      identify(id); edit(readDraft(id)); wait(false);
      login(!user); set(undefined); fail(''); mark({});
      if(user) request('status').then(x=>{
        if(!current || user!==auth.currentUser)return;
        if(x.status!=='new'){saveDraft(id); edit(emptyDraft)}
        set(x);
      })
        .catch(e=>{if(current && user===auth.currentUser)fail(e.message || 'unknown')});
    });
    return ()=>{current=false;stop()};
  },[]);
  const field='mt-2 block w-full rounded-xl border border-neutral-300 bg-white p-3 text-base text-neutral-950 focus:outline-amber-600 aria-invalid:border-red-500';
  return <main className="min-h-dvh bg-[#f9f5f0] px-4 py-8 text-[#421b0e] dark:bg-[#210912] dark:text-white">
    <div className="mx-auto max-w-3xl">
      <a className="underline underline-offset-4" href={'/elite?lang='+(en?'en':'ar')+'#membership'}>{en?'Back to memberships':'العودة إلى العضويات'}</a>
      <h1 className="mt-8 text-2xl font-bold">{en?'Bronze membership application':'طلب العضوية البرونزية'}</h1>
      <p className="my-4">{en?'One year free from approval. No automatic charges.':'سنة مجانًا من تاريخ موافقة الإدارة، بدون خصم تلقائي.'}</p>
      {guest ? <a className="underline" href={signin}>{en?'Sign in to apply':'سجّل الدخول لتقديم الطلب'}</a>
      : row?.status==='new' ? <form noValidate className="grid gap-6 rounded-2xl border border-amber-700/30 bg-white p-5 dark:bg-[#37101d] sm:p-8" onSubmit={async e=>{
        e.preventDefault();
        if(busy || !uid || auth.currentUser?.uid!==uid)return;
        const form=e.currentTarget;
        const {name,phone,errors}=bronzeFields(Object.fromEntries(new FormData(form)));
        mark(errors); fail('');
        const first=Object.keys(errors)[0];
        if(first){form.querySelector<HTMLInputElement>('[name="'+first+'"]')?.focus();return}
        wait(true);
        try {
          const result=await request('apply',{name,phone});
          if(auth.currentUser?.uid!==uid)return;
          saveDraft(uid); edit(emptyDraft); set(result);
        } catch(e:any){
          if(auth.currentUser?.uid!==uid)return;
          if(e.fields)mark(e.fields);else fail(e.message || 'unknown')
        } finally {if(auth.currentUser?.uid===uid)wait(false)}
      }}>
        {(['name','phone'] as const).map(key=><div key={key}>
          <label htmlFor={key}>{key==='name'?(en?'Full name':'الاسم بالكامل'):(en?'Mobile number':'رقم الموبايل')}</label>
          <input required id={key} name={key} type={key==='name'?'text':'tel'} autoComplete={key==='name'?'name':'tel'} dir={key==='name'?'auto':'ltr'}
            aria-invalid={!!issues[key]} aria-describedby={key+'-error'} className={field} readOnly={busy}
            value={draft[key]} onChange={e=>{
              if(auth.currentUser?.uid!==uid)return;
              const next={...draft,[key]:e.currentTarget.value};
              edit(next); saveDraft(uid,next);
              if(issues[key])mark(old=>({...old,[key]:''}));
              fail('');
            }}/>
          <p id={key+'-error'} role="alert" className="mt-1 text-sm font-semibold text-red-700 dark:text-red-200">{issues[key] && message(issues[key])}</p>
        </div>)}
        <button disabled={busy} className="rounded-xl bg-amber-200 p-3 font-bold text-neutral-950">{busy?'…':en?'Submit for review':'إرسال الطلب للمراجعة'}</button>
      </form> : row ? <p role="status">{details(row,en)}</p> : !error && '…'}
      {error && <div role="alert" className="mt-4 text-red-700 dark:text-red-200">{message(error)}{' '}
        {error==='401'?<a href={signin} className="underline">{en?'Sign in':'تسجيل الدخول'}</a>:!row&&<button className="underline" onClick={()=>location.reload()}>{en?'Retry':'إعادة المحاولة'}</button>}
      </div>}
    </div>
  </main>;
}

export function Review({en,approved}:{en:boolean;approved:boolean}) {
  const [rows,set]=useState<Entry[]>([]);
  const [next,page]=useState('');
  const [busy,wait]=useState(true);
  const [error,fail]=useState(false);
  async function read(after='') {
    wait(true); fail(false);
    try {
      const data=await request(approved?'approved':'pending',undefined,after);
      set(old=>after?[...old,...data.rows]:data.rows); page(data.next);
    } catch {fail(true)} finally {wait(false)}
  }
  useEffect(()=>{void read()},[]);
  async function decide(row:Entry,ok:boolean) {
    if(!window.confirm((ok?(en?'Approve ':'موافقة على عضوية '):(en?'Decline ':'رفض عضوية '))+row.name+'?'))return;
    wait(true); fail(false);
    try {
      await request('review',{id:row.id,decision:ok?'approved':'rejected'});
      set(old=>old.filter(x=>x.id!==row.id));
    } catch {fail(true)} finally {wait(false)}
  }
  return <div className="space-y-3 py-4">
    <button disabled={busy} className="underline" onClick={()=>read()}>{en?'Refresh':'تحديث'}</button>
    {rows.map(row=><div key={row.id} className="flex flex-wrap items-center gap-4 rounded-xl bg-white p-4 text-neutral-900">
      <b className="break-all">{row.name}</b><bdi dir="ltr">{row.phone}</bdi>
      {details(row,en)}
      {!approved && <><button disabled={busy} onClick={()=>decide(row,true)} className="rounded-xl bg-green-800 p-2 text-white">{en?'Approve Bronze · 1 year free':'قبول البرونزية · سنة مجانًا'}</button>
      <button disabled={busy} onClick={()=>decide(row,false)} className="text-red-800">{en?'Decline':'رفض'}</button></>}
    </div>)}
    {busy?'…':error?<p>{en?'Refresh and try again':'حدث خطأ، حدّث القائمة وحاول مجددًا'}</p>:!rows.length&&!next?<p>{en?'No records yet':'لا توجد سجلات حاليًا'}</p>:null}
    {next && <button disabled={busy} onClick={()=>read(next)}>{en?'More':'المزيد'}</button>}
  </div>
}
