const prefix = 'weibo-comment-links:' + self.registration.scope + ':';
const cacheName = prefix + '2.1.1-layout3';
const shell = [
  './index.html', './style.css', './manifest.json',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch.png',
  './js/app.js', './js/tasks.js', './js/task-selection.js', './js/notices.js', './js/task-store.js', './js/ui.js', './js/pwa.js', './js/categories.js', './js/compose.js',
  './js/links.js', './js/storage.js', './js/templates.js'
].map(path => new URL(path, self.registration.scope).href);
const index = shell[0];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(
    shell.map(url => new Request(url, { cache: 'reload' }))
  )));
});

self.addEventListener('message', event => {
  if (event.data === 'APPLY_UPDATE') event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(prefix) && name !== cacheName) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  const url = new URL(request.url);
  const scope = new URL(self.registration.scope);
  const rootNavigation = request.mode === 'navigate' &&
    (url.pathname === scope.pathname || url.pathname === new URL(index).pathname);
  if (!rootNavigation && !shell.includes(request.url)) return;
  // Serve one coherent release until its replacement is fully cached and activated.
  event.respondWith(caches.open(cacheName).then(async cache =>
    (await cache.match(rootNavigation ? index : request)) ?? fetch(request)
  ));
});
