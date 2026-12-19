/* Service worker: app shell cache-first, data.json network-first.
   Bump SHELL_VERSION when index.html/styles.css/app.js/calc.js change. */
'use strict';
var SHELL_VERSION = 'ram-checker-shell-v2';
var DATA_CACHE = 'ram-checker-data-v1';
var SHELL = [
  './',
  './index.html',
  './styles.css?v=2',
  './app.js',
  './calc.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(SHELL_VERSION)
      .then(function (cache) { return cache.addAll(SHELL); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        if (k !== SHELL_VERSION && k !== DATA_CACHE) return caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;

  // Market data: always try the network first so daily updates land,
  // fall back to the last good snapshot when offline.
  if (url.pathname.endsWith('/data.json') || url.pathname.endsWith('data.json')) {
    event.respondWith(
      fetch(event.request).then(function (res) {
        var copy = res.clone();
        caches.open(DATA_CACHE).then(function (cache) { cache.put(event.request, copy); });
        return res;
      }).catch(function () {
        return caches.match(event.request);
      })
    );
    return;
  }

  // Navigations: network first, cached shell when offline.
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request).catch(function () { return caches.match('./index.html'); })
    );
    return;
  }

  // App shell assets: cache first, refresh in the background.
  event.respondWith(
    caches.match(event.request).then(function (cached) {
      var network = fetch(event.request).then(function (res) {
        var copy = res.clone();
        caches.open(SHELL_VERSION).then(function (cache) { cache.put(event.request, copy); });
        return res;
      }).catch(function () { return cached; });
      return cached || network;
    })
  );
});
