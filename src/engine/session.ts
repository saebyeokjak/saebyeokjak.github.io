import Majiang from '@kobalab/majiang-core';
import { mergeCands, topOf, probOf, type Cand } from '../cands.ts';
import AI from '@kobalab/majiang-ai';
import { SoftAI } from '../ai/soft-ai.ts';
import { makeRule, windName, type GameLength } from './rules.ts';
import { HumanPlayer, type PlaySettings } from './human.ts';
import LegacyAI from './legacy/player-0004.js';
import { MiaiPlayer, type Habit, type MiaiBackend } from '../ai/miai-player.ts';
import type { SeatSetup } from '../opponents.ts';
import { analyzePaipu, sameDecision, BAD_PROB, type EvalStats, type GameStats } from './stats.ts';

/** 한 메시지에 대한 내 수와 AI 1순위 */
interface EvalSlot {
  counted: boolean;
  aiDone: boolean;
  humanDone: boolean;
  wasRiichi: boolean;
  ai?: Record<string, string>;
  aiDecided?: boolean;
  human?: Record<string, string>;
  asked?: boolean;
  /** 화면에서 물은 종류 (zimo·discard·call …) */
  askKind?: string | null;
  /** MIAI 후보(같은 수 합침, 확률 순) */
  cands?: Cand[];
  /** 어느 국의 판단인가 */
  kyoku?: { key: string; label: string };
  /** 내 응답 번호 (무르면 이 번호부터 뺀다) */
  i?: number;
}

/** 내 수 하나에 대한 MIAI 판정. 집계(eval·evalKyoku)는 늘 이 목록에서 다시 만든다 */
interface JudgeRec {
  i: number;
  kyoku?: { key: string; label: string };
  /** 1순위와 같은 수 */
  same: boolean;
  /** 내 수 확률 ÷ 1순위 확률 (최대 1) */
  ratio: number;
  p: number;
  /** 1부터, 후보에 없으면 0 */
  rank: number;
}

/** 국별 AI 평가 */
export interface KyokuEval extends EvalStats {
  key: string;
  /** 예: "동 1국", "남 2국 1본장" */
  label: string;
}

/** 방금 둔 수에 대한 AI 판정 */
export interface MoveJudge {
  human: Record<string, string> | undefined;
  /** 1순위와 같은 수 */
  same: boolean;
  /** MIAI 가 본 내 수 확률, 순위(1부터, 후보에 없으면 0), 1순위와 그 확률 */
  p: number;
  rank: number;
  best: Record<string, string> | undefined;
  bestP: number;
  /** 결정 종류: 내 차례(버리기) / 남의 패(울기·패스) */
  claim: boolean;
}

/** 입문(kobalab 0004) / 초보(kobalab 최신) / 중급(MIAI + 실수) / 고수(MIAI) */
export type Level = 'intro' | 'beginner' | 'mid' | 'expert';
export type Style = 'A' | 'B' | 'C';
export type OpponentField = 'level' | 'mistake' | 'style' | 'habit' | 'power' | 'guard';

export interface Opponent {
  name: string;
  icon: string;
  level: Level;
  /** 중급 실수 정도: 1 많음 / 2 보통 / 3 적음 */
  mistake?: 1 | 2 | 3;
  /** 중급·고수 성향: A 공격 / B 밸런스 / C 수비 */
  style?: Style;
  habit?: Habit;
  power?: 1 | 2 | 3;
  /** 초보 리치 수비: 1 약 / 2 보통 / 3 강(kobalab 그대로, 기본) */
  guard?: 1 | 2 | 3;
  /** 랜덤으로 정해져 대국 중엔 가려 둘 항목 */
  hidden?: OpponentField[];
}

export const MISTAKE_RATE = { 1: 0.3, 2: 0.18, 3: 0.09 } as const;
/** 초보 리치 수비: 리치가 들어왔을 때 오리는 확률 */
export const FOLD_RATE = { 1: 0.2, 2: 0.55, 3: 1 } as const;
export const usesMiai = (o: Opponent) => o.level === 'mid' || o.level === 'expert';

/** 상대 MIAI 의 답을 한 수에 기다리는 시간(ms). 넘으면 그 수는 kobalab AI 가 둔다 */
const OPPONENT_WAIT = 8000;

function createOpponent(o: Opponent, length: GameLength, miai?: MiaiBackend): any {
  if (o.level === 'intro') return new LegacyAI();
  if (usesMiai(o) && miai) {
    return new MiaiPlayer(miai, {
      bot: o.style ?? 'B',
      mistake: o.level === 'mid' ? MISTAKE_RATE[o.mistake ?? 2] : 0,
      habit: o.habit ?? 'none',
      power: o.power ?? 2,
      eastOnly: length === 'tonpu',
    }, OPPONENT_WAIT);
  }
  if (o.level === 'beginner' && o.guard && o.guard < 3) return new SoftAI(FOLD_RATE[o.guard]);
  return new AI();
}

export interface GameConfig {
  length: GameLength;
  /** 내 오른쪽부터가 아니라 플레이어 번호 1,2,3 의 상대 */
  opponents: Opponent[];
  /** 설정 화면에서 고른 값(랜덤 포함). 다음 판에서 랜덤을 새로 뽑을 때 쓴다 */
  seats?: SeatSetup[];
  /** 랭크전이면 시작할 때의 단계 */
  ranked?: { step: number };
}

/** 껐다 켜도 이어서 둘 수 있도록 저장하는 내용: 패산 + 모든 자리의 응답 기록 */
export interface SaveData {
  v: 1;
  config: GameConfig;
  qijia: number;
  title: string;
  startedAt: number;
  walls: string[][];
  replies: (Record<string, string> | null)[][];
  /** 이 대국에서 추천을 봤는가 */
  practice?: boolean;
  /** 진행 중인 실력 평가 집계 */
  eval?: EvalStats;
  /** 무르기 지점: 내가 직접 고른 타패의 응답 번호(모든 자리의 응답 기록이 이 번호에서 같은 메시지를 가리킨다) */
  undo?: number[];
  /** 국별 AI 평가 */
  evalKyoku?: KyokuEval[];
  /** 수마다의 AI 판정 */
  judges?: JudgeRec[];
  /** 두었지만 MIAI 답이 아직 오지 않은 수. 무르거나 껐다 켜도 이어서 판정한다 */
  unjudged?: { i: number; ask: string }[];
  /** 예전 버전에서 두던 대국: 수마다의 판정이 없던 때까지의 집계와, 그때의 무르기 지점별 집계 */
  evalBase?: { eval?: EvalStats; kyoku?: KyokuEval[] };
  undoEval?: (EvalStats | null | false)[];
  undoKyoku?: (KyokuEval[] | false)[];
}

export interface HistoryEntry {
  at: number;
  length: GameLength;
  names: string[];
  rank: number[];
  point: string[];
  defen: number[];
  opponents?: Opponent[];
  /** 추천을 보며 둔 연습 대국 */
  practice?: boolean;
  /** 랭크전이었다면 단위 변화 */
  ranked?: { before: { i: number; pts: number }; after: { i: number; pts: number }; delta: number; promoted: boolean; demoted: boolean };
  stats?: GameStats;
  eval?: EvalStats;
  /** 국별 AI 평가 */
  evalKyoku?: KyokuEval[];
  /** 전체 기록이 IndexedDB 에 저장돼 있다(복기 가능) */
  hasPaipu?: boolean;
}

export interface Storage {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

export const SAVE_KEY = 'saebyeokjak.current';
export const HISTORY_KEY = 'saebyeokjak.history';

export const browserStorage: Storage = {
  get: (k) => localStorage.getItem(k),
  set: (k, v) => localStorage.setItem(k, v),
  remove: (k) => localStorage.removeItem(k),
};

/** 수마다의 판정에서 판 전체·국별 집계를 다시 만든다 */
function recount(d: SaveData) {
  const base = JSON.parse(JSON.stringify(d.evalBase ?? {})) as NonNullable<SaveData['evalBase']>;
  let total = base.eval;
  const kyoku = base.kyoku ?? [];
  const add = (e: EvalStats, j: JudgeRec) => {
    e.n++;
    e.miai++;
    if (j.same) {
      e.agree++;
      e.agreeMiai = (e.agreeMiai ?? 0) + 1;
    }
    e.rated = (e.rated ?? 0) + 1;
    e.ratio = (e.ratio ?? 0) + j.ratio;
    e.prob = (e.prob ?? 0) + j.p;
    if (j.rank >= 1 && j.rank <= 3) e.top3 = (e.top3 ?? 0) + 1;
    if (j.p < BAD_PROB) e.bad = (e.bad ?? 0) + 1;
  };
  for (const j of [...(d.judges ?? [])].sort((a, b) => a.i - b.i)) {
    add((total ??= { n: 0, agree: 0, miai: 0 }), j);
    if (!j.kyoku) continue;
    let k = kyoku.find((x) => x.key === j.kyoku!.key);
    if (!k) kyoku.push((k = { ...j.kyoku, n: 0, agree: 0, miai: 0 }));
    add(k, j);
  }
  d.eval = total;
  d.evalKyoku = kyoku;
}

export function loadSave(storage: Storage): SaveData | null {
  try {
    const raw = storage.get(SAVE_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw);
    return d && d.v === 1 ? d : null;
  } catch {
    return null;
  }
}

export function loadHistory(storage: Storage): HistoryEntry[] {
  try {
    return JSON.parse(storage.get(HISTORY_KEY) || '[]');
  } catch {
    return [];
  }
}

const REPLY_FN: Record<string, string> = {
  kaiju: 'reply_kaiju', qipai: 'reply_qipai', zimo: 'reply_zimo',
  dapai: 'reply_dapai', fulou: 'reply_fulou', gang: 'reply_gang',
  gangzimo: 'reply_zimo', hule: 'reply_hule', pingju: 'reply_pingju',
};

/** 추천 후보 한 줄: 응답과 MIAI 확률 */
export type HintCand = Cand;

/**
 * 엔진과 각 자리 사이에 끼어 응답을 기록하고, 이어하기 때는 기록을 그대로 돌려준다.
 * 기록이 끝나는 지점부터는 실제 플레이어(AI 또는 나)에게 넘긴다.
 */
class SeatProxy {
  inner: any;
  log: (Record<string, string> | null)[];
  session: GameSession;
  idx = 0;
  isHuman: boolean;
  seat = 0;

  constructor(inner: any, log: (Record<string, string> | null)[], session: GameSession, isHuman: boolean) {
    this.inner = inner;
    this.log = log;
    this.session = session;
    this.isHuman = isHuman;
  }

  setSeat(i: number) {
    this.seat = i;
    return this;
  }

  action(msg: any, cb?: (r?: any) => void) {
    if (!cb) {
      this.inner.action(msg);
      if (this.isHuman) {
        this.session.advise(msg, false);
        if (this.session.live) this.session.onEvent(msg);
        this.session.emit();
      }
      return;
    }
    if (this.idx < this.log.length) {
      const my = this.idx++;
      const r = this.log[my];
      this.inner.action(msg);
      if (this.isHuman && !this.session.rejudge(msg, my, r ?? undefined)) this.session.advise(msg, false);
      cb(r ?? undefined);
      return;
    }
    this.session.goLive();
    const my = this.idx++;
    const start = Date.now();
    const think = this.isHuman ? 0 : this.session.thinkTime(msg, this.seat);
    if (this.isHuman) {
      this.session.onEvent(msg);
      this.session.advise(msg, true);
    }
    this.inner.action(msg, (reply?: Record<string, string>) => {
      this.log[my] = reply ?? null;
      if (this.isHuman) {
        const ask = this.session.human.lastAsk;
        if (reply?.dapai && (ask === 'zimo' || ask === 'discard')) {
          (this.session.data.undo ??= []).push(my);
        }
        this.session.noteHumanReply(reply, my);
      }
      this.session.scheduleSave();
      // 사람처럼 생각하는 시간: 계산이 일찍 끝나도 조금 기다렸다 낸다
      const wait = think - (Date.now() - start);
      if (wait > 0) setTimeout(() => { if (!this.session.disposed) cb(reply); }, wait);
      else cb(reply);
    });
    if (this.isHuman) this.session.emit();
  }
}

export interface Callout {
  name: string;
  /** 자리(바람) 번호 */
  l: number;
  at: number;
}

export class GameSession {
  data: SaveData;
  human: HumanPlayer;
  game: any;
  storage: Storage;
  live = false;
  ended = false;
  callout: Callout | null = null;
  onFinish: (paipu: any) => void = () => {};
  /** 대국 결과를 전적에 남기기 직전에 불린다. 돌려준 값은 전적에 함께 저장된다(랭크 반영용) */
  beforeRecord: (entry: HistoryEntry) => Partial<HistoryEntry> | void = () => {};
  /** 랭크전 결과(최종 결과 창에 보여 주기용) */
  rankChange: any = null;
  /** 이 대국에서 새로 달성한 업적 */
  newAchievements: { icon: string; name: string }[] = [];
  /** 추천(연습용): 내 자리를 같이 보는 AI 와 그 AI 의 이번 수 */
  advisor: MiaiPlayer | null = null;
  /** top: 1~3순위, all: 합친 전체 후보(버튼별 확률용) */
  /** 방금 둔 수에 대한 AI 판정 (대국 중 평점 보기에서 보여 준다) */
  lastJudge: MoveJudge | null = null;
  hint: { reply: Record<string, string> | undefined; top: HintCand[]; all: HintCand[] } | null = null;
  /** MIAI 가 판단하지 못하는 이유 (모델 없음 / 오류). 잘 되면 null */
  miaiIssue: 'missing' | 'error' | null = null;
  /** 대국이 끝나 전적에 남긴 항목 (결과 창에서 바로 분석할 때 쓴다) */
  entry: HistoryEntry | null = null;
  /** 위험패 표시(연습): 내 차례에 패마다 방총 확률 */
  danger: Map<string, number> | null = null;
  private hintSeq = 0;
  private evalCur: EvalSlot | null = null;
  /** 내 자리에 오는 모든 게임 메시지(소리 내기용). 실제 진행 중일 때만 */
  onEvent: (msg: any) => void = () => {};
  disposed = false;
  private listeners = new Set<() => void>();
  private saveTimer: any = null;
  private wallIndex = 0;
  private inners: any[] = [];

  constructor(opts: {
    config?: GameConfig;
    saved?: SaveData;
    settings: PlaySettings;
    storage: Storage;
    seat0?: any;
    speed?: number;
    miai?: MiaiBackend;
    /** 추천용 MIAI 창구. 없으면 추천 기능을 쓰지 않는다 */
    advisorBackend?: MiaiBackend;
  }) {
    this.storage = opts.storage;
    const cfg = opts.saved?.config ?? opts.config!;
    this.data = opts.saved ?? {
      v: 1,
      config: cfg,
      qijia: Math.floor(Math.random() * 4),
      title: '새벽작\n' + new Date().toLocaleString('ko-KR'),
      startedAt: Date.now(),
      walls: [],
      replies: [[], [], [], []],
    };
    // 예전 버전에서 두던 대국: 그때까지의 집계는 그대로 두고 그 위에 더한다
    if (!this.data.judges) {
      if (this.data.eval) this.data.evalBase = { eval: this.data.eval, kyoku: this.data.evalKyoku };
      this.data.judges = [];
    }
    this.human = new HumanPlayer(opts.settings);
    this.human.listener = () => this.emit();
    if (opts.advisorBackend) {
      this.advisor = new MiaiPlayer(opts.advisorBackend, {
        bot: 'B', mistake: 0, habit: 'none', power: 2, eastOnly: cfg.length === 'tonpu',
      });
    }
    const inners = [opts.seat0 ?? this.human, ...cfg.opponents.map((o) => createOpponent(o, cfg.length, opts.miai))];
    this.inners = inners;
    for (const p of inners) if (p instanceof MiaiPlayer) p.onDown = () => this.emit();
    const proxies = inners.map((p, i) => new SeatProxy(p, this.data.replies[i], this, i === 0 && !opts.seat0).setSeat(i));

    const self = this;
    const rule = makeRule(cfg.length);
    class RecordingGame extends Majiang.Game {
      constructor(...args: any[]) {
        super(...args);
      }
      qipai() {
        const shan = new Majiang.Shan(rule);
        const n = self.wallIndex++;
        if (n < self.data.walls.length) {
          shan._pai = self.data.walls[n].slice();
          shan._baopai = [shan._pai[4]];
          shan._fubaopai = rule['裏ドラあり'] ? [shan._pai[9]] : null;
        } else {
          self.data.walls.push(shan._pai.slice());
          self.scheduleSave();
        }
        super.qipai(shan);
      }
    }
    this.game = new RecordingGame(proxies, (paipu: any) => this.finish(paipu), rule, this.data.title);
    this.game.model.player = ['나', ...cfg.opponents.map((o) => o.name)];
    this.game.handler = () => this.recordResult();
    this.game.speed = opts.speed ?? 2;
    this.game.view = {
      kaiju() {}, redraw() {}, update() {}, summary() {},
      say: (name: string, l: number) => {
        this.callout = { name, l, at: Date.now() };
        this.emit();
      },
    };
  }

  get config() { return this.data.config; }

  /** 이 상대의 MIAI 가 끊겨 초보 AI 가 대신 두고 있는가 */
  miaiDown(id: number): boolean {
    const p = this.inners[id];
    return p instanceof MiaiPlayer && p.down;
  }

  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }

  emit() {
    for (const fn of this.listeners) fn();
  }

  goLive() {
    this.live = true;
  }

  set speed(n: number) { this.game.speed = n; }

  /**
   * 추천 AI 에게 내 자리 메시지를 똑같이 보여 준다. 추천이 켜져 있고 실제 진행 중이면
   * 그 AI 가 둘 수를 받아 hint 에 둔다. 추천을 한 번이라도 본 대국은 연습 대국으로 기록한다.
   */
  advise(msg: any, live: boolean) {
    const adv = this.advisor;
    if (!adv) return;
    const seq = ++this.hintSeq;
    this.hint = null;
    this.danger = null;
    if (!live) {
      adv.action(msg);
      return;
    }
    // 랭크전에서는 추천을 보여 주지 않는다(평가용 비교는 계속)
    const showHint = !!(this.human.settings as any).hints && !this.data.config.ranked;
    const showDanger = !!(this.human.settings as any).showDanger && !this.data.config.ranked;
    adv.wantDanger = showDanger;
    let wasRiichi = false;
    try {
      wasRiichi = !!this.human.shoupai?.lizhi;
    } catch {
      /* 아직 자리가 안 정해졌으면 무시 */
    }
    // 실력 평가: 이번 메시지에서 내 수와 AI 의 1순위를 비교한다
    const ev: EvalSlot = { counted: false, aiDone: false, humanDone: false, wasRiichi };
    this.evalCur = ev;
    this.askAdvisor(msg, ev, (reply, all) => {
      if (showDanger && seq === this.hintSeq && adv.lastDanger) {
        this.danger = adv.lastDanger;
        this.markPractice();
        this.emit();
      }
      // 랭크전이 아니면 늘 계산해 둔다: 늘 보기(설정) 또는 그 턴만 보기(💡 버튼)로 화면에 낸다
      if (!all || this.data.config.ranked || seq !== this.hintSeq) return;
      if (!reply || !Object.keys(reply).length) {
        // 남의 패에 대해 아무것도 안 하는 게 추천이면 '패스' 를 보여 준다
        if (!msg.dapai && !msg.gang) return;
      }
      this.hint = { reply, top: topOf(all), all };
      if (showHint) this.markPractice();
      this.emit();
    });
  }

  /** 이 메시지에서 MIAI 라면 무엇을 둘지 묻고, 답이 오면 평가에 반영한다 */
  private askAdvisor(msg: any, ev: EvalSlot, done?: (reply: Record<string, string> | undefined, all: Cand[] | undefined) => void) {
    const adv = this.advisor!;
    try {
      const m = this.human._model;
      ev.kyoku = {
        key: `${m.zhuangfeng}-${m.jushu}-${m.changbang}`,
        label: `${windName(m.zhuangfeng)} ${m.jushu + 1}국${m.changbang ? ` ${m.changbang}본장` : ''}`,
      };
    } catch {
      /* 국 정보가 아직 없으면 판 전체에만 센다 */
    }
    adv.action(msg, (reply?: Record<string, string>) => {
      if (this.disposed) return;
      ev.ai = reply;
      ev.aiDone = true;
      // AI 판단은 MIAI 만 한다: 안에 같이 도는 kobalab 의 답은 추천에도 평가에도 쓰지 않는다
      const decided = !!ev.aiDecided;
      const all = decided && adv.lastSource === 'miai' && adv.lastCands ? mergeCands(adv.lastCands) : undefined;
      ev.cands = all;
      if (decided) {
        const issue = !adv.lastError ? null : adv.lastUnavailable ? 'missing' : 'error';
        if (issue !== this.miaiIssue) {
          this.miaiIssue = issue;
          this.emit();
        }
      }
      this.tryEval(ev);
      done?.(reply, all);
    });
    // 고를 게 있는 순간이었는지는 메시지를 받은 즉시 정해진다(답은 나중에 올 수 있다)
    ev.aiDecided ??= adv.lastDecided;
  }

  /** 기록을 다시 돌리는 중: 그때 MIAI 답을 받지 못한 수면 지금 판정한다. 했으면 true */
  rejudge(msg: any, i: number, reply: Record<string, string> | undefined): boolean {
    const u = this.data.unjudged?.find((x) => x.i === i);
    if (!u || !this.advisor) return false;
    this.askAdvisor(msg, { counted: false, aiDone: false, humanDone: true, wasRiichi: false, human: reply, asked: true, askKind: u.ask, i });
    return true;
  }

  /** 💡 버튼으로 이번 턴 추천을 봤다 */
  peekHint() {
    this.markPractice();
  }

  /** 추천·위험패를 본 대국은 연습 대국으로 */
  private markPractice() {
    if (this.data.practice) return;
    this.data.practice = true;
    this.scheduleSave();
  }

  /** 내가 답한 순간 (평가용) */
  noteHumanReply(reply: Record<string, string> | undefined, i: number) {
    const ev = this.evalCur;
    if (!ev || ev.humanDone) return;
    ev.human = reply;
    ev.humanDone = true;
    ev.asked = !!this.human.lastAsk;
    ev.askKind = this.human.lastAsk;
    ev.i = i;
    if (!ev.aiDone && ev.aiDecided && ev.asked && !ev.wasRiichi) (this.data.unjudged ??= []).push({ i, ask: ev.askKind! });
    this.tryEval(ev);
  }

  private tryEval(ev: EvalSlot) {
    if (ev.counted || !ev.aiDone || !ev.humanDone) return;
    ev.counted = true;
    if (this.data.unjudged) this.data.unjudged = this.data.unjudged.filter((x) => x.i !== ev.i);
    // 실제로 고를 게 있었던 순간만 센다(리치 후 자동 쯔모기리, 묻지 않고 넘어간 울기 제외)
    if (!ev.aiDecided || !ev.asked || ev.wasRiichi) return;
    // 후보가 이 결정의 것인지 확인한다: 울기를 물었는데 "패 버리기" 후보면(또는 그 반대) 평가에 쓰지 않는다
    const claimAsk = ev.askKind === "call";
    const fits = (x: Cand[]) => (claimAsk ? !x.some((y) => y.reply?.dapai) : !x.some((y) => y.reply?.fulou || !y.reply || !Object.keys(y.reply).length));
    const c = ev.cands?.length && ev.cands[0].prob > 0 && fits(ev.cands) ? ev.cands : null;
    // MIAI 가 답하지 못한 수는 세지 않는다(다른 AI 로 대신 재지 않는다)
    if (!c) return;
    const p = probOf(c, ev.human);
    const i = c.findIndex((x) => sameDecision(x.reply, ev.human));
    const same = i === 0;
    // NAGA·Mortal 처럼 1순위만이 아니라 내 수를 AI 가 얼마나 좋게 봤는지로 매긴다
    (this.data.judges ??= []).push({ i: ev.i!, kyoku: ev.kyoku, same, ratio: Math.min(1, p / c[0].prob), p, rank: i + 1 });
    recount(this.data);
    this.updateRecorded();
    this.lastJudge = {
      human: ev.human, same, claim: claimAsk, p, rank: i + 1, best: c[0].reply, bestP: c[0].prob,
    };
    this.emit();
    this.scheduleSave();
  }

  /** 대국이 끝난 뒤에 마지막 판정이 오면 이미 남긴 전적에도 넣는다 */
  private updateRecorded() {
    if (!this.entry) return;
    const now = { eval: this.data.eval, evalKyoku: this.data.evalKyoku };
    Object.assign(this.entry, now);
    const hist = loadHistory(this.storage);
    const h = hist.find((x) => x.at === this.entry!.at);
    if (!h) return;
    Object.assign(h, now);
    this.storage.set(HISTORY_KEY, JSON.stringify(hist));
  }

  /**
   * AI 가 자기 차례에 생각하는 시간(ms). 매번 조금씩 달라서 기계적인 박자를 없앤다.
   * 리치 중에는 쯔모기리라 짧게, 남의 패에 대한 응답(울기 여부)은 기다리지 않는다.
   */
  thinkTime(msg: any, seat: number): number {
    const sp = this.game.speed;
    if (!sp) return 0;
    const m = this.game.model;
    const turn = msg.zimo ?? msg.gangzimo ?? msg.fulou;
    if (!turn || m.player_id[turn.l] !== seat) return 0;
    const fast = sp < 1;
    const lizhi = m.shoupai[turn.l]?.lizhi;
    const [lo, hi] = lizhi ? (fast ? [120, 220] : [250, 450]) : fast ? [150, 450] : [350, 1150];
    // 대부분은 짧게, 가끔 길게
    return lo + (hi - lo) * Math.pow(Math.random(), 1.8);
  }

  /** 새 대국이면 바로 시작, 저장된 대국이면 기록을 빠르게 다시 돌린 뒤 이어서 시작 */
  start() {
    const g = this.game;
    const resuming = this.data.replies.some((r) => r.length > 0);
    if (!resuming) {
      this.live = true;
      g.kaiju(this.data.qijia);
      return;
    }
    const view = g.view;
    g.view = null;
    g._sync = true;
    g.kaiju(this.data.qijia);
    let guard = 0;
    while (!this.live && guard++ < 200000) {
      const fn = REPLY_FN[g._status];
      if (!fn) break;
      if (g._reply.filter((x: any) => x).length < 4) break;
      g[fn]();
    }
    g._sync = false;
    g.view = view;
    if (g._reply.filter((x: any) => x).length === 4 && !g._timeout_id) {
      g._timeout_id = setTimeout(() => g.next(), 0);
    }
    this.emit();
  }

  scheduleSave() {
    // 무르기로 버려진 세션이 늦게 온 응답으로 저장을 덮어쓰면 안 된다
    if (this.disposed || this.ended || this.saveTimer) return;
    this.saveTimer = setTimeout(() => this.saveNow(), 250);
  }

  saveNow() {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    if (this.ended) return;
    this.storage.set(SAVE_KEY, JSON.stringify(this.data));
  }

  /** 대국 종료(최종 결과가 나온 순간): 전적에 남기고 이어하기 저장은 지운다 */
  private recordResult() {
    if (this.ended) return;
    this.ended = true;
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    this.storage.remove(SAVE_KEY);
    const p = this.game._paipu;
    const hist = loadHistory(this.storage);
    const entry: HistoryEntry = {
      at: Date.now(),
      length: this.data.config.length,
      names: this.game.model.player.slice(),
      rank: p.rank.slice(),
      point: p.point.slice(),
      defen: p.defen.slice(),
      opponents: this.data.config.opponents,
      practice: !!this.data.practice && !this.data.config.ranked,
      stats: analyzePaipu(p),
      eval: this.data.eval,
      evalKyoku: this.data.evalKyoku,
    };
    Object.assign(entry, this.beforeRecord(entry) ?? {});
    this.entry = entry;
    hist.push(entry);
    this.storage.set(HISTORY_KEY, JSON.stringify(hist.slice(-1000)));
  }

  private finish(paipu: any) {
    this.onFinish(paipu);
  }

  /** 무를 수 있는가: 끝나지 않았고, 내가 직접 버린 패가 있다 (랭크전도 된다) */
  get canUndo() {
    return !this.ended && !!this.data.undo?.length;
  }

  /**
   * 마지막으로 직접 버린 패 직전으로 되돌린 저장 데이터. 이걸로 새 세션을 만들면 그 순간부터 다시 둔다.
   * 엔진은 메시지를 네 자리 모두에 보내므로 네 자리의 응답 기록을 같은 번호에서 자르면 된다.
   * 자유 대국은 무르기를 쓰면 연습 대국이 된다. 랭크전은 그대로 랭크 포인트·전적에 들어간다.
   */
  undoData(): SaveData | null {
    if (!this.canUndo) return null;
    const d: SaveData = JSON.parse(JSON.stringify(this.data));
    // 예전 버전에서 둔 수까지 무르면 그때 남긴 집계로 되돌린다 (false 는 모름: 그대로 둔다)
    if (d.undoEval?.length === d.undo!.length) {
      const ev = d.undoEval.pop();
      const ks = d.undoKyoku?.length === d.undo!.length ? d.undoKyoku.pop() : false;
      if (ev === null) delete d.evalBase;
      else if (ev) d.evalBase = { eval: ev, kyoku: ks || d.evalBase?.kyoku };
    }
    const k = d.undo!.pop()!;
    d.replies = d.replies.map((r) => r.slice(0, k));
    // 무른 수(와 그 뒤 판단)는 AI 평가에서 뺀다
    d.judges = (d.judges ?? []).filter((j) => j.i < k);
    d.unjudged = d.unjudged?.filter((j) => j.i < k);
    recount(d);
    if (!d.config.ranked) d.practice = true;
    return d;
  }

  /** 대국을 멈춘다(홈으로 나갈 때). 저장은 그대로 남는다. */
  dispose() {
    this.disposed = true;
    this.saveNow();
    this.game.stop();
    for (const p of this.inners) p.dispose?.();
    this.advisor?.dispose();
    this.listeners.clear();
  }
}
