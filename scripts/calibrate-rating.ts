// AI 평점 → 단위 환산 근거: 이 앱의 상대 AI 종류마다 지금 채점 기준(MIAI C)의 일치율·악수율을 잰다.
// 내 자리(0)에 그 AI 를 앉히고 동풍전을 둔 뒤, 다시 채점해 종류별 일치율·악수율과 등급을 낸다.
// node scripts/calibrate-rating.ts [판 수] [종류 번호]
import AI from '@kobalab/majiang-ai';
import { GameSession } from '../src/engine/session.ts';
import LegacyAI from '../src/engine/legacy/player-0004.js';
import { SoftAI } from '../src/ai/soft-ai.ts';
import { MiaiPlayer } from '../src/ai/miai-player.ts';
import { reEvaluate } from '../src/review.ts';
import { gradeOf, mergeEvals, ratingOf, weaknesses, type EvalStats } from '../src/engine/eval.ts';
import { nodeBackend } from './miai-node.ts';

const N = Number(process.argv[2] || 3);
const miai = await nodeBackend();
const mem = () => { const m = new Map<string, string>(); return { get: (k: string) => m.get(k) ?? null, set: (k: string, v: string) => void m.set(k, v), remove: (k: string) => void m.delete(k) }; };
const opponents = [1, 2, 3].map((i) => ({ name: 'AI' + i, icon: '', level: 'beginner' as const }));
const mid = (mistake: number, bot: 'A' | 'B' | 'C' = 'B') => () => new MiaiPlayer(miai, { bot, mistake, habit: 'none', power: 2, eastOnly: true });
const TYPES: [string, () => any][] = [
  ['입문', () => new LegacyAI()],
  ['초보(수비 약)', () => new SoftAI(0.2)],
  ['초보', () => new AI()],
  ['중급-(실수 30%)', mid(0.3)],
  ['중급(실수 18%)', mid(0.18)],
  ['중급+(실수 9%)', mid(0.09)],
  ['고수(공격)', mid(0, 'A')],
  ['고수(수비)', mid(0, 'C')],
];
/** 종류 번호를 주면 그것만 (여러 개를 나란히 돌릴 때) */
const only = process.argv[3];
for (const [name, make] of only ? [TYPES[+only]] : TYPES) {
  const evals: EvalStats[] = [];
  const t0 = Date.now();
  for (let g = 0; g < N; g++) {
    const paipu: any = await new Promise((resolve) => {
      const s = new GameSession({ config: { length: 'tonpu', opponents }, storage: mem(), speed: 0, miai, settings: { autoHule: true, noCall: false }, seat0: make() });
      s.onFinish = resolve;
      s.start();
    });
    const r = await reEvaluate(paipu, 'tonpu', miai);
    if (r.eval) evals.push(r.eval);
  }
  const e = mergeEvals(evals);
  const r = ratingOf(e)!;
  const p = (x: number) => (x * 100).toFixed(1) + '%';
  console.log(`${name}: 일치율 ${p(r.agree)} · 악수율 ${p(r.bad)} · 1순위 ${p(r.top1)} → ${gradeOf(r).name} · ${r.n}수 · ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  console.log('   ' + Object.entries(e.by ?? {}).map(([k, v]) => `${k} ${v.n}수 일치율 ${p(v.ratio / v.n)} 악수율 ${p(v.bad / v.n)}`).join(' · ') + ' ' + JSON.stringify(e.dir));
  console.log('   약점', JSON.stringify(weaknesses(e)?.map((w) => w.title + ': ' + w.detail)));
}
process.exit(0);
