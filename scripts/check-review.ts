// 복기 분석 점검: kobalab AI 4명 동풍전 한 판을 MIAI 공격/밸런스/수비로 분석
import Majiang from '@kobalab/majiang-core';
import AI from '@kobalab/majiang-ai';
import { makeRule } from '../src/engine/rules.ts';
import { analyzeGame, agreement, describe, boardAt, myWind } from '../src/review.ts';
import { nodeBackend } from './miai-node.ts';

const paipu: any = await new Promise((resolve) => {
  const g = new Majiang.Game([new AI(), new AI(), new AI(), new AI()], resolve, makeRule('tonpu'));
  g.speed = 0;
  g.kaiju(0);
});
console.log('game: kyoku', paipu.log.length, 'events', paipu.log.reduce((a: number, k: any[]) => a + k.length, 0));
const t0 = Date.now();
const data = await analyzeGame(paipu, 'tonpu', await nodeBackend());
console.log('analysis', ((Date.now() - t0) / 1000).toFixed(0) + 's, decision points', data.points.length);
console.log('agreement (kobalab seat vs MIAI)', JSON.stringify(agreement(data)));
for (const p of data.points.filter((p) => p.bots.A && p.bots.C && describe(p.bots.A.reply) !== describe(p.bots.C.reply)).slice(0, 5)) {
  const b = boardAt(paipu, p.k, p.i);
  console.log(`국${p.k} #${p.i} ${p.kind} 손패 ${b.shoupai[myWind(paipu, p.k)].toString()} | 나: ${describe(p.mine)} | A: ${describe(p.bots.A!.reply)} ${(p.bots.A!.prob * 100).toFixed(0)}% | B: ${describe(p.bots.B?.reply)} | C: ${describe(p.bots.C!.reply)}`);
}
