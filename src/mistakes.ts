/**
 * 실수 노트: 복기에서 MIAI 와 크게 다르게 버린 장면을 모아 "무엇을 버릴까(나니키루)" 문제로 만든다.
 * 문제마다 그 장면의 손패·도라·자리·순목·리치 상대와 세 성향의 답을 담아 두어, 기록이 지워져도 풀 수 있다.
 */
import type { HistoryEntry } from './engine/session.ts';
import { boardAt, myWind, type Bot, type ReviewData } from './review.ts';

export interface Mistake {
  id: string;
  at: number;
  /** 14장 손패(쯔모 포함, 부로는 쉼표 뒤) */
  hand: string;
  dora: string[];
  bakaze: number;
  jushu: number;
  seatWind: number;
  /** 몇 순째 */
  jun: number;
  /** 리치한 상대: 1 하가 · 2 대면 · 3 상가 */
  riichi: number[];
  /** 그때 내가 버린 패 (kobalab 표기, '_' 쯔모기리 '*' 리치) */
  mine: string;
  picks: Partial<Record<Bot, { dapai: string; prob: number }>>;
  /** 밸런스가 본 상위 후보 */
  alts: { text: string; prob: number }[];
  added: number;
  tries: number;
  right: number;
}

export const MISTAKE_KEY = 'saebyeokjak.mistakes';
const MAX = 300;

/** 패만 비교(쯔모기리·리치 표시와 빨간 5 는 무시) */
export const tileOnly = (x: string) => x.replace(/[_*]/g, '').replace(/^([mps])0/, '$15').slice(0, 2);

export function loadMistakes(): Mistake[] {
  try {
    return JSON.parse(localStorage.getItem(MISTAKE_KEY) || '[]');
  } catch {
    return [];
  }
}

export function saveMistakes(list: Mistake[]) {
  localStorage.setItem(MISTAKE_KEY, JSON.stringify(list));
}

/** 복기 결과에서 실수 장면 뽑기 */
export function collectMistakes(paipu: any, data: ReviewData, entry: HistoryEntry): Mistake[] {
  const out: Mistake[] = [];
  for (const p of data.points) {
    if (p.kind !== 'turn' || !p.mine?.dapai) continue;
    const B = p.bots.B;
    if (!B?.reply?.dapai) continue;
    const mine = tileOnly(p.mine.dapai);
    if (tileOnly(B.reply.dapai) === mine) continue;
    const allDiffer = (['A', 'B', 'C'] as Bot[]).every((b) => {
      const d = p.bots[b]?.reply?.dapai;
      return !d || tileOnly(d) !== mine;
    });
    if (!allDiffer && B.prob < 0.55) continue;

    const board = boardAt(paipu, p.k, p.i);
    const me = myWind(paipu, p.k);
    const kyoku = paipu.log[p.k];
    let jun = 1;
    for (let j = 1; j < p.i; j++) if (kyoku[j].dapai?.l === me) jun++;
    const riichi = [1, 2, 3].filter((rel) => board.shoupai[(me + rel) % 4]?.lizhi);
    const picks: Mistake['picks'] = {};
    for (const b of ['A', 'B', 'C'] as Bot[]) {
      const r = p.bots[b];
      if (r?.reply?.dapai) picks[b] = { dapai: r.reply.dapai, prob: r.prob };
    }
    out.push({
      id: `${entry.at}:${p.k}:${p.i}`,
      at: entry.at,
      hand: board.shoupai[me].toString(),
      dora: [...(board.shan?.baopai ?? [])],
      bakaze: board.zhuangfeng,
      jushu: board.jushu,
      seatWind: me,
      jun,
      riichi,
      mine: p.mine.dapai,
      picks,
      alts: B.alts,
      added: Date.now(),
      tries: 0,
      right: 0,
    });
  }
  return out;
}

/** 노트에 더한다(같은 장면은 한 번만). 새로 들어간 수를 돌려준다 */
export function addMistakes(list: Mistake[]): number {
  const cur = loadMistakes();
  const have = new Set(cur.map((m) => m.id));
  const fresh = list.filter((m) => !have.has(m.id));
  if (!fresh.length) return 0;
  let all = [...cur, ...fresh];
  if (all.length > MAX) {
    // 많이 맞힌 것부터 덜어 낸다
    all = all.sort((a, b) => b.right - a.right || a.added - b.added).slice(all.length - MAX);
  }
  saveMistakes(all);
  return fresh.length;
}

export function recordTry(id: string, correct: boolean) {
  const list = loadMistakes();
  const m = list.find((x) => x.id === id);
  if (!m) return;
  m.tries++;
  if (correct) m.right++;
  saveMistakes(list);
}

export function removeMistake(id: string) {
  saveMistakes(loadMistakes().filter((m) => m.id !== id));
}

/** 풀 순서: 덜 맞힌 문제 먼저, 그다음 최근 것 */
export function quizOrder(list: Mistake[]): Mistake[] {
  return [...list].sort((a, b) => (a.right / (a.tries || 1)) - (b.right / (b.tries || 1)) || a.tries - b.tries || b.added - a.added);
}
