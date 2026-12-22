/**
 * 전적 화면 (작혼·작공방 전적 화면을 참고): 순위 성적, 국 단위 성적, AI 가 본 내 실력, 상대별 성적, 최근 대국.
 * 추천을 보며 둔 연습 대국은 모든 집계에서 뺀다.
 */
import { useState } from 'preact/hooks';
import type { HistoryEntry, Level } from '../engine/session.ts';
import { estimateRank, ratingOf, type EvalStats } from '../engine/stats.ts';
import { RatingSummary } from './Rating.tsx';
import { LENGTH_LABEL } from '../engine/rules.ts';
import { LEVEL_LABEL, LEVELS, opponentTags } from '../opponents.ts';

const pct = (a: number, b: number) => (b ? ((a / b) * 100).toFixed(1) + '%' : '–');
const num = (n: number) => Math.round(n).toLocaleString('ko-KR');
const avgOf = (a: number, b: number) => (b ? num(a / b) : '–');

function Cell({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div class="st-cell">
      <b>{value}</b>
      <span>{label}</span>
      {sub && <em>{sub}</em>}
    </div>
  );
}

/** 대국의 가장 강한 상대 */
function topLevel(h: HistoryEntry): Level | null {
  const ls = (h.opponents ?? []).map((o) => o.level);
  for (const l of [...LEVELS].reverse()) if (ls.includes(l)) return l;
  return null;
}

/** 성적 부분(프로필 화면 안에 들어간다) */
const SCOPE_KEY = 'saebyeokjak.statsScope';
/** 집계 범위: 최근 N판 (0 = 전체) */
const SCOPES = [10, 20, 50, 0] as const;

export function StatsBody({ history, onReview, onMortal, onTop }: { history: HistoryEntry[]; onReview?: (h: HistoryEntry) => void; onMortal?: (h: HistoryEntry) => void; onTop?: (h: HistoryEntry) => void }) {
  const [scope, setScopeState] = useState<number>(() => {
    const v = Number(localStorage.getItem(SCOPE_KEY));
    return (SCOPES as readonly number[]).includes(v) ? v : 0;
  });
  const setScope = (v: number) => { setScopeState(v); localStorage.setItem(SCOPE_KEY, String(v)); };
  const allGames = history.filter((h) => !h.practice);
  const games = scope ? allGames.slice(-scope) : allGames;
  const practiceN = history.length - allGames.length;
  const n = games.length;
  const ranks = [1, 2, 3, 4].map((r) => games.filter((h) => h.rank[0] === r).length);
  const avgRank = n ? games.reduce((a, h) => a + h.rank[0], 0) / n : 0;
  const avgPt = n ? games.reduce((a, h) => a + +h.point[0], 0) / n : 0;
  const best = n ? Math.max(...games.map((h) => h.defen[0])) : 0;
  const tobi = games.filter((h) => h.defen[0] < 0).length;

  // 국 단위 (기록이 있는 대국만)
  const withStats = games.filter((h) => h.stats);
  const S = withStats.reduce(
    (a, h) => {
      const s = h.stats!;
      for (const k of Object.keys(a) as (keyof typeof a)[]) a[k] += (s as any)[k] ?? 0;
      a.maxHule = Math.max(a.maxHule, s.maxHule);
      return a;
    },
    { kyoku: 0, hule: 0, huleTsumo: 0, huleDefen: 0, dealin: 0, dealinDefen: 0, lizhi: 0, lizhiHule: 0, fulou: 0, pingju: 0, pingjuTenpai: 0, maxHule: 0 },
  );
  S.maxHule = withStats.reduce((m, h) => Math.max(m, h.stats!.maxHule), 0);

  // AI 평가
  const evals = games.filter((h) => h.eval && h.eval.n > 0);
  const E = evals.reduce((a, h) => ({
    n: a.n + h.eval!.n, agree: a.agree + h.eval!.agree, miai: a.miai + h.eval!.miai, agreeMiai: a.agreeMiai + (h.eval!.agreeMiai ?? 0),
  }), { n: 0, agree: 0, miai: 0, agreeMiai: 0 });
  const useMiai = E.miai >= 30;
  const rate = useMiai ? E.agreeMiai / E.miai : E.n ? E.agree / E.n : 0;
  const rank = estimateRank(rate);
  // 평점·악수율: MIAI 후보 확률이 기록된 대국만 (이번 업데이트 이후)
  const R = evals.reduce<EvalStats>((a, h) => {
    const e = h.eval!;
    if (!e.rated) return a;
    return {
      ...a, n: a.n + e.n, agree: a.agree + e.agree, miai: a.miai + e.miai, agreeMiai: (a.agreeMiai ?? 0) + (e.agreeMiai ?? 0),
      rated: (a.rated ?? 0) + e.rated, ratio: (a.ratio ?? 0) + (e.ratio ?? 0), top3: (a.top3 ?? 0) + (e.top3 ?? 0),
      bad: (a.bad ?? 0) + (e.bad ?? 0), prob: (a.prob ?? 0) + (e.prob ?? 0),
    };
  }, { n: 0, agree: 0, miai: 0, agreeMiai: 0, rated: 0 });
  const trend = evals.slice(-12).map((h) => {
    const e = h.eval!;
    return e.miai >= 10 ? (e.agreeMiai ?? 0) / e.miai : e.agree / e.n;
  });

  // 상대별
  const byLevel = LEVELS.map((lv) => {
    const g = games.filter((h) => topLevel(h) === lv);
    return { lv, n: g.length, avg: g.length ? g.reduce((a, h) => a + h.rank[0], 0) / g.length : 0, top: g.filter((h) => h.rank[0] === 1).length };
  }).filter((x) => x.n > 0);

  const recent = history.slice(-20).reverse();

  const ranked = games.filter((h) => h.ranked);
  return (
    <>
      {allGames.length > 0 && (
        <div class="scope-row">
          <span>집계 범위</span>
          <div class="seg scope-seg">
            {SCOPES.map((v) => (
              <button key={v} class={scope === v ? 'on' : ''} onClick={() => setScope(v)}>{v ? `최근 ${v}판` : '전체'}</button>
            ))}
          </div>
          {scope > 0 && allGames.length < scope && <em>아직 {allGames.length}판이라 전체와 같아요</em>}
        </div>
      )}
      {n === 0 ? (
        <section class="card"><p class="note">아직 끝낸 대국이 없어요. 한 판 두고 오세요!</p></section>
      ) : (
        <>
          <section class="card">
            <h2>순위 성적 <small>{n}대국{ranked.length ? ` · 랭크전 ${ranked.length}` : ''}</small></h2>
            <div class="st-grid">
              <Cell label="평균 순위" value={avgRank.toFixed(2)} />
              <Cell label="1위율" value={pct(ranks[0], n)} />
              <Cell label="연대율 (1·2위)" value={pct(ranks[0] + ranks[1], n)} />
              <Cell label="4위율" value={pct(ranks[3], n)} />
              <Cell label="평균 우마 포함 점" value={(avgPt >= 0 ? '+' : '') + avgPt.toFixed(1)} />
              <Cell label="최고 점수" value={num(best)} />
              <Cell label="토비율" value={pct(tobi, n)} />
            </div>
            <div class="rank-bar">
              {ranks.map((c, i) => (
                <div key={i} class={'rb r' + (i + 1)} style={{ flex: c || 0.0001 }}>{c ? `${i + 1}위 ${c}` : ''}</div>
              ))}
            </div>
          </section>

          <section class="card">
            <h2>국 단위 성적 <small>{S.kyoku}국</small></h2>
            {S.kyoku === 0 ? (
              <p class="note">이번 업데이트 이후에 끝낸 대국부터 집계돼요.</p>
            ) : (
              <div class="st-grid">
                <Cell label="화료율" value={pct(S.hule, S.kyoku)} />
                <Cell label="방총률" value={pct(S.dealin, S.kyoku)} />
                <Cell label="리치율" value={pct(S.lizhi, S.kyoku)} />
                <Cell label="후로율" value={pct(S.fulou, S.kyoku)} />
                <Cell label="평균 화료" value={avgOf(S.huleDefen, S.hule)} />
                <Cell label="평균 방총" value={avgOf(S.dealinDefen, S.dealin)} />
                <Cell label="쯔모율" value={pct(S.huleTsumo, S.hule)} sub="화료 중" />
                <Cell label="리치 화료율" value={pct(S.lizhiHule, S.lizhi)} />
                <Cell label="유국 텐파이율" value={pct(S.pingjuTenpai, S.pingju)} />
                <Cell label="최대 화료" value={num(S.maxHule)} />
              </div>
            )}
          </section>

          <section class="card">
            <h2>AI가 본 내 실력</h2>
            {E.n < 20 ? (
              <p class="note">
                내 선택과 AI의 1순위를 비교해 실력을 어림합니다. 판단이 20번 이상 쌓이면 보여 드려요. (지금 {E.n}번)
              </p>
            ) : (
              <>
                <div class="ai-rank">
                  <div class="ar-name">{rank.name}</div>
                  <div class="ar-desc">{rank.desc}</div>
                </div>
                <div class="st-grid">
                  <Cell label={useMiai ? 'MIAI 일치율' : 'kobalab 일치율'} value={pct(useMiai ? E.agreeMiai : E.agree, useMiai ? E.miai : E.n)} />
                  <Cell label="비교한 판단" value={num(useMiai ? E.miai : E.n) + '번'} />
                </div>
                {trend.length > 1 && (
                  <div class="trend">
                    {trend.map((r, i) => (
                      <div key={i} class="tr-bar" style={{ height: Math.max(6, (r - 0.3) * 140) + 'px' }} title={(r * 100).toFixed(0) + '%'} />
                    ))}
                  </div>
                )}
                {(R.rated ?? 0) >= 20 && <RatingSummary e={R} title={`내 AI 평점 (${scope ? `최근 ${scope}판` : '전체'})`} />}
                <p class="note">
                  {useMiai
                    ? 'MIAI가 같은 상황에서 고른 수와 얼마나 같았는지로 어림한 참고용 등급이에요.'
                    : 'MIAI 모델이 이 기기에 없어서 지금은 kobalab AI와 비교했어요. 중급·고수와 한 번 두면 그다음부터 MIAI로 평가합니다.'}
                </p>
              </>
            )}
          </section>

          {byLevel.length > 0 && (
            <section class="card">
              <h2>상대별 성적 <small>가장 강한 상대 기준</small></h2>
              {byLevel.map((x) => (
                <div class="lv-row" key={x.lv}>
                  <span class={'lv-tag ' + x.lv}>{LEVEL_LABEL[x.lv]}</span>
                  <span>{x.n}판</span>
                  <span>평균 {x.avg.toFixed(2)}위</span>
                  <span>1위 {pct(x.top, x.n)}</span>
                </div>
              ))}
            </section>
          )}
        </>
      )}

      <section class="card">
        <h2>최근 대국</h2>
        {recent.length === 0 && <p class="note">아직 없어요.</p>}
        {recent.map((h) => (
          <div class="recent-row wide" key={h.at}>
            <span>{new Date(h.at).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' })}</span>
            <span>{LENGTH_LABEL[h.length]}</span>
            <span class={'r r' + h.rank[0]}>{h.rank[0]}위{h.practice ? ' 💡' : ''}</span>
            <span>{h.defen[0].toLocaleString('ko-KR')}{h.ranked ? ` (${h.ranked.delta >= 0 ? '+' : ''}${h.ranked.delta}pt)` : ''}{ratingOf(h.eval) ? <em class="rr-rating"> 평점 {ratingOf(h.eval)!.rating.toFixed(0)}</em> : null}</span>
            <span class="opps-mini">
              {h.hasPaipu && onReview
                ? <>
                    {onTop && <button class="rv-btn top" onClick={() => onTop(h)}>실수 TOP3</button>}
                    <button class="rv-btn" onClick={() => onReview(h)}>복기</button>
                    {onMortal && <button class="rv-btn mortal" onClick={() => onMortal(h)}>Mortal</button>}
                  </>
                : (h.opponents ?? []).map((o) => opponentTags(o, true)[0]).join('·')}
            </span>
          </div>
        ))}
        {practiceN > 0 && <p class="note">💡 표시는 추천을 보며 둔 연습 대국이에요. 위 집계에서는 빠집니다.</p>}
      </section>
    </>
  );
}
