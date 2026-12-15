// Simpan berkas aplikasi & model AI supaya bisa dipakai tanpa internet.
const VERSI = 'pas-foto-v1';
const INTI = ['./', 'index.html', 'app.js', 'ai.js', 'olah.js', 'manifest.webmanifest', 'ikon/ikon.svg', 'ikon/ikon-192.png',
  'vendor/mediapipe/vision_bundle.mjs', 'vendor/mediapipe/vision_wasm_internal.js', 'vendor/mediapipe/vision_wasm_internal.wasm',
  'vendor/mediapipe/selfie_segmenter.tflite', 'vendor/mediapipe/blaze_face_short_range.tflite'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSI).then(c => c.addAll(INTI)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => !n.startsWith(VERSI)).map(n => caches.delete(n)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const huruf = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (url.origin !== location.origin && !huruf) return;
  // berkas besar (model, wasm, pustaka): cache dulu
  if (huruf || /\/vendor\//.test(url.pathname)) {
    e.respondWith(caches.match(req).then(ada => ada || fetch(req).then(r => {
      if (r.ok || r.type === 'opaque') { const s = r.clone(); caches.open(VERSI + (huruf ? '-huruf' : '')).then(c => c.put(req, s)); }
      return r;
    })));
    return;
  }
  // halaman & skrip aplikasi: jaringan dulu, cadangan dari cache
  e.respondWith(fetch(req).then(r => {
    if (r.ok) { const s = r.clone(); caches.open(VERSI).then(c => c.put(req, s)); }
    return r;
  }).catch(async () => (await caches.match(req, {ignoreSearch: true})) || (req.mode === 'navigate' ? caches.match('index.html') : Response.error())));
});
