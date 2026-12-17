import { auth } from './firebase';
import { isLocalQa } from './localQa';

export type LastSend = { id: string; created: number; state: 'sending' | 'complete' | 'unknown' };
export type Campaign = LastSend & {
  preview: boolean; mobile: boolean; titleAr: string; titleEn: string;
  eventId: string | null; eventRef: number | null;
  result: null | { success: boolean; sentCount: number; failCount: number; totalSubscribers: number };
};
export type Inspection = { active: number; enabled: boolean; preview: boolean; last: LastSend | null };
export type Outcome = { record?: Campaign; error?: string; last?: LastSend };

export async function requestCampaign<T>(body: { action: string; [key: string]: unknown }): Promise<T> {
  if (isLocalQa) throw Error('QA_DISABLED');
  const account = auth.currentUser;
  const token = await account?.getIdToken();
  if (!token || account !== auth.currentUser) throw Error('LOGIN_REQUIRED');
  // A lost response is not a failed delivery. Leave the send request running
  // and switch to a read-only status check if it takes too long.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const request = fetch('/api/push-campaigns', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(body), cache: 'no-store',
  });
  const response = await Promise.race([
    request,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(Error('TIMEOUT')), body.action === 'send' ? 60000 : 15000);
    }),
  ]).finally(() => clearTimeout(timer));
  if (!response.ok && response.status !== 409) throw Error('BROADCAST_' + response.status);
  return response.json();
}

export async function testOnDevice(title: string, body: string, lang: 'ar' | 'en', image?: string, eventId?: string) {
  if (!('Notification' in window) || !navigator.serviceWorker) throw Error('UNSUPPORTED');
  if (Notification.permission !== 'granted' && await Notification.requestPermission() !== 'granted') throw Error('DENIED');
  const worker = await navigator.serviceWorker.getRegistration();
  if (!worker?.active) throw Error('NOT_READY');
  const url = eventId ? '/e/' + encodeURIComponent(eventId) + '?lang=' + lang : '/';
  const options = { body, image, icon: '/cityeve-badge.png', data: { url }, lang, tag: 'cityeve-alert-test-' + crypto.randomUUID() };
  await worker.showNotification((lang === 'ar' ? '[تجربة] ' : '[Test] ') + title, options);
}

export function campaignTime(created: number, ar: boolean) {
  return new Intl.DateTimeFormat(ar ? 'ar-EG' : 'en-GB', {
    timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'short', hour12: true,
  }).format(created);
}
