// dict.js — look up definition + examples from local IndexedDB caches
import { getDictEntry, getExamples } from "./storage.js";

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

function highlightZh(zh, word) {
  if (!zh || !word) return escapeHtml(zh || "");
  // escapeHtml first, then highlight (since word is plain chars this works)
  const safe = escapeHtml(zh);
  try {
    const re = new RegExp(word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g");
    return safe.replace(re, "<b>$&</b>");
  } catch {
    return safe;
  }
}

/**
 * Look up a word's definition from the local IndexedDB cache.
 */
export async function lookupDefinition(simplified) {
  const e = await getDictEntry(simplified);
  if (!e) return null;
  return {
    defs: e.defs || [],
    pinyin: e.pinyin || "",
    traditional: e.traditional || "",
    classifiers: e.classifiers || [],
    source: "CC-CEDICT",
  };
}

/**
 * Find example sentences for a word from the local index.
 * Returns { pairs: [{zh:html, pinyin, en}, ...], source }
 */
export async function lookupExamples(simplified) {
  // Try exact match first (most accurate)
  let entry = await getExamples(simplified);
  let pairs = entry ? entry.pairs.slice() : [];

  // If not enough, fall back to longer-prefix matches
  // (some HSK entries are 4+ chars; our index only goes to 3, so we try 3-char prefix)
  if (pairs.length < 3 && simplified.length > 3) {
    for (let len = Math.min(3, simplified.length - 1); len >= 2 && pairs.length < 3; len--) {
      for (let i = 0; i + len <= simplified.length && pairs.length < 3; i++) {
        const sub = simplified.slice(i, i + len);
        const e2 = await getExamples(sub);
        if (!e2) continue;
        for (const p of e2.pairs) {
          // require the full sentence contains the original word as a substring
          if (p.zh.includes(simplified) && !pairs.find(x => x.zh === p.zh)) {
            pairs.push(p);
            if (pairs.length >= 3) break;
          }
        }
      }
    }
  }

  // For single-char common words that we skipped at indexing time:
  // we'll have no entry. That's OK — fall through with empty pairs.
  if (pairs.length === 0) {
    return { pairs: [], source: "예문 없음", empty: true };
  }

  // Sort: shorter sentences first (easier to read), but cap to 3
  pairs.sort((a, b) => a.zh.length - b.zh.length);
  pairs = pairs.slice(0, 3);

  // Format
  const formatted = pairs.map((p) => ({
    zh: highlightZh(p.zh, simplified),
    pinyin: p.pinyin || "",
    en: escapeHtml(p.en || ""),
  }));

  return {
    pairs: formatted,
    source: "Tatoeba (CC BY 2.0 FR)",
  };
}
