// Keeps the app and the last forecasts on the phone so it opens with no signal.
// For every release, raise this number and VERSION in app.js together (test.js checks they match).
var APP = 'app-v25';
var FILES = ['./', 'index.html', 'style.css', 'hills.js', 'map.js', 'calc.js', 'avalanche.js', 'avmap.js', 'gates.js', 'app.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', function (e) { e.waitUntil(caches.open(APP).then(function (c) { return c.addAll(FILES.map(function (f) { return new Request(f, { cache: 'reload' }); })); }).then(function () { return self.skipWaiting(); })); });
self.addEventListener('activate', function (e) { e.waitUntil(caches.keys().then(function (k) { return Promise.all(k.filter(function (n) { return n !== APP; }).map(function (n) { return caches.delete(n); })); }).then(function () { return self.clients.claim(); })); });
self.addEventListener('fetch', function (e) {
  var u = new URL(e.request.url); if (e.request.method !== 'GET') return;
  if (u.origin === location.origin && u.search) return; // the update check: always straight from the web
  if (u.origin === location.origin) { // newest version when online, saved copy when not
    e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(function (r) { if (r.ok) { var k = r.clone(); e.waitUntil(caches.open(APP).then(function (c) { return c.put(e.request, k); })); } return r; })
      .catch(function () { return caches.match(e.request, { ignoreSearch: true }); }));
  }
});
