// MIAI 자리 검증: 고수·중급 MIAI 와 kobalab AI 가 한 판을 끝까지 두고,
// 중간에서 잘라 이어하기 해도 문제없는지(고수만이면 결과까지 같은지) 본다.
import AI from '@kobalab/majiang-ai';
import { GameSession, type Opponent, type SaveData, type Storage } from '../src/engine/session.ts';
import { nodeBackend } from './miai-node.ts';

const mode = process.argv[2] || 'mixed';
const miai = await nodeBackend();
function memStorage(): Storage {
  const map = new Map<string, string>();
  return { get: (k) => map.get(k) ?? null, set: (k, v) => void map.set(k, v), remove: (k) => void map.delete(k) };
}
const opponents: Opponent[] = mode === 'habits'
  ? [{ name: 'naki', icon: '', level: 'expert', style: 'B', habit: 'naki', power: 3 }, { name: 'dama', icon: '', level: 'expert', style: 'B', habit: 'dama', power: 3 }, { name: 'riichi', icon: '', level: 'expert', style: 'B', habit: 'riichi', power: 3 }]
  : mode === 'expert'
  ? [{ name: 'A', icon: '', level: 'expert', style: 'A' }, { name: 'B', icon: '', level: 'expert', style: 'B' }, { name: 'C', icon: '', level: 'expert', style: 'C' }]
  : [{ name: 'naki', icon: '', level: 'mid', mistake: 2, style: 'B', habit: 'naki', power: 3 },
     { name: 'dama', icon: '', level: 'expert', style: 'A', habit: 'dama', power: 3 },
     { name: 'intro', icon: '', level: 'intro' }];
const config = { length: 'tonpu' as const, opponents };

function run(saved?: SaveData): Promise<{ paipu: any; data: SaveData; ms: number; s: GameSession }> {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const s = new GameSession({ config, saved, storage: memStorage(), speed: 0, miai,
      settings: { autoHule: true, noCall: false }, seat0: new AI() });
    for (const p of (s as any).inners) if (p.decisions !== undefined) p.onFallback = (i: unknown) => console.log('FALLBACK', JSON.stringify(i));
    s.onFinish = (paipu) => resolve({ paipu, data: s.data, ms: Date.now() - t0, s });
    s.start();
  });
}
const stats = (s: GameSession) => (s as any).inners.slice(1).map((p: any) =>
  p.decisions !== undefined ? `dec=${p.decisions} fail=${p.failures} fb=${p.fallbacks}` : 'kobalab').join(' | ');

const full = await run();
const calls = full.data.replies[0].length;
console.log(`[${mode}] full: ${(full.ms / 1000).toFixed(1)}s, ${calls} calls, ${full.data.walls.length} hands, rank=${full.paipu.rank} defen=${full.paipu.defen}`);
console.log('  ', stats(full.s));
// 행동 통계: 리치·울기 횟수
const cnt = [0, 0, 0, 0].map(() => ({ lizhi: 0, fulou: 0, hule: 0 }));
for (const kyoku of full.paipu.log) for (const e of kyoku) {
  if (e.dapai && e.dapai.p.includes('*')) cnt[e.dapai.l === undefined ? 0 : 0].lizhi += 0;
}
for (let i = 0; i < 4; i++) for (const r of full.data.replies[i]) {
  if (!r) continue;
  if (r.dapai?.includes('*')) cnt[i].lizhi++;
  if (r.fulou) cnt[i].fulou++;
  if (r.hule) cnt[i].hule++;
}
console.log('   per seat (0=kobalab, 1..3=opponents):', JSON.stringify(cnt));

for (const cut of process.argv[3] === 'noresume' ? [] : [3, Math.floor(calls / 2), calls - 5]) {
  const copy: SaveData = JSON.parse(JSON.stringify(full.data));
  copy.replies = copy.replies.map((r) => r.slice(0, cut));
  const res = await run(copy);
  const same = JSON.stringify(res.paipu.log) === JSON.stringify(full.paipu.log);
  console.log(`resume at ${cut}: finished, ${same ? 'SAME' : 'different'} result defen=${res.paipu.defen}  ${stats(res.s)}`);
}
