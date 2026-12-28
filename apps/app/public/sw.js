const CACHE_NAME = 'pw-cache-v3';
const PRECACHE_URLS = ['/'];

// ---------------------------------------------------------------------------
// Install — pre-cache shell and skip waiting so the new SW activates right away
// ---------------------------------------------------------------------------
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS))
  );
  self.skipWaiting();
});

// ---------------------------------------------------------------------------
// Activate — delete any caches from previous SW versions, then claim clients
// ---------------------------------------------------------------------------
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function isImage(url) {
  return (
    /\.(png|jpe?g|webp)(\?.*)?$/.test(url) ||
    url.includes('/media/')
  );
}

// Only our own static files are cacheable. The API lives on another origin and
// its responses belong to whoever is signed in, so they must never be stored.
function isCacheable(request) {
  const url = new URL(request.url);
  return (
    url.origin === self.location.origin &&
    !url.pathname.startsWith('/api/') &&
    !request.headers.has('Authorization')
  );
}

// Cache-first: serve from cache; fetch and update cache only on miss
async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) {
    const cache = await caches.open(CACHE_NAME);
    cache.put(request, response.clone());
  }
  return response;
}

// Pages: always the newest when online (so a release shows at once); without
// signal, the saved app shell opens any address.
async function pageNetworkFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request);
    if (response.ok) await cache.put('/', response.clone());
    return response;
  } catch (error) {
    const shell = await cache.match('/');
    if (shell) return shell;
    throw error;
  }
}

// Stale-while-revalidate: return cache immediately, fetch in background
async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);

  const fetchPromise = fetch(request).then((response) => {
    if (response.ok) cache.put(request, response.clone());
    return response;
  });

  return cached || fetchPromise;
}

// ---------------------------------------------------------------------------
// Fetch — route to the right strategy
// ---------------------------------------------------------------------------
self.addEventListener('fetch', (event) => {
  const { request } = event;

  // Only handle GET requests
  if (request.method !== 'GET' || !isCacheable(request)) return;

  if (request.mode === 'navigate') {
    event.respondWith(pageNetworkFirst(request));
  } else if (isImage(request.url)) {
    event.respondWith(cacheFirst(request));
  } else {
    event.respondWith(staleWhileRevalidate(request));
  }
});
