// bootstrap.js — downloads HSK dictionary (with CC-CEDICT definitions) on first run
import {
  bulkPutDict,
  dictCount,
  getMeta,
  setMeta,
} from "./storage.js";

// drkameleon/complete-hsk-vocabulary  (MIT, includes CC-CEDICT definitions + pinyin for HSK words)
const DICT_URL =
  "https://raw.githubusercontent.com/drkameleon/complete-hsk-vocabulary/main/complete.min.json";

const BOOT_FLAG = "boot.dict.done";

function concatUint8(chunks) {
  let len = 0;
  for (const c of chunks) len += c.length;
  const out = new Uint8Array(len);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

async function downloadDict(onProgress) {
  onProgress({ pct: 0, msg: "사전 데이터 받는 중" });
  const resp = await fetch(DICT_URL, { cache: "no-store" });
  if (!resp.ok) throw new Error("HTTP " + resp.status);

  const total = parseInt(resp.headers.get("content-length") || "0", 10);
  const reader = resp.body.getReader();
  const chunks = [];
  let received = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    if (total > 0) {
      const pct = Math.round((received / total) * 60);
      onProgress({ pct, msg: `${(received / 1024).toFixed(0)} / ${(total / 1024).toFixed(0)} KB` });
    } else {
      onProgress({ pct: 30, msg: `${(received / 1024).toFixed(0)} KB` });
    }
  }

  onProgress({ pct: 65, msg: "파싱 중" });
  const text = new TextDecoder("utf-8").decode(concatUint8(chunks));
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    throw new Error("JSON 파싱 실패: " + e.message);
  }

  onProgress({ pct: 80, msg: "정리 중" });

  // Minified schema (per repo README): s=simplified, f=forms[], i=transcriptions, y=pinyin, m=meanings, t=traditional, c=classifiers
  const out = new Map();
  for (const entry of raw) {
    const simp = entry.s || entry.simplified;
    if (!simp) continue;
    const forms = entry.f || entry.forms || [];
    let pinyin = "";
    let trad = "";
    const meanings = [];
    const classifiers = new Set();
    for (const f of forms) {
      const transcr = f.i || f.transcriptions || {};
      if (!pinyin) pinyin = transcr.y || transcr.pinyin || "";
      if (!trad) trad = f.t || f.traditional || "";
      const ms = f.m || f.meanings || [];
      for (const m of ms) if (typeof m === "string" && m.trim()) meanings.push(m.trim());
      const cs = f.c || f.classifiers || [];
      for (const c of cs) classifiers.add(c);
    }
    if (meanings.length === 0) continue;
    const seen = new Set();
    const defs = [];
    for (const m of meanings) {
      if (!seen.has(m)) {
        seen.add(m);
        defs.push(m);
      }
    }
    out.set(simp, {
      word: simp,
      traditional: trad,
      pinyin,
      defs,
      classifiers: [...classifiers],
      fetchedAt: Date.now(),
    });
  }

  const arr = [...out.values()];
  onProgress({ pct: 85, msg: `${arr.length}개 저장 중` });

  const CHUNK = 1000;
  for (let i = 0; i < arr.length; i += CHUNK) {
    await bulkPutDict(arr.slice(i, i + CHUNK));
    const pct = 85 + Math.round(((i + CHUNK) / arr.length) * 15);
    onProgress({ pct: Math.min(100, pct), msg: `${Math.min(i + CHUNK, arr.length)} / ${arr.length}` });
  }

  await setMeta(BOOT_FLAG, true);
  return arr.length;
}

export async function isBootstrapped() {
  const d = await getMeta(BOOT_FLAG);
  if (!d) return false;
  const cnt = await dictCount();
  return cnt > 0;
}

export async function bootstrap(onProgress) {
  await downloadDict(onProgress);
  onProgress({ pct: 100, msg: "완료" });
}

export async function redownload(onProgress) {
  await setMeta(BOOT_FLAG, false);
  await bootstrap(onProgress);
}
