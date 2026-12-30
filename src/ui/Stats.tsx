/**
 * 전적 화면 (작혼·작공방 전적 화면을 참고): 순위 성적, 국 단위 성적, AI 가 본 내 실력, 상대별 성적, 최근 대국.
 * 추천을 보며 둔 연습 대국은 모든 집계에서 뺀다.
 */
import { umaPoint } from '../rank.ts';
import { useEffect, useRef, useState } from 'preact/hooks';
import { browserStorage, loadHistory, saveEval, type HistoryEntry, type Level } from '../engine/session.ts';
import { addKind, botOf, evalBot, evalOf, EVAL_BOT_NAME, gradeOf, meets, mergeEvals, nextGoal, ratingOf, weaknesses, WEAK_MIN, type KindStats } from '../engine/eval.ts';
import { loadPaipu } from '../engine/paipu-store.ts';
import { miaiHost, modelCached, MODEL_MB } from '../ai/miai-host.ts';
import { reEvaluate } from '../review.ts';
import { GradeTable, pct1, RecentRating } from './Rating.tsx';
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

export function StatsBody({ history: given, onReview, onMortal, onTop }: { history: HistoryEntry[]; onReview?: (h: HistoryEntry) => void; onMortal?: (h: HistoryEntry) => void; onTop?: (h: HistoryEntry) => void }) {
  // 다시 채점한 결과는 저장하고, 이 화면에서도 바로 바꿔 보여 준다
  const [updated, setUpdated] = useState<HistoryEntry[] | null>(null);
  const history = updated ?? given;
  const [job, setJob] = useState<{ at: number; x: number } | null>(null);
  const [jobErr, setJobErr] = useState<{ at: number; msg: string } | null>(null);
  /** 화면을 떠나면 채점을 멈춘다 */
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  const recalc = async (h: HistoryEntry) => {
    if (job) return;
    setJobErr(null);
    setJob({ at: h.at, x: 0 });
    try {
      const paipu = await loadPaipu(h.at);
      if (!paipu) throw new Error('이 기기에 기록이 없어요');
      if (miaiHost.state.status !== 'ready' && !(await modelCached())
        && !confirm(`MIAI 모델(약 ${MODEL_MB}MB)을 한 번 받아야 계산할 수 있어요. 받을까요?`)) return setJob(null);
      await miaiHost.load();
      const r = await reEvaluate(paipu, h.length, miaiHost, (x) => {
        if (!alive.current) throw new Error('stopped');
        setJob({ at: h.at, x });
      });
      if (!alive.current) return;
      saveEval(browserStorage, h.at, r);
      setUpdated(loadHistory(browserStorage));
    } catch (e) {
      if (!alive.current) return;
      setJobErr({ at: h.at, msg: e instanceof Error ? e.message : String(e) });
    }
    setJob(null);
  };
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
  const avgPt = n ? games.reduce((a, h) => a + umaPoint(h.rank[0], h.defen[0]), 0) / n : 0;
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

  // AI 평가: 고른 채점 모델로 매긴 판만 합친다
  const bot = evalBot();
  const evals = games.map((h) => evalOf(h)).filter((e) => !!e);
  const E = mergeEvals(evals);
  const R = ratingOf(E);
  // 등급표와 목표는 회피형으로 잰 값이라 회피형일 때만
  const grade = R && bot === 'C' ? gradeOf(R) : null;
  const goal = R && nextGoal(R);
  const goalMet = R && goal && meets(R, goal);
  const weak = weaknesses(E);
  const trend = evals.filter((e) => e.rated! >= 10).slice(-12).map((e) => ratingOf(e)!);
  const kinds: [string, KindStats][] = [
    ['타패', addKind(E.by?.discard, E.by?.defense)],
    ['리치', addKind(undefined, E.by?.riichi)],
    ['후로', addKind(undefined, E.by?.call)],
  ];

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
            <h2>AI가 본 내 실력 <small>{EVAL_BOT_NAME[bot]} 채점</small></h2>
            {!R || R.n < 20 ? (
              <p class="note">
                내가 둔 수를 MIAI가 얼마나 좋게 봤는지로 실력을 어림합니다. 판단이 20번 이상 쌓이면 보여 드려요. (지금 {R?.n ?? 0}번)
                {' '}{EVAL_BOT_NAME[bot]}으로 채점한 대국만 모아요. 새로 두는 대국부터 쌓이고, 지난 대국은 아래 최근 대국에서 "일치율·악수율 계산"을 누르면 더해져요.
              </p>
            ) : (
              <>
                <div class="ai-rank">
                  {grade && <div class="ar-name">{grade.name}</div>}
                  <div class="ar-desc">{grade ? '작혼 등급으로 어림한 수준 · ' : ''}{evals.length}판 {num(R.n)}수{evals.length < 20 ? ' · 20판부터 믿을 만해요' : ''}</div>
                </div>
                <div class="st-grid ai-grid">
                  <Cell label="일치율" value={pct1(R.agree)} />
                  <Cell label="악수율" value={pct1(R.bad)} sub={`${R.badN}번`} />
                  <Cell label="1순위 적중" value={pct1(R.top1)} />
                </div>
                {!grade ? (
                  <p class="goal-line">등급과 목표는 회피형으로 잰 표라서, 회피형을 고르면 보여요.</p>
                ) : goal && goalMet ? (
                  <p class="goal-line">다음 목표 {goal.stage}단계({goal.level}):
                    {' '}<span class={goalMet.bad ? 'ok' : ''}>악수율 {goal.badMax}% 이하{goalMet.bad ? ' ✓' : ''}</span> ·
                    {' '}<span class={goalMet.agree ? 'ok' : ''}>일치율 {goal.agreeMin}% 이상{goalMet.agree ? ' ✓' : ''}</span></p>
                ) : <p class="goal-line">4단계 목표를 모두 이뤘어요. 👏</p>}

                <h3 class="ai-h3">수 종류별</h3>
                <div class="kind-table">
                  <div class="kd-row head"><span /><span>일치율</span><span>악수율</span><span>악수 / 판단</span></div>
                  {kinds.map(([name, k]) => (
                    <div class="kd-row" key={name}>
                      <b>{name}</b>
                      <span class="kt-main">{k.n ? pct1(k.ratio / k.n) : '–'}</span>
                      <span class={k.bad ? 'bad' : ''}>{k.n ? pct1(k.bad / k.n) : '–'}</span>
                      <span class="dim">{num(k.bad)} / {num(k.n)}</span>
                    </div>
                  ))}
                </div>
                <p class="note small">리치는 리치할 수 있던 순간, 후로는 치·퐁·깡할 수 있던 순간(지나친 것 포함)이에요. 후로는 쉬운 패스가 많아 원래 악수율이 낮게 나와요.</p>

                <h3 class="ai-h3">나의 약점</h3>
                {weak === null ? (
                  <p class="note">판단이 {WEAK_MIN}번 이상 쌓이면 알려 드려요. (지금 {num(R.n)}번)</p>
                ) : weak.length === 0 ? (
                  <p class="note">뚜렷하게 치우친 약점이 없어요. 👏</p>
                ) : weak.map((w) => (
                  <div class="weak" key={w.title}><b>{w.title}</b><span>{w.detail}</span><em>{w.tip}</em></div>
                ))}

                {trend.length > 1 && (
                  <>
                    <h3 class="ai-h3">최근 {trend.length}판 일치율</h3>
                    <div class="trend">
                      {trend.map((r, i) => (
                        <div key={i} class="tr-bar" style={{ height: Math.max(6, Math.min(68, (r.agree - 0.3) * 110)) + 'px' }} title={`일치율 ${pct1(r.agree)} · 악수율 ${pct1(r.bad)}`} />
                      ))}
                    </div>
                  </>
                )}
              </>
            )}
            <details class="grade-box">
              <summary>등급 평가표 보기</summary>
              <GradeTable mine={R && R.n >= 20 ? grade?.name : undefined} />
              <p class="note small">일치율은 (내 수의 확률 ÷ MIAI 1순위의 확률)의 평균, 악수율은 MIAI가 1% 미만으로 본 수의 비율이에요. 표의 수치는 모두 MIAI 4위 회피형 기준이에요.</p>
            </details>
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
            <span>{h.defen[0].toLocaleString('ko-KR')}{h.ranked ? ` (${h.ranked.delta >= 0 ? '+' : ''}${h.ranked.delta}pt)` : ''}</span>
            <span class="opps-mini">{(h.opponents ?? []).map((o) => opponentTags(o, true)[0]).join('·')}</span>
            <RecentRating e={evalOf(h)} note={botOf(h.eval) ? `${EVAL_BOT_NAME[botOf(h.eval)!]}으로 채점한 판` : h.eval?.rated ? '예전 기준 기록' : undefined} progress={job?.at === h.at ? job.x : null} error={jobErr?.at === h.at ? jobErr.msg : undefined}
              onRecalc={h.hasPaipu && onReview && !job ? () => recalc(h) : undefined} />
            {h.hasPaipu && onReview && (
              <div class="rr-btns">
                {onTop && <button class="rv-btn top" onClick={() => onTop(h)}>실수 TOP3</button>}
                <button class="rv-btn" onClick={() => onReview(h)}>복기</button>
                {onMortal && <button class="rv-btn mortal" onClick={() => onMortal(h)}>Mortal</button>}
              </div>
            )}
          </div>
        ))}
        {practiceN > 0 && <p class="note">💡 표시는 추천을 보며 둔 연습 대국이에요. 위 집계에서는 빠집니다.</p>}
      </section>
    </>
  );
}
