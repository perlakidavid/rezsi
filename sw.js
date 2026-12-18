// Offline gyorsítótár az app-héjhoz. A GitHub API hívásokat NEM cache-eljük.
// Új verzió kiadásakor növeld a VERSION-t.
const VERSION = 'rezsi-v0.7.0';
const ASSETS = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/store.js', 'js/crypto.js', 'js/github.js', 'js/domain.js', 'js/sample.js', 'js/xlsx.js', 'js/importer.js', 'js/export.js', 'js/xlsxwriter.js',
  'icons/icon.svg', 'icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Hálózat először (hogy a frissítések azonnal megjelenjenek), offline esetén cache.
// cache: 'no-cache' → a böngésző HTTP-gyorsítótárát (GitHub Pages ~10 perc) is megkerüljük,
// a szerver ETag alapján 304-gyel válaszol, ha nincs változás.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    fetch(url.href, { cache: 'no-cache', credentials: 'same-origin' })
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('index.html'))),
  );
});
