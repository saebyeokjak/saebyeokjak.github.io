/**
 * 업적과 "내가 해낸 화료" 기록. 대국이 끝날 때 기록(paipu)과 전적을 보고 새로 달성한 것을 찾는다.
 */
import type { HistoryEntry } from './engine/session.ts';
import { handLimitName, yakuName } from './engine/rules.ts';
import { TOP, STEPS, type RankState } from './rank.ts';

export interface Achievement {
  id: string;
  icon: string;
  name: string;
  desc: string;
}

/** 내 화료 한 번 */
export interface WinRecord {
  at: number;
  shoupai: string;
  yaku: string[];
  defen: number;
  limit: string;
  tsumo: boolean;
  dealer: boolean;
  /** 방총한 사람 이름(쯔모면 없음) */
  from?: string;
}

export const ACHIEVEMENTS: Achievement[] = [
  { id: 'first_win', icon: '🌅', name: '첫 화료', desc: '처음으로 화료' },
  { id: 'first_top', icon: '🥇', name: '첫 1위', desc: '대국에서 처음 1위' },
  { id: 'ippatsu', icon: '⚡', name: '일발!', desc: '리치 일발로 화료' },
  { id: 'double_riichi', icon: '✌️', name: '더블 리치', desc: '더블 리치로 화료' },
  { id: 'haitei', icon: '🌊', name: '마지막 한 장', desc: '해저로월 또는 하저로어' },
  { id: 'rinshan', icon: '🌸', name: '영상개화', desc: '깡 뒤 영상패로 쯔모' },
  { id: 'chankan', icon: '🗡️', name: '창깡', desc: '가깡을 론' },
  { id: 'chiitoi', icon: '👯', name: '치또이츠', desc: '일곱 쌍으로 화료' },
  { id: 'toitoi', icon: '🧱', name: '또이또이', desc: '모두 커쯔로 화료' },
  { id: 'ittsu', icon: '🚄', name: '일기통관', desc: '1~9 한 줄로 화료' },
  { id: 'sanshoku', icon: '🎨', name: '삼색동순', desc: '세 색 같은 슌쯔로 화료' },
  { id: 'honitsu', icon: '🌈', name: '혼일색', desc: '한 색 + 자패로 화료' },
  { id: 'chinitsu', icon: '💠', name: '청일색', desc: '한 색만으로 화료' },
  { id: 'mangan', icon: '💰', name: '만관', desc: '만관 이상 화료' },
  { id: 'haneman', icon: '💎', name: '하네만', desc: '하네만 이상 화료' },
  { id: 'baiman', icon: '👑', name: '배만', desc: '배만 이상 화료' },
  { id: 'yakuman', icon: '🐉', name: '역만', desc: '역만 화료' },
  { id: 'dora5', icon: '🎁', name: '도라 폭탄', desc: '도라·적도라·뒷도라 합 5 이상으로 화료' },
  { id: 'renchan3', icon: '🔥', name: '오야 3연짱', desc: '오야로 세 번 연속 화료' },
  { id: 'no_dealin', icon: '🛡️', name: '철벽', desc: '반장전에서 한 번도 방총하지 않고 완주' },
  { id: 'tobi', icon: '💥', name: '날려 버리기', desc: '상대 점수를 0 아래로 만들고 1위' },
  { id: 'top3', icon: '🏆', name: '3연속 1위', desc: '세 판 연속 1위' },
  { id: 'beat_expert', icon: '🤖', name: 'MIAI를 넘어', desc: '고수 3명을 상대로 1위' },
  { id: 'games10', icon: '🎴', name: '10판', desc: '대국 10판' },
  { id: 'games50', icon: '🀄', name: '50판', desc: '대국 50판' },
  { id: 'games100', icon: '🌙', name: '새벽 단골', desc: '대국 100판' },
  { id: 'rank_ketsu', icon: '🔥', name: '작걸 도달', desc: '랭크전 작걸 도달' },
  { id: 'rank_ho', icon: '💎', name: '작호 도달', desc: '랭크전 작호 도달' },
  { id: 'rank_sei', icon: '👑', name: '작성 도달', desc: '랭크전 작성 도달' },
  { id: 'rank_ten', icon: '🌌', name: '혼천 도달', desc: '랭크전 혼천 도달' },
];

export const ACHV_KEY = 'saebyeokjak.achv';
export const WINS_KEY = 'saebyeokjak.wins';

const has = (yaku: string[], ...names: string[]) => names.some((n) => yaku.includes(n));
/** 만관 0 · 하네만 1 · 배만 2 · 삼배만 3 · 역만(헤아림·N배 포함) 4 · 그 아래 −1 */
const limitRank = (s: string) => (s.includes('역만') ? 4 : ['만관', '하네만', '배만', '삼배만'].indexOf(s));

/** 이 대국에서 새로 달성한 업적 id 와 기록할 내 화료들 */
export function checkGame(paipu: any, entry: HistoryEntry, history: HistoryEntry[], rank: RankState | null, myId = 0) {
  const got = new Set<string>();
  const wins: WinRecord[] = [];
  let dealinCount = 0;
  let streak = 0;

  for (const kyoku of paipu.log ?? []) {
    let myL = -1;
    let iWonAsDealer = false;
    for (const ev of kyoku) {
      if (ev.qipai) myL = (((myId - paipu.qijia - ev.qipai.jushu) % 4) + 8) % 4;
      if (!ev.hule) continue;
      const h = ev.hule;
      if (h.baojia === myL && h.l !== myL) dealinCount++;
      if (h.l !== myL) continue;
      const yaku: string[] = (h.hupai ?? []).map((y: any) => y.name);
      const doraCount = (h.hupai ?? []).filter((y: any) => /ドラ/.test(y.name)).reduce((a: number, y: any) => a + (y.fanshu ?? 0), 0);
      const limit = handLimitName(h.fanshu, h.fu, h.damanguan);
      got.add('first_win');
      if (has(yaku, '一発')) got.add('ippatsu');
      if (has(yaku, 'ダブル立直')) got.add('double_riichi');
      if (has(yaku, '海底摸月', '河底撈魚')) got.add('haitei');
      if (has(yaku, '嶺上開花')) got.add('rinshan');
      if (has(yaku, '槍槓')) got.add('chankan');
      if (has(yaku, '七対子')) got.add('chiitoi');
      if (has(yaku, '対々和')) got.add('toitoi');
      if (has(yaku, '一気通貫')) got.add('ittsu');
      if (has(yaku, '三色同順')) got.add('sanshoku');
      if (has(yaku, '混一色')) got.add('honitsu');
      if (has(yaku, '清一色')) got.add('chinitsu');
      const lr = limitRank(limit);
      if (lr >= 0) got.add('mangan');
      if (lr >= 1) got.add('haneman');
      if (lr >= 2) got.add('baiman');
      if (h.damanguan) got.add('yakuman');
      if (doraCount >= 5) got.add('dora5');
      if (myL === 0) iWonAsDealer = true;
      wins.push({
        at: entry.at,
        shoupai: h.shoupai,
        yaku: yaku.map(yakuName),
        defen: h.defen,
        limit,
        tsumo: h.baojia == null,
        dealer: myL === 0,
        from: h.baojia == null ? undefined : entry.names[(paipu.qijia + kyoku[0].qipai.jushu + h.baojia) % 4],
      });
    }
    // 오야 연짱: 내가 오야인 국에서 연속으로 화료한 횟수
    streak = myL === 0 && iWonAsDealer ? streak + 1 : 0;
    if (streak >= 3) got.add('renchan3');
  }

  const place = entry.rank[0];
  if (place === 1) got.add('first_top');
  if (entry.length === 'hanchan' && dealinCount === 0 && (paipu.log?.length ?? 0) >= 8) got.add('no_dealin');
  if (place === 1 && entry.defen.some((d) => d < 0)) got.add('tobi');
  const all = [...history, entry].filter((h) => !h.practice);
  if (all.length >= 3 && all.slice(-3).every((h) => h.rank[0] === 1)) got.add('top3');
  if (place === 1 && (entry.opponents ?? []).length === 3 && entry.opponents!.every((o) => o.level === 'expert')) got.add('beat_expert');
  if (all.length >= 10) got.add('games10');
  if (all.length >= 50) got.add('games50');
  if (all.length >= 100) got.add('games100');
  if (rank) {
    const tierOf = (name: string) => STEPS.findIndex((s) => s.tier === name);
    if (rank.peak >= tierOf('작걸')) got.add('rank_ketsu');
    if (rank.peak >= tierOf('작호')) got.add('rank_ho');
    if (rank.peak >= tierOf('작성')) got.add('rank_sei');
    if (rank.peak >= TOP) got.add('rank_ten');
  }
  // 기록할 화료: 만관 이상이거나 눈에 띄는 역이 있는 것
  const notable = wins.filter((w) => w.limit || w.yaku.some((y) => /일발|해저|하저|영상|창깡|더블 리치|청일색|혼일색|일기통관|삼색|치또이츠|또이또이/.test(y)));
  return { got: [...got], wins: notable };
}

export function loadAchv(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(ACHV_KEY) || '{}');
  } catch {
    return {};
  }
}

export function loadWins(): WinRecord[] {
  try {
    return JSON.parse(localStorage.getItem(WINS_KEY) || '[]');
  } catch {
    return [];
  }
}

/** 기록을 저장하고 새로 달성한 업적만 돌려준다 */
export function recordGame(paipu: any, entry: HistoryEntry, history: HistoryEntry[], rank: RankState | null): Achievement[] {
  if (entry.practice) return [];
  const { got, wins } = checkGame(paipu, entry, history, rank);
  const achv = loadAchv();
  const fresh = got.filter((id) => !achv[id]);
  for (const id of fresh) achv[id] = entry.at;
  localStorage.setItem(ACHV_KEY, JSON.stringify(achv));
  if (wins.length) localStorage.setItem(WINS_KEY, JSON.stringify([...loadWins(), ...wins].slice(-200)));
  return ACHIEVEMENTS.filter((a) => fresh.includes(a.id));
}
