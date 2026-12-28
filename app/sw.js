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
// Avisos: o texto chega pronto da nuvem. O iPhone novo mostra sozinho; nos outros celulares quem mostra é este trecho
self.addEventListener('push', (e) => {
  if (e.notification || e.proposedNotification) return; // o próprio celular já vai mostrar
  let n = {}; try { n = e.data.json().notification || {}; } catch (x) {}
  e.waitUntil(self.registration.showNotification(n.title || 'Finanças da casa', { body: n.body || 'Toque para abrir o app.', tag: n.tag, lang: 'pt-BR', icon: 'icon-192.png', data: { url: n.navigate } }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const base = self.registration.scope, u = (e.notification.data || {}).url, url = u && u.startsWith(base) ? u : base;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((cs) => {
    const c = cs.find((x) => x.url.startsWith(base)); if (!c) return self.clients.openWindow(url);
    c.postMessage({ ir: url.split('#ir=')[1] || '' }); return c.focus();
  }));
});
