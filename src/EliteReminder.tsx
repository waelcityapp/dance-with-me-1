import {useEffect,useState} from 'react';
import {auth} from './lib/firebase';
import {onAuthStateChanged} from 'firebase/auth';
import {deviceAction,optedOut,registered} from './eliteDevice';

export function EliteReminder({uid,en}:{uid:string;en:boolean}){
  const [state,set]=useState<{finish:boolean;key:string}>();
  const [busy,wait]=useState(false);
  const [note,show]=useState('');
  const later='elite-remind-later:'+uid;
  const t=(ar:string,eng:string)=>en?eng:ar;
  useEffect(()=>{
    let seq=0,last=0;
    async function refresh(force=false){
      const user=auth.currentUser;
      if(!user||user.uid!==uid){seq++;set(undefined);return}
      if(!force&&Date.now()-last<60000)return;
      last=Date.now();
      const n=++seq;
      try{
        const r=await fetch('/api/club?bronze=status&reminder=1',{cache:'no-store',headers:{Authorization:'Bearer '+await user.getIdToken()}});
        if(!r.ok)return;
        const x=await r.json();
        if(n!==seq||auth.currentUser!==user)return;
        if(!x.active){last=Date.now()+3540000;set(undefined);return}
        if(x.status==='new'||x.status==='approved')last=Date.now()+840000;
        if(x.canFinish){set({finish:true,key:''});return}
        if(!['pending','submitted'].includes(x.status)||!x.pushKey||optedOut(uid)||Number(localStorage.getItem(later))>Date.now()||!('Notification' in window)||!('PushManager' in window)||!navigator.serviceWorker){set(undefined);return}
        if(Notification.permission==='granted')await deviceAction(en,'auto','member').catch(()=>{});
        const on=await registered(uid).catch(()=>false);
        if(n===seq&&auth.currentUser===user)set(on?undefined:{finish:false,key:x.pushKey});
      }catch{/* A reminder must never block the home feed. */}
    }
    const stop=onAuthStateChanged(auth,()=>void refresh(true));
    const focus=()=>void refresh();
    const changed=(e:MessageEvent)=>{if(e.data?.type==='ELITE_STATUS_CHANGED')void refresh(true)};
    navigator.serviceWorker?.addEventListener('message',changed);
    window.addEventListener('focus',focus);
    return ()=>{seq++;stop();window.removeEventListener('focus',focus);navigator.serviceWorker?.removeEventListener('message',changed)};
  },[uid,en]);
  if(!state)return null;
  const button='rounded-xl bg-[#53162a] px-4 py-2 font-bold text-white';
  return <aside dir={en?'ltr':'rtl'} className="border-b border-amber-700/30 bg-[#fff3da] text-[#441527] dark:bg-[#35121e] dark:text-amber-50">
    <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3">
      <div className="min-w-0 flex-1 basis-64">
        <strong>{state.finish?t('تمت الموافقة المبدئية على طلب عضويتك','Your membership has preliminary approval'):t('عندك طلب عضوية في CityEve Elite','You have a CityEve Elite application')}</strong>
        <p className="text-sm">{state.finish?t('استكمل بياناتك للحصول على العضوية البرونزية المجانية.','Complete your details for free Bronze membership.'):t('فعّل الإشعارات لمتابعة طلبك واستلام نتيجة المراجعة.','Enable notifications to follow your application and receive the review decision.')}</p>
        {!state.finish&&<span role="status" className="text-sm">{note}</span>}
      </div>
      {state.finish?<a className={button} href={'/elite?view=bronze-application&lang='+(en?'en':'ar')}>{t('استكمال البيانات','Complete details')}</a>:<>
        <button type="button" className={button} disabled={busy} onClick={async()=>{
          if(auth.currentUser?.uid!==uid)return;
          wait(true);
          try{await deviceAction(en,'enable',state.key);set(undefined)}
          catch(e:any){show(e.message==='permission'?t('اسمح بإشعارات الموقع من إعدادات المتصفح.','Allow notifications in browser settings.'):t('تعذّر التفعيل. جرّب من إعدادات إشعارات العضوية.','Could not enable. Try membership notification settings.'))}
          finally{wait(false)}
        }}>{busy?'…':t('تفعيل الإشعارات','Enable notifications')}</button>
        <button type="button" className="p-2 underline" disabled={busy} onClick={()=>{set(undefined);try{localStorage.setItem(later,String(Date.now()+86400000))}catch{}}}>{t('لاحقًا','Later')}</button>
      </>}
    </div>
  </aside>;
}
