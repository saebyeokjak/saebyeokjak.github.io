/**
 * 스타일별 복기 화면: 내가 고른 수와 MIAI 공격(A)·밸런스(B)·회피(C)가 고른 수를 한 수씩 비교한다.
 */
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { HistoryEntry } from '../engine/session.ts';
import { miaiHost, modelCached, MODEL_MB } from '../ai/miai-host.ts';
import { agreement, boardAt, botsIn, describe, myWind, topPicks, BOTS, type Bot, type ReviewData } from '../review.ts';
import { cachedReview, runReview } from '../review-runner.ts';
import { evalBot } from '../engine/eval.ts';
import { sameDecision } from '../engine/stats.ts';
import { STYLE_NAME } from '../diagnosis.ts';
import { windName } from '../engine/rules.ts';
import { BoardWrap } from './Game.tsx';
import { Tile, handTiles } from './tiles.tsx';
import { MortalReview } from './MortalReview.tsx';

type Phase = 'loading' | 'need' | 'analyzing' | 'ready' | 'error';

export function ReviewScreen({ entry, onBack, start }: { entry: HistoryEntry; onBack: () => void; /** 처음 보여 줄 장면 */ start?: { k: number; i: number } | null }) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [error, setError] = useState('');
  const [progress, setProgress] = useState(0);
  const [paipu, setPaipu] = useState<any>(null);
  const [data, setData] = useState<ReviewData | null>(null);
  const [onlyDiff, setOnlyDiff] = useState(true);
  const [pos, setPos] = useState(0);
  const [mortal, setMortal] = useState(false);

  const [want, setWant] = useState<Bot[]>(BOTS);
  const analyze = async (p: any, bots: Bot[] = BOTS) => {
    setWant(bots);
    setProgress(0);
    setPhase('analyzing');
    try {
      setData(await runReview(entry, p, setProgress, bots));
      setPhase('ready');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setPhase('error');
    }
  };

  useEffect(() => {
    (async () => {
      const got = await cachedReview(entry);
      if (!got) {
        setError('이 대국의 기록이 이 기기에 없어요. (최근 60판까지만 보관해요)');
        setPhase('error');
        return;
      }
      setPaipu(got.paipu);
      if (got.data) {
        setData(got.data);
        setPhase('ready');
      } else if (miaiHost.state.status === 'ready' || (await modelCached())) {
        // 처음은 고른 채점 모델만 빠르게: 다른 성향은 화면에서 더할 수 있다
        analyze(got.paipu, [evalBot()]);
      } else {
        setPhase('need');
      }
    })();
  }, [entry.at]);

  const list = useMemo(() => {
    if (!data) return [];
    return onlyDiff ? data.points.filter((p) => BOTS.some((b) => p.bots[b] && !sameDecision(p.bots[b]!.reply, p.mine))) : data.points;
  }, [data, onlyDiff]);
  // 결정적 실수 등에서 장면을 골라 들어왔으면 그 장면부터
  const [jumped, setJumped] = useState(false);
  useEffect(() => {
    if (!data || !start || jumped) return;
    setJumped(true);
    const at = (l: typeof list) => l.findIndex((p) => p.k === start.k && p.i === start.i);
    const i = at(list);
    if (i >= 0) setPos(i);
    else {
      setOnlyDiff(false);
      setPos(Math.max(0, data.points.findIndex((p) => p.k === start.k && p.i === start.i)));
    }
  }, [data, list]);
  const cur = list[Math.min(pos, Math.max(0, list.length - 1))];
  const analyzed = data ? botsIn(data) : BOTS;
  const ag = useMemo(() => (data ? agreement(data) : null), [data]);

  return (
    <div class="review">
      <header class="rv-head">
        <button class="back" onClick={onBack}>◀ 프로필</button>
        <h1>복기</h1>
        <button class="rv-btn mortal" onClick={() => setMortal(true)}>Mortal로 복기</button>
        <span class="rv-date">{new Date(entry.at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} · {entry.rank[0]}위</span>
      </header>

      {mortal && <MortalReview entry={entry} onClose={() => setMortal(false)} />}
      {phase === 'loading' && <p class="note rv-msg">기록을 불러오는 중…</p>}
      {phase === 'error' && <p class="note rv-msg">{error}</p>}
      {phase === 'need' && (
        <div class="rv-msg">
          <p class="note">복기는 MIAI(공격·밸런스·회피)가 같은 장면에서 무엇을 뒀을지 계산해요. 모델(약 {MODEL_MB}MB)을 한 번 받아야 해요.</p>
          <button class="big primary" onClick={() => analyze(paipu, [evalBot()])}>내려받고 분석하기</button>
        </div>
      )}
      {phase === 'analyzing' && (
        <div class="rv-msg">
          <p class="note">{want.length === 1 ? `MIAI ${STYLE_NAME[want[0]]} 성향으로 빠르게 분석하는 중…` : 'MIAI 다른 성향으로 더 분석하는 중…'} (처음 한 번만)</p>
          <div class="bar"><div style={{ width: progress * 100 + '%' }} /></div>
        </div>
      )}

      {phase === 'ready' && data && ag && (
        <>
          <div class="rv-summary">
            {analyzed.map((b) => (
              <span key={b} class={'rv-chip bot-' + b}>
                {STYLE_NAME[b]} {ag[b].n ? Math.round((ag[b].agree / ag[b].n) * 100) : 0}% 일치
              </span>
            ))}
            {analyzed.length < BOTS.length && (
              <button class="rv-chip more" onClick={() => analyze(paipu, BOTS)}>+ 다른 성향도 분석</button>
            )}
          </div>
          <div class="seg rv-filter">
            <button class={onlyDiff ? 'on' : ''} onClick={() => { setOnlyDiff(true); setPos(0); }}>다른 수만</button>
            <button class={!onlyDiff ? 'on' : ''} onClick={() => { setOnlyDiff(false); setPos(0); }}>전부 ({data.points.length})</button>
          </div>
          {!cur ? (
            <p class="note rv-msg">{analyzed.length === 1 ? `${STYLE_NAME[analyzed[0]]} 성향과 모두 같은 수를 뒀어요. 👏` : '세 성향 모두와 같은 수를 뒀어요. 👏'}</p>
          ) : (
            <Moment paipu={paipu} entry={entry} p={cur} />
          )}
          <div class="rv-nav">
            <button onClick={() => setPos(Math.max(0, pos - 1))} disabled={pos === 0}>◀ 이전</button>
            <span>{list.length ? Math.min(pos, list.length - 1) + 1 : 0} / {list.length}</span>
            <button onClick={() => setPos(Math.min(list.length - 1, pos + 1))} disabled={pos >= list.length - 1}>다음 ▶</button>
          </div>
        </>
      )}
    </div>
  );
}

/** 창 너비(돌리거나 크기를 바꾸면 다시 그린다) */
function useWinWidth() {
  const [w, setW] = useState(window.innerWidth);
  useEffect(() => {
    const on = () => setW(window.innerWidth);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return w;
}

/** 한 장면: 탁자, 내 손패(누가 무엇을 골랐는지 표시), 비교표 */
function Moment({ paipu, entry, p }: { paipu: any; entry: HistoryEntry; p: ReviewData['points'][number] }) {
  const board = useMemo(() => boardAt(paipu, p.k, p.i), [paipu, p.k, p.i]);
  const me = myWind(paipu, p.k);
  const icons = ['🙂', ...(entry.opponents ?? []).map((o) => o.icon)];
  const sp = board.shoupai[me];
  const { tiles, zimo } = handTiles(sp);
  const qp = paipu.log[p.k][0].qipai;
  const lastDiscard = p.kind === 'claim' ? paipu.log[p.k][p.i]?.dapai?.p?.slice(0, 2) ?? null : null;

  // 패 위에 붙일 표시: 내 선택(나), 각 성향의 선택(공·밸·회)
  const marks = new Map<string, string[]>();
  const mark = (r: any, who: string) => {
    if (!r?.dapai) return;
    const t = r.dapai.replace(/[*]/g, '');
    const key = t.endsWith('_') ? 'z' : 'h' + tiles.indexOf(t.slice(0, 2));
    marks.set(key, [...(marks.get(key) ?? []), who]);
  };
  if (p.kind === 'turn') {
    mark(p.mine, '나');
    for (const b of BOTS) mark(p.bots[b]?.reply, { A: '공', B: '밸', C: '회' }[b]);
  }
  const main = p.bots[evalBot()] ? evalBot() : BOTS.find((b) => p.bots[b])!;
  const vw = useWinWidth();
  const w = Math.min(34, (Math.min(vw, 520) - 24) / 15.6);

  return (
    <div class="rv-moment">
      <div class="rv-where">
        {windName(qp.zhuangfeng)} {qp.jushu + 1}국 {qp.changbang ? qp.changbang + '본장' : ''} · {p.kind === 'turn' ? '내 차례' : '울기/론 판단'}
      </div>
      <div class="rv-board">
        <BoardWrap model={board} me={me} icons={icons} callout={null} focus={lastDiscard} markTsumogiri />
      </div>
      <div class="rv-hand">
        {tiles.map((t, i) => (
          <span class="rv-slot" key={i}>
            {marks.get('h' + i) && <span class="rv-marks">{marks.get('h' + i)!.map((m) => <b key={m} class={'mk mk-' + m}>{m}</b>)}</span>}
            <Tile p={t} w={w} />
          </span>
        ))}
        {zimo && (
          <span class="rv-slot rv-zimo">
            {marks.get('z') && <span class="rv-marks">{marks.get('z')!.map((m) => <b key={m} class={'mk mk-' + m}>{m}</b>)}</span>}
            <Tile p={zimo} w={w} />
          </span>
        )}
      </div>
      <div class="rv-table">
        <div class="rv-row mine"><span>나</span><b>{describe(p.mine)}</b>
          <em>{p.bots[main]?.myProb != null ? `${STYLE_NAME[main]} 성향이 본 내 수: ${Math.round(p.bots[main]!.myProb! * 100)}%` : ''}</em></div>
        {BOTS.map((b: Bot) => {
          const pick = p.bots[b];
          if (!pick) return null;
          const same = sameDecision(pick.reply, p.mine);
          return (
            <div class={'rv-row bot-' + b + (same ? ' same' : '')} key={b}>
              <span>{STYLE_NAME[b]}</span>
              <b>{describe(pick.reply)} {same ? '✓' : ''}</b>
              <em>{topPicks(pick)
                ? topPicks(pick)!.map((c, i) => `${i + 1}. ${describe(c.reply)} ${Math.round(c.prob * 100)}%`).join(' · ')
                : pick.alts.map((a) => `${a.text} ${Math.round(a.prob * 100)}%`).join(' · ')}
                {pick.myProb != null && !same ? ` · 내 수 ${Math.round(pick.myProb * 100)}%` : ''}</em>
            </div>
          );
        })}
      </div>
    </div>
  );
}
