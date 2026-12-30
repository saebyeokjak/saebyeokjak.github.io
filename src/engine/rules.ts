import Majiang from '@kobalab/majiang-core';

export type GameLength = 'tonpu' | 'hanchan';

export const LENGTH_LABEL: Record<GameLength, string> = {
  tonpu: '동풍전',
  hanchan: '반장전',
};

/**
 * 작혼 단위전에 맞춘 규칙.
 * 25,000점 시작 / 1위가 30,000점 이상이어야 종료, 적도라 3장, 쿠이탕 있음, 쿠이카에 없음,
 * 더블론 있음(트리플론은 유국), 들통 종료, 올라스 1등 친 종료, 서입(서든데스).
 */
export function makeRule(length: GameLength) {
  return Majiang.rule({
    '配給原点': 25000,
    '順位点': ['15.0', '5.0', '-5.0', '-15.0'],
    '赤牌': { m: 1, p: 1, s: 1 },
    'クイタンあり': true,
    '喰い替え許可レベル': 0,
    '場数': length === 'tonpu' ? 1 : 2,
    '途中流局あり': true,
    '流し満貫あり': true,
    'ノーテン宣言あり': false,
    'ノーテン罰あり': true,
    '最大同時和了数': 2,
    '連荘方式': 2,
    'トビ終了あり': true,
    'オーラス止めあり': true,
    '延長戦方式': 1,
    '一発あり': true,
    '裏ドラあり': true,
    'カンドラあり': true,
    'カン裏あり': true,
    'カンドラ後乗せ': true,
    'ツモ番なしリーチあり': false,
    'リーチ後暗槓許可レベル': 2,
    '役満の複合あり': true,
    'ダブル役満あり': true,
    '数え役満あり': true,
    '役満パオあり': true,
    '切り上げ満貫あり': false,
  });
}

const WIND = ['동', '남', '서', '북'];
export const windName = (n: number) => WIND[n % 4];

const YAKU: Record<string, string> = {
  '立直': '리치', 'ダブル立直': '더블 리치', '一発': '일발',
  '門前清自摸和': '멘젠쯔모', '平和': '핑후', '断幺九': '탕야오',
  '一盃口': '이페코', '二盃口': '량페코', '嶺上開花': '영상개화',
  '槍槓': '창깡', '海底摸月': '해저로월', '河底撈魚': '하저로어',
  '翻牌 白': '역패 백', '翻牌 發': '역패 발', '翻牌 中': '역패 중',
  '三色同順': '삼색동순', '三色同刻': '삼색동각', '一気通貫': '일기통관',
  '混全帯幺九': '찬타', '純全帯幺九': '준찬타', '七対子': '치또이츠',
  '対々和': '또이또이', '三暗刻': '산안커', '三槓子': '산깡쯔',
  '小三元': '소삼원', '混老頭': '혼노두', '混一色': '혼일색', '清一色': '청일색',
  'ドラ': '도라', '赤ドラ': '적도라', '裏ドラ': '뒷도라',
  '天和': '천화', '地和': '지화', '国士無双': '국사무쌍',
  '国士無双十三面': '국사무쌍 13면', '四暗刻': '스안커', '四暗刻単騎': '스안커 단기',
  '大三元': '대삼원', '小四喜': '소사희', '大四喜': '대사희', '字一色': '자일색',
  '緑一色': '녹일색', '清老頭': '청노두', '九蓮宝燈': '구련보등',
  '純正九蓮宝燈': '순정구련보등', '四槓子': '스깡쯔',
};

export function yakuName(name: string): string {
  if (YAKU[name]) return YAKU[name];
  const m = name.match(/^(場風|自風) (.)$/);
  if (m) {
    const w = { '東': '동', '南': '남', '西': '서', '北': '북' }[m[2]] ?? m[2];
    return `${m[1] === '場風' ? '장풍' : '자풍'} ${w}`;
  }
  return name;
}

const PINGJU: Record<string, string> = {
  '荒牌平局': '유국', '九種九牌': '구종구패', '四風連打': '사풍연타',
  '四家立直': '사가리치', '四開槓': '사깡유국', '三家和': '삼가화',
  '流し満貫': '유국만관',
};
export const pingjuName = (name: string) => PINGJU[name] ?? name;

export function handLimitName(fanshu?: number, fu?: number, damanguan?: number): string {
  if (damanguan) return damanguan > 1 ? `${damanguan}배 역만` : '역만';
  if (!fanshu) return '';
  if (fanshu >= 13) return '헤아림 역만';
  if (fanshu >= 11) return '삼배만';
  if (fanshu >= 8) return '배만';
  if (fanshu >= 6) return '하네만';
  if (fanshu >= 5) return '만관';
  if ((fanshu === 4 && (fu ?? 0) >= 40) || (fanshu === 3 && (fu ?? 0) >= 70)) return '만관';
  return '';
}
