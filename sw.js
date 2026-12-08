/* Stepwise service worker: makes the app work offline.
   Network first (so updates show up), falling back to the cache when offline or slow. */
const CACHE = 'stepwise-v8';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './store.js',
  './app.js',
  './journal.js',
  './grow.js',
  './life.js',
  './content/anger.json',
  './content/journal.json',
  './content/mind.json',
  './content/eating.json',
  './content/money.json',
  './content/communication.json',
  './content/assertive.json',
  './content/philosophy.json',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './icons/sc-log.png',
  './icons/sc-sos.png',
  './icons/sc-journal.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(ASSETS.map(u => c.add(u).catch(() => null)))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await Promise.race([
        fetch(req),
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 4000))
      ]);
      // Pages opened with ?do=... (home-screen shortcuts) are the same page, so only the plain URL is cached.
      if (res && res.ok && !new URL(req.url).search) cache.put(req, res.clone());
      return res;
    } catch (err) {
      const hit = await cache.match(req, { ignoreSearch: true });
      if (hit) return hit;
      if (req.mode === 'navigate') {
        const shell = await cache.match('./index.html');
        if (shell) return shell;
      }
      return Response.error();
    }
  })());
});
