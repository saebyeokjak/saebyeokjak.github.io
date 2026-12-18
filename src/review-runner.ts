/**
 * 복기 분석을 한 곳에서: 저장된 결과가 있으면 쓰고, 없으면 MIAI 로 분석해 저장한다.
 * 처음 분석한 대국은 기풍진단(성향 일치)에 더하고, 실수 장면은 실수 노트에 넣는다.
 */
import type { HistoryEntry } from './engine/session.ts';
import { loadPaipu, loadReview, saveReview } from './engine/paipu-store.ts';
import { miaiHost } from './ai/miai-host.ts';
import { analyzeGame, agreement, BOTS, type ReviewData } from './review.ts';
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

export async function runReview(entry: HistoryEntry, paipu: any, onProgress?: (x: number) => void): Promise<ReviewData> {
  await miaiHost.load();
  const data = await analyzeGame(paipu, entry.length, miaiHost, onProgress);
  await saveReview(entry.at, data).catch(() => {});
  const done: number[] = JSON.parse(localStorage.getItem(REVIEWED_KEY) || '[]');
  if (!done.includes(entry.at) && !entry.practice) {
    const st = loadStyleStats();
    const ag = agreement(data);
    for (const b of BOTS) {
      st[b].n += ag[b].n;
      st[b].agree += ag[b].agree;
    }
    localStorage.setItem(STYLE_KEY, JSON.stringify(st));
    localStorage.setItem(REVIEWED_KEY, JSON.stringify([...done, entry.at].slice(-500)));
  }
  addMistakes(collectMistakes(paipu, data, entry));
  return data;
}
