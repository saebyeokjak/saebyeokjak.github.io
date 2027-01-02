/**
 * 화면 쪽에서 MIAI 워커를 다루는 창구. 앱 전체에서 하나만 쓴다.
 */
import type { MjaiEvent, StepResult } from './miai-core.ts';
import { MIAI_VERSION } from '../engine/eval.ts';
import { MiaiUnavailable, type MiaiBackend } from './miai-player.ts';

export const MODEL_FILE = `riichi-4p-${MIAI_VERSION}.safetensors`;
export const MODEL_MB = 51;

export interface LoadState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  loaded: number;
  total: number;
  /** 모델을 어디서 가져오나: 이 기기에 저장된 것 / 새로 내려받기 (아직 모르면 없음) */
  source?: 'saved' | 'download';
  /** 내려받았지만 이 기기에 저장하지 못했다(다음에 켜면 다시 받아야 한다) */
  unsaved?: boolean;
  error?: string;
  backend?: 'webgpu' | 'wasm';
}

/** 일을 맡겼는데 워커가 이만큼 아무 소식이 없으면 멈춘 것으로 본다 (계산·세션 열기 / 엔진 준비) */
const STUCK_MS = 30000;
const INIT_STUCK_MS = 45000;
/** MIAI 가 끊긴 기록. 백업 파일에 같이 들어가 나중에 원인을 볼 수 있다 */
const LOG_KEY = 'saebyeokjak.miaiLog';
/** 세션 번호 = 엔진 세대 × 이 값 + 워커 안의 번호 */
const EPOCH = 1e6;
/** 준비에 실패한 뒤 이 시간 안에는 세션을 열 때마다 다시 받으려 하지 않는다(버튼으로는 바로 다시 받는다) */
const RETRY_AFTER = 30000;

/** 엔진을 준비하다 소식이 끊김 */
class InitStuck extends Error {}

class MiaiHost implements MiaiBackend {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  /** 최근 결정 시간(ms) 기록: 성능 점검용 */
  timings: number[] = [];
  private loading: Promise<void> | null = null;
  /** 엔진을 다시 켤 때마다 하나씩 오른다. 예전 엔진의 세션 번호를 새 엔진에 쓰지 않게 한다 */
  private epoch = 0;
  /** 짧은 사이에 연달아 다시 켠 횟수 */
  private quickRestarts = 0;
  private restartedAt = 0;
  private failedAt = 0;
  /** 마지막으로 워커에게서 무엇이든 받은(또는 일을 맡긴) 때 */
  private aliveAt = 0;
  /** 준비가 GPU 단계까지 갔나 / GPU 준비가 멈춰서 이번에는 CPU 로만 쓰나 */
  private initStage: 'model' | 'gpu' = 'model';
  private gpuOff = false;
  private watchdog: ReturnType<typeof setInterval> | null = null;
  state: LoadState = { status: 'idle', loaded: 0, total: MODEL_MB * 1024 * 1024 };
  private listeners = new Set<(s: LoadState) => void>();

  subscribe(fn: (s: LoadState) => void) {
    this.listeners.add(fn);
    fn(this.state);
    return () => { this.listeners.delete(fn); };
  }

  private set(s: Partial<LoadState>) {
    this.state = { ...this.state, ...s };
    for (const fn of this.listeners) fn(this.state);
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const w = new Worker(new URL('./miai.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e) => {
      const m = e.data;
      if (w !== this.worker) return; // 이미 버린 워커
      this.aliveAt = Date.now();
      if (m.kind === 'alive') return;
      if (m.kind === 'stage') {
        this.initStage = m.stage;
        return;
      }
      if (m.kind === 'source') {
        this.set({ source: m.source });
        return;
      }
      if (m.kind === 'unsaved') {
        this.note('모델을 저장하지 못함: ' + m.reason);
        this.set({ unsaved: true });
        return;
      }
      if (m.kind === 'lost') {
        // GPU 를 빼앗겼다: 답을 기다리지 말고 바로 다시 켠다
        this.stuck('GPU 연결이 끊김: ' + m.reason);
        return;
      }
      if (m.kind === 'progress') {
        this.set({ loaded: m.loaded, total: m.total || this.state.total });
        return;
      }
      const p = this.pending.get(m.id);
      if (!p) return;
      this.pending.delete(m.id);
      if (m.ms !== undefined) this.timings.push(m.ms);
      if (m.ok) p.resolve(m.value);
      else p.reject(new Error(m.error));
    };
    w.onerror = (e) => {
      if (w !== this.worker) return;
      this.note('워커 오류: ' + e.message);
      const err = new Error(e.message || 'MIAI 워커 오류');
      for (const p of this.pending.values()) p.reject(err);
      this.pending.clear();
    };
    this.worker = w;
    return w;
  }

  private call<T>(msg: Record<string, unknown>): Promise<T> {
    const w = this.ensureWorker();
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.watch();
      w.postMessage({ ...msg, id });
    });
  }

  /** 모델을 내려받아 엔진을 준비한다(이미 했으면 바로 끝난다) */
  load(): Promise<void> {
    if (this.loading) return this.loading;
    const p = this.prepare();
    this.loading = p;
    return p;
  }

  private async prepare(): Promise<void> {
    const base = new URL(import.meta.env.BASE_URL + 'miai/', document.baseURI);
    // 저장 공간이 모자랄 때 브라우저가 모델을 지우지 않게 부탁해 둔다
    navigator.storage?.persist?.().catch(() => {});
    for (;;) {
      const epoch = this.epoch;
      // 다시 켠 뒤에도 또 죽거나 GPU 준비가 멈추면 GPU 를 쓰지 않는다(느려도 계속 MIAI 가 판단한다)
      const gpu = !this.gpuOff && this.quickRestarts < 2 && !new URLSearchParams(location.search).has('cpu');
      this.initStage = 'model';
      this.set({ status: 'loading', loaded: 0, source: undefined, unsaved: false, error: undefined });
      try {
        const backend = await this.call<string>({
          kind: 'init',
          wasmUrl: new URL('mikiri.mjs', base).href,
          modelUrl: new URL(MODEL_FILE, base).href,
          wgslUrl: new URL('mikiri_v1.wgsl', base).href,
          gpu,
        });
        this.set({ status: 'ready', loaded: this.state.total, backend: backend as any });
        return;
      } catch (e) {
        if (e instanceof InitStuck) {
          if ((this.initStage as string) === 'gpu' && gpu) {
            this.gpuOff = true;
            continue;
          }
        } else if (epoch !== this.epoch) throw e; // 그사이 다시 켰다: 새 워커는 건드리지 않는다
        else this.note('준비 실패: ' + (e as Error).message);
        this.stopWorker(e as Error); // 준비하다 실패한 워커는 버린다
        this.failedAt = Date.now();
        this.set({ status: 'error', error: (e as Error).message });
        throw e;
      }
    }
  }

  async open(seat: number, bot: string, eastOnly: boolean): Promise<number> {
    if (this.state.status === 'error' && Date.now() - this.failedAt < RETRY_AFTER) throw new MiaiUnavailable(this.state.error || 'MIAI 준비 실패');
    await this.load().catch((e: Error) => { throw new MiaiUnavailable(e.message); });
    const epoch = this.epoch;
    const id = await this.call<number>({ kind: 'open', seat, bot, eastOnly });
    return epoch * EPOCH + id;
  }

  /** 엔진(워커)을 버리고 새로 켠다. 여러 자리가 같이 실패해도 한 번만 켠다 */
  async restart(sid: number | null): Promise<void> {
    const mine = sid === null ? this.state.status === 'ready' : Math.floor(sid / EPOCH) === this.epoch;
    if (mine) this.killWorker('MIAI 를 다시 켰어요');
    await this.load().catch((e: Error) => { throw new MiaiUnavailable(e.message); });
  }

  private killWorker(why: string) {
    const now = Date.now();
    this.quickRestarts = now - this.restartedAt < 60000 ? this.quickRestarts + 1 : 1;
    this.restartedAt = now;
    this.stopWorker(new Error(why));
  }

  private stopWorker(err: Error) {
    this.epoch++;
    this.worker?.terminate();
    this.worker = null;
    this.loading = null;
    const waiting = [...this.pending.values()];
    this.pending.clear();
    for (const p of waiting) p.reject(err);
  }

  feed(sid: number, events: MjaiEvent[], withOutcome = false): Promise<StepResult> {
    if (Math.floor(sid / EPOCH) !== this.epoch) return Promise.reject(new Error('끊긴 MIAI 세션'));
    return this.call<StepResult>({ kind: 'feed', sid: sid % EPOCH, events, withOutcome });
  }

  /** 맡긴 일(준비·세션 열기·계산)이 남아 있는 동안 워커가 멈췄는지 지켜본다 */
  private watch() {
    if (this.pending.size === 1) this.aliveAt = Date.now();
    if (this.watchdog) return;
    let tick = Date.now();
    this.watchdog = setInterval(() => {
      if (!this.pending.size) {
        clearInterval(this.watchdog!);
        this.watchdog = null;
        return;
      }
      const now = Date.now();
      // 화면이 꺼져 이 페이지도 같이 멈췄던 시간은 세지 않는다
      if (now - tick > 10000) this.aliveAt = now;
      tick = now;
      const limit = this.state.status === 'loading' ? INIT_STUCK_MS : STUCK_MS;
      if (now - this.aliveAt > limit) this.stuck('MIAI 응답 없음');
    }, 2500);
  }

  /** 지금 워커로는 더 기다려도 소용없다 */
  private stuck(why: string) {
    this.note(why);
    if (this.state.status === 'loading') {
      const loading = this.loading;
      this.stopWorker(new InitStuck(why));
      this.loading = loading; // prepare() 가 이어서 다시 켜거나 실패로 끝낸다
    } else this.killWorker(why);
  }

  private note(why: string) {
    try {
      const log = JSON.parse(localStorage.getItem(LOG_KEY) || '[]');
      log.push({ at: Date.now(), why, status: this.state.status, backend: this.state.backend, stage: this.initStage, visible: document.visibilityState });
      localStorage.setItem(LOG_KEY, JSON.stringify(log.slice(-30)));
    } catch {
      /* 기록은 없어도 된다 */
    }
  }

  /** 개발 점검: GPU 와 CPU 결과 비교 */
  selftest() {
    return this.call<unknown>({ kind: 'selftest' });
  }

  close(sid: number) {
    if (Math.floor(sid / EPOCH) === this.epoch) this.worker?.postMessage({ kind: 'close', sid: sid % EPOCH, id: 0 });
  }
}

export const miaiHost = new MiaiHost();

/** 모델이 이미 이 기기에 저장돼 있는지 */
export async function modelCached(): Promise<boolean> {
  try {
    const c = await caches.open('saebyeokjak-model-v1');
    const base = new URL(import.meta.env.BASE_URL + 'miai/', document.baseURI);
    return !!(await c.match(new URL(MODEL_FILE, base).href));
  } catch {
    return false;
  }
}
