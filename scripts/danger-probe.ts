// MIAI 위험도 출력이 무엇을 뜻하는지 확인하는 실험
import { loadNodeEngine } from './miai-node.ts';
const eng = await loadNodeEngine();
const sid = eng.open(0, 'B', false);
const q = Array(13).fill('?');
const me = ['1m', '2m', '3m', '9m', '1p', '5p', '9p', '2s', '7s', 'E', 'S', 'P', 'C'];
const ev: any[] = [{ type: 'start_game' }, { type: 'start_kyoku', bakaze: 'E', kyoku: 1, honba: 0, kyotaku: 0, oya: 0, dora_marker: '3s', scores: [25000, 25000, 25000, 25000], tehais: [me, q, q, q] }];
// 6순 동안 1번 자리(하가)가 9m, 9p, E, S, 1p, 7s 를 버리고 리치. 다른 자리는 북·흰 등을 버린다
const oppDiscards = ['9m', '9p', 'E', 'S', '1p', '7s'];
const myDraws = ['N', 'W', 'F', '4m', '6p', '8s'];
for (let t = 0; t < 6; t++) {
  ev.push({ type: 'tsumo', actor: 0, pai: myDraws[t] }, { type: 'dahai', actor: 0, pai: myDraws[t], tsumogiri: true });
  ev.push({ type: 'tsumo', actor: 1, pai: '?' });
  if (t === 5) ev.push({ type: 'reach', actor: 1 });
  ev.push({ type: 'dahai', actor: 1, pai: oppDiscards[t], tsumogiri: false });
  if (t === 5) ev.push({ type: 'reach_accepted', actor: 1 });
  ev.push({ type: 'tsumo', actor: 2, pai: '?' }, { type: 'dahai', actor: 2, pai: 'N', tsumogiri: true });
  ev.push({ type: 'tsumo', actor: 3, pai: '?' }, { type: 'dahai', actor: 3, pai: 'W', tsumogiri: true });
}
ev.push({ type: 'tsumo', actor: 0, pai: '5s' });
const r: any = eng.feed(sid, ev, true);
const td = r.tile_danger;
console.log('shape', td.physical_tiles, td.opponents, td.classes, 'len', td.probs.length);
// 37장 순서는 MJAI 순서로 추정: 1m..9m(5mr 은 끝?) — 표시용으로 내 손패의 패만 본다
const order = ['1m','2m','3m','4m','5m','6m','7m','8m','9m','1p','2p','3p','4p','5p','6p','7p','8p','9p','1s','2s','3s','4s','5s','6s','7s','8s','9s','E','S','W','N','P','F','C','5mr','5pr','5sr'];
const at = (tile: string, opp: number) => { const i = order.indexOf(tile); return td.probs.slice((i * td.opponents + opp) * td.classes, (i * td.opponents + opp + 1) * td.classes).map((x: number) => x.toFixed(2)).join(' '); };
for (const t of ['9m', '9p', '1p', '7s', '1m', '2m', '3m', '5p', '2s', 'P', 'C', '5s'])
  console.log(t.padEnd(3), (['9m', '9p', '1p', '7s', 'E', 'S'].includes(t) ? '현물' : '    '), '| opp0:', at(t, 0), '| opp1:', at(t, 1), '| opp2:', at(t, 2));
console.log('top', r.top_k.slice(0, 4).map((c: any) => c.label + ' ' + c.prob.toFixed(2)).join(' | '));
