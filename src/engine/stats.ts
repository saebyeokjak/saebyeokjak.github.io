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
