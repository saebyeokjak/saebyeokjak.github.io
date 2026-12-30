/**
 * 랭크전 단위. 작혼 4인 단위전과 같은 숫자를 쓴다(초심~작성 각 1·2·3, 그 위 혼천).
 * 판 포인트 = (최종 점수 − 25,000) ÷ 1,000 을 올림 + 순위 점수(우마 +15/+5/−5/−15 포함).
 * 1~3위의 순위 점수는 방, 4위는 단위마다 다르다. 상대가 단위로 정해지므로 방도 단위로 정한다:
 *   초심 동 · 작사 은 · 작걸 금 · 작호 옥 · 작성 왕좌 (그 단위가 들어갈 수 있는 가장 높은 방)
 * 승단·강등하면 새 단계의 시작 포인트에서 다시 시작한다. 0 미만이면 강등, 초심 전체와 작사1 은 강등 없음.
 * 혼천은 포인트 대신 혼주: 점수와 상관없이 순위로만 오르내리고, 10에서 시작해 20이면 Lv 업, 0 미만이면 Lv 다운.
 * 출처(2026-12 확인): https://mahjongsoul.info/how_to_enjoy1/ , https://game8.jp/jantama/631616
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
  /** 이 단계에 올라오거나 떨어졌을 때 시작하는 포인트 */
  start: number;
  /** 승단에 필요한 포인트 (혼천은 Lv 업에 필요한 혼주) */
  need: number;
}

/** [시작 포인트, 승단 포인트] */
const TABLE: Record<Tier, [number, number][]> = {
  초심: [[0, 20], [0, 80], [0, 200]],
  작사: [[300, 600], [400, 800], [500, 1000]],
  작걸: [[600, 1200], [700, 1400], [1000, 2000]],
  작호: [[1400, 2800], [1600, 3200], [1800, 3600]],
  작성: [[2000, 4000], [3000, 6000], [4500, 9000]],
  혼천: [[10, 20]],
};

export const STEPS: RankStep[] = TIERS.flatMap((tier) =>
  TABLE[tier].map(([start, need], i): RankStep => ({ tier, sub: tier === '혼천' ? 0 : i + 1, start, need })),
);
export const TOP = STEPS.length - 1;

/** 1~3위 순위 점수(우마 포함). 혼천은 혼주 [1위, 2위, 3위, 4위] */
const PLACE: Record<GameLength, Record<Tier, number[]>> = {
  hanchan: {
    초심: [35, 15, -5], 작사: [55, 25, -5], 작걸: [95, 45, -5], 작호: [125, 60, -5], 작성: [135, 65, -5],
    혼천: [0.5, 0.2, -0.2, -0.5],
  },
  tonpu: {
    초심: [25, 10, -5], 작사: [35, 15, -5], 작걸: [55, 25, -5], 작호: [70, 35, -5], 작성: [75, 35, -5],
    혼천: [0.3, 0.1, -0.1, -0.3],
  },
};
/** 4위 순위 점수(우마 포함), 초심1 ~ 작성3 */
const LAST: Record<GameLength, number[]> = {
  hanchan: [-15, -15, -15, -35, -55, -75, -95, -115, -135, -180, -195, -210, -225, -240, -255],
  tonpu: [-15, -15, -15, -25, -35, -45, -55, -65, -75, -95, -105, -115, -125, -135, -145],
};
/** 그 단계의 순위 점수 [1위, 2위, 3위, 4위] */
export const placePoints = (i: number, length: GameLength): number[] => {
  const p = PLACE[length][STEPS[i].tier];
  return i === TOP ? p : [...p, LAST[length][i]];
};

const MAX_LV = 20;
export const startPts = (i: number) => STEPS[i].start;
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
  /** 혼천 Lv (혼천일 때만) */
  lv?: number;
  /** 포인트 체계 버전. 없으면 작혼식으로 바꾸기 전 저장 */
  v?: number;
}

export const RANK_KEY = 'saebyeokjak.rank';
/** 새로 시작: 고른 단위의 시작 포인트부터 */
export const newRank = (i = 0): RankState => ({ i, pts: startPts(i), games: 0, peak: i, ...(i === TOP && { lv: 1 }), v: 2 });

/** 작혼식으로 바꾸기 전의 승단 포인트 */
const OLD_NEED = [40, 60, 80, 120, 160, 200, 280, 320, 360, 440, 500, 560, 700, 800, 900, 300];

/** 예전 포인트를 작혼식으로: 단위는 그대로, 승단까지 채운 비율도 그대로 */
function migrate(r: RankState): RankState {
  if ((r.v ?? 1) >= 2) return r;
  const old = OLD_NEED[r.i];
  const { need } = STEPS[r.i];
  if (r.i === TOP) {
    const lv = Math.min(MAX_LV, 1 + Math.floor(r.pts / old));
    return { ...r, lv, pts: Math.round(((r.pts % old) / old) * need * 10) / 10, v: 2 };
  }
  // 한 판도 안 뒀으면 그 단위의 시작 포인트
  const pts = r.games ? Math.min(need - 1, Math.round((r.pts / old) * need)) : startPts(r.i);
  return { ...r, pts, v: 2 };
}

export function loadRank(get: (k: string) => string | null): RankState {
  try {
    const r = JSON.parse(get(RANK_KEY) || 'null');
    if (r && typeof r.i === 'number' && STEPS[r.i]) return migrate({ games: 0, peak: r.i, pts: 0, ...r });
  } catch {
    /* 깨진 값이면 처음부터 */
  }
  return newRank();
}

/** 한 판의 랭크 포인트 (혼천은 혼주) */
export function gamePoints(i: number, place: number, finalScore: number, length: GameLength): number {
  const p = placePoints(i, length)[place - 1];
  return i === TOP ? p : Math.ceil((finalScore - 25000) / 1000) + p;
}

const UMA = [15, 5, -5, -15];
/** 결과 창의 우마 포함 점수. 작혼처럼 25,000점 기준 (엔진이 주는 point 는 30,000점 반환 기준이라 쓰지 않는다) */
export const umaPoint = (place: number, finalScore: number) => (finalScore - 25000) / 1000 + UMA[place - 1];

export interface RankChange {
  before: { i: number; pts: number };
  after: { i: number; pts: number; lv?: number };
  delta: number;
  promoted: boolean;
  demoted: boolean;
}

/** 판 결과를 단위에 반영한다 */
export function applyGame(r: RankState, place: number, finalScore: number, length: GameLength): { state: RankState; change: RankChange } {
  const delta = gamePoints(r.i, place, finalScore, length);
  let i = r.i;
  let pts = Math.round((r.pts + delta) * 10) / 10;
  let lv = r.lv ?? 1;
  let promoted = false, demoted = false;
  if (i === TOP) {
    if (pts >= STEPS[TOP].need) {
      pts = lv < MAX_LV ? startPts(TOP) : STEPS[TOP].need;
      lv = Math.min(MAX_LV, lv + 1);
    } else if (pts < 0 && lv > 1) {
      lv--;
      pts = startPts(TOP);
    } else if (pts < 0) {
      i = TOP - 1;
      pts = startPts(i);
      demoted = true;
    }
  } else if (pts >= STEPS[i].need) {
    i++;
    lv = 1;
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
  const top = i === TOP ? { lv } : {};
  const { lv: _, ...rest } = r;
  const state: RankState = { ...rest, i, pts, ...top, games: r.games + 1, peak: Math.max(r.peak, i) };
  return { state, change: { before: { i: r.i, pts: r.pts }, after: { i, pts, ...top }, delta, promoted, demoted } };
}

/** 혼천 Lv (혼천이 아니면 0) */
export const celestialLv = (r: { i: number; lv?: number }) => (r.i === TOP ? r.lv ?? 1 : 0);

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
