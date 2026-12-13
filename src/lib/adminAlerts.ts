import { getAuth } from 'firebase/auth';
import { isLocalQa } from './localQa';

const cacheName = 'cityeve-admin-binding';
const marker = '/__admin_device__';
type Device = { uid: string; binding: string; key: string; lang: string };

export async function adminApi(action: string, body: object = {}) {
  if (isLocalQa) throw new Error('QA_DISABLED');
  const token = action === 'remove' ? null : await getAuth().currentUser?.getIdToken();
  if (!token && action !== 'remove') throw new Error('LOGIN_REQUIRED');
  const response = await fetch('/api/admin-alerts', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    signal: AbortSignal.timeout(action === 'remove' ? 2500 : 12000),
    body: JSON.stringify({ action, ...body }), keepalive: action === 'remove' || action === 'submit',
  });
  if (!response.ok) throw new Error('ALERT_REQUEST_' + response.status);
  return response.json();
}

export async function submitAdminAlert(kind: 'ad' | 'support', key: string) {
  try { await adminApi('submit', { kind, key }); }
  catch (error) { console.warn('Admin alert unavailable', error); }
}

async function localDevice(): Promise<Device | undefined> {
  if (!('caches' in window)) return;
  return (await (await caches.open(cacheName)).match(marker))?.json();
}

export async function detachAdminDevice(keepUid?: string) {
  const device = await localDevice();
  if (!device || device.uid === keepUid) return;
  await (await caches.open(cacheName)).delete(marker);
  const registration = await navigator.serviceWorker?.getRegistration();
  for (const n of await registration?.getNotifications() || []) if (n.tag.startsWith('admin-')) n.close();
  await adminApi('remove', device).catch(() => {});
}

export async function isAdminDevice(uid: string) {
  const device = await localDevice();
  if (device?.uid !== uid || Notification.permission !== 'granted') return false;
  const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
  return sub?.endpoint === device.key && (await adminApi('status', device)).active === true;
}

export async function enableAdminDevice(uid: string, lang: string) {
  const subscription = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
  if (!subscription || getAuth().currentUser?.uid !== uid) throw new Error('NO_DEVICE');
  const device = { uid, lang, key: subscription.endpoint, binding: crypto.randomUUID() };
  await adminApi('enable', { subscription: subscription.toJSON(), binding: device.binding });
  await (await caches.open(cacheName)).put(marker, new Response(JSON.stringify(device)));
  if (getAuth().currentUser?.uid !== uid || !await isAdminDevice(uid)) {
    await detachAdminDevice();
    throw new Error('NOT_REGISTERED');
  }
}
