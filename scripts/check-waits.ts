// 대기패·후리텐·점수 미리보기 점검
import Majiang from '@kobalab/majiang-core';
import { waitsAfterDiscard } from '../src/ui/waits.ts';
import { makeRule } from '../src/engine/rules.ts';

const he = (tiles: string[]) => { const h = new Majiang.He(); for (const t of tiles) h.dapai(t); return h; };
const mk = (myRiver: string[]) => ({
  shoupai: [Majiang.Shoupai.fromString('m12334p456s789z11p9'), Majiang.Shoupai.fromString(''), Majiang.Shoupai.fromString(''), Majiang.Shoupai.fromString('')],
  he: [he(myRiver), he(['m5']), he([]), he([])],
  shan: { baopai: ['s1'] }, zhuangfeng: 0, changbang: 0, lizhibang: 0,
});
const rule = makeRule('hanchan');
const show = (x: any) => JSON.stringify(x);
console.log('보통        :', show(waitsAfterDiscard(mk([]), 0, 'p9_', { score: true, rule })));
console.log('리치하며    :', show(waitsAfterDiscard(mk([]), 0, 'p9_', { score: true, rule, lizhi: true })));
console.log('m2 버린 적  :', show(waitsAfterDiscard(mk(['m2']), 0, 'p9_', { score: true, rule })?.furiten));
console.log('같은순 후리텐:', show(waitsAfterDiscard(mk([]), 0, 'p9_', { alreadyFuriten: true })?.furiten));
