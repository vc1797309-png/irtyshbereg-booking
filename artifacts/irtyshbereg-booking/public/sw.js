const CACHE_NAME = 'irtyshbereg-shell-v1';
const SHELL = ['./', './manifest.webmanifest', './pwa-icon.svg', './pwa-icon-192.png', './pwa-icon-512.png', './apple-touch-icon.png', './favicon.svg'];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const response = await fetch('./', { cache: 'reload' });
    const html = await response.text();
    const assets = [...html.matchAll(/(?:src|href)=["']([^"']+\.(?:js|css))["']/g)].map(match => match[1]);
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll([...SHELL, ...assets]);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return;
  if (url.searchParams.has('verify') || url.searchParams.has('code')) return;

  const isShell = request.mode === 'navigate' && (url.pathname === '/' || url.pathname.endsWith('/'));
  const isStatic = /\.(?:js|css|svg|png|webp|jpg|jpeg|woff2?)$/i.test(url.pathname);
  if (!isShell && !isStatic && !url.pathname.endsWith('/manifest.webmanifest')) return;

  event.respondWith(caches.match(request).then(cached => {
    if (cached) return cached;
    return fetch(request).then(response => {
      if (response.ok && response.type === 'basic') {
        const copy = response.clone();
        void caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
      }
      return response;
    });
  }));
});
