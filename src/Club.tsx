import React, { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from './lib/firebase';

const ClubAdmin = React.lazy(() => import('./ClubAdmin'));
const ClubHome = React.lazy(() => import('./ClubHome'));

type Content = { title: string; ar: string; en: string };

export default function Club() {
  const en = new URLSearchParams(location.search).get('lang') === 'en';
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
