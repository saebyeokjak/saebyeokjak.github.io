/**
 * MIAI 후보(둘 수 있는 수와 확률)를 다루는 도우미: 추천 화면·복기·실수 노트가 같이 쓴다.
 */
import { sameDecision } from './engine/stats.ts';

export type Reply = Record<string, string> | undefined;

export interface Cand {
  reply: Reply;
  prob: number;
}

/** 같은 수(쯔모기리와 손에서 낸 같은 패)를 합쳐 확률 높은 순으로 */
export function mergeCands(list: Cand[]): Cand[] {
  const key = (r: Reply) => JSON.stringify(r?.dapai ? { dapai: r.dapai.replace('_', '') } : r ?? {});
  const merged = new Map<string, Cand>();
  for (const c of list) {
    const k = key(c.reply);
    const m = merged.get(k);
    if (m) m.prob += c.prob;
    else merged.set(k, { reply: c.reply, prob: c.prob });
  }
  return [...merged.values()].sort((a, b) => b.prob - a.prob);
}

/** 상위 n 개(첫째 말고는 1% 미만을 뺀다) */
export const topOf = (list: Cand[], n = 3) => list.filter((c, i) => i === 0 || c.prob >= 0.01).slice(0, n);

/** 이 수를 MIAI 가 몇 % 로 봤는지 (후보에 없으면 0) */
export function probOf(list: Cand[], r: Reply): number {
  return list.filter((c) => sameDecision(c.reply, r)).reduce((a, c) => a + c.prob, 0);
}
