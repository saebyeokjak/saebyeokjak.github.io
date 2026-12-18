/**
 * 프로필 초기화: 단위, 전적, 업적, 내가 해낸 화료, 기풍진단 누적, 실수 노트, 복기 기록을 모두 지운다.
 * 설정과 진행 중인 자유 대국은 그대로 둔다(진행 중인 랭크전은 예전 단위 것이라 같이 지운다).
 */
import { HISTORY_KEY, SAVE_KEY, type SaveData } from './engine/session.ts';
import { RANK_KEY } from './rank.ts';
import { ACHV_KEY, WINS_KEY } from './achievements.ts';
import { STYLE_KEY } from './diagnosis.ts';
import { MISTAKE_KEY } from './mistakes.ts';
import { clearStores } from './engine/paipu-store.ts';

const PROFILE_KEYS = [HISTORY_KEY, RANK_KEY, ACHV_KEY, WINS_KEY, STYLE_KEY, MISTAKE_KEY, 'saebyeokjak.reviewed'];

export function resetProfile(save: SaveData | null): { droppedRankedGame: boolean; records: Promise<void> } {
  // 여기까지는 바로 끝난다: 화면이 곧장 새 프로필을 보여 줄 수 있게
  for (const k of PROFILE_KEYS) localStorage.removeItem(k);
  const droppedRankedGame = !!save?.config.ranked;
  if (droppedRankedGame) localStorage.removeItem(SAVE_KEY);
  // 복기용 대국 기록과 분석 결과는 뒤에서 비운다(최대 5초 기다림)
  const records = Promise.race([
    clearStores().catch(() => {}),
    new Promise<void>((r) => setTimeout(r, 5000)),
  ]);
  return { droppedRankedGame, records };
}

/** 랭크전만 초기화: 단위·포인트·랭크전 판수와 진행 중인 랭크전. 전적·업적·실수 노트는 그대로 */
export function resetRankOnly(save: SaveData | null): { droppedRankedGame: boolean } {
  localStorage.removeItem(RANK_KEY);
  const droppedRankedGame = !!save?.config.ranked;
  if (droppedRankedGame) localStorage.removeItem(SAVE_KEY);
  return { droppedRankedGame };
}
