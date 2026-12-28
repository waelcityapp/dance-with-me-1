const CACHE_VERSION = 'v=20261220-club-private';
const CACHE_NAME = `dwm-luxury-cache-${CACHE_VERSION}`;

const isTrackedAdLink = (requestUrl) => {
  const url = new URL(requestUrl);
  return url.pathname.startsWith('/r/') || url.searchParams.has('ce_campaign') ||
    url.searchParams.get('utm_medium') === 'share';
};

// Core assets to cache one by one defensively
const CORE_ASSETS = [
  '/',
  `/?${CACHE_VERSION}`,
  `/index.html?${CACHE_VERSION}`,
  `/manifest.json?${CACHE_VERSION}`
];

// Defensive One-by-One Installation Strategy
self.addEventListener('install', (event) => {
  console.log('[SW Defensive] Installing & caching core assets one-by-one...');
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      for (const url of CORE_ASSETS) {
        try {
          await cache.add(url);
          console.log(`[SW Defensive] Cached successfully: ${url}`);
        } catch (error) {
          // Failure of one item will not break PWA installation!
          console.warn(`[SW Defensive] Failed to cache item (skipped): ${url}`, error);
        }
      }
    }).then(() => {
      console.log('[SW Defensive] Install complete, skipping waiting.');
      return self.skipWaiting();
    })
  );
});

// Activate & clean up old caches
self.addEventListener('activate', (event) => {
  console.log('[SW Defensive] Activating new Service Worker...');
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((name) => {
          if (name !== CACHE_NAME && name.startsWith('dwm-luxury-cache-')) {
            console.log('[SW Defensive] Removing old cache:', name);
            return caches.delete(name);
          }
        })
      );
    }).then(() => {
      // Clear out older non-versioned caches to ensure fresh start
      return self.clients.claim();
    })
  );
});

// Keep shared files in memory only. A new app window claims its file once.
const receipts = new Map();
async function receiveReceipt(request) {
  const go = key => Response.redirect(new URL('/#receipt=' + key, self.location.origin), 303);
  try {
    const data = await request.formData();
    const files = data.getAll('receipt');
    const file = files[0];
    if (files.length !== 1 || !(file instanceof File) || !file.size || file.size > 10 * 1024 * 1024 ||
        !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) return go('invalid');
    const key = crypto.randomUUID();
    receipts.clear();
    receipts.set(key, { file, created: Date.now() });
    setTimeout(() => receipts.delete(key), 90000);
    return go(key);
  } catch {
    return go('invalid');
  }
}

self.addEventListener('message', event => {
  if (event.data?.type !== 'claim-receipt' || event.origin !== self.location.origin || !event.ports[0]) return;
  const entry = receipts.get(event.data.key);
  receipts.delete(event.data.key);
  event.ports[0].postMessage(entry && Date.now() - entry.created < 90000 ? entry : null);
});

// Fetch strategy: Network First for fast loading and offline resilience
// This ensures that updates are always delivered immediately.
self.addEventListener('fetch', (event) => {
  if (event.request.method === 'POST' && event.request.url === self.location.origin + '/share-receipt') {
    event.respondWith(receiveReceipt(event.request));
    return;
  }
  if (event.request.method !== 'GET') return;
  
  // Skip cross-origin or extension requests
  if (!event.request.url.startsWith(self.location.origin)) return;

  // Never replay a private Club response after sign-out or offline.
  if (new URL(event.request.url).pathname.startsWith('/api/club')) return;

  // Tracked links must check for revocation on the network.
  if (isTrackedAdLink(event.request.url)) return;

  event.respondWith(
    fetch(event.request).then((networkResponse) => {
      if (networkResponse && networkResponse.status === 200) {
        const responseToCache = networkResponse.clone();
        caches.open(CACHE_NAME).then((cache) => {
          cache.put(event.request, responseToCache);
        });
      }
      return networkResponse;
    }).catch((err) => {
      console.warn('[SW Defensive] Network fetch failed, relying on cache:', event.request.url);
      return caches.match(event.request);
    })
  );
});

const showingNotifications = new Set();
async function showNotificationOnce(title, options) {
  const tag = options.tag;
  if (showingNotifications.has(tag)) return;
  showingNotifications.add(tag);
  try {
    if (!(await self.registration.getNotifications({ tag })).length) {
      await self.registration.showNotification(title, options);
    }
  } finally {
    showingNotifications.delete(tag);
  }
}

// Push Notification Listener (Web Push / FCM)
self.addEventListener('push', (event) => {
  console.log('[SW] Push notification event received:', event);
  let payload = {
    title: 'CityEve | إشعار جديد 🔔',
    body: 'يوجد إعلان جديد أو تحديث مهم في التطبيق!',
    icon: 'https://res.cloudinary.com/dynasmcaj/image/upload/fbyjfjq8equle5pl7kwz.png',
    badge: 'https://res.cloudinary.com/dynasmcaj/image/upload/fbyjfjq8equle5pl7kwz.png',
    url: '/',
    tag: 'cityeve-alert-' + Date.now()
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = { ...payload, ...parsed };
    } catch (e) {
      const text = event.data.text();
      if (text) payload.body = text;
    }
  }

  if (payload.adminWake) {
    event.waitUntil((async () => {
      const cached = await (await caches.open('cityeve-admin-binding')).match('/__admin_device__');
      const device = await cached?.json();
      if (!device?.binding || device.binding !== payload.binding || !/^[a-f0-9]{64}$/.test(payload.adminWake)) return;
      const en = device.lang === 'en';
      let icon = '/cityeve-admin.png';
      try {
        const saved = await (await caches.open('cityeve-admin-binding')).match('/__admin_icon__');
        const branding = await saved?.json();
        if (branding?.icon?.startsWith('https://')) icon = branding.icon;
      } catch { /* use bundled logo */ }
      await showNotificationOnce('CityEve', {
        icon,
        badge: '/cityeve-badge.png',
        body: en ? 'New admin request. Open to review.' : 'طلب جديد للإدارة. افتح الموقع للمراجعة.',
        tag: 'admin-' + payload.adminWake, data: { url: '/?adminAlert=' + payload.adminWake }
      });
      for (const client of await clients.matchAll({ type: 'window' })) client.postMessage({ type: 'ADMIN_INBOX' });
    })());
    return;
  }
  if(payload.elite){
    event.waitUntil((async()=>{
      const cache=await caches.open('cityeve-elite-private');
      const record=await (await cache.match(payload.eliteAdmin?'/__elite_admin__':'/__elite_member__'))?.json();
      if(!record?.binding||record.binding!==payload.eliteBinding)return;
      const en=payload.lang==='en';
      await showNotificationOnce('CityEve Elite',{
        body:payload.body,icon:payload.icon,badge:payload.badge,tag:payload.tag,lang:payload.lang,
        data:{url:payload.url},actions:[{action:'open',title:payload.eliteAdmin?(en?'Review':'مراجعة الطلبات'):(en?'Open membership':'فتح العضوية')}]
      });
      if(!payload.eliteAdmin)for(const page of await clients.matchAll({type:'window'}))page.postMessage({type:'ELITE_STATUS_CHANGED'});
    })());
    return;
  }
  const notificationOptions = {
    body: payload.body,
    icon: payload.icon || 'https://res.cloudinary.com/dynasmcaj/image/upload/fbyjfjq8equle5pl7kwz.png',
    badge: payload.badge || 'https://res.cloudinary.com/dynasmcaj/image/upload/fbyjfjq8equle5pl7kwz.png',
    image: payload.image || undefined,
    vibrate: [300, 100, 400, 100, 300],
    tag: payload.tag || ('cityeve-alert-' + Date.now()),
    lang: payload.lang,
    requireInteraction: true,
    data: {
      url: payload.url || '/',
      dateOfArrival: Date.now(),
      eventId: payload.eventId
    },
    actions: [
      { action: 'open', title: payload.lang === 'en' ? 'Open ad 🎟️' : 'فتح الإعلان 🎟️' },
      { action: 'close', title: payload.lang === 'en' ? 'Close ✕' : 'إغلاق ✕' }
    ]
  };

  event.waitUntil(
    showNotificationOnce(payload.title, notificationOptions)
  );
});

// Client Message Listener for direct push notifications
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SHOW_NOTIFICATION') {
    const { title, options } = event.data;
    if (self.registration && self.registration.showNotification) {
      event.waitUntil(showNotificationOnce(title, options));
    }
  }
});

// Handle Notification Click & Redirect
self.addEventListener('notificationclick', (event) => {
  console.log('[SW] Notification click action:', event.action);
  event.notification.close();

  if (event.action === 'close') {
    return;
  }

  const rawUrl = event.notification.data?.url || '/';
  const destination = new URL(rawUrl, self.location.origin);
  const tag = event.notification.tag;
  if (destination.origin === self.location.origin && tag && !tag.startsWith('admin-') && !tag.startsWith('cityeve-alert-')) {
    destination.searchParams.set('readNotice', tag);
  }
  const targetUrl = destination.href;

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url.startsWith(self.location.origin) && 'focus' in client) {
          if ('navigate' in client) {
            return client.navigate(targetUrl).then(next => (next || client).focus());
          }
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
    })
  );
});
