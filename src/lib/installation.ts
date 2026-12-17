import type { Auth } from 'firebase/auth';

type Evidence = {source:'appinstalled'; at:number} | {source:'standalone'};
const pending = new Map<string, Evidence>();
const inFlight = new Set<string>();
const recorded = new Set<string>();

// The legacy dwm_pwa_tracked flag is device-wide. It neither identifies a
// particular account nor rules out an older installation on this device.
export function watchInstallation(auth: Pick<Auth,'currentUser'>, uid?: string) {
  const mode = window.matchMedia('(display-mode: standalone)');
  const standalone = () => mode.matches || (navigator as Navigator & {standalone?: boolean}).standalone === true;
  const key = (id:string) => 'cityeve:installation:v1:' + id;
  const read = (id:string) => { try { return localStorage.getItem(key(id)); } catch { return null; } };
  const store = (id:string, value:string) => { try { localStorage.setItem(key(id), value); } catch {} };

  async function sync() {
    const account = auth.currentUser;
    if (!uid || !account || account.uid !== uid || recorded.has(uid) || inFlight.has(uid)) return;
    const saved = read(uid);
    if (saved === 'done') return;
    const event = pending.get(uid) ?? (saved && /^\d{13}$/.test(saved)
      ? {source:'appinstalled', at:Number(saved)} : standalone() ? {source:'standalone'} : null);
    if (!event || !navigator.onLine) return;
    inFlight.add(uid);
    try {
      const token = await account.getIdToken();
      if (auth.currentUser?.uid !== uid) return;
      const response = await fetch('/api/installations', {
        method:'POST', headers:{Authorization:'Bearer ' + token, 'Content-Type':'application/json'},
        body:JSON.stringify(event), keepalive:true, signal:AbortSignal.timeout(12000),
      });
      if (response.ok && (await response.json()).ok === true) {
        recorded.add(uid);
        pending.delete(uid);
        store(uid, 'done');
      }
    } catch { /* Retry on the next launch or reconnection. */ }
    finally { inFlight.delete(uid); }
  }

  function installed() {
    const id = auth.currentUser?.uid;
    if (!id || recorded.has(id) || read(id) === 'done') return;
    if (!pending.has(id) && !/^\d{13}$/.test(read(id) || '')) {
      const at = Date.now();
      pending.set(id, {source:'appinstalled', at});
      store(id, String(at));
    }
    void sync();
  }
  window.addEventListener('appinstalled', installed);
  window.addEventListener('online', sync);
  window.addEventListener('pageshow', sync);
  void sync();
  return () => {
    window.removeEventListener('appinstalled', installed);
    window.removeEventListener('online', sync);
    window.removeEventListener('pageshow', sync);
  };
}
