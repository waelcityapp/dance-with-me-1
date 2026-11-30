import { useEffect, type RefObject } from 'react';
import { linkAttribution } from '../../shared/adReporting.js';
import { auth } from './firebase';
import { isCityEvePublicHost, requestedEventId } from '../utils/seoUrl';

const seen = new Set<string>();
const keyPrefix = 'cityeve:visible-impression:v1:';
function hasSeen(eventId: string) {
  if (seen.has(eventId)) return true;
  try { return sessionStorage.getItem(keyPrefix + eventId) === '1'; } catch { return false; }
}
function mark(eventId: string, value: boolean) {
  if (value) seen.add(eventId); else seen.delete(eventId);
  try {
    if (value) sessionStorage.setItem(keyPrefix + eventId, '1');
    else sessionStorage.removeItem(keyPrefix + eventId);
  } catch {}
}

async function record(eventId: string) {
  if (hasSeen(eventId)) return;
  mark(eventId, true);
  try {
    await auth.authStateReady();
    if (document.visibilityState !== 'visible') { mark(eventId, false); return; }
    const user = auth.currentUser;
    const token = await user?.getIdToken();
    if (auth.currentUser !== user) { mark(eventId, false); return; }
    const tracking = requestedEventId() === eventId ? linkAttribution(location.search) : undefined;
    const response = await fetch('/api/ad-report', {
      method: 'POST', credentials: 'same-origin', keepalive: true,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ eventId, action: 'impression', source: 'internal', ...tracking, requestId: crypto.randomUUID() })
    });
    if (response.status !== 204 && response.status !== 403 && response.status !== 410 && response.status !== 409) mark(eventId, false);
  } catch { mark(eventId, false); }
}

export function useVisibleAdImpression(ref: RefObject<HTMLDivElement | null>, eventId: string, enabled: boolean) {
  useEffect(() => {
    const target = ref.current;
    if (!enabled || !eventId || !target || !isCityEvePublicHost(location.hostname) || hasSeen(eventId)
      || typeof IntersectionObserver === 'undefined' || /preview/i.test(eventId)) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let visible = false;
    let stopped = false;
    const clear = () => { if (timer !== undefined) clearTimeout(timer); timer = undefined; };
    const check = () => {
      if (stopped || !visible || document.visibilityState !== 'visible') { clear(); return; }
      if (timer !== undefined) return;
      timer = setTimeout(() => {
        timer = undefined;
        if (!stopped && visible && document.visibilityState === 'visible') {
          stopped = true;
          observer.disconnect();
          document.removeEventListener('visibilitychange', check);
          void record(eventId);
        }
      }, 1000);
    };
    const observer = new IntersectionObserver(entries => {
      visible = entries.some(entry => entry.isIntersecting && entry.intersectionRatio >= 0.15);
      check();
    }, { threshold: 0.15 });
    observer.observe(target);
    document.addEventListener('visibilitychange', check);
    return () => { stopped = true; clear(); observer.disconnect(); document.removeEventListener('visibilitychange', check); };
  }, [ref, eventId, enabled]);
}
