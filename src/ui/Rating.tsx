/**
 * AI 평점: NAGA·Mortal 복기처럼 1순위 일치만이 아니라 내 수를 MIAI 가 얼마나 좋게 봤는지로 매긴다.
 * - 평점: (내 수 확률 ÷ 1순위 확률) 의 평균 × 100. 1순위를 두면 100, 1순위와 비슷하게 본 2순위도 높게 받는다.
 * - 일치율: 1순위와 같은 수 / 1~3순위율: 3순위 안 / 악수율: MIAI 가 5% 미만으로 본 수
 */
import { ratingOf, type EvalStats } from '../engine/stats.ts';

const pct = (x: number) => Math.round(x * 100) + '%';

/** 평점 구간 (참고용) */
export function ratingBand(r: number): { name: string; cls: string } {
  if (r >= 90) return { name: 'AI급', cls: 'b5' };
  if (r >= 82) return { name: '상급', cls: 'b4' };
  if (r >= 74) return { name: '중상급', cls: 'b3' };
  if (r >= 65) return { name: '중급', cls: 'b2' };
  return { name: '연습 중', cls: 'b1' };
}

/** 대국 중 작은 표시 */
export function RatingChip({ e }: { e: EvalStats | undefined }) {
  const r = ratingOf(e);
  if (r) {
    return (
      <div class="rating-chip">
        <b>AI 평점 {r.rating.toFixed(0)}</b>
        <span>일치 {pct(r.agree)}</span>
        <span class={r.badN ? 'bad' : ''}>악수 {r.badN}</span>
        <em>{r.n}수</em>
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
