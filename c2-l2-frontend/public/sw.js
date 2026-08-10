// Minimal service worker — makes the app installable (Lesson 2.2, Segment 5).
// Network-first: always fresh for a demo. Swap for a cache-first strategy
// (e.g. Workbox) when you want real offline support.
const CACHE = 'ai-native-app-v1';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  event.respondWith(
    fetch(event.request).catch(() =>
      caches.open(CACHE).then((cache) => cache.match(event.request))
    )
  );
});
