/**
 * MIAI(Mikiri) 엔진을 WebAssembly 로 직접 부르는 얇은 래퍼.
 * 모델은 한 번만 올리고, AI 자리마다 세션을 하나씩 연다(메모리 절약).
 * 브라우저 워커와 Node 시뮬레이터가 같이 쓴다.
 */

export interface MjaiEvent {
  type: string;
  [key: string]: unknown;
}

export interface Candidate {
  action_id: number;
  prob: number;
  logit: number;
  label: string;
  mjai: MjaiEvent | null;
}

export interface StepResult {
  acted: boolean;
  frames_consumed: number;
  chosen_action: number;
  reply: MjaiEvent | null;
  top_k: Candidate[];
  /** withOutcome 일 때: [physical_tiles(37)][opponents(3)][classes(7)], 0번 칸 = 방총 안 함 */
  tile_danger?: { physical_tiles: number; opponents: number; classes: number; probs: number[] };
}

interface GpuOut {
  logits: Float32Array;
  probabilities: Float32Array;
  outcomeActionProbs?: Float32Array;
  outcomeTileDanger?: Float32Array;
  outcomeValueProbs?: Float32Array;
  outcomeTemperature?: Float32Array;
}

/** 무거운 신경망 계산만 GPU 에 맡길 때 쓰는 부분(브라우저 WebGPU). Node 에서는 쓰지 않는다. */
export interface GpuCompute {
  actions: number;
  cellElems: number;
  createRing(): { reset(): void; destroy(): void };
  advance(ring: any, cells: Int16Array, masks: Uint8Array, frames: number, withOutcome: boolean): Promise<GpuOut>;
}

interface Wasm {
  _malloc(n: number): number;
  _free(p: number): void;
  _mikiri_last_error(): number;
  _mikiri_model_load_bytes(p: number, n: number): number;
  _mikiri_model_destroy(m: number): void;
  _mikiri_session_create_v2(m: number, seat: number, eastOnly: number, bot: number, topK: number): number;
  _mikiri_session_destroy(s: number): void;
  _mikiri_session_reset_hand(s: number): void;
  _mikiri_session_feed_json(s: number, json: number, withOutcome: number): number;
  _mikiri_session_apply_and_project(s: number, json: number, cells: number, mask: number, emit: number, reset: number): number;
  _mikiri_session_consume_pending_riichi_json(s: number, json: number, frames: number): number;
  _mikiri_session_format_external_result_json(
    s: number, logits: number, probs: number, mask: number, frames: number, live: number,
    probe: number, oa: number, td: number, value: number, temp: number,
  ): number;
  HEAP16: Int16Array;
  HEAP32: Int32Array;
  HEAPF32: Float32Array;
  UTF8ToString(p: number): string;
  stringToUTF8(s: string, p: number, max: number): void;
  lengthBytesUTF8(s: string): number;
  HEAPU8: Uint8Array;
}

export class MiaiEngine {
  private wasm: Wasm;
  private model: number;
  private sessions = new Map<number, number>();
  private gpu: GpuCompute | null = null;
  private rings = new Map<number, ReturnType<GpuCompute['createRing']>>();
  get usingGpu() { return !!this.gpu; }

  /** 이후 여는 세션은 GPU 로 계산한다 */
  useGpu(gpu: GpuCompute) { this.gpu = gpu; }
  private nextId = 1;

  private constructor(wasm: Wasm, model: number) {
    this.wasm = wasm;
    this.model = model;
  }

  static async load(wasmModuleUrl: string, modelBytes: Uint8Array): Promise<MiaiEngine> {
    const factory = (await import(/* @vite-ignore */ wasmModuleUrl)).default as () => Promise<Wasm>;
    const wasm = await factory();
    const p = wasm._malloc(modelBytes.byteLength);
    if (!p) throw new Error('miai: 메모리 부족');
    try {
      wasm.HEAPU8.set(modelBytes, p);
      const model = wasm._mikiri_model_load_bytes(p, modelBytes.byteLength);
      if (!model) throw new Error(lastError(wasm));
      return new MiaiEngine(wasm, model);
    } finally {
      wasm._free(p);
    }
  }

  /** topK: 둘 수 있는 수를 모두 받을 만큼 넉넉히 (잘리면 1% 넘는 수가 악수로 잘못 잡힌다) */
  open(seat: number, bot: string, eastOnly: boolean, topK = 60): number {
    const s = this.withString(bot, (b) =>
      this.wasm._mikiri_session_create_v2(this.model, seat, eastOnly ? 1 : 0, b, topK));
    if (!s) throw new Error(lastError(this.wasm));
    const id = this.nextId++;
    this.sessions.set(id, s);
    if (this.gpu) this.rings.set(id, this.gpu.createRing());
    return id;
  }

  feed(id: number, events: MjaiEvent | MjaiEvent[], withOutcome = false): StepResult {
    const s = this.sessions.get(id);
    if (!s) throw new Error('miai: 없는 세션');
    const out = this.withString(JSON.stringify(events), (j) => this.wasm._mikiri_session_feed_json(s, j, withOutcome ? 1 : 0));
    if (!out) throw new Error(lastError(this.wasm));
    return JSON.parse(this.wasm.UTF8ToString(out));
  }

  close(id: number) {
    const s = this.sessions.get(id);
    if (s) this.wasm._mikiri_session_destroy(s);
    this.sessions.delete(id);
    this.rings.get(id)?.destroy();
    this.rings.delete(id);
  }

  /** GPU 세션이면 GPU 로, 아니면 WASM(CPU) 로 계산한다 */
  async feedAny(id: number, events: MjaiEvent[], withOutcome = false): Promise<StepResult> {
    const ring = this.rings.get(id);
    if (!ring || !this.gpu) return this.feed(id, events, withOutcome);
    const w = this.wasm;
    const gpu = this.gpu;
    const s = this.sessions.get(id)!;
    const A = gpu.actions, C = gpu.cellElems;
    const cellsPtr = w._malloc(C * 2), maskPtr = w._malloc(A), emitPtr = w._malloc(4), resetPtr = w._malloc(4);
    let batchCells: Int16Array[] = [];
    let batchMasks: Uint8Array[] = [];
    let last: (GpuOut & { mask: Uint8Array }) | null = null;
    let consumed = 0;
    const run = async (from: number, to: number, outcome: boolean) => {
      const n = to - from;
      if (n <= 0) return;
      const cells = new Int16Array(n * C);
      const masks = new Uint8Array(n * A);
      for (let i = 0; i < n; i++) {
        cells.set(batchCells[from + i], i * C);
        masks.set(batchMasks[from + i], i * A);
      }
      const out = await gpu.advance(ring, cells, masks, n, outcome);
      last = {
        logits: out.logits.slice((n - 1) * A, n * A),
        probabilities: out.probabilities.slice((n - 1) * A, n * A),
        mask: batchMasks[to - 1],
        // 위험도 등은 마지막 한 프레임만 따로 계산하므로 그대로 쓴다
        ...(outcome ? {
          outcomeActionProbs: out.outcomeActionProbs, outcomeTileDanger: out.outcomeTileDanger,
          outcomeValueProbs: out.outcomeValueProbs, outcomeTemperature: out.outcomeTemperature,
        } : {}),
      };
    };
    const flush = async (final = false) => {
      const n = batchCells.length;
      if (!n) return;
      if (final && withOutcome) {
        await run(0, n - 1, false);
        await run(n - 1, n, true);
      } else {
        await run(0, n, false);
      }
      batchCells = [];
      batchMasks = [];
    };
    try {
      for (let i = 0; i < events.length; i++) {
        const ev = JSON.stringify(events[i]);
        const cached = this.withString(ev, (p) => w._mikiri_session_consume_pending_riichi_json(s, p, consumed));
        if (!cached) throw new Error(lastError(w));
        const cachedStr = w.UTF8ToString(cached);
        if (cachedStr.length > 0) {
          if (i === events.length - 1) return JSON.parse(cachedStr);
          continue;
        }
        const rc = this.withString(ev, (p) => w._mikiri_session_apply_and_project(s, p, cellsPtr, maskPtr, emitPtr, resetPtr));
        if (rc !== 0) throw new Error(lastError(w));
        if (w.HEAP32[resetPtr >> 2] !== 0) {
          ring.reset();
          batchCells = [];
          batchMasks = [];
          last = null;
        }
        if (w.HEAP32[emitPtr >> 2] !== 0) {
          batchCells.push(w.HEAP16.slice(cellsPtr >> 1, (cellsPtr >> 1) + C));
          batchMasks.push(w.HEAPU8.slice(maskPtr, maskPtr + A));
          consumed++;
          if (batchCells.length >= 32) await flush();
        }
      }
      await flush(true);
    } finally {
      w._free(cellsPtr); w._free(maskPtr); w._free(emitPtr); w._free(resetPtr);
    }
    const out = last as (GpuOut & { mask: Uint8Array }) | null;
    if (!out) return { acted: false, frames_consumed: consumed, chosen_action: -1, reply: null, top_k: [] };
    const put = (a?: Float32Array) => {
      if (!a) return 0;
      const p = w._malloc(a.byteLength);
      w.HEAPF32.set(a, p >> 2);
      return p;
    };
    const lp = put(out.logits), pp = put(out.probabilities), mp = w._malloc(A);
    const oa = put(out.outcomeActionProbs), td = put(out.outcomeTileDanger);
    const vp = put(out.outcomeValueProbs), tp = put(out.outcomeTemperature);
    try {
      w.HEAPU8.set(out.mask, mp);
      const r = w._mikiri_session_format_external_result_json(s, lp, pp, mp, consumed, 1, 0, oa, td, vp, tp);
      if (!r) throw new Error(lastError(w));
      return JSON.parse(w.UTF8ToString(r));
    } finally {
      for (const p of [lp, pp, mp, oa, td, vp, tp]) if (p) w._free(p);
    }
  }

  private withString<T>(str: string, fn: (p: number) => T): T {
    const n = this.wasm.lengthBytesUTF8(str) + 1;
    const p = this.wasm._malloc(n);
    if (!p) throw new Error('miai: 메모리 부족');
    try {
      this.wasm.stringToUTF8(str, p, n);
      return fn(p);
    } finally {
      this.wasm._free(p);
    }
  }
}

function lastError(w: Wasm) {
  const p = w._mikiri_last_error();
  return p ? w.UTF8ToString(p) : 'miai: 알 수 없는 오류';
}
