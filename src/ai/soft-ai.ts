import AI from '@kobalab/majiang-ai';

/**
 * 리치에 약한 kobalab 초보 AI.
 * kobalab AI 는 누가 리치하면 위험한 패를 거의 버리지 않는다(초보치고 수비가 단단하다).
 * 이 AI 는 리치가 들어올 때마다 그 리치에 "오릴지"를 한 번 정하고(foldRate), 오리지 않기로 했으면
 * 그 국 동안 그 리치를 신경 쓰지 않고 자기 패만 보고 밀어붙인다 → 리치에 잘 쏘여 준다.
 */
export class SoftAI extends (AI as any) {
  foldRate: number;
  /** 이번 국에서 리치한 자리별로 오리기로 했는가 */
  private folds = new Map<number, boolean>();

  constructor(foldRate: number) {
    super();
    this.foldRate = foldRate;
  }

  qipai(qipai: any) {
    this.folds.clear();
    return super.qipai(qipai);
  }

  select_dapai(info?: any) {
    const sp = (this as any)._suanpai;
    const lizhi: boolean[] = sp?._lizhi ?? [];
    let fold = false;
    for (let l = 0; l < 4; l++) {
      if (!lizhi[l]) continue;
      if (!this.folds.has(l)) this.folds.set(l, Math.random() < this.foldRate);
      if (this.folds.get(l)) fold = true;
    }
    if (fold || !lizhi.some(Boolean)) return super.select_dapai(info);
    // 오리지 않기로 했으면 위험도를 모르는 척한다
    const orig = sp.suan_weixian_all;
    sp.suan_weixian_all = () => undefined;
    try {
      return super.select_dapai(info);
    } finally {
      sp.suan_weixian_all = orig;
    }
  }
}
