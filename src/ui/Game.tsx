import { useEffect, useLayoutEffect, useReducer, useRef, useState } from 'preact/hooks';
import Majiang from '@kobalab/majiang-core';
import { browserStorage, loadHistory, type GameSession } from '../engine/session.ts';
import { ProfileScreen } from './Profile.tsx';
import { TopMistakes } from './TopMistakes.tsx';
import { ISSUE_TEXT, RatingChip, RatingSummary, LastMove, KyokuTable, KyokuRatingLine } from './Rating.tsx';
import type { HistoryEntry } from '../engine/session.ts';
import type { Pending } from '../engine/human.ts';
import { windName, yakuName, pingjuName, handLimitName } from '../engine/rules.ts';
import { Tile, parseMianzi, handTiles, keepOrder, doraState, doraFromIndicator } from './tiles.tsx';
import type { AppSettings } from '../settings.ts';
import { opponentTags } from '../opponents.ts';
import { currentWaits, waitsAfterDiscard, shantenText, type Wait, type WaitInfo } from './waits.ts';
import { playSound, unlockAudio } from './sound.ts';
import { applyOrientation, canLockOrientation, type OrientationMode } from './orientation.ts';
import { RankBadge } from './RankBadge.tsx';
import { STEPS, stepName, loadRank, umaPoint, celestialLv } from '../rank.ts';
import type { Opponent } from '../engine/session.ts';

interface Layout {
  w: number;
  h: number;
  portrait: boolean;
}

function useLayout(): Layout {
  const get = () => ({ w: window.innerWidth, h: window.innerHeight, portrait: window.innerHeight >= window.innerWidth });
  const [l, setL] = useState<Layout>(get);
  useEffect(() => {
    const on = () => setL(get());
    window.addEventListener('resize', on);
    window.addEventListener('orientationchange', on);
    return () => {
      window.removeEventListener('resize', on);
      window.removeEventListener('orientationchange', on);
    };
  }, []);
  return l;
}

function useWakeLock() {
  useEffect(() => {
    let lock: any = null;
    const req = async () => {
      try {
        lock = await (navigator as any).wakeLock?.request('screen');
      } catch {
        /* 지원 안 하면 무시 */
      }
    };
    req();
    const vis = () => document.visibilityState === 'visible' && req();
    document.addEventListener('visibilitychange', vis);
    return () => {
      document.removeEventListener('visibilitychange', vis);
      lock?.release?.();
    };
  }, []);
}

const CALLOUT: Record<string, string> = {
  lizhi: '리치', rong: '론', zimo: '쯔모', peng: '퐁', chi: '치', gang: '깡',
};

const fmt = (n: number) => n.toLocaleString('ko-KR');
const signed = (n: number) => (n > 0 ? '+' : '') + fmt(n);

interface Props {
  session: GameSession;
  settings: AppSettings;
  onSettings: (s: AppSettings) => void;
  onHome: () => void;
  onFinalChoice: (c: 'next' | 'home') => void;
  /** 연습: 마지막으로 직접 버린 패 직전으로 되돌린다 */
  onUndo: () => void;
  /** 결과 창의 결정적 실수에서 그 장면 복기로 */
  onReviewScene: (entry: HistoryEntry, scene: { k: number; i: number }) => void;
}

export function GameScreen({ session, settings, onSettings, onHome, onFinalChoice, onUndo, onReviewScene }: Props) {
  const [, force] = useReducer((x: number) => x + 1, 0);
  useEffect(() => {
    let raf = 0;
    const un = session.subscribe(() => {
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; force(0); });
    });
    return () => { un(); cancelAnimationFrame(raf); };
  }, [session]);
  useEffect(() => {
    // 콜아웃이 사라지도록 한 번 더 그린다
    if (!session.callout) return;
    const t = setTimeout(() => force(0), 1300);
    return () => clearTimeout(t);
  }, [session.callout]);
  useWakeLock();
  const soundOn = useRef(settings.sound);
  soundOn.current = settings.sound;
  useEffect(() => {
    session.onEvent = (msg: any) => {
      if (!soundOn.current) return;
      if (msg.dapai) playSound(msg.dapai.p.includes('*') ? 'riichi' : 'discard');
      else if (msg.fulou || msg.gang) playSound('call');
    };
    return () => { session.onEvent = () => {}; };
  }, [session]);
  const layout = useLayout();
  const [menu, setMenu] = useState(false);
  /** 대국 중에 열어 보는 내 전적·프로필(읽기 전용) */
  const [profile, setProfile] = useState(false);
  /** 손에서 고른 패: 같은 패가 버림패·부로에서 색으로 보인다 */
  const [focus, setFocus] = useState<string | null>(null);
  // 화료: 결과 창 전에 누가 이기고 누가 쏘였는지 먼저 보여 준다
  const huleNow = session.human.pending?.kind === 'hule' ? session.human.pending.hule : null;
  const [huleShown, setHuleShown] = useState<any>(null);
  const [celebrated, setCelebrated] = useState(false);
  const promotedNow = session.human.pending?.kind === 'jieju' && session.rankChange?.promoted && !celebrated;
  useEffect(() => {
    if (promotedNow && settings.sound) playSound('rankup');
  }, [promotedNow]);
  useEffect(() => {
    if (!huleNow) return;
    const t = setTimeout(() => setHuleShown(huleNow), 1700);
    return () => clearTimeout(t);
  }, [huleNow]);

  /** 자동 정렬을 껐을 때 보이는 손패 순서 (국마다 새로) */
  const order = useRef<{ round: string; tiles: string[] } | null>(null);
  /** 내 버림패 줄의 반폭: 가로 화면 버튼을 그 오른쪽에 둔다 */
  const [riverHalf, setRiverHalf] = useState(0);
  /** 대기 현황판을 접어 둠 */
  const [waitsFolded, setWaitsFolded] = useState(false);
  /** 가로·세로 전환 버튼이 실패했을 때 잠깐 보이는 안내 */
  const [rotNote, setRotNote] = useState('');
  useEffect(() => {
    if (!rotNote) return;
    const t = setTimeout(() => setRotNote(''), 3500);
    return () => clearTimeout(t);
  }, [rotNote]);

  const human = session.human;
  const model = human._model;
  const me: number | undefined = human._menfeng;
  if (me == null || !model.shoupai || model.shoupai.length < 4) {
    return <div class="game loading"><div class="spinner">패를 섞는 중…</div></div>;
  }

  const round = `${model.zhuangfeng}-${model.jushu}-${model.changbang}`;
  /** 국 결과창: 이번 국과 지금까지 이 대국의 AI 일치율 (MIAI 가 본 수가 있으면 늘 보인다) */
  const kyokuLine = <KyokuRatingLine k={session.data.evalKyoku?.find((k) => k.key === round)} game={session.data.eval}
    gameName={session.config.length === 'tonpu' ? '이 동풍전' : '이 반장'} />;
  const sorted = handTiles(model.shoupai[me]);
  const handOrder = settings.autoSort || order.current?.round !== round ? sorted.tiles : keepOrder(order.current.tiles, sorted.tiles);
  order.current = { round, tiles: handOrder };

  /** 좌하단 빠른 설정. 켜는 순간 지금 묻는 것에도 바로 적용한다 */
  const quickToggle = (k: 'autoHule' | 'showRating' | 'noCall' | 'hints') => {
    // 추천을 켜면 이 대국은 연습 대국이 된다 (💡 버튼과 같은 안내)
    if (k === 'hints' && !settings.hints && !session.data.practice
      && !confirm('추천을 켤까요?\n추천을 켠 대국은 연습 대국으로 기록돼요(업적·기풍진단 등에서 빠져요).')) return;
    const next = { ...settings, [k]: !settings[k] };
    if (k === 'hints' && next.hints) session.peekHint();
    onSettings(next);
    const p = human.pending;
    if (k === 'autoHule' && next.autoHule && (p?.kind === 'zimo' || p?.kind === 'call') && p.hule) human.respond({ hule: '-' });
    else if (k === 'noCall' && next.noCall && p?.kind === 'call' && !p.hule) human.respond();
  };

  doraState.set = new Set((model.shan?.baopai ?? []).map(doraFromIndicator));
  const names: string[] = session.game.model.player;
  const icons = ['🙂', ...session.config.opponents.map((o) => o.icon)];
  const opps: (Opponent | null)[] = [null, ...session.config.opponents];
  const reveal = settings.revealRandom;
  const pending = human.pending;
  const undoable = settings.undoButton && session.canUndo;
  const tryUndo = () => {
    if (!session.config.ranked && !session.data.practice && !confirm('한 수 무를까요?\n무르기를 쓰면 이 대국은 연습 대국으로 기록돼요(업적·기풍진단 등에서 빠져요).')) return;
    onUndo();
  };

  // ---- 크기 계산 ----
  const { w, h, portrait } = layout;
  /** 누르면 지금과 반대 방향으로 고정한다 (메뉴의 화면 방향 설정도 같이 바뀐다) */
  const rotate = () => {
    const m: OrientationMode = portrait ? 'landscape' : 'portrait';
    onSettings({ ...settings, orientation: m });
    void applyOrientation(m).then((r) => {
      if (r === 'unsupported') setRotNote('이 기기에서는 화면을 돌릴 수 없어요. 기기 화면 회전을 켜고 돌려 주세요.');
      else if (r === 'denied') setRotNote('브라우저가 막았어요. 한 번 더 눌러 주세요.');
    });
  };
  // 패 크기 옵션. 세로 화면은 손패 14장이 폭을 거의 채워서 '크게'는 여백을 줄인 만큼만 커진다.
  const size = settings.tileSize ?? 1;
  const myMeldUnits = (model.shoupai[me]?._fulou ?? []).reduce((a: number, m: string) => a + m.replace(/[^\d]/g, '').length * 0.8 + 0.6, 0);
  const hw = portrait
    ? size === 2 ? Math.min((w - 22) / 14.3, 56) : Math.min((w - 10) / 14.9, 46) * (size === 0 ? 0.84 : 1)
    : size === 2 ? Math.min((w - 34) / (15 + myMeldUnits), h * 0.155, 66)
    : Math.min((w - 24) / 19, h * 0.13, 54) * (size === 0 ? 0.84 : 1);
  const meldW = portrait ? hw * 0.72 : hw * 0.8;
  const opp = [1, 2, 3].map((rel) => model.player_id[(me + rel) % 4]);

  return (
    <div class={'game ' + (portrait ? 'portrait' : 'landscape')} onPointerDown={unlockAudio}
      style={{ '--hand-lift': [10, 34, 62][settings.handLift ?? 1] + 'px', '--river-half': (riverHalf || 120) + 'px' }}>
      {portrait && (
        <div class="top-bar">
          {opp.map((id, i) => (
            <span class="opp-chip" key={id}>
              <em>{['하가', '대면', '상가'][i]}</em> {icons[id]} {names[id]}
              {settings.showOppInfo
                ? <span class="opp-tags">{opponentTags(opps[id]!, reveal).join(' · ')}</span>
                : <LevelTag o={opps[id]!} reveal={reveal} />}
              {session.miaiDown(id) && <b class="miai-down">⚠ MIAI 끊김</b>}
              {model.player_id[0] === id && <b class="oya-badge">오야</b>}
            </span>
          ))}
        </div>
      )}
      {!portrait && (settings.showOppInfo || opp.some((id) => session.miaiDown(id))) && (
        <div class="opp-info-float">
          {opp.map((id, i) => (settings.showOppInfo || session.miaiDown(id)) && (
            <div class="oif-row" key={id}>
              <em>{['하가', '대면', '상가'][i]}</em> {icons[id]}
              {settings.showOppInfo && <span>{opponentTags(opps[id]!, reveal).join(' · ')}</span>}
              {session.miaiDown(id) && <b class="miai-down">⚠ MIAI 끊김</b>}
            </div>
          ))}
        </div>
      )}
      <BoardWrap model={model} me={me} icons={icons} callout={session.callout} focus={focus} markTsumogiri={settings.showTsumogiri} size={size}
        claim={pending?.kind === 'call' && (pending.chi.length + pending.peng.length + pending.gang.length) > 0}
        onRiver={setRiverHalf} />

      <button class="menu-btn" onClick={() => setMenu(true)} aria-label="메뉴">☰</button>
      {canLockOrientation() && (
        <button class="rotate-btn" onClick={rotate} aria-label={portrait ? '가로로 돌리기' : '세로로 돌리기'}
          title={portrait ? '가로로 돌리기' : '세로로 돌리기'}>{portrait ? '⟳ 가로' : '⟳ 세로'}</button>
      )}
      {rotNote && <div class="rot-note">{rotNote}</div>}
      {undoable && !pending?.kind.match(/^(hule|pingju|jieju)$/) && (
        <button class="undo-btn" aria-label="무르기" onClick={tryUndo}>↶ 무르기</button>
      )}

      <Controls
        key={pending ? pending.kind + model.shan?.paishu : 'none'}
        pending={pending}
        human={human}
        hw={hw}
        meldW={meldW}
        portrait={portrait}
        settings={settings}
        model={model}
        me={me}
        hint={session.config.ranked ? null : session.hint}
        hintsAlways={settings.hints && !session.config.ranked}
        miaiIssue={session.miaiIssue}
        canPeek={!!session.advisor && !session.config.ranked}
        practice={!!session.data.practice}
        onPeek={() => session.peekHint()}
        danger={settings.showDanger ? session.danger : null}
        onFocus={setFocus}
        order={handOrder}
        waitsFolded={waitsFolded}
        onFoldWaits={setWaitsFolded}
        rating={settings.showRating ? (
          <>
            <LastMove j={session.lastJudge} />
            <RatingChip e={session.data.eval} issue={session.miaiIssue}
              kyoku={session.data.evalKyoku?.find((k) => k.key === `${model.zhuangfeng}-${model.jushu}-${model.changbang}`)} />
          </>
        ) : null}
        quick={(['autoHule', 'showRating', 'noCall', ...(session.config.ranked ? [] : ['hints'] as const)] as const).map((k) => ({ k, on: !!settings[k], label: QUICK_LABEL[k], toggle: () => quickToggle(k) }))}
      />

      {pending?.kind === 'hule' && huleShown !== pending.hule && (
        <HuleBanner hule={pending.hule} model={model} names={names} icons={icons} me={me} />
      )}
      {pending?.kind === 'hule' && huleShown === pending.hule && (
        <HuleDialog hule={pending.hule} model={model} names={names} me={me} onOk={() => human.respond()} onUndo={undoable ? tryUndo : undefined} extra={kyokuLine} />
      )}
      {pending?.kind === 'pingju' && (
        <PingjuDialog pingju={pending.pingju} model={model} names={names} onOk={() => human.respond()} onUndo={undoable ? tryUndo : undefined} extra={kyokuLine} />
      )}
      {pending?.kind === 'jieju' && (
        <FinalDialog paipu={pending.paipu} names={names} icons={icons} opps={opps} rankChange={session.rankChange} achv={session.newAchievements}
          entry={session.entry}
          onScene={(sc) => { if (!session.entry) return; onReviewScene(session.entry, sc); onFinalChoice('home'); human.respond(); }}
          onNext={() => { onFinalChoice('next'); human.respond(); }}
          onHome={() => { onFinalChoice('home'); human.respond(); }} />
      )}

      {promotedNow && (
        <div class="rankup-back" onClick={() => setCelebrated(true)}>
          <div class="rankup">
            <div class="ru-rays" />
            <div class="ru-title">승단!</div>
            <RankBadge i={session.rankChange.after.i} size="lg" />
            <div class="ru-from">{stepName(session.rankChange.before.i)} → {stepName(session.rankChange.after.i)}</div>
            <div class="ru-tap">눌러서 닫기</div>
          </div>
        </div>
      )}

      {menu && (
        <Menu settings={settings} onSettings={onSettings} onClose={() => setMenu(false)} opps={opps} names={names} icons={icons} ranked={!!session.config.ranked}
          onHome={() => { setMenu(false); onHome(); }}
          onProfile={() => { setMenu(false); setProfile(true); }} />
      )}
      {profile && (
        <ProfileScreen inGame history={loadHistory(browserStorage)} rank={loadRank((k) => localStorage.getItem(k))}
          onBack={() => setProfile(false)} />
      )}
    </div>
  );
}

// ------------------------------------------------------------------ 탁자

/** 남은 공간을 재서 그 크기에 맞게 탁자를 그린다 */
export function BoardWrap(props: { model: any; me: number; icons: string[]; callout: GameSession['callout']; focus: string | null; markTsumogiri: boolean; claim?: boolean; size?: number; onRiver?: (half: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ W: number; H: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    const measure = () => setSize({ W: el.clientWidth, H: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div class="board-wrap" ref={ref}>
      {size && size.W > 50 && size.H > 50 && <Board W={size.W - 4} H={size.H - 4} {...props} />}
    </div>
  );
}

function Board({ W, H, model, me, icons, callout, focus, markTsumogiri, claim, size = 1, onRiver }: {
  W: number; H: number; model: any; me: number; icons: string[]; callout: GameSession['callout']; focus: string | null; markTsumogiri: boolean;
  /** 가운데 상자 반폭(= 내 버림패 줄 반폭)을 알린다 */
  onRiver?: (half: number) => void;
  /** 치·퐁·깡으로 받을 수 있는 버림패(방금 버린 패)에 테두리 */
  claim?: boolean;
  /** 패 크기 옵션 (0 작게, 1 보통, 2 크게) */
  size?: number;
}) {
  // 가운데 상자 c, 버림패 한 장 폭 tw. 짧은 쪽 방향으로 상자 + 버림패 3줄이 들어가야 한다.
  const short = Math.min(W, H);
  const portrait = H >= W;
  // 상대 손패(뒷면) 줄 두께. 작공방 세로 화면처럼 좌우 상대 손패는 화면 가장자리에 세로로 둔다.
  const handT = Math.max(18, Math.min(32, short * 0.07));
  // 가운데 상자(버림패 6장 폭) + 버림패 3줄 + 손패 줄이 반쪽 폭에 들어가야 한다
  const fit = (half: number) => (half - 14) / 7.1;
  const tw = Math.min(size === 2 ? 52 : 43, fit(short / 2 - (portrait ? handT : 0)), fit(Math.max(W, H) / 2 - handT)) * (size === 0 ? 0.88 : 1);
  const c = tw * 6;
  const g = c * 0.04;
  useLayoutEffect(() => { onRiver?.(Math.round(c / 2)); }, [c]);
  const strip = c * 0.17;
  const L = Math.max(W, H);
  const showCallout = callout && Date.now() - callout.at < 1300 ? callout : null;
  const off = c / 2 + g + tw * 2.2;
  const calloutPos = [
    { left: W / 2, top: H / 2 + off }, { left: W / 2 + off, top: H / 2 },
    { left: W / 2, top: H / 2 - off }, { left: W / 2 - off, top: H / 2 },
  ];

  return (
    <div class="board" style={{ width: W + 'px', height: H + 'px' }}>
      <div class="center" style={{ width: c + 'px', height: c + 'px' }}>
        <div class="round" style={{ fontSize: c * 0.12 + 'px' }}>
          {windName(model.zhuangfeng)} {model.jushu + 1}국
        </div>
        <div class="sticks" style={{ fontSize: c * 0.07 + 'px' }}>
          {model.changbang}본장 · 공탁 {model.lizhibang} · 남은 {model.shan?.paishu ?? 0}
        </div>
        <div class="dora">
          <span class="dora-label" style={{ fontSize: c * 0.065 + 'px' }}>도라</span>
          {(model.shan?.baopai ?? []).map((p: string, i: number) => <Tile key={i} p={p} w={c * 0.085} />)}
        </div>
      </div>

      {[0, 1, 2, 3].map((l) => {
        const rel = (l - me + 4) % 4;
        const rot = [0, -90, 180, 90][rel];
        const id = model.player_id[l];
        const he: string[] = model.he[l]?._pai ?? [];
        const shown = he.filter((p) => !/[+=-]$/.test(p));
        const rows: string[][] = [shown.slice(0, 6), shown.slice(6, 12), shown.slice(12)];
        const sp = model.shoupai[l];
        const isTurn = model.lunban === l;
        // 이 자리의 버림패가 뻗는 방향(화면 기준)의 남은 길이 → 부로 영역 폭
        const room = (rel % 2 === 1 ? H : W) / 2 - c / 2 - g - 4;
        return (
          <div class="seat-layer" key={l}
            style={{ width: L + 'px', height: L + 'px', left: (W - L) / 2 + 'px', top: (H - L) / 2 + 'px', transform: `rotate(${rot}deg)` }}>
            <div class="river" style={{ left: L / 2 - c / 2 + 'px', top: L / 2 + c / 2 + g + 'px' }}>
              {rows.map((row, ri) => (
                <div class="river-row" key={ri}>
                  {row.map((p, i) => (
                    <Tile key={i} p={p} w={tw} side={p.includes('*')}
                      class={(markTsumogiri && p.includes('_') ? 'tsumogiri' : '') + (ri * 6 + i === shown.length - 1 ? ' fresh' + (claim && l === model.lunban ? ' claim' : '') : '') + (focus && sameTile(p, focus) ? ' match' : '')} />
                  ))}
                </div>
              ))}
            </div>
            <div class={'seat-strip' + (isTurn ? ' turn' : '') + (l === 0 ? ' dealer' : '')}
              style={{ left: L / 2 - c / 2 + 'px', top: L / 2 + c / 2 - strip + 'px', width: c + 'px', height: strip + 'px', fontSize: strip * 0.52 + 'px' }}>
              {sp?.lizhi && <span class="stick-lizhi" />}
              {l === 0 && <span class="oya-badge">오야</span>}
              <span class="wind">{windName(l)}</span>
              <span class="who">{icons[id]}</span>
              <span class="score">{fmt(model.defen[id] ?? 0)}</span>
            </div>
            {rel !== 0 && sp && <OppHand sp={sp} rel={rel} W={W} H={H} L={L} c={c} g={g} tw={tw} handT={handT} corner={!portrait && rel === 2} focus={focus} />}
          </div>
        );
      })}

      {showCallout && (
        <div class="callout" key={showCallout.at}
          style={{ left: calloutPos[(showCallout.l - me + 4) % 4].left + 'px', top: calloutPos[(showCallout.l - me + 4) % 4].top + 'px', fontSize: c * 0.3 + 'px' }}>
          {CALLOUT[showCallout.name] ?? showCallout.name}!
        </div>
      )}
    </div>
  );
}

/**
 * 상대 손패(뒷면)와 부로를 탁자 가장자리에 한 줄로 놓는다(작공방 세로 화면 배치).
 * 가로 화면의 대면만은 위쪽 모서리(버림패 왼쪽)에 놓아 버림패 자리를 줄이지 않는다.
 */
function OppHand({ sp, rel, W, H, L, c, g, tw, handT, corner, focus }: {
  sp: any; rel: number; W: number; H: number; L: number; c: number; g: number; tw: number; handT: number; corner: boolean; focus: string | null;
}) {
  const melds: string[] = sp._fulou;
  const zimo = sp._zimo && sp._zimo.length <= 2;
  let n = sp._bingpai._ || 0;
  for (const su of ['m', 'p', 's', 'z']) for (let k = 1; k < sp._bingpai[su].length; k++) n += sp._bingpai[su][k];
  const closed = Math.max(0, n - (zimo ? 1 : 0));
  // 너비 단위: 패 1장 = 1, 부로는 옆으로 누운 패 몫을 더한다
  const backUnits = closed + (zimo ? 1.3 : 0) + 0.3;
  const meldUnits = melds.reduce((a, m) => a + m.replace(/[^\d]/g, '').length + 0.6, 0);
  const units = backUnits + meldUnits;
  // 버림패 3줄 바로 바깥(화면이 넓으면 가장자리까지 가지 않는다)
  const riverOut = c / 2 + g + 3 * tw * 1.34 + 10;
  const half = (rel % 2 === 1 ? W : H) / 2;
  const along = rel % 2 === 1 ? H : W;
  const span = corner ? W / 2 - c / 2 - g - 10 : along - 2 * (handT + 10);
  const w = Math.min(handT / 1.34, tw * (corner ? 0.85 : 0.95), span / units);
  // 부로(치·퐁·깡)는 뒷면 패보다 크게: 자리가 남으면 버림패의 약 80%까지 키운다 (PC 처럼 화면이 넓을 때)
  const mw = !melds.length ? w : Math.max(w, Math.min(
    tw * 0.8,
    (half - riverOut - 6) / 1.34,
    (span - backUnits * w) / meldUnits,
  ));
  const rowH = Math.max(w, mw) * 1.34;
  const edge = Math.min(half, riverOut + Math.max(handT, rowH) + 12);
  const top = L / 2 + edge - rowH - 2;
  const left = corner ? L / 2 + c / 2 + g + 6 : L / 2 - (backUnits * w + meldUnits * mw) / 2;
  return (
    <div class="opp-hand" style={{ left: left + 'px', top: top + 'px' }}>
      {Array.from({ length: closed }, (_, i) => <Tile key={'b' + i} p="_" w={w} back />)}
      {zimo && <Tile key="z" p="_" w={w} back class="drawn-gap" />}
      {melds.map((m, i) => <span class="opp-meld" key={i}><Meld m={m} w={mw} focus={focus} /></span>)}
    </div>
  );
}

/** 위험패 표시: 누군가에게 방총할 확률 */
function DangerTag({ d }: { d?: number }) {
  if (d == null) return null;
  const pct = d * 100;
  const cls = pct < 2 ? 'safe' : pct < 8 ? 'warn' : 'risk';
  return <span class={'dg ' + cls}>{pct < 1 ? '안전' : pct.toFixed(pct < 10 ? 1 : 0) + '%'}</span>;
}

/** 빨간 5 와 보통 5 는 같은 패로 본다 */
const sameTile = (p: string, q: string) => p[0] === q[0] && (p[1] === '0' ? '5' : p[1]) === (q[1] === '0' ? '5' : q[1]);

function Meld({ m, w, focus }: { m: string; w: number; focus?: string | null }) {
  return (
    <div class="meld">
      {parseMianzi(m).map((t, i) => (
        <Tile key={i} p={t.p} w={w} side={t.side} back={t.back}
          class={(t.side ? 'called ' : '') + (focus && !t.back && t.p && sameTile(t.p, focus) ? 'match' : '')} />
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ 손패와 버튼

function Controls({ pending, human, hw, meldW, portrait, settings, model, me, hint: hintRaw, miaiIssue, hintsAlways, canPeek, practice, onPeek, onFocus, danger, order, quick, rating, waitsFolded, onFoldWaits }: {
  pending: Pending | null; human: any; hw: number; meldW: number; portrait: boolean;
  settings: AppSettings; model: any; me: number;
  /** 계산해 둔 추천(랭크전이면 null). 늘 보기거나 💡 버튼을 눌렀을 때만 보여 준다 */
  hint: GameSession['hint'];
  /** MIAI 가 추천을 못 내는 이유 */
  miaiIssue: GameSession['miaiIssue'];
  hintsAlways: boolean;
  /** 💡 버튼을 보여 줄까(추천 AI 가 있고 랭크전이 아님) */
  canPeek: boolean;
  /** 이미 연습 대국이면 확인 없이 보여 준다 */
  practice: boolean;
  onPeek: () => void;
  onFocus: (p: string | null) => void;
  danger: Map<string, number> | null;
  /** 보이는 손패 순서 (자동 정렬을 끄면 정렬되지 않은 순서) */
  order: string[];
  /** 좌하단 빠른 설정 버튼 */
  quick: { k: string; on: boolean; label: string; toggle: () => void }[];
  /** 대국 중 AI 일치율·악수율 (옵션) */
  rating: preact.JSX.Element | null;
  /** 대기 현황판을 눌러 접었는지 (국이 바뀌어도 유지) */
  waitsFolded: boolean;
  onFoldWaits: (folded: boolean) => void;
}) {
  useEffect(() => () => onFocus(null), []);
  /** 이번 턴만 추천 보기 (Controls 는 턴마다 새로 만들어져서 저절로 꺼진다) */
  const [peek, setPeek] = useState(false);
  const hint = hintsAlways || peek ? hintRaw : null;
  const [selected, setSelected] = useState<string | null>(null);
  const [riichi, setRiichi] = useState(false);
  const [choose, setChoose] = useState<{ kind: 'chi' | 'peng' | 'gang'; options: string[] } | null>(null);
  /** 손가락으로 누르고 있는 패: 돋보기와 대기 표시에 쓴다 */
  const [press, setPress] = useState<{ key: string; x: number; y: number } | null>(null);

  const sp = model.shoupai[me];
  const { zimo } = handTiles(sp);
  const tiles = order;
  const canDiscard = pending && (pending.kind === 'zimo' || pending.kind === 'discard');
  const allowed: string[] = !canDiscard ? [] : riichi && pending!.kind === 'zimo' ? pending!.lizhi : pending!.dapai;
  const slots = [...tiles.map((p, i) => ({ key: 'h' + i, reply: p })), ...(zimo ? [{ key: 'z', reply: zimo + '_' }] : [])];
  const replyOf = (key: string | null) => slots.find((s) => s.key === key)?.reply ?? null;

  const discardNow = (reply: string) => {
    human.respond({ dapai: reply + (riichi ? '*' : '') });
    setSelected(null);
    setRiichi(false);
    setPress(null);
  };
  const select = (key: string) => {
    setSelected(key);
    const r = replyOf(key);
    if (r) onFocus(r.slice(0, 2));
  };
  const discard = (reply: string, key: string) => {
    if (suppressClick.current) return;
    if (!allowed.includes(reply)) return;
    if (settings.oneTap || selected === key) discardNow(reply);
    else select(key);
  };

  // ---- 손가락 조작 ----
  // 누르면 돋보기, 옆으로 밀면 고른 패가 따라 움직이고, 위로 끌어 올렸다 놓으면 버린다
  const drag = useRef<{ key: string; el: HTMLElement; x: number; y: number; id: number; mode: 'none' | 'slide' | 'discard'; cx: number } | null>(null);
  const suppressClick = useRef(false);
  const dropHeight = Math.max(36, hw * 0.9);
  const showPress = (el: HTMLElement, key: string) => {
    const r = el.getBoundingClientRect();
    setPress({ key, x: r.left + r.width / 2, y: r.top });
  };
  const onDown = (e: PointerEvent) => {
    const slot = (e.target as Element).closest('.hand-slot') as HTMLElement | null;
    if (!slot) return;
    if (e.pointerType !== 'mouse' && e.clientY > window.innerHeight - 14) return;
    const key = slot.dataset.k!;
    onFocus(slot.dataset.r!.slice(0, 2));
    if (e.pointerType !== 'mouse') showPress(slot, key);
    drag.current = { key, el: slot, x: e.clientX, y: e.clientY, id: e.pointerId, mode: 'none', cx: 0 };
  };
  const capture = (e: PointerEvent) => {
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      /* 이미 손을 뗀 포인터면 무시 */
    }
  };
  const onMove = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (d.mode === 'discard') {
      d.el.style.transform = `translate(${e.clientX - d.cx}px, ${Math.min(dy, 12)}px)`;
      d.el.classList.toggle('will-drop', -dy > dropHeight && allowed.includes(d.el.dataset.r!));
      return;
    }
    if (canDiscard && -dy > Math.max(26, hw * 0.6) && -dy > Math.abs(e.clientX - d.x) * 0.6) {
      // 위로 끌기 시작: 지금 고른 패를 들어 올린다
      d.mode = 'discard';
      const r = d.el.getBoundingClientRect();
      d.cx = r.left + r.width / 2;
      d.el.classList.add('dragging');
      setPress(null);
      capture(e);
      d.el.style.transform = `translate(${e.clientX - d.cx}px, ${Math.min(dy, 12)}px)`;
      return;
    }
    if (Math.abs(dx) > 6) {
      // 옆으로 밀기: 손가락 아래 패로 고른 패를 옮긴다
      if (d.mode !== 'slide') {
        d.mode = 'slide';
        capture(e);
      }
      const under = document.elementFromPoint(e.clientX, d.y)?.closest('.hand-slot') as HTMLElement | null;
      if (under && under.dataset.k !== d.key) {
        d.key = under.dataset.k!;
        d.el = under;
        select(d.key);
        if (e.pointerType !== 'mouse') showPress(under, d.key);
      }
    }
  };
  const onUp = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    setPress(null);
    if (d.mode === 'none') return;
    suppressClick.current = true;
    setTimeout(() => { suppressClick.current = false; }, 0);
    if (d.mode === 'slide') {
      select(d.key);
      return;
    }
    const dy = e.clientY - d.y;
    d.el.style.transform = '';
    d.el.classList.remove('dragging', 'will-drop');
    const r = d.el.dataset.r!;
    if (-dy > dropHeight && allowed.includes(r)) discardNow(r);
  };
  const onCancel = () => {
    const d = drag.current;
    drag.current = null;
    setPress(null);
    if (d) {
      d.el.style.transform = '';
      d.el.classList.remove('dragging', 'will-drop');
    }
  };

  // ---- 키보드: ← → 로 고르고 Enter 로 버린다 ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.('input, textarea, .dialog')) return;
      if (document.querySelector('.ingame-profile, .dialog.menu')) return;
      const pool = canDiscard ? slots.filter((s) => allowed.includes(s.reply)) : slots;
      if (!pool.length) return;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        const i = pool.findIndex((s) => s.key === selected);
        const next = i < 0 ? (e.key === 'ArrowLeft' ? pool.length - 1 : 0)
          : (i + (e.key === 'ArrowLeft' ? -1 : 1) + pool.length) % pool.length;
        select(pool[next].key);
      } else if (e.key === 'Enter' && canDiscard && selected) {
        const r = replyOf(selected);
        if (r && allowed.includes(r)) {
          e.preventDefault();
          discardNow(r);
        }
      } else if (e.key === 'Escape') {
        setSelected(null);
        onFocus(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ---- 추천 ----
  const hr = hint?.top[0]?.reply;
  const hintTile = canDiscard && hr?.dapai ? hr.dapai.replace('*', '') : null;
  let hintBtn: string | null = null;
  if (hint && pending?.kind === 'zimo') {
    if (hr?.hule) hintBtn = '쯔모';
    else if (hr?.gang) hintBtn = '깡';
    else if (hr?.daopai) hintBtn = '구종구패';
    else if (hr?.dapai?.includes('*') && !riichi) hintBtn = '리치';
  } else if (hint && pending?.kind === 'call') {
    if (hr?.hule) hintBtn = '론';
    else if (hr?.fulou) hintBtn = pending.chi.includes(hr.fulou) ? '치' : pending.peng.includes(hr.fulou) ? '퐁' : '깡';
    else hintBtn = '패스';
  }
  const keyOfDapai = (d: string) => (d.endsWith('_') ? 'z' : 'h' + tiles.indexOf(d));
  const hintKey = !hintTile ? null : keyOfDapai(hintTile);
  /** 손패 칸 → 추천 순위(2·3순위만. 1순위는 💡) */
  const rankOf = new Map<string, number>();
  if (canDiscard) {
    hint?.top.forEach((c, i) => {
      const d = c.reply?.dapai?.replace('*', '');
      if (!d || i === 0) return;
      const k = keyOfDapai(d);
      if (k !== hintKey && !rankOf.has(k)) rankOf.set(k, i + 1);
    });
  }
  const canDecide = pending?.kind === 'zimo' || pending?.kind === 'discard' || pending?.kind === 'call';
  const peekable = canPeek && !hintsAlways && !riichi && !sp.lizhi && !choose && canDecide;
  const askPeek = () => {
    if (peek) return;
    if (!practice && !confirm('이번 턴 추천을 볼까요?\n추천을 본 대국은 연습 대국으로 기록돼요(업적·기풍진단 등에서 빠져요).')) return;
    onPeek();
    setPeek(true);
  };
  const peekBtn = <button class={'act peek' + (peek ? ' on' : '')} onClick={askPeek}>{peek && !hintRaw && !miaiIssue ? '💡 계산 중…' : '💡 추천'}</button>;
  /** 추천 수 한 줄 표시 */
  const moveLabel = (r: Record<string, string> | undefined) => {
    if (!r || !Object.keys(r).length) return <span class="rm-txt">패스</span>;
    if (r.hule) return <span class="rm-txt win">{pending?.kind === 'zimo' ? '쯔모' : '론'}</span>;
    if (r.daopai) return <span class="rm-txt">구종구패</span>;
    if (r.dapai) return <>{r.dapai.includes('*') && <span class="rm-txt riichi">리치</span>}<Tile p={r.dapai.slice(0, 2)} w={Math.max(18, hw * 0.55)} /></>;
    const m = r.fulou ?? r.gang;
    if (m) {
      const kind = r.gang ? '깡' : pending?.kind === 'call' && pending.chi.includes(m) ? '치' : pending?.kind === 'call' && pending.peng.includes(m) ? '퐁' : '깡';
      return <><span class="rm-txt call">{kind}</span><Meld m={m} w={Math.max(14, hw * 0.42)} /></>;
    }
    return <span class="rm-txt">?</span>;
  };

  // ---- 대기패·샹텐 ----
  const lookKey = press?.key ?? selected;
  const lookReply = replyOf(lookKey);
  const wOpts = { score: settings.showScore, rule: human._rule, alreadyFuriten: human._neng_rong === false };
  let info: WaitInfo | null = null;
  let waitsTitle = '';
  if (sp.lizhi) {
    info = currentWaits(model, me, { ...wOpts, lizhi: true });
    waitsTitle = '리치 대기';
  } else if (canDiscard && lookReply && allowed.includes(lookReply)) {
    info = waitsAfterDiscard(model, me, lookReply, { ...wOpts, lizhi: riichi });
    waitsTitle = riichi ? '리치하면 대기' : '버리면 텐파이';
  } else if (settings.showWaits && (!canDiscard || (sp._zimo && sp._zimo.length <= 2))) {
    // 상대 차례·울기 묻는 중, 또는 내 차례에 아직 패를 고르지 않았을 때: 지금(쯔모 전) 대기
    info = currentWaits(model, me, { ...wOpts, score: true });
    waitsTitle = sp._fulou.length ? '대기 중' : '다마 대기 중';
  }
  if (info && !info.waits.length) info = null;
  // 역 상태: 모든 대기패가 론 불가면 쯔모만, 쯔모도 안 되면 역 없음
  let yakuTag = '';
  if (info && !sp.lizhi && !riichi && info.waits.some((w) => 'ron' in w)) {
    if (info.waits.every((w) => w.ron == null && w.tsumo == null)) yakuTag = '역 없음';
    else if (info.waits.every((w) => w.ron == null)) yakuTag = '쯔모만';
    else if (info.waits.some((w) => w.ron == null)) yakuTag = '일부 역 없음';
  }
  const waits: Wait[] | null = info?.waits ?? null;

  const buttons: { label: string; cls: string; act: () => void }[] = [];
  if (pending?.kind === 'zimo' && !riichi) {
    if (pending.hule) buttons.push({ label: '쯔모', cls: 'win', act: () => human.respond({ hule: '-' }) });
    if (pending.lizhi.length) buttons.push({ label: '리치', cls: 'riichi', act: () => { setRiichi(true); setSelected(null); } });
    if (pending.gang.length) {
      buttons.push({
        label: '깡', cls: 'call',
        act: () => pending.gang.length === 1 ? human.respond({ gang: pending.gang[0] }) : setChoose({ kind: 'gang', options: pending.gang }),
      });
    }
    if (pending.pingju) buttons.push({ label: '구종구패', cls: 'call', act: () => human.respond({ daopai: '-' }) });
  }
  if (pending?.kind === 'zimo' && riichi) {
    buttons.push({ label: '리치 취소', cls: 'skip', act: () => { setRiichi(false); setSelected(null); } });
  }
  if (pending?.kind === 'call') {
    if (pending.hule) buttons.push({ label: '론', cls: 'win', act: () => human.respond({ hule: '-' }) });
    const opt = (kind: 'chi' | 'peng' | 'gang', label: string, list: string[]) => {
      if (!list.length) return;
      buttons.push({
        label, cls: 'call',
        act: () => list.length === 1 ? human.respond({ fulou: list[0] }) : setChoose({ kind, options: list }),
      });
    };
    opt('chi', '치', pending.chi);
    opt('peng', '퐁', pending.peng);
    opt('gang', '깡', pending.gang);
    buttons.push({ label: '패스', cls: 'skip', act: () => human.respond() });
  }

  // 치·퐁·깡하면 손에서 나가는 패
  const callParts = new Set<string>();
  if (pending?.kind === 'call') {
    for (const m of [...pending.chi, ...pending.peng, ...pending.gang]) {
      for (const [, d, dir] of m.matchAll(/(\d)([+=-]?)/g)) if (!dir) callParts.add(m[0] + (d === '0' ? '5' : d));
    }
  }
  const callable = (p: string) => callParts.has(p[0] + (p[1] === '0' ? '5' : p[1]));

  // 추천을 보는 중이면 버튼마다 MIAI 확률을 붙인다 (예: 퐁 70% · 패스 30%)
  const btnPct = (label: string): number | null => {
    const all = hint?.all;
    if (!all) return null;
    const pc = pending?.kind === 'call' ? pending : null;
    const hit = (r: Record<string, string> | undefined) => {
      const empty = !r || !Object.keys(r).length;
      switch (label) {
        case '론': case '쯔모': return !!r?.hule;
        case '리치': return !!r?.dapai?.includes('*');
        case '치': return !!r?.fulou && !!pc?.chi.includes(r.fulou);
        case '퐁': return !!r?.fulou && !!pc?.peng.includes(r.fulou);
        case '깡': return !!r?.gang || (!!r?.fulou && !!pc?.gang.includes(r.fulou));
        case '구종구패': return !!r?.daopai;
        case '패스': return empty;
      }
      return false;
    };
    if (!['론', '쯔모', '리치', '치', '퐁', '깡', '구종구패', '패스'].includes(label)) return null;
    return Math.round(all.filter((c) => hit(c.reply)).reduce((a, c) => a + c.prob, 0) * 100);
  };

  const myMelds: string[] = sp._fulou;
  const hintText = riichi ? '리치할 때 버릴 패를 고르세요'
    : canDiscard && !settings.oneTap && selected ? '한 번 더 누르면 버립니다' : '';
  const pressTile = press ? replyOf(press.key) : null;
  const loupeW = hw * 2.1;

  return (
    <div class="controls">
      {(
        <div class="side-info">
          {peekable && !portrait && peekBtn}
          {rating}
          <div class="quick-bar">
            {quick.map((q) => (
              <button key={q.k} class={'quick' + (q.on ? ' on' : '')} aria-pressed={q.on} onClick={q.toggle}>
                <i>{q.on ? '✓' : ''}</i>{q.label}
              </button>
            ))}
          </div>
          {!hint && miaiIssue && canDecide && (hintsAlways || peek) && (
            <div class="rec-panel"><div class="rec-note">💡 {ISSUE_TEXT[miaiIssue]}</div></div>
          )}
          {hint && (
            <div class="rec-panel">
              <div class="wp-title">💡 추천 · MIAI</div>
              {hint.top.map((c, i) => (
                <div class={'rec-row' + (i === 0 ? ' first' : '')} key={i}>
                  <b class="rk-num">{i + 1}</b>
                  <span class="rm">{moveLabel(c.reply)}</span>
                  <em>{Math.round(c.prob * 100)}%</em>
                </div>
              ))}
            </div>
          )}
          {settings.showShanten && <div class="shanten-chip">{shantenText(model, me)}</div>}
          {waits && waitsFolded && (
            <button class="waits-chip" onClick={() => onFoldWaits(false)}>
              {waitsTitle} · 남은 {waits.reduce((a, w) => a + w.left, 0)}장 <i>▸</i>
            </button>
          )}
          {waits && !waitsFolded && (
            <div class="waits-panel" role="button" title="누르면 접혀요" onClick={() => onFoldWaits(true)}>
              <div class="wp-title">{waitsTitle}{info?.furiten && <span class="furiten">후리텐</span>}{yakuTag && <span class="furiten noyaku">{yakuTag}</span>}</div>
              <div class="wp-tiles">
                {waits.map((w) => (
                  <span class={'wp-wait' + (w.left === 0 ? ' none' : '')} key={w.tile}>
                    <Tile p={w.tile} w={Math.max(18, hw * 0.55)} />
                    <span class="wp-num">
                      <b>{w.left}장</b>
                      {settings.showScore && (
                        <em>{w.ron == null && w.tsumo == null ? '역 없음'
                          : `${w.ron != null && !info?.furiten ? '론 ' + w.ron.toLocaleString() : ''}${w.ron != null && !info?.furiten && w.tsumo != null ? ' · ' : ''}${w.tsumo != null ? '쯔모 ' + w.tsumo.toLocaleString() : ''}`}</em>
                      )}
                      {settings.showScore && w.yaku && <small class="wp-yaku">{w.yaku}</small>}
                    </span>
                  </span>
                ))}
              </div>
              <div class="wp-sum">남은 {waits.reduce((a, w) => a + w.left, 0)}장 <small>· 누르면 접혀요</small></div>
            </div>
          )}
        </div>
      )}
      {press && pressTile && (
        <div class="loupe" style={{ left: press.x - loupeW / 2 + 'px', top: press.y - loupeW * 1.34 - 18 + 'px' }}>
          <Tile p={pressTile.slice(0, 2)} w={loupeW} />
        </div>
      )}
      <div class={'action-row' + (peekable && portrait ? ' has-peek' : '')}>
        {hintText && <div class={'hint' + (peekable ? ' shift' : '')}>{hintText}</div>}
        {peekable && portrait && peekBtn}
        {choose ? (
          <div class="choose">
            {choose.options.map((m) => (
              <button class="choice" key={m}
                onClick={() => { setChoose(null); human.respond(choose.kind === 'gang' && pending?.kind === 'zimo' ? { gang: m } : { fulou: m }); }}>
                <Meld m={m} w={hw * 0.6} />
              </button>
            ))}
            <button class="act skip" onClick={() => setChoose(null)}>취소</button>
          </div>
        ) : (
          buttons.length > 0 && (
            <div class="act-group">
              {buttons.map((b) => (
                <button key={b.label} class={'act ' + b.cls + (hintBtn === b.label ? ' recommend' : '')} onClick={b.act}>
                  {b.label}{btnPct(b.label) != null && <small class="act-pct">{btnPct(b.label)}%</small>}
                </button>
              ))}
            </div>
          )
        )}
      </div>
      {portrait && myMelds.length > 0 && (
        <div class="my-melds">
          {myMelds.map((m, i) => <Meld key={i} m={m} w={meldW} />)}
        </div>
      )}
      <div class="hand-row">
        <div class="hand" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onCancel}>
          {tiles.map((p, i) => {
            const key = 'h' + i;
            const ok = allowed.includes(p);
            return (
              <span class="hand-slot" key={key} data-k={key} data-r={p}>
                {danger && canDiscard && <DangerTag d={danger.get(p)} />}
                {rankOf.has(key) && <span class="rk-tag">{rankOf.get(key)}</span>}
                <Tile p={p} w={hw}
                  class={(selected === key ? 'selected ' : '') + (canDiscard && !ok ? 'blocked' : '') + (hintKey === key ? ' recommend' : '') + (callable(p) ? ' callable' : '')}
                  onClick={() => discard(p, key)} />
              </span>
            );
          })}
          {zimo && (
            <div class="zimo-gap" style={{ width: hw * 0.35 + 'px' }} />
          )}
          {zimo && (
            <span class="hand-slot" data-k="z" data-r={zimo + '_'}>
              {danger && canDiscard && <DangerTag d={danger.get(zimo)} />}
              {rankOf.has('z') && <span class="rk-tag">{rankOf.get('z')}</span>}
              <Tile p={zimo} w={hw}
                class={(selected === 'z' ? 'selected ' : '') + (canDiscard && !allowed.includes(zimo + '_') ? 'blocked' : '') + ' drawn' + (hintKey === 'z' ? ' recommend' : '')}
                onClick={() => discard(zimo + '_', 'z')} />
            </span>
          )}
        </div>
        {!portrait && myMelds.length > 0 && (
          <div class="my-melds inline">
            {myMelds.map((m, i) => <Meld key={i} m={m} w={meldW} />)}
          </div>
        )}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ 결과 창

/** 화료 직후: 이긴 사람과 쏘인 사람 */
function HuleBanner({ hule, model, names, icons, me }: { hule: any; model: any; names: string[]; icons: string[]; me: number }) {
  const winId = model.player_id[hule.l];
  const tsumo = hule.baojia == null;
  const loseId = tsumo ? null : model.player_id[hule.baojia];
  return (
    <div class="hule-banner-back">
      <div class={'hule-banner' + (hule.l === me ? ' mine' : hule.baojia === me ? ' hit' : '')}>
        <div class="hb-call">{tsumo ? '쯔모!' : '론!'}</div>
        <div class="hb-who">
          <span class="hb-win">{icons[winId]} {names[winId]}</span>
          {tsumo ? (
            <span class="hb-tsumo">모두에게서 받음</span>
          ) : (
            <>
              <span class="hb-arrow">◀ 방총</span>
              <span class="hb-lose">{icons[loseId!]} {names[loseId!]}</span>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function seatName(model: any, names: string[], l: number) {
  return names[model.player_id[l]];
}

function FenpeiList({ fenpei, model, names }: { fenpei: number[]; model: any; names: string[] }) {
  return (
    <div class="fenpei">
      {[0, 1, 2, 3].map((l) => (
        <div class="fp-row" key={l}>
          <span>{windName(l)} · {seatName(model, names, l)}</span>
          <span class={fenpei[l] > 0 ? 'plus' : fenpei[l] < 0 ? 'minus' : ''}>{fenpei[l] ? signed(fenpei[l]) : '±0'}</span>
        </div>
      ))}
    </div>
  );
}

export function ShoupaiView({ str, w }: { str: string; w: number }) {
  const sp = Majiang.Shoupai.fromString(str);
  const { tiles, zimo } = handTiles(sp);
  return (
    <div class="shoupai-view">
      {tiles.map((p, i) => <Tile key={i} p={p} w={w} />)}
      {zimo && <div style={{ width: w * 0.3 + 'px' }} />}
      {zimo && <Tile p={zimo} w={w} class="win-tile" />}
      {sp._fulou.map((m: string, i: number) => <Meld key={'f' + i} m={m} w={w} />)}
    </div>
  );
}

function HuleDialog({ hule, model, names, me, onOk, onUndo, extra }: { hule: any; model: any; names: string[]; me: number; onOk: () => void; onUndo?: () => void; extra?: preact.JSX.Element | null }) {
  const tsumo = hule.baojia == null;
  const tw = Math.min(30, (window.innerWidth * 0.86) / 16);
  const limit = handLimitName(hule.fanshu, hule.fu, hule.damanguan);
  const mine = hule.l === me;
  return (
    <div class="dialog-back">
      <div class={'dialog hule' + (mine ? ' mine' : '')}>
        <div class="d-title">
          <span class="who">{seatName(model, names, hule.l)}</span>
          <span class="how">{tsumo ? '쯔모' : '론'}</span>
          {!tsumo && <span class="from">← {seatName(model, names, hule.baojia)}</span>}
        </div>
        <ShoupaiView str={hule.shoupai} w={tw} />
        <div class="dora-line">
          <span>도라</span>
          {(model.shan?.baopai ?? []).map((p: string, i: number) => <Tile key={i} p={p} w={tw * 0.8} />)}
          {hule.fubaopai && <span>뒷도라</span>}
          {(hule.fubaopai ?? []).map((p: string, i: number) => <Tile key={'u' + i} p={p} w={tw * 0.8} />)}
        </div>
        <div class="yaku">
          {(hule.hupai ?? []).map((y: any, i: number) => (
            <div class="yaku-row" key={i}>
              <span>{yakuName(y.name)}</span>
              <span>{typeof y.fanshu === 'number' ? `${y.fanshu}판` : y.fanshu.length > 1 ? `${y.fanshu.length}배 역만` : '역만'}</span>
            </div>
          ))}
        </div>
        <div class="total">
          {hule.damanguan ? '' : `${hule.fu}부 ${hule.fanshu}판 `}
          {limit && <b class="limit">{limit} </b>}
          <b>{fmt(hule.defen)}점</b>
        </div>
        <FenpeiList fenpei={hule.fenpei} model={model} names={names} />
        {extra}
        {onUndo ? (
          <div class="final-btns">
            <button class="secondary" onClick={onUndo}>↶ 무르기</button>
            <button class="primary" onClick={onOk}>확인</button>
          </div>
        ) : <button class="primary" onClick={onOk}>확인</button>}
      </div>
    </div>
  );
}

function PingjuDialog({ pingju, model, names, onOk, onUndo, extra }: { pingju: any; model: any; names: string[]; onOk: () => void; onUndo?: () => void; extra?: preact.JSX.Element | null }) {
  const tw = Math.min(24, (window.innerWidth * 0.86) / 17);
  return (
    <div class="dialog-back">
      <div class="dialog pingju">
        <div class="d-title"><span class="how">{pingjuName(pingju.name)}</span></div>
        <div class="tenpai-list">
          {[0, 1, 2, 3].map((l) => (
            <div class="tp-row" key={l}>
              <div class="tp-name">{seatName(model, names, l)} <em>{pingju.shoupai[l] ? '텐파이' : '노텐'}</em></div>
              {pingju.shoupai[l] && <ShoupaiView str={pingju.shoupai[l]} w={tw} />}
            </div>
          ))}
        </div>
        <FenpeiList fenpei={pingju.fenpei} model={model} names={names} />
        {extra}
        {onUndo ? (
          <div class="final-btns">
            <button class="secondary" onClick={onUndo}>↶ 무르기</button>
            <button class="primary" onClick={onOk}>확인</button>
          </div>
        ) : <button class="primary" onClick={onOk}>확인</button>}
      </div>
    </div>
  );
}

function LevelTag({ o, reveal }: { o: Opponent; reveal: boolean }) {
  const t = opponentTags(o, reveal)[0];
  return <b class={'lv-tag ' + (t === '?' ? '' : o.level)}>{t}</b>;
}

function FinalDialog({ paipu, names, icons, opps, rankChange, achv, onNext, onHome, entry, onScene }: {
  paipu: any; names: string[]; icons: string[]; opps: (Opponent | null)[]; rankChange: any;
  achv: { icon: string; name: string }[]; onNext: () => void; onHome: () => void;
  entry: HistoryEntry | null; onScene: (scene: { k: number; i: number }) => void;
}) {
  const order = [0, 1, 2, 3].sort((a, b) => paipu.rank[a] - paipu.rank[b]);
  return (
    <div class="dialog-back">
      <div class="dialog final">
        <div class="d-title"><span class="how">대국 종료</span></div>
        <div class="ranking">
          {order.map((id) => { const pt = umaPoint(paipu.rank[id], paipu.defen[id]); return (
            <div class={'rank-row' + (id === 0 ? ' me' : '')} key={id}>
              <span class="rank">{paipu.rank[id]}위</span>
              <span class="name">{icons[id]} {names[id]}</span>
              <span class="defen">{fmt(paipu.defen[id])}</span>
              <span class={'pt ' + (pt >= 0 ? 'plus' : 'minus')}>{pt > 0 ? '+' : ''}{pt.toFixed(1)}</span>
              {opps[id] && (
                <span class="tags">{opponentTags(opps[id]!, true).join(' · ')}{opps[id]!.hidden?.length ? ' 🎲' : ''}</span>
              )}
            </div>
          ); })}
        </div>
        {achv.length > 0 && (
          <div class="final-achv">
            <span class="fa-title">🏅 업적 달성</span>
            {achv.map((a) => <span class="fa-item" key={a.name}>{a.icon} {a.name}</span>)}
          </div>
        )}
        {rankChange && (
          <div class="final-rank">
            <RankBadge i={rankChange.after.i} size="sm" lv={celestialLv(rankChange.after)} />
            <span class={'fr-delta ' + (rankChange.delta >= 0 ? 'plus' : 'minus')}>
              {rankChange.delta >= 0 ? '+' : ''}{rankChange.delta} pt
            </span>
            <span class="fr-state">
              {rankChange.promoted ? '승단!' : rankChange.demoted ? '강등' : `${rankChange.after.pts} / ${STEPS[rankChange.after.i].need}`}
            </span>
          </div>
        )}
        {entry && <RatingSummary e={entry.eval} />}
        {entry && <KyokuTable list={entry.evalKyoku} />}
        {entry && <TopMistakes entry={entry} paipu={paipu} onOpen={onScene} compact manual />}
        <div class="final-btns">
          <button class="secondary" onClick={onHome}>홈으로</button>
          <button class="primary" onClick={onNext}>{rankChange ? '다음 랭크전 ▶' : '다음 판 ▶'}</button>
        </div>
      </div>
    </div>
  );
}

function Menu({ settings, onSettings, onClose, onHome, onProfile, opps, names, icons, ranked }: {
  settings: AppSettings; onSettings: (s: AppSettings) => void; onClose: () => void; onHome: () => void; onProfile: () => void;
  opps: (Opponent | null)[]; names: string[]; icons: string[]; ranked: boolean;
}) {
  const anyHidden = opps.some((o) => o?.hidden?.length);
  const [orientNote, setOrientNote] = useState('');
  const setOrientation = (m: OrientationMode) => {
    onSettings({ ...settings, orientation: m });
    setOrientNote('');
    if (m !== 'auto' && !canLockOrientation()) {
      setOrientNote('이 기기(브라우저)에서는 화면 방향을 고정할 수 없어요. 기기 화면 회전을 켜고 돌려 주세요.');
      return;
    }
    void applyOrientation(m).then((r) => {
      if (r === 'unsupported') setOrientNote('이 기기(브라우저)에서는 화면 방향을 고정할 수 없어요. 기기 화면 회전을 켜고 돌려 주세요.');
      else if (r === 'denied') setOrientNote('브라우저가 전체 화면을 막았어요. 홈 화면에 설치한 앱에서는 바로 고정돼요.');
    });
  };
  const toggle = (k: typeof toggleKeys[number]) => onSettings({ ...settings, [k]: !settings[k] });
  const rows: [typeof toggleKeys[number], string][] = [
    ['tileCorners', '패 모서리 숫자 표시'], ['autoSort', '손패 자동 정렬 (끄면 뽑은 패를 끝에 그대로 둠)'], ['autoHule', '자동 화료'], ['noCall', '울기 안 함 (치·퐁·깡 묻지 않기)'], ['oneTap', '한 번 탭으로 버리기'], ['sound', '효과음'], ['hints', '💡 추천 보기 (연습: 켠 대국은 전적에서 따로)'], ['showShanten', '샹텐 수 보기'], ['showScore', '대기패 점수 미리보기'], ['showDanger', '⚠ 위험패 표시 (연습 · MIAI 모델 필요)'], ['showTsumogiri', '쯔모기리 패 어둡게 표시'], ['showWaits', '텐파이면 내 대기 상태 늘 보기'], ['showRating', '📈 대국 중 AI 일치율·악수율 보기 (랭크전 포함)'], ['showOppInfo', '🎭 대국 중 상대 수준·성향 보기'], ['undoButton', '↶ 무르기 버튼 (자유 대국은 쓰면 연습으로 · 랭크전은 그대로 반영)'],
  ];
  return (
    <div class="dialog-back" onClick={onClose}>
      <div class="dialog menu" onClick={(e) => e.stopPropagation()}>
        <div class="d-title"><span class="how">상대</span></div>
        <div class="opp-info">
          {[1, 2, 3].map((id) => (
            <div class="opp-info-row" key={id}>
              <span>{icons[id]} {names[id]}</span>
              <span class="tags">{opponentTags(opps[id]!, settings.revealRandom).map((t) => <span key={t}>{t}</span>)}</span>
            </div>
          ))}
        </div>
        {anyHidden && (
          <label class="switch-row">
            <span>랜덤 상대 정체 지금 보기</span>
            <input type="checkbox" checked={settings.revealRandom}
              onChange={() => onSettings({ ...settings, revealRandom: !settings.revealRandom })} />
          </label>
        )}
        <div class="d-title"><span class="how">설정</span></div>
        {rows.map(([k, label]) => (
          <label class="switch-row" key={k}>
            <span>{label}{ranked && (k === 'hints' || k === 'showDanger') ? ' — 랭크전에서는 꺼져 있어요' : ''}</span>
            <input type="checkbox" checked={settings[k] && !(ranked && (k === 'hints' || k === 'showDanger'))}
              disabled={ranked && (k === 'hints' || k === 'showDanger')} onChange={() => toggle(k)} />
          </label>
        ))}
        <label class="switch-row">
          <span>빠른 진행</span>
          <input type="checkbox" checked={settings.speed === 'fast'}
            onChange={() => onSettings({ ...settings, speed: settings.speed === 'fast' ? 'normal' : 'fast' })} />
        </label>
        <div class="menu-seg-row">
          <span>화면 방향</span>
          <div class="seg">
            {([['auto', '자동'], ['portrait', '세로'], ['landscape', '가로']] as [OrientationMode, string][]).map(([m, label]) => (
              <button key={m} class={settings.orientation === m ? 'on' : ''} onClick={() => setOrientation(m)}>{label}</button>
            ))}
          </div>
        </div>
        {orientNote && <p class="note">{orientNote}</p>}
        <div class="menu-seg-row">
          <span>패 크기</span>
          <div class="seg">
            {([[0, '작게'], [1, '보통'], [2, '크게']] as [0 | 1 | 2, string][]).map(([v, label]) => (
              <button key={v} class={(settings.tileSize ?? 1) === v ? 'on' : ''} onClick={() => onSettings({ ...settings, tileSize: v })}>{label}</button>
            ))}
          </div>
        </div>
        <div class="menu-seg-row">
          <span>손패 높이 (세로)</span>
          <div class="seg">
            {([[0, '낮게'], [1, '보통'], [2, '높게']] as [0 | 1 | 2, string][]).map(([v, label]) => (
              <button key={v} class={(settings.handLift ?? 1) === v ? 'on' : ''} onClick={() => onSettings({ ...settings, handLift: v })}>{label}</button>
            ))}
          </div>
        </div>
        <button class="secondary menu-profile" onClick={onProfile}>📊 내 전적 · 프로필 보기</button>
        <p class="note">대국은 자동 저장됩니다. 홈으로 나가도 이어할 수 있어요.</p>
        <div class="final-btns">
          <button class="secondary" onClick={onHome}>홈으로</button>
          <button class="primary" onClick={onClose}>계속하기</button>
        </div>
      </div>
    </div>
  );
}
const QUICK_LABEL = { autoHule: '자동 화료', showRating: 'AI 일치율', noCall: '울기 안 함', hints: '추천 보기' } as const;
const toggleKeys = ['tileCorners', 'autoSort', 'autoHule', 'noCall', 'oneTap', 'sound', 'hints', 'showShanten', 'showTsumogiri', 'showScore', 'showDanger', 'showWaits', 'showRating', 'showOppInfo', 'undoButton'] as const;
