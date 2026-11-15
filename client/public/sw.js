// Service worker PWA : cache de l'interface (réseau d'abord pour l'API)
const CACHE = 'scolaris-v1';
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['/', '/icon.svg', '/manifest.webmanifest']))); });
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.pathname.startsWith('/api/')) return;
  e.respondWith(fetch(e.request).then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request).then((r) => r || caches.match('/'))));
});
self.addEventListener('push', (e) => {
  const d = e.data ? e.data.json() : { title: 'Scolaris', body: 'Nouvelle notification' };
  e.waitUntil(self.registration.showNotification(d.title, { body: d.body, icon: '/icon.svg' }));
});
