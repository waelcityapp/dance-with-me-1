import { BronzePass, VerifyPass } from './BronzePass';
import { BronzeLabel } from './BronzeLabel';
import { bronzeRequest } from './BronzeMembership';
import { auth as eliteAuth } from './lib/firebase';
import { onAuthStateChanged as watchElite } from 'firebase/auth';
import { Apply } from './BronzeMembership';
import { OwnerShare } from './ShareElite';
import { AppProvider, useApp } from './context/AppContext';
import { Header } from './components/navbar/Header';
import { NotificationsModal } from './components/modals/NotificationsModal';
import { GuestAlertModal } from './components/modals/GuestAlertModal';
import { SupportModal } from './components/modals/SupportModal';
import { CustomAlertModal } from './components/modals/CustomAlertModal';
import { CustomConfirmModal } from './components/modals/CustomConfirmModal';
import { PwaInstallModal } from './components/modals/PwaInstallModal';
import React, { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from './lib/firebase';

const ClubAdmin = React.lazy(() => import('./ClubAdmin'));
const ClubHome = React.lazy(() => import('./ClubHome'));

export default function Club() {
  return <AppProvider elite><EliteLayout /></AppProvider>;
}

function EliteLayout() {
  const access = useEliteAccess();
  const {lang,guestAlertState,closeGuestAlert,isSupportModalOpen,closeSupportModal}=useApp();
  const [bell,setBell]=useState(false);
  const [install,setInstall]=useState(false);
  const login=()=>window.location.assign('/login?lang='+lang);
  return <div dir={lang==='ar'?'rtl':'ltr'} lang={lang}>
    <Header elite verifiedOwner={access.owner} onOpenNotifications={()=>setBell(true)} onOpenAuth={login} onOpenInstallModal={()=>setInstall(true)}/>
    <OwnerShare.Provider value={access.pending && !access.failed ? null : access.referral}><ClubContent en={lang==='en'} {...access}/></OwnerShare.Provider>
    <NotificationsModal isOpen={bell} onClose={()=>setBell(false)}/>
    <PwaInstallModal isOpen={install} onClose={()=>setInstall(false)}/>
    <GuestAlertModal isOpen={guestAlertState.isOpen} reason={guestAlertState.reason} onClose={closeGuestAlert} onOpenAuth={login}/>
    <SupportModal isOpen={isSupportModalOpen} onClose={closeSupportModal}/>
    <CustomAlertModal/>
    <CustomConfirmModal/>
  </div>;
}

function useEliteAccess() {
  const [verified, setVerified] = useState<{uid:string; referral:string} | null>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    document.title = 'CityEve Elite';
    let version = 0;
    const stop = onAuthStateChanged(auth, async user => {
      const request = ++version;
      setFailed(false);
      setVerified(undefined);
      if (!user) return setVerified(null);
      const current = () => request === version && auth.currentUser === user;
      try {
        // A forced refresh on every remount can restart Firestore listeners across tabs.
        const token = await user.getIdToken();
        if (!current()) return;
        const response = await fetch('/api/club', {
          cache: 'no-store', headers: { Authorization: 'Bearer ' + token },
        });
        if (!response.ok && response.status !== 403) throw Error();
        const data = response.ok ? await response.json() : null;
        if (current()) setVerified(data?.title ? {uid:user.uid,referral:data.referral} : null);
      } catch {
        if (current()) setFailed(true);
      }
    });
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) location.reload();
    };
    window.addEventListener('pageshow', restore);
    return () => {
      version++;
      stop();
      window.removeEventListener('pageshow', restore);
    };
  }, []);

  const owner = !failed && verified && verified.uid === auth.currentUser?.uid ? verified.uid : undefined;
  return {owner, failed, pending:verified === undefined, referral:owner ? verified?.referral : undefined};
}

function EliteLoading({en,error=false}:{en:boolean;error?:boolean}){
  return <main dir={en?'ltr':'rtl'} className="grid min-h-[85dvh] place-items-center bg-[#290610] px-5 text-center text-[#fff4e4]">
    <div role={error?'alert':'status'} className="space-y-4">
      <div dir="ltr" className="flex items-center justify-center gap-2 font-serif text-3xl font-bold text-[#efca81]"><ShieldCheck aria-hidden/>CityEve Elite</div>
      {error?<><p>{en?'Unable to load your membership status.':'تعذّر تحميل حالة عضويتك.'}</p>
        <button className="rounded-xl bg-[#efca81] px-5 py-3 font-bold text-[#290610]" onClick={()=>location.reload()}>{en?'Try again':'إعادة المحاولة'}</button></>:
        <><div aria-hidden className="mx-auto size-7 rounded-full border-2 border-[#efca81]/30 border-t-[#efca81] motion-safe:animate-spin"/><p>{en?'Loading…':'جارٍ التحميل…'}</p></>}
    </div>
  </main>;
}

function ClubContent({en,owner,failed,pending}:{en:boolean} & ReturnType<typeof useEliteAccess>) {
  if(new URLSearchParams(location.search).get('view')==='verify')return <VerifyPass en={en}/>;
  if (new URLSearchParams(location.search).get('view') === 'bronze-application') return <Apply en={en}/>;
  const admin = /^\/club\/?$/.test(location.pathname) && new URLSearchParams(location.search).get('view') === 'admin';
  if (admin && !owner && (failed || pending)) {
    return <main dir={en?'ltr':'rtl'} className="grid min-h-dvh place-items-center bg-[#290610] text-white">
      <div className="text-center"><ShieldCheck className="mx-auto mb-4 text-[#efca81]"/>
        {failed ? <button onClick={()=>location.reload()}>{en?'Verification failed. Retry':'تعذّر التحقق. حاول تاني'}</button>
          : (en?'Checking access…':'جارٍ التحقق…')}</div>
    </main>;
  }
  return <React.Suspense fallback={<EliteLoading en={en}/>}>
    {admin && owner ? <ClubAdmin en={en}/> : <EliteHome en={en} owner={!!owner} checkingAccess={pending&&!failed}/>}
  </React.Suspense>;
}

function EliteHome({en,owner,checkingAccess}:{en:boolean;owner:boolean;checkingAccess:boolean}){
  const [phase,ready]=useState<'loading'|'ready'|'failed'>('loading');
  const [pass,setPass]=React.useState<{uid:string;card:React.ComponentProps<typeof BronzePass>['card'];number:number;expires:number}|null>(null);
  const [state,set]=React.useState({status:'',canFinish:false});
  React.useEffect(()=>{
    let sequence=0,initialized=false;
    let fetching:typeof eliteAuth.currentUser=null;
    function refresh(){
      const current=eliteAuth.currentUser;
      if(!initialized||!current||fetching===current)return;
      fetching=current;
      const n=++sequence;
      bronzeRequest('status').then(x=>{
        if(n!==sequence||current!==eliteAuth.currentUser)return;
        if(!x.status||(x.status==='approved'&&!x.card)){ready('failed');return}
        ready('ready');
        set({status:x.status,canFinish:!!x.canFinish});
        const uid=eliteAuth.currentUser?.uid;
        if(uid && x.status==='approved' && x.card){
          setPass(old=>old?.uid===uid && old.number===x.number && old.expires===x.expiresAt && old.card.photo===x.card.photo && old.card.identityRevision===x.card.identityRevision?old:{uid,card:x.card,number:x.number,expires:x.expiresAt});
        }else setPass(null);
      }).catch(()=>{if(n===sequence)ready(old=>old==='ready'?old:'failed')})
        .finally(()=>{if(n===sequence)fetching=null});
    }
    const off=watchElite(eliteAuth,user=>{
      initialized=true;sequence++;fetching=null;
      setPass(null);set({status:'',canFinish:false});
      ready(user?'loading':'ready');
      if(user)refresh();
    });
    const changed=(event:MessageEvent)=>{if(event.data?.type==='ELITE_STATUS_CHANGED')refresh()};
    navigator.serviceWorker?.addEventListener('message',changed);
    window.addEventListener('focus',refresh);
    return ()=>{sequence++;off();window.removeEventListener('focus',refresh);navigator.serviceWorker?.removeEventListener('message',changed)};
  },[]);
  if(phase!=='ready'||checkingAccess)return <EliteLoading en={en} error={phase==='failed'}/>;
  const labels:Record<string,string[]>={
    pending:['متابعة الطلب · قيد المراجعة','Track application · Pending'],
    submitted:['بانتظار الاعتماد النهائي','Awaiting final approval'],
    approved:['عرض عضويتي','View membership'],expired:['عضوية منتهية','Expired membership'],
    rejected:['عرض نتيجة الطلب','View decision'],initial:['موافقة مبدئية','Preliminary approval'],incomplete:['متابعة الطلب','Track application']
  };
  const label=state.canFinish?(en?'Complete my details':'استكمال بياناتي'):labels[state.status]?.[en?1:0]||'';
  return <BronzeLabel.Provider value={label}>

    <ClubHome canFinish={state.canFinish} en={en} owner={owner} application={['pending','submitted','initial','incomplete'].includes(state.status)?state.status:''} pass={pass&&<BronzePass compact key={pass.uid} card={pass.card} number={pass.number} expires={pass.expires} en={en} loadPhoto={()=>bronzeRequest('myPhoto',{})}/>}/>
  </BronzeLabel.Provider>
}
