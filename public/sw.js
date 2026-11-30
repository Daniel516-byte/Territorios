// ─── Cache Names ─────────────────────────────────────────────────────────────
// Bump CACHE_VERSION whenever you deploy a new build so old caches are wiped.
const CACHE_VERSION = 'v3';
const STATIC_CACHE  = `la-mesa-static-${CACHE_VERSION}`;   // JS/CSS/fonts/images
const DATA_CACHE    = `la-mesa-data-${CACHE_VERSION}`;     // Map data (network-first)
const RUNTIME_CACHE = `la-mesa-runtime-${CACHE_VERSION}`; // External tile/API calls

// ─── Critical map-data files (always try network first) ──────────────────────
// These must NEVER be served stale: territories, sub-territories, roads, config.
const MAP_DATA_PATHS = new Set([
  '/territorio.kml',
  '/subterritorios_simplified.geojson',
  '/subterritorios.geojson',
  '/roads_clipped.geojson',
  '/territorios_config.json',
]);

// ─── Static app shell (cache-first after first load) ─────────────────────────
const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/favicon.svg',
  '/icons.svg',
  '/maplibre-gl-worker.mjs',
  '/maplibre-gl-shared.mjs',
];

// ─── External hosts whose responses we cache at runtime ──────────────────────
const CACHEABLE_HOSTS = new Set([
  'nominatim.openstreetmap.org',
  'router.project-osrm.org',
  'mt1.google.com',
  'fonts.openmaptiles.org',
  'basemaps.cartocdn.com',
]);

// ─────────────────────────────────────────────────────────────────────────────
// INSTALL – pre-cache static shell; fetch map-data into DATA_CACHE immediately
// so it is available even on the very first offline visit.
// ─────────────────────────────────────────────────────────────────────────────
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    // 1. Pre-cache static app shell
    const staticCache = await caches.open(STATIC_CACHE);
    await Promise.allSettled(
      PRECACHE_URLS.map((url) => staticCache.add(new Request(url, { cache: 'reload' })))
    );

    // 2. Warm the data cache with a fresh network fetch for every map-data file.
    //    allSettled so a single 404 never blocks activation.
    const dataCache = await caches.open(DATA_CACHE);
    await Promise.allSettled(
      [...MAP_DATA_PATHS].map(async (path) => {
        try {
          const res = await fetch(path, { cache: 'no-store' });
          if (res.ok) await dataCache.put(path, res);
        } catch { /* offline at install time – will warm on next fetch */ }
      })
    );

    await self.skipWaiting();
  })());
});

// ─────────────────────────────────────────────────────────────────────────────
// ACTIVATE – delete every cache that isn't part of this version
// ─────────────────────────────────────────────────────────────────────────────
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keep = new Set([STATIC_CACHE, DATA_CACHE, RUNTIME_CACHE]);
    const keys = await caches.keys();
    await Promise.all(keys.map((key) => (keep.has(key) ? Promise.resolve() : caches.delete(key))));
    await self.clients.claim();
  })());
});

// ─────────────────────────────────────────────────────────────────────────────
// FETCH – routing table
// ─────────────────────────────────────────────────────────────────────────────
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Navigation requests → network-first, fallback to cached index.html (SPA)
  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request, STATIC_CACHE, '/index.html'));
    return;
  }

  // ── Critical map-data files → always network-first ──────────────────────
  // On success the fresh copy is saved to DATA_CACHE.
  // On failure (offline) the last-known copy is returned as fallback.
  if (url.origin === self.location.origin && MAP_DATA_PATHS.has(url.pathname)) {
    event.respondWith(networkFirst(request, DATA_CACHE));
    return;
  }

  // ── Static app bundle (JS / CSS / fonts / images) → cache-first ─────────
  if (url.origin === self.location.origin && isStaticAsset(url.pathname)) {
    event.respondWith(cacheFirst(request, STATIC_CACHE));
    return;
  }

  // ── Known external cacheable hosts → network-first ───────────────────────
  if (CACHEABLE_HOSTS.has(url.host)) {
    event.respondWith(networkFirst(request, RUNTIME_CACHE));
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// STRATEGIES
// ─────────────────────────────────────────────────────────────────────────────

/** Cache-First: serve from cache immediately; fall back to network and store. */
async function cacheFirst(request, cacheName) {
  const cache  = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;

  try {
    const response = await fetch(request);
    if (response && (response.ok || response.type === 'opaque')) {
      cache.put(request, response.clone());
    }
    return response;
  } catch (error) {
    throw error;
  }
}

/**
 * Network-First: always try the network first (no-cache so we bypass HTTP cache too).
 * On network failure, serve from SW cache. Optionally fall back to a specific URL.
 */
async function networkFirst(request, cacheName, fallbackUrl = null) {
  const cache = await caches.open(cacheName);
  try {
    // Force a real network round-trip by bypassing the HTTP cache
    const networkRequest = new Request(request, {
      cache: 'no-store',
      headers: request.headers,
    });
    const response = await fetch(networkRequest);
    if (response && (response.ok || response.type === 'opaque')) {
      // Store the fresh copy so it is available offline next time
      cache.put(request, response.clone());
    }
    return response;
  } catch (error) {
    // Network failed → serve stale copy if available
    const cached = await cache.match(request)
      || (fallbackUrl ? await cache.match(fallbackUrl) : undefined);
    if (cached) return cached;
    throw error;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────────────────────

/** Returns true for assets that are content-hashed and safe to serve from cache forever. */
function isStaticAsset(pathname) {
  return (
    pathname.startsWith('/assets/') || // Vite-hashed chunks – never stale
    pathname.endsWith('.js')   ||
    pathname.endsWith('.css')  ||
    pathname.endsWith('.mjs')  ||
    pathname.endsWith('.svg')  ||
    pathname.endsWith('.png')  ||
    pathname.endsWith('.jpg')  ||
    pathname.endsWith('.jpeg') ||
    pathname.endsWith('.webp') ||
    pathname.endsWith('.ico')  ||
    pathname.endsWith('.woff2')||
    pathname.endsWith('.woff')
  );
  // NOTE: .json and .geojson and .kml are intentionally excluded here
  //       so they fall through to the MAP_DATA_PATHS network-first rule above.
}

