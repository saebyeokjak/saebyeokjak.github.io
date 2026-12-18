// tenhou.net/6 변환 점검: 변환된 기보를 자리마다 다시 따라가며, 버리거나 울기에 쓴 패가 정말 손에 있었는지 확인
import Majiang from '@kobalab/majiang-core';
import AI from '@kobalab/majiang-ai';
import { makeRule } from '../src/engine/rules.ts';
import { toTenhou6 } from '../src/tenhou6.ts';

function verify(json: any): string[] {
  const bad: string[] = [];
  const two = (s: string) => (s.match(/\d\d/g) || []).map(Number);
  json.log.forEach((row: any[], k: number) => {
    for (let t = 0; t < 4; t++) {
      const hand: number[] = [...row[4 + t * 3]];
      const takes = row[5 + t * 3], dis = row[6 + t * 3];
      let last = 0;
      const take = (x: number) => { hand.push(x); last = x; };
      const drop = (x: number, what: string) => {
        const i = hand.indexOf(x);
        if (i < 0) bad.push(`국${k} 자리${t}: ${what} ${x} 가 손에 없음`); else hand.splice(i, 1);
      };
      const n = Math.max(takes.length, dis.length);
      for (let i = 0; i < n; i++) {
        const tk = takes[i];
        if (typeof tk === 'number') take(tk);
        else if (typeof tk === 'string') {
          const tiles = two(tk.replace(/[cpm]/, ''));
          const markerAt = tk.search(/[cpm]/);
          const called = Number(tk.slice(markerAt + 1, markerAt + 3));
          // 가져온 패를 뺀 나머지가 내 손에서 나간다
          const rest = [...tiles]; rest.splice(rest.indexOf(called), 1);
          for (const x of rest) drop(x, '울기');
          last = 0;
        }
        const d = dis[i];
        if (d === undefined || d === 0) continue;
        if (d === 60) { if (!last) bad.push(`국${k} 자리${t}: 쯔모기리인데 뽑은 패 없음`); else drop(last, '쯔모기리'); }
        else if (typeof d === 'number') drop(d, '버림');
        else if (d.startsWith('r')) { const x = Number(d.slice(1)); drop(x === 60 ? last : x, '리치'); }
        else if (d.includes('a')) for (const x of two(d.replace('a', ''))) drop(x, '안깡');
        else if (d.includes('k')) { const at = d.indexOf('k'); drop(Number(d.slice(at + 1, at + 3)), '가깡'); }
        else bad.push(`국${k} 자리${t}: 모르는 표기 ${d}`);
      }
      if (hand.length < 1 || hand.length > 14) bad.push(`국${k} 자리${t}: 끝 손패 ${hand.length}장`);
    }
  });
  return bad;
}

let calls = 0, kans = 0, riichi = 0, problems = 0;
for (let g = 0; g < 4; g++) {
  const length = g % 2 ? 'tonpu' : 'hanchan';
  const paipu: any = await new Promise((res) => { const gm = new Majiang.Game([new AI(), new AI(), new AI(), new AI()], res, makeRule(length)); gm.speed = 0; gm.kaiju(g % 4); });
  const { json, target } = toTenhou6(paipu, length, ['나', 'a', 'b', 'c']);
  const s = JSON.stringify(json.log);
  calls += (s.match(/"[^"]*[cp][^"]*"/g) || []).length; kans += (s.match(/"[^"]*[mak][^"]*"/g) || []).length; riichi += (s.match(/"r\d\d"/g) || []).length;
  const bad = verify(json);
  problems += bad.length;
  console.log(`game ${g} (${length}, qijia ${g % 4}) kyoku ${json.log.length}, target ${target}, size ${(s.length / 1024).toFixed(0)}KB, problems ${bad.length}`, bad.slice(0, 3));
}
console.log(`calls ${calls}, kans ${kans}, riichi ${riichi}, total problems ${problems}`);
