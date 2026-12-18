import { useEffect, useRef, useState } from 'preact/hooks';
import {
  GameSession, browserStorage, loadSave, loadHistory, usesMiai,
  type GameConfig, type SaveData, type HistoryEntry,
} from '../engine/session.ts';
import { LENGTH_LABEL, type GameLength } from '../engine/rules.ts';
import { loadSettings, saveSettings, speedValue, type AppSettings } from '../settings.ts';
import { resolveSeats, hasRandom, LEVEL_LABEL } from '../opponents.ts';
import { miaiHost, modelCached, MODEL_MB, type LoadState } from '../ai/miai-host.ts';
import type { MiaiBackend } from '../ai/miai-player.ts';
import { OpponentSetup } from './OpponentSetup.tsx';
import { GameScreen } from './Game.tsx';
import { preloadTiles } from './tiles.tsx';

preloadTiles();

export function App() {
  const [settings, setSettingsState] = useState<AppSettings>(loadSettings);
  const [session, setSession] = useState<GameSession | null>(null);
  const [save, setSave] = useState<SaveData | null>(() => loadSave(browserStorage));
  const [history, setHistory] = useState<HistoryEntry[]>(() => loadHistory(browserStorage));
  const finalChoice = useRef<'next' | 'home'>('next');
  useEffect(() => {
    document.body.classList.toggle('show-corners', settings.tileCorners);
  }, [settings.tileCorners]);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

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
    s.onFinish = () => {
      setHistory(loadHistory(browserStorage));
      if (finalChoice.current === 'next') {
        // 무한 대국: 같은 상대와 다음 판. 랜덤 자리는 새로 뽑는다.
        const cfg = s.config;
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
          key={session.data.startedAt}
          session={session}
          settings={settings}
          onSettings={setSettings}
          onHome={goHome}
          onFinalChoice={(c) => { finalChoice.current = c; }}
        />
      ) : (
        <Home
          save={save}
          history={history}
          settings={settings}
          onSeats={(seats) => setSettings({ ...settings, seats })}
          onResume={() => save && launch({ saved: save })}
          onStart={(length) => {
            if (save && !confirm('진행 중인 대국이 있어요. 새로 시작하면 이전 대국은 사라집니다. 시작할까요?')) return;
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

/** 추천용 MIAI 창구: 모델이 이미 이 기기에 있을 때만 쓴다(추천 때문에 51MB 를 몰래 받지 않는다). 없으면 kobalab AI 가 추천한다. */
const advisorBackend: MiaiBackend = {
  open: async (seat, bot, eastOnly) => {
    if (miaiHost.state.status !== 'ready' && !(await modelCached())) throw new Error('MIAI 모델 없음');
    return miaiHost.open(seat, bot, eastOnly);
  },
  feed: (sid, events) => miaiHost.feed(sid, events),
  close: (sid) => miaiHost.close(sid),
};

function Prep({ phase, onDownload, onFallback, onCancel }: {
  phase: 'ask' | 'loading' | 'error'; onDownload: () => void; onFallback: () => void; onCancel: () => void;
}) {
  const [st, setSt] = useState<LoadState>(miaiHost.state);
  useEffect(() => miaiHost.subscribe(setSt), []);
  const pct = Math.min(100, (st.loaded / (st.total || 1)) * 100);
  return (
    <div class="dialog-back">
      <div class="dialog prep">
        <div class="d-title"><span class="how">MIAI 준비</span></div>
        {phase === 'ask' && (
          <>
            <p class="note">중급·고수 AI(MIAI) 모델을 처음 한 번 내려받습니다. 약 {MODEL_MB}MB라서 와이파이를 권해요. 받은 뒤에는 이 기기에 저장돼 다시 받지 않습니다.</p>
            <div class="final-btns">
              <button class="secondary" onClick={onCancel}>취소</button>
              <button class="primary" onClick={onDownload}>내려받기</button>
            </div>
          </>
        )}
        {phase === 'loading' && (
          <>
            <p class="note">{st.loaded >= st.total * 0.99 ? 'AI 엔진을 켜는 중…' : '모델을 내려받는 중…'}</p>
            <div class="bar"><div style={{ width: pct + '%' }} /></div>
            <div class="mb">{(st.loaded / 1048576).toFixed(1)} / {(st.total / 1048576).toFixed(0)} MB</div>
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

function Home({ save, history, settings, onSeats, onResume, onStart }: {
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
      <header class="logo">
        <div class="moon" />
        <h1>새벽작</h1>
        <p class="tag">한 판만 더…</p>
      </header>

      {save && (
        <button class="big resume" onClick={onResume}>
          <span class="b-main">▶ 이어하기</span>
          <span class="b-sub">
            {LENGTH_LABEL[save.config.length]} · {save.walls.length}국째 · {save.config.opponents.map((o) => o.icon + (o.hidden?.includes('level') ? '?' : LEVEL_LABEL[o.level])).join('  ')}
          </span>
        </button>
      )}

      <section class="card setup">
        <h2>새 대국</h2>
        <div class="seg">
          {(['hanchan', 'tonpu'] as GameLength[]).map((l) => (
            <button key={l} class={length === l ? 'on' : ''} onClick={() => setLength(l)}>{LENGTH_LABEL[l]}</button>
          ))}
        </div>
        <div class="rule-note">작혼 단위전 규칙 · 적도라 3장 · 25,000점 시작</div>
        <OpponentSetup seats={settings.seats} onChange={onSeats} />
        <button class="big primary" onClick={() => onStart(length)}>대국 시작</button>
      </section>

      <section class="card stats">
        <h2>전적</h2>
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
