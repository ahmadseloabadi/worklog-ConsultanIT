const CACHE_VERSION = "daily-worklog-v1";
const APP_SHELL = ["/", "index.html", "manifest.webmanifest", "icon-192.svg", "icon-512.svg", "favicon.svg"];

function isBypassedRequest(request, url) {
  if (request.method !== "GET" || url.origin !== self.location.origin) return true;

  return /(^|\/)(api|auth)(\/|$)/i.test(url.pathname);
}

function shellUrl(path) {
  return new URL(path.replace(/^\//, ""), self.registration.scope).href;
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION).then((cache) => cache.addAll(APP_SHELL.map(shellUrl)))
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) =>
        Promise.all(
          cacheNames
            .filter((cacheName) => cacheName !== CACHE_VERSION)
            .map((cacheName) => caches.delete(cacheName))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (isBypassedRequest(request, url)) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(() => caches.match(shellUrl("index.html")))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cachedResponse) => {
      if (cachedResponse) return cachedResponse;

      return fetch(request).then((response) => {
        if (!response.ok) return response;

        const responseToCache = response.clone();
        caches.open(CACHE_VERSION).then((cache) => cache.put(request, responseToCache));
        return response;
      });
    })
  );
});
