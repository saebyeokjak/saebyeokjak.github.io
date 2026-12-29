// AI 판단은 늘 MIAI 가 하는지 확인한다.
// 답이 늦거나(사람이 먼저 둔다) 처음 열기·계산이 실패해도, 물어본 수가 모두 MIAI 로 평가돼야 한다.
import { GameSession } from '../src/engine/session.ts';
import { nodeBackend } from './miai-node.ts';

const real: any = await nodeBackend();
const mem = () => { const m = new Map<string, string>(); return { get: (k: string) => m.get(k) ?? null, set: (k: string, v: string) => void m.set(k, v), remove: (k: string) => void m.delete(k) }; };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const config = { length: 'tonpu' as const, opponents: [1, 2, 3].map((i) => ({ name: 'AI' + i, icon: '', level: 'beginner' as const })) };

/** 일부러 늦고 실패하는 MIAI */
function flaky(o: { delay?: number; openFails?: number; failAt?: number[]; deadFrom?: number; resumeAfterRestart?: boolean }) {
  let opens = 0, feeds = 0, dead = false;
  const log = { restarts: 0 };
  return {
    log,
    open: async (...a: any[]) => { if (opens++ < (o.openFails ?? 0)) throw new Error('open 실패'); return real.open(...a); },
    feed: async (sid: number, ev: any[], w: boolean) => {
      const n = feeds++;
      if (o.delay) await sleep(o.delay);
      if (n === o.deadFrom) dead = true;
      if (dead || o.failAt?.includes(n)) throw new Error('GPU 끊김');
      return real.feed(sid, ev, w);
    },
    close: (sid: number) => real.close(sid),
    restart: async () => { log.restarts++; dead = false; },
  };
}

async function play(name: string, o: Parameters<typeof flaky>[0], turns = 10, saved?: any) {
  const be = flaky(o);
  const s = new GameSession({ config, saved, storage: mem(), speed: 0, settings: { autoHule: true, noCall: false } as any, advisorBackend: be as any });
  let asked = 0, n = 0, stop = false;
  let seen: any = null;
  s.subscribe(() => {
    const p = s.human.pending as any;
    if (!p || stop || p === seen) return;
    seen = p;
    if (n >= turns) { stop = true; return; }
    if (p.kind === 'zimo') { n++; asked++; const d = p.dapai[p.dapai.length - 1]; setTimeout(() => s.human.respond({ dapai: d }), 1); }
    else if (p.kind === 'call') { asked++; setTimeout(() => s.human.respond(), 1); }
    else setTimeout(() => s.human.respond(), 1);
  });
  s.start();
  for (let i = 0; i < 300 && !stop; i++) await sleep(50);
  await sleep(1500 + (o.delay ?? 0) * 12);
  const e: any = s.data.eval ?? { n: 0, miai: 0 };
  const ok = e.n === e.miai && e.n === asked;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}: 물음 ${asked} · 평가 ${e.n} · MIAI ${e.miai} · 다시 켬 ${be.log.restarts}`);
  const data = JSON.parse(JSON.stringify(s.data));
  s.dispose();
  return { ok, data };
}

const all = await Promise.all([
  play('정상', {}),
  play('답이 늦음(내가 먼저 둠)', { delay: 150 }),
  play('처음 열기 실패', { openFails: 1 }),
  play('계산이 가끔 실패', { failAt: [2, 5] }),
  play('엔진이 도중에 죽음(다시 켜야 살아남)', { deadFrom: 3 }),
]);
const a = all[0];
const rs = all.map((x) => x.ok);
const before = a.data.eval?.n ?? 0;
const r = await play('껐다 켜서 이어하기', { delay: 100 }, 6, { ...a.data, eval: undefined, evalKyoku: undefined, judges: undefined, unjudged: undefined });
rs.push(r.ok);
console.log(rs.every(Boolean) ? 'ALL OK' : 'SOME FAILED', `(첫 판 평가 ${before})`);
process.exit(rs.every(Boolean) ? 0 : 1);
