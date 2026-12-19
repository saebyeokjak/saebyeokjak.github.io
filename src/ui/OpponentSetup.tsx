import { useState } from 'preact/hooks';
import {
  DEFAULT_SEAT, GUARDS, GUARD_LABEL, HABITS, HABIT_LABEL, LEVELS, LEVEL_DESC, LEVEL_LABEL, MISTAKES, MISTAKE_LABEL,
  POWERS, POWER_LABEL, STYLES, STYLE_LABEL, setupSummary, type R, type SeatSetup,
} from '../opponents.ts';

import { STEPS, stepName, lineupText, lineupSeats } from '../rank.ts';

const SEAT_NAME = ['하가 (오른쪽)', '대면 (맞은편)', '상가 (왼쪽)'];

/** 세 자리 상대 설정. 줄을 누르면 그 자리 편집이 펼쳐진다. */
export function OpponentSetup({ seats, onChange }: { seats: SeatSetup[]; onChange: (s: SeatSetup[]) => void }) {
  const [open, setOpen] = useState<number | null>(null);
  /** 랭크전 단위처럼 맞춘 구성 (직접 바꾸면 풀린다) */
  const [preset, setPreset] = useState(-1);
  const set = (i: number, patch: Partial<SeatSetup>) => { setPreset(-1); onChange(seats.map((s, j) => (j === i ? { ...s, ...patch } : s))); };
  const all = (s: SeatSetup) => { setPreset(-1); onChange([s, s, s]); };

  return (
    <div class="opp-setup">
      <div class="quick">
        <button onClick={() => all({ ...DEFAULT_SEAT, level: 'beginner' })}>모두 초보</button>
        <button onClick={() => all({ ...DEFAULT_SEAT, level: 'expert' })}>모두 고수</button>
        <button onClick={() => all({ level: 'random', mistake: 'random', style: 'random', habit: 'random', power: 'random' })}>모두 🎲</button>
      </div>
      <label class="rank-preset">
        <span>랭크전 단위처럼</span>
        <select value={preset} onChange={(e) => {
          const i = Number((e.target as HTMLSelectElement).value);
          if (i < 0) return;
          setOpen(null);
          onChange(lineupSeats(i));
          setPreset(i);
        }}>
          <option value={-1}>단위 고르기…</option>
          {STEPS.map((_, i) => <option key={i} value={i}>{stepName(i)} — {lineupText(i)}</option>)}
        </select>
      </label>
      {preset >= 0 && <div class="preset-note">{stepName(preset)} 랭크전과 같은 상대예요 (성향·자리는 무작위). 랭크 포인트는 오르내리지 않아요.</div>}
      {seats.map((s, i) => (
        <div class={'seat-card' + (open === i ? ' open' : '')} key={i}>
          <button class="seat-head" onClick={() => setOpen(open === i ? null : i)}>
            <span class="seat-name">{SEAT_NAME[i]}</span>
            <span class={'seat-sum lv-' + s.level}>{setupSummary(s)}</span>
            <span class="chev">{open === i ? '▴' : '▾'}</span>
          </button>
          {open === i && <SeatEditor s={s} onSet={(p) => set(i, p)} />}
        </div>
      ))}
    </div>
  );
}

function Choice<T extends string | number>({ label, value, options, names, onPick, hint }: {
  label: string; value: R<T>; options: readonly T[]; names: Record<string, string>;
  onPick: (v: R<T>) => void; hint?: string;
}) {
  return (
    <div class="choice-row">
      <div class="choice-label">{label}</div>
      <div class="chips">
        {options.map((o) => (
          <button key={String(o)} class={value === o ? 'on' : ''} onClick={() => onPick(o)}>{names[String(o)]}</button>
        ))}
        <button class={value === 'random' ? 'on' : ''} onClick={() => onPick('random')}>🎲</button>
      </div>
      {hint && <div class="choice-hint">{hint}</div>}
    </div>
  );
}

function SeatEditor({ s, onSet }: { s: SeatSetup; onSet: (p: Partial<SeatSetup>) => void }) {
  const miai = s.level === 'mid' || s.level === 'expert';
  return (
    <div class="seat-editor">
      <Choice label="실력" value={s.level} options={LEVELS} names={LEVEL_LABEL} onPick={(v) => onSet({ level: v })}
        hint={s.level === 'random' ? '실력부터 성향·버릇까지 전부 랜덤. 정체는 대국이 끝나면 공개돼요.' : LEVEL_DESC[s.level]} />
      {s.level === 'beginner' && (
        <Choice label="리치 수비" value={s.guard ?? 3} options={GUARDS} names={GUARD_LABEL} onPick={(v) => onSet({ guard: v })}
          hint="약할수록 누가 리치해도 잘 오리지 않고 밀어붙여요(리치에 잘 쏘여 줘요). 강은 kobalab 그대로." />
      )}
      {s.level === 'mid' && (
        <Choice label="실수" value={s.mistake} options={MISTAKES} names={MISTAKE_LABEL} onPick={(v) => onSet({ mistake: v })} />
      )}
      {miai && (
        <>
          <Choice label="성향" value={s.style} options={STYLES} names={STYLE_LABEL} onPick={(v) => onSet({ style: v })}
            hint="공격은 1등을, 수비는 4등 피하기를 더 중요하게 봐요." />
          <Choice label="버릇" value={s.habit} options={HABITS} names={HABIT_LABEL} onPick={(v) => onSet({ habit: v })}
            hint="울기: 자주 울어요 · 리치: 리치를 좋아해요 · 다마: 리치를 아껴요 · 고타점: 싼 울기를 피해요" />
          {s.habit !== 'none' && (
            <Choice label="강도" value={s.power} options={POWERS} names={POWER_LABEL} onPick={(v) => onSet({ power: v })} />
          )}
        </>
      )}
    </div>
  );
}
