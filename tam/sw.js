// Click & Clip Ταμειακό — service worker
// Πρώτα δίκτυο (για να έρχεται πάντα η τελευταία έκδοση), αποθήκη μόνο όταν δεν υπάρχει σύνδεση.
// Τα δεδομένα (/api/) δεν αποθηκεύονται ποτέ εδώ.
const CACHE = 'cnc-tam-v3.0.1';
const SHELL = ['/tam/', '/tam/index.html', '/tam/app.js?v=3.0.1', '/tam/app.css?v=3.0.1', '/tam/favicon.png', '/tam/icon-192.png', '/tam/manifest.webmanifest'];

self.addEventListener('install', (e) => {
    e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
    e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
    const url = new URL(e.request.url);
    if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
    e.respondWith(
        fetch(e.request)
            .then(res => {
                if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
                return res;
            })
            .catch(() => caches.match(e.request).then(r => r || caches.match('/tam/')))
    );
});
