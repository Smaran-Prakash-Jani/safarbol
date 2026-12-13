// SafarBol service worker: the app opens with no signal on the highway.
// Network first (so the demo always shows the latest build), the cache only when the network fails.
const CACHE = 'safarbol-v1';
const SHELL = [
  './app.html', './driver.html', './owner.html', './demo.html', './phone.html',
  './css/style.css', './css/app.css', './lexicon.json', './manifest.webmanifest', './favicon.svg',
  './icons/icon-192.png', './icons/icon-512.png',
  './js/core.js', './js/store.js', './js/voice.js', './js/driver.js', './js/owner.js', './js/phone.js', './js/ivr.js', './js/fleet.js',
  './js/profile.js', './js/app.js', './js/app-i18n.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(SHELL.map((u) => c.add(u).catch(() => null)))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const fonts = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (!fonts && url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/ivr/') || url.pathname.endsWith('.apk')) return;
  if (req.headers.get('accept')?.includes('text/event-stream')) return;

  if (fonts) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); return res; })));
    return;
  }
  e.respondWith(
    fetch(req).then((res) => {
      if (res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit || (req.mode === 'navigate' ? caches.match('./driver.html') : Response.error())))
  );
});
