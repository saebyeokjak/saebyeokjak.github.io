// 대국 중 채점과, 끝난 뒤 기록으로 다시 채점한 값이 맞는지 확인한다 (MIAI, 앞의 세 국. 1분쯤)
import { GameSession } from '../src/engine/session.ts';
import { ratingOf } from '../src/engine/eval.ts';
import { reEvaluate } from '../src/review.ts';
import { nodeBackend } from './miai-node.ts';
const mem = () => { const m = new Map<string, string>(); return { get: (k: string) => m.get(k) ?? null, set: (k: string, v: string) => void m.set(k, v), remove: (k: string) => void m.delete(k) }; };
const miai = await nodeBackend();
const config = { length: 'tonpu' as const, opponents: [1, 2, 3].map((i) => ({ name: 'AI' + i, icon: '', level: 'beginner' as const })) };
const s = new GameSession({ config, storage: mem(), speed: 0, settings: { autoHule: false, noCall: false }, advisorBackend: miai });
let seen: any = null;
const paipu: any = await new Promise((resolve) => {
  let ends = 0;
  s.onFinish = resolve;
  s.subscribe(() => {
    const p = s.human.pending as any;
    if (!p || p === seen) return;
    seen = p;
    if ((p.kind === 'hule' || p.kind === 'pingju') && ++ends === 3) return resolve(JSON.parse(JSON.stringify((s as any).game._paipu)));
    // MIAI 답을 기다렸다가 1순위대로, 가끔은 다르게 둔다
    const go = () => {
      const ev = (s as any).evalCur;
      if (ev?.aiDecided && !ev.aiDone && ['zimo', 'discard', 'call'].includes(p.kind)) return void setTimeout(go, 2);
      const best = ev?.cands?.[0]?.reply;
      if (p.kind === 'zimo' || p.kind === 'discard') s.human.respond(best && Math.random() < 0.7 ? best : { dapai: p.dapai[Math.floor(Math.random() * p.dapai.length)] });
      else if (p.kind === 'call') s.human.respond(Math.random() < 0.7 ? best : undefined);
      else s.human.respond();
    };
    setTimeout(go, 0);
  });
  s.start();
});
await new Promise((r) => setTimeout(r, 300));
const live = s.data.eval!, re = (await reEvaluate(paipu, 'tonpu', miai)).eval!;
const show = (e: any) => { const r = ratingOf(e)!; return `${r.n}수 일치율 ${(r.agree * 100).toFixed(1)} 악수 ${r.badN} ${JSON.stringify(Object.fromEntries(Object.entries(e.by).map(([k, v]: any) => [k, v.n])))} ${JSON.stringify(e.dir)}`; };
console.log('대국 중  ', show(live));
console.log('다시 채점', show(re));
// 다른 사람이 먼저 가져간 순간만 다를 수 있다
const ok = Math.abs(live.n - re.n) <= 3 && Math.abs(live.ratio! / live.n - re.ratio! / re.n) < 0.01 && Math.abs(live.bad! - re.bad!) <= 1;
console.log(ok ? 'ALL OK' : 'FAIL');
process.exit(ok ? 0 : 1);
