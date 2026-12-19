/**
 * 대기패와 남은 장수, 후리텐, 점수 미리보기.
 * 남은 장수는 "보이는 패"(내 손패, 모든 버림패, 모든 부로, 도라 표시패)를 빼고 센다.
 */
import Majiang from '@kobalab/majiang-core';
import { yakuName } from '../engine/rules.ts';

const norm = (s: string, d: string) => s + (d === '0' ? '5' : d);

/** 지금 화면에서 보이는 패 수 (빨간 5 는 5 로) */
export function visibleCounts(model: any, me: number): Map<string, number> {
  const c = new Map<string, number>();
  const add = (t: string, k = 1) => c.set(t, (c.get(t) ?? 0) + k);
  const sp = model.shoupai[me];
  for (const s of ['m', 'p', 's', 'z']) {
    const row = sp._bingpai[s];
    for (let n = 1; n < row.length; n++) if (row[n] > 0) add(s + n, row[n]);
  }
  for (let l = 0; l < 4; l++) {
    for (const m of model.shoupai[l]?._fulou ?? []) {
      for (const d of m.match(/\d/g) || []) add(norm(m[0], d));
    }
    for (const p of model.he[l]?._pai ?? []) {
      if (/[+=-]$/.test(p)) continue; // 울어 간 패는 부로 쪽에서 센다
      add(norm(p[0], p[1]));
    }
  }
  for (const p of model.shan?.baopai ?? []) add(norm(p[0], p[1]));
  return c;
}

export interface Wait {
  tile: string;
  left: number;
  /** 론/쯔모 점수(뒷도라·일발 제외한 최소). 역이 없으면 null */
  ron?: number | null;
  tsumo?: number | null;
  /** 어떤 역으로 몇 판 몇 부인지 짧게 (예: "리치 · 삼색 · 도라 1 · +쯔모 · 3판 40부") */
  yaku?: string | null;
}

/** 대기 패널용 짧은 역 이름 */
const SHORT: Record<string, string> = { '門前清自摸和': '쯔모', '三色同順': '삼색', '三色同刻': '삼색동각', '一気通貫': '일통', '混全帯幺九': '찬타', '純全帯幺九': '준찬타' };
const yakuShort = (h: { name: string; fanshu: number | string }) => {
  const n = SHORT[h.name] ?? yakuName(h.name);
  return /ドラ$/.test(h.name) ? `${n} ${h.fanshu}` : n;
};

/** 화료 결과를 한 줄로: 론 기준 역 + 쯔모하면 더 붙는 역 + 판·부 */
function yakuLine(ron: any, tsumo: any): string | null {
  const base = ron ?? tsumo;
  if (!base?.hupai?.length) return null;
  const names: string[] = base.hupai.map(yakuShort);
  if (ron && tsumo) {
    for (const h of tsumo.hupai) if (!ron.hupai.some((r: any) => r.name === h.name)) names.push('+' + yakuShort(h));
  }
  const size = base.damanguan ? (base.damanguan > 1 ? `${base.damanguan}배 역만` : '역만') : `${base.fanshu}판 ${base.fu}부`;
  return [...names, size].join(' · ');
}

export interface WaitInfo {
  waits: Wait[];
  /** 내 버림패에 대기패가 있거나(버릴 패 포함), 이미 후리텐 상태 */
  furiten: boolean;
}

export interface WaitOpts {
  /** 점수도 계산할까 */
  score?: boolean;
  /** 점수 계산용 규칙 (Player._rule) */
  rule?: any;
  /** 리치 상태로 계산할까 (리치 중이거나 리치하며 버릴 때) */
  lizhi?: boolean;
  /** 같은 순 후리텐·리치 후리텐 (Player._neng_rong 이 false) */
  alreadyFuriten?: boolean;
}

function points(sp13: any, tile: string, model: any, me: number, o: WaitOpts) {
  const param = Majiang.Util.hule_param({
    rule: o.rule,
    zhuangfeng: model.zhuangfeng,
    menfeng: me,
    baopai: model.shan?.baopai ?? [],
    lizhi: o.lizhi ? 1 : 0,
  });
  let r: any = null, t: any = null;
  try {
    r = Majiang.Util.hule(sp13, tile + '+', param) || null;
  } catch {
    r = null;
  }
  try {
    const sp14 = sp13.clone();
    sp14.zimo(tile);
    t = Majiang.Util.hule(sp14, null, param) || null;
  } catch {
    t = null;
  }
  if (!r?.defen) r = null;
  if (!t?.defen) t = null;
  return { ron: r?.defen ?? null, tsumo: t?.defen ?? null, yaku: yakuLine(r, t) };
}

function analyze(model: any, me: number, sp13: any, extraDiscard: string | null, o: WaitOpts): WaitInfo | null {
  if (Majiang.Util.xiangting(sp13) !== 0) return null;
  const seen = visibleCounts(model, me);
  const list: string[] = Majiang.Util.tingpai(sp13) || [];
  const he = model.he[me];
  const discarded = extraDiscard ? norm(extraDiscard[0], extraDiscard[1]) : null;
  const furiten = !!o.alreadyFuriten || list.some((t) => he?.find?.(t) || t === discarded);
  const waits = list.map((t) => {
    const w: Wait = { tile: t, left: Math.max(0, 4 - (seen.get(t) ?? 0)) };
    if (o.score) Object.assign(w, points(sp13, t, model, me, o));
    return w;
  });
  return { waits, furiten };
}

/** 이 패를 버렸을 때의 대기 (discard: 'm5', 'm0', 'm5_' …) */
export function waitsAfterDiscard(model: any, me: number, discard: string, o: WaitOpts = {}): WaitInfo | null {
  const sp = model.shoupai[me].clone();
  try {
    sp.dapai(discard.slice(0, 2));
  } catch {
    return null;
  }
  return analyze(model, me, sp, discard, o);
}

/** 지금 손패(쯔모 전 13장 모양)의 대기 */
export function currentWaits(model: any, me: number, o: WaitOpts = {}): WaitInfo | null {
  let sp = model.shoupai[me];
  if (sp._zimo && sp._zimo.length <= 2) {
    sp = sp.clone();
    sp.dapai(sp._zimo);
  }
  // 방금 뽑은 패가 대기패면 그건 후리텐이 아니라 화료다
  return analyze(model, me, sp, null, o);
}

/** 샹텐 표시 문구 */
export function shantenText(model: any, me: number): string {
  const n = Majiang.Util.xiangting(model.shoupai[me]);
  return n < 0 ? '화료형' : n === 0 ? '텐파이' : `${n}샹텐`;
}
