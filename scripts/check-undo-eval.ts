// 무르기 하면 무른 수부터의 AI 평가가 빠지는지 확인한다 (MIAI 없이 kobalab 추천으로 평가)
import { GameSession } from '../src/engine/session.ts';
const mem = () => { const m = new Map<string, string>(); return { get: (k: string) => m.get(k) ?? null, set: (k: string, v: string) => void m.set(k, v), remove: (k: string) => void m.delete(k) }; };
const failing = { open: async () => { throw new Error('no model'); }, feed: async () => { throw new Error('x'); }, close: () => {} } as any;
const config = { length: 'tonpu' as const, opponents: [1, 2, 3].map((i) => ({ name: 'AI' + i, icon: '', level: 'beginner' as const })) };
function runUntil(saved: any, discards: number): Promise<GameSession> {
  return new Promise((resolve) => {
    const s = new GameSession({ config, saved, storage: mem(), speed: 0, settings: { autoHule: true, noCall: true } as any, advisorBackend: failing });
    let n = 0;
    s.subscribe(() => {
      const p = s.human.pending;
      if (!p) return;
      if (p.kind === 'zimo' || p.kind === 'discard') {
        if (n >= discards) { resolve(s); return; }
        n++;
        const d = p.dapai[p.dapai.length - 1];
        setTimeout(() => s.human.respond({ dapai: d }), 5);
      } else if (p.kind === 'call') setTimeout(() => s.human.respond(), 5);
      else setTimeout(() => s.human.respond(), 5);
    });
    s.start();
  });
}
const s = await runUntil(undefined, 4);
await new Promise((r) => setTimeout(r, 300));
console.log('before undo: eval', JSON.stringify(s.data.eval), 'undo', s.data.undo, 'snapshots', JSON.stringify(s.data.undoEval));
const d = s.undoData()!;
console.log('after undo:  eval', JSON.stringify(d.eval), 'undo', d.undo);
console.log('kyoku before', JSON.stringify(s.data.evalKyoku), '-> after', JSON.stringify(d.evalKyoku));
console.log('last move', JSON.stringify(s.lastJudge));
const expect = JSON.stringify(s.data.undoEval![s.data.undoEval!.length - 1]);
console.log(JSON.stringify(d.eval ?? null) === expect ? 'OK: 무른 수의 평가가 빠짐' : 'FAIL');
s.dispose();
process.exit(0);
