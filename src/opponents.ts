/**
 * 상대 설정: 자리마다 실력·실수·성향·버릇·강도를 고르거나 랜덤으로 둔다.
 * 대국을 시작할 때 랜덤을 실제 값으로 정하고, 랜덤이었던 항목은 기억해 두었다가 가린다.
 */
import type { Habit } from './ai/miai-player.ts';
import type { Level, Opponent, OpponentField, Style } from './engine/session.ts';

export type R<T> = T | 'random';

export interface SeatSetup {
  level: R<Level>;
  mistake: R<1 | 2 | 3>;
  style: R<Style>;
  habit: R<Habit>;
  power: R<1 | 2 | 3>;
  /** 초보 리치 수비 (없으면 강 = kobalab 그대로) */
  guard?: R<1 | 2 | 3>;
}

export const DEFAULT_SEAT: SeatSetup = { level: 'beginner', mistake: 2, style: 'B', habit: 'none', power: 2 };

export const LEVELS: Level[] = ['intro', 'beginner', 'mid', 'expert'];
export const STYLES: Style[] = ['A', 'B', 'C'];
export const HABITS: Habit[] = ['none', 'naki', 'riichi', 'dama', 'value'];
export const POWERS = [1, 2, 3] as const;
export const MISTAKES = [1, 2, 3] as const;

export const LEVEL_LABEL: Record<Level, string> = { intro: '입문', beginner: '초보', mid: '중급', expert: '고수' };
export const LEVEL_DESC: Record<Level, string> = {
  intro: '패 효율만 봐요. 울지도 오리지도 않아요.',
  beginner: '기본기가 있는 kobalab AI.',
  mid: 'MIAI가 가끔 실수해요.',
  expert: 'MIAI 그대로. 진짜 강한 상대.',
};
export const STYLE_LABEL: Record<Style, string> = { A: '공격', B: '밸런스', C: '수비' };
export const HABIT_LABEL: Record<Habit, string> = { none: '없음', naki: '울기', riichi: '리치', dama: '다마', value: '고타점' };
export const POWER_LABEL = { 1: '약', 2: '중', 3: '강' } as const;
export const MISTAKE_LABEL = { 1: '많음', 2: '보통', 3: '적음' } as const;
export const GUARDS = [1, 2, 3] as const;
export const GUARD_LABEL = { 1: '약', 2: '보통', 3: '강' } as const;

const NAME_POOL: { name: string; icon: string }[] = [
  { name: '졸린 부엉이', icon: '🦉' },
  { name: '새벽 고양이', icon: '🐱' },
  { name: '야식 요정', icon: '🍜' },
  { name: '잠꾸러기 판다', icon: '🐼' },
  { name: '별빛 토끼', icon: '🐰' },
  { name: '밤샘 여우', icon: '🦊' },
  { name: '달맞이 펭귄', icon: '🐧' },
  { name: '불면 다람쥐', icon: '🐿️' },
  { name: '첫차 기다리는 곰', icon: '🐻' },
  { name: '편의점 너구리', icon: '🦝' },
  { name: '커피 세 잔 개구리', icon: '🐸' },
  { name: '알람 끈 햄스터', icon: '🐹' },
];

const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(Math.random() * arr.length)];

export const hasRandom = (s: SeatSetup) => Object.values(s).includes('random');

/** 설정을 실제 상대로 정한다. prev 를 주면 랜덤이 없는 자리는 이전 상대를 그대로 둔다(무한 대국 다음 판). */
export function resolveSeats(setups: SeatSetup[], prev?: Opponent[]): Opponent[] {
  const keep = (i: number) => prev?.[i] && !hasRandom(setups[i]);
  const pool = NAME_POOL.filter((p) => !setups.some((_, i) => keep(i) && prev![i].name === p.name));
  return setups.map((s, i) => {
    if (keep(i)) return prev![i];
    const hidden: OpponentField[] = [];
    const take = <T,>(field: OpponentField, v: R<T>, all: readonly T[]): T => {
      if (v !== 'random') return v;
      hidden.push(field);
      return pick(all);
    };
    const [who] = pool.splice(Math.floor(Math.random() * pool.length), 1);
    const level = take('level', s.level, LEVELS);
    const o: Opponent = { ...who, level };
    if (level === 'mid') o.mistake = take('mistake', s.level === 'random' ? 'random' : s.mistake, MISTAKES);
    if (level === 'beginner') {
      const g = take('guard', s.level === 'random' ? 'random' : s.guard ?? 3, GUARDS);
      if (g < 3) o.guard = g;
    }
    if (level === 'mid' || level === 'expert') {
      const any = s.level === 'random';
      o.style = take('style', any ? 'random' : s.style, STYLES);
      o.habit = take('habit', any ? 'random' : s.habit, HABITS);
      if (o.habit !== 'none') o.power = take('power', any ? 'random' : s.power, POWERS);
    }
    if (hidden.length) o.hidden = hidden;
    return o;
  });
}

/** 상대 정보 꼬리표. reveal 이 거짓이면 랜덤으로 정해진 항목은 ? 로 가린다 */
export function opponentTags(o: Opponent, reveal: boolean): string[] {
  const h = (f: OpponentField) => !reveal && o.hidden?.includes(f);
  if (h('level')) return ['?'];
  const tags = [LEVEL_LABEL[o.level]];
  if (o.level === 'mid') tags.push(h('mistake') ? '실수 ?' : '실수 ' + MISTAKE_LABEL[o.mistake ?? 2]);
  if (o.level === 'beginner' && (o.guard || h('guard'))) tags.push(h('guard') ? '수비 ?' : '수비 ' + GUARD_LABEL[o.guard ?? 3]);
  if (o.level === 'mid' || o.level === 'expert') {
    tags.push(h('style') ? '성향 ?' : STYLE_LABEL[o.style ?? 'B']);
    if (h('habit')) tags.push('버릇 ?');
    else if (o.habit && o.habit !== 'none') {
      tags.push(HABIT_LABEL[o.habit] + (h('power') ? '·?' : '·' + POWER_LABEL[o.power ?? 2]));
    }
  }
  return tags;
}

/** 설정 화면 요약 한 줄 */
export function setupSummary(s: SeatSetup): string {
  const r = (v: unknown, label: string) => (v === 'random' ? '🎲' : label);
  if (s.level === 'random') return '🎲 전부 랜덤';
  const parts = [LEVEL_LABEL[s.level]];
  if (s.level === 'mid') parts.push('실수 ' + r(s.mistake, MISTAKE_LABEL[s.mistake as 1]));
  if (s.level === 'beginner' && s.guard && s.guard !== 3) parts.push('리치 수비 ' + r(s.guard, GUARD_LABEL[s.guard as 1]));
  if (s.level === 'mid' || s.level === 'expert') {
    parts.push(r(s.style, STYLE_LABEL[s.style as Style]));
    if (s.habit === 'random') parts.push('버릇 🎲');
    else if (s.habit !== 'none') parts.push(HABIT_LABEL[s.habit] + '·' + r(s.power, POWER_LABEL[s.power as 1]));
  }
  return parts.join(' · ');
}
