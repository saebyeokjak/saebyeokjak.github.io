import { STEPS, TOP, stepName, tierClass, celestialLv, type RankState } from '../rank.ts';

const ICON = ['🌱', '🍀', '🔥', '💎', '👑', '🌌'];

/** 단위 배지 */
export function RankBadge({ i, size = 'md', lv }: { i: number; size?: 'sm' | 'md' | 'lg'; lv?: number }) {
  const tier = Math.min(5, ['초심', '작사', '작걸', '작호', '작성', '혼천'].indexOf(STEPS[i].tier));
  return (
    <span class={`rank-badge ${tierClass(i)} rb-${size}`}>
      <span class="rb-icon">{ICON[tier]}</span>
      <span class="rb-name">{stepName(i)}{i === TOP && lv ? ` Lv${lv}` : ''}</span>
    </span>
  );
}

/** 포인트 막대: 지금 포인트 / 승단에 필요한 포인트 */
export function RankBar({ r }: { r: RankState }) {
  const need = STEPS[r.i].need;
  const top = r.i === TOP;
  const shown = top ? r.pts % need : r.pts;
  return (
    <div class="rank-progress">
      <div class="rp-track"><div class={'rp-fill ' + tierClass(r.i)} style={{ width: Math.min(100, (shown / need) * 100) + '%' }} /></div>
      <div class="rp-text">
        {top ? `혼천 Lv${celestialLv(r)} · ${shown} / ${need}` : `${r.pts} / ${need} pt`}
      </div>
    </div>
  );
}
