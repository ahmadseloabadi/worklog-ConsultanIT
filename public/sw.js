const CACHE_VERSION = "daily-worklog-v1";
const CACHE_PREFIX = "daily-worklog-";
const APP_SHELL = ["/", "index.html", "manifest.webmanifest", "icon-192.svg", "icon-512.svg", "favicon.svg"];
const STATIC_DESTINATIONS = new Set([
  "audio",
  "font",
  "image",
  "manifest",
  "script",
  "style",
  "video",
  "worker",
]);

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
            .filter((cacheName) => cacheName.startsWith(CACHE_PREFIX))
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

  if (!STATIC_DESTINATIONS.has(request.destination)) return;

  event.respondWith(
    caches.open(CACHE_VERSION).then((cache) =>
      cache.match(request).then(async (cachedResponse) => {
        if (cachedResponse) return cachedResponse;

        const response = await fetch(request);
        if (!response.ok) return response;

        try {
          await cache.put(request, response.clone());
        } catch {
          // A cache write failure must not turn a successful asset request into a failure.
        }

        return response;
      })
    )
  );
});
