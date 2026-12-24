// 고수 AI 셋과 두다가 도중에 껐다 켜도 AI 들이 똑같은 수를 이어 두는지 확인한다 (짧게: 처음 60번 응답까지만)
// 나눠서 동시에: node scripts/check-miai-resume.ts 12 / 30 / 47 (끊는 곳)
import AI from '@kobalab/majiang-ai';
import { GameSession, type SaveData } from '../src/engine/session.ts';
import { nodeBackend } from './miai-node.ts';
const cut = +(process.argv[2] || 30), END = 60;
const miai = await nodeBackend();
const mem = () => { const m = new Map<string, string>(); return { get: (k: string) => m.get(k) ?? null, set: (k: string, v: string) => void m.set(k, v), remove: (k: string) => void m.delete(k) }; };
const config = { length: 'tonpu' as const, opponents: (['A', 'B', 'C'] as const).map((style) => ({ name: style, icon: '', level: 'expert' as const, style })) };
async function run(saved?: SaveData) {
  const s = new GameSession({ config, saved, storage: mem(), speed: 0, miai, settings: { autoHule: true, noCall: false }, seat0: new AI() });
  s.start();
  while (s.data.replies.some((r) => r.length < END)) await new Promise((r) => setTimeout(r, 20));
  const data: SaveData = JSON.parse(JSON.stringify(s.data));
  const fail = (s as any).inners.slice(1).reduce((a: number, p: any) => a + p.failures + p.fallbacks, 0);
  s.dispose();
  return { data, fail };
}
const a = await run();
const copy: SaveData = JSON.parse(JSON.stringify(a.data));
copy.replies = copy.replies.map((r) => r.slice(0, cut));
const b = await run(copy);
const head = (d: SaveData) => JSON.stringify(d.replies.map((r) => r.slice(0, END)));
const ok = head(a.data) === head(b.data) && !a.fail && !b.fail;
console.log(`${ok ? 'OK' : 'FAIL'} ${cut}번에서 껐다 켬 · MIAI 실패 ${a.fail + b.fail}`);
process.exit(ok ? 0 : 1);
