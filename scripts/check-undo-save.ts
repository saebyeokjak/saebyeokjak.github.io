// 무르기 직후 앱을 닫아도 무른 상태가 저장돼 있는지: 버려진 옛 세션이 늦게 저장을 덮어쓰면 안 된다
import { GameSession, SAVE_KEY } from '../src/engine/session.ts';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const m = new Map<string, string>();
const storage = { get: (k: string) => m.get(k) ?? null, set: (k: string, v: string) => void m.set(k, v), remove: (k: string) => void m.delete(k) };
const config = { length: 'tonpu' as const, opponents: [1, 2, 3].map((i) => ({ name: 'AI' + i, icon: '', level: 'beginner' as const })) };
let bad = 0;
for (const wait of [0, 20, 200, 600]) {
  m.clear();
  const s: any = new GameSession({ config, storage, speed: 1.2, settings: { autoHule: true, noCall: true } as any });
  s.start();
  for (let n = 0; n < 2;) {
    await sleep(20);
    const p = s.human.pending;
    if (p?.kind !== 'zimo') { if (p) s.human.respond(); continue; }
    s.human.respond({ dapai: p.dapai.at(-1) });
    n++;
  }
  await sleep(wait);
  const d = s.undoData();
  s.dispose();
  storage.set(SAVE_KEY, JSON.stringify(d));
  const s2: any = new GameSession({ config, saved: d, storage, speed: 1.2, settings: { autoHule: true, noCall: true } as any });
  s2.start();
  await sleep(2500);
  const n = JSON.parse(m.get(SAVE_KEY)!).undo.length;
  if (n !== 1) bad++;
  console.log(`버리고 ${wait}ms 뒤 무르기 → 저장된 내 버림 ${n}번 (1이어야 함)`);
  s2.dispose();
}
console.log(bad ? 'FAIL' : 'OK');
process.exit(bad ? 1 : 0);
