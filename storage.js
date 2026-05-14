// storage.js — IndexedDB for wrong-answers + downloaded dictionary data
const DB_NAME = "hskdb";
const DB_VER = 1;

let dbPromise = null;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VER);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("wrong")) {
        db.createObjectStore("wrong", { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains("dict")) {
        // key: simplified hanzi, value: { word, defs: [], pinyin, fetchedAt }
        db.createObjectStore("dict", { keyPath: "word" });
      }
      if (!db.objectStoreNames.contains("examples")) {
        // key: simplified hanzi, value: { word, pairs: [[zh,en], ...], fetchedAt }
        db.createObjectStore("examples", { keyPath: "word" });
      }
      if (!db.objectStoreNames.contains("meta")) {
        db.createObjectStore("meta", { keyPath: "key" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx(store, mode = "readonly") {
  return open().then((db) => db.transaction(store, mode).objectStore(store));
}

function reqAsPromise(req) {
  return new Promise((res, rej) => {
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  });
}

// --- wrong answers ---
export async function getAllWrong() {
  const store = await tx("wrong");
  return reqAsPromise(store.getAll());
}
export async function bumpWrong(word) {
  const store = await tx("wrong", "readwrite");
  const existing = await reqAsPromise(store.get(word.id));
  const next = existing
    ? { ...existing, wrongCount: existing.wrongCount + 1, lastWrongAt: Date.now() }
    : {
        id: word.id,
        w: word.w,
        p: word.p,
        l: word.l,
        lz: word.lz,
        c: word.c || "",
        wrongCount: 1,
        lastWrongAt: Date.now(),
      };
  await reqAsPromise(store.put(next));
  return next;
}
export async function removeWrong(id) {
  const store = await tx("wrong", "readwrite");
  await reqAsPromise(store.delete(id));
}
export async function clearWrong() {
  const store = await tx("wrong", "readwrite");
  await reqAsPromise(store.clear());
}

// --- dictionary cache (CC-CEDICT, downloaded once) ---
export async function getDictEntry(simplified) {
  const store = await tx("dict");
  return reqAsPromise(store.get(simplified));
}
export async function putDictEntry(entry) {
  const store = await tx("dict", "readwrite");
  await reqAsPromise(store.put(entry));
}
export async function bulkPutDict(entries) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction("dict", "readwrite");
    const s = t.objectStore("dict");
    for (const e of entries) s.put(e);
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
}
export async function dictCount() {
  const store = await tx("dict");
  return reqAsPromise(store.count());
}

// --- examples cache (Tatoeba, downloaded once) ---
export async function getExamples(simplified) {
  const store = await tx("examples");
  return reqAsPromise(store.get(simplified));
}
export async function bulkPutExamples(entries) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction("examples", "readwrite");
    const s = t.objectStore("examples");
    for (const e of entries) s.put(e);
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
}
export async function examplesCount() {
  const store = await tx("examples");
  return reqAsPromise(store.count());
}

// --- meta ---
export async function getMeta(key) {
  const store = await tx("meta");
  const r = await reqAsPromise(store.get(key));
  return r ? r.value : null;
}
export async function setMeta(key, value) {
  const store = await tx("meta", "readwrite");
  await reqAsPromise(store.put({ key, value }));
}

export function bumpSessionStat(field) {
  const k = "hsk.stats";
  const raw = localStorage.getItem(k);
  const obj = raw ? JSON.parse(raw) : { seen: 0, correct: 0, wrong: 0 };
  obj[field] = (obj[field] || 0) + 1;
  localStorage.setItem(k, JSON.stringify(obj));
  return obj;
}
export function getSessionStats() {
  const raw = localStorage.getItem("hsk.stats");
  return raw ? JSON.parse(raw) : { seen: 0, correct: 0, wrong: 0 };
}
export function resetSessionStats() { localStorage.removeItem("hsk.stats"); }

export async function getSelectedLevels() {
  const v = await getMeta("levels");
  return v || ["hsk1", "hsk2", "hsk3", "hsk4", "hsk5", "hsk6"];
}
export async function setSelectedLevels(levels) {
  await setMeta("levels", levels);
}
