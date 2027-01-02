const CACHE_NAME = 'nashty-pos-v24-cashier-controls';
const ASSETS = [
  './',
  './index.html',
  './css/components.css',
  './js/utils.js',
  './js/state.js',
  './js/sync-manager.js',
  './js/printer.js',
  './js/auth.js',
  './js/app.js',
  './js/products.js',
  './js/cart.js',
  './js/modal.js',
  './js/orders.js',
  './js/history.js',
  '../shared/real-printer.js',
  '../shared/receipt-format.js',
  '../shared/payment-methods.js',
  './manifest.json',
  '../api-client-v2.js'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(ASSETS);
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.filter(k => k.startsWith('nashty-pos-') && k !== CACHE_NAME).map(k => caches.delete(k))
      );
    })
  );
  self.clients.claim();
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const requestUrl = new URL(e.request.url);
  if (requestUrl.origin !== self.location.origin || requestUrl.pathname.includes('/api/')) {
    // Never cache Supabase, authenticated, cross-origin, or mutable API responses.
    return;
  } else {
    // Static assets: Network first, fallback to cache for development
    e.respondWith(
      fetch(e.request)
        .then((res) => {
          const clone = res.clone();
          caches.open(CACHE_NAME).then(cache => {
            cache.put(e.request, clone);
          });
          return res;
        })
        .catch(() => caches.match(e.request, { ignoreSearch: true }))
    );
  }
});
