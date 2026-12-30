// MIAI 가 답하지 않아도 대국이 멈추지 않는지 확인한다: 상대 자리는 정해진 시간 뒤 kobalab AI 가 두고, 살아나면 다시 MIAI 가 둔다.
import AI from '@kobalab/majiang-ai';
import { MiaiPlayer } from '../src/ai/miai-player.ts';
import { GameSession } from '../src/engine/session.ts';
import { nodeBackend } from './miai-node.ts';

const real: any = await nodeBackend();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const never = () => new Promise<any>(() => {});
const mem = () => { const m = new Map<string, string>(); return { get: (k: string) => m.get(k) ?? null, set: (k: string, v: string) => void m.set(k, v), remove: (k: string) => void m.delete(k) }; };
const WAIT = 300;

async function play(name: string, be: any, recovers: boolean) {
  const config = { length: 'tonpu' as const, opponents: [1, 2, 3].map((i) => ({ name: 'AI' + i, icon: '', level: 'expert' as const })) };
  const s: any = new GameSession({ config, storage: mem(), speed: 0, miai: be, settings: { autoHule: true, noCall: false }, seat0: new AI() });
  for (const p of s.inners.slice(1) as MiaiPlayer[]) (p as any).patience = WAIT;
  s.start();
  const len = () => s.data.replies[0].length;
  const end = Date.now() + 14000;
  let at = Date.now(), n = 0, longest = 0;
  while (Date.now() < end && !s.ended) {
    await sleep(10);
    if (len() !== n) { n = len(); at = Date.now(); }
    longest = Math.max(longest, Date.now() - at);
  }
  const ps = s.inners.slice(1) as MiaiPlayer[];
  const sum = (k: 'timeouts' | 'decisions') => ps.reduce((a, p) => a + p[k], 0);
  const last = ps.map((p) => p.lastSource);
  const down = ps.filter((p) => p.down).length;
  s.dispose();
  const ok = longest < 6000 && n > 10 && sum('timeouts') > 0 && (recovers ? down === 0 : down > 0) && (!recovers || (sum('decisions') > 0 && last.includes('miai')));
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}: 응답 ${n} · 가장 긴 멈춤 ${longest}ms · 대신 둠 ${sum('timeouts')} · MIAI ${sum('decisions')}`);
  return ok;
}

let feeds = 0;
const rs = [
  await play('계산이 끝없이 답하지 않음', { ...real, feed: never }, false),
  await play('세션 열기가 답하지 않음', { ...real, open: never }, false),
  await play('한 번 늦었다가 살아남', { ...real, feed: async (...a: any[]) => { if (feeds++ === 2) await sleep(1500); return real.feed(...a); } }, true),
];
console.log(rs.every(Boolean) ? 'ALL OK' : 'SOME FAILED');
process.exit(rs.every(Boolean) ? 0 : 1);
