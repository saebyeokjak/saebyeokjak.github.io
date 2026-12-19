/**
 * 기풍진단: 국 단위 성적을 사람 평균(대략적인 온라인 리치마작 평균)과 비교해 성향을 고른다.
 * 복기에서 쌓인 "MIAI 공격/밸런스/수비 중 누구와 같은 수를 뒀나" 도 함께 본다.
 */
import type { HistoryEntry } from './engine/session.ts';

/** 대략적인 사람 평균(참고값) */
const REF = { win: 0.215, dealin: 0.125, riichi: 0.19, call: 0.33, winValue: 6500 };

export interface StyleAgree { n: number; agree: number }
export type StyleStats = Record<'A' | 'B' | 'C', StyleAgree>;
export const STYLE_KEY = 'saebyeokjak.style';

export function loadStyleStats(): StyleStats {
  const empty = { A: { n: 0, agree: 0 }, B: { n: 0, agree: 0 }, C: { n: 0, agree: 0 } };
  try {
    return { ...empty, ...JSON.parse(localStorage.getItem(STYLE_KEY) || '{}') };
  } catch {
    return empty;
  }
}

export interface Axis { key: string; label: string; score: number; value: string; ref: string }

/** 기풍진단 단계: 10판부터 보여 주고, 40판부터 정밀 */
export const DIAG_MIN = 10;
export const DIAG_FULL = 40;

export interface Diagnosis {
  kyoku: number;
  /** 진단에 쓴 판 수 */
  games: number;
  /** 1 첫 진단(10~19판) · 2 중간(20~39판) · 3 정밀(40판~) */
  stage: 1 | 2 | 3;
  axes: Axis[];
  main: string;
  sub: string | null;
  summary: string;
  tips: string[];
  closest: { style: 'A' | 'B' | 'C'; rate: number } | null;
}

const clampRaw = (x: number) => Math.max(5, Math.min(95, Math.round(x)));
const pct = (x: number) => (x * 100).toFixed(1) + '%';

export function diagnose(history: HistoryEntry[], style: StyleStats): Diagnosis | null {
  const games = history.filter((h) => !h.practice && h.stats);
  const S = games.reduce((a, h) => {
    const s = h.stats!;
    a.kyoku += s.kyoku; a.hule += s.hule; a.huleDefen += s.huleDefen; a.dealin += s.dealin; a.lizhi += s.lizhi; a.fulou += s.fulou;
    return a;
  }, { kyoku: 0, hule: 0, huleDefen: 0, dealin: 0, lizhi: 0, fulou: 0 });
  if (games.length < DIAG_MIN || S.kyoku === 0) return null;
  // 판이 적을 땐 평균(50) 쪽으로 당겨서 조심스럽게: 10판 55% → 20판 70% → 40판부터 그대로
  const trust = 0.4 + 0.6 * Math.min(1, games.length / DIAG_FULL);
  const clamp = (x: number) => clampRaw(50 + (x - 50) * trust);

  const win = S.hule / S.kyoku, dealin = S.dealin / S.kyoku, riichi = S.lizhi / S.kyoku, call = S.fulou / S.kyoku;
  const winValue = S.hule ? S.huleDefen / S.hule : 0;
  const axes: Axis[] = [
    { key: 'atk', label: '공격', score: clamp(50 + (win / REF.win - 1) * 150), value: pct(win), ref: '화료율 ' + pct(REF.win) },
    { key: 'def', label: '수비', score: clamp(50 + (1 - dealin / REF.dealin) * 120), value: pct(dealin), ref: '방총률 ' + pct(REF.dealin) },
    { key: 'call', label: '울기', score: clamp(50 + (call / REF.call - 1) * 100), value: pct(call), ref: '후로율 ' + pct(REF.call) },
    { key: 'riichi', label: '리치', score: clamp(50 + (riichi / REF.riichi - 1) * 120), value: pct(riichi), ref: '리치율 ' + pct(REF.riichi) },
    { key: 'value', label: '타점', score: clamp(50 + (winValue / REF.winValue - 1) * 120), value: Math.round(winValue).toLocaleString(), ref: '평균 화료 ' + REF.winValue.toLocaleString() },
  ];
  const sc = (k: string) => axes.find((a) => a.key === k)!.score;

  let main = '밸런스형';
  if (sc('atk') >= 58 && sc('def') >= 58) main = '만능형';
  else if (sc('atk') >= 58 && sc('def') < 48) main = '공격형';
  else if (sc('def') >= 58 && sc('atk') < 52) main = '수비형';

  let sub: string | null = null;
  const subs = [{ k: 'call', n: '울기형' }, { k: 'riichi', n: '리치형' }, { k: 'value', n: '고타점형' }]
    .map((x) => ({ ...x, s: sc(x.k) })).sort((a, b) => b.s - a.s);
  if (subs[0].s >= 62) sub = subs[0].n;
  else if (sc('riichi') <= 40 && sc('call') <= 45) sub = '다마형';

  const DESC: Record<string, string> = {
    만능형: '많이 화료하면서도 방총은 적은, 가장 이상적인 모양이에요.',
    공격형: '화료를 잘 따내지만 그만큼 방총도 잦아요. 밀고 당기기가 관건이에요.',
    수비형: '방총이 적고 안정적이에요. 화료 기회를 조금 더 살리면 순위가 올라가요.',
    밸런스형: '공격과 수비가 고르게 평균 근처에 있어요.',
  };
  const tips: string[] = [];
  if (sc('def') < 45) tips.push('리치에 맞서 무리하게 밀 때가 많아요. ⚠ 위험패 표시를 켜고 연습 대국을 두면 감을 잡기 좋아요.');
  if (sc('atk') < 45) tips.push('화료율이 낮아요. 💡 추천을 켜고 패 효율 위주로 두어 보세요.');
  if (sc('riichi') > 70) tips.push('리치가 많은 편이에요. 좋은 대기·높은 점수면 다마로 기다리는 것도 방법이에요.');
  if (sc('call') > 70) tips.push('울기가 많아요. 역이 없는 울기, 점수가 싼 울기는 줄여 보세요.');
  if (sc('value') < 40) tips.push('화료 점수가 낮은 편이에요. 도라·적도라를 살리는 쪽으로 손을 만들어 보세요.');
  if (!tips.length) tips.push('뚜렷한 약점이 없어요. 랭크전에서 한 단계씩 올라가 보세요!');

  const ranked = (['A', 'B', 'C'] as const).filter((k) => style[k].n >= 20)
    .map((k) => ({ style: k, rate: style[k].agree / style[k].n })).sort((a, b) => b.rate - a.rate);

  return {
    kyoku: S.kyoku, games: games.length, stage: games.length >= DIAG_FULL ? 3 : games.length >= 20 ? 2 : 1, axes, main, sub,
    summary: DESC[main],
    tips,
    closest: ranked[0] ?? null,
  };
}

export const STYLE_NAME = { A: '공격', B: '밸런스', C: '수비' } as const;
