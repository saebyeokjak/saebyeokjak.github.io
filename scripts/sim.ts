// 엔진·저장·이어하기 검증: AI 4명으로 한 판을 끝까지 둔 뒤,
// 기록을 중간에서 잘라 이어하기 했을 때 최종 결과가 똑같이 나오는지 확인한다.
// 나눠서 동시에 돌리기: node scripts/sim.ts tonpu 0 … node scripts/sim.ts tonpu 4 (자르는 곳 다섯 중 하나씩)
import AI from '@kobalab/majiang-ai';
import { GameSession, type SaveData, type Storage } from '../src/engine/session.ts';

function memStorage(): Storage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return { map, get: (k) => map.get(k) ?? null, set: (k, v) => void map.set(k, v), remove: (k) => void map.delete(k) };
}

const config = {
  length: (process.argv[2] as any) || 'hanchan',
  opponents: [1, 2, 3].map((i) => ({ name: 'AI' + i, icon: '', level: 'beginner' as const })),
};

function run(saved?: SaveData): Promise<{ paipu: any; data: SaveData; ms: number }> {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const s = new GameSession({
      config, saved, storage: memStorage(), speed: 0,
      settings: { autoHule: true, noCall: false }, seat0: new AI(),
    });
    s.onFinish = (paipu) => resolve({ paipu, data: s.data, ms: Date.now() - t0 });
    s.start();
  });
}

const full = await run();
const calls = full.data.replies[0].length;
console.log(`full game: ${full.ms}ms, ${calls} calls, ${full.data.walls.length} hands, rank=${full.paipu.rank} defen=${full.paipu.defen}`);

let ok = 0;
const allCuts = [1, 5, Math.floor(calls / 3), Math.floor(calls / 2), calls - 3];
const cuts = process.argv[3] ? [allCuts[+process.argv[3]]] : allCuts;
for (const cut of cuts) {
  for (const humanPending of [false, true]) {
    const copy: SaveData = JSON.parse(JSON.stringify(full.data));
    copy.replies = copy.replies.map((r, i) => r.slice(0, i === 0 && humanPending ? cut - 1 : cut));
    const res = await run(copy);
    const same = JSON.stringify(res.paipu.defen) === JSON.stringify(full.paipu.defen)
      && JSON.stringify(res.paipu.log) === JSON.stringify(full.paipu.log);
    console.log(`resume at call ${cut}${humanPending ? ' (my reply pending)' : ''}: ${same ? 'SAME' : 'DIFFERENT'} defen=${res.paipu.defen}`);
    if (same) ok++;
  }
}
console.log(ok === cuts.length * 2 ? 'ALL RESUME CHECKS PASSED' : `FAILED ${cuts.length * 2 - ok} checks`);
