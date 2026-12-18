/**
 * 패 그림: FluffyStuff Riichi Mahjong Tiles (CC0, MIAI 뷰어에 들어 있는 것과 같은 그림).
 * 그림 파일은 public/tiles/ 에 있고, 패의 앞면·테두리는 여기서 직접 그린다.
 */

const BASE = import.meta.env?.BASE_URL ?? './';

/** majiang 패 이름(m1, p0, z7 …) → 그림 파일 이름(1m, 5pr, C …) */
export function tileFile(id: string): string {
  const s = id[0];
  const d = id[1];
  if (s === 'z') return ['', 'E', 'S', 'W', 'N', 'P', 'F', 'C'][+d];
  if (d === '0') return '5' + s + 'r';
  return d + s;
}

export const tileSrc = (id: string) => `${BASE}tiles/${tileFile(id)}.svg`;

/** 처음 열 때 모든 패 그림을 미리 받아 둔다 (오프라인에서도 보이도록) */
export function preloadTiles() {
  const ids: string[] = [];
  for (const s of ['m', 'p', 's']) for (let n = 0; n <= 9; n++) ids.push(s + n);
  for (let n = 1; n <= 7; n++) ids.push('z' + n);
  for (const id of ids) {
    const img = new Image();
    img.src = tileSrc(id);
  }
}

const KO_NAME: Record<string, string> = { m: '만', p: '통', s: '삭' };
const ZI_NAME = ['', '동', '남', '서', '북', '백', '발', '중'];
export function tileLabel(p: string): string {
  const s = p[0], d = +p[1];
  if (s === 'z') return ZI_NAME[d];
  return (d === 0 ? '적5' : d) + KO_NAME[s];
}

/** 모서리 숫자 표시에 쓰는 짧은 글자 */
function cornerText(id: string): string {
  const s = id[0], d = +id[1];
  if (s === 'z') return ZI_NAME[d];
  return String(d === 0 ? 5 : d);
}

export interface TileProps {
  p?: string;
  w: number;
  back?: boolean;
  side?: boolean;
  dim?: boolean;
  class?: string;
  onClick?: () => void;
}

/** 패 하나. w 는 세워진 패의 가로 폭(px). side 면 눕혀서 그린다. */
export function Tile({ p, w, back, side, dim, class: cls, onClick }: TileProps) {
  const h = Math.round(w * 1.34 * 10) / 10;
  const id = p ? p.slice(0, 2) : '';
  const face = !(back || !id || id[1] === '_');
  const style = side
    ? { width: h + 'px', height: w + 'px' }
    : { width: w + 'px', height: h + 'px' };
  const classes = ['tile', face ? 'suit-' + id[0] : 'back', side ? 'side' : '', dim ? 'dim' : '', id[1] === '0' ? 'aka' : '', cls ?? '']
    .filter(Boolean).join(' ');
  return (
    <div class={classes} style={style} onClick={onClick} aria-label={face ? tileLabel(id) : '뒷면'}>
      {face && (
        <img class="glyph" src={tileSrc(id)} alt="" draggable={false}
          style={side ? { width: w * 0.9 + 'px', height: h * 0.9 + 'px' } : undefined} />
      )}
      {face && <span class="corner" style={{ fontSize: Math.max(7, w * 0.3) + 'px' }}>{cornerText(id)}</span>}
    </div>
  );
}

/** 'm1-23', 'p555=', 'z1111', 'p555=5' 같은 부로 문자열을 패 목록으로 */
export function parseMianzi(m: string): { p: string; side: boolean; back: boolean }[] {
  const s = m[0];
  const t = (d: string, side = false, back = false) => ({ p: s + d, side, back });
  const dir = m.match(/[+=-]/)?.[0];
  if (!dir) {
    // 안깡: 양 끝은 뒷면
    return (m.match(/\d/g) || []).map((d, i) => t(d, false, i === 0 || i === 3));
  }
  const called = m[m.indexOf(dir) - 1];
  const before = m.slice(1, m.indexOf(dir) - 1).match(/\d/g) || [];
  const after = m.slice(m.indexOf(dir) + 1).match(/\d/g) || [];
  const isChi = new Set((m.match(/\d/g) || []).map((d) => (d === '0' ? '5' : d))).size === 3;
  if (isChi) return [t(called, true), ...[...before, ...after].map((d) => t(d))];
  // 퐁·대명깡·가깡: 가져온 방향에 따라 눕힌 패 위치가 달라진다 (상가=왼쪽, 대면=가운데, 하가=오른쪽)
  const kakan = after.length === 1 && before.length === 2;
  const rest = before.map((d) => t(d));
  const callTiles = [t(called, true)];
  if (kakan) callTiles.push(t(after[0], true));
  const pos = dir === '-' ? 0 : dir === '=' ? 1 : rest.length;
  rest.splice(pos, 0, ...callTiles);
  return rest;
}

/** majiang Shoupai 에서 손패(정렬)와 쯔모패를 뽑는다 */
export function handTiles(shoupai: any): { tiles: string[]; zimo: string | null } {
  const tiles: string[] = [];
  const bp = shoupai._bingpai;
  for (const s of ['m', 'p', 's', 'z']) {
    const row = bp[s];
    for (let n = 1; n < row.length; n++) {
      let cnt = row[n];
      if (n === 5 && s !== 'z') {
        for (let i = 0; i < row[0]; i++) tiles.push(s + '0');
        cnt -= row[0];
      }
      for (let i = 0; i < cnt; i++) tiles.push(s + n);
    }
  }
  for (let i = 0; i < (bp._ || 0); i++) tiles.push('_');
  let zimo: string | null = null;
  const z = shoupai._zimo;
  if (z && z.length === 2) {
    const i = tiles.lastIndexOf(z);
    if (i >= 0) {
      tiles.splice(i, 1);
      zimo = z;
    }
  }
  return { tiles, zimo };
}
