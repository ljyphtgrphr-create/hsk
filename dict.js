// dict.js — lookup definition + fetch Tatoeba examples
import { getDictEntry, getExamples, bulkPutExamples, getMeta } from "./storage.js";

// Tatoeba's official API blocks CORS, so we use a public CORS-proxy mirror by default.
// User can override this in settings (e.g., their own Cloudflare Worker).
const DEFAULT_TATOEBA_PROXY = "https://tatoeba.elnu.com/";

// In-memory cache for examples fetched this session (also persisted to IndexedDB)
const memEx = new Map();

function highlightZh(zh, word) {
  if (!zh || !word) return zh || "";
  try {
    const re = new RegExp(word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g");
    return zh.replace(re, "<b>$&</b>");
  } catch {
    return zh;
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

/**
 * Look up a word's definition from the local IndexedDB cache.
 * Returns { defs: [], pinyin, traditional, classifiers, source } or null.
 */
export async function lookupDefinition(simplified) {
  const e = await getDictEntry(simplified);
  if (!e) return null;
  return {
    defs: e.defs || [],
    pinyin: e.pinyin || "",
    traditional: e.traditional || "",
    classifiers: e.classifiers || [],
    source: "CC-CEDICT (via complete-hsk-vocabulary)",
  };
}

/**
 * Fetch example sentences from Tatoeba. Cached in IndexedDB after first lookup.
 * Returns { pairs: [[zhHtml, en], ...], source } or { pairs: [], source: "..." }.
 */
export async function fetchExamples(simplified) {
  // 0. in-memory cache
  if (memEx.has(simplified)) return memEx.get(simplified);

  // 1. persisted cache
  const cached = await getExamples(simplified);
  if (cached) {
    const result = {
      pairs: cached.pairs.map(([zh, en]) => [highlightZh(escapeHtml(zh), simplified), escapeHtml(en)]),
      source: cached.source || "Tatoeba",
      cached: true,
    };
    memEx.set(simplified, result);
    return result;
  }

  // 2. fetch from Tatoeba via configurable proxy
  const proxy = (await getMeta("tatoeba_proxy")) || DEFAULT_TATOEBA_PROXY;
  const base = proxy.replace(/\/$/, "");
  const url =
    `${base}/?from=cmn&to=eng&query=${encodeURIComponent(simplified)}` +
    `&trans_filter=limit&trans_link=direct&sort=relevance`;

  let data;
  try {
    const resp = await fetch(url, { cache: "force-cache" });
    if (!resp.ok) throw new Error("HTTP " + resp.status);
    data = await resp.json();
  } catch (e) {
    console.warn("Tatoeba fetch failed", simplified, e);
    const empty = { pairs: [], source: "예문 불러오기 실패", empty: true };
    memEx.set(simplified, empty);
    return empty;
  }

  // Response shape (api_v0): { results: [{ text, translations: [[direct_translations], [indirect]], ... }, ...] }
  const results = data?.results || [];
  const pairs = [];
  for (const r of results) {
    const zh = r.text;
    if (!zh) continue;
    // translations is an array of arrays: [direct, indirect]
    let enText = null;
    const tr = r.translations;
    if (Array.isArray(tr)) {
      for (const group of tr) {
        if (!Array.isArray(group)) continue;
        for (const t of group) {
          if (t && t.lang === "eng" && t.text) {
            enText = t.text;
            break;
          }
        }
        if (enText) break;
      }
    }
    if (enText) pairs.push([zh, enText]);
    if (pairs.length >= 3) break;
  }

  // Persist
  const toStore = {
    word: simplified,
    pairs,
    source: "Tatoeba (CC BY 2.0 FR)",
    fetchedAt: Date.now(),
  };
  try { await bulkPutExamples([toStore]); } catch (e) { console.warn(e); }

  const result = {
    pairs: pairs.map(([zh, en]) => [highlightZh(escapeHtml(zh), simplified), escapeHtml(en)]),
    source: pairs.length > 0 ? "Tatoeba (CC BY 2.0 FR)" : "예문 없음",
    empty: pairs.length === 0,
  };
  memEx.set(simplified, result);
  return result;
}
