// 새벽작 service worker: cache what has been loaded so the app opens offline.
const CACHE = 'saebyeokjak-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  // MIAI 모델(51MB)은 워커가 따로 저장하므로 여기서는 두 번 담지 않는다.
  if (req.url.endsWith('.safetensors')) return;
  e.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const hit = await cache.match(req);
      const net = fetch(req).then((res) => {
        if (res.ok) cache.put(req, res.clone());
        return res;
      }).catch(() => hit);
      return hit || net;
    })
  );
});
