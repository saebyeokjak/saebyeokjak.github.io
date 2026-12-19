/**
 * 끝난 대국 기록(paipu)에서 내 자리(플레이어 0)의 국 단위 통계를 뽑는다.
 * 작혼·작공방 전적 화면에 나오는 화료율·방총률·리치율·후로율 같은 값의 바탕이 된다.
 */

export interface GameStats {
  /** 국 수 */
  kyoku: number;
  hule: number;
  huleTsumo: number;
  /** 화료 점수 합 */
  huleDefen: number;
  /** 가장 큰 화료 */
  maxHule: number;
  /** 방총(내가 쏘인) 횟수와 점수 합 */
  dealin: number;
  dealinDefen: number;
  /** 리치한 국 수, 리치 후 화료 */
  lizhi: number;
  lizhiHule: number;
  /** 울은(치·퐁·명깡) 국 수 */
  fulou: number;
  /** 유국 수와 그때 텐파이였던 수 */
  pingju: number;
  pingjuTenpai: number;
}

/** AI 가 본 내 판단: 내 수가 AI 의 1순위와 같았는지 */
export interface EvalStats {
  n: number;
  agree: number;
  /** 그중 MIAI 가 판단한 수(나머지는 kobalab) */
  miai: number;
  /** MIAI 가 판단한 수 중 일치 */
  agreeMiai?: number;
  /** MIAI 후보 확률로 매긴 판단 수 (평점·악수율의 분모) */
  rated?: number;
  /** 내 수 확률 ÷ 1순위 확률 의 합. 평점 = 평균 × 100 (1순위면 100, 1순위와 비슷하게 본 수면 거의 100) */
  ratio?: number;
  /** 내 수가 MIAI 1~3순위 안 */
  top3?: number;
  /** 악수: 내 수를 MIAI 가 5% 미만으로 봤다 */
  bad?: number;
  /** 내 수 확률의 합 */
  prob?: number;
}

/** 여러 평가 집계를 더한다 */
export function sumEval(list: (EvalStats | undefined | null)[]): EvalStats {
  const t: EvalStats = { n: 0, agree: 0, miai: 0, agreeMiai: 0, rated: 0, ratio: 0, top3: 0, bad: 0, prob: 0 };
  for (const e of list) {
    if (!e) continue;
    t.n += e.n; t.agree += e.agree; t.miai += e.miai;
    t.agreeMiai! += e.agreeMiai ?? 0; t.rated! += e.rated ?? 0; t.ratio! += e.ratio ?? 0;
    t.top3! += e.top3 ?? 0; t.bad! += e.bad ?? 0; t.prob! += e.prob ?? 0;
  }
  return t;
}

/** 악수 기준: MIAI 가 이 확률 미만으로 본 수 */
export const BAD_PROB = 0.05;

/** 평점·1~3순위율·악수율 (MIAI 로 매긴 판단이 없으면 null) */
export function ratingOf(e: EvalStats | undefined | null) {
  if (!e?.rated) return null;
  return {
    n: e.rated,
    rating: ((e.ratio ?? 0) / e.rated) * 100,
    agree: (e.agreeMiai ?? 0) / Math.max(1, e.miai),
    top3: (e.top3 ?? 0) / e.rated,
    bad: (e.bad ?? 0) / e.rated,
    badN: e.bad ?? 0,
    avgProb: (e.prob ?? 0) / e.rated,
  };
}

export const emptyStats = (): GameStats => ({
  kyoku: 0, hule: 0, huleTsumo: 0, huleDefen: 0, maxHule: 0, dealin: 0, dealinDefen: 0,
  lizhi: 0, lizhiHule: 0, fulou: 0, pingju: 0, pingjuTenpai: 0,
});

export function analyzePaipu(paipu: any, myId = 0): GameStats {
  const st = emptyStats();
  for (const kyoku of paipu.log ?? []) {
    let myL = -1;
    let lizhi = false, fulou = false;
    for (const ev of kyoku) {
      if (ev.qipai) {
        st.kyoku++;
        myL = (((myId - paipu.qijia - ev.qipai.jushu) % 4) + 8) % 4;
      } else if (ev.dapai && ev.dapai.l === myL && ev.dapai.p.includes('*')) {
        lizhi = true;
      } else if (ev.fulou && ev.fulou.l === myL) {
        fulou = true;
      } else if (ev.hule) {
        const h = ev.hule;
        if (h.l === myL) {
          st.hule++;
          if (h.baojia == null) st.huleTsumo++;
          st.huleDefen += h.defen ?? 0;
          st.maxHule = Math.max(st.maxHule, h.defen ?? 0);
          if (lizhi) st.lizhiHule++;
        } else if (h.baojia === myL) {
          st.dealin++;
          st.dealinDefen += h.defen ?? 0;
        }
      } else if (ev.pingju) {
        st.pingju++;
        if (ev.pingju.shoupai?.[myL]) st.pingjuTenpai++;
      }
    }
    if (lizhi) st.lizhi++;
    if (fulou) st.fulou++;
  }
  return st;
}

/** 두 응답이 같은 판단인가 (쯔모기리/손에서 같은 패 버리기는 같은 판단으로 본다) */
export function sameDecision(a: Record<string, string> | undefined, b: Record<string, string> | undefined): boolean {
  const ka = a ? Object.keys(a) : [];
  const kb = b ? Object.keys(b) : [];
  if (!ka.length || !kb.length) return !ka.length && !kb.length;
  if (a!.dapai && b!.dapai) {
    const t = (x: string) => x.replace(/[_*]/g, '');
    return t(a!.dapai) === t(b!.dapai) && a!.dapai.includes('*') === b!.dapai.includes('*');
  }
  if (ka[0] !== kb[0]) return false;
  if (a!.fulou || a!.gang) return (a!.fulou ?? a!.gang) === (b!.fulou ?? b!.gang);
  return true;
}

/** MIAI 일치율로 어림한 실력(참고용) */
export function estimateRank(rate: number): { name: string; desc: string } {
  if (rate >= 0.8) return { name: '혼천급', desc: '거의 MIAI처럼 둡니다' };
  if (rate >= 0.74) return { name: '작성급', desc: '상위권 실력' };
  if (rate >= 0.68) return { name: '작호급', desc: '탄탄한 중상급' };
  if (rate >= 0.62) return { name: '작걸급', desc: '기본기가 잡힌 중급' };
  if (rate >= 0.54) return { name: '작사급', desc: '감이 잡혀 가는 초중급' };
  return { name: '초심급', desc: '이제부터 쑥쑥' };
}
