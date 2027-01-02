/// <reference lib="webworker" />
// MIAI 엔진을 화면과 분리된 워커에서 돌린다. 모델은 한 번만 내려받아 브라우저 저장소에 보관한다.
import { MiaiEngine } from './miai-core.ts';
import { WebGpuMikiriBackend } from './mikiri/webgpu_backend.ts';
import { parseMikiriPackage } from './mikiri/safetensors.ts';

const MODEL_CACHE = 'saebyeokjak-model-v1';
let engine: Promise<MiaiEngine> | null = null;
let backend: 'webgpu' | 'wasm' = 'wasm';
/** GPU 버퍼를 같이 쓰므로 계산은 한 번에 하나씩 */
let queue: Promise<unknown> = Promise.resolve();
const serial = <T,>(fn: () => Promise<T>): Promise<T> => {
  const p = queue.then(fn);
  queue = p.catch(() => {});
  return p;
};

async function start(m: any): Promise<MiaiEngine> {
  const bytes = await downloadModel(m.modelUrl, m.id);
  const eng = await MiaiEngine.load(m.wasmUrl, bytes);
  postMessage({ kind: 'stage', stage: 'gpu' });
  if (m.gpu !== false && (await WebGpuMikiriBackend.isSupported())) {
    try {
      const pkg = parseMikiriPackage(bytes);
      const wgsl = await (await fetch(m.wgslUrl)).text();
      const gpu = await WebGpuMikiriBackend.create(pkg, wgsl);
      // 화면이 꺼지는 등으로 GPU 를 빼앗기면 계산이 끝없이 답하지 않을 수 있다: 화면 쪽에 바로 알린다
      void (gpu as any).device?.lost?.then((i: any) => postMessage({ kind: 'lost', reason: `${i?.reason ?? ''} ${i?.message ?? ''}`.trim() }));
      const a = pkg.manifest.actor;
      eng.useGpu({
        actions: a.actions,
        cellElems: a.keys * a.slots,
        createRing: () => gpu.createRing(),
        advance: (ring, cells, masks, frames, outcome) => gpu.advance(ring, cells, masks, frames, outcome),
      });
      backend = 'webgpu';
    } catch (e) {
      console.warn('MIAI: WebGPU 를 쓸 수 없어 CPU 로 계산합니다', e);
    }
  }
  return eng;
}

/** 한 국을 처음부터 다시 보면 오래 걸릴 수 있어서 조금씩 나눠 하며 살아 있다고 알린다 */
const CHUNK = 12;
async function feed(eng: MiaiEngine, sid: number, events: any[], withOutcome: boolean) {
  let from = 0;
  while (events.length - from > CHUNK) {
    let to = from + CHUNK;
    if (events[to - 1].type === 'reach') to++; // 리치 선언과 버림패는 붙여서 넣는다
    if (to >= events.length) break;
    await eng.feedAny(sid, events.slice(from, to));
    postMessage({ kind: 'alive' });
    from = to;
  }
  return eng.feedAny(sid, events.slice(from), withOutcome);
}

/** 예전 버전의 모델은 지운다 */
async function dropOld(cache: Cache, url: string) {
  for (const k of await cache.keys()) if (k.url !== url) await cache.delete(k);
}

async function downloadModel(url: string, id: number): Promise<Uint8Array> {
  let cache: Cache | null = null;
  let why = '';
  try {
    cache = await caches.open(MODEL_CACHE);
    const hit = await cache.match(url);
    if (hit) {
      postMessage({ kind: 'source', source: 'saved' });
      const bytes = new Uint8Array(await hit.arrayBuffer());
      void dropOld(cache, url).catch(() => {});
      return bytes;
    }
  } catch (e) {
    // 저장소는 열렸는데 저장된 모델을 못 읽은 경우에는 새로 받아 덮어쓴다(그러지 않으면 켤 때마다 다시 받는다)
    why = String(e);
  }
  postMessage({ kind: 'source', source: 'download' });
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`모델을 받지 못했습니다 (${res.status})`);
  const total = Number(res.headers.get('content-length')) || 0;
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  let last = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    if (loaded - last > 512 * 1024) {
      last = loaded;
      postMessage({ id, kind: 'progress', loaded, total });
    }
  }
  const bytes = new Uint8Array(loaded);
  let off = 0;
  for (const c of chunks) {
    bytes.set(c, off);
    off += c.byteLength;
  }
  if (!cache) postMessage({ kind: 'unsaved', reason: why });
  else {
    try {
      await dropOld(cache, url);
      await cache.put(url, new Response(bytes, { headers: { 'content-type': 'application/octet-stream' } }));
    } catch (e) {
      // 저장 공간이 부족한 경우 등: 이번에는 그대로 쓰고, 다음에 다시 받아야 한다고 알린다
      postMessage({ kind: 'unsaved', reason: String(e) });
    }
  }
  return bytes;
}

self.onmessage = async (e: MessageEvent) => {
  const m = e.data;
  try {
    switch (m.kind) {
      case 'init': {
        engine ??= start(m);
        engine.catch(() => { engine = null; });
        await engine;
        postMessage({ id: m.id, ok: true, value: backend });
        return;
      }
      case 'open': {
        const eng = await engine!;
        postMessage({ id: m.id, ok: true, value: eng.open(m.seat, m.bot, m.eastOnly) });
        return;
      }
      case 'feed': {
        const eng = await engine!;
        const t = performance.now();
        const value = await serial(() => feed(eng, m.sid, m.events, !!m.withOutcome));
        postMessage({ id: m.id, ok: true, value, ms: performance.now() - t });
        return;
      }
      case 'selftest': {
        // GPU 와 CPU 가 같은 판단을 내리는지 비교(개발 점검용)
        const eng = await engine!;
        const hand = ['1m', '2m', '3m', '5mr', '6m', '2p', '3p', '4p', '7s', '8s', 'E', 'E', 'C'];
        const q = Array(13).fill('?');
        const evs: any[] = [{ type: 'start_game' }, { type: 'start_kyoku', bakaze: 'E', kyoku: 1, honba: 0, kyotaku: 0, oya: 0, dora_marker: '9s', scores: [25000, 25000, 25000, 25000], tehais: [hand, q, q, q] },
          { type: 'tsumo', actor: 0, pai: '4s' }, { type: 'dahai', actor: 0, pai: 'C', tsumogiri: false },
          { type: 'tsumo', actor: 1, pai: '?' }, { type: 'dahai', actor: 1, pai: '9p', tsumogiri: true },
          { type: 'tsumo', actor: 2, pai: '?' }, { type: 'dahai', actor: 2, pai: 'E', tsumogiri: false }];
        const a = eng.open(0, 'B', false), b = eng.open(0, 'B', false);
        const gpu = await serial(() => eng.feedAny(a, evs));
        const cpu = eng.feed(b, evs);
        eng.close(a); eng.close(b);
        const top = (r: any) => r.top_k.slice(0, 3).map((c: any) => c.label + ' ' + c.prob.toFixed(3));
        postMessage({ id: m.id, ok: true, value: { gpu: top(gpu), cpu: top(cpu) } });
        return;
      }
      case 'close': {
        (await engine)?.close(m.sid);
        return;
      }
    }
  } catch (err) {
    postMessage({ id: m.id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
