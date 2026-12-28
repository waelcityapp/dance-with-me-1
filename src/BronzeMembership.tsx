import { useState, useEffect } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from './lib/firebase';

type Entry = {id:string; name:string; phone:string; status:string; number?:number; expiresAt?:number};
async function request(action:string, body?:object, after='') {
  const user = auth.currentUser;
  if (!user) throw Error();
  const res = await fetch('/api/club?bronze='+action+'&after='+encodeURIComponent(after), {
    method: body ? 'POST' : 'GET', cache:'no-store',
    headers:{Authorization:'Bearer '+await user.getIdToken(), 'Content-Type':'application/json'},
    body: JSON.stringify(body),
  });
  if (!res.ok || user !== auth.currentUser) throw Error();
  return res.json();
}

function details(row:Entry,en:boolean) {
  if (row.status==='pending') return en?'Application awaiting approval':'طلبك في انتظار موافقة الإدارة';
  if (row.status==='rejected') return en?'Application declined':'لم تتم الموافقة على طلبك';
  if (row.status==='expired') return en?'Membership expired':'انتهت صلاحية العضوية';
  const date = new Date(row.expiresAt!).toLocaleDateString(en?'en-GB':'ar-EG',{timeZone:'Africa/Cairo'});
  return (en?'Bronze #':'البرونزية رقم ')+row.number+(en?' · Valid until ':' · سارية حتى ')+date;
}

export function Apply({en}:{en:boolean}) {
  const [row,set]=useState<Entry>();
  const [busy,wait]=useState(false);
  const [error,fail]=useState(false);
  const [guest,login]=useState(false);
  useEffect(()=>{
    let current=true;
    const stop=onAuthStateChanged(auth,user=>{
      login(!user); set(undefined); fail(false);
      if(user) request('status').then(x=>{if(current && user===auth.currentUser)set(x)}).catch(()=>{if(current)fail(true)});
    });
    return ()=>{current=false;stop()};
  },[]);
  const field='block w-full rounded-xl bg-white p-3 text-neutral-950';
  return <section className="mt-3 rounded-xl border border-amber-200/40 bg-[#37101d] p-4 text-start text-white">
    <strong>{en?'Bronze membership application':'طلب العضوية البرونزية'}</strong>
    <p className="mb-3 text-sm">{en?'One year free from approval. No automatic charges.':'سنة مجانًا من تاريخ موافقة الإدارة، بدون خصم تلقائي.'}</p>
    {guest ? <a className="underline" href={'/login?lang='+(en?'en':'ar')}>{en?'Sign in to apply':'سجّل الدخول لتقديم الطلب'}</a>
    : row?.status==='new' ? <form className="grid gap-3" onSubmit={async e=>{
      e.preventDefault();
      const form=new FormData(e.currentTarget);
      wait(true); fail(false);
      try {set(await request('apply',{name:form.get('name'),phone:String(form.get('phone')).replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-1632))}))}
      catch {fail(true)} finally {wait(false)}
    }}>
      <label>{en?'Full name':'الاسم بالكامل'}<input required name="name" minLength={2} maxLength={100} autoComplete="name" dir="auto" className={field}/></label>
      <label>{en?'Mobile number':'رقم الموبايل'}<input required name="phone" autoComplete="tel" type="tel" dir="ltr" maxLength={22} className={field}/></label>
      <button disabled={busy} className="rounded-xl bg-amber-200 p-2 font-bold text-neutral-950">{busy?'…':en?'Submit for review':'إرسال الطلب للمراجعة'}</button>
    </form> : row ? <p role="status">{details(row,en)}</p> : !error && '…'}
    {error && <p role="alert">{en?'Check your details and try again.':'تعذر إتمام الطلب. راجع البيانات وحاول تاني.'}</p>}
  </section>;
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
