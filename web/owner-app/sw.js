/* EyedBot Owner — SW con control de versiones (network-first shell). */
const CACHE_PREFIX = 'eyedbot-owner-';
let CACHE = `${CACHE_PREFIX}pending`;
let APP_BUILD = 0;

const SHELL = [
  '/owner-app/',
  '/owner-app/index.html',
  '/owner-app/styles.css',
  '/owner-app/app.js',
  '/owner-app/manifest.webmanifest',
  '/owner-app/version.json',
  '/owner-app/icons/icon-192.png',
  '/owner-app/icons/icon-512.png',
  '/owner-app/icons/eyedbot-mark.svg'
];

async function readRemoteVersion() {
  const response = await fetch('/owner-app/version.json', { cache: 'no-store' });
  if (!response.ok) throw new Error('version fetch failed');
  return response.json();
}

async function resolveCacheName() {
  try {
    const meta = await readRemoteVersion();
    APP_BUILD = Number(meta.build) || 0;
    CACHE = `${CACHE_PREFIX}b${APP_BUILD}`;
  } catch {
    CACHE = `${CACHE_PREFIX}offline`;
  }
  return CACHE;
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cacheName = await resolveCacheName();
    const cache = await caches.open(cacheName);
    await Promise.all(
      SHELL.map(async (url) => {
        try {
          const response = await fetch(url, { cache: 'no-store' });
          if (response.ok) await cache.put(url, response.clone());
        } catch {
          // ignore individual failures
        }
      })
    );
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const cacheName = await resolveCacheName();
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((key) => key.startsWith(CACHE_PREFIX) && key !== cacheName)
        .map((key) => caches.delete(key))
    );
    await self.clients.claim();
    const clients = await self.clients.matchAll({ type: 'window' });
    for (const client of clients) {
      client.postMessage({
        type: 'OWNER_APP_UPDATED',
        build: APP_BUILD,
        cache: cacheName
      });
    }
  })());
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
  if (data.type === 'GET_VERSION') {
    event.source?.postMessage({
      type: 'OWNER_APP_VERSION',
      build: APP_BUILD,
      cache: CACHE
    });
  }
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET') return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/auth/')) return;
  if (!url.pathname.startsWith('/owner-app/')) return;

  // version.json and APK always from network
  if (url.pathname.endsWith('/version.json') || url.pathname.endsWith('.apk')) {
    event.respondWith(fetch(event.request, { cache: 'no-store' }));
    return;
  }

  const isShell =
    url.pathname === '/owner-app/'
    || url.pathname === '/owner-app/index.html'
    || url.pathname.endsWith('.js')
    || url.pathname.endsWith('.css')
    || url.pathname.endsWith('.webmanifest');

  if (isShell) {
    // Network-first so web updates arrive in the APK/PWA shell.
    event.respondWith(
      fetch(event.request, { cache: 'no-store' })
        .then(async (response) => {
          if (response && response.ok) {
            const cache = await caches.open(CACHE);
            cache.put(event.request, response.clone());
          }
          return response;
        })
        .catch(() => caches.match(event.request))
    );
    return;
  }

  // Icons/static assets: cache-first with background refresh.
  event.respondWith(
    caches.match(event.request).then((cached) => {
      const network = fetch(event.request)
        .then(async (response) => {
          if (response && response.ok) {
            const cache = await caches.open(CACHE);
            cache.put(event.request, response.clone());
          }
          return response;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});
