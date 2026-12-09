/* =========================================================
   WYQ 专属博客 — Minimal Service Worker
   - 静态资源 stale-while-revalidate
   - 跨源资源 (giscus/prism cdn) 直接通过网络
   ========================================================= */
'use strict';

var VERSION = 'wyq-v29-home-nav-glass';
var CORE = [
  './',
  './index.html',
  './assets/images/home-tide.webp',
  './assets/css/home-glass.css?v=2',
  './assets/js/home-glass.js?v=2',
  './assets/vendor/liquidglass/liquidglass-1.0.3.js',
  './assets/icons/apple-touch-icon.png',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/icon-maskable-512.png',
  './assets/css/style.css?v=27',
  './assets/css/liquid-glass.css?v=2',
  './assets/css/liquid-optics.css?v=7',
  './assets/css/edition.css?v=7',
  './assets/js/edition.js?v=6',
  './assets/js/liquid-optics.js?v=5',
  './assets/css/mario.css?v=1',
  './assets/css/prism-wyq.css',
  './assets/js/main.js?v=19',
  './assets/js/enhancements.js?v=5',
  './assets/js/posts-data.js?v=4',
  './assets/js/extras.js?v=7',
  './assets/js/search.js?v=8',
  './assets/js/copy-btn.js?v=2',
  './assets/js/view-transitions.js?v=2',
  './assets/js/birthday.js?v=1',
  './404.html',
  './archive.html',
  './tags.html',
  './search.html',
  './lab.html',
  './dna.html',
  './others.html',
  './post-008.html',
  './assets/images/meiah-imax-screen-illustration-cover.webp',
  './gradient.html',
  './pomodoro.html',
  './md-card.html',
  './base64.html',
  './assets/css/base64.css?v=3',
  './assets/js/base64.js?v=2'
];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(VERSION).then(function (c) {
      // Best-effort: ignore failures so install never blocks
      return Promise.all(CORE.map(function (u) {
        return c.add(u).catch(function () { /* ignore */ });
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        if (k.indexOf('wyq-') === 0 && k !== VERSION) return caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;

  var url = new URL(req.url);
  // Don't intercept cross-origin (giscus, prismjs cdn etc.)
  if (url.origin !== self.location.origin) return;

  // Skip RSS / sitemap so freshness is preserved
  if (/\.(xml|txt)$/.test(url.pathname)) return;

  // Keep page navigations fresh so date-gated homepage features arrive on time.
  if (req.mode === 'navigate' || req.destination === 'document') {
    e.respondWith(
      caches.open(VERSION).then(function (cache) {
        return fetch(req).then(function (resp) {
          if (resp && resp.ok && resp.type === 'basic') {
            cache.put(req, resp.clone());
          }
          return resp;
        }).catch(function () {
          return cache.match(req, { ignoreSearch: true }).then(function (cached) {
            if (cached) return cached;
            if (/\/$/.test(url.pathname)) return cache.match('./index.html');
            return cache.match('./404.html');
          });
        });
      })
    );
    return;
  }

  // Static resources: stale-while-revalidate.
  e.respondWith(
    caches.open(VERSION).then(function (cache) {
      return cache.match(req).then(function (cached) {
        var net = fetch(req).then(function (resp) {
          if (resp && resp.ok && resp.type === 'basic') {
            cache.put(req, resp.clone());
          }
          return resp;
        }).catch(function () { return cached; });
        return cached || net;
      });
    })
  );
});
