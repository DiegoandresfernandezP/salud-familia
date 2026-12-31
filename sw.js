const CACHE = 'cmf-2';
const FILES = ['./', 'index.html', 'styles.css', 'app.js', 'sync.js', 'config.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('cmf-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  const own = url.origin === location.origin;
  const lib = url.href.startsWith('https://www.gstatic.com/firebasejs/') || url.hostname.startsWith('fonts.');
  if (e.request.method !== 'GET' || (!own && !lib)) return;
  const net = () => fetch(e.request).then(r => { if (r.ok || r.type === 'opaque') { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); } return r; });
  // Archivos propios: primero internet (para recibir cambios); librerías: primero la copia guardada.
  e.respondWith(own ? net().catch(() => caches.match(e.request, { ignoreSearch: true })) : caches.match(e.request).then(hit => hit || net()));
});
