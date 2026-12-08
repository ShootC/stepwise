/* Replaces the old app's service worker at /puffdown/ and then removes itself,
   so phones stop serving the old copy and load the forwarding page instead. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    // Only the old app's caches. The new app at /stepwise/ uses stepwise-v7 and up.
    await Promise.all(keys.filter(k => /^stepwise-v[1-6]$/.test(k) || /^puffdown/i.test(k)).map(k => caches.delete(k)));
    await self.registration.unregister();
  })());
});
