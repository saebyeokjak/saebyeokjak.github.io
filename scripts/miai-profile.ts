// MIAI 한 판에서 결정 한 번에 드는 시간과 프레임 수를 잰다
import AI from '@kobalab/majiang-ai';
import { GameSession, type Opponent, type Storage } from '../src/engine/session.ts';
import { loadNodeEngine } from './miai-node.ts';
const eng = await loadNodeEngine();
const t0 = Date.now();
let n = 0, ms = 0, frames = 0, events = 0, maxMs = 0;
const miai = {
  open: async (seat: number, bot: string, e: boolean) => eng.open(seat, bot, e),
  feed: async (sid: number, ev: any[]) => {
    const t = performance.now(); const r = eng.feed(sid, ev); const d = performance.now() - t;
    n++; ms += d; frames += r.frames_consumed; events += ev.length; maxMs = Math.max(maxMs, d);
    if (n % 20 === 0) console.log(n, (ms / n).toFixed(1) + "ms avg", "max " + maxMs.toFixed(0), "frames " + (frames / n).toFixed(2), "wall " + (Date.now() - t0)); if (n === 60) { console.log(`200 decisions: avg ${(ms / n).toFixed(1)}ms, max ${maxMs.toFixed(0)}ms, frames/decision ${(frames / n).toFixed(2)}, events/decision ${(events / n).toFixed(1)}`); process.exit(0); }
    return r;
  },
  close: (sid: number) => eng.close(sid),
};
const mem = new Map<string, string>();
const storage: Storage = { get: (k) => mem.get(k) ?? null, set: (k, v) => void mem.set(k, v), remove: (k) => void mem.delete(k) };
const opponents: Opponent[] = ['A', 'B', 'C'].map((st) => ({ name: st, icon: '', level: 'expert', style: st as any }));

const s = new GameSession({ config: { length: 'tonpu', opponents }, storage, speed: 0, miai, settings: { autoHule: true, noCall: false }, seat0: new AI() });
setInterval(() => {}, 1000);
s.start();
process.on('exit', () => console.log('wall', Date.now() - t0, 'ms'));
