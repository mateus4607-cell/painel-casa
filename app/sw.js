// Guarda a tela do app para abrir rápido; os dados sempre vêm da rede (com cópia para quando estiver sem internet)
const C = 'fin-v1';
self.addEventListener('install', (e) => { e.waitUntil(caches.open(C).then((c) => c.addAll(['./', 'index.html', 'manifest.webmanifest', 'icon-192.png']))); self.skipWaiting(); });
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then((r) => { const k = r.clone(); caches.open(C).then((c) => c.put(e.request.url.split('?')[0], k)); return r; })
    .catch(() => caches.match(e.request.url.split('?')[0])));
});
