import { useState } from 'preact/hooks';
import {
  DEFAULT_SEAT, HABITS, HABIT_LABEL, LEVELS, LEVEL_DESC, LEVEL_LABEL, MISTAKES, MISTAKE_LABEL,
  POWERS, POWER_LABEL, STYLES, STYLE_LABEL, setupSummary, type R, type SeatSetup,
} from '../opponents.ts';

const SEAT_NAME = ['하가 (오른쪽)', '대면 (맞은편)', '상가 (왼쪽)'];

/** 세 자리 상대 설정. 줄을 누르면 그 자리 편집이 펼쳐진다. */
export function OpponentSetup({ seats, onChange }: { seats: SeatSetup[]; onChange: (s: SeatSetup[]) => void }) {
  const [open, setOpen] = useState<number | null>(null);
  const set = (i: number, patch: Partial<SeatSetup>) => onChange(seats.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const all = (s: SeatSetup) => onChange([s, s, s]);

  return (
    <div class="opp-setup">
      <div class="quick">
        <button onClick={() => all({ ...DEFAULT_SEAT, level: 'beginner' })}>모두 초보</button>
        <button onClick={() => all({ ...DEFAULT_SEAT, level: 'expert' })}>모두 고수</button>
        <button onClick={() => all({ level: 'random', mistake: 'random', style: 'random', habit: 'random', power: 'random' })}>모두 🎲</button>
      </div>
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
