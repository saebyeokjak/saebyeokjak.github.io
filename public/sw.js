// 새벽작 service worker
// - 화면(index.html)은 늘 네트워크에서 먼저 받는다 → 앱을 열면 바로 새 버전. 오프라인·느리면 저장해 둔 화면.
// - 이름에 해시가 붙은 파일(assets/)은 바뀌지 않으니 저장해 둔 것을 쓴다.
// - 나머지(패 그림·아이콘 등)는 저장해 둔 것을 먼저 쓰고 뒤에서 새로 받아 둔다.
const CACHE = 'saebyeokjak-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

const isPage = (req, url) =>
  req.mode === 'navigate' || req.destination === 'document' || url.pathname.endsWith('/') || url.pathname.endsWith('.html');

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  // MIAI 모델(51MB)은 워커가 따로 저장하므로 여기서는 두 번 담지 않는다.
  if (req.url.endsWith('.safetensors')) return;
  // 새 버전 확인용 요청은 그대로 네트워크로
  if (req.cache === 'no-store') return;

  if (isPage(req, url)) {
    e.respondWith(
      caches.open(CACHE).then(async (cache) => {
        const key = url.origin + url.pathname;
        const net = fetch(key, { cache: 'no-cache', credentials: 'same-origin' }).then((res) => {
          if (res.ok) cache.put(key, res.clone());
          return res;
        });
        // 4초 안에 오지 않으면(아주 느린 망) 저장해 둔 화면을 쓴다
        const slow = new Promise((r) => setTimeout(r, 4000)).then(() => cache.match(key));
        try {
          const first = await Promise.race([net, slow]);
          if (first) return first;
          return await net;
        } catch {
          return (await cache.match(key)) || (await cache.match(url.origin + '/')) || Response.error();
        }
      })
    );
    return;
  }

  e.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const hit = await cache.match(req);
      if (hit && url.pathname.includes('/assets/')) return hit;
      const net = fetch(req).then((res) => {
        if (res.ok) cache.put(req, res.clone());
        return res;
      }).catch(() => hit);
      return hit || net;
    })
  );
});
