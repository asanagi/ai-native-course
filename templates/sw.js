// Reference Service Worker (app/public/sw.js)
// Implements Cache-First Offline PWA Strategy with Versioned Cache Invalidation

const CACHE_NAME = 'app-v1'; // Bump this to 'app-v2' on releases to trigger cache invalidation
const ASSETS_TO_CACHE = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/favicon.svg'
];

// 1. INSTALL EVENT: Pre-caches core shell assets for instant 0ms offline boots
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(ASSETS_TO_CACHE);
    })
  );
  // Activate immediately without waiting for existing tabs to close
  self.skipWaiting();
});

// 2. ACTIVATE EVENT: Deletes obsolete caches from previous versions
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      );
    })
  );
  // Take control of all open browser tabs immediately
  self.clients.claim();
});

// 3. FETCH EVENT: Cache-First strategy for same-origin static assets
self.addEventListener('fetch', (event) => {
  // Only intercept GET requests; allow POST/RPC requests to pass through untouched
  if (event.request.method !== 'GET') return;

  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      // 0ms Cache Hit: Serve instantly from local disk cache
      if (cachedResponse) {
        return cachedResponse;
      }

      // Cache Miss: Fetch from network and dynamically cache same-origin 200 responses
      return fetch(event.request).then((networkResponse) => {
        if (
          networkResponse &&
          networkResponse.status === 200 &&
          event.request.url.startsWith(self.location.origin)
        ) {
          const responseToCache = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, responseToCache);
          });
        }
        return networkResponse;
      });
    })
  );
});
