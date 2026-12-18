import { useRef, useState } from 'preact/hooks';
import { downloadBackup, readBackup, restoreBackup, describeBackup, type BackupFile } from '../backup.ts';

/** 프로필의 백업·복원 칸 */
export function BackupCard() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState('');
  const [pending, setPending] = useState<BackupFile | null>(null);
  const [busy, setBusy] = useState(false);

  const make = async () => {
    setBusy(true);
    try {
      const b = await downloadBackup();
      const d = describeBackup(b);
      setMsg(`백업 파일을 저장했어요. (대국 ${d.games}판, 복기 기록 ${d.records}판) 폰에서는 "다운로드" 폴더에 있어요.`);
    } catch (e) {
      setMsg('백업을 만들지 못했어요: ' + (e instanceof Error ? e.message : e));
    } finally {
      setBusy(false);
    }
  };

  const pick = async (e: Event) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    (e.target as HTMLInputElement).value = '';
    if (!f) return;
    try {
      setPending(await readBackup(f));
      setMsg('');
    } catch (err) {
      setMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const restore = async () => {
    if (!pending) return;
    setBusy(true);
    await restoreBackup(pending);
    location.reload();
  };

  const d = pending ? describeBackup(pending) : null;
  return (
    <section class="card backup-card">
      <h2>백업 · 복원</h2>
      <p class="note">전적·단위·업적·실수 노트·복기 기록이 이 폰(브라우저) 안에만 저장돼요. 폰을 바꾸거나 브라우저 데이터를 지우기 전에 백업 파일을 만들어 두세요.</p>
      <div class="final-btns">
        <button class="secondary" disabled={busy} onClick={make}>백업 파일 만들기</button>
        <button class="secondary" disabled={busy} onClick={() => fileRef.current?.click()}>백업에서 복원</button>
      </div>
      <input ref={fileRef} type="file" accept=".json,application/json" style={{ display: 'none' }} onChange={pick} />
      {msg && <p class="note">{msg}</p>}
      {d && (
        <div class="reset-confirm">
          <p><b>이 백업으로 바꿀까요?</b> 지금 이 기기의 새벽작 데이터는 지워지고 백업 내용으로 바뀌어요.</p>
          <ul class="note">
            <li>백업한 때: {d.date}</li>
            <li>대국 {d.games}판 · 랭크전 {d.rankGames}판 · 업적 {d.achv}개 · 실수 노트 {d.mistakes}문제</li>
            <li>복기용 대국 기록 {d.records}판</li>
          </ul>
          <div class="final-btns">
            <button class="secondary" onClick={() => setPending(null)}>취소</button>
            <button class="primary" disabled={busy} onClick={restore}>복원하기</button>
          </div>
        </div>
      )}
    </section>
  );
}
