/**
 * 끝난 대국의 전체 기록(paipu)을 브라우저 IndexedDB 에 둔다. 복기에 쓴다.
 * 최근 60판만 남기고, Node(시뮬레이터)처럼 IndexedDB 가 없으면 아무것도 하지 않는다.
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
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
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

export async function savePaipu(at: number, paipu: any) {
  const db = await open();
  if (!db) return;
  const tx = db.transaction(STORE, 'readwrite');
  const st = tx.objectStore(STORE);
  st.put(paipu, at);
  const keys: number[] = await done(st.getAllKeys());
  keys.sort((a, b) => a - b);
  for (const k of keys.slice(0, Math.max(0, keys.length - KEEP))) st.delete(k);
  await done(tx);
}

export async function loadPaipu(at: number): Promise<any | null> {
  const db = await open();
  if (!db) return null;
  return (await done(db.transaction(STORE).objectStore(STORE).get(at))) ?? null;
}

/** 복기 분석 결과 캐시 */
export async function saveReview(at: number, data: any) {
  const db = await open();
  if (!db) return;
  const tx = db.transaction(REVIEW, 'readwrite');
  tx.objectStore(REVIEW).put(data, at);
  await done(tx);
}

export async function loadReview(at: number): Promise<any | null> {
  const db = await open();
  if (!db) return null;
  return (await done(db.transaction(REVIEW).objectStore(REVIEW).get(at))) ?? null;
}

export async function paipuKeys(): Promise<Set<number>> {
  const db = await open();
  if (!db) return new Set();
  return new Set(await done(db.transaction(STORE).objectStore(STORE).getAllKeys()));
}
