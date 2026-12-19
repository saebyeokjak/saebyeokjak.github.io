/**
 * 화면 방향 고정(설정: 자동 / 세로 / 가로).
 * 안드로이드 크롬은 전체 화면일 때만 방향을 잠글 수 있어서, 잠가야 할 때 전체 화면으로 들어간다.
 * 설치한 앱(PWA)은 처음부터 전체 화면이라 바로 잠긴다.
 * iPhone·PC 처럼 잠글 수 없는 기기에서는 아무것도 하지 않는다(기기 회전·창 크기를 따른다).
 */
export type OrientationMode = 'auto' | 'portrait' | 'landscape';

let enteredFullscreen = false;
let lockedTo: OrientationMode | null = null;
let unsupported = false;

const so = (): any => (typeof screen !== 'undefined' ? (screen as any).orientation : null);
const touchDevice = () => typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;

/** 이 기기에서 방향을 잠글 수 있을 것 같은지 (확실한 것은 실제로 해 봐야 안다) */
export const canLockOrientation = () => !unsupported && touchDevice() && typeof so()?.lock === 'function';

if (typeof document !== 'undefined') {
  // 뒤로 가기 등으로 전체 화면이 풀리면 잠금도 풀린다: 다음 탭에서 다시 잠근다
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement) {
      enteredFullscreen = false;
      lockedTo = null;
    }
  });
}

const withTimeout = <T,>(p: Promise<T>, ms: number) =>
  Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

/** 지금 화면이 원하는 방향인지 */
function matches(mode: OrientationMode) {
  const t: string = so()?.type ?? (innerHeight >= innerWidth ? 'portrait' : 'landscape');
  return t.startsWith(mode);
}

/**
 * 설정한 방향을 적용한다. 사용자가 누른 직후(클릭 처리 중)에 불러야 전체 화면이 허락된다.
 * 결과: 'ok' 적용됨, 'unsupported' 이 기기에서는 못 함, 'denied' 전체 화면이 거절됨(탭 직후가 아니거나 브라우저가 막음)
 */
export async function applyOrientation(mode: OrientationMode): Promise<'ok' | 'unsupported' | 'denied'> {
  const o = so();
  if (mode === 'auto') {
    if (lockedTo) {
      try { o?.unlock?.(); } catch { /* 무시 */ }
      lockedTo = null;
    }
    if (enteredFullscreen && document.fullscreenElement) {
      enteredFullscreen = false;
      await document.exitFullscreen().catch(() => {});
    }
    return 'ok';
  }
  if (lockedTo === mode && matches(mode)) return 'ok';
  if (!canLockOrientation()) return 'unsupported';
  try {
    await o.lock(mode);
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
      await o.lock(mode);
    } catch {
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
  if (mode === 'auto' || unsupported) return;
  if (lockedTo === mode && matches(mode)) return;
  void applyOrientation(mode);
}
