/**
 * kobalab 대국 기록(paipu) → tenhou.net/6 JSON (mjai.ekyu.moe 의 "Custom log" 입력 형식).
 * 형식은 mjai-reviewer(convlog)가 읽는 방식에 맞춘다.
 *  - 패 번호: 1m~9m 11~19, 1p~9p 21~29, 1s~9s 31~39, 동남서북백발중 41~47, 적5 51/52/53
 *  - 쯔모기리 60, 리치 "r"+패(쯔모기리 리치 "r60")
 *  - 치 "c"+가져온패+두장, 퐁 "p" 위치로 가져온 방향(상가 0·대면 2·하가 4)
 *  - 대명깡 "m" 위치(상가 0·대면 2·하가 6), 뒤에 버림 자리 0, 안깡 "a"(6번 자리), 가깡 "k"(퐁의 p 자리)
 */
import type { GameLength } from './engine/rules.ts';

const SUIT: Record<string, number> = { m: 1, p: 2, s: 3, z: 4 };

/** 'm5' → 15, 'm0' → 51, 'z1' → 41 */
export function tileCode(p: string): number {
  const s = SUIT[p[0]], n = +p[1];
  if (p[0] !== 'z' && n === 0) return 50 + s;
  return s * 10 + n;
}
const T = (p: string) => String(tileCode(p));

function handOf(str: string): number[] {
  const out: number[] = [];
  let s = '';
  for (const ch of str.split(',')[0]) {
    if ('mpsz'.includes(ch)) s = ch;
    else if (/\d/.test(ch) && s) out.push(tileCode(s + ch));
  }
  return out;
}

/** 'm3-45' 같은 부로 → 패 목록, 가져온 패 위치, 방향, 가깡으로 더한 패 */
function parseMeld(m: string) {
  const s = m[0];
  const tiles: string[] = [];
  let claimed = -1, dir = '';
  for (const ch of m.slice(1)) {
    if (/\d/.test(ch)) tiles.push(s + ch);
    else if ('+=-'.includes(ch)) { claimed = tiles.length - 1; dir = ch; }
  }
  return { tiles, claimed, dir };
}

/** 퐁 문자열(방향에 따라 p 위치가 다름) */
function ponString(called: string, c1: string, c2: string, dir: string, mark = 'p') {
  if (dir === '-') return mark + T(called) + T(c1) + T(c2);
  if (dir === '=') return T(c1) + mark + T(called) + T(c2);
  return T(c1) + T(c2) + mark + T(called);
}

export interface Tenhou6 {
  title: string[];
  name: string[];
  rule: { disp: string; aka51: number; aka52: number; aka53: number };
  log: any[];
}

/**
 * @param names 플레이어 0~3 이름(우리 기록 순서)
 * @returns log 와, mjai.ekyu.moe 에서 고를 "Target player" 번호(내 자리)
 */
export function toTenhou6(paipu: any, length: GameLength, names: string[]): { json: Tenhou6; target: number } {
  const qijia: number = paipu.qijia;
  // tenhou 자리 = 첫 국의 동(=qijia)부터
  const seatOfId = (id: number) => (id - qijia + 4) % 4;
  const log: any[] = [];

  for (const kyoku of paipu.log) {
    const q = kyoku[0].qipai;
    const seat = (l: number) => (q.jushu + l) % 4; // 이번 국의 바람 l → tenhou 자리
    const scores = [0, 0, 0, 0];
    const haipai: number[][] = [[], [], [], []];
    for (let l = 0; l < 4; l++) {
      scores[seat(l)] = q.defen[l];
      haipai[seat(l)] = handOf(q.shoupai[l]);
    }
    const dora: number[] = [tileCode(q.baopai)];
    let ura: number[] = [];
    const takes: (number | string)[][] = [[], [], [], []];
    const discards: (number | string)[][] = [[], [], [], []];
    const results: any[] = [];

    for (const ev of kyoku.slice(1)) {
      if (ev.zimo || ev.gangzimo) {
        const z = ev.zimo ?? ev.gangzimo;
        takes[seat(z.l)].push(tileCode(z.p));
      } else if (ev.dapai) {
        const d = ev.dapai;
        const tsumogiri = d.p.includes('_');
        const riichi = d.p.includes('*');
        const t = tsumogiri ? '60' : T(d.p.slice(0, 2));
        discards[seat(d.l)].push(riichi ? 'r' + t : tsumogiri ? 60 : tileCode(d.p.slice(0, 2)));
      } else if (ev.fulou) {
        const f = ev.fulou;
        const { tiles, claimed, dir } = parseMeld(f.m);
        const called = tiles[claimed];
        const rest = tiles.filter((_, i) => i !== claimed);
        const me = seat(f.l);
        const nums = new Set(tiles.map((t) => (t[1] === '0' ? '5' : t[1])));
        if (tiles.length === 4) {
          // 대명깡: m 위치 상가 0 · 대면 2 · 하가 6, 다음 버림 자리에 0
          const [a, b, c] = rest;
          const s = dir === '-' ? 'm' + T(called) + T(a) + T(b) + T(c)
            : dir === '=' ? T(a) + 'm' + T(called) + T(b) + T(c)
            : T(a) + T(b) + T(c) + 'm' + T(called);
          takes[me].push(s);
          discards[me].push(0);
        } else if (nums.size === 3) {
          takes[me].push('c' + T(called) + T(rest[0]) + T(rest[1]));
        } else {
          takes[me].push(ponString(called, rest[0], rest[1], dir));
        }
      } else if (ev.gang) {
        const g = ev.gang;
        const { tiles, claimed, dir } = parseMeld(g.m);
        const me = seat(g.l);
        if (!dir) {
          // 안깡: 세 장 + a + 한 장
          discards[me].push(T(tiles[0]) + T(tiles[1]) + T(tiles[2]) + 'a' + T(tiles[3]));
        } else {
          // 가깡: 원래 퐁 문자열의 p 자리를 k+더한 패로
          const added = tiles[tiles.length - 1];
          const pon = tiles.slice(0, 3);
          const called = pon[claimed];
          const rest = pon.filter((_, i) => i !== claimed);
          discards[me].push(ponString(called, rest[0], rest[1], dir, 'k' + T(added)));
        }
      } else if (ev.kaigang) {
        dora.push(tileCode(ev.kaigang.baopai));
      } else if (ev.hule) {
        const h = ev.hule;
        if (h.fubaopai?.length) ura = h.fubaopai.map(tileCode);
        const deltas = [0, 0, 0, 0];
        for (let l = 0; l < 4; l++) deltas[seat(l)] = h.fenpei[l];
        const who = seat(h.l);
        const from = h.baojia == null ? who : seat(h.baojia);
        const point = h.damanguan ? `役満${h.defen}点` : `${h.fu}符${h.fanshu}飜${h.defen}点`;
        const yaku = (h.hupai ?? []).map((y: any) => `${y.name}(${y.fanshu}${typeof y.fanshu === 'number' ? '飜' : ''})`);
        if (!results.length) results.push('和了');
        results.push(deltas, [who, from, who, point, ...yaku]);
      } else if (ev.pingju) {
        const p = ev.pingju;
        const deltas = [0, 0, 0, 0];
        for (let l = 0; l < 4; l++) deltas[seat(l)] = p.fenpei?.[l] ?? 0;
        results.push(p.name || '流局', deltas);
      }
    }

    const row: any[] = [[q.zhuangfeng * 4 + q.jushu, q.changbang, q.lizhibang], scores, dora, ura];
    for (let t = 0; t < 4; t++) row.push(haipai[t], takes[t], discards[t]);
    row.push(results.length ? results : ['流局', [0, 0, 0, 0]]);
    log.push(row);
  }

  const name = [0, 1, 2, 3].map((t) => names[(t + qijia) % 4] ?? '');
  return {
    json: {
      title: ['새벽작', new Date().toLocaleDateString('ko-KR')],
      name,
      rule: { disp: length === 'tonpu' ? '般東喰赤' : '般南喰赤', aka51: 1, aka52: 1, aka53: 1 },
      log,
    },
    target: seatOfId(0),
  };
}

/**
 * 변환 결과가 맞는지 스스로 확인: 자리마다 손패 13장 + 가져온 패 − 버린 패 − 울기에 쓴 패가
 * 국이 끝날 때 손에 남은 패 수(13 또는 14, 울면 그만큼 적음)와 맞는지 센다.
 */
export function selfCheck(json: Tenhou6): string[] {
  const problems: string[] = [];
  json.log.forEach((row: any[], k: number) => {
    for (let t = 0; t < 4; t++) {
      const takes = row[5 + t * 3], dis = row[6 + t * 3];
      let n = 13;
      for (const x of takes) n += typeof x === 'number' ? 1 : x.startsWith('c') || /p/.test(x) ? 1 - 2 : x.includes('m') ? 1 - 3 : 0;
      for (const x of dis) {
        if (x === 0) continue;
        if (typeof x === 'number' || /^r/.test(x)) n -= 1;
        else if (x.includes('a')) n -= 4;
        else if (x.includes('k')) n -= 1;
      }
      // 울면 부로로 3장(깡 4장)이 빠지므로 손에는 13 − 3×부로수 또는 +1
      if (n < 1 || n > 14) problems.push(`국${k} 자리${t}: 손패 수 ${n}`);
    }
  });
  return problems;
}
