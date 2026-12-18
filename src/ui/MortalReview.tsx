/**
 * mjai.ekyu.moe(Mortal) 복기: 기보를 tenhou.net/6 형식으로 바꿔 복사해 두고 사이트를 연다.
 * 사이트에 로봇 확인(Cloudflare)이 있어 자동 제출은 하지 않고, 붙여넣기와 확인은 직접 한다.
 */
import { useEffect, useState } from 'preact/hooks';
import type { HistoryEntry } from '../engine/session.ts';
import { loadPaipu } from '../engine/paipu-store.ts';
import { toTenhou6 } from '../tenhou6.ts';

const SITE = 'https://mjai.ekyu.moe/ko.html';

export function MortalReview({ entry, onClose }: { entry: HistoryEntry; onClose: () => void }) {
  const [text, setText] = useState<string | null>(null);
  const [target, setTarget] = useState(0);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState(false);

  useEffect(() => {
    loadPaipu(entry.at).then((p) => {
      if (!p) {
        setError('이 대국의 기록이 이 기기에 없어요. (최근 60판까지만 보관해요)');
        return;
      }
      const { json, target: t } = toTenhou6(p, entry.length, entry.names);
      setText(JSON.stringify(json));
      setTarget(t);
    });
  }, [entry.at]);

  const copy = async () => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      return;
    } catch {
      /* 아래 다른 방법으로 */
    }
    // 예전 방식 복사
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    ta.remove();
    if (ok) setCopied(true);
    else setManual(true);
  };
  const save = () => {
    if (!text) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    a.download = `saebyeokjak-${new Date(entry.at).toISOString().slice(0, 10)}-tenhou6.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  const tonpu = entry.length === 'tonpu';

  return (
    <div class="dialog-back" onClick={onClose}>
      <div class="dialog mortal" onClick={(e) => e.stopPropagation()}>
        <div class="d-title"><span class="how">Mortal로 복기</span></div>
        <p class="note">
          Mortal 복기 사이트 <b>mjai.ekyu.moe</b>에 이 대국을 넣어 분석받아요. 사이트에 로봇 확인이 있어서 붙여넣기와 버튼은 직접 눌러 주세요.
        </p>
        {error && <p class="note err">{error}</p>}
        {manual && text && (
          <div class="manual-copy">
            <p class="note">자동 복사가 막혔어요. 아래 칸을 길게 눌러 <b>전체 선택 → 복사</b> 하거나 "파일로 저장"을 써 주세요.</p>
            <textarea readOnly value={text} onFocus={(e) => (e.target as HTMLTextAreaElement).select()} />
          </div>
        )}
        {text && (
          <ol class="mortal-steps">
            <li>
              <button class={'primary' + (copied ? ' done' : '')} onClick={copy}>{copied ? '✓ 기보 복사됨' : '① 기보 복사'}</button>
              <button class="secondary small" onClick={save}>파일로 저장</button>
            </li>
            <li>
              <button class="primary" onClick={() => window.open(SITE, '_blank', 'noopener')}>② 사이트 열기</button>
            </li>
            <li>사이트에서 <b>Custom log (tenhou.net/6 JSON)</b>을 고르고, 칸에 <b>붙여넣기</b></li>
            <li><b>Target player</b>를 <b class="big-num">{target}</b>번으로 (이 대국에서 내 자리)</li>
            <li>
              <b>Engine</b>: {tonpu
                ? <>동풍전이라 <b>akochan</b>을 고르세요. (Mortal은 반장전만 지원, akochan은 순서를 기다려 10~60분 걸릴 수 있어요)</>
                : <><b>Mortal</b> (기본값 그대로)</>}
            </li>
            <li>로봇 확인을 통과하고 <b>Review</b>를 누르면 끝! 결과는 사이트에 15일 보관돼요.</li>
          </ol>
        )}
        <p class="note small">보내는 것은 이 대국의 기보와 닉네임뿐이에요. mjai.ekyu.moe는 Equim-chan이 운영하는 무료 사이트로, 새벽작과는 관계가 없어요.</p>
        <div class="final-btns">
          <button class="secondary" onClick={onClose}>닫기</button>
        </div>
      </div>
    </div>
  );
}
