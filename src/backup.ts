/**
 * 백업·복원: 이 기기에 있는 새벽작 데이터 전부(설정, 단위, 전적, 업적, 내가 해낸 화료, 실수 노트,
 * 진행 중인 대국, 복기용 대국 기록과 분석)를 JSON 파일 하나로 내보내고 다시 들여온다.
 * MIAI 모델(51MB)은 넣지 않는다(새 기기에서 다시 받으면 된다).
 */
import { exportStores, importStores } from './engine/paipu-store.ts';

const PREFIX = 'saebyeokjak.';

export interface BackupFile {
  app: 'saebyeokjak';
  v: 1;
  at: number;
  local: Record<string, string>;
  idb: { paipu: [number, any][]; review: [number, any][] };
}

export async function makeBackup(): Promise<BackupFile> {
  const local: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)!;
    if (k.startsWith(PREFIX)) local[k] = localStorage.getItem(k)!;
  }
  return { app: 'saebyeokjak', v: 1, at: Date.now(), local, idb: await exportStores() };
}

export async function downloadBackup() {
  const b = await makeBackup();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(b)], { type: 'application/json' }));
  const d = new Date(b.at);
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  a.download = `saebyeokjak-backup-${stamp}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  return b;
}

/** 파일을 읽어 확인만 한다(아직 덮어쓰지 않음) */
export async function readBackup(file: File): Promise<BackupFile> {
  let b: any;
  try {
    b = JSON.parse(await file.text());
  } catch {
    throw new Error('백업 파일을 읽지 못했어요. 새벽작에서 만든 .json 파일인지 확인해 주세요.');
  }
  if (b?.app !== 'saebyeokjak' || b.v !== 1 || typeof b.local !== 'object') {
    throw new Error('새벽작 백업 파일이 아니에요.');
  }
  return b as BackupFile;
}

/** 지금 데이터를 지우고 백업 내용으로 바꾼다 */
export async function restoreBackup(b: BackupFile) {
  for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIX)) localStorage.removeItem(k);
  for (const [k, v] of Object.entries(b.local)) if (k.startsWith(PREFIX)) localStorage.setItem(k, v);
  await importStores(b.idb ?? { paipu: [], review: [] });
}

/** 백업 내용 요약(확인 창에 보여 줄 것) */
export function describeBackup(b: BackupFile) {
  const parse = (k: string) => {
    try {
      return JSON.parse(b.local[PREFIX + k] ?? 'null');
    } catch {
      return null;
    }
  };
  return {
    date: new Date(b.at).toLocaleString('ko-KR'),
    games: (parse('history') ?? []).length as number,
    rankGames: (parse('rank')?.games ?? 0) as number,
    achv: Object.keys(parse('achv') ?? {}).length,
    mistakes: (parse('mistakes') ?? []).length as number,
    records: b.idb?.paipu?.length ?? 0,
  };
}
