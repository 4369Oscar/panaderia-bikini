// Service worker: permite instalar la app y pide siempre la versión más reciente de la página.
self.addEventListener('install', e => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.mode === 'navigate') e.respondWith(fetch(e.request, {cache: 'no-cache'}).catch(() => fetch(e.request)));
});
