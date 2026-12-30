/**
 * 실수 노트 · 나니키루(무엇을 버릴까) 퀴즈.
 * 내가 실제로 둔 장면에서 버릴 패를 다시 골라 보고, MIAI 공격·밸런스·회피의 답과 비교한다.
 */
import { useMemo, useState } from 'preact/hooks';
import Majiang from '@kobalab/majiang-core';
import type { HistoryEntry } from '../engine/session.ts';
import { evalBot, EVAL_BOT_NAME } from '../engine/eval.ts';
import { botsIn } from '../review.ts';
import { loadMistakes, mistakeBot, myMistakes, quizOrder, recordTry, removeMistake, tileOnly, type Mistake } from '../mistakes.ts';
import { cachedReview, runReview } from '../review-runner.ts';
import { miaiHost, modelCached, MODEL_MB } from '../ai/miai-host.ts';
import { STYLE_NAME } from '../diagnosis.ts';
import { windName } from '../engine/rules.ts';
import { tileLabel } from '../tile-names.ts';
import { Tile, handTiles, parseMianzi } from './tiles.tsx';

const REL = ['', '하가', '대면', '상가'];
const label = (d: string) => (d.includes('*') ? '리치 · ' : '') + tileLabel(d.replace(/[_*]/g, '').slice(0, 2));

export function MistakesScreen({ history, onBack }: { history: HistoryEntry[]; onBack: () => void }) {
  const [list, setList] = useState<Mistake[]>(() => quizOrder(myMistakes()));
  const [idx, setIdx] = useState(0);
  const [answer, setAnswer] = useState<string | null>(null);
  const [scan, setScan] = useState<{ done: number; total: number; added: number; note?: string } | null>(null);
  const cur = list[idx % Math.max(1, list.length)];
  const all = myMistakes();
  /** 다른 채점 모델로 모은 문제 수 */
  const others = loadMistakes().length - all.length;
  const tries = all.reduce((a, m) => a + m.tries, 0);
  const right = all.reduce((a, m) => a + m.right, 0);

  const refresh = () => setList(quizOrder(myMistakes()));

  /** 최근 대국을 복기 분석해서 실수 장면을 채운다 */
  const fill = async () => {
    const games = history.filter((h) => h.hasPaipu).slice(-10).reverse();
    const before = myMistakes().length;
    setScan({ done: 0, total: games.length, added: 0 });
    const canAnalyze = miaiHost.state.status === 'ready' || (await modelCached());
    let skipped = 0;
    for (let i = 0; i < games.length; i++) {
      try {
        const got = await cachedReview(games[i]);
        if (got && !(got.data && botsIn(got.data).includes(evalBot()))) {
          if (canAnalyze) await runReview(games[i], got.paipu);
          else skipped++;
        }
      } catch {
        /* 한 판이 실패해도 나머지는 계속 */
      }
      setScan({ done: i + 1, total: games.length, added: myMistakes().length - before });
    }
    setScan({
      done: games.length, total: games.length, added: myMistakes().length - before,
      note: skipped ? `MIAI 모델(약 ${MODEL_MB}MB)이 없어 ${skipped}판은 분석하지 못했어요. 중급·고수와 한 판 두거나 복기 화면에서 모델을 받은 뒤 다시 눌러 주세요.` : undefined,
    });
    refresh();
    setIdx(0);
    setAnswer(null);
  };

  const pick = (d: string) => {
    if (answer || !cur) return;
    setAnswer(d);
    recordTry(cur.id, judge(cur, d).correct);
  };
  const next = () => {
    setAnswer(null);
    setIdx((i) => i + 1);
  };
  const learned = () => {
    if (!cur) return;
    removeMistake(cur.id);
    setAnswer(null);
    refresh();
  };

  return (
    <div class="home stats-screen mistakes">
      <div class="sky" />
      <header class="st-head">
        <button class="back" onClick={onBack}>◀ 프로필</button>
        <h1>실수 노트</h1>
      </header>

      <section class="card">
        <div class="mk-top">
          <span><b>{all.length}</b> 문제</span>
          <span>푼 횟수 {tries} · 정답률 {tries ? Math.round((right / tries) * 100) : 0}%</span>
        </div>
        <p class="note">MIAI {EVAL_BOT_NAME[evalBot()]}과 크게 다르게 버린 장면을 모았어요. 그 장면에서 다시 골라 보세요.{others > 0 && ` 다른 채점 모델로 모은 ${others}문제는 프로필에서 그 모델을 고르면 보여요.`}</p>
        <button class="secondary" disabled={!!scan && scan.done < scan.total} onClick={fill}>
          {scan && scan.done < scan.total ? `분석 중… ${scan.done} / ${scan.total}` : '최근 대국에서 실수 찾기 (최근 10판)'}
        </button>
        {scan && scan.done === scan.total && <p class="note">새 문제 {scan.added}개를 더했어요.{scan.note ? ' ' + scan.note : ''}</p>}
      </section>

      {!cur ? (
        <section class="card"><p class="note">아직 문제가 없어요. 대국을 두고 위 버튼을 누르거나, 프로필에서 대국을 복기하면 자동으로 쌓여요.</p></section>
      ) : (
        <Quiz key={cur.id + ':' + idx} m={cur} answer={answer} onPick={pick} onNext={next} onLearned={learned} />
      )}
    </div>
  );
}

function judge(m: Mistake, d: string) {
  const t = tileOnly(d);
  const same = (['A', 'B', 'C'] as const).filter((b) => m.picks[b] && tileOnly(m.picks[b]!.dapai) === t);
  return { correct: same.length > 0, best: same.includes(mistakeBot(m)), same };
}

function Quiz({ m, answer, onPick, onNext, onLearned }: {
  m: Mistake; answer: string | null; onPick: (d: string) => void; onNext: () => void; onLearned: () => void;
}) {
  const sp = useMemo(() => Majiang.Shoupai.fromString(m.hand), [m.hand]);
  const { tiles, zimo } = handTiles(sp);
  // 카드 안쪽 폭(화면 − 바깥 여백·카드 여백)에 14~15장이 한 줄로 들어가게
  const w = Math.min(34, (Math.min(window.innerWidth, 520) - 72) / (15.4 + sp._fulou.length * 2.4));
  const res = answer ? judge(m, answer) : null;
  const by = mistakeBot(m);
  /** 채점 모델이 본 확률 (예전 문제는 표시 안 함) */
  const pct = (d: string) => m.probs ? <small class="q-pct"> · {STYLE_NAME[by]} {Math.round((m.probs[tileOnly(d)] ?? 0) * 100)}%</small> : null;
  const bPick = m.picks[by] ? tileOnly(m.picks[by]!.dapai) : null;
  const mineT = tileOnly(m.mine);
  const cls = (t: string) => {
    if (!answer) return '';
    const n = tileOnly(t);
    return [n === bPick ? 'q-best' : '', n === tileOnly(answer) ? 'q-mine' : '', n === mineT ? 'q-then' : ''].join(' ');
  };

  return (
    <section class="card quiz">
      <div class="q-info">
        <span>{windName(m.bakaze)} {m.jushu + 1}국 · {windName(m.seatWind)}가 · {m.jun}순째</span>
        {m.riichi.map((r) => <span class="q-riichi" key={r}>{REL[r]} 리치</span>)}
        <span class="q-dora">도라 표시 {m.dora.map((d, i) => <Tile key={i} p={d} w={18} />)}</span>
      </div>
      <h3 class="q-ask">무엇을 버릴까요?</h3>
      <div class="q-hand">
        {tiles.map((t, i) => (
          <span key={i} class={'q-slot ' + cls(t)} onClick={() => onPick(t)}><Tile p={t} w={w} /></span>
        ))}
        {zimo && <span class={'q-slot q-zimo ' + cls(zimo)} onClick={() => onPick(zimo + '_')}><Tile p={zimo} w={w} /></span>}
        {sp._fulou.map((f: string, i: number) => (
          <span class="q-meld" key={'f' + i}>
            {parseMianzi(f).map((t, j) => <Tile key={j} p={t.p} w={w * 0.75} side={t.side} back={t.back} />)}
          </span>
        ))}
      </div>

      {res && (
        <div class="q-result">
          <div class={'q-verdict ' + (res.best ? 'best' : res.correct ? 'ok' : 'miss')}>
            {res.best ? `정답! ${EVAL_BOT_NAME[by]}과 같아요 🎉` : res.correct ? `좋아요! ${res.same.map((b) => STYLE_NAME[b]).join('·')}과 같아요` : '아쉬워요, MIAI는 다른 패를 골랐어요'}
          </div>
          <div class="rv-table">
            <div class="rv-row mine"><span>내 답</span><b>{label(answer!)}{pct(answer!)}</b></div>
            <div class="rv-row"><span>그때 나</span><b>{label(m.mine)}{pct(m.mine)}</b></div>
            {(['A', 'B', 'C'] as const).map((b) => m.picks[b] && (
              <div class={'rv-row bot-' + b} key={b}>
                <span>{STYLE_NAME[b]}</span>
                <b>{label(m.picks[b]!.dapai)} <small>{Math.round(m.picks[b]!.prob * 100)}%</small></b>
              </div>
            ))}
            {m.probs ? (
              <div class="q-top">
                <span class="q-top-title">{STYLE_NAME[by]} 1~3순위</span>
                {Object.entries(m.probs).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([t, pr], i) => (
                  <span class={'q-top-item' + (t === tileOnly(answer!) ? ' mine' : '')} key={t}>
                    <b>{i + 1}</b><Tile p={t} w={22} /><em>{Math.round(pr * 100)}%</em>
                  </span>
                ))}
              </div>
            ) : m.alts.length > 1 && <div class="rv-row"><span>{STYLE_NAME[by]} 후보</span><em>{m.alts.map((a) => `${a.text} ${Math.round(a.prob * 100)}%`).join(' · ')}</em></div>}
          </div>
          <div class="final-btns">
            <button class="secondary" onClick={onLearned}>익혔어요 (빼기)</button>
            <button class="primary" onClick={onNext}>다음 문제 ▶</button>
          </div>
        </div>
      )}
    </section>
  );
}
