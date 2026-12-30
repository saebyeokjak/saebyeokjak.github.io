// 무르기 스트레스: 아무 수나(울기·깡·리치·패스 포함) 두다가 불쑥 무르고, 남은 AI 평가가 "무르지 않은 판단"의 합과 같은지 본다.
//   node scripts/check-undo-stress.ts slow   MIAI 답을 보고 두는 사람 (보통)
//   node scripts/check-undo-stress.ts late   MIAI 답보다 먼저 두는 사람 (휴대폰에서 답이 늦을 때)
import { GameSession } from '../src/engine/session.ts';
import { BAD_PROB } from '../src/engine/eval.ts';
import { nodeBackend } from './miai-node.ts';

const mode = process.argv[2] ?? 'slow';
const UNDOS = +(process.argv[3] ?? 12);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const store = () => { const m = new Map<string, string>(); return { get: (k: string) => m.get(k) ?? null, set: (k: string, v: string) => void m.set(k, v), remove: (k: string) => void m.delete(k) }; };
const real = await nodeBackend();
// late: 휴대폰처럼 MIAI 답이 내 다음 수보다도 늦게 오게 한다
const miai = mode === 'late'
  ? { ...real, feed: async (sid: number, ev: any[]) => { await sleep(60 + Math.random() * 500); return real.feed(sid, ev); } }
  : real;
const config = { length: 'hanchan' as const, opponents: [1, 2, 3].map((i) => ({ name: 'AI' + i, icon: '', level: 'beginner' as const })) };
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];

/** 판단 하나하나: 응답 번호 → 악수 여부·일치 여부·국 */
interface Truth { i: number; bad: boolean; same: boolean; key: string; what: string }
let truth: Truth[] = [];
/** 골라서 둔 모든 수의 응답 번호: 끝에는 하나도 빠짐없이 판정돼 있어야 한다 */
let decided = new Set<number>();
let fails = 0, undos = 0;
let s: any;

function open(saved?: any) {
  s = new GameSession({ config, saved, storage: store(), speed: 0, settings: { autoHule: true, noCall: false } as any, advisorBackend: miai });
  const at = new Map<any, number>();
  const note = s.noteHumanReply.bind(s), tryE = s.tryEval.bind(s);
  s.noteHumanReply = (r: any, i: number) => { if (s.evalCur && !at.has(s.evalCur)) at.set(s.evalCur, s.data.replies[0].length - 1); const ev = s.evalCur; note(r, i); if (ev?.aiDecided && ev.asked) decided.add(i); };
  s.tryEval = (ev: any) => {
    const was = s.lastJudge;
    tryE(ev);
    if (s.lastJudge !== was) truth.push({ i: at.get(ev) ?? ev.i, bad: s.lastJudge.p < BAD_PROB, same: s.lastJudge.same, key: ev.kyoku.key, what: JSON.stringify(ev.human ?? '패스') });
  };
  s.start();
}
const sum = (list: Truth[]) => `${list.length}수 악수${list.filter((t) => t.bad).length} 일치${list.filter((t) => t.same).length}`;
const got = (e: any) => `${e?.n ?? 0}수 악수${e?.bad ?? 0} 일치${e?.agree ?? 0}`;
const gotK = (l: any[]) => (l ?? []).filter((k) => k.n).map((k) => k.key + ' ' + got(k)).join(' / ');
const sumK = (l: Truth[]) => [...new Set(l.map((t) => t.key))].map((k) => k + ' ' + sum(l.filter((t) => t.key === k))).join(' / ');
function check(where: string, e: any, k: any) {
  const a = got(e), b = sum(truth), ak = gotK(k), bk = sumK(truth);
  if (a === b && ak === bk) return;
  fails++;
  console.log(`FAIL ${where}: 화면 [${a}] 실제 [${b}]` + (ak !== bk ? `\n   국별 화면 [${ak}] 실제 [${bk}]` : ''));
}

open();
const end = Date.now() + 45000;
while (undos < UNDOS && Date.now() < end && !s.ended) {
  await sleep(mode === 'late' ? 40 : 4);
  const p = s.human.pending;
  if (!p) continue;
  if (mode === 'slow') { for (let n = 0; n < 1000 && s.evalCur && !s.evalCur.aiDone; n++) await sleep(4); }
  if (s.canUndo && Math.random() < 0.12) {
    const last = truth.at(-1);
    const d = s.undoData();
    const cut = d.replies[0].length;
    truth = truth.filter((t) => t.i < cut);
    decided = new Set([...decided].filter((i) => i < cut));
    undos++;
    check(`무르기 ${undos} (직전 ${last?.what}, 지금 ${p.kind})`, d.eval, d.evalKyoku);
    s.dispose();
    open(d);
    await sleep(300);
    check(`  다시 연 뒤`, s.data.eval, s.data.evalKyoku);
    if (s.human.pending?.kind !== 'zimo' && s.human.pending?.kind !== 'discard') { fails++; console.log('FAIL 무른 뒤 버릴 차례가 아님', s.human.pending?.kind); }
    continue;
  }
  if (p.kind === 'zimo') {
    if (p.lizhi.length && Math.random() < 0.5) s.human.respond({ dapai: p.lizhi[0] + '*' });
    else if (p.gang.length && Math.random() < 0.5) s.human.respond({ gang: p.gang[0] });
    else s.human.respond({ dapai: pick(p.dapai) });
  } else if (p.kind === 'discard') s.human.respond({ dapai: pick(p.dapai) });
  else if (p.kind === 'call') {
    const o = [...p.chi, ...p.peng, ...p.gang];
    s.human.respond(o.length && Math.random() < 0.6 ? { fulou: pick(o) } : undefined);
  } else s.human.respond();
}
for (const until = Date.now() + 60000; s.data.unjudged?.length && Date.now() < until;) await sleep(50); // 느린 PC 에서는 밀린 계산이 오래 걸린다
await sleep(700);
const missed = [...decided].filter((i) => !truth.some((t) => t.i === i));
if (missed.length || s.data.unjudged?.length) { fails++; console.log('FAIL 판정이 빠진 수', missed, '기다리는 중', s.data.unjudged); }
check('끝', s.data.eval, s.data.evalKyoku);
console.log(`${mode}: 무르기 ${undos}번, 남은 판단 ${sum(truth)}, ${fails ? 'FAIL ' + fails : 'OK'}`);
process.exit(fails ? 1 : 0);
