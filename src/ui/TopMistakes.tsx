/**
 * 결정적 실수 TOP 3: 대국을 고른 채점 모델로만 빠르게 분석해서, 그 모델의 1순위와 내 수의 확률 차이가 큰 장면 셋을 보여 준다.
 * 누르면 그 장면의 복기로 간다. 분석 결과는 복기와 같이 저장돼서 복기 화면에서 다시 계산하지 않는다.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { HistoryEntry } from '../engine/session.ts';
import { evalBot, EVAL_BOT_NAME } from '../engine/eval.ts';
import { loadPaipu, loadReview } from '../engine/paipu-store.ts';
import { miaiHost, modelCached, MODEL_MB } from '../ai/miai-host.ts';
import { botsIn, describe, keyMistakes, sceneLabel, type KeyMistake, type ReviewData } from '../review.ts';
import { runReview } from '../review-runner.ts';

type Phase = 'check' | 'idle' | 'need' | 'running' | 'done' | 'error';

export function TopMistakes({ entry, paipu: given, onOpen, compact, manual }: {
  entry: HistoryEntry;
  /** 방금 끝난 대국이면 기록을 바로 넘긴다(저장이 끝나기 전일 수 있다) */
  paipu?: any;
  onOpen: (scene: { k: number; i: number }) => void;
  /** 결과 창 안: 제목을 작게 */
  compact?: boolean;
  /** 결과 창: 저장된 분석이 없으면 누를 때만 분석한다(휴대폰에서 대국 전체 분석은 무겁다) */
  manual?: boolean;
}) {
  /** 창이 닫히면 분석을 멈춘다: 다음 판과 같이 돌면 휴대폰이 느려진다 */
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  /** 분석하는 동안 바뀌지 않게 처음 값을 쓴다 */
  const [bot] = useState(evalBot);
  const [phase, setPhase] = useState<Phase>('check');
  const [progress, setProgress] = useState(0);
  const [paipu, setPaipu] = useState<any>(given ?? null);
  const [top, setTop] = useState<KeyMistake[]>([]);
  const [err, setErr] = useState('');

  const run = async (p: any) => {
    setPhase('running');
    setProgress(0);
    try {
      const data = await runReview(entry, p, (x) => {
        if (!alive.current) throw new Error('stopped');
        setProgress(x);
      }, [bot]);
      if (!alive.current) return;
      setTop(keyMistakes(data, bot));
      setPhase('done');
    } catch (e) {
      if (!alive.current) return;
      setErr(e instanceof Error ? e.message : String(e));
      setPhase('error');
    }
  };

  useEffect(() => {
    let alive = true;
    (async () => {
      const p = given ?? (await loadPaipu(entry.at).catch(() => null));
      if (!alive) return;
      if (!p) {
        setErr('이 대국의 기록이 이 기기에 없어요. (최근 60판까지만 보관해요)');
        setPhase('error');
        return;
      }
      setPaipu(p);
      const cached = (await loadReview(entry.at).catch(() => null)) as ReviewData | null;
      if (!alive) return;
      if (cached?.v === 1 && botsIn(cached).includes(bot)) {
        setTop(keyMistakes(cached, bot));
        setPhase('done');
      } else if (manual) {
        setPhase('idle');
      } else if (miaiHost.state.status === 'ready' || (await modelCached())) {
        if (alive) run(p);
      } else if (alive) setPhase('need');
    })();
    return () => { alive = false; };
  }, [entry.at]);

  return (
    <div class={'top-mk' + (compact ? ' compact' : '')}>
      <div class="tm-title">🎯 결정적 실수 TOP 3 <small>MIAI {EVAL_BOT_NAME[bot]} 기준</small></div>
      {phase === 'check' && <p class="note">기록을 불러오는 중…</p>}
      {phase === 'idle' && (
        <>
          <p class="note">MIAI로 대국 전체를 다시 봐서 아쉬운 수 셋을 찾아요. 휴대폰에서는 시간이 좀 걸려요.</p>
          <button class="secondary" onClick={async () => {
            if (miaiHost.state.status === 'ready' || (await modelCached())) run(paipu);
            else setPhase('need');
          }}>분석하기</button>
        </>
      )}
      {phase === 'need' && (
        <>
          <p class="note">MIAI 모델(약 {MODEL_MB}MB)을 한 번 받아야 분석할 수 있어요.</p>
          <button class="secondary" onClick={() => run(paipu)}>내려받고 분석하기</button>
        </>
      )}
      {phase === 'running' && (
        <>
          <p class="note">{EVAL_BOT_NAME[bot]}으로 빠르게 분석하는 중…</p>
          <div class="bar"><div style={{ width: progress * 100 + '%' }} /></div>
        </>
      )}
      {phase === 'error' && <p class="note">{err}</p>}
      {phase === 'done' && (top.length === 0 ? (
        <p class="note">{EVAL_BOT_NAME[bot]}과 크게 다른 수가 없었어요. 👏</p>
      ) : (
        <div class="tm-list">
          {top.map((m, n) => (
            <button class="tm-row" key={m.p.k + ':' + m.p.i} onClick={() => onOpen({ k: m.p.k, i: m.p.i })}>
              <b class="tm-n">{n + 1}</b>
              <span class="tm-body">
                <span class="tm-where">{sceneLabel(paipu, m.p.k, m.p.i)}{m.p.kind === 'claim' ? ' · 울기 판단' : ''}</span>
                <span class="tm-move">
                  나 <b>{describe(m.p.mine)}</b> {m.p.bots[bot]?.myProb != null && <em>{Math.round(m.mine * 100)}%</em>}
                  <span class="tm-arrow">→</span>
                  {EVAL_BOT_NAME[bot]} <b>{describe(m.p.bots[bot]?.reply)}</b> <em>{Math.round(m.best * 100)}%</em>
                </span>
              </span>
              <span class="tm-go">복기 ▶</span>
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
