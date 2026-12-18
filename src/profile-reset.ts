/**
 * 프로필 초기화: 단위, 전적, 업적, 내가 해낸 화료, 기풍진단 누적, 복기 기록을 모두 지운다.
 * 설정과 진행 중인 자유 대국은 그대로 둔다(진행 중인 랭크전은 예전 단위 것이라 같이 지운다).
 */
import { HISTORY_KEY, SAVE_KEY, type SaveData } from './engine/session.ts';
import { RANK_KEY } from './rank.ts';
import { ACHV_KEY, WINS_KEY } from './achievements.ts';
import { STYLE_KEY } from './diagnosis.ts';

const PROFILE_KEYS = [HISTORY_KEY, RANK_KEY, ACHV_KEY, WINS_KEY, STYLE_KEY, 'saebyeokjak.reviewed'];

export async function resetProfile(save: SaveData | null): Promise<{ droppedRankedGame: boolean }> {
  for (const k of PROFILE_KEYS) localStorage.removeItem(k);
  const droppedRankedGame = !!save?.config.ranked;
  if (droppedRankedGame) localStorage.removeItem(SAVE_KEY);
  // 복기용 대국 기록과 분석 결과
  if (typeof indexedDB !== 'undefined') {
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase('saebyeokjak');
      req.onsuccess = req.onerror = req.onblocked = () => resolve();
    });
  }
  return { droppedRankedGame };
}
