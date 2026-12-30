// 랭크 포인트가 작혼 4인 단위전 규칙대로인지, 예전 저장이 제대로 옮겨지는지
import assert from 'node:assert/strict';
import { STEPS, TOP, applyGame, gamePoints, loadRank, newRank, placePoints, umaPoint, stepName, type RankState } from '../src/rank.ts';

const at = (name: string) => STEPS.findIndex((_, i) => stepName(i) === name);
const load = (r: unknown) => loadRank(() => JSON.stringify(r));

// 출처의 계산 예: 작걸1 금탁 반장전 35,000점 1위 +105, 10,000점 4위 −110
assert.equal(gamePoints(at('작걸 1'), 1, 35000, 'hanchan'), 105);
assert.equal(gamePoints(at('작걸 1'), 4, 10000, 'hanchan'), -110);
// 끝수는 올림: +5.2 → +6, −5.8 → −5
assert.equal(gamePoints(at('작걸 1'), 1, 30200, 'hanchan'), 95 + 6);
assert.equal(gamePoints(at('작걸 1'), 2, 19200, 'hanchan'), 45 - 5);
assert.equal(umaPoint(2, 28000), 8);

// 2위: 작사 이상 반장전은 0점으로 끝나도 마이너스가 아니다. 순위가 낮을수록 점수도 낮다
for (let i = 0; i < STEPS.length; i++) for (const len of ['hanchan', 'tonpu'] as const) {
  const p = placePoints(i, len);
  assert.equal(p.length, 4);
  assert.ok(p[0] > p[1] && p[1] > 0 && p[1] > p[2] && p[2] > p[3]);
  if (i >= at('작사 1') && len === 'hanchan') assert.ok(gamePoints(i, 2, 0, len) >= 0);
}

// 승단·강등은 시작 포인트에서, 초심과 작사1 은 강등 없음, 딱 0이면 강등 없음
const st = (name: string, pts: number): RankState => ({ ...newRank(at(name)), pts });
let r = applyGame(st('작사 3', 990), 1, 40000, 'hanchan');
assert.deepEqual([r.state.i, r.state.pts, r.change.promoted], [at('작걸 1'), 600, true]);
r = applyGame(st('작걸 1', 50), 4, 10000, 'hanchan');
assert.deepEqual([r.state.i, r.state.pts, r.change.demoted], [at('작사 3'), 500, true]);
r = applyGame(st('작걸 1', 110), 4, 10000, 'hanchan');
assert.deepEqual([r.state.i, r.state.pts, r.change.demoted], [at('작걸 1'), 0, false]);
for (const n of ['초심 3', '작사 1']) {
  r = applyGame(st(n, 0), 4, 0, 'hanchan');
  assert.deepEqual([r.state.i, r.state.pts], [at(n), 0]);
}

// 혼천: 순위로만, 20이면 Lv 업, 0 미만이면 Lv 다운, Lv1 이면 작성3
r = applyGame(st('작성 3', 8990), 1, 40000, 'hanchan');
assert.deepEqual([r.state.i, r.state.lv, r.state.pts], [TOP, 1, 10]);
r = applyGame({ ...newRank(TOP), pts: 19.8 }, 2, 0, 'hanchan');
assert.deepEqual([r.state.lv, r.state.pts, r.change.delta], [2, 10, 0.2]);
r = applyGame({ ...newRank(TOP), lv: 2, pts: 0.1 }, 3, 0, 'hanchan');
assert.deepEqual([r.state.i, r.state.lv, r.state.pts], [TOP, 1, 10]);
r = applyGame({ ...newRank(TOP), pts: 0.1 }, 3, 0, 'hanchan');
assert.deepEqual([r.state.i, r.state.lv, r.state.pts], [TOP - 1, undefined, 4500]);

// 예전 저장: 단위와 채운 비율은 그대로, 두 번 옮기지 않는다
const old = load({ i: at('작걸 1'), pts: 210, games: 30, peak: at('작걸 2') });
assert.deepEqual(old, { i: at('작걸 1'), pts: 900, games: 30, peak: at('작걸 2'), v: 2 });
assert.deepEqual(load(old), old);
assert.equal(load({ i: 0, pts: 39, games: 1, peak: 0 }).pts, 19);
assert.equal(load({ i: 0, pts: 20, games: 0, peak: 0 }).pts, 0);
assert.deepEqual([load({ i: TOP, pts: 450, games: 99, peak: TOP }).lv, load({ i: TOP, pts: 450, games: 99, peak: TOP }).pts], [2, 10]);
console.log('랭크 포인트 검사 통과');
