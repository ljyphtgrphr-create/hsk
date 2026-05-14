// app.js — HSK quiz app main controller
import {
  getAllWrong,
  bumpWrong,
  removeWrong,
  clearWrong,
  bumpSessionStat,
  getSessionStats,
  resetSessionStats,
  getSelectedLevels,
  setSelectedLevels,
  getMeta,
  setMeta,
} from "./storage.js";
import { lookupDefinition, fetchExamples } from "./dict.js";
import { isBootstrapped, bootstrap, redownload } from "./bootstrap.js";

const appEl = document.getElementById("app");

let WORDS = [];
const LEVELS = [
  { code: "hsk1", name: "1급", zh: "一级" },
  { code: "hsk2", name: "2급", zh: "二级" },
  { code: "hsk3", name: "3급", zh: "三级" },
  { code: "hsk4", name: "4급", zh: "四级" },
  { code: "hsk5", name: "5급", zh: "五级" },
  { code: "hsk6", name: "6급", zh: "六级" },
  { code: "adv", name: "高等", zh: "高等" },
];

let state = {
  tab: "quiz",       // "quiz" | "wrong" | "settings"
  mode: "all",       // "all" | "wrong-only"
  selectedLevels: ["hsk1", "hsk2", "hsk3", "hsk4", "hsk5", "hsk6"],
  current: null,
  choices: [],
  answered: false,
  selectedIdx: -1,
  defLoading: false,
  defData: null,
  exLoading: false,
  exData: null,
  _wrongMap: new Map(),
};

// ---- helpers ----
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}
function flash(msg) {
  const el = document.createElement("div");
  el.className = "flash";
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 1900);
}
function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function levelName(code) {
  const l = LEVELS.find((x) => x.code === code);
  return l ? l.name : code;
}

// Filter pool by selected levels
function poolByLevels() {
  if (state.selectedLevels.length === 0) return [];
  const set = new Set(state.selectedLevels);
  return WORDS.filter((w) => set.has(w.l));
}

// Pick a definition string for a given word (used in choices). Uses dict cache.
// If no definition found, falls back to "(정의 없음)".
const defCache = new Map();
async function getShortDef(simplified) {
  if (defCache.has(simplified)) return defCache.get(simplified);
  const d = await lookupDefinition(simplified);
  let s;
  if (!d || d.defs.length === 0) {
    s = "(정의 없음)";
  } else {
    // Use first 1-2 definitions
    s = d.defs.slice(0, 2).join("; ");
    // truncate
    if (s.length > 80) s = s.slice(0, 77) + "...";
  }
  defCache.set(simplified, s);
  return s;
}

// Choices: 1 correct + 4 distractors. Distractors are pulled from full WORDS,
// preferring same level for harder distinctions.
async function buildChoices(target) {
  const pool = WORDS;
  const sameLevel = pool.filter((w) => w.l === target.l && w.id !== target.id);
  const distractorSource = sameLevel.length >= 20 ? sameLevel : pool;
  const distractors = shuffle(distractorSource.filter((w) => w.id !== target.id)).slice(0, 4);
  const wordsInChoices = shuffle([target, ...distractors]);
  // get definitions
  const choiceDefs = await Promise.all(wordsInChoices.map(async (w) => ({
    word: w,
    def: await getShortDef(w.w),
  })));
  return choiceDefs;
}

async function pickNext() {
  let pool;
  if (state.mode === "wrong-only") {
    const wrong = await getAllWrong();
    if (wrong.length === 0) {
      state.current = null;
      return;
    }
    const wrongById = new Map(WORDS.map((w) => [w.id, w]));
    // weight by wrongCount
    const weighted = [];
    for (const w of wrong) {
      const full = wrongById.get(w.id) || w;
      // Respect level filter on wrong-only too if user has narrowed
      if (state.selectedLevels.length > 0 && !state.selectedLevels.includes(full.l)) continue;
      const wt = Math.max(1, w.wrongCount);
      for (let i = 0; i < wt; i++) weighted.push(full);
    }
    pool = weighted;
  } else {
    pool = poolByLevels();
  }

  if (pool.length === 0) {
    state.current = null;
    return;
  }

  const picked = pool[Math.floor(Math.random() * pool.length)];
  state.current = picked;
  state.choices = await buildChoices(picked);
  state.answered = false;
  state.selectedIdx = -1;
  state.defData = null;
  state.exData = null;
  state.defLoading = false;
  state.exLoading = false;
}

async function onSelect(idx) {
  if (state.answered) return;
  state.answered = true;
  state.selectedIdx = idx;
  const chosen = state.choices[idx].word;
  const correct = chosen.id === state.current.id;
  bumpSessionStat("seen");
  if (correct) {
    bumpSessionStat("correct");
    flash("正确");
  } else {
    bumpSessionStat("wrong");
    await bumpWrong(state.current);
    flash("오답 — 오답노트에 저장됨");
  }
  render();
  loadReveal();
}

async function loadReveal() {
  const wId = state.current?.id;
  const word = state.current?.w;
  if (!word) return;

  // Definition
  state.defLoading = true;
  render();
  try {
    const d = await lookupDefinition(word);
    if (state.current?.id !== wId) return;
    state.defData = d || { defs: [], pinyin: "", source: "사전 항목 없음", empty: true };
  } catch (e) {
    if (state.current?.id !== wId) return;
    state.defData = { defs: [], pinyin: "", source: "조회 실패", empty: true };
  }
  state.defLoading = false;
  render();

  // Examples (separate so def shows immediately)
  state.exLoading = true;
  render();
  try {
    const ex = await fetchExamples(word);
    if (state.current?.id !== wId) return;
    state.exData = ex;
  } catch (e) {
    if (state.current?.id !== wId) return;
    state.exData = { pairs: [], source: "예문 불러오기 실패", empty: true };
  }
  state.exLoading = false;
  render();
}

async function nextQuestion() {
  await pickNext();
  render();
}

// ---- rendering ----

function renderHeader() {
  const stats = getSessionStats();
  return `
    <header class="hdr">
      <div class="hdr-title">词汇 <span class="seal">HSK</span></div>
      <div class="hdr-meta">${stats.correct}/${stats.seen}</div>
    </header>
  `;
}

async function renderTabs() {
  const wrong = await getAllWrong();
  return `
    <nav class="tabs">
      <button class="tab ${state.tab === "quiz" ? "active" : ""}" data-tab="quiz">학습</button>
      <button class="tab ${state.tab === "wrong" ? "active" : ""}" data-tab="wrong">
        오답노트<span class="count">${wrong.length}</span>
      </button>
      <button class="tab ${state.tab === "settings" ? "active" : ""}" data-tab="settings">설정</button>
    </nav>
  `;
}

function renderQuizCard() {
  if (!state.current) {
    const reason = state.mode === "wrong-only"
      ? "선택한 급수의 오답이 없습니다."
      : (state.selectedLevels.length === 0
          ? "급수를 하나 이상 선택해 주세요."
          : "단어 데이터가 비어 있습니다.");
    return `
      <div class="empty">
        <span class="em">·</span>${reason}
      </div>
    `;
  }

  const w = state.current;
  const wrongRecord = state._wrongMap?.get(w.id);

  const choicesHtml = state.choices.map((c, i) => {
    const isCorrect = c.word.id === w.id;
    const isPicked = state.selectedIdx === i;
    let cls = "choice";
    if (state.answered) {
      if (isCorrect) cls += " correct";
      else if (isPicked) cls += " wrong";
      else cls += " dim";
    }
    const letter = String.fromCharCode(65 + i);
    return `
      <button class="${cls}" data-choice="${i}" ${state.answered ? "disabled" : ""}>
        <span class="letter">${letter}</span>${escapeHtml(c.def)}
      </button>
    `;
  }).join("");

  const revealHtml = state.answered ? renderReveal(w) : "";
  const pinyin = state.defData?.pinyin || "";

  return `
    <div class="card">
      <div class="eyebrow">
        <span class="seq">№ ${String(w.id).padStart(5, "0")}</span>
        <span class="lvl">${escapeHtml(w.lz)}</span>
      </div>
      <h1 class="word">${escapeHtml(w.w)}</h1>
      <div class="word-pinyin ${state.answered ? "visible" : ""}">${escapeHtml(pinyin || w.p)}</div>
      <div class="word-meta">
        중국어 → 한국어 의미 5지선다
        ${w.c ? `<span class="pos">${escapeHtml(w.c)}</span>` : ""}
        ${wrongRecord ? `<span class="wrong-badge">오답 ${wrongRecord.wrongCount}회</span>` : ""}
      </div>
      <div class="choices">${choicesHtml}</div>
      ${revealHtml}
    </div>
  `;
}

function renderReveal(w) {
  const def = state.defData;
  const ex = state.exData;

  // Definitions section (CC-CEDICT)
  let defHtml = "";
  if (state.defLoading) {
    defHtml = `
      <div class="reveal-section">
        <div class="reveal-label">영영 정의 · definition</div>
        <div class="loading-line">CC-CEDICT 조회 중</div>
      </div>`;
  } else if (def && !def.empty && def.defs.length > 0) {
    const defItems = def.defs.map((d) => `<li>${escapeHtml(d)}</li>`).join("");
    const classifiersHtml = (def.classifiers && def.classifiers.length)
      ? `<div class="syn" style="margin-top:6px; font-size:12px;">양사: ${def.classifiers.map(escapeHtml).join(", ")}</div>`
      : "";
    const tradHtml = def.traditional && def.traditional !== w.w
      ? `<div class="syn" style="margin-top:6px; font-size:12px;">번체: ${escapeHtml(def.traditional)}</div>`
      : "";
    defHtml = `
      <div class="reveal-section">
        <div class="reveal-label">
          <span>영영 정의 · definition</span>
          <span class="src">CC-CEDICT</span>
        </div>
        <div class="reveal-defs"><ol>${defItems}</ol></div>
        ${classifiersHtml}
        ${tradHtml}
      </div>`;
  } else {
    defHtml = `
      <div class="reveal-section">
        <div class="reveal-label">영영 정의 · definition</div>
        <div class="reveal-defs muted">${escapeHtml(def?.source || "사전 항목을 찾지 못했습니다")}</div>
      </div>`;
  }

  // Examples (Tatoeba)
  let exHtml = "";
  if (state.exLoading) {
    exHtml = `
      <div class="reveal-section">
        <div class="reveal-label">예문 · examples</div>
        <div class="loading-line">Tatoeba에서 예문 가져오는 중</div>
      </div>`;
  } else if (ex && !ex.empty && ex.pairs.length > 0) {
    const items = ex.pairs.slice(0, 3).map(([zh, en]) => `
      <li>
        <div class="ex-zh">${zh}</div>
        <div class="ex-en">${en}</div>
      </li>`).join("");
    exHtml = `
      <div class="reveal-section">
        <div class="reveal-label">
          <span>예문 · examples</span>
          <span class="src">Tatoeba · CC BY 2.0 FR</span>
        </div>
        <ul class="examples">${items}</ul>
      </div>`;
  } else if (ex) {
    exHtml = `
      <div class="reveal-section">
        <div class="reveal-label">예문 · examples</div>
        <div class="reveal-defs muted" style="font-size:13px;">${escapeHtml(ex.source || "예문을 찾지 못했습니다")}</div>
      </div>`;
  }

  return `
    <div class="reveal">
      ${defHtml}
      ${exHtml}
    </div>
  `;
}

function renderActions() {
  const showNext = state.answered;
  return `
    <div class="actions">
      <div class="actions-inner">
        <button class="btn ghost" id="skip-btn">${state.answered ? "건너뛰기" : "넘기기"}</button>
        <button class="btn primary" id="next-btn" ${!state.current ? "disabled" : ""}>
          ${showNext ? "다음 단어 →" : "패스 →"}
        </button>
      </div>
    </div>
  `;
}

async function renderQuizTab() {
  const wrong = await getAllWrong();
  state._wrongMap = new Map(wrong.map((w) => [w.id, w]));

  // Level chip counts
  const counts = {};
  for (const w of WORDS) counts[w.l] = (counts[w.l] || 0) + 1;

  const levelChips = LEVELS.map((l) => {
    const on = state.selectedLevels.includes(l.code);
    return `<button class="level-chip ${on ? "on" : ""}" data-level="${l.code}">
      ${l.name}<span class="lvl-cnt">${counts[l.code] || 0}</span>
    </button>`;
  }).join("");

  const modeRow = `
    <div class="mode-row">
      <button class="mode-chip ${state.mode === "all" ? "on" : ""}" data-mode="all">전체</button>
      <button class="mode-chip ${state.mode === "wrong-only" ? "on" : ""}" data-mode="wrong-only">오답만</button>
    </div>
  `;
  const levelRow = `<div class="level-row">${levelChips}</div>`;

  return modeRow + levelRow + renderQuizCard() + renderActions();
}

async function renderWrongTab() {
  const wrong = await getAllWrong();
  wrong.sort((a, b) => b.wrongCount - a.wrongCount || b.lastWrongAt - a.lastWrongAt);
  const stats = getSessionStats();

  const statsBlock = `
    <div class="stats-grid">
      <div class="stat"><div class="stat-val">${wrong.length}</div><div class="stat-lbl">오답 단어</div></div>
      <div class="stat"><div class="stat-val">${stats.correct}</div><div class="stat-lbl">맞춤</div></div>
      <div class="stat"><div class="stat-val">${stats.seen}</div><div class="stat-lbl">푼 문제</div></div>
    </div>
  `;

  if (wrong.length === 0) {
    return statsBlock + `
      <div class="empty">
        <span class="em">·</span>
        아직 오답이 없습니다.
      </div>
    `;
  }

  // Group counts by level for the wrong list
  const listHtml = wrong.map((w, i) => `
    <li class="wrong-item">
      <span class="wrong-num">${String(i + 1).padStart(2, "0")}</span>
      <span class="wrong-lvl">${escapeHtml(w.lz || levelName(w.l))}</span>
      <span class="wrong-word">
        <span class="wrong-han">${escapeHtml(w.w)}</span>
        <span class="wrong-pinyin">${escapeHtml(w.p)}</span>
      </span>
      <span class="wrong-count">×${w.wrongCount}</span>
      <button class="wrong-remove" data-remove="${w.id}" title="삭제">×</button>
    </li>
  `).join("");

  const reviewBtn = `
    <button class="btn primary" id="review-btn" style="width: 100%; margin-bottom: 18px;">
      오답만 모아 복습하기 →
    </button>
  `;

  return statsBlock + reviewBtn + `<ul class="wrong-list">${listHtml}</ul>`;
}

async function renderSettingsTab() {
  const proxy = (await getMeta("tatoeba_proxy")) || "";
  return `
    <div class="settings-section">
      <h3>사전 데이터</h3>
      <p>CC-CEDICT 기반 사전 정의가 IndexedDB에 캐싱되어 있습니다. 데이터 출처에 업데이트가 있으면 다시 받을 수 있어요.</p>
      <button class="btn ghost" id="redownload-btn">사전 다시 받기</button>
    </div>

    <div class="settings-section">
      <h3>예문 출처 (Tatoeba 프록시)</h3>
      <p>Tatoeba 공식 API는 브라우저 직접 호출 시 CORS로 막혀서, 기본값은 공개 미러(<code>tatoeba.elnu.com</code>)를 사용합니다. 더 안정적인 방법은 자기 Cloudflare Worker를 띄우는 것 (README 참고).</p>
      <p>현재: <code>${escapeHtml(proxy || "tatoeba.elnu.com (기본값)")}</code></p>
      <input type="text" id="proxy-input"
        placeholder="https://your-worker.workers.dev"
        value="${escapeHtml(proxy)}"
        style="width:100%; padding:10px 12px; border:1px solid var(--rule); border-radius:4px; font-family:var(--font-mono); font-size:12px; background:var(--paper-2); margin-bottom:8px;" />
      <button class="btn ghost" id="save-proxy-btn">저장</button>
      <button class="btn ghost" id="clear-proxy-btn" style="margin-left:6px;">기본값으로</button>
    </div>

    <div class="settings-section">
      <h3>세션 통계 초기화</h3>
      <p>맞춘/푼 문제 카운트만 0으로 되돌립니다. 오답 단어는 유지됩니다.</p>
      <button class="btn ghost" id="reset-stats-btn">통계 초기화</button>
    </div>

    <div class="settings-section">
      <h3>오답 단어 전체 삭제</h3>
      <p>오답노트의 모든 단어와 횟수를 영구 삭제합니다.</p>
      <button class="btn ghost" id="clear-wrong-btn">오답 전체 삭제</button>
    </div>

    <div class="settings-section">
      <h3>홈 화면에 추가</h3>
      <p>
        iOS Safari: 공유 → 홈 화면에 추가<br>
        Android Chrome: 메뉴 → 앱 설치 / 홈 화면에 추가<br>
        데스크톱: 주소창 오른쪽 설치 아이콘
      </p>
    </div>

    <div class="settings-section">
      <h3>정보</h3>
      <p>
        총 ${WORDS.length.toLocaleString()}개 단어 · 1급~高等 전체<br>
        데이터는 모두 로컬(IndexedDB)에 저장됩니다.<br><br>
        <strong>출처</strong><br>
        · 단어 목록: 사용자 제공 (HSK 1-9 词汇)<br>
        · 정의 · 병음: <a href="https://github.com/drkameleon/complete-hsk-vocabulary" target="_blank">complete-hsk-vocabulary</a> (MIT) / CC-CEDICT (CC BY-SA 4.0)<br>
        · 예문: <a href="https://tatoeba.org" target="_blank">Tatoeba</a> (CC BY 2.0 FR)
      </p>
    </div>
  `;
}

async function render() {
  let body = "";
  if (state.tab === "quiz") body = await renderQuizTab();
  else if (state.tab === "wrong") body = await renderWrongTab();
  else if (state.tab === "settings") body = await renderSettingsTab();
  appEl.innerHTML = renderHeader() + (await renderTabs()) + body;
  bindEvents();
}

function bindEvents() {
  appEl.querySelectorAll(".tab").forEach((el) => {
    el.addEventListener("click", () => {
      state.tab = el.dataset.tab;
      render();
    });
  });

  appEl.querySelectorAll(".mode-chip").forEach((el) => {
    el.addEventListener("click", async () => {
      const m = el.dataset.mode;
      if (m === state.mode) return;
      state.mode = m;
      await pickNext();
      render();
    });
  });

  appEl.querySelectorAll(".level-chip").forEach((el) => {
    el.addEventListener("click", async () => {
      const code = el.dataset.level;
      const idx = state.selectedLevels.indexOf(code);
      if (idx >= 0) state.selectedLevels.splice(idx, 1);
      else state.selectedLevels.push(code);
      await setSelectedLevels(state.selectedLevels);
      await pickNext();
      render();
    });
  });

  appEl.querySelectorAll(".choice").forEach((el) => {
    el.addEventListener("click", () => {
      onSelect(parseInt(el.dataset.choice, 10));
    });
  });

  const nextBtn = document.getElementById("next-btn");
  if (nextBtn) nextBtn.addEventListener("click", nextQuestion);
  const skipBtn = document.getElementById("skip-btn");
  if (skipBtn) skipBtn.addEventListener("click", nextQuestion);

  appEl.querySelectorAll("[data-remove]").forEach((el) => {
    el.addEventListener("click", async () => {
      await removeWrong(parseInt(el.dataset.remove, 10));
      render();
    });
  });
  const reviewBtn = document.getElementById("review-btn");
  if (reviewBtn) reviewBtn.addEventListener("click", async () => {
    state.mode = "wrong-only";
    state.tab = "quiz";
    await pickNext();
    render();
  });

  const resetStatsBtn = document.getElementById("reset-stats-btn");
  if (resetStatsBtn) resetStatsBtn.addEventListener("click", () => {
    if (confirm("세션 통계를 초기화할까요?")) {
      resetSessionStats();
      render();
    }
  });
  const clearWrongBtn = document.getElementById("clear-wrong-btn");
  if (clearWrongBtn) clearWrongBtn.addEventListener("click", async () => {
    if (confirm("오답 단어를 모두 삭제할까요? 되돌릴 수 없습니다.")) {
      await clearWrong();
      render();
    }
  });
  const redownloadBtn = document.getElementById("redownload-btn");
  if (redownloadBtn) redownloadBtn.addEventListener("click", async () => {
    if (!confirm("사전 데이터를 다시 받을까요? 인터넷 연결 필요.")) return;
    defCache.clear();
    await runBootstrapUI(true);
  });

  const saveProxyBtn = document.getElementById("save-proxy-btn");
  if (saveProxyBtn) saveProxyBtn.addEventListener("click", async () => {
    const v = document.getElementById("proxy-input").value.trim();
    await setMeta("tatoeba_proxy", v);
    flash(v ? "프록시 저장됨" : "기본값 사용");
    render();
  });
  const clearProxyBtn = document.getElementById("clear-proxy-btn");
  if (clearProxyBtn) clearProxyBtn.addEventListener("click", async () => {
    await setMeta("tatoeba_proxy", "");
    flash("기본값으로 되돌림");
    render();
  });
}

// ---- boot / bootstrap UI ----

function renderBootScreen({ pct = 0, msg = "", error = null }) {
  appEl.innerHTML = `
    <header class="hdr">
      <div class="hdr-title">词汇 <span class="seal">HSK</span></div>
    </header>
    <div class="boot">
      <div class="boot-mark">字</div>
      <div class="boot-title">사전 데이터 준비 중</div>
      <div class="boot-msg">
        CC-CEDICT 기반 사전 정의를 한 번만 받습니다.<br>
        이후로는 인터넷 없이도 작동해요. (약 6–8MB)
      </div>
      <div class="boot-progress"><div class="boot-bar" style="width:${pct}%"></div></div>
      <div class="boot-pct">${pct}% · ${escapeHtml(msg)}</div>
      ${error ? `<div class="boot-error">${escapeHtml(error)}</div>
        <div style="margin-top:12px;"><button class="btn primary" id="retry-btn" style="padding:10px 24px;">다시 시도</button></div>` : ""}
    </div>
  `;
  if (error) {
    document.getElementById("retry-btn")?.addEventListener("click", () => runBootstrapUI(true));
  }
}

async function runBootstrapUI(force = false) {
  renderBootScreen({ pct: 0, msg: "시작 중" });
  try {
    if (force) {
      await redownload((p) => renderBootScreen(p));
    } else {
      await bootstrap((p) => renderBootScreen(p));
    }
    // Done — go to main
    await pickNext();
    render();
  } catch (e) {
    console.error(e);
    renderBootScreen({ pct: 0, msg: "오류", error: e.message || String(e) });
  }
}

// ---- main ----
async function boot() {
  const res = await fetch("words.json");
  WORDS = await res.json();

  // restore selected levels
  state.selectedLevels = await getSelectedLevels();

  // service worker
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch((e) => console.warn("SW:", e));
  }

  if (await isBootstrapped()) {
    await pickNext();
    render();
  } else {
    runBootstrapUI(false);
  }
}

boot();
