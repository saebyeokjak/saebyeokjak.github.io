/** 패 이름(한글): m5 → 5만, p0 → 적5통, z1 → 동 */
const KO_NAME: Record<string, string> = { m: '만', p: '통', s: '삭' };
const ZI_NAME = ['', '동', '남', '서', '북', '백', '발', '중'];

export function tileLabel(p: string): string {
  const s = p[0], d = +p[1];
  if (s === 'z') return ZI_NAME[d];
  return (d === 0 ? '적5' : d) + KO_NAME[s];
}
