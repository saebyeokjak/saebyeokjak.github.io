/**
 * MIAI 가 본 내 수. 일치도(1순위와 같은 수의 비율)를 크게, 평점은 곁들여 보여 준다.
 * - 평점: (내 수 확률 ÷ 1순위 확률) 의 평균 × 100. 1순위를 두면 100, 1순위와 비슷하게 본 2순위도 높게 받는다.
 * - 1~3순위율: 3순위 안 / 악수율: MIAI 가 5% 미만으로 본 수
 */
import { ratingOf, BAD_PROB, type EvalStats } from '../engine/stats.ts';
import type { KyokuEval, MoveJudge } from '../engine/session.ts';
import { Tile } from './tiles.tsx';

const pct = (x: number) => Math.round(x * 100) + '%';

/**
 * 평점 → 이 앱 랭크전 단위 수준 (참고용).
 * 근거: 상대 AI 를 내 자리에 앉혀 같은 방식으로 잰 평점 (scripts/calibrate-rating.ts, 동풍전 3판씩)
 *   (2612 모델로 잰 값. 2613 으로 1~2판씩 다시 재도 순서와 구간이 비슷해 기준은 그대로 둔다)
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
  if (j.same) return { name: '최선', cls: 'v1' };
  if (j.p / j.bestP >= 0.5) return { name: '좋음', cls: 'v2' };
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
        <b>{pct(j.p)}</b>
        <em>{j.rank ? `${j.rank}순위` : '후보 밖'}</em>
        <span class={'lm-verdict ' + v.cls}>{v.name}</span>
      </div>
      {!j.same && (
        <div class="lm-row sub">
          <span class="lm-label">AI 1순위</span>
          <Move r={j.best} w={18} />
          <b>{pct(j.bestP)}</b>
        </div>
      )}
    </div>
  );
}

/** MIAI 가 판단하지 못할 때의 안내. 다른 AI 로 대신 재지 않는다 */
export const ISSUE_TEXT = {
  missing: 'MIAI 모델이 있어야 해요 (홈에서 MIAI 받기)',
  error: 'MIAI 연결 문제 · 다음 수에서 다시 시도해요',
};

/** 대국 중 작은 표시: 이번 판 + 이번 국 (누적 평점은 프로필에서만 보여 준다) */
export function RatingChip({ e, kyoku, issue }: { e: EvalStats | undefined; kyoku?: EvalStats | null; issue?: 'missing' | 'error' | null }) {
  const r = ratingOf(e);
  if (r) {
    const k = ratingOf(kyoku);
    return (
      <div class="rating-chip col">
        <div class="rc-row">
          <b class="rc-main">일치 {pct(r.agree)}</b>
          <span>평점 {r.rating.toFixed(0)}</span>
          <span class={r.badN ? 'bad' : ''}>악수 {r.badN}</span>
          <em>{r.n}수</em>
        </div>
        {k && (
          <div class="rc-row sub">
            <span>이번 국 <b>{pct(k.agree)}</b> <em>({k.n}수)</em></span>
          </div>
        )}
        {issue && <div class="rc-row sub"><em>{ISSUE_TEXT[issue]}</em></div>}
      </div>
    );
  }
  return <div class="rating-chip"><span>{issue ? ISSUE_TEXT[issue] : 'AI 일치도: 첫 판단을 기다리는 중'}</span></div>;
}

/** 결과창·프로필: 평점 한 줄 요약 */
export function RatingSummary({ e, title = '이번 판 AI 평가' }: { e: EvalStats | undefined; title?: string }) {
  const r = ratingOf(e);
  if (!r || r.n < 5) {
    if (!r) return null;
    return (
      <div class="rating-sum">
        <div class="rs-title">{title}</div>
        <div class="rs-note">MIAI 일치 {pct(r.agree)} ({r.n}수)</div>
      </div>
    );
  }
  const band = ratingBand(r.rating);
  return (
    <div class="rating-sum">
      <div class="rs-title">{title} <small>{r.n}수 · MIAI 밸런스 기준</small></div>
      <div class="rs-grid">
        <div class="rs-main"><b>{pct(r.agree)}</b><em>일치도</em></div>
        <div><b>{r.rating.toFixed(0)}</b><span class={'rs-band ' + band.cls}>{band.name}</span><em>평점</em></div>
        <div><b>{pct(r.top3)}</b><em>1~3순위</em></div>
        <div class={r.badN ? 'bad' : ''}><b>{pct(r.bad)}</b><em>악수율 ({r.badN}번)</em></div>
      </div>
    </div>
  );
}

/** 결과창: 국별 AI 평가표 */
export function KyokuTable({ list }: { list: KyokuEval[] | undefined }) {
  const rows = (list ?? []).filter((k) => k.rated);
  if (!rows.length) return null;
  return (
    <div class="kyoku-table">
      <div class="kt-title">국별 평가</div>
      <div class="kt-row head">
        <span>국</span><span>일치</span><span>평점</span><span>악수</span><span>판단</span>
      </div>
      {rows.map((k) => {
        const r = ratingOf(k)!;
        const band = ratingBand(r.rating);
        return (
          <div class="kt-row" key={k.key}>
            <span>{k.label}</span>
            <b class="kt-main">{pct(r.agree)}</b>
            <span class={'kt-rating ' + band.cls}>{r.rating.toFixed(0)} <small>{band.name.replace(' 수준', '')}</small></span>
            <span class={r.badN ? 'bad' : ''}>{r.badN}</span>
            <span class="dim">{r.n}수</span>
          </div>
        );
      })}
    </div>
  );
}

/** 국 결과창: 이번 국과 지금까지 이 대국의 AI 일치도 (단위 수준은 국·판 단위로만 보여 준다) */
export function KyokuRatingLine({ k, game, gameName }: { k: EvalStats | null | undefined; game: EvalStats | undefined; gameName: string }) {
  const g = ratingOf(game);
  if (!g) return null;
  const cell = (name: string, r: ReturnType<typeof ratingOf>) => {
    const band = r && ratingBand(r.rating);
    return (
      <div class="kr-cell">
        <span>{name} AI 일치도</span>
        <b>{r ? pct(r.agree) : '–'}</b>
        {r && band
          ? <em>평점 {r.rating.toFixed(0)} <span class={'rc-tier ' + band.cls}>({band.name})</span><br />악수 {r.badN} · {r.n}수</em>
          : <em>고를 수가 없었어요</em>}
      </div>
    );
  };
  return <div class="kyoku-rating">{cell('이번 국', ratingOf(k))}{cell(gameName, g)}</div>;
}
