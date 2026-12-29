import { isLocalQa } from './localQa';
/**
 * Web Push Notification Management for CityEve
 * Handles VAPID public key retrieval, Service Worker subscription,
 * saving subscriber endpoints to Firestore & server, and testing chimes.
 */

import { auth } from './firebase';
import { isNotificationForUser } from './liveNotifications';
import type { NotificationItem } from '../types';

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding)
    .replace(/-/g, '+')
    .replace(/_/g, '/');

  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);

  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function getDeviceId(): string {
  if (typeof window === 'undefined') return 'server_device';
  let deviceId = localStorage.getItem('cityeve_device_id');
  if (!deviceId) {
    deviceId = 'dev_' + Date.now().toString(36) + '_' + Math.random().toString(36).substring(2, 9);
    try {
      localStorage.setItem('cityeve_device_id', deviceId);
    } catch (e) {}
  }
  return deviceId;
}

export function isPushSupported(): boolean {
  if (isLocalQa) return false;
  if (typeof window === 'undefined') return false;
  return ('Notification' in window) || ('serviceWorker' in navigator);
}

export function getPushPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

/**
 * Plays a pleasant, crystal-clear notification chime using Web Audio API synthesis
 */
export function playNotificationChime() {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    
    // Notes: E6 -> B6 -> E7 (Luxury Arpeggio Chime)
    const notes = [1318.51, 1975.53, 2637.02];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.08);
      
      gain.gain.setValueAtTime(0, ctx.currentTime + idx * 0.08);
      gain.gain.linearRampToValueAtTime(0.2, ctx.currentTime + idx * 0.08 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + idx * 0.08 + 0.5);
      
      osc.connect(gain);
      gain.connect(ctx.destination);
      
      osc.start(ctx.currentTime + idx * 0.08);
      osc.stop(ctx.currentTime + idx * 0.08 + 0.55);
    });
  } catch (e) {
    console.warn('Audio chime playback failed:', e);
  }
}

/**
 * Fetch VAPID Public Key from server
 */
export async function getVapidPublicKey(): Promise<string | null> {
  if (isLocalQa) return null;
  try {
    const res = await fetch('/api/push-vapid-key');
    if (!res.ok) throw new Error('Failed to fetch VAPID key');
    const data = await res.json();
    return data.publicKey || null;
  } catch (err) {
    console.warn('Error fetching VAPID public key:', err);
    return null;
  }
}

async function publicHeaders(){
  const actor=auth.currentUser;
  const token=await actor?.getIdToken().catch(()=>undefined);
  const headers:Record<string,string>={'Content-Type':'application/json'};
  if(token&&auth.currentUser===actor)headers.Authorization='Bearer '+token;
  return headers;
}
let registered: { uid?:string; endpoint: string; language: 'ar' | 'en' } | undefined;

function preferredPushLanguage(): 'ar' | 'en' {
  return localStorage.getItem('dwm_lang_v1') === 'en' ? 'en' : 'ar';
}

let syncing: {endpoint:string;language:string;uid?:string;task:Promise<void>}|undefined;
async function syncSubscription(subscription: PushSubscriptionJSON, language: 'ar' | 'en') {
  await auth.authStateReady();
  const uid=auth.currentUser?.uid;
  if (!subscription.endpoint || (registered?.endpoint === subscription.endpoint && registered.language === language && registered.uid===uid)) return;
  if(syncing&&syncing.endpoint===subscription.endpoint&&syncing.uid===uid&&syncing.language===language)return syncing.task;
  const task=saveSubscription(subscription,language,uid);
  syncing={endpoint:subscription.endpoint,language,uid,task};
  try{await task}finally{if(syncing?.task===task)syncing=undefined}
}
async function saveSubscription(subscription: PushSubscriptionJSON, language: 'ar' | 'en',uid?:string){
  if(!subscription.endpoint)return;
  const response = await fetch('/api/push-subscribe', {
    method: 'POST', headers: await publicHeaders(),
    body: JSON.stringify({ subscription, language }),
  });
  if (!response.ok) throw new Error('PUSH_SUBSCRIPTION_NOT_SAVED');
  registered = { uid, endpoint: subscription.endpoint, language };
}

export const pushPreferenceKey = 'dwm_push_v1';
export const pushPreferenceChanged = 'cityeve-push-preference-changed';

export function deviceAlertsEnabled(): boolean {
  return localStorage.getItem(pushPreferenceKey) === 'true' && getPushPermission() === 'granted';
}

function setPushPreference(enabled: boolean) {
  localStorage.setItem(pushPreferenceKey, String(enabled));
  window.dispatchEvent(new Event(pushPreferenceChanged));
}

export async function syncPushLanguage(language: 'ar' | 'en'): Promise<void> {
  if (isLocalQa || localStorage.getItem(pushPreferenceKey) === 'false') return;
  if (!isPushSupported() || getPushPermission() !== 'granted') {
    if (localStorage.getItem(pushPreferenceKey) === 'true') setPushPreference(false);
    return;
  }
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager?.getSubscription();
  if (!subscription) {
    if (localStorage.getItem(pushPreferenceKey) === 'true') setPushPreference(false);
    return;
  }
  await syncSubscription(subscription.toJSON(), language);
  if (localStorage.getItem(pushPreferenceKey) !== 'false') setPushPreference(true);
}

/** Enable device alerts only after the browser and server accept the subscription. */
export async function subscribeUserToPush(
  language = preferredPushLanguage(),
  triggerTestAlert = false,
): Promise<{ success: boolean; message?: string }> {
  const failure = {
    success: false,
    message: language === 'ar' ? 'تعذّر تسجيل الجهاز للإشعارات. راجع إذن الإشعارات في المتصفح وحاول مرة أخرى.' : 'Could not register this device for alerts. Check your browser notification permission and try again.',
  };
  try {
    if (isLocalQa || getPushPermission() === 'unsupported' || !('serviceWorker' in navigator)) return failure;
    const permission = getPushPermission() === 'granted' ? 'granted' : await Notification.requestPermission();
    if (permission !== 'granted') return failure;

    const existing = await navigator.serviceWorker.getRegistration();
    if (!existing) await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    const registration = await navigator.serviceWorker.ready;
    if (!registration.pushManager) return failure;
    const vapidPublicKey = await getVapidPublicKey();
    if (!vapidPublicKey) return failure;
    const subscription = await registration.pushManager.getSubscription() ?? await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
    });
    const data = subscription.toJSON();
    if (!data.endpoint) return failure;
    await syncSubscription(data, language);
    setPushPreference(true);

    if (triggerTestAlert) {
      playNotificationChime();
      void showTestNotification(language).catch(error => console.warn('Test alert failed:', error));
    }
    return { success: true, message: language === 'ar' ? 'تم تفعيل إشعارات الجهاز.' : 'Device alerts are on.' };
  } catch (error) {
    console.warn('Push subscription failed:', error);
    return failure;
  }
}

/** Stop delivery even if one of the browser and server cleanup steps fails. */
export async function unsubscribeUserFromPush(): Promise<boolean> {
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    const subscription = await registration?.pushManager?.getSubscription();
    if (subscription) {
      const data = subscription.toJSON();
      const unsubscribed = await subscription.unsubscribe().catch(() => false);
      const response = await fetch('/api/push-unsubscribe', {
        method: 'POST',
        headers: await publicHeaders(),
        body: JSON.stringify({ subscription: data }),
      }).catch(() => null);
      if (!unsubscribed && !response?.ok) return false;
    }
    registered = undefined;
    setPushPreference(false);
    return true;
  } catch (error) {
    console.warn('Unsubscribe error:', error);
    return false;
  }
}

/**
 * Trigger local test notification (welcome message upon subscription)
 */
export async function showTestNotification(lang: 'ar' | 'en' = 'ar'): Promise<void> {
  await showCustomNotification({
    title: lang === 'ar' ? '🎉 مرحباً بك في تنبيهات سيتي إيف' : '🎉 Welcome to CityEve Alerts',
    body: lang === 'ar' 
      ? 'تم تفعيل التنبيهات بنجاح! ستصلك أحدث الحفلات والكورسات فور نشرها.'
      : 'Alerts successfully enabled! You will be notified instantly when new events drop.',
    url: '/'
  });
}

/**
 * Display a custom/real notification on the device
 */
export async function showCustomNotification(params: {
  title: string;
  body: string;
  icon?: string;
  image?: string;
  url?: string;
  tag?: string;
  lang?: 'ar' | 'en';
}): Promise<void> {
  playNotificationChime();
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  const title = params.title || 'CityEve | إشعار جديد 🔔';
  const body = params.body || '';
  const icon = params.icon || 'https://res.cloudinary.com/dynasmcaj/image/upload/fbyjfjq8equle5pl7kwz.png';
  const tag = params.tag || ('cityeve-alert-' + Date.now());
  const url = params.url || '/';

  // 1. Prefer Service Worker registration showNotification (Required for Mobile & Android lock screen)
  if ('serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.ready;
      if (reg && reg.showNotification) {
        const options = {
          body, icon, badge: icon, image: params.image, tag, lang: params.lang,
          vibrate: [200, 100, 200], requireInteraction: true, data: { url },
        };
        const worker = reg.active;
        if (worker) worker.postMessage({ type: 'SHOW_NOTIFICATION', title, options });
        else if (!(await reg.getNotifications({ tag })).length) await reg.showNotification(title, options);
        return;
      }
    } catch (e) {
      console.warn('Service worker showNotification note:', e);
    }
  }

  // 2. Fallback to standard Window Notification object
  try {
    new Notification(title, {
      body,
      icon,
      badge: icon,
      tag
    } as any);
  } catch (e) {
    console.warn('Window Notification fallback note:', e);
  }
}

/**
 * Display a NotificationItem with actual event details on the device screen
 */
export async function showNotificationItem(item: NotificationItem, lang: 'ar' | 'en' = 'ar'): Promise<void> {
  if (!item || !isNotificationForUser(item, item.userId, lang)) return;
  const title = lang === 'ar' ? (item.titleAr || item.titleEn) : (item.titleEn || item.titleAr);
  const body = lang === 'ar' ? (item.messageAr || item.messageEn) : (item.messageEn || item.messageAr);
  const eventId = item.targetEventId || item.relatedEventId;
  const url = eventId ? `/e/${encodeURIComponent(eventId)}?lang=${lang}` : '/';

  await showCustomNotification({
    title: title || 'CityEve 🔔',
    body: body || '',
    url,
    lang,
    tag: item.id || ('cityeve-alert-' + Date.now())
  });
}

/**
 * Trigger broadcast push notification via server endpoint
 */
export async function sendBroadcastPushNotification(payload: {
  title?: string;
  body?: string;
  titleAr?: string;
  titleEn?: string;
  bodyAr?: string;
  bodyEn?: string;
  tag?: string;
  url?: string;
  image?: string;
  eventId?: string;
}): Promise<{ success: boolean; sentCount?: number; failCount?: number; totalSubscribers?: number; error?: string }> {
  if (isLocalQa) return { success: false, error: 'LOCAL_QA_NOTIFICATIONS_DISABLED' };
  try {
    const token = await auth.currentUser?.getIdToken();
    if (!token) return { success: false, error: 'UNAUTHENTICATED' };
    const res = await fetch('/api/send-push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok || !data) return { success: false, error: data?.error || 'PUSH_UNAVAILABLE' };
    return data;
  } catch (err: any) {
    console.error('Error broadcasting push notification:', err);
    return { success: false, error: err.message || 'Failed to dispatch push notification' };
  }
}
