/**
 * MIAI 자리: 마작 엔진(kobalab) 메시지를 MJAI 이벤트로 바꿔 MIAI 에 넣고,
 * MIAI 가 고른 수(상위 후보들)에 실수율·버릇을 얹어 kobalab 응답으로 돌려준다.
 * MIAI 가 실패하면 안에 같이 돌고 있는 kobalab AI 의 판단으로 대신한다.
 */
import AI from '@kobalab/majiang-ai';
import type { Candidate, MjaiEvent, StepResult } from './miai-core.ts';

export interface MiaiBackend {
  open(seat: number, bot: string, eastOnly: boolean): Promise<number>;
  feed(sid: number, events: MjaiEvent[], withOutcome?: boolean): Promise<StepResult>;
  close(sid: number): void;
}

export type Habit = 'none' | 'naki' | 'riichi' | 'dama' | 'value';

export interface MiaiStyle {
  /** A 공격 / B 밸런스 / C 수비 */
  bot: 'A' | 'B' | 'C';
  /** 0 이면 실수 없음(고수). 0~1 사이: 최선수 대신 차선수를 고를 확률 */
  mistake: number;
  habit: Habit;
  /** 1 약 / 2 중 / 3 강 */
  power: 1 | 2 | 3;
  eastOnly: boolean;
}

type Reply = Record<string, string> | undefined;

const HONOR = ['E', 'S', 'W', 'N', 'P', 'F', 'C'];

/** kobalab 패(m1, m0, z5 …) → MJAI 패(1m, 5mr, P …) */
export function toMjai(p: string): string {
  const s = p[0], n = p[1];
  if (s === 'z') return HONOR[+n - 1];
  if (n === '0') return '5' + s + 'r';
  return n + s;
}

/** MJAI 패 → kobalab 패 */
export function fromMjai(t: string): string {
  const h = HONOR.indexOf(t);
  if (h >= 0) return 'z' + (h + 1);
  if (t.endsWith('r')) return t[1] + '0';
  return t[1] + t[0];
}

/** 'm123p55z11' 같은 손패 문자열에서 패 목록(쯔모·부로 제외) */
function handTiles(str: string): string[] {
  const out: string[] = [];
  const body = str.split(',')[0];
  let s = '';
  for (const ch of body) {
    if ('mpsz'.includes(ch)) s = ch;
    else if (/\d/.test(ch) && s) out.push(s + ch);
  }
  return out;
}

/** 부로 문자열 'm3-45', 'p55=5', 'z111+1' … 을 패 목록과 표시(울어온 패 위치)로 */
function parseMeld(m: string) {
  const s = m[0];
  const tiles: string[] = [];
  let claimed = -1;
  let dir = '';
  for (const ch of m.slice(1)) {
    if (/\d/.test(ch)) tiles.push(s + ch);
    else if ('+=-'.includes(ch)) {
      claimed = tiles.length - 1;
      dir = ch;
    }
  }
  return { tiles, claimed, dir };
}

/** MIAI 패 순서(37장): 1m~9m, 1p~9p, 1s~9s, 동남서북백발중, 5mr 5pr 5sr */
const ORDER37 = [
  ...['m', 'p', 's'].flatMap((s) => [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => s + n)),
  ...[1, 2, 3, 4, 5, 6, 7].map((n) => 'z' + n),
  'm0', 'p0', 's0',
];

/** 패마다 "누군가에게 방총할 확률" = 1 − 모든 상대에게 안전할 확률 */
function dangerMap(td: { physical_tiles: number; opponents: number; classes: number; probs: number[] }) {
  const m = new Map<string, number>();
  for (let t = 0; t < td.physical_tiles && t < ORDER37.length; t++) {
    let safe = 1;
    for (let o = 0; o < td.opponents; o++) safe *= td.probs[(t * td.opponents + o) * td.classes];
    m.set(ORDER37[t], Math.max(0, Math.min(1, 1 - safe)));
  }
  return m;
}

const sameMultiset = (a: string[], b: string[]) => a.slice().sort().join() === b.slice().sort().join();

/** 버릇 강도별로 버릇대로 둘 확률: 약 / 중 / 강 */
const HABIT_CHANCE = [0, 0.35, 0.65, 0.9];

export class MiaiPlayer {
  private backup = new AI();
  private backend: MiaiBackend;
  private style: MiaiStyle;
  private sid: Promise<number> | null = null;
  private buf: MjaiEvent[] = [];
  private gameStarted = false;
  private pendingReach = -1;
  private disposed = false;
  /** 남의 타패·가깡에 대해 미리 계산한 선택지 */
  private claim: { p: string; ron: boolean; chi: string[]; peng: string[]; gang: string[] } | null = null;
  /** 이번 쯔모가 영상(깡 뒤) 쯔모인가 */
  private rinshan = false;
  /** 엔진 오류로 kobalab AI 가 대신 둔 횟수 */
  failures = 0;
  /** MIAI 후보 중 둘 수 있는 게 없어 대신 둔 횟수 */
  fallbacks = 0;
  decisions = 0;
  /** 위험도도 계산할까(추천 AI 에서만) */
  wantDanger = false;
  /** 마지막 내 차례의 패별 방총 위험도 0~1 (kobalab 표기 'm5', 'm0' …) */
  lastDanger: Map<string, number> | null = null;
  /** 마지막 결정을 누가 했는지(추천 표시용) */
  lastSource: 'miai' | 'kobalab' = 'kobalab';
  /** 마지막 메시지가 실제로 고를 게 있는 순간이었나 */
  lastDecided = false;
  /** 마지막 결정의 종류와 MIAI 원래 결과(복기용) */
  lastKind: 'turn' | 'claim' | null = null;
  lastResult: StepResult | null = null;
  /** 마지막 결정의 MIAI 후보(둘 수 있는 것만, 확률 순). 실수·버릇을 넣기 전 원래 순위 */
  lastCands: { reply: Reply | undefined; prob: number }[] | null = null;
  /** 점검용: MIAI 후보를 하나도 못 쓸 때 */
  onFallback?: (info: unknown) => void;

  constructor(backend: MiaiBackend, style: MiaiStyle) {
    this.backend = backend;
    this.style = style;
  }

  dispose() {
    this.disposed = true;
    this.sid?.then((id) => this.backend.close(id)).catch(() => {});
  }

  private get b(): any { return this.backup; }
  private idOf(l: number): number { return this.b._model.player_id[l]; }

  action(msg: any, cb?: (r?: any) => void) {
    // 선택지는 kobalab AI 가 메시지를 반영하기 전에 계산해야 정확하다(후리텐 처리 순서 때문).
    const decide = cb ? this.needDecision(msg) : null;
    this.lastDecided = !!decide;
    this.lastKind = decide;
    this.lastCands = null;

    let backupReply: Reply;
    this.backup.action(msg, cb ? (r?: Reply) => { backupReply = r; } : undefined);
    this.translate(msg);
    if (!cb) return;
    if (!decide) return cb(backupReply);

    this.run(decide).then(
      (r) => {
        if (r === null) this.fallbacks++;
        this.lastSource = r === null ? 'kobalab' : 'miai';
        if (!this.disposed) cb(r === null ? backupReply : r);
      },
      () => { this.failures++; this.lastSource = 'kobalab'; if (!this.disposed) cb(backupReply); },
    );
  }

  /** 이 메시지에서 MIAI 에게 물어볼 필요가 있는가 */
  private needDecision(msg: any): 'turn' | 'claim' | null {
    const b = this.b;
    const me = b._menfeng;
    if (msg.zimo || msg.gangzimo) {
      this.rinshan = !!msg.gangzimo;
      return (msg.zimo ?? msg.gangzimo).l === me ? 'turn' : null;
    }
    if (msg.fulou) {
      this.rinshan = false;
      return msg.fulou.l === me ? 'turn' : null;
    }
    if (msg.dapai && msg.dapai.l !== me) {
      const d = msg.dapai;
      const p = d.p.slice(0, 2) + ['', '+', '=', '-'][(4 + d.l - me) % 4];
      const sp = b.shoupai;
      const ron = !!b.allow_hule(sp, p);
      const chi = sp.lizhi ? [] : b.get_chi_mianzi(sp, p) || [];
      const peng = sp.lizhi ? [] : b.get_peng_mianzi(sp, p) || [];
      const gang = sp.lizhi ? [] : b.get_gang_mianzi(sp, p) || [];
      this.claim = { p, ron, chi, peng, gang };
      return ron || chi.length || peng.length || gang.length ? 'claim' : null;
    }
    if (msg.gang && msg.gang.l !== me) {
      const g = msg.gang;
      if (!g.m.match(/[\+\=\-]/)) return null; // 암깡 창깡(국사)은 다루지 않는다
      const p = g.m[0] + g.m.slice(-1) + ['', '+', '=', '-'][(4 + g.l - me) % 4];
      const ron = !!b.allow_hule(b.shoupai, p, true);
      this.claim = { p, ron, chi: [], peng: [], gang: [] };
      return ron ? 'claim' : null;
    }
    return null;
  }

  private acceptReach() {
    if (this.pendingReach >= 0) {
      this.buf.push({ type: 'reach_accepted', actor: this.pendingReach });
      this.pendingReach = -1;
    }
  }

  /** kobalab 메시지 → MJAI 이벤트(버퍼에 쌓아 두고 결정할 때 한꺼번에 넣는다) */
  private translate(msg: any) {
    const b = this.b;
    if (msg.qipai) {
      const q = msg.qipai;
      const me = b._menfeng;
      const tehais: string[][] = [[], [], [], []];
      const scores = [0, 0, 0, 0];
      for (let l = 0; l < 4; l++) {
        const id = this.idOf(l);
        scores[id] = q.defen[l];
        tehais[id] = l === me ? handTiles(q.shoupai[l]).map(toMjai) : Array(13).fill('?');
      }
      this.pendingReach = -1;
      this.buf = this.gameStarted ? [] : [{ type: 'start_game' }];
      this.buf.push({
        type: 'start_kyoku',
        bakaze: 'ESWN'[q.zhuangfeng],
        kyoku: q.jushu + 1,
        honba: q.changbang,
        kyotaku: q.lizhibang,
        oya: this.idOf(0),
        dora_marker: toMjai(q.baopai),
        scores,
        tehais,
      });
      return;
    }
    const z = msg.zimo ?? msg.gangzimo;
    if (z) {
      this.acceptReach();
      this.buf.push({ type: 'tsumo', actor: this.idOf(z.l), pai: z.l === b._menfeng ? toMjai(z.p) : '?' });
      return;
    }
    if (msg.dapai) {
      const d = msg.dapai;
      const actor = this.idOf(d.l);
      if (d.p.includes('*')) {
        this.buf.push({ type: 'reach', actor });
        this.pendingReach = actor;
      }
      this.buf.push({ type: 'dahai', actor, pai: toMjai(d.p.slice(0, 2)), tsumogiri: d.p.includes('_') });
      return;
    }
    if (msg.fulou) {
      this.acceptReach();
      const f = msg.fulou;
      const { tiles, claimed, dir } = parseMeld(f.m);
      const k = dir === '+' ? 1 : dir === '=' ? 2 : 3;
      const pai = tiles[claimed];
      const consumed = tiles.filter((_, i) => i !== claimed);
      const num = (t: string) => (t[1] === '0' ? '5' : t[1]);
      const type = tiles.length === 4 ? 'daiminkan' : tiles.every((t) => num(t) === num(tiles[0])) ? 'pon' : 'chi';
      this.buf.push({
        type, actor: this.idOf(f.l), target: this.idOf((f.l + k) % 4),
        pai: toMjai(pai), consumed: consumed.map(toMjai),
      });
      return;
    }
    if (msg.gang) {
      const g = msg.gang;
      const { tiles, dir } = parseMeld(g.m);
      const actor = this.idOf(g.l);
      if (!dir) this.buf.push({ type: 'ankan', actor, consumed: tiles.map(toMjai) });
      else {
        const pai = tiles[tiles.length - 1];
        this.buf.push({ type: 'kakan', actor, pai: toMjai(pai), consumed: tiles.slice(0, 3).map(toMjai) });
      }
      return;
    }
    if (msg.kaigang) {
      this.buf.push({ type: 'dora', dora_marker: toMjai(msg.kaigang.baopai) });
    }
  }

  private async run(kind: 'turn' | 'claim'): Promise<Reply | null> {
    const events = this.buf;
    this.buf = [];
    if (events.some((e) => e.type === 'start_game')) this.gameStarted = true;
    if (!this.sid) {
      const st = this.style;
      this.sid = this.backend.open(this.b._id, st.bot, st.eastOnly);
    }
    const sid = await this.sid;
    const outcome = this.wantDanger && kind === 'turn';
    const res = await this.backend.feed(sid, events, outcome);
    this.lastResult = res;
    this.lastDanger = outcome && res.tile_danger ? dangerMap(res.tile_danger) : null;
    this.decisions++;
    const r = this.choose(res, kind);
    if (r === null) this.onFallback?.({ kind, hand: this.b.shoupai.toString(), top: res.top_k.map((c) => c.label), claim: this.claim });
    return r;
  }

  /** MIAI 후보 → kobalab 응답. 둘 수 없는 후보면 null */
  private convert(ev: MjaiEvent, kind: 'turn' | 'claim'): Reply | null {
    const b = this.b;
    const sp = b.shoupai;
    switch (ev.type) {
      case 'none':
        return kind === 'claim' ? undefined : null;
      case 'hora':
        if (kind === 'claim') return this.claim?.ron ? { hule: '-' } : null;
        return b.allow_hule(sp, null, this.rinshan) ? { hule: '-' } : null;
      case 'ryukyoku':
        return kind === 'turn' && b.allow_pingju(sp) ? { daopai: '-' } : null;
      case 'dahai':
      case 'reach_dahai': {
        if (kind !== 'turn') return null;
        const list: string[] = b.get_dapai(sp) || [];
        const t = fromMjai(ev.pai as string);
        const want = ev.tsumogiri ? [t + '_', t] : [t, t + '_'];
        const p = want.find((x) => list.includes(x));
        if (!p) return null;
        if (ev.type === 'reach_dahai') {
          if (!b.allow_lizhi(sp, p.slice(0, 2))) return null;
          return { dapai: p + '*' };
        }
        return { dapai: p };
      }
      case 'chi':
      case 'pon':
      case 'daiminkan': {
        const c = this.claim;
        if (kind !== 'claim' || !c) return null;
        const pool = ev.type === 'chi' ? c.chi : ev.type === 'pon' ? c.peng : c.gang;
        const want = [ev.pai as string, ...(ev.consumed as string[])].map(fromMjai);
        const m = pool.find((x) => sameMultiset(parseMeld(x).tiles, want));
        return m ? { fulou: m } : null;
      }
      case 'ankan':
      case 'kakan': {
        if (kind !== 'turn') return null;
        const list: string[] = b.get_gang_mianzi(sp) || [];
        if (ev.type === 'ankan') {
          const want = (ev.consumed as string[]).map(fromMjai);
          const m = list.find((x) => !x.match(/[\+\=\-]/) && sameMultiset(parseMeld(x).tiles, want));
          return m ? { gang: m } : null;
        }
        const t = fromMjai(ev.pai as string);
        const m = list.find((x) => x.match(/[\+\=\-]/) && x[0] === t[0] && x.slice(-1) === t[1]);
        return m ? { gang: m } : null;
      }
    }
    return null;
  }

  private isYakuhai(pai: string) {
    const b = this.b;
    return ['P', 'F', 'C', HONOR[b._model.zhuangfeng], HONOR[b._menfeng]].includes(pai.replace('r', ''));
  }

  private choose(res: StepResult, kind: 'turn' | 'claim'): Reply | null {
    const cands = (res.top_k || [])
      .filter((c) => c.mjai)
      .map((c) => ({ c, reply: this.convert(c.mjai!, kind) }))
      .filter((x) => x.reply !== null);
    if (!cands.length) return null;
    this.lastCands = cands.map((x) => ({ reply: x.reply ?? undefined, prob: x.c.prob }));
    let pick = cands[0];

    // 중급: 일정 확률로 차선수. 화료는 놓치지 않는다.
    const eps = this.style.mistake;
    if (eps > 0 && pick.c.mjai!.type !== 'hora' && Math.random() < eps) {
      const alt = cands.slice(1).filter((x) => x.c.prob >= 0.03);
      if (alt.length) {
        const total = alt.reduce((s, x) => s + x.c.prob, 0);
        let r = Math.random() * total;
        pick = alt.find((x) => (r -= x.c.prob) <= 0) ?? alt[0];
      }
    }
    return this.applyHabit(pick, cands, kind);
  }

  /** 버릇: 강도(약·중·강)에 따른 확률로 결정을 직접 바꾼다 */
  private applyHabit(pick: { c: Candidate; reply: Reply | null }, cands: { c: Candidate; reply: Reply | null }[], kind: 'turn' | 'claim'): Reply | null {
    const st = this.style;
    const reply = pick.reply;
    if (st.habit === 'none' || Math.random() >= HABIT_CHANCE[st.power]) return reply;
    const t = pick.c.mjai!.type;
    const isCall = (x: string) => x === 'chi' || x === 'pon' || x === 'daiminkan';
    switch (st.habit) {
      case 'dama':
        // 리치 대신 같은 패를 그냥 버린다
        if (t === 'reach_dahai' && reply?.dapai) return { dapai: reply.dapai.replace('*', '') };
        return reply;
      case 'riichi': {
        // 텐파이면 리치를 건다
        if (kind === 'turn' && t === 'dahai' && reply?.dapai && this.b.allow_lizhi(this.b.shoupai, reply.dapai.slice(0, 2))) {
          return { dapai: reply.dapai + '*' };
        }
        return reply;
      }
      case 'naki': {
        // 통과하려던 자리에서도 MIAI 가 조금이라도 본 울기는 한다
        if (kind === 'claim' && t === 'none') {
          const call = cands.find((x) => isCall(x.c.mjai!.type) && x.c.prob >= 0.003);
          if (call) return call.reply;
        }
        return reply;
      }
      case 'value': {
        // 역패가 아닌 싼 울기는 하지 않는다
        if (kind === 'claim' && isCall(t) && (t === 'chi' || !this.isYakuhai(String(pick.c.mjai!.pai)))) return undefined;
        return reply;
      }
    }
    return reply;
  }
}
