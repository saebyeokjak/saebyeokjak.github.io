/**
 * MIAI 가 본 내 판단의 채점과 집계. 기준은 "Miai 마작 학습 기준표"(2026-12-30)를 따른다.
 * - 일치율: (실제 수의 확률 ÷ 1순위 수의 확률) 의 평균. 1순위 적중률이 아니다.
 * - 악수: 실제로 둔 수를 MIAI 가 고를 확률이 1% 미만인 판단. 악수율 = 악수 ÷ 전체 판단.
 * - 선택지가 하나뿐인 판단(리치 후 쯔모기리 등)은 세지 않는다.
 * - 채점 모델은 사람마다 프로필에서 고른다(기본 C 4위 회피형). 모델이나 버전이 다른 결과끼리는 합치지 않는다.
 * - 등급표와 목표는 C 로 잰 값이라 C 로 채점했을 때만 보여 준다.
 */
import { probOf, type Cand, type Reply } from '../cands.ts';
import { sameDecision } from './stats.ts';

/** 쓰는 MIAI 모델 버전 (모델 파일 이름에도 쓴다) */
export const MIAI_VERSION = '2613';
export type EvalBot = 'A' | 'B' | 'C';
/** 기준표와 같은 4위 회피형 */
export const DEFAULT_EVAL_BOT: EvalBot = 'C';
export const EVAL_BOT_NAME: Record<EvalBot, string> = { A: '공격형', B: '밸런스형', C: '회피형' };
const BOT_KEY = 'saebyeokjak.evalBot';
let chosen: EvalBot | null = null;

/** 프로필에서 고른 채점 모델: 일치율·악수율, 추천, 실수 TOP 3, 실수 노트가 모두 이걸 쓴다 */
export function evalBot(): EvalBot {
  if (!chosen) {
    const v = typeof localStorage === 'undefined' ? null : localStorage.getItem(BOT_KEY);
    chosen = v === 'A' || v === 'B' || v === 'C' ? v : DEFAULT_EVAL_BOT;
  }
  return chosen;
}
export function setEvalBot(b: EvalBot) {
  chosen = b;
  if (typeof localStorage !== 'undefined') localStorage.setItem(BOT_KEY, b);
}

/** 채점 기준 이름(모델 + 버전). 전적마다 저장하고, 이 값이 같은 것끼리만 합친다 */
export const evalId = (b: EvalBot = evalBot()) => b + MIAI_VERSION;
/** 이 집계를 채점한 모델 (예전 기준이거나 버전이 다르면 null) */
export const botOf = (e: { m?: string } | undefined | null): EvalBot | null =>
  (['A', 'B', 'C'] as const).find((b) => e?.m === evalId(b)) ?? null;
/** 악수 기준: MIAI 가 이 확률 미만으로 본 수 */
export const BAD_PROB = 0.01;

/** 수의 종류: 타패(평소) / 타패(상대 리치 중) / 리치할 수 있던 순간 / 치·퐁·깡 / 그 밖(화료·구종구패) */
export type MoveKind = 'discard' | 'defense' | 'riichi' | 'call' | 'etc';
/** MIAI 와 방향이 갈린 판단 (내 수의 확률이 1순위의 절반 미만일 때만) */
export type MissDir = 'riichiMiss' | 'riichiOver' | 'callMiss' | 'callOver';

export interface KindStats { n: number; ratio: number; bad: number }

/** 판·국의 집계 */
export interface EvalStats {
  n: number;
  /** 1순위와 같은 수 */
  agree: number;
  /** 그중 MIAI 가 판단한 수 (예전 기록에는 kobalab 이 판단한 수가 섞여 있다) */
  miai: number;
  agreeMiai?: number;
  /** MIAI 후보 확률로 매긴 판단 수 (일치율·악수율의 분모) */
  rated?: number;
  /** 내 수 확률 ÷ 1순위 확률 의 합 */
  ratio?: number;
  /** 내 수가 MIAI 1~3순위 안 */
  top3?: number;
  /** 악수 수. m 이 없는 예전 기록은 5% 미만 기준이라 쓰지 않는다 */
  bad?: number;
  /** 내 수 확률의 합 */
  prob?: number;
  /** 채점 기준(evalId). 없으면 예전 기준(밸런스 모델) */
  m?: string;
  /** 종류별 (판 전체 집계에만) */
  by?: Partial<Record<MoveKind, KindStats>>;
  dir?: Partial<Record<MissDir, number>>;
}

/** 국별 AI 평가 */
export interface KyokuEval extends EvalStats {
  key: string;
  /** 예: "동 1국", "남 2국 1본장" */
  label: string;
}

/** 수 하나의 채점 */
export interface Judged {
  m: string;
  kyoku?: { key: string; label: string };
  /** 1순위와 같은 수 */
  same: boolean;
  /** 내 수 확률 ÷ 1순위 확률 (최대 1) */
  ratio: number;
  p: number;
  /** 1부터, 후보에 없으면 0 */
  rank: number;
  kind: MoveKind;
  dir?: MissDir;
}

const isPass = (r: Reply) => !r || !Object.keys(r).length;

function kindOf(cands: Cand[], mine: Reply, claim: boolean, oppRiichi: boolean): MoveKind {
  const best = cands[0].reply;
  if (mine?.hule || best?.hule || mine?.daopai || best?.daopai) return 'etc';
  if (claim) return cands.some((c) => c.reply?.fulou) ? 'call' : 'etc';
  if (mine?.gang || best?.gang) return 'call';
  if (cands.some((c) => c.reply?.dapai?.includes('*'))) return 'riichi';
  return oppRiichi ? 'defense' : 'discard';
}

function dirOf(kind: MoveKind, best: Reply, mine: Reply, claim: boolean): MissDir | undefined {
  if (kind === 'riichi') {
    const b = !!best?.dapai?.includes('*'), m = !!mine?.dapai?.includes('*');
    return b === m ? undefined : b ? 'riichiMiss' : 'riichiOver';
  }
  if (kind === 'call' && claim) {
    if (isPass(best) === isPass(mine)) return undefined;
    return isPass(best) ? 'callOver' : 'callMiss';
  }
  return undefined;
}

/**
 * 내 수 하나를 채점한다. 고를 게 하나뿐이었으면 null.
 * cands: 합친 후보(확률 순), claim: 남의 패에 대한 판단, oppRiichi: 리치한 상대가 있었나
 */
export function judge(cands: Cand[], mine: Reply, o: { bot: EvalBot; claim: boolean; oppRiichi: boolean; kyoku?: Judged['kyoku'] }): Judged | null {
  if (cands.length < 2 || !(cands[0].prob > 0)) return null;
  const p = probOf(cands, mine);
  const i = cands.findIndex((x) => sameDecision(x.reply, mine));
  const ratio = Math.min(1, p / cands[0].prob);
  const kind = kindOf(cands, mine, o.claim, o.oppRiichi);
  const j: Judged = { m: evalId(o.bot), kyoku: o.kyoku, same: i === 0, ratio, p, rank: i + 1, kind };
  const dir = i !== 0 && ratio < 0.5 ? dirOf(kind, cands[0].reply, mine, o.claim) : undefined;
  if (dir) j.dir = dir;
  return j;
}

function add(e: EvalStats, j: Judged, detail: boolean) {
  e.n++;
  e.miai++;
  if (j.same) {
    e.agree++;
    e.agreeMiai = (e.agreeMiai ?? 0) + 1;
  }
  const bad = j.p < BAD_PROB ? 1 : 0;
  e.rated = (e.rated ?? 0) + 1;
  e.ratio = (e.ratio ?? 0) + j.ratio;
  e.prob = (e.prob ?? 0) + j.p;
  e.bad = (e.bad ?? 0) + bad;
  if (j.rank >= 1 && j.rank <= 3) e.top3 = (e.top3 ?? 0) + 1;
  if (!detail) return;
  const k = ((e.by ??= {})[j.kind] ??= { n: 0, ratio: 0, bad: 0 });
  k.n++;
  k.ratio += j.ratio;
  k.bad += bad;
  if (j.dir) (e.dir ??= {})[j.dir] = (e.dir[j.dir] ?? 0) + 1;
}

/** 채점한 수들에서 판 전체·국별 집계를 만든다 (모두 같은 기준으로 채점한 것이어야 한다) */
export function tally(list: Judged[]): { eval?: EvalStats; evalKyoku: KyokuEval[] } {
  let total: EvalStats | undefined;
  const kyoku: KyokuEval[] = [];
  const zero = () => ({ n: 0, agree: 0, miai: 0, m: list[0].m });
  for (const j of list) {
    add((total ??= zero()), j, true);
    if (!j.kyoku) continue;
    let k = kyoku.find((x) => x.key === j.kyoku!.key);
    if (!k) kyoku.push((k = { ...j.kyoku, ...zero() }));
    add(k, j, false);
  }
  return { eval: total, evalKyoku: kyoku };
}

/** 이 판을 고른 모델로 채점한 집계. 다른 모델로만 채점했으면 undefined */
export function evalOf(h: { eval?: EvalStats; evalAlt?: Record<string, EvalStats> }, id = evalId()): EvalStats | undefined {
  const e = h.eval?.m === id ? h.eval : h.evalAlt?.[id];
  return e?.rated ? e : undefined;
}

/** 여러 판을 합친다. id 와 다른 기준의 기록은 뺀다 */
export function mergeEvals(list: (EvalStats | undefined)[], id = evalId()): EvalStats {
  const r = { n: 0, agree: 0, miai: 0, agreeMiai: 0, rated: 0, ratio: 0, top3: 0, bad: 0, prob: 0 };
  const by: NonNullable<EvalStats['by']> = {};
  const dir: NonNullable<EvalStats['dir']> = {};
  for (const e of list) {
    if (!e?.rated || e.m !== id) continue;
    for (const k of Object.keys(r) as (keyof typeof r)[]) r[k] += e[k] ?? 0;
    for (const [k, v] of Object.entries(e.by ?? {}) as [MoveKind, KindStats][]) by[k] = addKind(by[k], v);
    for (const [k, v] of Object.entries(e.dir ?? {}) as [MissDir, number][]) dir[k] = (dir[k] ?? 0) + v;
  }
  return { ...r, m: id, by, dir };
}

export const addKind = (a: KindStats | undefined, b: KindStats | undefined): KindStats => ({
  n: (a?.n ?? 0) + (b?.n ?? 0), ratio: (a?.ratio ?? 0) + (b?.ratio ?? 0), bad: (a?.bad ?? 0) + (b?.bad ?? 0),
});

/** 비율로 (MIAI 로 매긴 판단이 없으면 null). bot 이 null 이면 예전 기준이라 보여 주지 않는다 */
export function ratingOf(e: EvalStats | undefined | null) {
  if (!e?.rated) return null;
  return {
    n: e.rated,
    /** 일치율 */
    agree: (e.ratio ?? 0) / e.rated,
    /** 1순위 적중률 */
    top1: (e.agreeMiai ?? 0) / Math.max(1, e.miai),
    top3: (e.top3 ?? 0) / e.rated,
    /** 악수율 */
    bad: (e.bad ?? 0) / e.rated,
    badN: e.bad ?? 0,
    bot: botOf(e),
  };
}

/* ───────── 등급표 ───────── */

export interface Grade {
  name: string;
  /** 색 (b1 낮음 ~ b5 높음) */
  cls: string;
  /** 이 등급의 하한: 일치율 이상, 악수율 이하 (%) */
  agreeMin: number;
  badMax: number;
  /** 표에 적힌 범위 (%) */
  agree: string;
  bad: string;
  /** 작혼 인원 상위 비율(%) */
  top: string;
}

/** 작혼 등급별 추정치. 작성2 와 작성3 은 하한이 같아(일치율 75.5%, 악수율 9.5%) 한 칸으로 묶는다 */
export const GRADES: Grade[] = [
  { name: '작호1', cls: 'b2', agreeMin: 70, badMax: 13.5, agree: '약 70', bad: '약 13.5', top: '25%' },
  { name: '작호2', cls: 'b2', agreeMin: 71, badMax: 13, agree: '71~74', bad: '11~13', top: '9.1%' },
  { name: '작호3', cls: 'b3', agreeMin: 73, badMax: 11.5, agree: '73~75', bad: '10.5~11.5', top: '4.6%' },
  { name: '작성1', cls: 'b4', agreeMin: 74, badMax: 10.5, agree: '74~75', bad: '10~10.5', top: '2.6%' },
  { name: '작성2~3', cls: 'b4', agreeMin: 75.5, badMax: 9.5, agree: '75.5~77.5', bad: '8~9.5', top: '1.2~0.56%' },
  { name: '혼천', cls: 'b5', agreeMin: 77, badMax: 8.5, agree: '77~78', bad: '8~8.5', top: '0.23%' },
  { name: '혼천 상위권', cls: 'b5', agreeMin: 78.5, badMax: 7.5, agree: '78.5~79.5', bad: '6.5~7.5', top: '–' },
];
const BELOW = { name: '작걸 이하', cls: 'b1' };

/** 목표 단계 */
export const GOALS = [
  { stage: 1, level: '작호3', badMax: 11, agreeMin: 73 },
  { stage: 2, level: '작성2~3', badMax: 9, agreeMin: 76 },
  { stage: 3, level: '혼천', badMax: 8, agreeMin: 78 },
  { stage: 4, level: '혼천 상위권', badMax: 7, agreeMin: 79 },
];

/** 화면에 보이는 소수 한 자리로 맞춰 비교한다 */
const r1 = (x: number) => Math.round(x * 1000) / 10;
export const meets = (r: { agree: number; bad: number }, g: { agreeMin: number; badMax: number }) => ({
  agree: r1(r.agree) >= g.agreeMin, bad: r1(r.bad) <= g.badMax,
});

/** 두 수치를 모두 충족하는 가장 높은 등급 (C 로 채점한 값에만 쓴다) */
export function gradeOf(r: { agree: number; bad: number }): { name: string; cls: string } {
  for (const g of [...GRADES].reverse()) {
    const m = meets(r, g);
    if (m.agree && m.bad) return g;
  }
  return BELOW;
}

/** 아직 못 이룬 첫 목표 (모두 이뤘으면 null) */
export const nextGoal = (r: { agree: number; bad: number }) => GOALS.find((g) => { const m = meets(r, g); return !m.agree || !m.bad; }) ?? null;

/* ───────── 약점 ───────── */

/** 약점을 말하려면 필요한 판단 수 */
export const WEAK_MIN = 150;

export interface Weakness { title: string; detail: string; tip: string }

const AREAS: { kind: MoveKind; name: string; tip: string }[] = [
  { kind: 'discard', name: '평소 타패', tip: '유효패가 많이 남는 쪽을 먼저 보고, 헷갈리면 복기에서 MIAI 1~3순위를 확인해 보세요.' },
  { kind: 'defense', name: '상대 리치 중 타패', tip: '리치가 들어오면 버리기 전에 현물·스지부터 확인하고, 밀지 내릴지 먼저 정해 보세요.' },
  { kind: 'riichi', name: '리치 판단', tip: '텐파이가 되면 대기 장수와 점수를 보고, 어느 패로 리치할지까지 비교해 보세요.' },
  { kind: 'call', name: '후로 판단', tip: '울기 전에 역이 확정되는지, 텐파이가 얼마나 빨라지는지 확인해 보세요.' },
];

/** 저장된 집계에서 약점을 찾는다. 판단이 모자라면 null, 뚜렷한 약점이 없으면 빈 목록 */
export function weaknesses(e: EvalStats): Weakness[] | null {
  if ((e.rated ?? 0) < WEAK_MIN) return null;
  const pct = (x: number) => (x * 100).toFixed(1) + '%';
  const out: Weakness[] = [];
  // 1) 악수율이 가장 높은 종류 (목표 4단계인 7% 를 넘고, 우연이 아닐 만큼 모였을 때)
  const worst = AREAS.map((a) => ({ ...a, s: e.by?.[a.kind] }))
    .filter((a) => a.s && a.s.n >= 20 && a.s.bad >= 3 && a.s.bad / a.s.n > 0.07)
    .sort((a, b) => b.s!.bad / b.s!.n - a.s!.bad / a.s!.n)[0];
  if (worst) {
    out.push({
      title: worst.name,
      detail: `악수율 ${pct(worst.s!.bad / worst.s!.n)} (${worst.s!.n}번 중 ${worst.s!.bad}번)로 네 가지 중 가장 높아요.`,
      tip: worst.tip,
    });
  }
  // 2) 한쪽으로 치우친 판단
  const d = e.dir ?? {};
  const lean = (a: MissDir, b: MissDir, t: [string, string, string], u: [string, string, string]) => {
    const x = d[a] ?? 0, y = d[b] ?? 0;
    const hi = Math.max(x, y), lo = Math.min(x, y);
    if (hi < 4 || hi < lo * 2) return;
    const [title, what, tip] = x > y ? t : u;
    out.push({ title, detail: `${what} ${hi}번, 반대는 ${lo}번이에요.`, tip });
  };
  lean('riichiMiss', 'riichiOver',
    ['리치를 아껴요', 'MIAI라면 리치할 때 리치하지 않은 것이', '다마로 둘 뚜렷한 이유가 없으면 리치를 먼저 생각해 보세요.'],
    ['리치가 많아요', 'MIAI라면 참을 때 리치한 것이', '나쁜 대기이거나 점수가 이미 충분하면 다마도 생각해 보세요.']);
  lean('callMiss', 'callOver',
    ['후로를 아껴요', 'MIAI라면 울 때 지나친 것이', '역이 확실하고 손이 빨라지는 울기는 놓치지 마세요.'],
    ['후로가 많아요', 'MIAI라면 지나칠 때 운 것이', '싸고 느린 손이면 멘젠을 유지하는 쪽을 먼저 생각해 보세요.']);
  return out;
}
