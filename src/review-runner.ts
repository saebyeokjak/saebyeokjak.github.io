/**
 * 복기 분석을 한 곳에서: 저장된 결과가 있으면 쓰고, 없으면 MIAI 로 분석해 저장한다.
 * 처음 분석한 대국은 기풍진단(성향 일치)에 더하고, 실수 장면은 실수 노트에 넣는다.
 */
import type { HistoryEntry } from './engine/session.ts';
import { loadPaipu, loadReview, saveReview } from './engine/paipu-store.ts';
import { miaiHost } from './ai/miai-host.ts';
import { analyzeGame, agreement, botsIn, BOTS, type Bot, type ReviewData } from './review.ts';
import { loadStyleStats, STYLE_KEY } from './diagnosis.ts';
import { addMistakes, collectMistakes } from './mistakes.ts';

const REVIEWED_KEY = 'saebyeokjak.reviewed';

export async function cachedReview(entry: HistoryEntry): Promise<{ paipu: any; data: ReviewData | null } | null> {
  const paipu = await loadPaipu(entry.at);
  if (!paipu) return null;
  const cached = await loadReview(entry.at);
  const data = cached?.v === 1 ? (cached as ReviewData) : null;
  if (data) addMistakes(collectMistakes(paipu, data, entry));
  return { paipu, data };
}

/**
 * 분석해서 저장한다. want: 있어야 할 성향(기본 셋 다). 이미 분석해 둔 성향은 다시 하지 않고 이어 붙인다.
 * 밸런스만 빠르게 분석해 두었다가 나중에 공격·수비를 더할 수 있다.
 */
export async function runReview(entry: HistoryEntry, paipu: any, onProgress?: (x: number) => void, want: Bot[] = BOTS): Promise<ReviewData> {
  const cached = await loadReview(entry.at).catch(() => null);
  const base = cached?.v === 1 ? (cached as ReviewData) : null;
  const missing = want.filter((b) => !base || !botsIn(base).includes(b));
  if (base && !missing.length) return base;
  await miaiHost.load();
  const data = await analyzeGame(paipu, entry.length, miaiHost, onProgress, { bots: missing, base: base ?? undefined });
  await saveReview(entry.at, data).catch(() => {});
  // 기풍진단: 성향마다 한 판에 한 번만 더한다 (예전 기록은 숫자 = 세 성향 모두 더함)
  const done: (number | string)[] = JSON.parse(localStorage.getItem(REVIEWED_KEY) || '[]');
  const fresh = missing.filter((b) => !done.includes(entry.at) && !done.includes(entry.at + ':' + b));
  if (fresh.length && !entry.practice) {
    const st = loadStyleStats();
    const ag = agreement(data, fresh);
    for (const b of fresh) {
      st[b].n += ag[b].n;
      st[b].agree += ag[b].agree;
    }
    localStorage.setItem(STYLE_KEY, JSON.stringify(st));
    localStorage.setItem(REVIEWED_KEY, JSON.stringify([...done, ...fresh.map((b) => entry.at + ':' + b)].slice(-1500)));
  }
  addMistakes(collectMistakes(paipu, data, entry));
  return data;
}
