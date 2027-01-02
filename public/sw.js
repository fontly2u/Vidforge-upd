/* VidForge Production Service Worker — Stage 4 PWA */
'use strict';

const CACHE_VERSION = 'v5';
const SHELL_CACHE = `vidforge-shell-${CACHE_VERSION}`;
const ASSET_CACHE = `vidforge-assets-${CACHE_VERSION}`;
const FONT_CACHE = `vidforge-fonts-${CACHE_VERSION}`;
const ACTIVE_CACHES = new Set([SHELL_CACHE, ASSET_CACHE, FONT_CACHE]);

const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/offline.html',
  '/manifest.webmanifest',
  '/icon.svg',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png',
  '/apple-touch-icon.png',
];

const NEVER_CACHE_PREFIXES = [
  '/api/',
  '/api/transcript',
  '/api/youtube-metadata',
  '/api/youtube-transcript',
  '/api/generate-title-description',
  '/api/summarize-transcript',
  '/api/generate-tags',
  '/api/admin/',
  '/api/admin/ai-status',
  '/api/admin/growth-ai',
  '/api/admin/integrations',
  '/api/admin/diagnostics',
];

function isAdminPath(pathname) {
  return pathname === '/admin' || pathname.startsWith('/admin/');
}

const FONT_ORIGINS = new Set([
  'https://fonts.googleapis.com',
  'https://fonts.gstatic.com',
]);

function isApiRequest(url) {
  return NEVER_CACHE_PREFIXES.some((prefix) => url.pathname === prefix.replace(/\/$/, '') || url.pathname.startsWith(prefix));
}

function isImmutableAsset(pathname) {
  return pathname.startsWith('/assets/') && /\.(?:js|mjs|css|woff2?|ttf|otf|png|jpg|jpeg|webp|svg)$/i.test(pathname);
}

function isStaticAsset(pathname) {
  return /\.(?:js|mjs|css|png|jpg|jpeg|webp|svg|ico|woff2?|webmanifest|json)$/i.test(pathname) || pathname === '/offline.html';
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then(async (cache) => {
      // Cache each essential file independently so a single transient issue cannot fail installation
      await Promise.allSettled(
        PRECACHE_URLS.map(async (url) => {
          const response = await fetch(url, { cache: 'reload' });
          if (response && response.ok) {
            await cache.put(url, response);
          }
        })
      );
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) =>
        Promise.all(
          cacheNames
            .filter((name) => name.startsWith('vidforge-') && !ACTIVE_CACHES.has(name))
            .map((name) => caches.delete(name))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (!event.data || typeof event.data !== 'object') return;
  if (event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }
  if (event.data.type === 'GET_VERSION' && event.ports && event.ports[0]) {
    event.ports[0].postMessage({ version: CACHE_VERSION });
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;

  // Never intercept non-GET requests (POST AI endpoints, etc.)
  if (request.method !== 'GET') return;

  // Never cache requests carrying authorization headers
  if (request.headers.has('authorization')) return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  const isSameOrigin = url.origin === self.location.origin;

  // Strictly network-only for all API routes (never read or write cache)
  if (isSameOrigin && isApiRequest(url)) {
    event.respondWith(
      fetch(request).catch(
        () =>
          new Response(
            JSON.stringify({
              error: {
                code: 'OFFLINE',
                message:
                  'You are currently offline. This feature requires an internet connection.',
              },
            }),
            {
              status: 503,
              headers: {
                'Content-Type': 'application/json; charset=utf-8',
                'Cache-Control': 'no-store',
                'X-Content-Type-Options': 'nosniff',
              },
            }
          )
      )
    );
    return;
  }

  // Never interfere with service worker script fetches themselves
  if (isSameOrigin && url.pathname === '/sw.js') {
    return;
  }

  // Google Fonts: Cache-First in dedicated font cache
  if (FONT_ORIGINS.has(url.origin)) {
    event.respondWith(
      caches.open(FONT_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        try {
          const response = await fetch(request);
          if (response && (response.status === 200 || response.type === 'opaque')) {
            await cache.put(request, response.clone());
          }
          return response;
        } catch {
          return cached || Response.error();
        }
      })
    );
    return;
  }

  // Ignore all other third-party origins (e.g. YouTube thumbnail CDN, AI APIs)
  if (!isSameOrigin) return;

  // Never cache /admin pages or navigation responses
  if (isSameOrigin && isAdminPath(url.pathname)) {
    return;
  }

  // Navigation requests: Network-First with cached app shell / route fallback
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const shellCache = await caches.open(SHELL_CACHE);
        try {
          const networkResponse = await fetch(request);
          if (networkResponse && networkResponse.ok) {
            // Cache visited public HTML routes safely for offline re-entry
            await shellCache.put(url.pathname, networkResponse.clone());
            if (url.pathname === '/' || url.pathname === '/index.html') {
              await shellCache.put('/', networkResponse.clone());
            }
          }
          return networkResponse;
        } catch {
          return (
            (await shellCache.match(url.pathname)) ||
            (await shellCache.match('/')) ||
            (await shellCache.match('/index.html')) ||
            (await shellCache.match('/offline.html')) ||
            new Response('Offline — please reconnect to load VidForge.', {
              status: 503,
              headers: { 'Content-Type': 'text/plain; charset=utf-8' },
            })
          );
        }
      })()
    );
    return;
  }

  // Immutable hashed Vite bundles under /assets/* -> Cache-First
  if (isImmutableAsset(url.pathname)) {
    event.respondWith(
      caches.open(ASSET_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response && response.ok) {
          await cache.put(request, response.clone());
        }
        return response;
      })
    );
    return;
  }

  // Web app manifest: Network-First so orientation/install updates reach Android promptly
  if (url.pathname === '/manifest.webmanifest') {
    event.respondWith(
      caches.open(SHELL_CACHE).then(async (cache) => {
        try {
          const response = await fetch(request, { cache: 'no-cache' });
          if (response && response.ok) {
            await cache.put(request, response.clone());
          }
          return response;
        } catch {
          return (await cache.match(request)) || (await caches.match(request)) || Response.error();
        }
      })
    );
    return;
  }

  // Unhashed same-origin static assets (icons, etc.) -> Stale-While-Revalidate
  if (isStaticAsset(url.pathname)) {
    event.respondWith(
      caches.open(ASSET_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        const networkFetch = fetch(request)
          .then(async (response) => {
            if (response && response.ok) {
              await cache.put(request, response.clone());
            }
            return response;
          })
          .catch(() => null);
        return cached || (await networkFetch) || (await caches.match(request)) || Response.error();
      })
    );
  }
});
