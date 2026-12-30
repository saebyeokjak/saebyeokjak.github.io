/**
 * MIAI 가 본 내 수. 일치율과 악수율을 함께 보여 준다 (뜻과 등급표는 engine/eval.ts).
 */
import { BAD_PROB, EVAL_BOT_NAME, GRADES, gradeOf, ratingOf, type EvalStats, type KyokuEval } from '../engine/eval.ts';
import type { MoveJudge } from '../engine/session.ts';
import { Tile } from './tiles.tsx';

const pct = (x: number) => Math.round(x * 100) + '%';
/** 일치율·악수율은 등급표와 견줄 수 있게 소수 한 자리까지 */
export const pct1 = (x: number) => (x * 100).toFixed(1) + '%';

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

/** 대국 중 작은 표시: 이번 판 + 이번 국 (누적은 프로필에서만 보여 준다) */
export function RatingChip({ e, kyoku, issue }: { e: EvalStats | undefined; kyoku?: EvalStats | null; issue?: 'missing' | 'error' | null }) {
  const r = ratingOf(e);
  if (r) {
    const k = ratingOf(kyoku);
    return (
      <div class="rating-chip col">
        <div class="rc-row">
          <b class="rc-main">일치 {pct1(r.agree)}</b>
          <span class={r.badN ? 'bad' : ''}>악수 {pct1(r.bad)}</span>
          <em>{r.n}수</em>
        </div>
        {k && (
          <div class="rc-row sub">
            <span>이번 국 <b>{pct1(k.agree)}</b> · 악수 {k.badN}번 <em>({k.n}수)</em></span>
          </div>
        )}
        {issue && <div class="rc-row sub"><em>{ISSUE_TEXT[issue]}</em></div>}
      </div>
    );
  }
  return <div class="rating-chip"><span>{issue ? ISSUE_TEXT[issue] : 'AI 일치율: 첫 판단을 기다리는 중'}</span></div>;
}

/** 결과창·프로필: 일치율·악수율·등급 요약 */
export function RatingSummary({ e, title = '이번 게임 AI 평가' }: { e: EvalStats | undefined; title?: string }) {
  const r = ratingOf(e);
  if (!r?.bot) return null;
  // 등급표는 회피형으로 잰 값이라 회피형일 때만
  const g = r.bot === 'C' ? gradeOf(r) : null;
  return (
    <div class="rating-sum">
      <div class="rs-title">{title} <small>{r.n}수 · MIAI {EVAL_BOT_NAME[r.bot]} 기준</small></div>
      <div class="rs-grid">
        <div class="rs-main"><b>{pct1(r.agree)}</b><em>일치율</em></div>
        <div class={'rs-main' + (r.badN ? ' bad' : '')}><b>{pct1(r.bad)}</b><em>악수율 ({r.badN}번)</em></div>
        {g ? <div><span class={'rs-band ' + g.cls}>{g.name}</span><em>수준</em></div> : <div><b>{pct(r.top3)}</b><em>1~3순위</em></div>}
        <div><b>{pct(r.top1)}</b><em>1순위 적중</em></div>
      </div>
    </div>
  );
}

/** 결과창: 국별 AI 평가표 */
export function KyokuTable({ list }: { list: KyokuEval[] | undefined }) {
  const rows = (list ?? []).map((k) => ({ k, r: ratingOf(k) })).filter((x) => x.r?.bot);
  if (!rows.length) return null;
  return (
    <div class="kyoku-table">
      <div class="kt-title">국별 평가</div>
      <div class="kt-row head">
        <span>국</span><span>일치율</span><span>악수율</span><span>악수</span><span>판단</span>
      </div>
      {rows.map(({ k, r }) => (
        <div class="kt-row" key={k.key}>
          <span>{k.label}</span>
          <b class="kt-main">{pct1(r!.agree)}</b>
          <span class={r!.badN ? 'bad' : ''}>{pct1(r!.bad)}</span>
          <span class={r!.badN ? 'bad' : ''}>{r!.badN}번</span>
          <span class="dim">{r!.n}수</span>
        </div>
      ))}
    </div>
  );
}

/** 국 결과창: 이번 국과 지금까지 이 대국의 일치율·악수율 (국 하나는 판단이 적어 등급은 대국 쪽에만) */
export function KyokuRatingLine({ k, game, gameName }: { k: EvalStats | null | undefined; game: EvalStats | undefined; gameName: string }) {
  const g = ratingOf(game);
  if (!g) return null;
  const cell = (name: string, r: ReturnType<typeof ratingOf>, grade: boolean) => {
    const band = r && grade && r.bot === 'C' ? gradeOf(r) : null;
    return (
      <div class="kr-cell">
        <span>{name} 일치율</span>
        <b>{r ? pct1(r.agree) : '–'}</b>
        {r
          ? <em>악수율 {pct1(r.bad)} ({r.badN}번) · {r.n}수{band && <><br /><span class={'rc-tier ' + band.cls}>{band.name} 수준</span></>}</em>
          : <em>고를 수가 없었어요</em>}
      </div>
    );
  };
  return <div class="kyoku-rating">{cell('이번 국', ratingOf(k), false)}{cell(gameName, g, true)}</div>;
}

/** 등급 평가표. mine: 지금 내 등급 이름 */
export function GradeTable({ mine }: { mine?: string }) {
  return (
    <div class="grade-table">
      <div class="gt-row head"><span>등급</span><span>일치율</span><span>악수율</span><span>상위</span></div>
      {[...GRADES].reverse().map((g) => (
        <div class={'gt-row' + (g.name === mine ? ' on' : '')} key={g.name}>
          <span class={'rs-band ' + g.cls}>{g.name}</span><span>{g.agree}%</span><span>{g.bad}%</span><span>{g.top}</span>
        </div>
      ))}
      <p class="note small">두 수치를 모두 충족하는 가장 높은 등급이에요. 작혼 등급별로 역산한 추정치이고, 한 반장은 일치율 ±3~4%p, 악수율 ±2%p쯤 흔들려요.</p>
    </div>
  );
}

/** 최근 대국 한 줄: 그 판의 일치율·악수율. note: 채점이 없는 이유, onRecalc: 고른 모델로 채점하는 버튼 */
export function RecentRating({ e, note, onRecalc, progress, error }: { e: EvalStats | undefined; note?: string; onRecalc?: () => void; progress?: number | null; error?: string }) {
  const r = ratingOf(e);
  const g = r?.bot === 'C' ? gradeOf(r) : null;
  return (
    <div class="rr-line">
      {r?.bot ? (
        <>
          <span>일치율 <b>{pct1(r.agree)}</b></span>
          <span>악수율 <b class={r.badN ? 'bad' : ''}>{pct1(r.bad)}</b></span>
          {g && <span class={'rc-tier ' + g.cls}>{g.name}</span>}
        </>
      ) : progress != null ? (
        <span>다시 채점하는 중… {pct(progress)}</span>
      ) : (
        <>
          <span class="dim">{error || note || 'AI 평가 없음'}</span>
          {onRecalc && <button class="rv-btn" onClick={onRecalc}>일치율·악수율 계산</button>}
        </>
      )}
    </div>
  );
}
