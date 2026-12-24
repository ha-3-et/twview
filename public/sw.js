const CACHE = 'x-archive-viewer-v4'
const HASHED_ASSET_RE = /-[A-Za-z0-9_-]{8,}\.(?:js|css|woff2?|ttf|png|jpe?g|webp|svg|ico)$/

async function networkFirst(request, { cacheMode = 'no-cache', fallbackScope = false } = {}) {
  try {
    const response = await fetch(request, { cache: cacheMode })
    if (response.ok && response.type === 'basic') {
      const copy = response.clone()
      caches.open(CACHE).then(cache => cache.put(request, copy)).catch(() => undefined)
    }
    return response
  } catch (error) {
    const cached = await caches.match(request)
    if (cached) return cached
    if (fallbackScope) {
      const scopeCached = await caches.match(self.registration.scope)
      if (scopeCached) return scopeCached
    }
    throw error
  }
}

async function cacheFirst(request) {
  const cached = await caches.match(request)
  if (cached) return cached
  const response = await fetch(request)
  if (response.ok && response.type === 'basic') {
    const copy = response.clone()
    caches.open(CACHE).then(cache => cache.put(request, copy)).catch(() => undefined)
  }
  return response
}

self.addEventListener('install', event => event.waitUntil(Promise.all([
  caches.open(CACHE).then(cache => cache.add(new Request(self.registration.scope, { cache: 'no-cache' }))),
  self.skipWaiting()
])))

self.addEventListener('activate', event => event.waitUntil(Promise.all([
  caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('x-archive-viewer-') && key !== CACHE).map(key => caches.delete(key)))),
  self.clients.claim()
])))

self.addEventListener('fetch', event => {
  const { request } = event
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  if (url.origin !== location.origin) return

  if (request.mode === 'navigate' || url.pathname.endsWith('.html') || url.pathname.endsWith('/manifest.webmanifest')) {
    event.respondWith(networkFirst(request, { cacheMode: 'no-store', fallbackScope: request.mode === 'navigate' }))
    return
  }

  if (HASHED_ASSET_RE.test(url.pathname)) {
    event.respondWith(cacheFirst(request))
    return
  }

  event.respondWith(networkFirst(request, { cacheMode: 'no-cache' }))
})
