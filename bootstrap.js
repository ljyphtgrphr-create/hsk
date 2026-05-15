// bootstrap.js — downloads HSK dictionary + Chinese example sentences on first run
import { bulkPutDict, dictCount, bulkPutExamples, examplesCount, getMeta, setMeta } from "./storage.js";

// Dictionary source: drkameleon/complete-hsk-vocabulary (MIT)
// Bundled CC-CEDICT definitions + pinyin for HSK words.
const DICT_URL =
  "https://raw.githubusercontent.com/drkameleon/complete-hsk-vocabulary/main/complete.min.json";

// Examples source: krmanik/Chinese-Example-Sentences (Tatoeba-derived, CC BY 2.0 FR)
// 63k sentences with simplified + pinyin + English translation as TSV.
const EXAMPLES_URL =
  "https://raw.githubusercontent.com/krmanik/Chinese-Example-Sentences/main/Chinese%20Example%20Sentences/cmn_sen_db_2.tsv";

const BOOT_FLAG_DICT = "boot.dict.done";
const BOOT_FLAG_EX = "boot.examples.done";

function concatUint8(chunks) {
  let len = 0;
  for (const c of chunks) len += c.length;
  const out = new Uint8Array(len);
  let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.length; }
  return out;
}

async function downloadStream(url, label, onProgress, startPct, endPct) {
  onProgress({ pct: startPct, msg: `${label} 다운로드 시작` });
  const resp = await fetch(url, { cache: "no-store" });
  if (!resp.ok) throw new Error(`${label} HTTP ${resp.status}`);
  const total = parseInt(resp.headers.get("content-length") || "0", 10);
  const reader = resp.body.getReader();
  const chunks = [];
  let received = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    const pctInRange = total > 0 ? received / total : 0.3;
    const pct = Math.round(startPct + (endPct - startPct) * pctInRange);
    if (total > 0) {
      onProgress({ pct, msg: `${label} ${(received / 1024).toFixed(0)} / ${(total / 1024).toFixed(0)} KB` });
    } else {
      onProgress({ pct, msg: `${label} ${(received / 1024).toFixed(0)} KB` });
    }
  }
  return concatUint8(chunks);
}

// --- dictionary ---

async function downloadDict(onProgress) {
  const buf = await downloadStream(DICT_URL, "사전", onProgress, 0, 25);

  onProgress({ pct: 27, msg: "사전 파싱" });
  const text = new TextDecoder("utf-8").decode(buf);
  let raw;
  try { raw = JSON.parse(text); }
  catch (e) { throw new Error("사전 JSON 파싱 실패: " + e.message); }

  onProgress({ pct: 30, msg: "사전 정리" });
  const out = new Map();
  for (const entry of raw) {
    const simp = entry.s || entry.simplified;
    if (!simp) continue;
    const forms = entry.f || entry.forms || [];
    let pinyin = "", trad = "";
    const meanings = [];
    const classifiers = new Set();
    for (const f of forms) {
      const tr = f.i || f.transcriptions || {};
      if (!pinyin) pinyin = tr.y || tr.pinyin || "";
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
      if (!seen.has(m)) { seen.add(m); defs.push(m); }
    }
    out.set(simp, { word: simp, traditional: trad, pinyin, defs, classifiers: [...classifiers], fetchedAt: Date.now() });
  }
  const arr = [...out.values()];

  onProgress({ pct: 33, msg: `사전 ${arr.length}개 저장` });
  const CHUNK = 1500;
  for (let i = 0; i < arr.length; i += CHUNK) {
    await bulkPutDict(arr.slice(i, i + CHUNK));
    onProgress({ pct: 33 + Math.round((i / arr.length) * 7), msg: `사전 ${Math.min(i + CHUNK, arr.length)} / ${arr.length}` });
  }
  await setMeta(BOOT_FLAG_DICT, true);
}

// --- examples (TSV) ---

async function downloadExamples(onProgress) {
  const buf = await downloadStream(EXAMPLES_URL, "예문", onProgress, 40, 75);

  onProgress({ pct: 77, msg: "예문 파싱" });
  const text = new TextDecoder("utf-8").decode(buf);

  // Parse TSV.  Header: id<TAB>Simplified<TAB>Traditional<TAB>Pinyin<TAB>English
  // (Some lines may not have a header — handle gracefully.)
  const lines = text.split(/\r?\n/);
  const sentences = [];  // { zh, pinyin, en }
  for (const line of lines) {
    if (!line || !line.includes("\t")) continue;
    const parts = line.split("\t");
    if (parts.length < 5) continue;
    const [id, zh, trad, pinyin, en] = parts;
    if (!zh || !en) continue;
    // skip header
    if (id === "id" || zh === "Simplified") continue;
    // skip overly long sentences (less useful)
    if (zh.length > 60) continue;
    sentences.push({ zh: zh.trim(), pinyin: (pinyin || "").trim(), en: en.trim() });
  }

  onProgress({ pct: 82, msg: `예문 ${sentences.length}개 색인 중` });

  // Build an index: every 1-3 character substring → list of sentence indices
  // Limit per-key to 8 sentences (we only show 3 in UI, but keep a bit of headroom)
  // Skip 1-char keys for characters that appear in too many sentences (would explode size)
  const MAX_PER_KEY = 8;
  const MAX_KEY_LEN = 3;

  // Pre-compute character frequency to skip over-common chars at length 1
  const charFreq = new Map();
  for (const s of sentences) {
    const uniq = new Set([...s.zh]);
    for (const ch of uniq) charFreq.set(ch, (charFreq.get(ch) || 0) + 1);
  }
  // For length-1 keys, only index if char appears in fewer than 500 sentences
  // (extremely common chars like 的, 是, 我 would be useless 1-char keys anyway)
  const skipLen1Chars = new Set();
  for (const [ch, cnt] of charFreq.entries()) {
    if (cnt > 500) skipLen1Chars.add(ch);
  }

  const index = new Map();
  for (const s of sentences) {
    const zh = s.zh;
    const seen = new Set();
    for (let len = 1; len <= MAX_KEY_LEN; len++) {
      for (let i = 0; i + len <= zh.length; i++) {
        const sub = zh.slice(i, i + len);
        if (seen.has(sub)) continue;
        if (/[\s\u3000-\u303F\uFF00-\uFFEF\u0000-\u007F]/.test(sub)) continue;
        if (len === 1 && skipLen1Chars.has(sub)) continue;
        seen.add(sub);
        let bucket = index.get(sub);
        if (!bucket) { bucket = []; index.set(sub, bucket); }
        if (bucket.length < MAX_PER_KEY) bucket.push(s);
      }
    }
  }

  onProgress({ pct: 88, msg: `${index.size}개 키 저장` });

  // Convert to records
  const arr = [];
  for (const [word, pairs] of index.entries()) {
    arr.push({ word, pairs, fetchedAt: Date.now() });
  }

  // Bulk insert in chunks
  const CHUNK = 2000;
  for (let i = 0; i < arr.length; i += CHUNK) {
    await bulkPutExamples(arr.slice(i, i + CHUNK));
    const pct = 88 + Math.round((i / arr.length) * 11);
    onProgress({ pct: Math.min(99, pct), msg: `예문 색인 ${Math.min(i + CHUNK, arr.length)} / ${arr.length}` });
  }

  await setMeta(BOOT_FLAG_EX, true);
  return arr.length;
}

// --- public API ---

export async function isBootstrapped() {
  const d = await getMeta(BOOT_FLAG_DICT);
  if (!d) return false;
  const cnt = await dictCount();
  if (cnt === 0) return false;
  return true;
}

export async function isExamplesBootstrapped() {
  const e = await getMeta(BOOT_FLAG_EX);
  if (!e) return false;
  const cnt = await examplesCount();
  return cnt > 0;
}

export async function bootstrap(onProgress) {
  const dictDone = await isBootstrapped();
  const exDone = await isExamplesBootstrapped();

  if (!dictDone) {
    await downloadDict(onProgress);
  } else {
    onProgress({ pct: 40, msg: "사전 캐시됨" });
  }

  if (!exDone) {
    try {
      await downloadExamples(onProgress);
    } catch (e) {
      console.warn("예문 다운로드 실패 (건너뜀):", e);
      onProgress({ pct: 99, msg: "예문 다운로드 실패 — 학습은 진행 가능" });
    }
  } else {
    onProgress({ pct: 99, msg: "예문 캐시됨" });
  }

  onProgress({ pct: 100, msg: "완료" });
}

export async function redownload(onProgress, opts = { dict: true, examples: true }) {
  if (opts.dict) await setMeta(BOOT_FLAG_DICT, false);
  if (opts.examples) await setMeta(BOOT_FLAG_EX, false);
  await bootstrap(onProgress);
}
