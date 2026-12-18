import { useEffect, useRef, useSyncExternalStore } from 'react';
import { auth } from './firebase';
import { observeView, reserveView } from './viewCounter';
import { recordAdReportAction } from './adReporting';
import { isCampaignLanding, isCityEvePublicHost } from '../utils/seoUrl';
import type { DanceEvent, UserProfile } from '../types';

export async function requestViews(id: string, edition: string | undefined, uid: string | undefined,
  action: 'view' | 'total' | 'viewers', cursor?: string, signal?: AbortSignal) {
  await auth.authStateReady();
  const account = auth.currentUser;
  if ((account?.isAnonymous ? undefined : account?.uid) !== uid) throw Error('SESSION_CHANGED');
  const token = await account?.getIdToken();
  if (account !== auth.currentUser || signal?.aborted) throw Error('SESSION_CHANGED');
  if (action === 'view') {
    const fingerprint = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([id, edition, uid])));
    if (account !== auth.currentUser) return;
    let storage: Storage | undefined;
    try { storage = window.sessionStorage; } catch {}
    if (!reserveView(Array.from(new Uint8Array(fingerprint), b => b.toString(16).padStart(2, '0')).join(''), storage)) return;
  }
  // 425 is returned only before any write, while the first trusted snapshot is pending.
  for (const delay of action === 'view' ? [0, 600, 1500, 3000] : [0]) {
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    if (account !== auth.currentUser || signal?.aborted) throw Error('SESSION_CHANGED');
    const response = await fetch('/api/ad-views', {
      method: 'POST', credentials: 'same-origin', cache: 'no-store', signal, keepalive: action === 'view',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: JSON.stringify({ eventId: id, edition, action, cursor,
        requestId: action === 'view' ? crypto.randomUUID() : undefined }),
    });
    if (account !== auth.currentUser) throw Error('SESSION_CHANGED');
    if (response.status === 425 && action === 'view') continue;
    if (!response.ok) throw Error(String(response.status));
    return action === 'view' ? undefined : response.json();
  }
  throw Error('VIEW_STATE_UNAVAILABLE');
}

// Only aggregate numbers are shared between visible counters, never names or dates.
const totals = new Map<string, { value: number | string; until: number }>();
const listeners = new Set<() => void>();
function subscribe(notify: () => void) {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
}
export function publishTotal(id: string, edition: string | undefined, uid: string, value: number) {
  const key = JSON.stringify([id, edition, uid]);
  totals.set(key, { value, until: Date.now() + 60000 });
  listeners.forEach(fn => fn());
}

export function useAdVisibility(ad: DanceEvent | null, user: UserProfile | null | undefined, active: boolean, details = false) {
  const ref = useRef<HTMLDivElement>(null);
  const id = ad?.id, edition = ad?.edition, uid = user?.id;
  const admin = !!user?.isAdmin;
  const canRead = !details && (admin || (!!uid && uid === ad?.creatorId && ad?.showViewsCountToAdvertiser === true));
  const key = JSON.stringify([id, edition, uid]);
  const viewCount = useSyncExternalStore(subscribe, () => canRead ? totals.get(key)?.value ?? '…' : null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !id || !active) return;
    const load = () => {
      if (!canRead || !uid || (totals.get(key)?.until ?? 0) > Date.now()) return;
      const pending = { value: totals.get(key)?.value ?? '…', until: Date.now() + 30000 };
      totals.set(key, pending);
      requestViews(id, edition, uid, 'total').then(data => {
        if (totals.get(key) === pending && auth.currentUser?.uid === uid) publishTotal(id, edition, uid, data.total);
      }).catch(() => {
        if (totals.get(key) !== pending) return;
        totals.set(key, { value: '—', until: Date.now() + 5000 });
        listeners.forEach(fn => fn());
      });
    };
    return observeView(el, () => {
      if (admin) return;
      if (isCityEvePublicHost(location.hostname) && !isCampaignLanding(location, id)) recordAdReportAction(id, 'visit');
      requestViews(id, edition, uid, 'view').catch(() => {});
    }, load);
  }, [id, edition, uid, active, admin, canRead, key]);
  return { reportCardRef: ref, viewCount };
}
