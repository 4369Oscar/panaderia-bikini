// Service worker mínimo: permite instalar la app; siempre pide la versión más reciente a la red.
self.addEventListener('install', e => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
