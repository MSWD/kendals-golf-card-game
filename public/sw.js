/* Service worker — caches the app shell for full offline use.
 *
 * IMPORTANT: bump VERSION on every published Release. It does two things:
 *   1. Changes this file's bytes, so the browser detects an updated service
 *      worker and re-installs it (otherwise a byte-identical sw.js is never
 *      reinstalled and the old shell can be served indefinitely).
 *   2. Names a fresh cache bucket, so `activate` evicts the previous version's
 *      cache instead of serving a stale bundle forever.
 * Keep this in step with the Git release tag (e.g. v1.2.0 -> "1.2.0"); it can
 * also be injected by the deploy workflow if you'd rather not touch it by hand.
 */
var VERSION = "1.3.0";
var CACHE = "kendals-golf-v" + VERSION;
var ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./manifest.json",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png"
];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      return cache.addAll(ASSETS);
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        if (k !== CACHE) return caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

// Report the running version to the page (single source of truth for the footer).
self.addEventListener("message", function (event) {
  if (event.data && event.data.type === "getVersion" && event.ports && event.ports[0]) {
    event.ports[0].postMessage({ version: VERSION });
  }
});

// Cache-first for app-shell assets, with a network fallback that also
// refreshes the cache (stale-while-revalidate-ish) for same-origin GETs.
self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.match(req).then(function (cached) {
      var network = fetch(req).then(function (res) {
        if (res && res.status === 200 && res.type === "basic") {
          var copy = res.clone();
          caches.open(CACHE).then(function (cache) { cache.put(req, copy); });
        }
        return res;
      }).catch(function () {
        // Offline: for navigations, fall back to the app shell.
        if (req.mode === "navigate") return caches.match("./index.html");
        return cached;
      });
      return cached || network;
    })
  );
});
