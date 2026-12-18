/**
 * 화면 쪽에서 MIAI 워커를 다루는 창구. 앱 전체에서 하나만 쓴다.
 */
import type { MjaiEvent, StepResult } from './miai-core.ts';
import type { MiaiBackend } from './miai-player.ts';

export const MODEL_FILE = 'riichi-4p-2612.safetensors';
export const MODEL_MB = 51;

export interface LoadState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  loaded: number;
  total: number;
  error?: string;
  backend?: 'webgpu' | 'wasm';
}

class MiaiHost implements MiaiBackend {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  /** 최근 결정 시간(ms) 기록: 성능 점검용 */
  timings: number[] = [];
  private loading: Promise<void> | null = null;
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
      w.postMessage({ ...msg, id });
    });
  }

  /** 모델을 내려받아 엔진을 준비한다(이미 했으면 바로 끝난다) */
  load(): Promise<void> {
    if (this.loading) return this.loading;
    const base = new URL(import.meta.env.BASE_URL + 'miai/', document.baseURI);
    this.set({ status: 'loading', error: undefined });
    this.loading = this.call<string>({
      kind: 'init',
      wasmUrl: new URL('mikiri.mjs', base).href,
      modelUrl: new URL(MODEL_FILE, base).href,
      wgslUrl: new URL('mikiri_v1.wgsl', base).href,
      gpu: !new URLSearchParams(location.search).has('cpu'),
    }).then(
      (backend) => this.set({ status: 'ready', loaded: this.state.total, backend: backend as any }),
      (e: Error) => {
        this.loading = null;
        this.set({ status: 'error', error: e.message });
        throw e;
      },
    );
    return this.loading;
  }

  async open(seat: number, bot: string, eastOnly: boolean): Promise<number> {
    await this.load();
    return this.call<number>({ kind: 'open', seat, bot, eastOnly });
  }

  feed(sid: number, events: MjaiEvent[], withOutcome = false): Promise<StepResult> {
    return this.call<StepResult>({ kind: 'feed', sid, events, withOutcome });
  }

  /** 개발 점검: GPU 와 CPU 결과 비교 */
  selftest() {
    return this.call<unknown>({ kind: 'selftest' });
  }

  close(sid: number) {
    this.worker?.postMessage({ kind: 'close', sid, id: 0 });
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
