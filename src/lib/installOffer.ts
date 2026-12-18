import { useSyncExternalStore } from 'react';

type Prompt = Event & {
  prompt(): Promise<void>;
  userChoice: Promise<{outcome:'accepted'|'dismissed'}>;
};
type Offer = {installed:boolean; prompt:Prompt|null};
const flag = 'dwm_pwa_tracked';

function standalone() {
  return window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & {standalone?:boolean}).standalone === true;
}

function detected() {
  if (standalone()) return true;
  try { return localStorage.getItem(flag) === 'true'; }
  catch { return false; }
}

// All installation controls share the browser's single-use prompt. A new
// offer supersedes a stale device hint, never the account's installation record.
export function createInstallOffer() {
  let state:Offer = {installed:detected(), prompt:null};
  const listeners = new Set<() => void>();
  function update(installed:boolean, prompt:Prompt|null = null) {
    if (state.installed === installed && state.prompt === prompt) return;
    state = {installed, prompt};
    listeners.forEach(notify => notify());
  }
  function available(event:Event) {
    if (standalone() || typeof (event as Prompt).prompt !== 'function') return;
    event.preventDefault();
    try { localStorage.removeItem(flag); } catch {}
    update(false, event as Prompt);
  }
  function installed() { update(true); }
  function refresh(event:Event) {
    if (event.type === 'storage' && (event as StorageEvent).key !== flag) return;
    if (detected()) installed();
    else if (event.type === 'storage') update(false);
  }
  function subscribe(notify:()=>void) {
    listeners.add(notify);
    if (listeners.size === 1) {
      window.addEventListener('beforeinstallprompt', available);
      window.addEventListener('appinstalled', installed);
      window.addEventListener('storage', refresh);
      window.addEventListener('pageshow', refresh);
      if (detected()) installed();
    }
    return () => {
      listeners.delete(notify);
      if (listeners.size) return;
      window.removeEventListener('beforeinstallprompt', available);
      window.removeEventListener('appinstalled', installed);
      window.removeEventListener('storage', refresh);
      window.removeEventListener('pageshow', refresh);
    };
  }
  async function request() {
    const prompt = state.prompt;
    if (!prompt) return false;
    update(false);
    try {
      await prompt.prompt();
      return (await prompt.userChoice).outcome === 'accepted';
    } catch { return false; }
  }
  return {subscribe, snapshot:()=>state, request};
}

let shared:ReturnType<typeof createInstallOffer> | undefined;
export function useInstallOffer() {
  const offer = shared ??= createInstallOffer();
  const state = useSyncExternalStore(offer.subscribe, offer.snapshot);
  return {...state, requestInstall:offer.request};
}
