import Majiang from '@kobalab/majiang-core';

export interface PlaySettings {
  /** 화료할 수 있으면 자동으로 화료 */
  autoHule: boolean;
  /** 치·퐁·깡 묻지 않기 */
  noCall: boolean;
}

export type Pending =
  | { kind: 'zimo'; dapai: string[]; lizhi: string[]; hule: boolean; gang: string[]; pingju: boolean }
  | { kind: 'discard'; dapai: string[] }
  | { kind: 'call'; p: string; hule: boolean; chi: string[]; peng: string[]; gang: string[]; chankan: boolean }
  | { kind: 'hule'; hule: any }
  | { kind: 'pingju'; pingju: any }
  | { kind: 'jieju'; paipu: any };

type Reply = Record<string, string> | undefined;

/**
 * 내 자리. 엔진이 묻는 순간 선택지를 계산해 pending 으로 내놓고,
 * 화면에서 respond() 로 답할 때까지 기다린다.
 */
export class HumanPlayer extends Majiang.Player {
  pending: Pending | null = null;
  /** 이번 메시지에서 화면에 물어봤는가(실력 평가용) */
  lastAsk: Pending['kind'] | null = null;
  settings: PlaySettings;
  listener: () => void = () => {};
  private cb: ((r?: Reply) => void) | null = null;

  constructor(settings: PlaySettings) {
    super();
    this.settings = settings;
  }

  action(msg: any, callback?: (r?: Reply) => void) {
    this.lastAsk = null;
    super.action(msg, callback);
  }

  private ask(p: Pending) {
    this.lastAsk = p.kind;
    this.cb = this._callback;
    this.pending = p;
    this.listener();
  }

  /** 화면에서 선택한 답을 엔진에 돌려준다 */
  respond(reply?: Reply) {
    const cb = this.cb;
    if (!cb) return;
    this.cb = null;
    this.pending = null;
    this.listener();
    cb(reply);
  }

  private relDir(): string {
    return ['', '+', '=', '-'][(4 + this._model.lunban - this._menfeng) % 4];
  }

  action_kaiju() { this._callback(); }
  action_qipai() { this._callback(); }

  action_zimo(zimo: any, gangzimo: boolean) {
    if (zimo.l != this._menfeng) return this._callback();
    const sp = this.shoupai;
    const hule = !!this.allow_hule(sp, null, gangzimo);
    const gang: string[] = this.get_gang_mianzi(sp) || [];
    const pingju = !!this.allow_pingju(sp);
    const dapai: string[] = this.get_dapai(sp) || [];
    const lizhi: string[] = this.allow_lizhi(sp) || [];
    if (hule && this.settings.autoHule) return this._callback({ hule: '-' });
    if (sp.lizhi && !hule && gang.length === 0) {
      // 리치 후에는 뽑은 패를 자동으로 버린다
      const cb = this._callback;
      const p = dapai[dapai.length - 1];
      setTimeout(() => cb({ dapai: p }), 350);
      return;
    }
    this.ask({ kind: 'zimo', dapai, lizhi, hule, gang, pingju });
  }

  action_dapai(dapai: any) {
    if (dapai.l == this._menfeng) return this._callback();
    const p = dapai.p.slice(0, 2) + this.relDir();
    const sp = this.shoupai;
    const hule = !!this.allow_hule(sp, p);
    let chi: string[] = [], peng: string[] = [], gang: string[] = [];
    if (!sp.lizhi && !this.settings.noCall) {
      if (p.slice(-1) === '-') chi = this.get_chi_mianzi(sp, p) || [];
      peng = this.get_peng_mianzi(sp, p) || [];
      gang = this.get_gang_mianzi(sp, p) || [];
    }
    if (hule && this.settings.autoHule) return this._callback({ hule: '-' });
    if (!hule && !chi.length && !peng.length && !gang.length) return this._callback();
    this.ask({ kind: 'call', p, hule, chi, peng, gang, chankan: false });
  }

  action_fulou(fulou: any) {
    if (fulou.l != this._menfeng) return this._callback();
    if (/^[mpsz]\d{4}/.test(fulou.m)) return this._callback();
    this.ask({ kind: 'discard', dapai: this.get_dapai(this.shoupai) || [] });
  }

  action_gang(gang: any) {
    if (gang.l == this._menfeng) return this._callback();
    if (/^[mpsz]\d{4}$/.test(gang.m)) return this._callback();
    const p = gang.m[0] + gang.m.slice(-1) + this.relDir();
    const hule = !!this.allow_hule(this.shoupai, p, true);
    if (!hule) return this._callback();
    if (this.settings.autoHule) return this._callback({ hule: '-' });
    this.ask({ kind: 'call', p, hule: true, chi: [], peng: [], gang: [], chankan: true });
  }

  action_hule(hule: any) { this.ask({ kind: 'hule', hule }); }
  action_pingju(pingju: any) { this.ask({ kind: 'pingju', pingju }); }
  action_jieju(paipu: any) { this.ask({ kind: 'jieju', paipu }); }
}
