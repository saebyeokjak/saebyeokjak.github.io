/**
 * 패 소리. 녹음 파일 없이 브라우저에서 바로 합성한다(저작권 걱정 없음, 용량 0).
 * 짧은 "딱"(잡음 충격) + 패 몸통 울림 + 탁자에 닿는 낮은 소리를 섞고, 매번 조금씩 다르게 낸다.
 */

let ctx: AudioContext | null = null;
let noise: AudioBuffer | null = null;
let master: GainNode | null = null;

function audio(): AudioContext | null {
  if (ctx) return ctx;
  const AC = (window as any).AudioContext || (window as any).webkitAudioContext;
  if (!AC) return null;
  ctx = new AC() as AudioContext;
  master = ctx.createGain();
  master.gain.value = 0.7;
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 90;
  master.connect(hp).connect(ctx.destination);
  const len = Math.floor(ctx.sampleRate * 0.08);
  noise = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return ctx;
}

/** 휴대폰은 사용자가 화면을 한 번 만진 뒤에야 소리를 낼 수 있다 */
export function unlockAudio() {
  const c = audio();
  if (c && c.state === 'suspended') c.resume();
}

const vary = (x: number, r: number) => x * (1 + (Math.random() * 2 - 1) * r);

function clack(at: number, loud = 1, pitch = 1) {
  const c = ctx!;
  const out = c.createGain();
  out.gain.value = vary(loud, 0.12);
  out.connect(master!);

  // 1) 딱: 짧은 잡음 충격
  const n = c.createBufferSource();
  n.buffer = noise;
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = vary(2600 * pitch, 0.12);
  bp.Q.value = 1.1;
  const ng = c.createGain();
  ng.gain.setValueAtTime(0.0001, at);
  ng.gain.exponentialRampToValueAtTime(0.9, at + 0.0015);
  ng.gain.exponentialRampToValueAtTime(0.0008, at + 0.04);
  n.connect(bp).connect(ng).connect(out);
  n.start(at);
  n.stop(at + 0.06);

  // 2) 패 몸통 울림: 높이가 살짝 내려가며 빨리 사라진다
  const o = c.createOscillator();
  o.type = 'triangle';
  const f0 = vary(1350 * pitch, 0.08);
  o.frequency.setValueAtTime(f0, at);
  o.frequency.exponentialRampToValueAtTime(f0 * 0.72, at + 0.05);
  const og = c.createGain();
  og.gain.setValueAtTime(0.0001, at);
  og.gain.exponentialRampToValueAtTime(0.32, at + 0.002);
  og.gain.exponentialRampToValueAtTime(0.0006, at + 0.07);
  o.connect(og).connect(out);
  o.start(at);
  o.stop(at + 0.09);

  // 3) 탁자에 닿는 낮은 소리
  const t = c.createOscillator();
  t.type = 'sine';
  t.frequency.setValueAtTime(vary(190, 0.1), at);
  t.frequency.exponentialRampToValueAtTime(110, at + 0.06);
  const tg = c.createGain();
  tg.gain.setValueAtTime(0.0001, at);
  tg.gain.exponentialRampToValueAtTime(0.35, at + 0.003);
  tg.gain.exponentialRampToValueAtTime(0.0006, at + 0.08);
  t.connect(tg).connect(out);
  t.start(at);
  t.stop(at + 0.1);
}

function chime(at: number, freq: number, len: number) {
  const c = ctx!;
  for (const [type, mul, vol] of [['triangle', 1, 0.28], ['sine', 2, 0.08]] as const) {
    const o = c.createOscillator();
    o.type = type;
    o.frequency.value = freq * mul;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(vol, at + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0005, at + len);
    o.connect(g).connect(master!);
    o.start(at);
    o.stop(at + len + 0.05);
  }
}

export type SoundKind = 'discard' | 'riichi' | 'call' | 'draw' | 'rankup';

export function playSound(kind: SoundKind) {
  const c = audio();
  if (!c || c.state !== 'running') return;
  const now = c.currentTime + 0.005;
  switch (kind) {
    case 'discard':
      clack(now, 1, 1);
      break;
    case 'riichi':
      // 패를 세게 놓고 곧이어 리치봉을 놓는 소리
      clack(now, 1.25, 0.92);
      clack(now + 0.16, 0.45, 1.6);
      break;
    case 'call':
      // 패를 펼쳐 놓는 두세 번의 짧은 소리
      clack(now, 0.7, 1.05);
      clack(now + 0.07, 0.6, 1.1);
      clack(now + 0.13, 0.55, 1.0);
      break;
    case 'draw':
      clack(now, 0.22, 1.4);
      break;
    case 'rankup':
      // 도-미-솔-도 짧은 팡파레
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => chime(now + i * 0.12, f, i === 3 ? 0.9 : 0.5));
      break;
  }
}
