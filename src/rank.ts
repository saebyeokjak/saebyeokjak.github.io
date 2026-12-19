/**
 * 랭크전 단위. 작혼과 같은 구조(초심~작성 각 1·2·3, 그 위 혼천)지만 포인트는 더 완만하게.
 * 판 포인트 = (최종 점수 − 25,000) ÷ 1,000 + 순위 보너스. 동풍전은 순위 보너스 절반.
 * 승단·강등하면 새 단계의 시작 포인트(필요 포인트의 절반)에서 다시 시작한다.
 * 초심은 강등 없음, 작사1 에서 초심으로는 떨어지지 않는다.
 * 숫자를 바꾸려면 이 파일의 표만 고치면 된다.
 */
import type { GameLength } from './engine/rules.ts';
import type { Level, Opponent, Style } from './engine/session.ts';
import { resolveSeats, DEFAULT_SEAT, type SeatSetup } from './opponents.ts';

export const TIERS = ['초심', '작사', '작걸', '작호', '작성', '혼천'] as const;
export type Tier = (typeof TIERS)[number];

export interface RankStep {
  tier: Tier;
  /** 1·2·3 (혼천은 0) */
  sub: number;
  /** 승단에 필요한 포인트 (혼천은 혼천 Lv 하나에 필요한 포인트) */
  need: number;
}

const NEED: Record<Tier, number[]> = {
  초심: [40, 60, 80],
  작사: [120, 160, 200],
  작걸: [280, 320, 360],
  작호: [440, 500, 560],
  작성: [700, 800, 900],
  혼천: [300],
};

export const STEPS: RankStep[] = TIERS.flatMap((tier): RankStep[] =>
  tier === '혼천' ? [{ tier, sub: 0, need: NEED.혼천[0] }] : NEED[tier].map((need, i) => ({ tier, sub: i + 1, need })),
);
export const TOP = STEPS.length - 1;

/** 반장전 순위 보너스 [1위, 2위, 3위, 4위] */
const BONUS: Record<Tier, number[]> = {
  초심: [30, 15, 5, 0],
  작사: [35, 15, 0, -10],
  작걸: [40, 20, 0, -30],
  // 위로 갈수록 평균 성적이면 제자리(작성) 또는 조금씩 내려간다(혼천): 혼천은 잘 둬야 버틴다
  작호: [45, 20, 0, -55],
  작성: [50, 20, 0, -75],
  혼천: [55, 20, 0, -90],
};

export const startPts = (i: number) => (i === TOP ? 0 : Math.floor(STEPS[i].need / 2));
export const stepName = (i: number) => (STEPS[i].sub ? `${STEPS[i].tier} ${STEPS[i].sub}` : STEPS[i].tier);
export const tierIndex = (i: number) => TIERS.indexOf(STEPS[i].tier);

export interface RankState {
  /** STEPS 의 위치 */
  i: number;
  pts: number;
  /** 랭크전 판 수 */
  games: number;
  /** 도달한 가장 높은 단계 */
  peak: number;
}

export const RANK_KEY = 'saebyeokjak.rank';
/** 새로 시작: 초심 1 은 0점부터, 다른 단위를 골라 시작하면 그 단위의 시작 포인트(절반)부터 */
export const newRank = (i = 0): RankState => ({ i, pts: i === 0 ? 0 : startPts(i), games: 0, peak: i });

export function loadRank(get: (k: string) => string | null): RankState {
  try {
    const r = JSON.parse(get(RANK_KEY) || 'null');
    if (r && typeof r.i === 'number' && STEPS[r.i]) {
      // 예전 기본값(초심 1 · 20점 · 0판)은 새 기본값(0점)으로
      if (r.i === 0 && r.games === 0 && r.pts === startPts(0)) r.pts = 0;
      return { ...newRank(r.i), ...r };
    }
  } catch {
    /* 깨진 값이면 처음부터 */
  }
  return newRank();
}

/** 한 판의 랭크 포인트 */
export function gamePoints(i: number, place: number, finalScore: number, length: GameLength): number {
  const bonus = BONUS[STEPS[i].tier][place - 1];
  const b = length === 'tonpu' ? bonus / 2 : bonus;
  return Math.round((finalScore - 25000) / 1000 + b);
}

export interface RankChange {
  before: { i: number; pts: number };
  after: { i: number; pts: number };
  delta: number;
  promoted: boolean;
  demoted: boolean;
}

/** 판 결과를 단위에 반영한다 */
export function applyGame(r: RankState, place: number, finalScore: number, length: GameLength): { state: RankState; change: RankChange } {
  const delta = gamePoints(r.i, place, finalScore, length);
  let i = r.i;
  let pts = r.pts + delta;
  let promoted = false, demoted = false;
  if (i === TOP) {
    if (pts < 0) {
      i = TOP - 1;
      pts = startPts(i);
      demoted = true;
    }
  } else if (pts >= STEPS[i].need) {
    i++;
    pts = startPts(i);
    promoted = true;
  } else if (pts < 0) {
    // 초심 전체와 작사1 은 아래로 떨어지지 않는다
    const floor = STEPS.findIndex((s) => s.tier === '작사');
    if (i <= floor) pts = 0;
    else {
      i--;
      pts = startPts(i);
      demoted = true;
    }
  }
  const state = { ...r, i, pts, games: r.games + 1, peak: Math.max(r.peak, i) };
  return { state, change: { before: { i: r.i, pts: r.pts }, after: { i, pts }, delta, promoted, demoted } };
}

/** 혼천 Lv (혼천 포인트가 쌓일수록) */
export const celestialLv = (r: RankState) => (r.i === TOP ? 1 + Math.floor(r.pts / STEPS[TOP].need) : 0);

/**
 * 단계별 상대: 한 단계 오를 때마다 조금씩 세진다.
 * i=입문, b=초보, w/v=초보(리치 수비 약/보통), 1/2/3=중급(실수 많음/보통/적음), e=고수
 */
const LINEUP = [
  'iii', 'iii', 'iiw',
  'iww', 'wwv', 'wvb',
  'vbb', 'bb1', 'b11',
  '122', '222', '223',
  '233', '33e', '3ee',
  'eee',
];

/** 단계별 상대 구성을 짧게: 입문·초보·중급-(실수 많음)·중급·중급+(실수 적음)·고수 */
const LINEUP_SHORT: Record<string, string> = { i: '입문', w: '초보(수비 약)', v: '초보(수비 보통)', b: '초보', '1': '중급-', '2': '중급', '3': '중급+', e: '고수' };
export const lineupText = (i: number) => LINEUP[i].split('').map((c) => LINEUP_SHORT[c]).join('·');

export function rankedOpponents(i: number): Opponent[] {
  return resolveSeats(lineupSeats(i));
}

/** 그 단계 랭크전과 같은 상대 세 자리 (자유 대국에서도 고를 수 있게) */
export function lineupSeats(i: number): SeatSetup[] {
  const styles: Style[] = ['A', 'B', 'C'];
  const seat = (c: string): SeatSetup => {
    const level: Level = c === 'i' ? 'intro' : 'bwv'.includes(c) ? 'beginner' : c === 'e' ? 'expert' : 'mid';
    return {
      ...DEFAULT_SEAT,
      level,
      guard: c === 'w' ? 1 : c === 'v' ? 2 : 3,
      mistake: c === '1' ? 1 : c === '2' ? 2 : 3,
      // 중급·고수는 성향만 랜덤(공개), 버릇은 없음
      style: styles[Math.floor(Math.random() * 3)],
      habit: 'none',
    };
  };
  // 자리 배치도 섞는다
  return LINEUP[i].split('').map(seat).sort(() => Math.random() - 0.5);
}

/** 배지 색 구분용 */
export const tierClass = (i: number) => 'tier-' + tierIndex(i);
