/* Service worker: makes the site work offline after the first visit.
   The app files above are saved on the first visit. Question files are saved the first time they are opened
   (or all at once from Settings > "অফলাইনের জন্য সব প্রশ্ন নামান").
   When you change any app file, change VERSION below so phones pick up the new version.
   - pages and question files: network first, cached copy when offline
   - fonts, styles, scripts, images: cached copy first, refreshed in the background
   - the Cloudflare API is never cached here (the app keeps its own small copy) */
const VERSION = "mpb-1.2.0";
const SHELL = [
  "./",
  "index.html",
  "css/style.css",
  "manifest.webmanifest",
  "assets/logo.svg",
  "assets/favicon.svg",
  "assets/developer.svg",
  "assets/icons/icon-192.png",
  "data/manifest.json",
  "data/notes.json",
  "js/ads.js",
  "js/app.js",
  "js/auth.js",
  "js/bg.js",
  "js/config.js",
  "js/data.js",
  "js/ent.js",
  "js/errors.js",
  "js/flags.js",
  "js/gate.js",
  "js/importer.js",
  "js/merge.js",
  "js/qcard.js",
  "js/store.js",
  "js/sync.js",
  "js/texts.js",
  "js/util.js",
  "js/views/admin-premium.js",
  "js/views/admin-tabs.js",
  "js/views/admin.js",
  "js/views/exam.js",
  "js/views/home.js",
  "js/views/me.js",
  "js/views/premium.js",
  "js/views/review.js",
  "js/views/study.js",
  "fonts/anek-bangla-bengali-400-normal.woff2",
  "fonts/anek-bangla-bengali-500-normal.woff2",
  "fonts/anek-bangla-bengali-600-normal.woff2",
  "fonts/anek-bangla-bengali-700-normal.woff2",
  "fonts/anek-bangla-bengali-800-normal.woff2",
  "fonts/anek-bangla-latin-400-normal.woff2",
  "fonts/anek-bangla-latin-500-normal.woff2",
  "fonts/anek-bangla-latin-600-normal.woff2",
  "fonts/anek-bangla-latin-700-normal.woff2",
  "fonts/anek-bangla-latin-800-normal.woff2",
  "fonts/fonts.css",
  "fonts/noto-serif-bengali-bengali-400-normal.woff2",
  "fonts/noto-serif-bengali-bengali-600-normal.woff2",
  "fonts/noto-serif-bengali-bengali-700-normal.woff2",
  "fonts/noto-serif-bengali-latin-400-normal.woff2",
  "fonts/noto-serif-bengali-latin-600-normal.woff2",
  "fonts/noto-serif-bengali-latin-700-normal.woff2",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return; // API and any other site: leave alone
  const isData = url.pathname.includes("/data/");
  if (req.mode === "navigate" || isData) {
    e.respondWith(fetch(req).then((res) => { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); return res; }).catch(() => caches.match(req).then((r) => r || caches.match("index.html"))));
    return;
  }
  e.respondWith(caches.match(req).then((cached) => {
    const net = fetch(req).then((res) => { if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); } return res; }).catch(() => cached);
    return cached || net;
  }));
});
