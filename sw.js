// shortcut: cache-first com versão fixa; ao mudar qualquer arquivo, subir VERSION pra o iPhone pegar a nova.
const VERSION = 'bjt-v11';
const FILES = ['./', 'index.html', 'app.js', 'engine.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'fonts/montserrat-light.woff2', 'fonts/montserrat-regular.woff2', 'fonts/montserrat-medium.woff2'];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request))));
