// tagit lite service worker: keeps this page's own files so it opens offline and can be installed.
// Network first, so an update shows as soon as there is a connection. Photos, species lists and requests to
// other sites are never touched: only the files below, and page loads, which fall back to index.html offline.
const SHELL = "tagit-lite-shell-v1";
const FILES = ["./", "index.html", "app.js", "styles.css", "manifest.webmanifest", "vendor/fraunces-700.woff2",
  "icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png"];
const scope = self.registration.scope, page = new URL("index.html", scope).href;
const shell = new Set(FILES.map(f => new URL(f, scope).href));

self.addEventListener("install", e => e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES.map(f => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys()
  .then(keys => Promise.all(keys.filter(k => k.startsWith("tagit-lite-shell") && k !== SHELL).map(k => caches.delete(k))))
  .then(() => self.clients.claim())));

self.addEventListener("fetch", e => {
  const url = new URL(e.request.url), at = url.origin + url.pathname, navigate = e.request.mode === "navigate";
  if (e.request.method !== "GET" || url.origin !== location.origin || !(shell.has(at) || navigate)) return;
  const key = navigate || at === scope ? page : at;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok && shell.has(at)) { const copy = r.clone(); e.waitUntil(caches.open(SHELL).then(c => c.put(key, copy))); }
    return r;
  }).catch(async () => (await caches.match(key)) || (navigate && await caches.match(page)) || Response.error()));
});
