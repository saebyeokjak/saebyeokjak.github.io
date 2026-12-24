/**
 * 화면 방향 고정(설정: 자동 / 세로 / 가로).
 * 안드로이드 크롬은 전체 화면일 때만 방향을 잠글 수 있어서, 잠가야 할 때 전체 화면으로 들어간다.
 * 설치한 앱(PWA)은 처음부터 전체 화면이라 바로 잠긴다.
 * 잠가 둬도 앱을 나갔다 오거나 전체 화면이 풀리면 브라우저(특히 삼성 인터넷)가 말없이 잠금을 놓는다.
 * 그래서 화면이 돌거나 다시 보일 때마다 방향을 확인하고 바로 다시 잠근다.
 * iPhone·PC 처럼 잠글 수 없는 기기에서는 아무것도 하지 않는다(기기 회전·창 크기를 따른다).
 */
export type OrientationMode = 'auto' | 'portrait' | 'landscape';

let enteredFullscreen = false;
let lockedTo: OrientationMode | null = null;
let unsupported = false;
/** 사용자가 고른 방향 (설정) */
let wanted: OrientationMode = 'auto';
/** 방향 바꾸기는 하나씩: 겹치면 앞의 것이 취소되며 실패로 보인다 */
let busy: Promise<unknown> = Promise.resolve();

const so = (): any => (typeof screen !== 'undefined' ? (screen as any).orientation : null);
const touchDevice = () => typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;

/** 이 기기에서 방향을 잠글 수 있을 것 같은지 (확실한 것은 실제로 해 봐야 안다) */
export const canLockOrientation = () => !unsupported && touchDevice() && typeof so()?.lock === 'function';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

if (typeof document !== 'undefined') {
  // 뒤로 가기 등으로 전체 화면이 풀리면 잠금도 풀린다: 다음 탭에서 다시 잠근다
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement) {
      enteredFullscreen = false;
      lockedTo = null;
    }
    relock();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    lockedTo = null; // 나갔다 온 사이 풀렸을 수 있다
    relock();
  });
  window.addEventListener('pageshow', relock);
  window.addEventListener('orientationchange', relock);
  window.addEventListener('resize', relock);
  so()?.addEventListener?.('change', relock);
}

const withTimeout = <T,>(p: Promise<T>, ms: number) =>
  Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

/** 지금 화면이 원하는 방향인지 */
function matches(mode: OrientationMode) {
  const t: string | undefined = so()?.type;
  return matchMedia(`(orientation: ${mode})`).matches && (!t || t.startsWith(mode));
}

let relocking = false;
/** 고른 방향이 풀렸으면 탭을 기다리지 않고 다시 잠근다(설치한 앱은 탭 없이도 된다). 화면이 돌고 있는 중일 수 있어 몇 번 확인한다 */
function relock() {
  if (relocking || wanted === 'auto' || unsupported || !canLockOrientation()) return;
  relocking = true;
  void (async () => {
    for (const wait of [0, 300, 900, 2000]) {
      await sleep(wait);
      const mode = wanted as OrientationMode;
      if (mode === 'auto' || document.visibilityState !== 'visible') break;
      if (lockedTo === mode && matches(mode)) continue;
      await inTurn(async () => {
        if ((wanted as OrientationMode) !== mode) return;
        try {
          // 잠갔다고 알고 있는데 돌아갔으면 풀고 다시 잠가야 먹는다
          if (lockedTo) so().unlock?.();
          await withTimeout(so().lock(mode), 2000);
          lockedTo = mode;
        } catch {
          lockedTo = null; // 전체 화면이 아니라서 거절: 다음 탭에서 전체 화면으로 들어가며 잠근다
        }
      });
    }
  })().finally(() => { relocking = false; });
}

function inTurn<T>(fn: () => Promise<T>): Promise<T> {
  const p = busy.then(fn, fn);
  busy = p.catch(() => {});
  return p;
}

/** 앱을 켤 때 설정한 방향을 알려 준다. 설치한 앱이면 첫 탭 전에 바로 잠긴다 */
export function startOrientation(mode: OrientationMode) {
  wanted = mode;
  relock();
}

/**
 * 설정한 방향을 적용한다. 사용자가 누른 직후(클릭 처리 중)에 불러야 전체 화면이 허락된다.
 * 결과: 'ok' 적용됨, 'unsupported' 이 기기에서는 못 함, 'denied' 전체 화면이 거절됨(탭 직후가 아니거나 브라우저가 막음)
 */
export function applyOrientation(mode: OrientationMode): Promise<'ok' | 'unsupported' | 'denied'> {
  wanted = mode;
  return inTurn(() => apply(mode));
}

async function apply(mode: OrientationMode): Promise<'ok' | 'unsupported' | 'denied'> {
  const o = so();
  if (mode === 'auto') {
    try { o?.unlock?.(); } catch { /* 무시 */ }
    lockedTo = null;
    if (enteredFullscreen && document.fullscreenElement) {
      enteredFullscreen = false;
      await document.exitFullscreen().catch(() => {});
    }
    return 'ok';
  }
  if (lockedTo === mode && matches(mode)) return 'ok';
  if (!canLockOrientation()) return 'unsupported';
  try {
    await withTimeout(o.lock(mode), 2000);
  } catch {
    // 전체 화면이 아니라서 거절됐을 수 있다: 전체 화면으로 들어가서 한 번 더
    if (!document.fullscreenElement) {
      if (typeof document.documentElement.requestFullscreen !== 'function') {
        unsupported = true;
        return 'unsupported';
      }
      try {
        await withTimeout(document.documentElement.requestFullscreen({ navigationUI: 'hide' } as any), 2000);
        enteredFullscreen = true;
      } catch {
        // 탭 직후가 아니면 전체 화면이 거절된다: 다음 탭에서 다시
        return 'denied';
      }
    }
    try {
      await withTimeout(o.lock(mode), 2000);
    } catch (e) {
      // 이 기기가 정말 못 하는 게 아니면(잠깐 거절·취소) 다음에 또 해 본다
      if ((e as Error)?.name !== 'NotSupportedError') return 'denied';
      unsupported = true;
      if (enteredFullscreen && document.fullscreenElement) await document.exitFullscreen().catch(() => {});
      enteredFullscreen = false;
      return 'unsupported';
    }
  }
  lockedTo = mode;
  return 'ok';
}

/** 탭할 때마다 불러도 된다: 이미 맞으면 아무것도 안 한다 */
export function ensureOrientation(mode: OrientationMode) {
  wanted = mode;
  if (mode === 'auto' || unsupported) return;
  if (lockedTo === mode && matches(mode)) return;
  void applyOrientation(mode);
}
