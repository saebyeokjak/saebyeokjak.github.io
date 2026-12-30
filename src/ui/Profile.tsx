/**
 * 프로필: 단위 배지와 포인트, 시작 단위 고르기(랭크전 전에만), 내 성적.
 */
import { LENGTH_LABEL } from '../engine/rules.ts';
import { useState } from 'preact/hooks';
import type { HistoryEntry } from '../engine/session.ts';
import { STEPS, TOP, stepName, celestialLv, placePoints, type RankState } from '../rank.ts';
import { RankBadge, RankBar } from './RankBadge.tsx';
import { StatsBody } from './Stats.tsx';
import { diagnose, loadStyleStats, STYLE_NAME, DIAG_MIN, DIAG_FULL } from '../diagnosis.ts';
import { ACHIEVEMENTS, loadAchv, loadWins } from '../achievements.ts';
import { ShoupaiView } from './Game.tsx';
import { MortalReview } from './MortalReview.tsx';
import { BackupCard } from './BackupCard.tsx';
import { TopMistakes } from './TopMistakes.tsx';
import { loadMistakes, myMistakes } from '../mistakes.ts';
import { evalBot, EVAL_BOT_NAME, setEvalBot, type EvalBot } from '../engine/eval.ts';

const BOT_DESC: Record<EvalBot, string> = {
  C: '4등을 피하는 쪽에 무게를 둬요. 작혼 단위전과 잘 맞고, 등급 평가표도 이 모델 기준이에요.',
  B: '1등과 4등을 고르게 봐요. 등급은 표시하지 않아요.',
  A: '1등을 노리는 쪽에 무게를 둬요. 등급은 표시하지 않아요.',
};

export function ProfileScreen({ history, rank, onBack, onStartRank, onReview, onReset, rankedInProgress = false, onMistakes, onResetRank, inGame = false }: {
  /** 랭크전만 초기화하고 i 단계부터 시작 */
  onResetRank?: (i: number) => void;
  onMistakes?: () => void;
  history: HistoryEntry[];
  rank: RankState;
  onBack: () => void;
  onReview?: (h: HistoryEntry, scene?: { k: number; i: number }) => void;
  /** 프로필 초기화 */
  onReset?: () => Promise<void>;
  /** 진행 중인 랭크전이 있으면 초기화 때 같이 사라진다고 알려 준다 */
  rankedInProgress?: boolean;
  /** 시작 단위를 정한다(랭크 초기화 포함) */
  onStartRank?: (i: number) => void;
  /** 대국 중에 겹쳐 보는 읽기 전용 화면: 초기화·복기·백업처럼 대국을 떠나거나 바꾸는 것은 숨긴다 */
  inGame?: boolean;
}) {
  const [bot, setBot] = useState<EvalBot>(evalBot);
  const [choosing, setChoosing] = useState(false);
  const fresh = rank.games === 0;
  const dg = diagnose(history, loadStyleStats());
  const achv = loadAchv();
  const wins = loadWins().slice(-12).reverse();
  const [allWins, setAllWins] = useState(false);
  /** 업적은 기본으로 접어 둔다 */
  const [showAchv, setShowAchv] = useState(false);
  const [resetStep, setResetStep] = useState<0 | 1 | 2>(0);
  const [mortal, setMortal] = useState<HistoryEntry | null>(null);
  const [topOf, setTopOf] = useState<HistoryEntry | null>(null);

  const pick = (i: number) => {
    if (fresh) onStartRank?.(i);
    else {
      const extra = rankedInProgress ? '\n진행 중인 랭크전도 지워집니다.' : '';
      if (!confirm(`랭크전을 초기화하고 ${stepName(i)}부터 다시 시작할까요?\n지금 단위(${stepName(rank.i)} · ${rank.pts}pt)와 랭크전 ${rank.games}판 기록이 사라져요. 전적·업적·실수 노트는 그대로예요.${extra}`)) return;
      onResetRank?.(i);
    }
    setChoosing(false);
  };

  return (
    <div class={'home stats-screen' + (inGame ? ' ingame-profile' : '')}>
      <div class="sky" />
      <header class="st-head">
        <button class="back" onClick={onBack}>{inGame ? '◀ 대국으로' : '◀ 홈'}</button>
        <h1>{inGame ? '내 전적 · 프로필' : '프로필'}</h1>
      </header>

      <section class="card rank-card">
        <div class="rc-top">
          <RankBadge i={rank.i} size="lg" lv={celestialLv(rank)} />
        </div>
        <RankBar r={rank} />
        <div class="rc-meta">
          <span>랭크전 {rank.games}판</span>
          <span>최고 <RankBadge i={rank.peak} size="sm" /></span>
        </div>
        <details class="rc-rule">
          <summary>포인트 계산 방법 (작혼식)</summary>
          <table>
            <thead><tr><th>{stepName(rank.i)}</th><th>1위</th><th>2위</th><th>3위</th><th>4위</th></tr></thead>
            <tbody>
              {(['hanchan', 'tonpu'] as const).map((l) => (
                <tr key={l}><th>{LENGTH_LABEL[l]}</th>{placePoints(rank.i, l).map((p, k) => <td key={k} class={p > 0 ? 'plus' : 'minus'}>{p > 0 ? '+' : '−'}{Math.abs(p)}</td>)}</tr>
              ))}
            </tbody>
          </table>
          <p class="note">{rank.i === TOP
            ? '혼천은 점수와 상관없이 순위로만 혼주가 오르내려요. 20이 되면 Lv이 오르고, 0보다 작아지면 내려가요.'
            : '여기에 (내 점수 − 25,000) ÷ 1,000을 올림해서 더해요. 단위가 오를수록 4위가 더 많이 깎여요.'}</p>
        </details>
        {!inGame && fresh && !choosing && (
          <div class="rc-start">
            <p class="note">아직 랭크전을 두지 않았어요. 실력에 맞는 단위에서 시작할 수 있어요.</p>
            <button class="secondary" onClick={() => setChoosing(true)}>시작 단위 고르기</button>
          </div>
        )}
        {!inGame && !fresh && !choosing && (
          <button class="secondary rank-reset-btn" onClick={() => setChoosing(true)}>랭크전 초기화…</button>
        )}
        {choosing && (
          <div class="rc-choose">
            <p class="note">{fresh ? '어디서 시작할까요? 단위가 높을수록 상대가 강해요.' : '랭크전을 초기화하고 시작할 단위를 고르세요. 초심은 0점부터, 다른 단위는 그 단위의 시작 포인트(승단 포인트의 절반)부터 시작해요.'}</p>
            <div class="rc-grid">
              {STEPS.map((_, i) => (
                <button key={i} class={'rc-opt' + (i === rank.i ? ' on' : '')} onClick={() => pick(i)}>
                  <RankBadge i={i} size="sm" />
                </button>
              ))}
            </div>
            <button class="link-btn" onClick={() => setChoosing(false)}>취소</button>
          </div>
        )}
      </section>

      {!inGame && (
        <section class="card">
          <h2>채점 모델</h2>
          <div class="seg bot-seg">
            {(['C', 'B', 'A'] as const).map((b) => (
              <button key={b} class={bot === b ? 'on' : ''} onClick={() => { setEvalBot(b); setBot(b); }}>{EVAL_BOT_NAME[b]}</button>
            ))}
          </div>
          <p class="note"><b>{EVAL_BOT_NAME[bot]}</b>: {BOT_DESC[bot]}</p>
          <p class="note small">일치율·악수율, 대국 중 추천, 실수 TOP 3, 실수 노트가 모두 이 모델로 판단해요. 랭크 점수 계산은 그대로 작혼식이에요. 기록은 모델별로 따로 쌓이고, 두던 대국은 끝날 때까지 처음 모델을 써요.</p>
        </section>
      )}

      <section class="card mk-card">
        <h2 class="st-title">실수 노트 {!inGame && <button class="more" onClick={onMistakes}>풀기 ▶</button>}</h2>
        <p class="note">{myMistakes(bot).length
          ? `내가 둔 장면 중 MIAI ${EVAL_BOT_NAME[bot]}과 크게 달랐던 ${myMistakes(bot).length}문제가 있어요. "무엇을 버릴까"로 다시 풀어 보세요.`
          : '복기를 하면 MIAI와 크게 다르게 버린 장면이 여기 쌓여요.'}</p>
      </section>

      <section class="card">
        <h2>기풍진단 {dg && <small class={'dg-stage s' + dg.stage}>{['', '첫 진단', '중간 진단', '정밀 진단'][dg.stage]} · {dg.games}판</small>}</h2>
        {!dg ? (
          <>
            <p class="note">{DIAG_MIN}판부터 진단해 드려요. 지금 {history.filter((h) => !h.practice && h.stats).length}판. 정확한 측정은 {DIAG_FULL}판 이상부터 가능해요.</p>
            <div class="dg-progress"><div style={{ width: Math.min(100, history.filter((h) => !h.practice && h.stats).length / DIAG_MIN * 100) + '%' }} /></div>
          </>
        ) : (
          <>
            {dg.stage < 3 && (
              <>
                <div class="dg-progress"><div style={{ width: (dg.games / DIAG_FULL * 100) + '%' }} /></div>
                <p class="note small">정확한 측정은 {DIAG_FULL}판 이상부터 가능해요. 지금은 판이 적어서 평균 쪽으로 조심스럽게 보여 드리고, 판이 쌓일수록 점점 또렷해져요. (정밀 진단까지 {DIAG_FULL - dg.games}판)</p>
              </>
            )}
            <div class="dg-type">
              <span class="dg-main">{dg.main}</span>
              {dg.sub && <span class="dg-sub">{dg.sub}</span>}
            </div>
            <p class="dg-summary">{dg.summary}</p>
            <div class="dg-axes">
              {dg.axes.map((a) => (
                <div class="dg-axis" key={a.key}>
                  <span class="dg-label">{a.label}</span>
                  <div class="dg-track"><div class="dg-fill" style={{ width: a.score + '%' }} /><div class="dg-mid" /></div>
                  <span class="dg-val" title={'평균 ' + a.ref}>{a.value}</span>
                </div>
              ))}
            </div>
            {dg.closest && (
              <p class="note">🤖 복기해 보니 MIAI <b>{STYLE_NAME[dg.closest.style]}</b> 성향과 가장 비슷하게 뒀어요 ({Math.round(dg.closest.rate * 100)}% 일치).</p>
            )}
            <ul class="dg-tips">{dg.tips.map((t) => <li key={t}>{t}</li>)}</ul>
            <p class="note small">가운데 선이 대략적인 사람 평균이에요. 연습(💡·⚠) 대국은 빼고 계산해요.</p>
          </>
        )}
      </section>

      <section class="card">
        <h2 class="achv-head">
          <span>업적 <small>{Object.keys(achv).length} / {ACHIEVEMENTS.length}</small></span>
          <button class="link-btn" onClick={() => setShowAchv(!showAchv)}>{showAchv ? '접기' : '펼쳐 보기'}</button>
        </h2>
        {showAchv && <div class="achv-grid">
          {ACHIEVEMENTS.map((a) => (
            <div class={'achv' + (achv[a.id] ? ' got' : '')} key={a.id} title={a.desc}>
              <span class="achv-icon">{achv[a.id] ? a.icon : '🔒'}</span>
              <span class="achv-name">{a.name}</span>
              <span class="achv-desc">{a.desc}</span>
            </div>
          ))}
        </div>}
      </section>

      <section class="card">
        <h2>내가 해낸 화료</h2>
        {wins.length === 0 ? (
          <p class="note">만관 이상이나 멋진 역으로 화료하면 여기에 남아요.</p>
        ) : (
          (allWins ? wins : wins.slice(0, 4)).map((wr, i) => (
            <div class="win-rec" key={wr.at + ':' + i}>
              <div class="wr-head">
                <b>{wr.limit || wr.yaku.slice(0, 2).join('·')}</b>
                <span>{wr.defen.toLocaleString()}점 · {wr.tsumo ? '쯔모' : `론 ← ${wr.from ?? ''}`}{wr.dealer ? ' · 오야' : ''}</span>
                <em>{new Date(wr.at).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' })}</em>
              </div>
              <ShoupaiView str={wr.shoupai} w={Math.min(24, (Math.min(window.innerWidth, 520) - 60) / 16)} />
              <div class="wr-yaku">{wr.yaku.join(' · ')}</div>
            </div>
          ))
        )}
        {wins.length > 4 && <button class="link-btn" onClick={() => setAllWins(!allWins)}>{allWins ? '접기' : `더 보기 (${wins.length})`}</button>}
      </section>

      <StatsBody history={history} onReview={inGame ? undefined : onReview} onMortal={setMortal} onTop={inGame ? undefined : setTopOf} />
      {mortal && <MortalReview entry={mortal} onClose={() => setMortal(null)} />}
      {topOf && (
        <div class="dialog-back" onClick={() => setTopOf(null)}>
          <div class="dialog top-dialog" onClick={(e) => e.stopPropagation()}>
            <TopMistakes entry={topOf} onOpen={(sc) => { const h = topOf; setTopOf(null); onReview?.(h, sc); }} />
            <button class="secondary" onClick={() => setTopOf(null)}>닫기</button>
          </div>
        </div>
      )}

      {!inGame && <BackupCard />}

      {inGame && <button class="primary" onClick={onBack}>대국으로 돌아가기</button>}
      {!inGame && <section class="card reset-card">
        <h2>프로필 초기화</h2>
        {resetStep === 0 && (
          <>
            <p class="note">단위·전적·업적·내가 해낸 화료·기풍진단·실수 노트·복기 기록을 모두 지우고 처음부터 시작해요. 설정은 그대로 남아요.</p>
            <button class="danger-btn" onClick={() => setResetStep(1)}>프로필 초기화…</button>
          </>
        )}
        {resetStep === 1 && (
          <div class="reset-confirm">
            <p><b>정말 초기화할까요? 되돌릴 수 없어요.</b></p>
            <ul class="note">
              <li>랭크전 {rank.games}판과 지금 단위({stepName(rank.i)})</li>
              <li>전적 {history.length}판, 업적 {Object.keys(achv).length}개, 내가 해낸 화료 {loadWins().length}개</li>
              <li>실수 노트 {loadMistakes().length}문제, 복기용 대국 기록과 분석 결과</li>
              {rankedInProgress && <li>진행 중인 랭크전(예전 단위로 시작한 판)</li>}
            </ul>
            <div class="final-btns">
              <button class="secondary" onClick={() => setResetStep(0)}>취소</button>
              <button class="danger-btn" onClick={async () => { setResetStep(2); await onReset?.(); setResetStep(0); setChoosing(true); }}>모두 지우기</button>
            </div>
          </div>
        )}
        {resetStep === 2 && <p class="note">지우는 중…</p>}
      </section>}
    </div>
  );
}
