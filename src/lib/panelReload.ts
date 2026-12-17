import { useEffect, useState } from 'react';
import { auth } from './firebase';

const key = 'cityeve:panel-reload';
type Destination = {uid: string; analytics: boolean};

// Keep only the destination. The server decides whether a reload is unlocked.
function readDestination(): Destination | null {
  try {
    const value = sessionStorage.getItem(key);
    sessionStorage.removeItem(key);
    if (!value || (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming)?.type !== 'reload') return null;
    const record = JSON.parse(value);
    return typeof record?.uid === 'string' && typeof record.analytics === 'boolean' ? record : null;
  } catch { return null; }
}

let destination = readDestination();

export function useRememberPanel(uid: string | undefined, analytics: boolean) {
  useEffect(() => {
    function save(event: PageTransitionEvent) {
      if (!uid || auth.currentUser?.uid !== uid || event.persisted) return;
      try { sessionStorage.setItem(key, JSON.stringify({uid, analytics})); } catch {}
    }
    window.addEventListener('pagehide', save);
    return () => window.removeEventListener('pagehide', save);
  }, [uid, analytics]);
}

export function usePanelReload(uid: string | undefined, unlocked: boolean,
  unlock: (value: boolean) => void, prompt: (value: boolean) => void) {
  const [analytics, setAnalytics] = useState(false);
  useEffect(() => {
    if (!uid || !destination) return;
    if (destination.uid !== uid || unlocked) { destination = null; return; }
    const target = destination;
    const account = auth.currentUser;
    if (!account || account.uid !== uid) return;
    const controller = new AbortController();
    const current = () => !controller.signal.aborted && auth.currentUser?.uid === uid;
    async function resume() {
      let ok = false;
      try {
        const token = await account!.getIdToken();
        if (!current()) return;
        const response = await fetch('/api/admin-unlock', {
          method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
          body: JSON.stringify({purpose:'resume_panel'}), cache: 'no-store',
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
        });
        ok = response.ok && (await response.json()).ok === true;
      } catch { /* Locked until the admin enters the code again. */ }
      if (!current()) return;
      if (destination !== target) return;
      destination = null;
      setAnalytics(target.analytics);
      if (ok) unlock(true);
      else prompt(true);
    }
    void resume();
    return () => controller.abort();
  }, [uid, unlocked, unlock, prompt]);
  return [analytics, setAnalytics] as const;
}
