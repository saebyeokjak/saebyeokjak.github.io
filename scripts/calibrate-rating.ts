// AI 평점 → 단위 환산 근거: 이 앱의 상대 AI 종류마다 MIAI 밸런스 기준 평점을 잰다.
// 내 자리(0)에 그 AI 를 앉히고 동풍전을 둔 뒤, 복기 분석(밸런스)으로 평점·일치율·악수율을 계산한다.
// node scripts/calibrate-rating.ts [판 수]
import AI from '@kobalab/majiang-ai';
import { GameSession } from '../src/engine/session.ts';
import LegacyAI from '../src/engine/legacy/player-0004.js';
import { SoftAI } from '../src/ai/soft-ai.ts';
import { MiaiPlayer } from '../src/ai/miai-player.ts';
import { analyzeGame } from '../src/review.ts';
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
for (const [name, make] of TYPES) {
  let n = 0, ratio = 0, agree = 0, bad = 0;
  const t0 = Date.now();
  for (let g = 0; g < N; g++) {
    const paipu: any = await new Promise((resolve) => {
      const s = new GameSession({ config: { length: 'tonpu', opponents }, storage: mem(), speed: 0, miai, settings: { autoHule: true, noCall: false }, seat0: make() });
      s.onFinish = resolve;
      s.start();
    });
    const data = await analyzeGame(paipu, 'tonpu', miai, undefined, { bots: ['B'] });
    for (const p of data.points) {
      const b = p.bots.B;
      if (!b?.cands?.length || b.myProb == null) continue;
      const best = b.cands[0].prob;
      if (!(best > 0)) continue;
      n++;
      ratio += Math.min(1, b.myProb / best);
      if (b.myProb >= best - 1e-9) agree++;
      if (b.myProb < 0.05) bad++;
    }
  }
  console.log(`${name}: 평점 ${(ratio / n * 100).toFixed(1)} · 일치 ${(agree / n * 100).toFixed(1)}% · 악수 ${(bad / n * 100).toFixed(1)}% · ${n}수 · ${((Date.now() - t0) / 1000).toFixed(0)}s`);
}
process.exit(0);
