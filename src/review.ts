/**
 * 스타일별 복기: 끝난 대국을 내 자리 시점으로 MIAI 공격(A)·밸런스(B)·회피(C)에게 다시 보여 주고,
 * 내가 고를 게 있었던 순간마다 세 AI 가 무엇을 골랐는지 모은다.
 */
import Majiang from '@kobalab/majiang-core';
import { MiaiPlayer, type MiaiBackend } from './ai/miai-player.ts';
import type { GameLength } from './engine/rules.ts';
import { makeRule } from './engine/rules.ts';
import { sameDecision } from './engine/stats.ts';
import { tileLabel } from './tile-names.ts';
import { windName } from './engine/rules.ts';
import { evalBot, judge, tally, type Judged } from './engine/eval.ts';
import { mergeCands, probOf, topOf, type Cand } from './cands.ts';

type Reply = Record<string, string> | undefined;
export type Bot = 'A' | 'B' | 'C';
export const BOTS: Bot[] = ['A', 'B', 'C'];

export interface BotPick {
  reply: Reply;
  prob: number;
  alts: { text: string; prob: number }[];
  /** 둘 수 있는 후보(합친 것, 확률 순). 예전 분석에는 없다 */
  cands?: Cand[];
  /** 내가 실제로 둔 수를 이 성향이 본 확률 */
  myProb?: number;
}

export interface DecisionPoint {
  /** 몇 번째 국, 그 국의 몇 번째 기록 뒤 */
  k: number;
  i: number;
  kind: 'turn' | 'claim';
  mine: Reply;
  bots: Partial<Record<Bot, BotPick>>;
}

export interface ReviewData {
  v: 1;
  points: DecisionPoint[];
  /** 분석한 성향 (없으면 셋 다) */
  bots?: Bot[];
}

/** 이 분석에 들어 있는 성향 */
export const botsIn = (d: ReviewData): Bot[] => d.bots ?? BOTS;

/** 내 자리(플레이어 0)의 그 국 바람 */
export const myWind = (paipu: any, k: number) => (((0 - paipu.qijia - paipu.log[k][0].qipai.jushu) % 4) + 8) % 4;

/** kobalab 응답을 사람이 읽는 말로 */
export function describe(r: Reply): string {
  if (!r || !Object.keys(r).length) return '패스';
  if (r.dapai) return (r.dapai.includes('*') ? '리치 · ' : '') + tileLabel(r.dapai.slice(0, 2)) + ' 버림';
  if (r.hule) return '화료';
  if (r.daopai) return '구종구패';
  if (r.gang) return '깡 ' + tileLabel(r.gang[0] + r.gang.match(/\d/)![0]);
  if (r.fulou) {
    const digits = new Set(r.fulou.replace(/0/g, '5').match(/\d/g));
    return (digits.size === 3 ? '치 ' : r.fulou.replace(/[^\d]/g, '').length === 4 ? '깡 ' : '퐁 ') + tileLabel(r.fulou[0] + r.fulou.match(/\d/)![0]);
  }
  return '?';
}

/** MJAI 후보를 사람이 읽는 말로 (확률 목록용) */
function describeMjai(ev: any): string {
  const t = (x: string) => {
    const H = ['E', 'S', 'W', 'N', 'P', 'F', 'C'];
    const h = H.indexOf(x);
    return tileLabel(h >= 0 ? 'z' + (h + 1) : x.endsWith('r') ? x[1] + '0' : x[1] + x[0]);
  };
  switch (ev?.type) {
    case 'dahai': return t(ev.pai) + ' 버림';
    case 'reach_dahai': return '리치 · ' + t(ev.pai);
    case 'chi': return '치 ' + t(ev.pai);
    case 'pon': return '퐁 ' + t(ev.pai);
    case 'daiminkan': case 'ankan': case 'kakan': return '깡';
    case 'hora': return '화료';
    case 'ryukyoku': return '구종구패';
    case 'none': return '패스';
  }
  return '?';
}

/** 그 순간 내가 실제로 한 것: 다음 기록을 보고 판단 */
function myAction(kyoku: any[], i: number, myL: number, kind: 'turn' | 'claim'): Reply {
  for (let j = i + 1; j < kyoku.length; j++) {
    const e = kyoku[j];
    if (e.hule) {
      if (e.hule.l === myL) return { hule: '-' };
      continue; // 다른 사람의 론(동시 론)일 수 있다
    }
    if (kind === 'turn') {
      if (e.dapai && e.dapai.l === myL) return { dapai: e.dapai.p };
      if (e.gang && e.gang.l === myL) return { gang: e.gang.m };
      if (e.pingju) return { daopai: '-' };
      return undefined;
    }
    if (e.fulou && e.fulou.l === myL) return { fulou: e.fulou.m };
    return undefined;
  }
  return undefined;
}

/**
 * 복기 분석. onProgress(0~1)
 * bots: 분석할 성향(밸런스만 하면 세 배 빠르다). base: 이미 분석한 결과에 이어 붙일 때
 */
export async function analyzeGame(paipu: any, length: GameLength, backend: MiaiBackend, onProgress?: (x: number) => void,
  opts: { bots?: Bot[]; base?: ReviewData; full?: boolean } = {}): Promise<ReviewData> {
  const run = opts.bots ?? BOTS;
  const total = paipu.log.reduce((a: number, k: any[]) => a + k.length, 0) * run.length;
  let done = 0;
  const points = new Map<string, DecisionPoint>();
  for (const p of opts.base?.points ?? []) points.set(p.k + ':' + p.i, JSON.parse(JSON.stringify(p)));
  const have = opts.base ? botsIn(opts.base) : [];
  for (const bot of run) {
    const pl = new MiaiPlayer(backend, { bot, mistake: 0, habit: 'none', power: 2, eastOnly: length === 'tonpu' });
    const send = (msg: any, needReply: boolean) => new Promise<Reply>((resolve) => {
      if (!needReply) {
        pl.action(msg);
        resolve(undefined);
      } else {
        pl.action(msg, (r?: Reply) => resolve(r));
      }
    });
    try {
      await send({ kaiju: { id: 0, rule: makeRule(length), title: paipu.title, player: paipu.player, qijia: paipu.qijia } }, false);
      for (let k = 0; k < paipu.log.length; k++) {
        const kyoku = paipu.log[k];
        const myL = myWind(paipu, k);
        for (let i = 0; i < kyoku.length; i++) {
          const e = kyoku[i];
          // 나에게 고를 게 생길 수 있는 순간만 답을 받는다(그 외에는 상태만 반영)
          const mayDecide = ((e.zimo || e.gangzimo) && (e.zimo ?? e.gangzimo).l === myL)
            || (e.fulou && e.fulou.l === myL)
            || (e.dapai && e.dapai.l !== myL)
            || (e.gang && e.gang.l !== myL);
          const reply = await send(e, !!mayDecide);
          if (mayDecide && pl.lastDecided && pl.lastError) throw new Error('MIAI가 분석을 끝내지 못했어요. ' + pl.lastError);
          if (mayDecide && pl.lastDecided && pl.lastKind && pl.lastSource === 'miai') {
            const key = k + ':' + i;
            const pt = points.get(key) ?? { k, i, kind: pl.lastKind, mine: myAction(kyoku, i, myL, pl.lastKind), bots: {} };
            const top = pl.lastResult?.top_k ?? [];
            // 저장할 때는 아주 낮은 후보를 덜어 낸다. 채점할 때는 모두 있어야 종류와 선택지 수를 안다
            const cands = pl.lastCands ? mergeCands(pl.lastCands).filter((c, ci) => opts.full || ci === 0 || c.prob >= 0.005) : undefined;
            pt.bots[bot] = {
              reply,
              prob: top[0]?.prob ?? 0,
              alts: top.slice(0, 3).map((c) => ({ text: describeMjai(c.mjai), prob: c.prob })),
              cands,
              myProb: cands ? probOf(cands, pt.mine) : undefined,
            };
            points.set(key, pt);
          }
          done++;
          if (done % 20 === 0) onProgress?.(done / total);
        }
      }
    } finally {
      pl.dispose();
    }
  }
  onProgress?.(1);
  const bots = BOTS.filter((b) => have.includes(b) || run.includes(b));
  const list = [...points.values()]
    // 리치 후 자동 쯔모기리처럼 사실상 고를 게 없던 순간은 뺀다
    .filter((p) => !(p.kind === 'turn' && bots.every((b) => sameDecision(p.bots[b]?.reply, p.mine)) && p.mine?.dapai?.includes('_') && isRiichiAt(paipu, p)))
    .sort((a, b) => a.k - b.k || a.i - b.i);
  return bots.length === BOTS.length ? { v: 1, points: list } : { v: 1, points: list, bots };
}

/** 이 성향이 본 1~3순위 (예전 분석이면 없음) */
export const topPicks = (pick: BotPick | undefined) => (pick?.cands ? topOf(pick.cands) : null);

/** 장면 위치: "동 2국 · 7순째" */
export function sceneLabel(paipu: any, k: number, i: number): string {
  const q = paipu.log[k][0].qipai;
  const me = myWind(paipu, k);
  let jun = 1;
  for (let j = 1; j < i; j++) if (paipu.log[k][j].dapai?.l === me) jun++;
  return `${windName(q.zhuangfeng)} ${q.jushu + 1}국${q.changbang ? ' ' + q.changbang + '본장' : ''} · ${jun}순째`;
}

export interface KeyMistake {
  p: DecisionPoint;
  /** 채점 모델의 1순위 확률 − 내 수 확률 */
  loss: number;
  best: number;
  mine: number;
}

/** 결정적 실수: 채점 모델이 본 1순위와 내 수의 확률 차이가 큰 장면 n 개 */
export function keyMistakes(data: ReviewData, bot: Bot = evalBot(), n = 3): KeyMistake[] {
  const out: KeyMistake[] = [];
  for (const p of data.points) {
    const B = p.bots[bot];
    if (!B || sameDecision(B.reply, p.mine)) continue;
    const best = B.cands?.[0]?.prob ?? B.prob;
    const mine = B.myProb ?? 0;
    const loss = best - mine;
    if (loss < 0.2) continue;
    out.push({ p, loss, best, mine });
  }
  return out.sort((a, b) => b.loss - a.loss).slice(0, n);
}

function isRiichiAt(paipu: any, p: DecisionPoint): boolean {
  const b = boardAt(paipu, p.k, p.i - 1);
  return !!b.shoupai[myWind(paipu, p.k)]?.lizhi;
}

/** k 국의 i 번째 기록까지 반영한 탁자 */
export function boardAt(paipu: any, k: number, i: number): any {
  const b = new Majiang.Board({ title: paipu.title, player: paipu.player, qijia: paipu.qijia });
  const kyoku = paipu.log[k];
  for (let j = 0; j <= i && j < kyoku.length; j++) {
    const e = kyoku[j];
    if (e.qipai) b.qipai(e.qipai);
    else if (e.zimo) b.zimo(e.zimo);
    else if (e.gangzimo) b.zimo(e.gangzimo);
    else if (e.dapai) b.dapai(e.dapai);
    else if (e.fulou) b.fulou(e.fulou);
    else if (e.gang) b.gang(e.gang);
    else if (e.kaigang) b.kaigang(e.kaigang);
    else if (e.hule) b.hule(e.hule);
    else if (e.pingju) b.pingju(e.pingju);
  }
  return b;
}

/** 복기에서 AI 와 얼마나 같았는지 (기풍진단에 누적) */
export function agreement(data: ReviewData, only?: Bot[]) {
  const r: Record<Bot, { n: number; agree: number }> = { A: { n: 0, agree: 0 }, B: { n: 0, agree: 0 }, C: { n: 0, agree: 0 } };
  for (const p of data.points) {
    for (const b of only ?? BOTS) {
      const pick = p.bots[b];
      if (!pick) continue;
      r[b].n++;
      if (sameDecision(pick.reply, p.mine)) r[b].agree++;
    }
  }
  return r;
}

/**
 * 끝난 대국의 기록을 고른 채점 모델로 다시 채점한다. 아직 그 모델로 채점하지 않은 전적에서 버튼을 눌렀을 때만 쓴다.
 * 다른 사람이 먼저 가져가 내 선택을 알 수 없는 순간은 뺀다.
 */
export async function reEvaluate(paipu: any, length: GameLength, backend: MiaiBackend, onProgress?: (x: number) => void, bot: Bot = evalBot()) {
  const data = await analyzeGame(paipu, length, backend, onProgress, { bots: [bot], full: true });
  const list: Judged[] = [];
  for (const p of data.points) {
    const pick = p.bots[bot];
    if (!pick?.cands) continue;
    const me = myWind(paipu, p.k);
    const claim = p.kind === 'claim';
    const next = paipu.log[p.k][p.i + 1];
    if (claim && !p.mine && ((next?.fulou && next.fulou.l !== me) || (next?.hule && next.hule.l !== me))) continue;
    const q = paipu.log[p.k][0].qipai;
    const b = boardAt(paipu, p.k, p.i);
    const j = judge(pick.cands, p.mine, {
      bot,
      claim,
      oppRiichi: [1, 2, 3].some((r) => b.shoupai[(me + r) % 4]?.lizhi),
      kyoku: {
        key: `${q.zhuangfeng}-${q.jushu}-${q.changbang}`,
        label: `${windName(q.zhuangfeng)} ${q.jushu + 1}국${q.changbang ? ` ${q.changbang}본장` : ''}`,
      },
    });
    if (j) list.push(j);
  }
  return tally(list);
}
