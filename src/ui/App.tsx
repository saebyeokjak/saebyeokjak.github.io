import { evalOf } from '../engine/eval.ts';
import { RecentRating } from './Rating.tsx';
import { useEffect, useRef, useState } from 'preact/hooks';
import {
  GameSession, browserStorage, loadSave, loadHistory, usesMiai, SAVE_KEY,
  type GameConfig, type SaveData, type HistoryEntry,
} from '../engine/session.ts';
import { LENGTH_LABEL, type GameLength } from '../engine/rules.ts';
import { loadSettings, saveSettings, speedValue, type AppSettings } from '../settings.ts';
import { resolveSeats, hasRandom, LEVEL_LABEL } from '../opponents.ts';
import { miaiHost, modelCached, MODEL_MB, type LoadState } from '../ai/miai-host.ts';
import { MiaiUnavailable, type MiaiBackend } from '../ai/miai-player.ts';
import { OpponentSetup } from './OpponentSetup.tsx';
import { ProfileScreen } from './Profile.tsx';
import { ReviewScreen } from './Review.tsx';
import { MistakesScreen } from './Mistakes.tsx';
import { resetProfile, resetRankOnly } from '../profile-reset.ts';
import { savePaipu } from '../engine/paipu-store.ts';
import { recordGame } from '../achievements.ts';
import { RankBadge, RankBar } from './RankBadge.tsx';
import { loadRank, newRank, applyGame, rankedOpponents, celestialLv, RANK_KEY, type RankState } from '../rank.ts';
import { GameScreen } from './Game.tsx';
import { ensureOrientation, startOrientation } from './orientation.ts';
import { preloadTiles } from './tiles.tsx';

preloadTiles();

export function App() {
  const [settings, setSettingsState] = useState<AppSettings>(loadSettings);
  const [session, setSession] = useState<GameSession | null>(null);
  /** 복기를 특정 장면부터 열 때 */
  const [reviewStart, setReviewStart] = useState<{ k: number; i: number } | null>(null);
  /** 무를 때마다 대국 화면을 새로 그린다 */
  const [undoCount, setUndoCount] = useState(0);
  const [save, setSave] = useState<SaveData | null>(() => loadSave(browserStorage));
  const [history, setHistory] = useState<HistoryEntry[]>(() => loadHistory(browserStorage));
  const finalChoice = useRef<'next' | 'home'>('next');
  const [view, setView] = useState<'home' | 'profile' | 'review' | 'mistakes'>('home');
  const [reviewEntry, setReviewEntry] = useState<HistoryEntry | null>(null);
  const [rank, setRankState] = useState<RankState>(() => loadRank((k) => localStorage.getItem(k)));
  const rankRef = useRef(rank);
  rankRef.current = rank;
  const setRank = (r: RankState) => {
    rankRef.current = r;
    setRankState(r);
    localStorage.setItem(RANK_KEY, JSON.stringify(r));
  };
  /** 지금 단위에 맞는 랭크전 설정 */
  const rankedConfig = (length: GameLength): GameConfig => ({
    length, opponents: rankedOpponents(rankRef.current.i), ranked: { step: rankRef.current.i },
  });
  /** 진행 중인 랭크전을 버리고 새로 시작하면 4위(25,000점, 순위 점수만)로 처리한다 */
  const abandonRanked = (sv: SaveData | null) => {
    if (!sv?.config.ranked) return;
    setRank(applyGame(rankRef.current, 4, 25000, sv.config.length).state);
  };
  const confirmDiscard = (sv: SaveData | null) => {
    if (!sv) return true;
    const msg = sv.config.ranked
      ? '진행 중인 랭크전이 있어요. 새로 시작하면 그 랭크전은 4위로 처리됩니다. 시작할까요?'
      : '진행 중인 대국이 있어요. 새로 시작하면 이전 대국은 사라집니다. 시작할까요?';
    if (!confirm(msg)) return false;
    abandonRanked(sv);
    return true;
  };
  useEffect(() => {
    document.body.classList.toggle('show-corners', settings.tileCorners);
  }, [settings.tileCorners]);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  // 화면 방향 고정: 전체 화면이 풀려 잠금이 사라졌으면 다음 탭에서 다시 잠근다
  useEffect(() => {
    startOrientation(settingsRef.current.orientation);
    const on = (e: Event) => {
      if ((e.target as Element)?.closest?.('.menu-seg-row, .rotate-btn')) return; // 방향을 바꾸는 중이면 그쪽에서 처리
      ensureOrientation(settingsRef.current.orientation);
    };
    document.addEventListener('click', on, true);
    return () => document.removeEventListener('click', on, true);
  }, []);

  const setSettings = (s: AppSettings) => {
    setSettingsState(s);
    settingsRef.current = s;
    saveSettings(s);
    if (session) {
      session.human.settings = s;
      session.speed = speedValue(s);
    }
  };

  const [prep, setPrep] = useState<{ opts: LaunchOpts; phase: 'ask' | 'loading' | 'error' } | null>(null);

  /** 중급·고수가 있으면 MIAI 를 먼저 준비하고 시작한다 */
  const launch = async (opts: LaunchOpts) => {
    const cfg = opts.saved?.config ?? opts.config!;
    if (cfg.opponents.some(usesMiai) && miaiHost.state.status !== 'ready') {
      if (!(await modelCached()) && miaiHost.state.status !== 'loading') {
        setPrep({ opts, phase: 'ask' });
        return;
      }
      prepare(opts);
      return;
    }
    begin(opts);
  };

  const prepare = (opts: LaunchOpts) => {
    setPrep({ opts, phase: 'loading' });
    miaiHost.load().then(
      () => { setPrep(null); begin(opts); },
      () => setPrep({ opts, phase: 'error' }),
    );
  };

  const begin = (opts: LaunchOpts) => {
    const cur = settingsRef.current;
    const s = new GameSession({ ...opts, settings: cur, storage: browserStorage, speed: speedValue(cur), miai: miaiHost, advisorBackend });
    // 랭크전: 대국이 끝나는 순간 단위 포인트를 반영한다
    s.beforeRecord = (entry) => {
      const extra: Partial<HistoryEntry> = {};
      if (s.config.ranked) {
        const { state, change } = applyGame(rankRef.current, entry.rank[0], entry.defen[0], s.config.length);
        setRank(state);
        s.rankChange = change;
        extra.ranked = change;
      }
      // 복기용 전체 기록 저장 + 업적 확인
      const paipu = s.game._paipu;
      savePaipu(entry.at, paipu).catch(() => {});
      extra.hasPaipu = true;
      try {
        s.newAchievements = recordGame(paipu, { ...entry, ...extra }, loadHistory(browserStorage), s.config.ranked ? rankRef.current : null);
      } catch {
        s.newAchievements = [];
      }
      s.emit();
      return extra;
    };
    s.onFinish = () => {
      setHistory(loadHistory(browserStorage));
      if (finalChoice.current === 'next') {
        // 무한 대국: 같은 상대와 다음 판. 랜덤 자리는 새로 뽑는다.
        const cfg = s.config;
        if (cfg.ranked) {
          // 랭크전은 바뀐 단위에 맞는 상대로 다음 판
          launch({ config: rankedConfig(cfg.length) });
          return;
        }
        const reroll = cfg.seats?.some(hasRandom);
        launch({ config: reroll ? { ...cfg, opponents: resolveSeats(cfg.seats!, cfg.opponents) } : { ...cfg } });
      } else {
        setSession(null);
        setSave(null);
      }
    };
    finalChoice.current = 'next';
    if (import.meta.env.DEV) Object.assign(window as any, { __session: s, __miai: miaiHost }); // 개발 중 점검용
    setSession(s);
    s.start();
    // 앱을 껐다 켠 뒤에도 첫 수부터 MIAI 가 평가하도록 미리 켜 둔다(이미 받아 둔 모델만)
    void modelCached().then((c) => (c ? miaiHost.load() : undefined)).catch(() => {});
  };

  const goHome = () => {
    session?.dispose();
    setSession(null);
    setSave(loadSave(browserStorage));
    setHistory(loadHistory(browserStorage));
  };

  return (
    <>
      {session ? (
        <GameScreen
          key={session.data.startedAt + ':' + undoCount}
          session={session}
          settings={settings}
          onSettings={setSettings}
          onHome={goHome}
          onReviewScene={(entry, scene) => {
            setReviewEntry(entry);
            setReviewStart(scene);
            setView('review');
          }}
          onUndo={() => {
            const d = session.undoData();
            if (!d) return;
            session.dispose();
            browserStorage.set(SAVE_KEY, JSON.stringify(d));
            setUndoCount((n) => n + 1);
            launch({ saved: d });
          }}
          onFinalChoice={(c) => { finalChoice.current = c; }}
        />
      ) : view === 'mistakes' ? (
        <MistakesScreen history={history} onBack={() => setView('profile')} />
      ) : view === 'review' && reviewEntry ? (
        <ReviewScreen entry={reviewEntry} start={reviewStart} onBack={() => setView('profile')} />
      ) : view === 'profile' ? (
        <ProfileScreen history={history} rank={rank} onBack={() => setView('home')}
          onStartRank={(i) => setRank(newRank(i))}
          rankedInProgress={!!save?.config.ranked}
          onReset={async () => {
            const r = resetProfile(save);
            setRank(newRank());
            setHistory([]);
            setSave(loadSave(browserStorage));
            await r.records;
          }}
          onResetRank={(i) => {
            resetRankOnly(save);
            setRank(newRank(i));
            setSave(loadSave(browserStorage));
          }}
          onReview={(h, scene) => { setReviewEntry(h); setReviewStart(scene ?? null); setView('review'); }}
          onMistakes={() => setView('mistakes')} />
      ) : (
        <Home
          rank={rank}
          onProfile={() => setView('profile')}
          onRanked={(length) => {
            if (!confirmDiscard(save)) return;
            setSettings({ ...settings, lastLength: length });
            launch({ config: rankedConfig(length) });
          }}
          save={save}
          history={history}
          settings={settings}
          onSeats={(seats) => setSettings({ ...settings, seats })}
          onResume={() => save && launch({ saved: save })}
          onStart={(length) => {
            if (!confirmDiscard(save)) return;
            setSettings({ ...settings, lastLength: length });
            launch({ config: { length, opponents: resolveSeats(settings.seats), seats: settings.seats } });
          }}
        />
      )}
      {prep && (
        <Prep phase={prep.phase}
          onDownload={() => prepare(prep.opts)}
          onFallback={() => { setPrep(null); begin(prep.opts); }}
          onCancel={() => setPrep(null)} />
      )}
    </>
  );
}

type LaunchOpts = { config?: GameConfig; saved?: SaveData };

/** 추천·평가용 MIAI 창구: 모델이 이미 이 기기에 있을 때만 쓴다(추천 때문에 51MB 를 몰래 받지 않는다). 없으면 추천·평가를 하지 않는다. */
const advisorBackend: MiaiBackend = {
  open: async (seat, bot, eastOnly) => {
    if (miaiHost.state.status !== 'ready' && !(await modelCached())) throw new MiaiUnavailable('MIAI 모델 없음');
    return miaiHost.open(seat, bot, eastOnly);
  },
  restart: async (sid) => {
    if (!(await modelCached())) throw new MiaiUnavailable('MIAI 모델 없음');
    return miaiHost.restart(sid);
  },
  feed: (sid, events, withOutcome) => miaiHost.feed(sid, events, withOutcome),
  close: (sid) => miaiHost.close(sid),
};

function Prep({ phase, onDownload, onFallback, onCancel }: {
  phase: 'ask' | 'loading' | 'error'; onDownload: () => void; onFallback: () => void; onCancel: () => void;
}) {
  const [st, setSt] = useState<LoadState>(miaiHost.state);
  useEffect(() => miaiHost.subscribe(setSt), []);
  // 저장된 모델을 켤 때는 창을 띄우지 않는다. 유난히 오래 걸릴 때만 멈춘 것으로 보이지 않게 알린다
  const quiet = phase === 'loading' && st.source !== 'download';
  const [late, setLate] = useState(false);
  useEffect(() => {
    setLate(false);
    if (!quiet) return;
    const t = setTimeout(() => setLate(true), 4000);
    return () => clearTimeout(t);
  }, [quiet]);
  const pct = Math.min(100, (st.loaded / (st.total || 1)) * 100);
  if (quiet && !late) return <div class="dialog-back quiet" />; // 두 번 눌리지 않게 막기만 한다
  return (
    <div class="dialog-back">
      <div class="dialog prep">
        <div class="d-title"><span class="how">MIAI 준비</span></div>
        {phase === 'ask' && (
          <>
            <p class="note">중급·고수 AI(MIAI) 모델을 내려받습니다(처음이거나 새 모델이 나왔을 때 한 번). 약 {MODEL_MB}MB라서 와이파이를 권해요. 받은 뒤에는 이 기기에 저장돼 다시 받지 않습니다.</p>
            <div class="final-btns">
              <button class="secondary" onClick={onCancel}>취소</button>
              <button class="primary" onClick={onDownload}>내려받기</button>
            </div>
          </>
        )}
        {phase === 'loading' && (
          <>
            <p class="note">{st.source !== 'download' ? 'AI를 켜는 중…'
              : st.loaded >= st.total * 0.99 ? 'AI 엔진을 켜는 중…' : '모델을 내려받는 중…'}</p>
            {st.source === 'download' && (
              <>
                <div class="bar"><div style={{ width: pct + '%' }} /></div>
                <div class="mb">{(st.loaded / 1048576).toFixed(1)} / {(st.total / 1048576).toFixed(0)} MB</div>
              </>
            )}
          </>
        )}
        {phase === 'error' && (
          <>
            <p class="note">MIAI를 준비하지 못했어요. ({st.error})<br />다시 시도하거나, 이번 판은 중급·고수 자리를 초보 AI가 대신 둘 수 있어요.</p>
            <div class="final-btns">
              <button class="secondary" onClick={onFallback}>초보 AI로 대신</button>
              <button class="primary" onClick={onDownload}>다시 시도</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** 홈: MIAI 모델이 이 기기에 없을 때만 보이는 내려받기 카드. 받고 나면 사라진다. */
function MiaiGetCard() {
  const [cached, setCached] = useState<boolean | null>(null);
  const [st, setSt] = useState<LoadState>(miaiHost.state);
  useEffect(() => miaiHost.subscribe(setSt), []);
  useEffect(() => { void modelCached().then(setCached); }, []);
  if (st.unsaved && st.status === 'ready') {
    return (
      <section class="card miai-get">
        <div class="mg-title">MIAI를 이 기기에 저장하지 못했어요</div>
        <div class="mg-sub">지금은 쓸 수 있지만, 앱을 다시 켜면 또 받아야 해요. 저장 공간을 비우거나, 시크릿 창이 아닌 크롬이나 설치한 앱으로 열어 주세요.</div>
      </section>
    );
  }
  if (cached !== false || st.status === 'ready') return null;
  const pct = Math.min(100, (st.loaded / (st.total || 1)) * 100);
  return (
    <section class="card miai-get">
      {st.status === 'loading' ? (
        <>
          <div class="mg-title">{st.loaded >= st.total * 0.99 ? 'AI 엔진을 켜는 중…' : 'MIAI 내려받는 중…'}</div>
          <div class="bar"><div style={{ width: pct + '%' }} /></div>
          <div class="mb">{(st.loaded / 1048576).toFixed(1)} / {(st.total / 1048576).toFixed(0)} MB</div>
        </>
      ) : (
        <>
          <div class="mg-row">
            <div>
              <div class="mg-title">🧠 MIAI 받기</div>
              <div class="mg-sub">중급·고수 AI, 추천 1~3순위, 위험패, 복기, AI 일치율·악수율에 쓰여요. 약 {MODEL_MB}MB · 한 번만 받으면 돼요 (와이파이 권장)</div>
              {st.status === 'error' && <div class="mg-err">받지 못했어요: {st.error}</div>}
            </div>
            <button class="primary mg-btn" onClick={() => { void miaiHost.load().then(() => setCached(true), () => {}); }}>
              {st.status === 'error' ? '다시 받기' : '받기'}
            </button>
          </div>
        </>
      )}
    </section>
  );
}

function Home({ save, history, settings, onSeats, onResume, onStart, onProfile, onRanked, rank }: {
  onProfile: () => void;
  onRanked: (length: GameLength) => void;
  rank: RankState;
  save: SaveData | null;
  history: HistoryEntry[];
  settings: AppSettings;
  onSeats: (s: AppSettings['seats']) => void;
  onResume: () => void;
  onStart: (length: GameLength) => void;
}) {
  const [length, setLength] = useState<GameLength>(settings.lastLength);
  // 추천을 본 연습 대국은 전적에서 뺀다
  const serious = history.filter((h) => !h.practice);
  const practiceN = history.length - serious.length;
  const n = serious.length;
  const ranks = [1, 2, 3, 4].map((r) => serious.filter((h) => h.rank[0] === r).length);
  const avg = n ? serious.reduce((a, h) => a + h.rank[0], 0) / n : 0;
  const recent = history.slice(-5).reverse();

  return (
    <div class="home">
      <div class="sky" />
      <button class="profile-btn" onClick={onProfile} aria-label="프로필">
        <RankBadge i={rank.i} size="sm" lv={celestialLv(rank)} />
        <span class="pb-label">프로필</span>
      </button>
      <header class="logo">
        <div class="moon" />
        <h1>새벽작</h1>
        <p class="tag">한 판만 더…</p>
      </header>

      {save && (
        <button class="big resume" onClick={onResume}>
          <span class="b-main">▶ 이어하기{save.config.ranked ? ' · 랭크전' : ''}</span>
          <span class="b-sub">
            {LENGTH_LABEL[save.config.length]} · {save.walls.length}국째 · {save.config.opponents.map((o) => o.icon + (o.hidden?.includes('level') ? '?' : LEVEL_LABEL[o.level])).join('  ')}
          </span>
        </button>
      )}

      <MiaiGetCard />

      <div class="seg length-seg">
        {(['hanchan', 'tonpu'] as GameLength[]).map((l) => (
          <button key={l} class={length === l ? 'on' : ''} onClick={() => setLength(l)}>{LENGTH_LABEL[l]}</button>
        ))}
      </div>

      <section class="card ranked-card">
        <h2 class="st-title">랭크전 <button class="more" onClick={onProfile}>프로필 ▶</button></h2>
        <div class="rk-body">
          <RankBadge i={rank.i} size="md" lv={celestialLv(rank)} />
          <RankBar r={rank} />
        </div>
        <p class="note">단위에 맞춰 상대가 정해지고, 작혼과 같은 방식으로 순위와 점수에 따라 포인트가 오르내려요. 랭크전에서는 추천이 꺼집니다.</p>
        <button class="big primary" onClick={() => onRanked(length)}>랭크전 시작</button>
      </section>

      <section class="card setup">
        <h2>자유 대국</h2>
        <div class="rule-note">작혼 단위전 규칙 · 적도라 3장 · 25,000점 시작 · 상대를 직접 고르기</div>
        <OpponentSetup seats={settings.seats} onChange={onSeats} />
        <button class="big primary" onClick={() => onStart(length)}>대국 시작</button>
      </section>

      <section class="card stats">
        <h2 class="st-title">전적 <button class="more" onClick={onProfile}>자세히 ▶</button></h2>
        {n === 0 ? (
          <p class="note">아직 끝낸 대국이 없어요.</p>
        ) : (
          <>
            <div class="stat-top">
              <div><b>{n}</b><span>대국</span></div>
              <div><b>{avg.toFixed(2)}</b><span>평균 순위</span></div>
              <div><b>{((ranks[0] / n) * 100).toFixed(0)}%</b><span>1위율</span></div>
              <div><b>{((ranks[3] / n) * 100).toFixed(0)}%</b><span>4위율</span></div>
            </div>
            <div class="rank-bar">
              {ranks.map((c, i) => (
                <div key={i} class={'rb r' + (i + 1)} style={{ flex: c || 0.0001 }}>{c ? `${i + 1}위 ${c}` : ''}</div>
              ))}
            </div>
            <div class="recent">
              {recent.map((h) => (
                <div class="recent-row" key={h.at}>
                  <span>{new Date(h.at).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' })}</span>
                  <span>{LENGTH_LABEL[h.length]}</span>
                  <span class={'r r' + h.rank[0]}>{h.rank[0]}위{h.practice ? ' 💡' : ''}</span>
                  <span>{h.defen[0].toLocaleString('ko-KR')}</span>
                  {evalOf(h) && <RecentRating e={evalOf(h)} />}
                </div>
              ))}
            </div>
          </>
        )}
        {practiceN > 0 && <p class="note">💡 추천을 보며 둔 연습 대국 {practiceN}판은 위 전적에서 뺐어요.</p>}
      </section>
      <footer class="credit">
        kobalab 마작 엔진·AI(MIT) · 중급·고수 AI: <a href="https://riichi.miai.moe/" target="_blank" rel="noopener">Miai Mahjong by nanomena</a>
        (Mikiri 엔진 MIT, 모델 <a href="miai/MODEL-LICENSE.txt" target="_blank">Miai Model License 1.0</a>) · 패 그림 FluffyStuff(CC0)
      </footer>
    </div>
  );
}
