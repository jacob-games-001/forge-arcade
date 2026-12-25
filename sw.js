// Forge Arcade service worker: makes the site installable as an app and keeps copies of pages
// so the app opens quickly. Always tries the internet first, so updates show up straight away.
const CACHE = 'forge-arcade-v79';   // change this whenever Forge Arcade is updated
const SHELL = ['./versions.html','./versions.css','./versions.js','./studio-versions.js','./anatomy.js','./exchange.js','./modeler.html','./modeler.js','./modeler.css','./engine/forge.js','./lounge.html','./lounge.js','./lounge.css','./plus.html', './plus.js', './avatar.js', './games/island/checkout.js', './games/island/cover.jpg', './', './index.html', './play.html', './shop.html', './helper.html', './create.html',
  './style.css', './games.js', './forgebucks.js', './helper.js', './app.js', './intro.js', './account.html', './accounts.js', './cloud-accounts.js', './config.js', './net.js', './manifest.webmanifest',
  './icons/icon-192.png', './icons/icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  // Only our own pages and files; never videos (too big) or partial downloads
  if (req.method !== 'GET' || url.origin !== location.origin || req.headers.has('range') || url.pathname.endsWith('.mp4')) return;
  e.respondWith(
    // 'no-cache' = always ask GitHub if there's a newer file (cheap when nothing changed)
    fetch(req, { cache: 'no-cache' }).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit || (url.pathname.includes('/studio-downloads/') ? Response.error() : caches.match('./index.html'))))
  );
});
