/**
 * AI 평점: NAGA·Mortal 복기처럼 1순위 일치만이 아니라 내 수를 MIAI 가 얼마나 좋게 봤는지로 매긴다.
 * - 평점: (내 수 확률 ÷ 1순위 확률) 의 평균 × 100. 1순위를 두면 100, 1순위와 비슷하게 본 2순위도 높게 받는다.
 * - 일치율: 1순위와 같은 수 / 1~3순위율: 3순위 안 / 악수율: MIAI 가 5% 미만으로 본 수
 */
import { ratingOf, BAD_PROB, type EvalStats } from '../engine/stats.ts';
import type { KyokuEval, MoveJudge } from '../engine/session.ts';
import { Tile } from './tiles.tsx';

const pct = (x: number) => Math.round(x * 100) + '%';

/**
 * 평점 → 이 앱 랭크전 단위 수준 (참고용).
 * 근거: 상대 AI 를 내 자리에 앉혀 같은 방식으로 잰 평점 (scripts/calibrate-rating.ts, 동풍전 3판씩)
 *   입문 58.7 · 초보(수비 약) 71.1 · 초보 73.6 · 중급(실수 30%·18%) 96.5
 * 단위별 상대 구성의 평균: 초심 59~63 · 작사 67~72 · 작걸 73~89 · 작호 이상 96 이상.
 * 중급부터는 실수가 있어도 밸런스와 거의 같은 수를 둬서 평점으로는 작호·작성·혼천을 가르지 못한다 → "작호 이상".
 */
export function ratingBand(r: number): { name: string; cls: string } {
  if (r >= 92) return { name: '작호 이상', cls: 'b5' };
  if (r >= 73) return { name: '작걸 수준', cls: 'b4' };
  if (r >= 65) return { name: '작사 수준', cls: 'b3' };
  if (r >= 55) return { name: '초심 수준', cls: 'b2' };
  return { name: '입문 수준', cls: 'b1' };
}

/** 방금 둔 수의 판정 */
export function judgeOf(j: MoveJudge): { name: string; cls: string } {
  if (j.p == null) return j.same ? { name: '일치', cls: 'v1' } : { name: '다름', cls: 'v3' };
  if (j.same || j.rank === 1) return { name: '최선', cls: 'v1' };
  if (j.bestP && j.p / j.bestP >= 0.5) return { name: '좋음', cls: 'v2' };
  if (j.p >= BAD_PROB) return { name: '아쉬움', cls: 'v3' };
  return { name: '악수', cls: 'v4' };
}

/** 수 하나를 짧게: 패 그림 또는 치·퐁·패스 */
function Move({ r, w = 20 }: { r: Record<string, string> | undefined; w?: number }) {
  if (!r || !Object.keys(r).length) return <span class="mv-txt">패스</span>;
  if (r.hule) return <span class="mv-txt">화료</span>;
  if (r.daopai) return <span class="mv-txt">구종구패</span>;
  if (r.dapai) return <span class="mv">{r.dapai.includes('*') && <span class="mv-txt riichi">리치</span>}<Tile p={r.dapai.slice(0, 2)} w={w} /></span>;
  const m = r.fulou ?? r.gang;
  if (m) {
    const ds = (m.match(/\d/g) ?? []).map((d) => (d === '0' ? '5' : d));
    const kind = r.gang || ds.length === 4 ? '깡' : new Set(ds).size === 1 ? '퐁' : '치';
    return <span class="mv-txt call">{kind}</span>;
  }
  return <span class="mv-txt">?</span>;
}

/** 대국 중: 방금 둔 수 평가 */
export function LastMove({ j }: { j: MoveJudge | null }) {
  if (!j) return null;
  const v = judgeOf(j);
  return (
    <div class="last-move">
      <div class="lm-row">
        <span class="lm-label">방금</span>
        <Move r={j.human} />
        {j.p != null && <b>{pct(j.p)}</b>}
        {j.rank ? <em>{j.rank}순위</em> : j.p != null ? <em>후보 밖</em> : null}
        <span class={'lm-verdict ' + v.cls}>{v.name}</span>
      </div>
      {j.p != null && !j.same && j.rank !== 1 && (
        <div class="lm-row sub">
          <span class="lm-label">AI 1순위</span>
          <Move r={j.best} w={18} />
          <b>{pct(j.bestP ?? 0)}</b>
        </div>
      )}
    </div>
  );
}

/** 대국 중 작은 표시: 이번 판 + 이번 국 · 전체 */
export function RatingChip({ e, kyoku, overall }: { e: EvalStats | undefined; kyoku?: EvalStats | null; overall?: EvalStats | null }) {
  const r = ratingOf(e);
  if (r) {
    const k = ratingOf(kyoku);
    const o = ratingOf(overall);
    return (
      <div class="rating-chip col">
        <div class="rc-row">
          <b>이번 판 {r.rating.toFixed(0)}</b>
          <span>일치 {pct(r.agree)}</span>
          <span class={r.badN ? 'bad' : ''}>악수 {r.badN}</span>
          <em>{r.n}수</em>
        </div>
        {(k || o) && (
          <div class="rc-row sub">
            {k && <span>이번 국 <b>{k.rating.toFixed(0)}</b> <em>({k.n}수)</em></span>}
            {o && o.n >= 20 && <span>전체 <b>{o.rating.toFixed(0)}</b></span>}
          </div>
        )}
      </div>
    );
  }
  if (!e?.n) return <div class="rating-chip"><span>AI 일치도: 첫 판단을 기다리는 중</span></div>;
  return (
    <div class="rating-chip">
      <b>AI 일치 {pct(e.agree / e.n)}</b>
      <em>{e.n}수 · kobalab 기준</em>
    </div>
  );
}

/** 결과창·프로필: 평점 한 줄 요약 */
export function RatingSummary({ e, title = '이번 판 AI 평가' }: { e: EvalStats | undefined; title?: string }) {
  const r = ratingOf(e);
  if (!r || r.n < 5) {
    if (!e?.n) return null;
    return (
      <div class="rating-sum">
        <div class="rs-title">{title}</div>
        <div class="rs-note">AI 일치 {pct(e.agree / e.n)} ({e.n}수){!r ? ' · MIAI 모델이 있으면 평점·악수율도 나와요' : ''}</div>
      </div>
    );
  }
  const band = ratingBand(r.rating);
  return (
    <div class="rating-sum">
      <div class="rs-title">{title} <small>{r.n}수 · MIAI 밸런스 기준</small></div>
      <div class="rs-grid">
        <div class="rs-main"><b>{r.rating.toFixed(1)}</b><span class={'rs-band ' + band.cls}>{band.name}</span><em>평점</em></div>
        <div><b>{pct(r.agree)}</b><em>일치율</em></div>
        <div><b>{pct(r.top3)}</b><em>1~3순위</em></div>
        <div class={r.badN ? 'bad' : ''}><b>{pct(r.bad)}</b><em>악수율 ({r.badN}번)</em></div>
      </div>
    </div>
  );
}

/** 결과창: 국별 AI 평가표 */
export function KyokuTable({ list }: { list: KyokuEval[] | undefined }) {
  const rows = (list ?? []).filter((k) => k.n > 0);
  if (!rows.length) return null;
  const rated = rows.some((k) => k.rated);
  return (
    <div class="kyoku-table">
      <div class="kt-title">국별 평가</div>
      <div class={'kt-row head' + (rated ? '' : ' short')}>
        <span>국</span><span>{rated ? '평점' : '일치'}</span>{rated && <span>일치</span>}{rated && <span>악수</span>}<span>판단</span>
      </div>
      {rows.map((k) => {
        const r = ratingOf(k);
        const band = r ? ratingBand(r.rating) : null;
        return (
          <div class={'kt-row' + (rated ? '' : ' short')} key={k.key}>
            <span>{k.label}</span>
            {r ? <span class={'kt-rating ' + band!.cls}>{r.rating.toFixed(0)} <small>{band!.name.replace(' 수준', '')}</small></span> : <span>{pct(k.agree / Math.max(1, k.n))}</span>}
            {rated && <span>{r ? pct(r.agree) : '–'}</span>}
            {rated && <span class={r?.badN ? 'bad' : ''}>{r ? r.badN : '–'}</span>}
            <span class="dim">{k.n}수</span>
          </div>
        );
      })}
    </div>
  );
}

/** 국 결과창: 이번 국 AI 평가 한 줄 (단위 수준은 국·판 단위로만 보여 준다) */
export function KyokuRatingLine({ k }: { k: EvalStats | null | undefined }) {
  const r = ratingOf(k);
  if (!r) return null;
  const band = ratingBand(r.rating);
  return (
    <div class="kyoku-rating">
      <span>이번 국 AI 평점</span>
      <b>{r.rating.toFixed(0)}</b>
      <span class={'rc-tier ' + band.cls}>({band.name})</span>
      <em>일치 {pct(r.agree)} · 악수 {r.badN} · {r.n}수</em>
    </div>
  );
}
