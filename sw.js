/* Offline support for mt-lakes.com (a service worker).
   - Only runs on devices where offline use was turned on from the password-protected /adminPage page.
     Then it saves the pages and all lake and stream data (about 12 MB) so the app works with no signal.
   - Pages and data: fetched fresh when online (falls back to the saved copy after a few seconds or when offline).
   - Map imagery (tiles*): saved as you look at it, or all at once with "Download detailed maps" on the page.
   VERSION is rewritten by update_all.py whenever site files change, so phones re-save the new data. */
const VERSION = '980442620ad8';
const CORE = 'core-' + VERSION, MAPS = 'maps';
const CORE_FILES = [
  '/', '/streams/', '/manifest.webmanifest',
  '/lakes.json', '/meta.json', '/stocking.json', '/surveys.json',
  '/streams/streams.json', '/streams/meta.json', '/streams/stocking.json', '/streams/surveys.json', '/streams/lines.json',
  '/montana_sat.jpg', '/tiles/index.json', '/tiles2p/index.json', '/tiles3/index.json',
  '/fonts/fonts.css', '/fonts/Barlow-400.woff2', '/fonts/Barlow-500.woff2', '/fonts/Barlow-600.woff2',
  '/fonts/Barlow-700.woff2', '/fonts/Barlow-800.woff2', '/fonts/BarlowSemiCondensed-500.woff2',
  '/fonts/BarlowSemiCondensed-600.woff2', '/fonts/BarlowSemiCondensed-700.woff2',
  '/favicon.ico', '/favicon-32.png', '/icon-192.png', '/apple-touch-icon.png', '/app-icon-192.png', '/app-icon-512.png',
];
const NETWORK_WAIT = 4000;   // ms to wait for the network before using the saved copy

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CORE)
    .then(c => c.addAll(CORE_FILES.map(u => new Request(u, {cache: 'reload'}))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('core-') && k !== CORE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// one saved copy per page or data file, whatever query string or index.html spelling was used
function coreKey(url) {
  const p = url.pathname.replace(/index\.html$/, '');
  return new Request(url.origin + p);
}

async function networkFirst(e, url) {
  const key = coreKey(url), cache = await caches.open(CORE);
  const net = fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); e.waitUntil(cache.put(key, copy)); }
    return r;
  });
  const saved = await cache.match(key);
  if (!saved) return net;                                    // nothing saved yet: just use the network
  const timeout = new Promise(res => setTimeout(() => res(null), NETWORK_WAIT));
  try {
    const r = await Promise.race([net, timeout]);
    if (r && (r.ok || r.status === 404)) return r;
  } catch (_) { /* offline */ }
  e.waitUntil(net.catch(() => {}));                           // let a slow download finish and refresh the copy
  return saved;
}

async function mapsFirst(e) {
  const hit = await caches.match(e.request);
  if (hit) return hit;
  const r = await fetch(e.request);
  if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(MAPS).then(c => c.put(e.request, copy))); }
  return r;
}

// The Administration page is never saved. But a home-screen icon added from it opens it at launch, so with no
// internet, opening it goes to the saved lakes map instead of an error (a redirect, so the map's own address
// and data paths are used).
async function adminOrMap(e) {
  try { return await fetch(e.request); }
  catch (err) { return Response.redirect(location.origin + '/', 302); }
}

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/adminPage')) {
    if (e.request.mode === 'navigate') e.respondWith(adminOrMap(e));
    return;
  }
  if (/^\/tiles[^/]*\/[^/]+\.(webp|jpg)$/.test(url.pathname)) e.respondWith(mapsFirst(e));
  else e.respondWith(networkFirst(e, url));
});
