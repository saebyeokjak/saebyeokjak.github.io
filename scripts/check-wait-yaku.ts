// 대기패별 역 한 줄이 제대로 나오는지 본다
import Majiang from '@kobalab/majiang-core';
import { waitsAfterDiscard } from '../src/ui/waits.ts';
import { makeRule } from '../src/engine/rules.ts';
const rule = makeRule('hanchan');
const mk = (hand: string) => {
  const sp = Majiang.Shoupai.fromString(hand);
  return { shoupai: [sp, sp, sp, sp], he: [0, 1, 2, 3].map(() => ({ _pai: [], find: () => false })), shan: { baopai: ['s4'] }, zhuangfeng: 0 };
};
// 123m 123p 123s 55z 789s + 6p 쯔모 → 6p 버리면 텐파이(삼색 대기)
for (const [hand, d, lizhi] of [['m123p123s123789z5p6', 'p6', true], ['m234p234s055z1155p9', 'p9', false]] as const) {
  const info = waitsAfterDiscard(mk(hand), 0, d, { score: true, rule, lizhi });
  console.log(hand, '→', JSON.stringify(info?.waits.map((w) => [w.tile, w.ron, w.tsumo, w.yaku])));
}
