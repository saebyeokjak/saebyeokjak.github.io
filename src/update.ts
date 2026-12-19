/**
 * 새 버전이 올라오면 바로 쓰게 한다.
 * - 앱을 새로 열 때: 서비스 워커가 화면을 네트워크에서 먼저 받아서 이미 새 버전.
 * - 백그라운드에 있던 앱으로 돌아올 때: index.html 을 다시 받아 스크립트 이름(해시)을 비교한다.
 * 새 버전이면 홈 화면에 있을 때 바로 새로고침하고, 대국·복기 중이면 홈으로 돌아왔을 때 새로고침한다.
 */
const atHome = () =>
  !!document.querySelector('.home:not(.stats-screen)') && !document.querySelector('.game, .dialog-back');

let pending = false;
function apply() {
  if (atHome()) location.reload();
  else pending = true;
}

const scriptOf = (html: string) => html.match(/assets\/index-[\w-]+\.js/)?.[0] ?? null;
const current = () => {
  for (const s of Array.from(document.scripts)) {
    const m = scriptOf(s.src);
    if (m) return m;
  }
  return null;
};

let checking = false;
async function check() {
  if (checking || pending || !navigator.onLine) return;
  checking = true;
  try {
    const res = await fetch('./', { cache: 'no-store' });
    const now = res.ok ? scriptOf(await res.text()) : null;
    const mine = current();
    if (now && mine && now !== mine) apply();
  } catch {
    /* 오프라인이면 다음에 */
  } finally {
    checking = false;
  }
}

export function setupUpdates() {
  if (!('serviceWorker' in navigator)) return;
  const hadController = !!navigator.serviceWorker.controller;
  // 서비스 워커 자체가 바뀌어 새로 자리 잡으면(예전 워커가 옛 화면을 보여 준 경우) 새로고침
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) apply(); });
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      reg.update().catch(() => {});
      void check();
    });
  }).catch(() => {});
  void check();
  // 대국 중에 새 버전을 알게 됐으면 홈으로 돌아왔을 때 새로고침
  setInterval(() => { if (pending && atHome()) location.reload(); }, 1500);
}
