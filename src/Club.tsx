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

type Content = { title: string; ar: string; en: string };

export default function Club() {
  return <AppProvider elite><EliteLayout /></AppProvider>;
}

function EliteLayout() {
  const {lang,guestAlertState,closeGuestAlert,isSupportModalOpen,closeSupportModal}=useApp();
  const [bell,setBell]=useState(false);
  const [install,setInstall]=useState(false);
  const login=()=>window.location.assign('/login?lang='+lang);
  return <div dir={lang==='ar'?'rtl':'ltr'} lang={lang}>
    <Header elite onOpenNotifications={()=>setBell(true)} onOpenAuth={login} onOpenInstallModal={()=>setInstall(true)}/>
    <ClubContent en={lang==='en'}/>
    <NotificationsModal isOpen={bell} onClose={()=>setBell(false)}/>
    <PwaInstallModal isOpen={install} onClose={()=>setInstall(false)}/>
    <GuestAlertModal isOpen={guestAlertState.isOpen} reason={guestAlertState.reason} onClose={closeGuestAlert} onOpenAuth={login}/>
    <SupportModal isOpen={isSupportModalOpen} onClose={closeSupportModal}/>
    <CustomAlertModal/>
    <CustomConfirmModal/>
  </div>;
}

function ClubContent({en}:{en:boolean}) {
  const [content, setContent] = useState<Content | null>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    document.title = 'CityEve Elite';
    let version = 0;
    const stop = onAuthStateChanged(auth, async user => {
      const request = ++version;
      setFailed(false);
      setContent(undefined);
      if (!user) return setContent(null);
      const current = () => request === version && auth.currentUser === user;
      try {
        const token = await user.getIdToken(true);
        if (!current()) return;
        const response = await fetch('/api/club', {
          cache: 'no-store', headers: { Authorization: 'Bearer ' + token },
        });
        if (!response.ok && response.status !== 403) throw Error();
        const data = response.ok ? await response.json() : null;
        if (current()) setContent(data);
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

  const admin = /^\/club\/?$/.test(location.pathname) && new URLSearchParams(location.search).get('view') === 'admin';
  if (admin && !content && (failed || content === undefined)) {
    return <main dir={en?'ltr':'rtl'} className="grid min-h-dvh place-items-center bg-[#290610] text-white">
      <div className="text-center"><ShieldCheck className="mx-auto mb-4 text-[#efca81]"/>
        {failed ? <button onClick={()=>location.reload()}>{en?'Verification failed. Retry':'تعذّر التحقق. حاول تاني'}</button>
          : (en?'Checking access…':'جارٍ التحقق…')}</div>
    </main>;
  }
  return <React.Suspense fallback={<main className="min-h-dvh bg-[#290610]" />}>
    {admin && content && !failed ? <ClubAdmin en={en}/> : <ClubHome en={en} owner={!!content && !failed}/>}
  </React.Suspense>;
}
