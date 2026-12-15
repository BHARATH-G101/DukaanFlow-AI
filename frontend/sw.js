// Service worker: the app shell loads from cache instantly; API calls always go to the network.
const VERSION = 'df-v6';
const SHELL = ['/', '/index.html', '/css/app.css?v=6', '/js/theme.js?v=1', '/js/app.js?v=3', '/icons/icon.svg', '/icons/icon-192.png', '/manifest.webmanifest'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.pathname.startsWith('/api/')) return; // never cache private data in the SW

  const sameOrigin = url.origin === location.origin;
  const staticAsset = /fonts\.(googleapis|gstatic)\.com$/.test(url.hostname) || url.hostname === 'unpkg.com' || (sameOrigin && url.pathname.startsWith('/icons/'));

  // App code (HTML, JS, CSS): network first so a new deploy never mixes old and new files;
  // fall back to the cache when offline or the network is slower than 3 seconds.
  if (sameOrigin && !staticAsset) {
    event.respondWith(
      caches.open(VERSION).then(async cache => {
        const network = fetch(req).then(res => { if (res.ok) cache.put(req, res.clone()); return res; });
        const timeout = new Promise(resolve => setTimeout(resolve, 3000));
        try {
          const res = await Promise.race([network, timeout]);
          if (res) return res;
        } catch { /* offline */ }
        const cached = await cache.match(req, { ignoreSearch: req.mode === 'navigate' }) || (req.mode === 'navigate' ? await cache.match('/index.html') : null);
        return cached || network;
      })
    );
    return;
  }
  if (!staticAsset) return;

  // Fonts, icons and the map library: cache first, refresh in the background.
  event.respondWith(
    caches.open(VERSION).then(async cache => {
      const cached = await cache.match(req, { ignoreSearch: req.mode === 'navigate' });
      const network = fetch(req).then(res => {
        if (res.ok || res.type === 'opaque') cache.put(req, res.clone());
        return res;
      }).catch(() => cached || (req.mode === 'navigate' ? cache.match('/index.html') : Response.error()));
      return cached || network;
    })
  );
});

// Tapping an alert notification opens (or focuses) the app on the right screen.
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = event.notification.data?.url || '#/today';
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const client = all.find(c => new URL(c.url).origin === location.origin);
    if (client) { await client.focus(); client.postMessage({ type: 'open', url }); }
    else await self.clients.openWindow('/' + url);
  })());
});
