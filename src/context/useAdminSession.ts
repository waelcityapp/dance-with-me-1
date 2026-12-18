import { syncViewState } from '../lib/viewState';
import { useEffect, useState, useRef, useCallback } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { detachAdminDevice } from '../lib/adminAlerts';

export function useAdminSession() {
  const [session, setSession] = useState({ uid: '', admin: false, epoch: 0 });
  const generation = useRef(0);
  const invalidate = useCallback(() => {
    generation.current++;
    setSession(s => ({ uid: '', admin: false, epoch: s.epoch + 1 }));
    void detachAdminDevice().catch(() => {});
  }, []);

  useEffect(() => {
    let stop: (() => void) | undefined;
    const unsubscribe = onAuthStateChanged(auth, actor => {
      const current = ++generation.current;
      stop?.();
      const uid = actor?.uid || '';
      setSession(s => ({ uid, admin: false, epoch: s.epoch + Number(!!s.uid && (s.uid !== uid || s.admin)) }));
      void detachAdminDevice(actor?.uid).catch(() => {});
      if (!actor || !uid) return;
      const valid = () => current === generation.current && auth.currentUser?.uid === uid;
      let lastConfirmed: boolean | undefined;
      let role: string | undefined;
      const publish = (admin: boolean) => {
        if (!valid()) return;
        setSession(s => s.uid !== uid || s.admin === admin ? s :
          { uid, admin, epoch: s.epoch + Number(s.admin) });
      };
      const owner = import.meta.env.VITE_ADMIN_EMAIL?.trim().toLowerCase() || 'waelvts@gmail.com';
      stop = onSnapshot(doc(db, 'users', uid), { includeMetadataChanges: true }, snapshot => {
        if (!valid()) return;
        if (snapshot.metadata.fromCache) return publish(false);
        if (snapshot.metadata.hasPendingWrites) return;
        const profile = snapshot.data();
        const admin = !!profile && !profile.isSuspended && (profile.isAdmin === true ||
          (actor.emailVerified === true && actor.email?.trim().toLowerCase() === owner));
        const currentRole = JSON.stringify([!!profile, admin, !!profile?.isSuspended]);
        if (role !== currentRole) {
          role = currentRole;
          if (profile || lastConfirmed !== undefined) void syncViewState(actor, 'session');
        }
        publish(admin);
        if (!admin && lastConfirmed !== false) void detachAdminDevice().catch(() => {});
        lastConfirmed = admin;
      }, () => publish(false));
    });
    return () => { generation.current++; unsubscribe(); stop?.(); };
  }, []);

  useEffect(() => {
    const hide = (e: PageTransitionEvent) => {
      if (session.admin && e.persisted) document.documentElement.hidden = true;
    };
    const restore = (e: PageTransitionEvent) => { if (e.persisted && document.documentElement.hidden) window.location.reload(); };
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', restore);
    return () => {
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', restore);
    };
  }, [session.admin]);
  return { ...session, invalidate };
}
