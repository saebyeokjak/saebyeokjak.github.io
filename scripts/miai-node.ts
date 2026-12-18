// Node 에서 MIAI 엔진을 쓰기 위한 준비: file:// fetch 지원 + 엔진 로드
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { MiaiEngine } from '../src/ai/miai-core.ts';

const realFetch = globalThis.fetch;
(globalThis as any).fetch = async (u: any, init?: any) => {
  const s = String(u);
  if (s.startsWith('file:')) return new Response(readFileSync(fileURLToPath(s)));
  return realFetch(u, init);
};

export async function loadNodeEngine() {
  const dir = new URL('../public/miai/', import.meta.url);
  const bytes = readFileSync(fileURLToPath(new URL('riichi-4p-2612.safetensors', dir)));
  return MiaiEngine.load(new URL('mikiri.mjs', dir).href, new Uint8Array(bytes));
}

/** 시뮬레이터용 백엔드(동기 엔진을 Promise 로 감싼다) */
export async function nodeBackend() {
  const eng = await loadNodeEngine();
  return {
    open: async (seat: number, bot: string, eastOnly: boolean) => eng.open(seat, bot, eastOnly),
    feed: async (sid: number, events: any[]) => eng.feed(sid, events),
    close: (sid: number) => eng.close(sid),
  };
}
