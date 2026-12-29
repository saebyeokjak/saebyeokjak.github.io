// 무르기 하면 무른 수부터의 AI 평가가 빠지는지 확인한다 (MIAI 평가)
import { GameSession } from '../src/engine/session.ts';
import { nodeBackend } from './miai-node.ts';
const mem = () => { const m = new Map<string, string>(); return { get: (k: string) => m.get(k) ?? null, set: (k: string, v: string) => void m.set(k, v), remove: (k: string) => void m.delete(k) }; };
const miai = await nodeBackend();
const config = { length: 'tonpu' as const, opponents: [1, 2, 3].map((i) => ({ name: 'AI' + i, icon: '', level: 'beginner' as const })) };
function runUntil(saved: any, discards: number): Promise<GameSession> {
  return new Promise((resolve) => {
    const s = new GameSession({ config, saved, storage: mem(), speed: 0, settings: { autoHule: true, noCall: true } as any, advisorBackend: miai });
    let n = 0;
  let last: any = null;
    s.subscribe(() => {
      const p = s.human.pending;
      if (!p || p === last) return; // 같은 물음을 두 번 세지 않는다
      last = p;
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
const E = (e: any) => `${e?.n ?? 0}수 일치${e?.agree ?? 0} 악수${e?.bad ?? 0} 비율${(e?.ratio ?? 0).toFixed(4)}`;
const K = (l: any) => (l ?? []).map((k: any) => k.key + ' ' + E(k)).join(' / ');
let bad = 0;
const same = (name: string, a: string, b: string) => { if (a !== b) bad++; console.log(a === b ? 'OK  ' : 'FAIL', name, a, a === b ? '' : '≠ ' + b); };
const upTo = (k: number) => {
  const js = s.data.judges!.filter((j) => j.i < k);
  return E({ n: js.length, agree: js.filter((j) => j.same).length, bad: js.filter((j) => j.p < 0.05).length, ratio: js.reduce((a, j) => a + j.ratio, 0) });
};
const undo = s.data.undo!;
const d = s.undoData()!;
same('한 번 무르기', E(d.eval), upTo(undo.at(-1)!));

// 예전 버전이 남긴 저장(수마다의 판정 없이 합계와 무르기 지점별 합계만)을 이어서 두다가, 예전에 둔 수까지 무른다
const totals = undo.map((_, n) => { const x: any = { data: JSON.parse(JSON.stringify(s.data)), ended: false }; Object.defineProperty(x, 'canUndo', { value: true }); let r: any; for (let m = undo.length; m > n; m--) { r = GameSession.prototype.undoData.call(x); x.data = r; } return r; });
const old: any = JSON.parse(JSON.stringify(s.data));
delete old.judges; delete old.unjudged; delete old.evalBase;
old.undoEval = totals.map((t) => t.eval ?? null);
old.undoKyoku = totals.map((t) => t.evalKyoku ?? []);
const s2 = await runUntil(JSON.parse(JSON.stringify(old)), 2);
await new Promise((r) => setTimeout(r, 300));
console.log('예전 저장', E(old.eval), '→ 두 번 더 둔 뒤', E(s2.data.eval));
const added = s2.data.judges!.length;
same('이어서 센 수', String(s2.data.eval!.n), String(old.eval.n + added));
let cur: any = s2.data;
for (let n = cur.undo.length - 1; n >= 0; n--) {
  const x: any = { data: cur, ended: false };
  Object.defineProperty(x, 'canUndo', { value: true });
  cur = GameSession.prototype.undoData.call(x);
  if (n > undo.length) continue;
  const want = n === undo.length ? old : totals[n];
  same(`예전 수 ${n}개 남을 때까지 무르기`, E(cur.eval), E(want.eval));
  same('   국별', K(cur.evalKyoku), K(want.evalKyoku));
}
console.log(bad ? 'FAIL ' + bad : 'ALL OK');
process.exit(bad ? 1 : 0);
