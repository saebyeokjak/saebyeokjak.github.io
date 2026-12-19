// 초보 리치 수비(guard) 비교: 내 자리(kobalab AI)가 리치했을 때 론으로 끝나는 비율과 상대의 방총률.
// node scripts/sim-guard.ts [판 수]
import AI from '@kobalab/majiang-ai';
import { GameSession, type Opponent } from '../src/engine/session.ts';

const N = Number(process.argv[2] || 30);
const mem = () => { const m = new Map<string, string>(); return { get: (k: string) => m.get(k) ?? null, set: (k: string, v: string) => void m.set(k, v), remove: (k: string) => void m.delete(k) }; };

function play(opponents: Opponent[]): Promise<any> {
  return new Promise((resolve) => {
    const s = new GameSession({ config: { length: 'tonpu', opponents }, storage: mem(), speed: 0, settings: { autoHule: true, noCall: false }, seat0: new AI() });
    s.onFinish = (p) => resolve(p);
    s.start();
  });
}

for (const [name, guard] of [['초보(수비 강·지금)', 3], ['초보(수비 보통)', 2], ['초보(수비 약)', 1]] as const) {
  const opps: Opponent[] = [1, 2, 3].map((i) => ({ name: 'AI' + i, icon: '', level: 'beginner', ...(guard < 3 ? { guard } : {}) }));
  let myRiichi = 0, myRiichiRon = 0, myRiichiWin = 0, kyoku = 0, oppDealin = 0, rank1 = 0, avgRank = 0;
  for (let g = 0; g < N; g++) {
    const paipu = await play(opps);
    const me = paipu.qijia === 0 ? 0 : (4 - paipu.qijia) % 4; // 내 자리(플레이어 0)의 국 안 자리
    avgRank += paipu.rank[0]; if (paipu.rank[0] === 1) rank1++;
    for (const log of paipu.log) {
      kyoku++;
      const jushu = log[0].qipai.jushu;
      const myL = (me + 4 - jushu % 4) % 4; // 이 국에서 내 자리
      let riichi = false;
      for (const e of log) {
        if (e.dapai && e.dapai.l === myL && e.dapai.p.includes('*')) riichi = true;
        if (e.hule) {
          if (e.hule.baojia != null && e.hule.baojia !== myL) oppDealin++;
          if (riichi && e.hule.l === myL) { myRiichiWin++; if (e.hule.baojia != null) myRiichiRon++; }
        }
      }
      if (riichi) myRiichi++;
    }
  }
  const pct = (a: number, b: number) => (b ? (a / b * 100).toFixed(1) : '-') + '%';
  console.log(`${name}: 내 리치 ${myRiichi}번 → 화료 ${pct(myRiichiWin, myRiichi)} (그중 론 ${pct(myRiichiRon, myRiichiWin)}) · 상대 방총 ${pct(oppDealin, kyoku * 3)}/국·인 · 내 평균 순위 ${(avgRank / N).toFixed(2)} · 1위 ${pct(rank1, N)}`);
}
