/* Offline support for mt-lakes.com (a service worker).
   - Runs in the home-screen app by default (1.86), and on devices where offline use was turned on from the
     password-protected /adminPage page.
     Then it saves the pages and all lake and stream data (about 12 MB) so the app works with no signal.
   - Pages and data open straight from the saved copy, with no wait for the internet (1.82). All of one version is
     saved together, so the pages and data files always match each other.
   - New data: VERSION is rewritten by update_all.py whenever site files change. The browser notices the changed
     sw.js on its own (in the background), and the new version downloads all its files into a new saved copy. It
     takes over when the app is next opened from closed, or right away when the "Refresh" button the page shows is
     tapped.
   - Map imagery (tiles*): saved as you look at it, or all at once with "Download detailed maps" on the page. */
const VERSION = 'aa62c0b5fb58';
const CORE = 'core-' + VERSION, MAPS = 'maps';
const CORE_FILES = [
  '/', '/streams/', '/calculator/', '/manifest.webmanifest',
  '/lakes.json', '/meta.json', '/stocking.json', '/surveys.json',
  '/streams/streams.json', '/streams/meta.json', '/streams/stocking.json', '/streams/surveys.json', '/streams/lines.json', '/streams/gauges.json',
  '/topo-worker.js', '/patch-worker.js', '/montana_sat.jpg', '/depths/index.json', '/tiles/index.json', '/tiles2p/index.json', '/tiles3/index.json',
  '/fonts/OFL.txt', '/fonts/fonts.css', '/fonts/Barlow-400.woff2', '/fonts/Barlow-500.woff2', '/fonts/Barlow-600.woff2',
  '/fonts/Barlow-700.woff2', '/fonts/Barlow-800.woff2', '/fonts/BarlowSemiCondensed-500.woff2',
  '/fonts/BarlowSemiCondensed-600.woff2', '/fonts/BarlowSemiCondensed-700.woff2',
  '/favicon.ico', '/favicon-32.png', '/icon-192.png', '/apple-touch-icon.png', '/app-icon-192.png', '/app-icon-512.png',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CORE)
    .then(c => c.addAll(CORE_FILES.map(u => new Request(u, {cache: 'reload'}))))
    // the first time, start at once; a newer version waits until the app is reopened or the page asks
    .then(() => { if (!self.registration.active) return self.skipWaiting(); }));
});

self.addEventListener('message', e => { if (e.data === 'skipWaiting') self.skipWaiting(); });

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('core-') && k !== CORE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// one saved copy per page or data file, whatever query string or index.html spelling was used
function coreKey(url) {
  let p = url.pathname.replace(/index\.html$/, '');
  if (p === '/streams' || p === '/calculator') p += '/';
  return new Request(url.origin + p);
}

async function savedFirst(e, url) {
  const saved = await caches.match(coreKey(url), {cacheName: CORE});
  return saved || fetch(e.request);          // not saved (or the phone cleared it): use the network
}

// Hiking trails (2.38): only members' devices ask for this file, so it is kept apart from CORE and not saved for everyone.
// Saved copy first; the page asks with cache 'reload' once per site version, and then the internet goes first.
async function trailsFile(e) {
  const c = await caches.open('trails'), saved = await c.match('/trails.json');
  if (saved && e.request.cache !== 'reload') return saved;
  try {
    const r = await fetch(e.request);
    if (r.ok) { const copy = r.clone(); e.waitUntil(c.put('/trails.json', copy)); return r; }
    return saved || r;
  } catch (err) { if (saved) return saved; throw err; }
}

// Lake depths (2.58) and survey drawings (2.63): saved as they are looked at, and all of them by the page on devices with offline use on. Their
// address carries the data version, so a saved copy never goes stale.
async function depthsFile(e) {
  const c = await caches.open('depths'), hit = await c.match(e.request);
  if (hit) return hit;
  const r = await fetch(e.request);
  if (r.ok) { const copy = r.clone(); e.waitUntil(c.put(e.request, copy)); }
  return r;
}

// Topo lines (2.73, members only): each square is saved as it is looked at (its address carries the version). The list of
// squares comes from the internet when there is some, else the saved one.
async function topoFile(e, url) {
  const c = await caches.open('topo'), list = url.pathname === '/topo/index.json';
  if (!list) { const hit = await c.match(e.request); if (hit) return hit; }
  try {
    const r = await fetch(e.request);
    if (r.ok) { const copy = r.clone(); e.waitUntil(c.put(list ? '/topo/index.json' : e.request, copy)); }
    return r;
  } catch (err) { const hit = list && await c.match('/topo/index.json'); if (hit) return hit; throw err; }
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
// and data paths are used). Only when the page really can't be loaded (2.05: the phone's "offline" flag isn't
// trusted, so a wrong flag can't keep the page from opening).
async function adminOrMap(e) {
  const toMap = () => Response.redirect(location.origin + '/', 302);
  try { return await fetch(e.request); }
  catch (err) { return toMap(); }
}

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/adminPage')) {
    if (e.request.mode === 'navigate') e.respondWith(adminOrMap(e));
    return;
  }
  if (url.pathname === '/trails.json') e.respondWith(trailsFile(e));
  else if (/^\/(depths\/[\d_]+\.json|drawings\/[\w]+\.png)$/.test(url.pathname)) e.respondWith(depthsFile(e));
  else if (/^\/topo\/(index\.json|c?[\d_-]+\.bin)$/.test(url.pathname)) e.respondWith(topoFile(e, url));
  else if (/^\/tiles[^/]*\/[^/]+\.(webp|jpg)$/.test(url.pathname)) e.respondWith(mapsFirst(e));
  else e.respondWith(savedFirst(e, url));
});
