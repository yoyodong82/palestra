/* Tiene una copia dell'app sul telefono, così si apre anche senza rete.
   Mostra subito la copia salvata e intanto scarica quella nuova. Le schede cercano prima la rete. */
const CACHE = 'palestra-v1';
const FILE = ['./', 'index.html', 'stile.css', 'app.js', 'schede.json', 'manifest.webmanifest', 'icona-192.png', 'icona-512.png', 'barlow-400.woff2', 'barlow-600.woff2', 'barlow-condensed-700.woff2'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((k) => Promise.all(k.filter((n) => n.startsWith('palestra-') && n !== CACHE).map((n) => caches.delete(n))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const copia = await c.match(e.request, { ignoreSearch: true });
    const rete = fetch(e.request, { cache: 'no-cache' }).then((r) => { if (r.ok) c.put(e.request, r.clone()); return r; });
    if (u.pathname.endsWith('schede.json')) return rete.catch(() => copia || Response.error());
    if (copia) { e.waitUntil(rete.catch(() => {})); return copia; }
    return rete;
  })());
});
