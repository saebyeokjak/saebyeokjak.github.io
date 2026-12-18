/**
 * 끝난 대국의 전체 기록(paipu)과 복기 분석 결과를 브라우저 IndexedDB 에 둔다.
 * 기록은 최근 60판만 남기고, Node(시뮬레이터)처럼 IndexedDB 가 없으면 아무것도 하지 않는다.
 * 매번 연결을 열고 작업이 끝나면 닫는다(열어 둔 연결이 지우기·버전 변경을 막지 않도록).
 */
const DB = 'saebyeokjak';
const STORE = 'paipu';
const REVIEW = 'review';
const KEEP = 60;

function open(): Promise<IDBDatabase> | null {
  if (typeof indexedDB === 'undefined') return null;
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      if (!db.objectStoreNames.contains(REVIEW)) db.createObjectStore(REVIEW);
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => reject(req.error);
  });
}

/** 연결을 열어 작업하고 반드시 닫는다 */
async function withDb<T>(fallback: T, fn: (db: IDBDatabase) => Promise<T>): Promise<T> {
  const p = open();
  if (!p) return fallback;
  const db = await p;
  try {
    return await fn(db);
  } finally {
    db.close();
  }
}

const done = (t: IDBRequest | IDBTransaction) =>
  new Promise<any>((resolve, reject) => {
    if ('onsuccess' in t) {
      (t as IDBRequest).onsuccess = () => resolve((t as IDBRequest).result);
      (t as IDBRequest).onerror = () => reject((t as IDBRequest).error);
    } else {
      (t as IDBTransaction).oncomplete = () => resolve(undefined);
      (t as IDBTransaction).onerror = () => reject((t as IDBTransaction).error);
    }
  });

export function savePaipu(at: number, paipu: any) {
  return withDb(undefined, async (db) => {
    const tx = db.transaction(STORE, 'readwrite');
    const st = tx.objectStore(STORE);
    st.put(paipu, at);
    const keys: number[] = await done(st.getAllKeys());
    keys.sort((a, b) => a - b);
    for (const k of keys.slice(0, Math.max(0, keys.length - KEEP))) st.delete(k);
    await done(tx);
  });
}

export function loadPaipu(at: number): Promise<any | null> {
  return withDb(null, async (db) => (await done(db.transaction(STORE).objectStore(STORE).get(at))) ?? null);
}

/** 복기 분석 결과 캐시 */
export function saveReview(at: number, data: any) {
  return withDb(undefined, async (db) => {
    const tx = db.transaction(REVIEW, 'readwrite');
    tx.objectStore(REVIEW).put(data, at);
    await done(tx);
  });
}

export function loadReview(at: number): Promise<any | null> {
  return withDb(null, async (db) => (await done(db.transaction(REVIEW).objectStore(REVIEW).get(at))) ?? null);
}

/** 백업용: 두 저장소의 내용을 [키, 값] 목록으로 */
export function exportStores(): Promise<{ paipu: [number, any][]; review: [number, any][] }> {
  return withDb({ paipu: [], review: [] }, async (db) => {
    const dump = async (name: string) => {
      const keys: number[] = await done(db.transaction(name).objectStore(name).getAllKeys());
      const vals: any[] = await done(db.transaction(name).objectStore(name).getAll());
      return keys.map((k, i) => [k, vals[i]] as [number, any]);
    };
    return { paipu: await dump(STORE), review: await dump(REVIEW) };
  });
}

/** 복원용: 두 저장소를 비우고 백업 내용으로 채운다 */
export function importStores(data: { paipu?: [number, any][]; review?: [number, any][] }) {
  return withDb(undefined, async (db) => {
    const tx = db.transaction([STORE, REVIEW], 'readwrite');
    const p = tx.objectStore(STORE), r = tx.objectStore(REVIEW);
    p.clear();
    r.clear();
    for (const [k, v] of data.paipu ?? []) p.put(v, k);
    for (const [k, v] of data.review ?? []) r.put(v, k);
    await done(tx);
  });
}

/** 프로필 초기화용: 두 저장소를 비운다 */
export function clearStores() {
  return importStores({});
}

export function paipuKeys(): Promise<Set<number>> {
  return withDb(new Set<number>(), async (db) => new Set(await done(db.transaction(STORE).objectStore(STORE).getAllKeys())));
}
