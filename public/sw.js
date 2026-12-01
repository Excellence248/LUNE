// Lune service worker: shows notifications when the app is closed, opens the right page when tapped,
// and shows a friendly "you're offline" page when a page can't load at all. Nothing else is cached:
// every other request goes to the network as normal.
const OFFLINE = 'lune-offline-v1';

self.addEventListener('install', event => {
  event.waitUntil(caches.open(OFFLINE).then(cache => cache.addAll(['/offline.html', '/lune-mascot.jpg'])).catch(() => undefined));
  self.skipWaiting();
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith('lune-offline-') && name !== OFFLINE).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

// Only page loads, only when the network fails.
self.addEventListener('fetch', event => {
  if (event.request.mode !== 'navigate') return;
  event.respondWith((async () => {
    try {
      return await fetch(event.request);
    } catch {
      const cache = await caches.open(OFFLINE);
      return (await cache.match('/offline.html')) || Response.error();
    }
  })());
});

self.addEventListener('push', event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { title: 'Lune', body: event.data ? event.data.text() : '' }; }
  event.waitUntil((async () => {
    // The app already shows it when someone is looking at it.
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (open.some(client => client.visibilityState === 'visible' && client.focused)) return;
    await self.registration.showNotification(data.title || 'Lune', {
      body: data.body || '',
      icon: '/icons/icon-192.png',
      badge: '/lune-mascot.jpg',
      tag: data.tag,
      renotify: !!data.tag,
      requireInteraction: !!data.urgent,
      data: { url: data.url || '/' },
    });
  })());
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin).href;
  event.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of open) {
      if ('focus' in client) {
        await client.focus();
        if ('navigate' in client) { try { await client.navigate(url); } catch { /* cross-scope */ } }
        return;
      }
    }
    await self.clients.openWindow(url);
  })());
});
