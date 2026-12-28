const DB_NAME = 'ayfa-quran-offline-v1';
const DB_VERSION = 1;
const STORE_META = 'meta';
const STORE_SURAHS = 'surahs';
const SURAH_LIST_KEY = 'surah_list_v2';

const memoryMeta = new Map();
const memorySurahs = new Map();

function hasIndexedDB() {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

let dbPromise = null;

function openDB() {
  if (!hasIndexedDB()) return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META);
        }
        if (!db.objectStoreNames.contains(STORE_SURAHS)) {
          db.createObjectStore(STORE_SURAHS, { keyPath: 'nomor' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function runTx(storeName, mode, fn) {
  return openDB().then((db) => {
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        const req = fn(store);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  });
}

export async function saveSurahListOffline(payload) {
  memoryMeta.set(SURAH_LIST_KEY, payload);
  await runTx(STORE_META, 'readwrite', (s) => s.put(payload, SURAH_LIST_KEY));
}

export async function getSurahListOffline() {
  const res = await runTx(STORE_META, 'readonly', (s) => s.get(SURAH_LIST_KEY));
  if (res) return res;
  return memoryMeta.get(SURAH_LIST_KEY) || null;
}

export async function saveSurahOffline(detail) {
  if (!detail || !detail.nomor) return;
  const record = { ...detail, savedOfflineAt: new Date().toISOString() };
  memorySurahs.set(Number(detail.nomor), record);
  await runTx(STORE_SURAHS, 'readwrite', (s) => s.put(record));
}

export async function getSurahOffline(nomor) {
  const num = Number(nomor);
  const res = await runTx(STORE_SURAHS, 'readonly', (s) => s.get(num));
  if (res) return res;
  return memorySurahs.get(num) || null;
}

export async function deleteSurahOffline(nomor) {
  const num = Number(nomor);
  memorySurahs.delete(num);
  await runTx(STORE_SURAHS, 'readwrite', (s) => s.delete(num));
}

export async function listOfflineSurahNumbers() {
  const keys = await runTx(STORE_SURAHS, 'readonly', (s) => s.getAllKeys());
  if (Array.isArray(keys)) return keys.map((k) => Number(k)).filter(Number.isFinite);
  return Array.from(memorySurahs.keys());
}

export async function clearOfflineSurahs() {
  memorySurahs.clear();
  await runTx(STORE_SURAHS, 'readwrite', (s) => s.clear());
}
