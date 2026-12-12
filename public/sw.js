const APP_VERSION = new URL(self.location.href).searchParams.get('v') || 'dev';
const CACHE_NAME = `crosswalk-shell-${APP_VERSION}`;
const APP_URL = new URL('./', self.location.href).href;
const APP_SHELL = [
  APP_URL,
  new URL('manifest.webmanifest', APP_URL).href,
  new URL('favicon.svg', APP_URL).href,
  new URL('icons/crosswalk-192.png', APP_URL).href,
  new URL('icons/crosswalk-512.png', APP_URL).href,
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const entry = await fetch(APP_URL, {cache: 'no-cache'});
      if (!entry.ok) throw new Error(`App shell request failed: ${entry.status}`);

      const html = await entry.clone().text();
      const assets = Array.from(
        html.matchAll(/(?:src|href)=["']([^"']+\.(?:js|css)(?:\?[^"']*)?)["']/g),
        (match) => new URL(match[1], APP_URL).href
      );
      await cache.put(APP_URL, entry);
      await cache.addAll([...APP_SHELL.slice(1), ...assets]);
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) =>
                key.startsWith('crosswalk-shell-') && key !== CACHE_NAME
            )
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const {request} = event;
  const requestUrl = new URL(request.url);
  if (request.method !== 'GET' || requestUrl.origin !== self.location.origin) {
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(async () => {
        return (await caches.match(APP_URL)) || Response.error();
      })
    );
    return;
  }

  if (!['script', 'style', 'image', 'font', 'worker'].includes(request.destination)) {
    return;
  }

  event.respondWith(
    caches.match(request).then(async (cached) => {
      if (cached) return cached;

      const response = await fetch(request);
      if (response.ok && response.type === 'basic') {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(request, response.clone());
      }
      return response;
    })
  );
});
