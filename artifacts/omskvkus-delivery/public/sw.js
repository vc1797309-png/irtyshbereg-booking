const CACHE_NAME = 'omskvkus-static-v1';
const STATIC_FILE = /\.(?:js|css|svg|png|webp|woff2?|ttf|ico|webmanifest)$/i;

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.add(new URL('./', self.registration.scope)))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(key => key.startsWith('omskvkus-') && key !== CACHE_NAME).map(key => caches.delete(key))),
    ).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || /\/api(?:\/|$)/.test(url.pathname)) return;
  if (request.mode === 'navigate' && url.pathname.startsWith(new URL(self.registration.scope).pathname)) {
    event.respondWith(
      fetch(request).catch(async () => {
        const root = new URL('./', self.registration.scope);
        return (await caches.match(root)) || Response.error();
      }),
    );
    return;
  }
  if (!STATIC_FILE.test(url.pathname)) return;

  event.respondWith(
    caches.open(CACHE_NAME).then(async cache => {
      const cached = await cache.match(request);
      const update = fetch(request).then(response => {
        if (response.ok && response.type === 'basic') cache.put(request, response.clone());
        return response;
      });
      return cached || update;
    }),
  );
});
