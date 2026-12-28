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
        const token = await user.getIdToken(true);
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
  return <React.Suspense fallback={<main className="min-h-dvh bg-[#290610]" />}>
    {admin && owner ? <ClubAdmin en={en}/> : <EliteHome en={en} owner={!!owner}/>}
  </React.Suspense>;
}

function EliteHome({en,owner}:{en:boolean;owner:boolean}){
  const [pass,setPass]=React.useState<{uid:string;card:React.ComponentProps<typeof BronzePass>['card'];number:number;expires:number}|null>(null);
  const [state,set]=React.useState({status:'',canFinish:false});
  React.useEffect(()=>{
    let sequence=0;
    function refresh(){
      const n=++sequence;
      if(eliteAuth.currentUser)bronzeRequest('status').then(x=>{
        if(n!==sequence)return;
        set({status:x.status,canFinish:!!x.canFinish});
        const uid=eliteAuth.currentUser?.uid;
        if(uid && x.status==='approved' && x.card){
          setPass(old=>old?.uid===uid && old.number===x.number && old.expires===x.expiresAt && old.card.photo===x.card.photo && old.card.identityRevision===x.card.identityRevision?old:{uid,card:x.card,number:x.number,expires:x.expiresAt});
        }else setPass(null);
      }).catch(()=>{});
    }
    const off=watchElite(eliteAuth,()=>{setPass(null);set({status:'',canFinish:false});refresh()});
    const changed=(event:MessageEvent)=>{if(event.data?.type==='ELITE_STATUS_CHANGED')refresh()};
    navigator.serviceWorker?.addEventListener('message',changed);
    window.addEventListener('focus',refresh);
    return ()=>{sequence++;off();window.removeEventListener('focus',refresh);navigator.serviceWorker?.removeEventListener('message',changed)};
  },[]);
  const labels:Record<string,string[]>={
    pending:['متابعة الطلب · قيد المراجعة','Track application · Pending'],
    submitted:['بانتظار الاعتماد النهائي','Awaiting final approval'],
    approved:['عرض عضويتي','View membership'],expired:['عضوية منتهية','Expired membership'],
    rejected:['عرض نتيجة الطلب','View decision'],initial:['موافقة مبدئية','Preliminary approval'],incomplete:['متابعة الطلب','Track application']
  };
  const label=state.canFinish?(en?'Complete my details':'استكمال بياناتي'):labels[state.status]?.[en?1:0]||'';
  return <BronzeLabel.Provider value={label}>
    {state.canFinish && <a className="block bg-green-50 p-4 text-center font-bold text-green-950 underline" href={'/elite?view=bronze-application&lang='+(en?'en':'ar')}>
      {en?'Preliminary approval · Complete your details and review the charter':'تمت الموافقة المبدئية · استكمل بياناتك وراجع ميثاق العضوية'}
    </a>}
    <ClubHome en={en} owner={owner} pass={pass&&<BronzePass compact key={pass.uid} card={pass.card} number={pass.number} expires={pass.expires} en={en} loadPhoto={()=>bronzeRequest('myPhoto',{})}/>}/>
  </BronzeLabel.Provider>
}
