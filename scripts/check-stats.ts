// 전적 분석기·대기패 계산 점검
import Majiang from '@kobalab/majiang-core';
import AI from '@kobalab/majiang-ai';
import { analyzePaipu, sameDecision } from '../src/engine/stats.ts';
import { waitsAfterDiscard, currentWaits, shantenText } from '../src/ui/waits.ts';

// 1) 대기: 1m2m3m 4p5p6p 7s8s9s 東東 3m4m + 9p 에서 9p 를 버리면 2m·5m 대기
const sp = Majiang.Shoupai.fromString('m12334p456s789z11p9');
const model: any = {
  shoupai: [sp, Majiang.Shoupai.fromString(''), Majiang.Shoupai.fromString(''), Majiang.Shoupai.fromString('')],
  he: [{ _pai: ['m2', 'm5_'] }, { _pai: ['m5'] }, { _pai: [] }, { _pai: [] }],
  shan: { baopai: ['m1'] },
};
console.log('shanten:', shantenText(model, 0));
console.log('waits after p9:', JSON.stringify(waitsAfterDiscard(model, 0, 'p9_')));
console.log('waits after m1:', JSON.stringify(waitsAfterDiscard(model, 0, 'm1')));
console.log('same decision:', sameDecision({ dapai: 'm5_' }, { dapai: 'm5' }), sameDecision({ dapai: 'm5*' }, { dapai: 'm5' }), sameDecision(undefined, {}), sameDecision({ fulou: 'm1-23' }, undefined));

// 2) 전적 분석: AI 4명 한 판
const g = new Majiang.Game([new AI(), new AI(), new AI(), new AI()], (p: any) => {
  console.log('final', p.rank, p.defen);
  console.log('stats seat0:', JSON.stringify(analyzePaipu(p, 0)));
  let hule = 0; for (const k of p.log) for (const e of k) if (e.hule) hule++;
  const all = [0, 1, 2, 3].map((id) => analyzePaipu(p, id));
  console.log('sum hule over seats', all.reduce((a, s) => a + s.hule, 0), '== hule events', hule, '| sum dealin', all.reduce((a, s) => a + s.dealin, 0));
}, undefined);
g.speed = 0;
g.kaiju(0);
