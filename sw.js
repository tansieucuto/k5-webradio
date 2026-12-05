// Offline cache. Bump VERSION after changing any file so phones pick up the update.
const VERSION = 'k5wr-v2';
const FILES = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png',
  'js/app.js', 'js/i18n.js', 'js/i18n-en.js', 'js/modes/ft8info.js', 'js/vendor/fast-dxcc.mjs', 'js/audio/engine.js', 'js/audio/worklets.js', 'js/dsp/dsp.js',
  'js/ui/waterfall.js', 'js/ui/views.js', 'js/ui/tx.js',
  'js/modes/registry.js', 'js/modes/base.js', 'js/modes/cw.js', 'js/modes/rtty.js', 'js/modes/psk.js', 'js/modes/afsk.js',
  'js/modes/navtex.js', 'js/modes/sstv.js', 'js/modes/wefax.js', 'js/modes/misc.js', 'js/modes/pocsag.js',
  'js/workers/ft8-worker.js', 'js/vendor/ft8ts.mjs'
];
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// Network first (so a new upload shows at once), cache when offline.
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(fetch(req).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
    return res;
  }).catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match('index.html'))));
});
