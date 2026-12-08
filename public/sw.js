const CACHE = 'x-archive-viewer-v2'
self.addEventListener('install', event => event.waitUntil(Promise.all([
  caches.open(CACHE).then(cache => cache.addAll([self.registration.scope])),
  self.skipWaiting()
])))
self.addEventListener('activate', event => event.waitUntil(Promise.all([
  caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('x-archive-viewer-') && key !== CACHE).map(key => caches.delete(key)))),
  self.clients.claim()
])))
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return
  if (new URL(event.request.url).pathname.endsWith('/manifest.webmanifest')) {
    event.respondWith(fetch(event.request, { cache: 'no-store' }).catch(() => caches.match(event.request)))
    return
  }
  event.respondWith(caches.match(event.request).then(cached => cached || fetch(event.request).then(response => {
    const copy = response.clone()
    if (new URL(event.request.url).origin === location.origin) caches.open(CACHE).then(cache => cache.put(event.request, copy))
    return response
  })))
})
