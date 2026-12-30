const VERSION = 'app-f9acf8cbb670', TUILES = 'tuiles', DONNEES = 'donnees';
const FICHIERS = ['./', 'style.css', 'app.js', 'leaflet/leaflet.js', 'leaflet/leaflet.css', 'manifest.webmanifest', 'icone-192.png', 'icone-512.png'];
self.addEventListener('install', e => e.waitUntil((async () => {
  await (await caches.open(VERSION)).addAll(FICHIERS.map(f => new Request(f, { cache: 'reload' })));
  await (await caches.open(DONNEES)).add(new Request('voyage.json', { cache: 'reload' }));
  await self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const n of await caches.keys()) if (n.startsWith('app-') && n !== VERSION) await caches.delete(n);
  await self.clients.claim();
})()));
async function donnees(req) { // réseau d'abord, copie gardée au bout de 4 s ou sans réseau
  const c = await caches.open(DONNEES), copie = await c.match(req, { ignoreSearch: true });
  try {
    const r = await fetch(req, { cache: 'no-cache', signal: AbortSignal.timeout(copie ? 4000 : 30000) });
    if (!r.ok) throw 0;
    await c.put(req, r.clone()); return r;
  } catch { return copie || Response.error(); }
}
async function tuile(req) { // garde les morceaux de carte déjà affichés
  const c = await caches.open(TUILES), copie = await c.match(req);
  if (copie) return copie;
  const r = await fetch(req);
  if (r.ok) { await c.put(req, r.clone()); const k = await c.keys(); for (const v of k.slice(0, Math.max(0, k.length - 1500))) await c.delete(v); }
  return r;
}
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (u.hostname === 'tile.openstreetmap.org') return e.respondWith(tuile(e.request));
  if (u.origin !== location.origin) return;
  if (u.pathname.endsWith('/voyage.json')) return e.respondWith(donnees(e.request));
  e.respondWith((async () => (await (await caches.open(VERSION)).match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true })) || fetch(e.request))());
});
