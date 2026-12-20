import ShareElite from './ShareElite';
import ClubStats from './ClubStats';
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

  const lang = en ? 'en' : 'ar';
  const direct = /^\/elite(?:\.html)?\/?$/.test(location.pathname);
  const view = direct ? 'home' : new URLSearchParams(location.search).get('view');
  if (content && !failed && (view === 'home' || view === 'admin')) {
    return <React.Suspense fallback={<main className="min-h-dvh bg-[#290610]" />}>
      {view === 'admin' ? <ClubAdmin en={en} /> : <ClubHome en={en} />}
    </React.Suspense>;
  }

  return (
    <main dir={en ? 'ltr' : 'rtl'} lang={en ? 'en' : 'ar'} className="grid min-h-dvh place-items-center bg-[radial-gradient(ellipse_at_top,#761e32,#290610_75%)] p-5 text-center text-[#fff8e9]">
      <section className="w-full max-w-xl rounded-3xl border border-[#edc56d]/45 bg-black/10 px-6 py-12 shadow-xl" aria-live="polite">
        <ShieldCheck className="mx-auto mb-6 size-16 text-[#edc56d]" strokeWidth={1.4} aria-hidden="true" />
        {direct && content === null && !failed && <h1 className="mb-5 text-3xl font-bold text-[#edc56d]">CityEve Elite</h1>}
        {failed ? <div role="alert">
          <p>{en ? 'Unable to verify your session.' : 'تعذّر التحقق من جلسة الدخول.'}</p>
          <button className="mt-3 underline" onClick={() => location.reload()}>{en ? 'Retry' : 'حاول تاني'}</button>
        </div> : content ? <>
          <h1 className="text-4xl font-extrabold text-[#edc56d]">{content.title}</h1>
          <p className="mx-auto mt-5 max-w-sm text-lg leading-relaxed">{en ? content.en : content.ar}</p>
          <a href={`/club?view=admin&lang=${lang}`} className="mt-5 inline-block rounded-full bg-[#ffe4a8] px-6 py-3 font-bold text-[#490d19] hover:bg-white">{en ? 'Elite administration' : 'لوحة إدارة CityEve Elite'}</a>
          <ClubStats en={en} />
        </> : <p className="text-xl font-bold leading-relaxed">{content === undefined
          ? (en ? 'Checking access…' : 'جارٍ التحقق…')
          : (en ? 'This section is under construction and will open soon.' : 'هذا القسم لا يزال تحت التأسيس وسوف يتم فتحه قريبًا')}</p>}
        {direct && content === null && !failed && <div className="mt-5"><ShareElite en={en} /></div>}
        <nav className="mt-8 flex flex-wrap items-center justify-center gap-3">
          {content && !failed && <a className="rounded-full border border-[#edc56d] px-5 py-3 font-bold text-white hover:bg-white/10" href={`/elite?lang=${lang}`}>{en ? 'Go to CityEve Elite' : 'الانتقال إلى CityEve Elite'}</a>}
          <a className="inline-block rounded-full bg-[#ffe4a8] px-6 py-3 font-bold text-[#490d19] hover:bg-white" href="/">{en ? 'Back to home' : 'العودة إلى الرئيسية'}</a>
        </nav>
      </section>
    </main>
  );
}
