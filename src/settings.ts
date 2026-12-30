import type { PlaySettings } from './engine/human.ts';
import type { GameLength } from './engine/rules.ts';
import { DEFAULT_SEAT, type SeatSetup } from './opponents.ts';

export interface AppSettings extends PlaySettings {
  /** 한 번 탭으로 바로 버리기 (끄면 두 번 탭) */
  oneTap: boolean;
  speed: 'normal' | 'fast';
  /** 패 모서리에 숫자(동·남… 포함) 표시 */
  tileCorners: boolean;
  lastLength: GameLength;
  /** 상대 설정(하가·대면·상가) */
  seats: SeatSetup[];
  /** 랜덤 상대의 정체를 대국 중에도 보기 (끄면 대국이 끝난 뒤 공개) */
  revealRandom: boolean;
  /** 패 내는 소리 */
  sound: boolean;
  /** 추천 보기(연습). 켠 채 둔 대국은 전적에서 따로 센다 */
  hints: boolean;
  /** 손패가 몇 샹텐인지 보기 */
  showShanten: boolean;
  /** 쯔모기리한 버림패를 어둡게 */
  showTsumogiri: boolean;
  /** 대기 패널에 화료 점수 보기 */
  showScore: boolean;
  /** 손패에 위험도 보기(연습) */
  showDanger: boolean;
  /** 텐파이면 지금 대기 상태(대기패·후리텐·역 없음)를 늘 띄운다 */
  showWaits: boolean;
  /** 화면 방향: 자동(기기 회전) / 세로 고정 / 가로 고정 */
  orientation: 'auto' | 'portrait' | 'landscape';
  /** 세로 화면에서 손패를 바닥에서 얼마나 띄울까 (0 낮게, 1 보통, 2 높게) */
  handLift: 0 | 1 | 2;
  /** 패 크기 (0 작게, 1 보통, 2 크게) */
  tileSize: 0 | 1 | 2;
  /** 무르기 버튼 보기(쓰면 연습 대국으로 기록) */
  undoButton: boolean;
  /** 손패 자동 정렬 (끄면 뽑은 패가 정렬되지 않고 손패 끝에 남는다) */
  autoSort: boolean;
  /** 대국 중 AI 일치율·악수율 보기 (랭크전 포함) */
  showRating: boolean;
  /** 대국 중 상대 수준·성향(타입) 보기 */
  showOppInfo: boolean;
}

const KEY = 'saebyeokjak.settings';
/** 자동 정렬을 한 번 모두 켜 줬는가 (대국 화면의 버튼을 없앨 때, 꺼 둔 채로 남지 않도록) */
const SORT_KEY = 'saebyeokjak.sortOn';

const DEFAULTS: AppSettings = {
  autoHule: false,
  noCall: false,
  oneTap: false,
  speed: 'normal',
  tileCorners: false,
  lastLength: 'hanchan',
  seats: [DEFAULT_SEAT, DEFAULT_SEAT, DEFAULT_SEAT],
  revealRandom: false,
  sound: true,
  hints: false,
  showShanten: false,
  showTsumogiri: true,
  showScore: false,
  showDanger: false,
  showWaits: true,
  orientation: 'auto',
  handLift: 1,
  tileSize: 1,
  undoButton: true,
  autoSort: true,
  showRating: false,
  showOppInfo: false,
};

export function loadSettings(): AppSettings {
  try {
    const s = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
    if (!localStorage.getItem(SORT_KEY)) {
      s.autoSort = true;
      saveSettings(s);
      localStorage.setItem(SORT_KEY, '1');
    }
    if (!Array.isArray(s.seats) || s.seats.length !== 3) s.seats = DEFAULTS.seats;
    s.seats = s.seats.map((x: SeatSetup) => ({ ...DEFAULT_SEAT, ...x }));
    return s;
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(s: AppSettings) {
  localStorage.setItem(KEY, JSON.stringify(s));
}

/** 엔진의 기본 대기(speed × 200ms). AI 생각 시간은 따로 더해진다. */
export const speedValue = (s: AppSettings) => (s.speed === 'fast' ? 0.6 : 1.2);
