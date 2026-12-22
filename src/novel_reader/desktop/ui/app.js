(() => {
  "use strict";

  const ZH_LABELS = {
    s2twp: "繁簡: 台灣慣用",
    s2t: "繁簡: 標準繁體",
    t2s: "繁簡: 簡體中文",
    none: "繁簡: 保持原文",
  };
  const ZH_ORDER = ["s2twp", "s2t", "t2s", "none"];

  const state = {
    books: [],
    activeBook: null,
    chapters: [],
    chapter: null,
    settings: {
      font_size: 15,
      line_height: 1.72,
      desktop_width: "claude",
      desktop_indent: 0,
      desktop_font: "claude-sans",
      claude_style: "rich",
      claude_stream: "normal",
      claude_think_sec: 5.0,
      toc_disguise: false,
      disguise_prompt: true,
      disguise_input: true,
      seamless_next: true,
      paragraph_spacing: 1,
      zh_convert: "s2twp",
      theme: "eyecare",
      left_sidebar_width: 268,
      right_sidebar_width: 260,
    },
    bossMode: false,
    activePanel: "toc",
    tocSearchMode: "title",
    bookUpdates: {},
    prefetchTimer: null,
    scrollTimer: null,
    seamlessPrimed: false,
    seamlessPrimedAt: 0,
    seamlessPrimeTimer: null,
    seamlessCooldownUntil: 0,
    seamlessTyping: false,
    seamlessTypeRunId: 0,
    seamlessTypeTimer: null,
    composerDisguise: {
      target: "",
      pos: 0,
      bypass: false,
      composing: false,
      autoTyping: false,
      autoRunId: 0,
      autoTimer: null,
    },
    lastUserPrompt: "",
    lastWorkPromptIdx: -1,
    lastBossViewIdx: -1,
    disguise: {},
    chapterTemplates: {},
    currentChapterKey: null,
    lastTemplateId: null,
    stream: {
      runId: 0,
      timer: null,
      thinkInterval: null,
      active: false,
      flush: null,
    },
  };

  const DEFAULT_THINKING_STEPS = [
    [
      "先確認目前模組的相依關係與資料流向。",
      "比對前次修改範圍，篩選需要補充說明的關鍵點。",
      "檢查呼叫端是否已涵蓋所有回傳狀態與錯誤碼。",
      "對照單元測試案例，確認邊界條件與相容性。",
      "整理成條列重點與可直接閱讀的結構。",
    ],
    [
      "檢查設定檔預設值與邊界條件是否一致。",
      "對照現有執行紀錄，排除重複與雜訊訊息。",
      "追蹤非同步任務與計時器的清除時機。",
      "確認狀態持久化欄位與舊版資料相容。",
      "彙整目前狀態與後續建議步驟。",
    ],
    [
      "快速掃描相關檔案位置與函式呼叫順序。",
      "驗證幾個容易遺漏的例外處理分支。",
      "比對介面狀態切換時是否有遺留暫存欄位。",
      "評估不同參數組合下的輸出格式穩定度。",
      "準備分段輸出完整摘要與對照表。",
    ],
    [
      "確認目前分支與前一個穩定版本的差異範圍。",
      "整理關鍵變更項目與受影響的模組清單。",
      "逐項核對設定選項名稱與預設行為說明。",
      "排除與本輪目標無關的暫時性改動紀錄。",
      "依照閱讀順序組織最終回覆內容。",
    ],
  ];

  function pickThinkingSteps() {
    const custom = state.disguise && state.disguise.thinking_steps;
    const pool = Array.isArray(custom) && custom.length > 0 ? custom : DEFAULT_THINKING_STEPS;
    const picked = pool[Math.floor(Math.random() * pool.length)];
    return Array.isArray(picked) ? picked.map((s) => String(s)) : DEFAULT_THINKING_STEPS[0];
  }

  function formatThoughtLabel(ms) {
    return `Thought for ${Math.max(0.4, ms / 1000).toFixed(1)}s`;
  }

  const DEFAULT_WORK_PROMPTS = [
    "幫我再確認下一個模組的狀態",
    "繼續往下查這段 log 的細節",
    "把剩餘工單一併整理出來",
    "確認一下這個分支的改動範圍",
    "幫我比對最新版和前版的差異",
    "這幾個測試案例再幫我過一遍",
    "把待處理的項目依優先度排一下",
    "幫我檢查設定檔預設值有沒有漏掉",
  ];

  const DEFAULT_TOC_GROUPS = [
    {
      group: "core-api",
      items: [
        "API 限流策略與重試機制",
        "快取失效條件與壓測報告",
        "多語系文案同步檢查",
      ],
    },
    {
      group: "sync-worker",
      items: [
        "背景排程重試與逾時排查",
        "事件佇列消費順序確認",
        "設定遷移腳本與版本相容",
      ],
    },
    {
      group: "web-client",
      items: [
        "TopBar 狀態顯示邏輯確認",
        "表格匯出格式與編碼檢查",
        "CI Pipeline 測試覆蓋率整理",
      ],
    },
  ];

  const DEFAULT_BOSS_VIEWS = [
    {
      title: "版號與功能確認",
      bullets: [
        "全部分支 `SYNC / CACHE_POLICY / retry_backoff` → 零命中",
        "Issue Graph 查 `API-204` 的關聯物件，沒有任何開啟中的 Pull Request",
      ],
      lead_paragraphs: [
        "查過 `src/workers/sync_job.py` 的最新 commit 還是 `a1b2c3d (CORE-108)`。",
      ],
      sections: [
        {
          title: "版本號尚未更新",
          paragraphs: [
            "`API-205` 的文件寫「Service v2.4.2 之後的版本」，但 repo 裡**沒有任何 commit 把版號更新成 `2.4.2`**，`origin/main` 的 `pyproject.toml` 還是 `version = \"2.4.1\"`。",
            "而 `dist/` 底下有 `core_api-2.4.2-py3-none-any.whl`，昨天下午產出的建置檔。",
          ],
        },
        {
          title: "結論",
          paragraphs: [
            "Alex 確實改完了而且跑過整合測試 — 套件檔在、變更紀錄寫得很完整 — **但這三個 commit 還沒 push 上遠端倉庫**。程式碼目前只存在本地工作區。",
            "要讓這些變更合進來，得請 Alex 把 `feat/cache-v2` 分支推上去（或確認是不是推到別的 fork / remote 了）。",
          ],
        },
      ],
      prompt: "要我在這三張工單留言提醒 commit 還沒推上來嗎？ ›",
      user_reply: "我自己跟他說",
      pills: ["Ran a command (1 failed) ›", "Added to memory ›"],
      followup_paragraphs: [
        "好，那就交給你跟他說。",
        "我把這個檢查步驟記下來了 —— 以後再被問到「某功能做了沒」，我會在 git 查無結果時多查 `dist/` 建置紀錄和團隊 Wiki 變更日誌再下結論，不會直接判斷「沒實作」。",
      ],
    },
    {
      title: "連線池記憶體峰值排查",
      bullets: [
        "Profiling 追蹤 `session_pool.py:142` 在高併發重試後未正確釋放 idle socket。",
        "`CACHE-309` 壓測時 RSS 記憶體於 15 分鐘內線性上升 38%。",
      ],
      lead_paragraphs: [
        "問題根因是 retry middleware 在 `TimeoutError` 分支提前 return，跳過了 `finally` 的 `conn.close()`。",
      ],
      sections: [
        {
          title: "修正方向",
          paragraphs: [
            "改用 `async with pool.acquire() as conn:` 確保例外路徑也會歸還連線，重新壓測 10,000 req 後記憶體穩定在 92 MB。",
          ],
        },
      ],
      prompt: "要我順便補一個 regression test 驗證連線釋放嗎？ ›",
      user_reply: "好，補在 tests/test_pool.py",
      pills: ["Ran pytest suite (18 passed) ›", "Added to memory ›"],
      followup_paragraphs: [
        "已新增測試案例，目前整套單元與壓力測試皆為通過狀態。",
      ],
    },
    {
      title: "CI Pipeline 與狀態矩陣確認",
      bullets: [
        "檢查 `state_api.py:65` 與 `TopBar.tsx:88`，目前僅實作 `CONNECTED` 與 `RECONNECTING` 兩種樣式。",
        "`Connecting` 狀態在後端 enum 尚未定義，前端預設先維持隱藏。",
      ],
      lead_paragraphs: [
        "確認設計稿的 4 種連線徽章中，有 2 種對應到現有狀態事件，其餘 2 種屬於預留擴充。",
      ],
      sections: [
        {
          title: "下一步建議",
          paragraphs: [
            "若這輪 Sprint 需要顯示離線紅叉圖示，只要在 `TopBar.tsx:88` 補上 `STATUS_DISCONNECTED` 分支並指定 `badge-offline.svg` 即可。",
          ],
        },
      ],
      prompt: "需要先開一張 UI 子單追蹤缺少的 SVG 圖示嗎？ ›",
      user_reply: "我先跟設計確認圖檔版本",
      pills: ["Ran 4 commands (1 failed) ›"],
      followup_paragraphs: [
        "沒問題，確認完圖檔名稱再跟我說，我直接幫你補進設定對應表。",
      ],
    },
  ];

  const CLAUDE_TEMPLATE_IDS = [
    "jira-report",
    "root-cause",
    "code-walkthrough",
    "spec-table",
    "review-diff",
    "tool-trace",
    "status-matrix",
  ];

  const el = (id) => document.getElementById(id);

  function showToast(msg, duration = 2600) {
    if (!msg) return;
    const t = el("toast");
    t.textContent = msg;
    t.classList.remove("hidden");
    clearTimeout(t._timer);
    t._timer = setTimeout(() => t.classList.add("hidden"), duration);
  }

  async function apiCall(method, ...args) {
    if (!window.pywebview || !window.pywebview.api) {
      showToast("尚未連接到後端服務");
      return null;
    }
    return await window.pywebview.api[method](...args);
  }

  function switchLeftPanel(name) {
    state.activePanel = name;
    document.querySelectorAll(".side-nav-item[data-panel]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.panel === name);
    });
    ["toc", "bookshelf", "search", "settings"].forEach((p) => {
      const sec = el(`panel-${p}`);
      if (sec) sec.classList.toggle("hidden", p !== name);
    });
    const drawer = el("side-more-drawer");
    if (drawer) drawer.classList.add("hidden");
    if (name === "search") {
      setTimeout(() => el("side-search-input").focus(), 40);
    }
  }

  function applyParagraphNodeMetrics(p) {
    const s = state.settings;
    const fontSize = s.font_size || 15;
    const indentPx = (s.desktop_indent ?? 0) * fontSize;
    const spaceEm = (s.paragraph_spacing ?? 1) * 0.62;
    p.style.textIndent = indentPx > 0 ? `${indentPx}px` : "0";
    p.style.marginBottom = `${spaceEm}em`;
  }

  function applyBodyParagraphMetrics(bodyEl) {
    const s = state.settings;
    const fontSize = s.font_size || 15;
    bodyEl.style.fontSize = `${fontSize}px`;
    bodyEl.style.lineHeight = String(s.line_height || 1.72);
    bodyEl.querySelectorAll("p").forEach(applyParagraphNodeMetrics);
  }

  function applySettingsToDom() {
    const s = state.settings;
    document.body.className = `theme-${s.theme || "eyecare"}`;

    document.documentElement.style.setProperty(
      "--left-sidebar-w",
      `${s.left_sidebar_width || 268}px`
    );
    document.documentElement.style.setProperty(
      "--right-sidebar-w",
      `${s.right_sidebar_width || 260}px`
    );

    const widthCls = `width-${s.desktop_width || "claude"}`;
    const fontCls = `font-${s.desktop_font || "claude-sans"}`;
    ["reading-view", "boss-view", "composer-inner"].forEach((targetId) => {
      const node = el(targetId);
      if (!node) return;
      node.classList.remove("width-claude", "width-full", "width-wide", "width-medium");
      node.classList.add(widthCls);
      if (targetId !== "composer-inner") {
        node.classList.remove("font-claude-sans", "font-claude-serif", "font-system");
        node.classList.add(fontCls);
      }
    });

    const readingView = el("reading-view");
    if (readingView) {
      readingView.querySelectorAll(".chapter-body").forEach(applyBodyParagraphMetrics);
    } else {
      applyBodyParagraphMetrics(el("chapter-body"));
    }

    const fontSize = s.font_size || 15;
    el("set-font-size").value = fontSize;
    el("val-font-size").textContent = `${fontSize}px`;
    el("set-line-height").value = s.line_height || 1.72;
    el("val-line-height").textContent = String(s.line_height || 1.72);
    el("set-desktop-width").value = s.desktop_width || "claude";
    el("set-desktop-font").value = s.desktop_font || "claude-sans";
    el("set-claude-style").value = s.claude_style || "rich";
    el("set-claude-stream").value = s.claude_stream || "normal";
    const thinkSec = Number(s.claude_think_sec ?? 5.0);
    if (el("set-claude-think")) el("set-claude-think").value = String(thinkSec);
    if (el("val-claude-think")) {
      el("val-claude-think").textContent = thinkSec <= 0 ? "關閉" : `${thinkSec.toFixed(1)}s`;
    }
    if (el("set-toc-disguise")) el("set-toc-disguise").value = String(Boolean(s.toc_disguise));
    if (el("set-disguise-prompt")) {
      el("set-disguise-prompt").value = String(s.disguise_prompt !== false);
    }
    if (el("set-disguise-input")) {
      el("set-disguise-input").value = String(s.disguise_input !== false);
    }
    if (el("set-seamless-next")) {
      el("set-seamless-next").value = String(s.seamless_next !== false);
    }
    updateComposerPlaceholder();
    if (el("btn-toc-disguise")) {
      el("btn-toc-disguise").classList.toggle("active", Boolean(s.toc_disguise));
    }
    if (el("btn-footer-device")) {
      el("btn-footer-device").classList.toggle("active", Boolean(s.toc_disguise));
    }
    el("set-indent").value = String(s.desktop_indent ?? 0);
    el("set-spacing").value = String(s.paragraph_spacing ?? 1);
    el("set-zh").value = s.zh_convert || "s2twp";
    el("set-theme").value = s.theme || "eyecare";

    el("btn-quick-zh").textContent = ZH_LABELS[s.zh_convert] || "繁簡切換";
  }

  function cancelActiveStream(flush = false) {
    state.stream.runId += 1;
    if (state.stream.timer !== null) {
      clearTimeout(state.stream.timer);
      state.stream.timer = null;
    }
    if (state.stream.thinkInterval !== null) {
      clearInterval(state.stream.thinkInterval);
      state.stream.thinkInterval = null;
    }
    const metaPill = el("chapter-meta-pill");
    if (metaPill) {
      metaPill.classList.remove("is-thinking", "trace-open");
    }
    if (!flush && el("thinking-trace-box")) {
      el("thinking-trace-box").classList.add("hidden");
    }
    const readingView = el("reading-view");
    if (readingView) {
      readingView.querySelectorAll(".claude-stream-cursor").forEach((c) => c.remove());
    }
    if (el("stream-dot")) el("stream-dot").classList.add("hidden");
    if (el("btn-stream-skip")) el("btn-stream-skip").classList.add("hidden");
    if (state.chapter && el("chapter-nav-footer")) {
      el("chapter-nav-footer").classList.remove("hidden");
    }

    const flushFn = state.stream.flush;
    state.stream.active = false;
    state.stream.flush = null;
    if (flush && typeof flushFn === "function") {
      flushFn();
    }
  }

  function streamRenderChapter(bodyEl, ch, styleMode, streamMode, finalMetaText) {
    const PROFILES = {
      normal: { minChars: 5, maxChars: 11, tickMs: 24, blockPauseMs: 65, tableRowMs: 65 },
      fast: { minChars: 16, maxChars: 28, tickMs: 16, blockPauseMs: 28, tableRowMs: 30 },
      slow: { minChars: 2, maxChars: 5, tickMs: 34, blockPauseMs: 95, tableRowMs: 95 },
    };
    const profile = PROFILES[streamMode] || PROFILES.normal;
    const baseThinkSec = Number(state.settings.claude_think_sec ?? 5.0);
    const useThinking = baseThinkSec > 0 && styleMode !== "plain";
    const thinkDurationMs = useThinking
      ? Math.max(400, Math.round(baseThinkSec * 1000 * (0.75 + Math.random() * 0.5)))
      : 0;
    const thinkStartedAt = performance.now();
    const thoughtLines = useThinking ? pickThinkingSteps() : [];
    const runId = ++state.stream.runId;
    state.stream.active = true;

    const tempDiv = document.createElement("div");
    renderClaudeFormattedBody(tempDiv, ch, styleMode);

    const titleEl = el("chapter-title");
    const metaEl = el("chapter-meta-text");
    const metaPill = el("chapter-meta-pill");
    const traceEl = el("thinking-trace-box");
    const footerEl = el("chapter-nav-footer");

    const fillAllThoughtLines = () => {
      if (!traceEl) return;
      traceEl.innerHTML = "";
      for (const line of thoughtLines) {
        const div = document.createElement("div");
        div.className = "thinking-trace-line";
        div.textContent = line;
        traceEl.appendChild(div);
      }
    };

    const stopThinkingPhase = () => {
      if (state.stream.thinkInterval !== null) {
        clearInterval(state.stream.thinkInterval);
        state.stream.thinkInterval = null;
      }
      if (metaPill) metaPill.classList.remove("is-thinking", "trace-open");
      if (traceEl) {
        if (thoughtLines.length > 0 && traceEl.children.length < thoughtLines.length) {
          fillAllThoughtLines();
        }
        traceEl.classList.add("hidden");
      }
    };

    let thoughtDoneLabel = finalMetaText;

    state.stream.flush = () => {
      stopThinkingPhase();
      el("chapter-title").textContent = ch.title;
      renderClaudeFormattedBody(bodyEl, ch, styleMode);
      metaEl.textContent = useThinking
        ? formatThoughtLabel(performance.now() - thinkStartedAt)
        : finalMetaText;
      metaEl.title = finalMetaText;
      el("chapter-nav-footer").classList.remove("hidden");
      updateSeamlessHintVisibility();
      applySettingsToDom();
    };

    titleEl.textContent = "";
    bodyEl.innerHTML = "";
    footerEl.classList.add("hidden");
    el("stream-dot").classList.remove("hidden");
    el("btn-stream-skip").classList.remove("hidden");
    metaEl.title = finalMetaText;
    metaEl.textContent = useThinking ? "Thinking… 0.0s" : finalMetaText;
    if (metaPill) {
      metaPill.classList.toggle("is-thinking", useThinking);
      metaPill.classList.toggle("trace-open", thoughtLines.length > 0);
    }
    if (traceEl) {
      traceEl.innerHTML = "";
      traceEl.classList.toggle("hidden", thoughtLines.length === 0);
    }

    let appendedLines = 0;
    const appendTraceStep = (elapsed) => {
      if (!traceEl || !thoughtLines.length) return;
      const n = thoughtLines.length;
      const targetCount =
        n <= 1
          ? n
          : Math.min(n, 1 + Math.floor((elapsed / Math.max(1, thinkDurationMs * 0.85)) * (n - 1)));
      while (appendedLines < targetCount) {
        const div = document.createElement("div");
        div.className = "thinking-trace-line";
        div.textContent = thoughtLines[appendedLines++];
        traceEl.appendChild(div);
      }
    };
    const isCancelled = () => state.stream.runId !== runId;
    if (useThinking) {
      appendTraceStep(0);
      state.stream.thinkInterval = setInterval(() => {
        if (isCancelled()) {
          clearInterval(state.stream.thinkInterval);
          state.stream.thinkInterval = null;
          return;
        }
        const elapsed = performance.now() - thinkStartedAt;
        metaEl.textContent = `Thinking… ${(elapsed / 1000).toFixed(1)}s`;
        appendTraceStep(elapsed);
      }, 100);
    }

    const schedule = (fn, delay) => {
      state.stream.timer = setTimeout(() => {
        state.stream.timer = null;
        if (!isCancelled()) fn();
      }, delay);
    };
    const nextStepSize = () =>
      profile.minChars + Math.floor(Math.random() * (profile.maxChars - profile.minChars + 1));

    const cursor = document.createElement("span");
    cursor.className = "claude-stream-cursor";

    const finishStream = () => {
      if (isCancelled()) return;
      cursor.remove();
      el("stream-dot").classList.add("hidden");
      el("btn-stream-skip").classList.add("hidden");
      metaEl.textContent = thoughtDoneLabel;
      footerEl.classList.remove("hidden");
      state.stream.active = false;
      state.stream.flush = null;
      updateSeamlessHintVisibility();
    };

    // Build flat queue of blocks from tempDiv
    const queue = [];
    for (const node of Array.from(tempDiv.childNodes)) {
      if (node.nodeType !== Node.ELEMENT_NODE) continue;
      if (node.classList.contains("claude-table-wrap")) {
        queue.push({ kind: "table", sourceEl: node });
      } else if (node.classList.contains("claude-code-block")) {
        queue.push({ kind: "code-block", sourceEl: node });
      } else if (node.classList.contains("claude-tool-pill")) {
        queue.push({ kind: "tool-pill", sourceEl: node });
      } else if (node.classList.contains("claude-msg-actions")) {
        queue.push({ kind: "atomic-block", sourceEl: node });
      } else if (node.classList.contains("claude-blockquote")) {
        const quoteClone = node.cloneNode(false);
        queue.push({ kind: "mount-block", el: quoteClone });
        for (const innerP of Array.from(node.children)) {
          queue.push({
            kind: "inline",
            targetParent: quoteClone,
            sourceEl: innerP,
            isParagraph: false,
            isHeading: false,
            pauseAfter: profile.blockPauseMs,
          });
        }
      } else if (node.tagName === "UL" || node.tagName === "OL") {
        const listClone = node.cloneNode(false);
        queue.push({ kind: "mount-list", listEl: listClone });
        for (const li of Array.from(node.children)) {
          queue.push({
            kind: "inline",
            targetParent: listClone,
            sourceEl: li,
            isParagraph: false,
            isHeading: false,
            pauseAfter: profile.blockPauseMs,
          });
        }
      } else {
        queue.push({
          kind: "inline",
          targetParent: bodyEl,
          sourceEl: node,
          isParagraph: node.tagName === "P",
          isHeading: node.tagName === "H3",
          pauseAfter: profile.blockPauseMs,
        });
      }
    }

    let qIdx = 0;
    const runNextBlock = () => {
      if (isCancelled()) return;
      if (qIdx >= queue.length) {
        finishStream();
        return;
      }
      const item = queue[qIdx++];

      if (item.kind === "mount-list") {
        bodyEl.appendChild(item.listEl);
        runNextBlock();
        return;
      }

      if (item.kind === "mount-block") {
        bodyEl.appendChild(item.el);
        runNextBlock();
        return;
      }

      if (item.kind === "tool-pill") {
        const pillClone = item.sourceEl.cloneNode(true);
        pillClone.classList.add("stream-row-in");
        bodyEl.appendChild(pillClone);
        schedule(runNextBlock, Math.round(profile.blockPauseMs * 1.6));
        return;
      }

      if (item.kind === "atomic-block") {
        const blockClone = item.sourceEl.cloneNode(true);
        blockClone.classList.add("stream-row-in");
        bodyEl.appendChild(blockClone);
        schedule(runNextBlock, profile.blockPauseMs);
        return;
      }

      if (item.kind === "code-block") {
        const boxClone = item.sourceEl.cloneNode(false);
        const copyBadge = item.sourceEl.querySelector(".claude-code-copy");
        if (copyBadge) boxClone.appendChild(copyBadge.cloneNode(true));
        bodyEl.appendChild(boxClone);

        const lines = Array.from(item.sourceEl.querySelectorAll(".claude-code-line"));
        let lIdx = 0;
        const pumpCodeLine = () => {
          if (isCancelled()) return;
          if (lIdx >= lines.length) {
            schedule(runNextBlock, profile.blockPauseMs);
            return;
          }
          const lineClone = lines[lIdx++].cloneNode(true);
          lineClone.classList.add("stream-row-in");
          boxClone.appendChild(lineClone);
          schedule(pumpCodeLine, profile.tableRowMs);
        };
        pumpCodeLine();
        return;
      }

      if (item.kind === "table") {
        const wrapClone = item.sourceEl.cloneNode(false);
        const srcTable = item.sourceEl.querySelector("table");
        const tableClone = srcTable ? srcTable.cloneNode(false) : document.createElement("table");
        const srcThead = srcTable ? srcTable.querySelector("thead") : null;
        if (srcThead) tableClone.appendChild(srcThead.cloneNode(true));
        const tbodyClone = document.createElement("tbody");
        tableClone.appendChild(tbodyClone);
        wrapClone.appendChild(tableClone);
        bodyEl.appendChild(wrapClone);

        const rows = srcTable ? Array.from(srcTable.querySelectorAll("tbody tr")) : [];
        let rIdx = 0;
        const pumpRow = () => {
          if (isCancelled()) return;
          if (rIdx >= rows.length) {
            schedule(runNextBlock, profile.blockPauseMs);
            return;
          }
          const trClone = rows[rIdx++].cloneNode(true);
          trClone.classList.add("stream-row-in");
          tbodyClone.appendChild(trClone);
          schedule(pumpRow, profile.tableRowMs);
        };
        pumpRow();
        return;
      }

      // item.kind === "inline"
      const elClone = item.sourceEl.cloneNode(false);
      if (item.isParagraph) applyParagraphNodeMetrics(elClone);
      if (item.isHeading) elClone.classList.add("stream-row-in");
      elClone.appendChild(cursor);
      item.targetParent.appendChild(elClone);

      const inlineNodes = Array.from(item.sourceEl.childNodes);
      let cIdx = 0;

      const streamNextChild = () => {
        if (isCancelled()) return;
        if (cIdx >= inlineNodes.length) {
          cursor.remove();
          schedule(runNextBlock, item.pauseAfter);
          return;
        }
        const child = inlineNodes[cIdx++];
        if (child.nodeType === Node.TEXT_NODE) {
          const fullText = child.textContent || "";
          if (!fullText) {
            streamNextChild();
            return;
          }
          const tNode = document.createTextNode("");
          elClone.insertBefore(tNode, cursor);
          let pos = 0;
          const pumpText = () => {
            if (isCancelled()) return;
            const step = nextStepSize();
            pos = Math.min(fullText.length, pos + step);
            tNode.textContent = fullText.slice(0, pos);
            if (pos < fullText.length) {
              schedule(pumpText, profile.tickMs);
            } else {
              schedule(streamNextChild, profile.tickMs);
            }
          };
          pumpText();
          return;
        }

        if (child.nodeType === Node.ELEMENT_NODE && child.classList.contains("claude-bold")) {
          const fullText = child.textContent || "";
          const spanClone = child.cloneNode(false);
          const tNode = document.createTextNode("");
          spanClone.appendChild(tNode);
          elClone.insertBefore(spanClone, cursor);
          if (!fullText) {
            streamNextChild();
            return;
          }
          let pos = 0;
          const pumpBold = () => {
            if (isCancelled()) return;
            const step = nextStepSize();
            pos = Math.min(fullText.length, pos + step);
            tNode.textContent = fullText.slice(0, pos);
            if (pos < fullText.length) {
              schedule(pumpBold, profile.tickMs);
            } else {
              schedule(streamNextChild, profile.tickMs);
            }
          };
          pumpBold();
          return;
        }

        elClone.insertBefore(child.cloneNode(true), cursor);
        schedule(streamNextChild, Math.min(profile.tickMs, 18));
      };

      streamNextChild();
    };

    const startStreamingTitle = () => {
      if (isCancelled()) return;
      stopThinkingPhase();
      thoughtDoneLabel = useThinking
        ? formatThoughtLabel(performance.now() - thinkStartedAt)
        : finalMetaText;
      metaEl.textContent = thoughtDoneLabel;
      const fullTitle = ch.title || "";
      if (!fullTitle) {
        runNextBlock();
        return;
      }
      const titleText = document.createTextNode("");
      titleEl.appendChild(titleText);
      titleEl.appendChild(cursor);
      let pos = 0;
      const pumpTitle = () => {
        if (isCancelled()) return;
        const step = Math.max(2, Math.floor(nextStepSize() * 0.6));
        pos = Math.min(fullTitle.length, pos + step);
        titleText.textContent = fullTitle.slice(0, pos);
        if (pos < fullTitle.length) {
          schedule(pumpTitle, profile.tickMs);
        } else {
          cursor.remove();
          schedule(runNextBlock, profile.blockPauseMs);
        }
      };
      pumpTitle();
    };

    schedule(startStreamingTitle, thinkDurationMs);
  }

  function isAtReaderBottom(threshold = 24) {
    const scrollEl = el("reader-scroll");
    if (!scrollEl) return false;
    return scrollEl.scrollTop + scrollEl.clientHeight >= scrollEl.scrollHeight - threshold;
  }

  function hasNextChapterAvailable() {
    if (!state.chapter) return false;
    return state.chapters.length > 0
      ? state.chapter.index + 1 < state.chapters.length
      : Boolean(state.chapter.next_url);
  }

  function resetSeamlessPrime() {
    state.seamlessPrimed = false;
    state.seamlessPrimedAt = 0;
    if (state.seamlessPrimeTimer !== null) {
      clearTimeout(state.seamlessPrimeTimer);
      state.seamlessPrimeTimer = null;
    }
    const hint = el("seamless-hint");
    if (hint) {
      hint.classList.remove("primed");
      hint.textContent = "已到底部 · 再向下滾動或按 Space 續讀下一章 ›";
    }
  }

  function updateSeamlessHintVisibility() {
    const hint = el("seamless-hint");
    if (!hint) return;
    const show =
      !state.bossMode &&
      !state.stream.active &&
      state.settings.seamless_next !== false &&
      hasNextChapterAvailable();
    hint.classList.toggle("hidden", !show);
  }

  function cancelSeamlessTyping(clearInput = true) {
    state.seamlessTypeRunId += 1;
    if (state.seamlessTypeTimer !== null) {
      clearTimeout(state.seamlessTypeTimer);
      state.seamlessTypeTimer = null;
    }
    state.seamlessTyping = false;
    const box = document.querySelector(".composer-box");
    if (box) box.classList.remove("sim-typing");
    const sendBtn = el("btn-composer-send");
    if (sendBtn) sendBtn.classList.remove("sim-sending");
    const inp = el("composer-input");
    if (clearInput && inp) inp.value = "";
  }

  function triggerSeamlessNextWithSimulatedChat() {
    if (
      state.seamlessTyping ||
      state.bossMode ||
      state.stream.active ||
      !hasNextChapterAvailable()
    ) {
      return;
    }
    resetSeamlessPrime();
    const promptText = pickWorkPrompt("下一章") || "繼續下一章";
    const inp = el("composer-input");
    const box = document.querySelector(".composer-box");
    const sendBtn = el("btn-composer-send");
    const hint = el("seamless-hint");

    state.seamlessTyping = true;
    const runId = ++state.seamlessTypeRunId;

    if (box) box.classList.add("sim-typing");
    if (hint) {
      hint.classList.remove("hidden");
      hint.classList.add("primed");
      hint.textContent = "模擬輸入對話中…";
    }
    if (inp) inp.value = "";

    let pos = 0;
    const typeNext = () => {
      if (state.seamlessTypeRunId !== runId) return;
      pos += 1;
      if (inp) inp.value = promptText.slice(0, pos);
      if (pos < promptText.length) {
        const delay = 28 + Math.floor(Math.random() * 24);
        state.seamlessTypeTimer = setTimeout(typeNext, delay);
        return;
      }
      state.seamlessTypeTimer = setTimeout(() => {
        if (state.seamlessTypeRunId !== runId) return;
        if (sendBtn) sendBtn.classList.add("sim-sending");
        state.seamlessTypeTimer = setTimeout(() => {
          if (state.seamlessTypeRunId !== runId) return;
          state.seamlessTypeTimer = null;
          state.seamlessTyping = false;
          if (inp) inp.value = "";
          if (box) box.classList.remove("sim-typing");
          if (sendBtn) sendBtn.classList.remove("sim-sending");
          state.seamlessCooldownUntil = Date.now() + 900;
          goNextChapter(true, promptText);
        }, 140);
      }, 130);
    };

    typeNext();
  }

  function renderChapter(options = {}) {
    cancelActiveStream(false);
    cancelSeamlessTyping(true);
    resetSeamlessPrime();

    const ch = state.chapter;
    const book = state.activeBook;
    const total = state.chapters.length;

    if (!ch) {
      el("topbar-title").textContent = state.bossMode
        ? (state.disguise.boss_title || "版號與功能確認")
        : "MoYuReader";
      el("chapter-nav-footer").classList.add("hidden");
      applySettingsToDom();
      return;
    }

    const idx = ch.index ?? 0;
    const bookTitle = book ? (book.display_title || book.title) : "單章閱讀";
    const disguiseChrome = state.bossMode || Boolean(state.settings.toc_disguise);
    const p = state.disguise || {};
    if (!state.bossMode) {
      if (disguiseChrome) {
        el("topbar-title").textContent = p.boss_title || "模組與版本確認";
        el("meta-book-text").textContent = p.repo_name || "core-api-service";
        el("meta-source-text").textContent = "Local";
        el("meta-branch-text").textContent = p.branch_name || "main";
      } else {
        el("topbar-title").textContent = `${ch.title} — ${bookTitle}`;
        el("meta-book-text").textContent = bookTitle;
        el("meta-source-text").textContent = book ? book.source : "Local";
        el("meta-branch-text").textContent = total > 0 ? `Ch ${idx + 1}/${total}` : "單章";
      }
    }

    const finalMetaText =
      `${ch.cached ? "Loaded from local cache" : "Fetched & cleaned ads"} · ${ch.paragraphs.length} paragraphs`;
    const echoRow = el("chat-echo-row");
    if (state.lastUserPrompt) {
      el("chat-echo-text").textContent = state.lastUserPrompt;
      echoRow.classList.remove("hidden");
    } else {
      echoRow.classList.add("hidden");
    }

    const hasPrev = total > 0 ? idx > 0 : Boolean(ch.prev_url);
    const hasNext = total > 0 ? idx + 1 < total : Boolean(ch.next_url);
    el("btn-prev-bottom").disabled = !hasPrev;
    el("btn-prev-top").disabled = !hasPrev;
    el("btn-next-bottom").disabled = !hasNext;
    el("btn-next-top").disabled = !hasNext;
    el("btn-next-bottom").textContent = hasNext ? "繼續閱讀下一章 ›" : "已達最新章節";

    const progText = disguiseChrome
      ? (total > 0 ? `${p.branch_name || "main"} (${idx + 1}/${total})` : "Ready")
      : (total > 0 ? `${bookTitle} (${idx + 1}/${total})` : bookTitle);
    el("sidebar-progress").textContent = progText;
    if (el("sidebar-footer")) el("sidebar-footer").title = progText;

    el("insp-cache-badge").textContent = ch.cached ? "Cached" : "Fresh";
    el("insp-progress").textContent = total > 0 ? `${idx + 1}/${total}` : "";
    const charCount = ch.paragraphs.join("").length;
    el("insp-diff-add").textContent = state.bossMode
      ? (state.disguise.boss_diff_add || "+1,284")
      : `+${charCount.toLocaleString()}`;

    const bodyEl = el("chapter-body");
    const streamMode = state.settings.claude_stream || "normal";
    const styleMode = state.settings.claude_style || "rich";
    if (styleMode !== "plain") {
      pickChapterTemplate(ch, false);
    }
    const shouldStream = Boolean(options.stream) && !state.bossMode && streamMode !== "off";

    if (shouldStream) {
      if (el("seamless-hint")) el("seamless-hint").classList.add("hidden");
      applySettingsToDom();
      streamRenderChapter(bodyEl, ch, styleMode, streamMode, finalMetaText);
      return;
    }

    if (el("chapter-meta-pill")) {
      el("chapter-meta-pill").classList.remove("is-thinking", "trace-open");
    }
    if (el("thinking-trace-box")) {
      el("thinking-trace-box").classList.add("hidden");
      el("thinking-trace-box").innerHTML = "";
    }
    el("chapter-meta-text").textContent = finalMetaText;
    el("chapter-meta-text").title = "";
    el("chapter-title").textContent = ch.title;
    renderClaudeFormattedBody(bodyEl, ch, styleMode);
    el("chapter-nav-footer").classList.remove("hidden");
    updateSeamlessHintVisibility();
    applySettingsToDom();
  }

  function makeRng(seedStr) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < seedStr.length; i++) {
      h ^= seedStr.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return () => {
      h = (Math.imul(1664525, h) + 1013904223) >>> 0;
      return h / 4294967296;
    };
  }

  function appendSmartFormattedText(container, text, rng, allowBoldLead = true) {
    const idx = allowBoldLead ? text.search(/[，：。！？]/) : -1;
    if (allowBoldLead && idx >= 3 && idx <= 18 && idx < text.length - 4) {
      const boldSpan = document.createElement("span");
      boldSpan.className = "claude-bold";
      boldSpan.textContent = text.slice(0, idx + 1);
      container.appendChild(boldSpan);
      container.appendChild(document.createTextNode(text.slice(idx + 1)));
    } else {
      container.appendChild(document.createTextNode(text));
    }
  }

  function appendInlineCodeParts(container, text) {
    const str = String(text || "");
    const parts = str.split(/(`[^`]+`)/g);
    for (const part of parts) {
      if (!part) continue;
      if (part.startsWith("`") && part.endsWith("`") && part.length >= 2) {
        const code = document.createElement("code");
        code.textContent = part.slice(1, -1);
        container.appendChild(code);
      } else {
        container.appendChild(document.createTextNode(part));
      }
    }
  }

  function appendRichInline(container, text) {
    const str = String(text || "");
    const parts = str.split(/(\*\*[^*]+\*\*)/g);
    for (const part of parts) {
      if (!part) continue;
      if (part.startsWith("**") && part.endsWith("**") && part.length >= 4) {
        const strong = document.createElement("strong");
        appendInlineCodeParts(strong, part.slice(2, -2));
        container.appendChild(strong);
      } else {
        appendInlineCodeParts(container, part);
      }
    }
  }

  function renderBossViewFromDisguise(bv) {
    const bossEl = el("boss-view");
    if (!bossEl || !bv || typeof bv !== "object") return;
    bossEl.innerHTML = "";

    const mainSec = document.createElement("div");
    mainSec.className = "boss-section";

    if (Array.isArray(bv.bullets) && bv.bullets.length > 0) {
      const ul = document.createElement("ul");
      ul.className = "boss-bullets";
      for (const b of bv.bullets) {
        const li = document.createElement("li");
        appendRichInline(li, b);
        ul.appendChild(li);
      }
      mainSec.appendChild(ul);
    }

    if (Array.isArray(bv.lead_paragraphs)) {
      for (const text of bv.lead_paragraphs) {
        const p = document.createElement("p");
        appendRichInline(p, text);
        mainSec.appendChild(p);
      }
    }

    if (Array.isArray(bv.sections)) {
      for (const sec of bv.sections) {
        if (!sec || typeof sec !== "object") continue;
        if (sec.title) {
          const h3 = document.createElement("h3");
          h3.textContent = sec.title;
          mainSec.appendChild(h3);
        }
        if (Array.isArray(sec.paragraphs)) {
          for (const text of sec.paragraphs) {
            const p = document.createElement("p");
            appendRichInline(p, text);
            mainSec.appendChild(p);
          }
        }
      }
    }

    if (bv.prompt) {
      const p = document.createElement("p");
      p.className = "muted-prompt";
      appendRichInline(p, bv.prompt);
      mainSec.appendChild(p);
    }

    bossEl.appendChild(mainSec);

    if (bv.user_reply) {
      const row = document.createElement("div");
      row.className = "boss-user-row";
      const bubble = document.createElement("div");
      bubble.className = "user-bubble-static";
      bubble.textContent = bv.user_reply;
      row.appendChild(bubble);
      bossEl.appendChild(row);
    }

    if (Array.isArray(bv.pills)) {
      for (const pillText of bv.pills) {
        const pill = document.createElement("div");
        pill.className = "disclosure-pill";
        const str = String(pillText || "");
        if (str.includes("Added to memory")) {
          pill.appendChild(document.createTextNode(str + " "));
          const undo = document.createElement("span");
          undo.className = "undo-link";
          undo.textContent = "Undo";
          pill.appendChild(undo);
        } else {
          pill.textContent = str;
        }
        bossEl.appendChild(pill);
      }
    }

    if (Array.isArray(bv.followup_paragraphs) && bv.followup_paragraphs.length > 0) {
      const followSec = document.createElement("div");
      followSec.className = "boss-section";
      for (const text of bv.followup_paragraphs) {
        const p = document.createElement("p");
        appendRichInline(p, text);
        followSec.appendChild(p);
      }
      bossEl.appendChild(followSec);
    }
  }

  function applyDisguiseProfile(d) {
    state.disguise = d && typeof d === "object" ? d : {};
    const p = state.disguise;

    if (p.avatar && el("profile-avatar")) el("profile-avatar").textContent = p.avatar;
    if (p.user_name && el("profile-name-text")) el("profile-name-text").textContent = p.user_name;
    if (p.org_name && el("profile-org-text")) el("profile-org-text").textContent = p.org_name;
    if (p.pinned_label && el("toc-pinned-text")) el("toc-pinned-text").textContent = p.pinned_label;

    if (p.repo_name) {
      if (el("insp-folder-name")) el("insp-folder-name").textContent = p.repo_name;
      if ((!state.activeBook || state.bossMode) && el("meta-book-text")) {
        el("meta-book-text").textContent = p.repo_name;
      }
    }
    if (p.repo_path && el("insp-path-hint")) el("insp-path-hint").textContent = p.repo_path;
    if (p.branch_name) {
      if (el("insp-branch-name")) el("insp-branch-name").textContent = p.branch_name;
      if ((!state.activeBook || state.bossMode) && el("meta-branch-text")) {
        el("meta-branch-text").textContent = p.branch_name;
      }
    }

    if (Array.isArray(p.connectors)) {
      const ids = ["connector-1-name", "connector-2-name", "connector-3-name"];
      ids.forEach((cid, i) => {
        if (p.connectors[i] && el(cid)) {
          el(cid).textContent = p.connectors[i];
        }
      });
    }

    if (p.boss_diff_add && (!state.chapter || state.bossMode) && el("insp-diff-add")) {
      el("insp-diff-add").textContent = p.boss_diff_add;
    }

    if (p.boss_view && typeof p.boss_view === "object") {
      renderBossViewFromDisguise(p.boss_view);
    }
  }

  const DEFAULT_TEMPLATE_PACKS = {
    "root-cause": {
      table: {
        headers: ["Upstream Status", "Cache Layer Status", "Active Flag", "結果"],
        rows: [
          ["1 connect", "`STATE_CONNECTED`", "1", "正常"],
          ["3 timeout / retry", "`STATE_STALE`（「keep active」)", "1（2025.10 修法）", "不會掉"],
          ["0 no signal", "`STATE_STALE`", "0", "約 2 秒後變 DISCONNECTED，統計歸零"],
          ["2 disconnect", "`STATE_DISCONNECTED` (real)", "0", "真的斷線，這時重置是對的"],
        ],
      },
      headings: ["還缺的證據", "修正方向（如果證實是 status=0）", "狀態同步機制與邊界確認"],
      links: ["session_store.py:142", "cache_router.py:88", "handler.py:507"],
      codes: ["STATE_STALE", "status == 0", "grace_period", "clear_session_state"],
      codeBlock: {
        kind: "code",
        lines: [
          "prev_active = session_state.active",
          "session_state.active = False",
          "# case 0: keep alive during transient timeout",
          "if status_code == 0 and prev_active:",
          "    session_state.active = prev_active",
          "return session_state",
        ],
      },
    },
    "code-walkthrough": {
      headings: ["1. 來源從哪裡來", "2. 換算與彙總邏輯", "3. 前端畫面上顯示的值", "要注意的兩點"],
      links: ["api_router.py:214", "metrics_agg.py:96-108", "view_model.py:312", "chart_panel.ts"],
      codes: ["METRICS_SYNC (0x0212)", "avg_rate", "demo_mode", "bucket_count"],
      codeBlocks: [
        {
          kind: "code",
          lines: [
            "payload[7] = get_rate() * 2     // scaled rate",
            "payload[8] = get_avg_rate() * 2 // rolling window",
          ],
        },
        {
          kind: "code",
          lines: [
            "accumulated_count += rate * 1000 / 30  // fixed-point step",
          ],
        },
      ],
      actionTime: "Last month",
    },
    "spec-table": {
      headerCode: {
        kind: "code",
        lines: ["Timestamp(ms),STATUS_CODE,LATENCY_MS,QUEUE_DEPTH,WORKER_1,WORKER_2"],
      },
      headings: ["啟用條件（容易踩的幾點）", "跟其他設定路徑對照", "寫入一致性與路徑慣例檢查"],
      links: ["config_loader.py:84", "disk_sync.py:19"],
      codes: ["BOOT_DETECT_WINDOW_MS", "fsync()", "STATUS_CODE"],
      table: {
        headers: ["用途", "路徑"],
        rows: [
          ["指標記錄（本功能）", "`data/metrics_*.csv`（根目錄）"],
          ["核心服務套件", "`dist/core/service-*.whl`"],
          ["排程外掛模組", "`dist/plugins/worker-*.whl`"],
          ["錯誤紀錄匯出", "`logs/service/error_trace.txt`"],
          ["設定檔匯出入", "`config/service_defaults.yaml`"],
        ],
      },
    },
    "review-diff": {
      headings: [
        "⚠️ 一、所以草稿的方向要反過來",
        "二、版本範圍",
        "三、兩個設定初始化問題（分支也有）",
        "建議回覆的內容",
      ],
      links: ["config_defaults.py:185", "schema_migrator.py:42"],
      codes: ["be0f1a2", "API-204", "DEFAULT_STEP", "Factory Default"],
      diffBlock: {
        kind: "diff",
        lines: [
          "- legacy_poll_interval_ms: 100,",
          "- legacy_retry_backoff_ms: 100,",
          "+ default_poll_interval_ms: 250,",
          "+ default_retry_backoff_ms: 500,",
        ],
      },
      blockquote: [
        "Hold-to-step behavior works by default — it is not a flag that needs to be toggled separately.",
        "What v1.6.2 adds is a limit on how much one burst can queue in total. It defaults to 0.1, meaning holding the action behaves like a single step unless raised to 1.0.",
        "Service Defaults → Rate → Burst Step (range 0.1–1.0 / 0.1–1.6)",
      ],
    },
    "tool-trace": {
      pills: [
        "Searched code, ran 2 commands, read 2 files, 2 failed ›",
        "Ran 3 commands (1 failed) ›",
        "Created verify_sig.py, ran 3 commands, 2 failed +7 ›",
        "Listed recent commits touching sync_manager ›",
        "Showed worker session priority change commit ›",
      ],
      headings: ["為什麼需要 log", "log 裡要找的段落", "最近提交與排程順序差異"],
      links: ["sync_manager.py:972", "worker_runner.py:114"],
      codes: [
        "TARGET_FAIL",
        "run_sync_from_cache()",
        "40d6cac9",
        "1f417c1b",
        "[sync_mgr] update FAIL: <reason>",
      ],
    },
    "status-matrix": {
      topPill: "Ran 5 commands (4 failed) ›",
      headings: ["狀態怎麼一路轉換到畫面上", "另外注意到的地方", "元件圖示與資源清單對照"],
      links: ["state_api.h:265", "observer.py:569", "model.ts:1097", "TopBar.tsx:88"],
      codes: ["STATUS_CONNECTED", "STATUS_RECONNECTING", "badge-disabled.svg", "assets.manifest"],
      table: {
        headers: ["設計稿狀態", "目前有沒有用", "什麼情況會出現", "顯示資源"],
        rows: [
          ["Connected（綠勾）", "✅ 有", "回報 `STATUS_CONNECTED`", "`badge-online.svg`"],
          ["Connecting（藍點）", "❌ 沒有", "程式裡沒有「連線建立中」這個狀態", "—"],
          ["Disconnected（紅叉）", "❌ 沒有", "回報 `STATUS_DISCONNECTED` 時直接隱藏圖示", "—"],
          ["Reconnecting（橘點）", "✅ 有", "回報 `STATUS_NO_SIGNAL` 或 `OUT_OF_RANGE`", "`badge-reconnecting.svg`"],
        ],
      },
    },
  };

  function getChapterKey(ch) {
    if (!ch) return "";
    return `${ch.url || ch.title || ""}:${ch.index ?? 0}`;
  }

  function pickChapterTemplate(ch, forceNew = false) {
    const key = getChapterKey(ch);
    if (!forceNew && key === state.currentChapterKey && state.chapterTemplates[key]) {
      return state.chapterTemplates[key];
    }
    const candidates = CLAUDE_TEMPLATE_IDS.filter((id) => id !== state.lastTemplateId);
    const pool = candidates.length > 0 ? candidates : CLAUDE_TEMPLATE_IDS;
    const picked = pool[Math.floor(Math.random() * pool.length)];
    state.chapterTemplates[key] = picked;
    state.currentChapterKey = key;
    state.lastTemplateId = picked;
    return picked;
  }

  function getTemplatePack(templateId) {
    const base = DEFAULT_TEMPLATE_PACKS[templateId] || {};
    const custom =
      state.disguise &&
      state.disguise.template_packs &&
      typeof state.disguise.template_packs === "object"
        ? state.disguise.template_packs[templateId]
        : null;
    return custom && typeof custom === "object" ? { ...base, ...custom } : base;
  }

  function createTableFromSpec(tpl) {
    const wrap = document.createElement("div");
    wrap.className = "claude-table-wrap";
    const table = document.createElement("table");
    table.className = "claude-table";

    const thead = document.createElement("thead");
    const hr = document.createElement("tr");
    for (const h of tpl.headers || []) {
      const th = document.createElement("th");
      th.textContent = h;
      hr.appendChild(th);
    }
    thead.appendChild(hr);
    table.appendChild(thead);

    const tbody = document.createElement("tbody");
    for (const r of tpl.rows || []) {
      const tr = document.createElement("tr");
      r.forEach((cell, cIdx) => {
        const td = document.createElement("td");
        if (cIdx > 0 && cIdx < r.length - 1 && !String(cell).includes("`")) {
          td.className = "claude-td-muted";
        }
        if (String(cell).includes("`") || String(cell).includes("**")) {
          appendRichInline(td, String(cell));
        } else {
          td.textContent = cell;
        }
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    wrap.appendChild(table);
    return wrap;
  }

  function createFakeTableElement(templateIdx) {
    const defaultTemplates = [
      {
        headers: ["服務模組", "張數", "完成", "剩餘 SP", "重點"],
        rows: [
          ["Core Engine", "18", "5", "12.5", "剩餘點數集中於快取層重構，多語系文案可合併為同一批處理"],
          ["API Gateway", "10", "4", "4.0", "有 3 張等待 Code Review（Alex），限流中介層的 API-204／205 尚需估點"],
          ["Sync Worker", "6", "1", "3.5", "背景排程重試尚未開始；批次同步兩張合計 6 SP，建議拆兩個 sprint"],
          ["Edge Cache", "5", "2", "2.0", "逾時重試 2 張可直接沿用 Core Engine 的重試策略"],
          ["Web Client", "7", "6", "0.5", "✓ 本批介面修正大致完成，剩 UI-309 等待 QA 驗證"],
          ["其他", "3", "1", "1.5", "共用設定 1 張（OPS-405）、舊版相容 2 張；Backlog 另收錄腳本整理單"],
        ],
      },
      {
        headers: ["元件", "版本", "狀態", "驗證進度", "備註"],
        rows: [
          ["Cache Manager", "v2.4.1", "✓ Passed", "100%", "高併發快取失效門檻已寫入設定檔，待壓測環境實測"],
          ["Stream Server", "v2.4.1", "⏳ Review", "85%", "連線暫停時不再重送重複事件（CORE-108 已結案）"],
          ["Auth Middleware", "v2.4.0", "⚠️ Check", "60%", "需確認停用 Token 快取時是否僅影響外部用戶端或包含內部排程"],
          ["Report UI", "v2.5-rc", "✓ Closed", "100%", "UI-302 已完成，待掛入 EPIC-501 本季規劃"],
        ],
      },
      {
        headers: ["工單編號", "歸屬分類", "負責人員", "優先度", "最新狀態"],
        rows: [
          ["OPS-401", "基礎設施", "Sam", "Medium", "⚠️ 閒置連線池在背景排程結束後未釋放，待指派處理"],
          ["API-201", "Core / UI", "Lin", "Low", "✓ 已修復錯誤訊息文案錯字，目前等待 Kai 驗收"],
          ["CORE-101", "效能調整", "Lin", "High", "已轉 review，請 QA 協助錄製不同併發量下的切換曲線"],
          ["UI-305", "Web Client", "Alex", "Medium", "⚠️ 匯出模組相容層已 Done，請確認是否為新版介面專用"],
        ],
      },
    ];

    const templates =
      Array.isArray(state.disguise.tables) && state.disguise.tables.length > 0
        ? state.disguise.tables
        : defaultTemplates;
    return createTableFromSpec(templates[templateIdx % templates.length]);
  }

  function appendHighlightedCodeLine(lineEl, lineText, kind) {
    const str = String(lineText || "");
    if (kind === "diff") {
      if (str.startsWith("-")) {
        lineEl.classList.add("code-diff-del");
      } else if (str.startsWith("+")) {
        lineEl.classList.add("code-diff-add");
      }
      lineEl.textContent = str;
      return;
    }

    const cmtIdx = str.search(/\/\/|#/);
    const codePart = cmtIdx >= 0 ? str.slice(0, cmtIdx) : str;
    const cmtPart = cmtIdx >= 0 ? str.slice(cmtIdx) : "";

    const tokenRe = /(\b(?:unsigned|short|char|int|void|case|break|const|let|var|return|if|else|and|or|def|for)\b|0x[0-9a-fA-F]+|\b\d+\b)/g;
    let last = 0;
    let match;
    while ((match = tokenRe.exec(codePart)) !== null) {
      if (match.index > last) {
        lineEl.appendChild(document.createTextNode(codePart.slice(last, match.index)));
      }
      const span = document.createElement("span");
      const tok = match[0];
      span.className = /^(\d|0x)/.test(tok) ? "tok-num" : "tok-kw";
      span.textContent = tok;
      lineEl.appendChild(span);
      last = tokenRe.lastIndex;
    }
    if (last < codePart.length) {
      lineEl.appendChild(document.createTextNode(codePart.slice(last)));
    }
    if (cmtPart) {
      const cSpan = document.createElement("span");
      cSpan.className = "tok-cmt";
      cSpan.textContent = cmtPart;
      lineEl.appendChild(cSpan);
    }
  }

  function createCodeBlockElement(spec) {
    const box = document.createElement("div");
    box.className = "claude-code-block";
    const copyIco = document.createElement("span");
    copyIco.className = "claude-code-copy";
    copyIco.textContent = "⧉";
    box.appendChild(copyIco);

    const kind = spec && spec.kind ? spec.kind : "code";
    const lines = spec && Array.isArray(spec.lines) ? spec.lines : [];
    for (const line of lines) {
      const lineEl = document.createElement("div");
      lineEl.className = "claude-code-line";
      appendHighlightedCodeLine(lineEl, line, kind);
      box.appendChild(lineEl);
    }
    return box;
  }

  function createToolPillElement(text) {
    const pill = document.createElement("div");
    pill.className = "claude-tool-pill";
    const str = String(text || "");
    const m = str.match(/^(.*?)(\s\+\d+)(\s*›?)$/);
    if (m) {
      pill.appendChild(document.createTextNode(m[1]));
      const plus = document.createElement("span");
      plus.className = "claude-tool-plus";
      plus.textContent = m[2];
      pill.appendChild(plus);
      if (m[3]) pill.appendChild(document.createTextNode(m[3]));
    } else {
      pill.textContent = str;
    }
    return pill;
  }

  function createBlockquoteElement(lines) {
    const bq = document.createElement("blockquote");
    bq.className = "claude-blockquote";
    for (const line of lines || []) {
      const p = document.createElement("p");
      appendRichInline(p, line);
      bq.appendChild(p);
    }
    return bq;
  }

  function createMsgActionsElement(timeLabel = "Just now") {
    const bar = document.createElement("div");
    bar.className = "claude-msg-actions";
    bar.textContent = `⧉   ↗   📌   🔊   ↻   ${timeLabel}`;
    return bar;
  }

  function makeClaudeHeading(text, icon) {
    const h3 = document.createElement("h3");
    h3.className = "claude-h3";
    h3.textContent = text;
    if (icon) {
      const ico = document.createElement("span");
      ico.className = "claude-icon";
      ico.textContent = icon;
      h3.appendChild(ico);
    }
    return h3;
  }

  function appendDecoratedParagraph(container, text, rng, pack, allowBoldLead = true) {
    const links = Array.isArray(pack && pack.links) ? pack.links : [];
    const codes = Array.isArray(pack && pack.codes) ? pack.codes : [];
    if (links.length > 0 && rng() < 0.24) {
      const lk = document.createElement("span");
      lk.className = "claude-file-link";
      lk.textContent = links[Math.floor(rng() * links.length)];
      container.appendChild(lk);
      container.appendChild(document.createTextNode("："));
    }
    appendSmartFormattedText(container, text, rng, allowBoldLead);
    if (codes.length > 0 && rng() < 0.28) {
      container.appendChild(document.createTextNode(" "));
      const c = document.createElement("code");
      c.textContent = codes[Math.floor(rng() * codes.length)];
      container.appendChild(c);
    }
  }

  function renderJiraReportTemplate(bodyEl, paras, rng, isRich) {
    const d = state.disguise || {};
    const HEADINGS = Array.isArray(d.headings) && d.headings.length > 0
      ? d.headings
      : [
          "新回報項目（今日例行檢查）",
          "待處理任務（Sprint 12）",
          "本週其他進展",
          "EPIC-501 Core Sync",
          "EPIC-502 Flow Control（延續追蹤項目）",
          "模組同步檢查與異常追蹤",
          "各專案剩餘工作與歸屬確認",
        ];
    const TICKETS = Array.isArray(d.tickets) && d.tickets.length > 0
      ? d.tickets
      : [
          "OPS-401", "API-201", "CORE-101", "UI-305",
          "AUTH-112", "SYNC-214", "CORE-108", "API-204",
          "UI-302", "UI-309", "OPS-405", "EPIC-501",
        ];
    const CHIPS = Array.isArray(d.chips) && d.chips.length > 0
      ? d.chips
      : ["v2.4.1", "Core Engine", "Ready for Review", "CACHE_POLICY", "v2.4.0"];
    const LEAD_PREFIXES = Array.isArray(d.lead_prefixes) && d.lead_prefixes.length > 0
      ? d.lead_prefixes
      : ["Issue 同步：完成。", "檢視結果彙整：", "狀態更新確認："];
    const OUTROS = Array.isArray(d.outros) && d.outros.length > 0
      ? d.outros
      : [
          "哪張放錯跟我說，我再移過去。",
          "要我把上面列出的工單全部掛到對應的 Epic 下嗎？ ›",
          "需要我針對下一段進度繼續同步檢查嗎？ ›",
        ];

    // Opening summary paragraph
    const leadP = document.createElement("p");
    const leadTag = document.createElement("span");
    leadTag.className = "claude-bold";
    leadTag.textContent = LEAD_PREFIXES[Math.floor(rng() * LEAD_PREFIXES.length)] + " ";
    leadP.appendChild(leadTag);
    leadP.appendChild(document.createTextNode(paras[0]));
    bodyEl.appendChild(leadP);

    let i = 1;
    let secIdx = 0;
    let tableCount = 0;
    const maxTables = isRich ? 3 : 0;

    while (i < paras.length) {
      // Section Heading
      const h3 = document.createElement("h3");
      h3.className = "claude-h3";
      const headingText = HEADINGS[(secIdx + Math.floor(rng() * 2)) % HEADINGS.length];
      h3.textContent = headingText;
      if (secIdx % 3 === 1) {
        const ico = document.createElement("span");
        ico.className = "claude-icon";
        ico.textContent = rng() > 0.5 ? "📌" : "📋";
        h3.appendChild(ico);
      }
      bodyEl.appendChild(h3);

      const chunkSize = Math.min(paras.length - i, 4 + Math.floor(rng() * 3));
      const useBullets = secIdx % 2 === 0;

      if (useBullets) {
        const ul = document.createElement("ul");
        ul.className = "claude-list";
        for (let k = 0; k < chunkSize; k++) {
          const text = paras[i + k];
          const li = document.createElement("li");
          const roll = rng();
          if (roll < 0.42) {
            const tick = document.createElement("span");
            tick.className = "claude-ticket";
            tick.textContent = TICKETS[(i + k + secIdx) % TICKETS.length];
            li.appendChild(tick);
            appendSmartFormattedText(li, text, rng, true);
          } else {
            appendSmartFormattedText(li, text, rng, true);
          }

          if (k === chunkSize - 1 && rng() < 0.55) {
            const chip = document.createElement("span");
            chip.className = "claude-chip";
            chip.textContent = CHIPS[(i + k) % CHIPS.length];
            li.appendChild(chip);
          } else if (rng() < 0.18) {
            const ico = document.createElement("span");
            ico.className = "claude-icon";
            ico.textContent = rng() > 0.5 ? "⚠️" : "✓";
            li.appendChild(ico);
          }
          ul.appendChild(li);
        }
        bodyEl.appendChild(ul);
      } else {
        for (let k = 0; k < chunkSize; k++) {
          const text = paras[i + k];
          const p = document.createElement("p");
          if (k === 0 || rng() < 0.35) {
            appendSmartFormattedText(p, text, rng, true);
          } else {
            p.textContent = text;
          }
          if (k === 1 && rng() < 0.35) {
            const ico = document.createElement("span");
            ico.className = "claude-icon";
            ico.textContent = "⚠️";
            p.appendChild(ico);
          }
          bodyEl.appendChild(p);
        }
      }

      i += chunkSize;
      secIdx += 1;

      if (
        isRich &&
        tableCount < maxTables &&
        ((secIdx === 1 && paras.length >= 6) || (secIdx > 1 && secIdx % 2 === 1 && i < paras.length - 1))
      ) {
        bodyEl.appendChild(createFakeTableElement(tableCount + Math.floor(rng() * 3)));
        tableCount += 1;
      }
    }

    const outro = document.createElement("p");
    outro.className = "claude-outro";
    outro.textContent = OUTROS[Math.floor(rng() * OUTROS.length)];
    bodyEl.appendChild(outro);
  }

  function renderRootCauseTemplate(bodyEl, paras, rng, isRich) {
    const pack = getTemplatePack("root-cause");
    if (isRich && pack.table) bodyEl.appendChild(createTableFromSpec(pack.table));

    let i = 0;
    let secIdx = 0;
    let placedCode = false;
    while (i < paras.length) {
      const chunkSize = Math.min(paras.length - i, 3 + Math.floor(rng() * 3));
      if (secIdx > 0) {
        const hText = pack.headings[(secIdx - 1) % pack.headings.length];
        bodyEl.appendChild(makeClaudeHeading(hText));
      }
      for (let k = 0; k < chunkSize; k++) {
        const p = document.createElement("p");
        appendDecoratedParagraph(p, paras[i + k], rng, pack, k === 0 || rng() < 0.45);
        bodyEl.appendChild(p);
      }
      i += chunkSize;
      secIdx += 1;
      if (isRich && !placedCode && pack.codeBlock && (secIdx >= 2 || i >= paras.length)) {
        bodyEl.appendChild(createCodeBlockElement(pack.codeBlock));
        placedCode = true;
      }
    }
  }

  function renderCodeWalkthroughTemplate(bodyEl, paras, rng, isRich) {
    const pack = getTemplatePack("code-walkthrough");
    const lead = document.createElement("p");
    appendDecoratedParagraph(lead, paras[0], rng, pack, true);
    bodyEl.appendChild(lead);

    let i = 1;
    let secIdx = 0;
    const codeBlocks = Array.isArray(pack.codeBlocks) ? pack.codeBlocks : [];
    let codeIdx = 0;

    while (i < paras.length) {
      const hText = pack.headings[secIdx % pack.headings.length];
      bodyEl.appendChild(makeClaudeHeading(hText));
      const chunkSize = Math.min(paras.length - i, 3 + Math.floor(rng() * 3));

      if (secIdx % 2 === 1) {
        const ul = document.createElement("ul");
        ul.className = "claude-list";
        for (let k = 0; k < chunkSize; k++) {
          const li = document.createElement("li");
          appendDecoratedParagraph(li, paras[i + k], rng, pack, true);
          ul.appendChild(li);
        }
        bodyEl.appendChild(ul);
      } else {
        for (let k = 0; k < chunkSize; k++) {
          const p = document.createElement("p");
          appendDecoratedParagraph(p, paras[i + k], rng, pack, k === 0);
          bodyEl.appendChild(p);
        }
      }

      if (isRich && codeIdx < codeBlocks.length) {
        bodyEl.appendChild(createCodeBlockElement(codeBlocks[codeIdx++]));
      }
      i += chunkSize;
      secIdx += 1;
    }

    if (isRich) {
      bodyEl.appendChild(createMsgActionsElement(pack.actionTime || "Just now"));
    }
  }

  function renderSpecTableTemplate(bodyEl, paras, rng, isRich) {
    const pack = getTemplatePack("spec-table");
    if (isRich && pack.headerCode) {
      bodyEl.appendChild(createCodeBlockElement(pack.headerCode));
    }
    const lead = document.createElement("p");
    appendDecoratedParagraph(lead, paras[0], rng, pack, false);
    bodyEl.appendChild(lead);

    let i = 1;
    let secIdx = 0;
    let placedTable = false;

    while (i < paras.length) {
      const hText = pack.headings[secIdx % pack.headings.length];
      bodyEl.appendChild(makeClaudeHeading(hText));
      const chunkSize = Math.min(paras.length - i, 4 + Math.floor(rng() * 3));

      if (secIdx === 0) {
        const ol = document.createElement("ol");
        ol.className = "claude-ol";
        for (let k = 0; k < chunkSize; k++) {
          const li = document.createElement("li");
          appendDecoratedParagraph(li, paras[i + k], rng, pack, k % 2 === 0);
          ol.appendChild(li);
        }
        bodyEl.appendChild(ol);
      } else {
        for (let k = 0; k < chunkSize; k++) {
          const p = document.createElement("p");
          appendDecoratedParagraph(p, paras[i + k], rng, pack, k === 0);
          bodyEl.appendChild(p);
        }
      }

      i += chunkSize;
      secIdx += 1;

      if (isRich && !placedTable && pack.table && (secIdx >= 2 || i >= paras.length)) {
        bodyEl.appendChild(createTableFromSpec(pack.table));
        placedTable = true;
      }
    }
  }

  function renderReviewDiffTemplate(bodyEl, paras, rng, isRich) {
    const pack = getTemplatePack("review-diff");
    let i = 0;
    let secIdx = 0;
    let placedDiff = false;

    while (i < paras.length) {
      const hText = pack.headings[secIdx % pack.headings.length];
      bodyEl.appendChild(makeClaudeHeading(hText));
      const chunkSize = Math.min(paras.length - i, 3 + Math.floor(rng() * 3));

      if (secIdx === 2) {
        const ol = document.createElement("ol");
        ol.className = "claude-ol";
        for (let k = 0; k < chunkSize; k++) {
          const li = document.createElement("li");
          appendDecoratedParagraph(li, paras[i + k], rng, pack, true);
          ol.appendChild(li);
        }
        bodyEl.appendChild(ol);
      } else {
        for (let k = 0; k < chunkSize; k++) {
          const p = document.createElement("p");
          appendDecoratedParagraph(p, paras[i + k], rng, pack, k === 0 || rng() < 0.4);
          bodyEl.appendChild(p);
        }
      }

      if (isRich && !placedDiff && pack.diffBlock && secIdx >= 1) {
        bodyEl.appendChild(createCodeBlockElement(pack.diffBlock));
        placedDiff = true;
      }
      i += chunkSize;
      secIdx += 1;
    }

    if (isRich && Array.isArray(pack.blockquote) && pack.blockquote.length > 0) {
      bodyEl.appendChild(makeClaudeHeading(pack.headings[pack.headings.length - 1] || "建議回覆的內容"));
      bodyEl.appendChild(createBlockquoteElement(pack.blockquote));
    }
  }

  function renderToolTraceTemplate(bodyEl, paras, rng, isRich) {
    const pack = getTemplatePack("tool-trace");
    const pills = Array.isArray(pack.pills) ? pack.pills : [];
    let i = 0;
    let secIdx = 0;
    let pillIdx = 0;

    while (i < paras.length) {
      if (isRich && pillIdx < pills.length) {
        bodyEl.appendChild(createToolPillElement(pills[pillIdx++]));
      }
      if (secIdx > 0 && secIdx % 2 === 1) {
        const hText = pack.headings[Math.floor(secIdx / 2) % pack.headings.length];
        bodyEl.appendChild(makeClaudeHeading(hText));
      }

      const chunkSize = Math.min(paras.length - i, 2 + Math.floor(rng() * 3));
      if (secIdx >= 3 && secIdx % 2 === 0) {
        const ul = document.createElement("ul");
        ul.className = "claude-list";
        for (let k = 0; k < chunkSize; k++) {
          const li = document.createElement("li");
          appendDecoratedParagraph(li, paras[i + k], rng, pack, true);
          ul.appendChild(li);
        }
        bodyEl.appendChild(ul);
      } else {
        for (let k = 0; k < chunkSize; k++) {
          const p = document.createElement("p");
          appendDecoratedParagraph(p, paras[i + k], rng, pack, k === 0);
          bodyEl.appendChild(p);
        }
      }

      i += chunkSize;
      secIdx += 1;
    }
  }

  function renderStatusMatrixTemplate(bodyEl, paras, rng, isRich) {
    const pack = getTemplatePack("status-matrix");
    if (isRich && pack.topPill) {
      bodyEl.appendChild(createToolPillElement(pack.topPill));
    }
    const lead = document.createElement("p");
    appendDecoratedParagraph(lead, paras[0], rng, pack, true);
    bodyEl.appendChild(lead);

    if (isRich && pack.table) {
      bodyEl.appendChild(createTableFromSpec(pack.table));
    }

    let i = 1;
    let secIdx = 0;
    while (i < paras.length) {
      const hText = pack.headings[secIdx % pack.headings.length];
      bodyEl.appendChild(makeClaudeHeading(hText));
      const chunkSize = Math.min(paras.length - i, 3 + Math.floor(rng() * 3));

      if (secIdx === 0) {
        const ol = document.createElement("ol");
        ol.className = "claude-ol";
        for (let k = 0; k < chunkSize; k++) {
          const li = document.createElement("li");
          appendDecoratedParagraph(li, paras[i + k], rng, pack, k === 0);
          ol.appendChild(li);
        }
        bodyEl.appendChild(ol);
      } else if (secIdx % 2 === 1) {
        const ul = document.createElement("ul");
        ul.className = "claude-list";
        for (let k = 0; k < chunkSize; k++) {
          const li = document.createElement("li");
          appendDecoratedParagraph(li, paras[i + k], rng, pack, false);
          ul.appendChild(li);
        }
        bodyEl.appendChild(ul);
      } else {
        for (let k = 0; k < chunkSize; k++) {
          const p = document.createElement("p");
          appendDecoratedParagraph(p, paras[i + k], rng, pack, k === 0);
          bodyEl.appendChild(p);
        }
      }

      i += chunkSize;
      secIdx += 1;
    }
  }

  function renderClaudeFormattedBody(bodyEl, ch, mode) {
    bodyEl.innerHTML = "";
    const paras = ch.paragraphs || [];
    if (paras.length === 0) {
      const emptyP = document.createElement("p");
      emptyP.textContent = "（本章暫無內容）";
      bodyEl.appendChild(emptyP);
      return;
    }

    if (mode === "plain") {
      for (const text of paras) {
        const p = document.createElement("p");
        p.textContent = text;
        bodyEl.appendChild(p);
      }
      return;
    }

    const templateId = pickChapterTemplate(ch, false);
    const rng = makeRng(`${ch.title || ""}:${ch.index ?? 0}:${paras.length}:${templateId}`);
    const isRich = mode === "rich";

    switch (templateId) {
      case "root-cause":
        renderRootCauseTemplate(bodyEl, paras, rng, isRich);
        break;
      case "code-walkthrough":
        renderCodeWalkthroughTemplate(bodyEl, paras, rng, isRich);
        break;
      case "spec-table":
        renderSpecTableTemplate(bodyEl, paras, rng, isRich);
        break;
      case "review-diff":
        renderReviewDiffTemplate(bodyEl, paras, rng, isRich);
        break;
      case "tool-trace":
        renderToolTraceTemplate(bodyEl, paras, rng, isRich);
        break;
      case "status-matrix":
        renderStatusMatrixTemplate(bodyEl, paras, rng, isRich);
        break;
      case "jira-report":
      default:
        renderJiraReportTemplate(bodyEl, paras, rng, isRich);
        break;
    }
  }

  function pickWorkPromptForce() {
    const pool =
      Array.isArray(state.disguise.prompts) && state.disguise.prompts.length > 0
        ? state.disguise.prompts
        : DEFAULT_WORK_PROMPTS;
    if (pool.length === 1) return pool[0];
    let idx = Math.floor(Math.random() * pool.length);
    if (idx === state.lastWorkPromptIdx) {
      idx = (idx + 1) % pool.length;
    }
    state.lastWorkPromptIdx = idx;
    return pool[idx];
  }

  function pickWorkPrompt(rawPrompt = "") {
    if (state.settings.disguise_prompt === false) {
      return rawPrompt;
    }
    return pickWorkPromptForce();
  }

  function cancelComposerAutoType() {
    const cd = state.composerDisguise;
    cd.autoRunId += 1;
    if (cd.autoTimer !== null) {
      clearTimeout(cd.autoTimer);
      cd.autoTimer = null;
    }
    cd.autoTyping = false;
    const box = document.querySelector(".composer-box");
    if (box && !state.seamlessTyping) box.classList.remove("sim-typing");
  }

  function resetComposerDisguise() {
    cancelComposerAutoType();
    const cd = state.composerDisguise;
    cd.target = "";
    cd.pos = 0;
    cd.bypass = false;
  }

  function isInputDisguiseActive() {
    return (
      state.settings.disguise_input !== false &&
      !state.bossMode &&
      Boolean(state.chapter) &&
      !state.composerDisguise.bypass
    );
  }

  function updateComposerPlaceholder() {
    const inp = el("composer-input");
    if (!inp) return;
    inp.placeholder =
      state.bossMode || state.settings.disguise_input !== false
        ? "Type / for commands"
        : "輸入「下一章」、「第N章」、貼上網址或 / 指令...";
  }

  function startComposerTabAutoType() {
    if (state.bossMode || !state.chapter) return;
    if (state.seamlessTyping) cancelSeamlessTyping(false);

    const inp = el("composer-input");
    const box = document.querySelector(".composer-box");
    if (!inp) return;
    const cd = state.composerDisguise;

    if (cd.autoTyping) {
      cancelComposerAutoType();
      cd.pos = cd.target.length;
      inp.value = cd.target;
      return;
    }

    cd.bypass = false;
    if (!cd.target || !inp.value || inp.value === cd.target || !cd.target.startsWith(inp.value)) {
      cd.target = pickWorkPromptForce();
      cd.pos = 0;
      inp.value = "";
    } else {
      cd.pos = inp.value.length;
    }

    cd.autoTyping = true;
    const runId = ++cd.autoRunId;
    if (box) box.classList.add("sim-typing");

    const step = () => {
      if (cd.autoRunId !== runId) return;
      if (cd.pos >= cd.target.length) {
        cd.autoTimer = null;
        cd.autoTyping = false;
        if (box && !state.seamlessTyping) box.classList.remove("sim-typing");
        return;
      }
      cd.pos += 1;
      inp.value = cd.target.slice(0, cd.pos);
      const delay = 24 + Math.floor(Math.random() * 25);
      cd.autoTimer = setTimeout(step, delay);
    };

    step();
  }

  function getTocGroups() {
    if (Array.isArray(state.disguise.toc_groups) && state.disguise.toc_groups.length > 0) {
      return state.disguise.toc_groups;
    }
    return DEFAULT_TOC_GROUPS;
  }

  function getBossViewsPool() {
    if (Array.isArray(state.disguise.boss_views) && state.disguise.boss_views.length > 0) {
      return state.disguise.boss_views;
    }
    if (state.disguise.boss_view && typeof state.disguise.boss_view === "object") {
      return [state.disguise.boss_view, ...DEFAULT_BOSS_VIEWS.slice(1)];
    }
    return DEFAULT_BOSS_VIEWS;
  }

  function getDisguisedTocEntry(chIndex) {
    const groups = getTocGroups();
    const flat = [];
    for (const g of groups) {
      const gName = g.group || "workspace";
      for (const label of g.items || []) {
        flat.push({ group: gName, label });
      }
    }
    if (!flat.length) return { group: "workspace", label: `Task #${chIndex + 1}` };
    const slot = flat[chIndex % flat.length];
    const round = Math.floor(chIndex / flat.length);
    return {
      group: slot.group,
      label: round > 0 ? `${slot.label} (#${round + 1})` : slot.label,
    };
  }

  function renderTocSearchHits(hits, kw) {
    const listEl = el("toc-list");
    listEl.innerHTML = "";
    if (!hits || !hits.length) {
      const hint = document.createElement("div");
      hint.className = "side-hint";
      hint.textContent = kw
        ? `在已快取章節中找不到「${kw}」（可先按 ⬇30 預載後再搜）`
        : "切換為內文搜尋：請輸入關鍵字並按 Enter。";
      listEl.appendChild(hint);
      return;
    }
    for (const hit of hits) {
      const card = document.createElement("div");
      card.className = "search-snippet";
      const t = document.createElement("div");
      t.className = "search-snippet-title";
      t.textContent = hit.chapter_title;
      const b = document.createElement("div");
      b.className = "search-snippet-body";
      b.textContent = hit.snippet;
      card.appendChild(t);
      card.appendChild(b);
      card.addEventListener("click", () => {
        state.lastUserPrompt = "";
        loadChapterIndex(hit.chapter_index);
      });
      listEl.appendChild(card);
    }
  }

  function renderToc() {
    const listEl = el("toc-list");
    const kw = (el("toc-filter").value || "").trim().toLowerCase();
    const activeIdx = state.chapter ? state.chapter.index : -1;
    const disguiseToc = Boolean(state.settings.toc_disguise) || state.bossMode;
    const labelEl = el("toc-book-label");
    const pinnedEl = el("toc-pinned-section");

    if (pinnedEl) {
      pinnedEl.classList.toggle("hidden", !(disguiseToc && !state.bossMode));
    }

    if (state.bossMode) {
      labelEl.classList.add("hidden");
      labelEl.textContent = "";
      labelEl.title = "";
    } else if (state.activeBook) {
      const realBook = state.activeBook.display_title || state.activeBook.title;
      labelEl.classList.remove("hidden");
      if (disguiseToc) {
        labelEl.textContent = "Recents ⌄";
        labelEl.title = realBook;
      } else {
        labelEl.textContent = `${realBook} (${state.chapters.length}) ⌄`;
        labelEl.title = realBook;
      }
    } else {
      labelEl.classList.remove("hidden");
      labelEl.textContent = disguiseToc ? "Recents ⌄" : "章節目錄 ⌄";
      labelEl.title = "";
    }

    if (state.tocSearchMode === "content") {
      return;
    }

    listEl.innerHTML = "";
    if (!state.chapters.length) {
      const hint = document.createElement("div");
      hint.className = "side-hint";
      hint.textContent = "目前沒有目錄，請先開啟小說或離線示範。";
      listEl.appendChild(hint);
      return;
    }

    let activeBtn = null;
    let lastGroup = null;
    for (const ch of state.chapters) {
      const fake = disguiseToc ? getDisguisedTocEntry(ch.index) : null;
      const displayLabel = fake ? fake.label : ch.title;
      if (
        kw &&
        !ch.title.toLowerCase().includes(kw) &&
        !(fake && fake.label.toLowerCase().includes(kw))
      ) {
        continue;
      }
      if (fake && state.bossMode && fake.group !== lastGroup) {
        lastGroup = fake.group;
        const grpEl = document.createElement("div");
        grpEl.className = "toc-group-label";
        grpEl.textContent = `${fake.group} ⌄`;
        listEl.appendChild(grpEl);
      }
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "toc-item" + (ch.index === activeIdx ? " active" : "");
      const labelSpan = document.createElement("span");
      labelSpan.className = "toc-item-label";
      labelSpan.textContent = displayLabel;
      const dotsSpan = document.createElement("span");
      dotsSpan.className = "toc-item-dots";
      dotsSpan.textContent = "•••";
      btn.appendChild(labelSpan);
      btn.appendChild(dotsSpan);
      btn.title = ch.title;
      btn.addEventListener("click", () => {
        state.lastUserPrompt = pickWorkPrompt("");
        loadChapterIndex(ch.index);
      });
      listEl.appendChild(btn);
      if (ch.index === activeIdx) activeBtn = btn;
    }
    if (activeBtn) {
      activeBtn.scrollIntoView({ block: "nearest" });
    }
  }

  function renderBookshelf() {
    const listEl = el("bookshelf-list");
    el("bookshelf-count").textContent = String(state.books.length);
    listEl.innerHTML = "";

    if (!state.books.length) {
      const hint = document.createElement("div");
      hint.className = "side-hint";
      hint.textContent = "書架目前為空，按上方「搜尋 / 開啟網址」加入小說。";
      listEl.appendChild(hint);
      return;
    }

    for (const b of state.books) {
      const card = document.createElement("div");
      const isActive = state.activeBook && state.activeBook.book_id === b.book_id;
      card.className = "book-item" + (isActive ? " active" : "");

      const top = document.createElement("div");
      top.className = "book-item-top";

      const title = document.createElement("div");
      title.className = "book-title";
      const realBookName = b.display_title || b.title;
      title.textContent = realBookName;
      title.title = realBookName;
      const addedCount = state.bookUpdates[b.book_id] || 0;
      if (addedCount > 0) {
        const badge = document.createElement("span");
        badge.className = "book-update-badge";
        badge.textContent = `+${addedCount} 新章`;
        title.appendChild(badge);
      }

      const actions = document.createElement("div");
      actions.className = "book-actions";

      const refreshBtn = document.createElement("button");
      refreshBtn.type = "button";
      refreshBtn.className = "mini-btn";
      refreshBtn.textContent = "↻";
      refreshBtn.title = "更新目錄";
      refreshBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        showToast("正在更新目錄...");
        const res = await apiCall("refresh_toc", b.book_id);
        if (!res || !res.ok) {
          showToast(res ? res.error : "更新失敗");
          return;
        }
        state.books = res.books || state.books;
        if (state.activeBook && state.activeBook.book_id === b.book_id) {
          if (res.active_book) state.activeBook = res.active_book;
          if (res.chapters) state.chapters = res.chapters;
          renderToc();
        }
        renderBookshelf();
        showToast("目錄已更新");
      });

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "mini-btn";
      delBtn.textContent = "✕";
      delBtn.title = "移除收藏";
      delBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        const res = await apiCall("delete_book", b.book_id);
        if (res && res.ok) {
          state.books = res.books || [];
          renderBookshelf();
          showToast("已從書架移除");
        }
      });

      actions.appendChild(refreshBtn);
      actions.appendChild(delBtn);
      top.appendChild(title);
      top.appendChild(actions);

      const sub = document.createElement("div");
      sub.className = "book-sub";
      const chName = b.display_chapter_title || b.current_chapter_title || "尚未開始";
      sub.textContent = `${b.source} · ${b.current_chapter_index + 1}/${Math.max(1, b.total_chapters)} · ${chName}`;

      card.appendChild(top);
      card.appendChild(sub);
      card.addEventListener("click", () => openSavedBook(b.book_id));
      listEl.appendChild(card);
    }
  }

  function clearChatHistoryTurns() {
    const hist = el("chat-history-turns");
    if (hist) hist.innerHTML = "";
  }

  function archiveCurrentTurnToHistory() {
    if (!state.chapter) return;
    cancelActiveStream(true);
    const activeTurn = el("active-chapter-turn");
    const hist = el("chat-history-turns");
    if (!activeTurn || !hist) return;

    const clone = activeTurn.cloneNode(true);
    clone.className = "history-turn";
    clone.removeAttribute("id");
    clone.querySelectorAll("[id]").forEach((n) => n.removeAttribute("id"));
    clone
      .querySelectorAll(".stream-dot, .stream-skip-btn, .claude-stream-cursor, .thinking-trace")
      .forEach((n) => n.remove());
    clone
      .querySelectorAll(".disclosure-pill")
      .forEach((n) => n.classList.remove("is-thinking", "trace-open"));
    hist.appendChild(clone);

    while (hist.children.length > 8) {
      hist.removeChild(hist.firstElementChild);
    }
  }

  function applyStatePayload(res, scrollOverride = null, options = {}) {
    if (!res) return;
    const isAppend = Boolean(options.append);
    if (isAppend && res.chapter) {
      archiveCurrentTurnToHistory();
    } else if (!options.preserveHistory) {
      clearChatHistoryTurns();
    }

    if (res.books) state.books = res.books;
    if (res.settings) state.settings = res.settings;
    if (res.active_book !== undefined) state.activeBook = res.active_book;
    if (res.chapters !== undefined) state.chapters = res.chapters;
    if (res.chapter !== undefined) state.chapter = res.chapter;
    if (res.custom_ad_rules !== undefined) el("set-ad-rules").value = res.custom_ad_rules;
    if (res.disguise !== undefined) applyDisguiseProfile(res.disguise);

    renderChapter({ stream: Boolean(options.stream) });
    renderToc();
    renderBookshelf();

    const scrollEl = el("reader-scroll");
    if (isAppend) {
      const turnEl = el("active-chapter-turn");
      const targetTop = turnEl ? Math.max(0, turnEl.offsetTop - 16) : scrollEl.scrollHeight;
      scrollEl.scrollTo({ top: targetTop, behavior: "smooth" });
    } else if (scrollOverride !== null) {
      scrollEl.scrollTop = scrollOverride;
    } else if (state.activeBook && state.activeBook.scroll_y) {
      scrollEl.scrollTop = state.activeBook.scroll_y;
    } else {
      scrollEl.scrollTop = 0;
    }
    if (res.error) showToast(res.error, 4000);
  }

  async function openSavedBook(bookId) {
    delete state.bookUpdates[bookId];
    state.lastUserPrompt = "";
    showToast("正在載入書籍...");
    const res = await apiCall("open_book", bookId);
    applyStatePayload(res);
  }

  async function loadChapterIndex(index, forceRefresh = false, options = {}) {
    if (!state.activeBook) return;
    showToast(forceRefresh ? "正在重新抓取章節..." : "載入章節中...", 1500);
    const res = await apiCall("load_chapter", state.activeBook.book_id, index, forceRefresh);
    if (!res || !res.ok) {
      showToast(res ? res.error : "載入失敗", 4000);
      return;
    }
    const isAppend = Boolean(options.append);
    applyStatePayload(res, isAppend ? null : 0, { stream: true, append: isAppend });
  }

  async function goNextChapter(keepPrompt = false, exactPrompt = null) {
    if (typeof exactPrompt === "string") {
      state.lastUserPrompt = exactPrompt;
    } else {
      state.lastUserPrompt = pickWorkPrompt(keepPrompt === true ? state.lastUserPrompt : "");
    }
    if (!state.chapter) return;
    if (state.chapters.length > 0) {
      if (state.chapter.index + 1 >= state.chapters.length) {
        showToast("已經是最後一章");
        return;
      }
      await loadChapterIndex(state.chapter.index + 1, false, { append: true });
    } else if (state.chapter.next_url) {
      const res = await apiCall("load_chapter_url", state.chapter.next_url, false);
      if (res && res.ok) applyStatePayload(res, null, { stream: true, append: true });
      else if (res) showToast(res.error, 4000);
    }
  }

  async function goPrevChapter(keepPrompt = false) {
    state.lastUserPrompt = pickWorkPrompt(keepPrompt === true ? state.lastUserPrompt : "");
    if (!state.chapter) return;
    if (state.chapters.length > 0) {
      if (state.chapter.index <= 0) {
        showToast("已經是第一章");
        return;
      }
      await loadChapterIndex(state.chapter.index - 1);
    } else if (state.chapter.prev_url) {
      const res = await apiCall("load_chapter_url", state.chapter.prev_url, false);
      if (res && res.ok) applyStatePayload(res, 0, { stream: true });
      else if (res) showToast(res.error, 4000);
    }
  }

  async function jumpToChapterNumber(num) {
    if (!state.activeBook || !state.chapters.length) {
      showToast("請先開啟有目錄的小說");
      return;
    }
    state.lastUserPrompt = pickWorkPrompt(state.lastUserPrompt);
    const re = new RegExp(`第\\s*0*${num}\\s*[章回節节]`);
    let targetIdx = state.chapters.findIndex((c) => re.test(c.title));
    if (targetIdx < 0) {
      targetIdx = Math.max(0, Math.min(state.chapters.length - 1, num - 1));
    }
    await loadChapterIndex(targetIdx);
  }

  async function reloadCurrentChapter() {
    if (!state.chapter) return;
    const key = getChapterKey(state.chapter);
    delete state.chapterTemplates[key];
    state.currentChapterKey = null;
    if (state.chapters.length > 0 && state.activeBook) {
      await loadChapterIndex(state.chapter.index, true);
    } else if (state.chapter.url) {
      const res = await apiCall("load_chapter_url", state.chapter.url, true);
      if (res && res.ok) applyStatePayload(res, 0, { stream: true });
      else if (res) showToast(res.error, 4000);
    }
  }

  async function handleUrlOrSearch(raw) {
    const query = (raw || "").trim();
    if (!query) return;

    if (query.startsWith("http://") || query.startsWith("https://")) {
      el("side-search-status").textContent = "正在解析網址與擷取內容...";
      showToast("正在爬取小說網址...", 2500);
      const res = await apiCall("open_url", query);
      if (!res || !res.ok) {
        const errMsg = res ? res.error : "網址開啟失敗";
        el("side-search-status").textContent = errMsg;
        showToast(errMsg, 4500);
        return;
      }
      el("side-search-status").textContent = "已載入！";
      applyStatePayload(res, 0);
      switchLeftPanel("toc");
      return;
    }

    switchLeftPanel("search");
    el("side-search-input").value = query;
    el("side-search-status").textContent = `正在搜尋「${query}」...`;
    el("side-search-results").innerHTML = "";

    const res = await apiCall("search_novels", query);
    if (!res) return;
    const results = res.results || [];
    const errors = res.errors || [];
    const msgs = [];
    msgs.push(results.length ? `找到 ${results.length} 筆結果` : "查無符合結果");
    if (errors.length) msgs.push(errors.join("\n"));
    el("side-search-status").textContent = msgs.join("\n");

    const box = el("side-search-results");
    box.innerHTML = "";
    for (const hit of results) {
      const item = document.createElement("div");
      item.className = "search-hit";
      const t = document.createElement("div");
      t.className = "search-hit-title";
      t.textContent = hit.title;
      const m = document.createElement("div");
      m.className = "search-hit-meta";
      m.textContent = `${hit.source} · ${hit.author}${hit.latest_chapter ? " · " + hit.latest_chapter : ""}`;
      item.appendChild(t);
      item.appendChild(m);
      item.addEventListener("click", () => handleUrlOrSearch(hit.url));
      box.appendChild(item);
    }
  }

  function setBossMode(enabled) {
    state.bossMode = Boolean(enabled);
    if (state.bossMode) {
      cancelSeamlessTyping(true);
      resetComposerDisguise();
      cancelActiveStream(true);
    }
    el("reading-view").classList.toggle("hidden", state.bossMode);
    el("boss-view").classList.toggle("hidden", !state.bossMode);
    el("btn-mode-read").classList.toggle("active", !state.bossMode);
    el("btn-mode-code").classList.toggle("active", state.bossMode);
    el("boss-switch").checked = state.bossMode;

    if (state.bossMode) {
      const p = state.disguise || {};
      const pool = getBossViewsPool();
      let pickIdx = 0;
      if (pool.length > 1) {
        const candidates = pool.map((_, i) => i).filter((i) => i !== state.lastBossViewIdx);
        pickIdx = candidates[Math.floor(Math.random() * candidates.length)];
      }
      state.lastBossViewIdx = pickIdx;
      const pickedView = pool[pickIdx];
      renderBossViewFromDisguise(pickedView);

      el("topbar-title").textContent = (pickedView && pickedView.title) || p.boss_title || "版號與功能確認";
      el("composer-input").placeholder = "Type / for commands";
      el("meta-book-text").textContent = p.repo_name || "core-api-service";
      el("meta-source-text").textContent = "Local";
      el("meta-branch-text").textContent = p.branch_name || "main";
      el("insp-diff-add").textContent = p.boss_diff_add || "+1,284";
      renderToc();
    } else {
      updateComposerPlaceholder();
      const ch = state.chapter;
      const book = state.activeBook;
      const total = state.chapters.length;
      if (ch) {
        const idx = ch.index ?? 0;
        const bookTitle = book ? (book.display_title || book.title) : "單章閱讀";
        const disguiseChrome = Boolean(state.settings.toc_disguise);
        const p = state.disguise || {};
        if (disguiseChrome) {
          el("topbar-title").textContent = p.boss_title || "模組與版本確認";
          el("meta-book-text").textContent = p.repo_name || "core-api-service";
          el("meta-source-text").textContent = "Local";
          el("meta-branch-text").textContent = p.branch_name || "main";
        } else {
          el("topbar-title").textContent = `${ch.title} — ${bookTitle}`;
          el("meta-book-text").textContent = bookTitle;
          el("meta-source-text").textContent = book ? book.source : "Local";
          el("meta-branch-text").textContent = total > 0 ? `Ch ${idx + 1}/${total}` : "單章";
        }
        const charCount = ch.paragraphs.join("").length;
        el("insp-diff-add").textContent = `+${charCount.toLocaleString()}`;
        updateSeamlessHintVisibility();
      }
      renderToc();
    }
  }

  async function patchSettings(patch, rerenderChapter = false) {
    const res = await apiCall("update_settings", patch);
    if (res && res.ok) {
      state.settings = res.settings;
      if (rerenderChapter && state.activeBook && state.chapter) {
        const chRes = await apiCall("load_chapter", state.activeBook.book_id, state.chapter.index, false);
        if (chRes && chRes.ok) {
          applyStatePayload(chRes, el("reader-scroll").scrollTop, { preserveHistory: true });
          return;
        }
      }
      applySettingsToDom();
    }
  }

  async function handleComposerSubmit() {
    cancelComposerAutoType();
    const inp = el("composer-input");
    const val = inp.value.trim();
    const disguiseTarget = state.composerDisguise.target;
    const wasBypassed = state.composerDisguise.bypass;
    resetComposerDisguise();
    if (!val) return;
    inp.value = "";

    if (!wasBypassed && disguiseTarget && (val === disguiseTarget || disguiseTarget.startsWith(val))) {
      if (state.bossMode) setBossMode(false);
      const bubbleText = val.length >= 6 ? val : disguiseTarget;
      await goNextChapter(true, bubbleText);
      return;
    }

    const norm = val.replace(/[。！!？?，,\s]+$/g, "").trim();
    const low = norm.toLowerCase();

    if (low.startsWith("/")) {
      const mSlashJump = low.match(/^\/(\d+)$/);
      const mSlashSearch = norm.match(/^\/(?:s|search)\s+(.+)$/i);
      if (mSlashJump) {
        await jumpToChapterNumber(Number(mSlashJump[1]));
      } else if (mSlashSearch) {
        await handleUrlOrSearch(mSlashSearch[1]);
      } else if (low === "/next" || low === "/n") {
        state.lastUserPrompt = val;
        await goNextChapter(true);
      } else if (low === "/prev" || low === "/p") {
        state.lastUserPrompt = val;
        await goPrevChapter(true);
      } else if (low === "/reload" || low === "/r") {
        state.lastUserPrompt = val;
        await reloadCurrentChapter();
      } else if (low === "/boss" || low === "/b") {
        setBossMode(!state.bossMode);
      } else if (low === "/toc") {
        switchLeftPanel("toc");
      } else if (low === "/books" || low === "/l") {
        switchLeftPanel("bookshelf");
      } else if (low === "/demo") {
        state.lastUserPrompt = val;
        applyStatePayload(await apiCall("open_demo"), 0, { stream: true });
      } else if (low === "/zh") {
        await cycleZhMode();
      } else if (low === "/style") {
        const order = ["rich", "light", "plain"];
        const nextStyle = order[(order.indexOf(state.settings.claude_style || "rich") + 1) % order.length];
        await patchSettings({ claude_style: nextStyle });
        renderChapter();
        showToast(`排版風格：${nextStyle}`);
      } else if (low === "/stream") {
        const order = ["normal", "fast", "slow", "off"];
        const nextStream = order[(order.indexOf(state.settings.claude_stream || "normal") + 1) % order.length];
        await patchSettings({ claude_stream: nextStream });
        showToast(`顯示方式：${nextStream}`);
      } else if (low === "/toc-disguise") {
        const nextVal = !Boolean(state.settings.toc_disguise);
        await patchSettings({ toc_disguise: nextVal });
        renderChapter();
        renderToc();
        showToast(nextVal ? "已開啟左側目錄工作偽裝" : "已關閉左側目錄工作偽裝");
      } else if (low === "/input-disguise") {
        const nextVal = !(state.settings.disguise_input !== false);
        await patchSettings({ disguise_input: nextVal });
        resetComposerDisguise();
        updateComposerPlaceholder();
        showToast(nextVal ? "已開啟輸入框打字即時偽裝" : "已關閉輸入框打字即時偽裝");
      } else if (low === "/prefetch") {
        el("btn-toc-prefetch").click();
      } else if (low === "/import") {
        el("btn-import-local").click();
      } else if (low === "/updates") {
        el("btn-check-updates").click();
      } else {
        showToast("可用指令：/next, /prev, /reload, /<章號>, /s <關鍵字>, /toc, /books, /boss, /demo, /zh, /style, /stream, /toc-disguise, /input-disguise, /prefetch, /import, /updates");
      }
      return;
    }

    // Natural chat commands
    const NEXT_CMDS = new Set([
      "下一章", "下章", "下一頁", "下一页", "下一節", "下一节", "下一回",
      "繼續", "继续", "繼續看", "繼續閱讀", "看下一章", "繼續下一章",
      "next", "n", ">",
    ]);
    const PREV_CMDS = new Set([
      "上一章", "上章", "上一頁", "上一页", "上一節", "上一节", "上一回",
      "前一章", "回上一章", "prev", "previous", "p", "<",
    ]);
    const RELOAD_CMDS = new Set(["重抓", "重新載入", "重新抓取", "reload"]);

    if (NEXT_CMDS.has(low)) {
      if (state.bossMode) setBossMode(false);
      state.lastUserPrompt = val;
      await goNextChapter(true);
      return;
    }
    if (PREV_CMDS.has(low)) {
      if (state.bossMode) setBossMode(false);
      state.lastUserPrompt = val;
      await goPrevChapter(true);
      return;
    }
    if (RELOAD_CMDS.has(low)) {
      if (state.bossMode) setBossMode(false);
      state.lastUserPrompt = val;
      await reloadCurrentChapter();
      return;
    }
    if (["更新目錄", "刷新目錄", "更新目录"].includes(low)) {
      el("btn-toc-refresh").click();
      return;
    }
    if (["目錄", "目录"].includes(low)) {
      switchLeftPanel("toc");
      return;
    }
    if (["書架", "书架"].includes(low)) {
      switchLeftPanel("bookshelf");
      return;
    }
    if (["設定", "设置", "排版"].includes(low)) {
      switchLeftPanel("settings");
      return;
    }
    if (["繁體", "轉繁體", "繁体"].includes(low)) {
      await patchSettings({ zh_convert: "s2twp" }, true);
      showToast(ZH_LABELS.s2twp);
      return;
    }
    if (["簡體", "轉簡體", "简体"].includes(low)) {
      await patchSettings({ zh_convert: "t2s" }, true);
      showToast(ZH_LABELS.t2s);
      return;
    }
    if (["原文"].includes(low)) {
      await patchSettings({ zh_convert: "none" }, true);
      showToast(ZH_LABELS.none);
      return;
    }
    if (["繁簡切換", "繁简切换"].includes(low)) {
      await cycleZhMode();
      return;
    }
    if (["老闆鍵", "老板键", "摸魚", "偽裝", "boss"].includes(low)) {
      setBossMode(!state.bossMode);
      return;
    }
    if (["報告模式", "偽裝排版", "報告風"].includes(low)) {
      await patchSettings({ claude_style: "rich" });
      renderChapter();
      showToast("已切換為 Claude 報告風排版");
      return;
    }
    if (["輕度偽裝", "輕度風"].includes(low)) {
      await patchSettings({ claude_style: "light" });
      renderChapter();
      showToast("已切換為輕度 Claude 風");
      return;
    }
    if (["純淨模式", "純淨閱讀", "純淨排版"].includes(low)) {
      await patchSettings({ claude_style: "plain" });
      renderChapter();
      showToast("已切換為純淨小說排版");
      return;
    }
    if (["關閉串流", "一次顯示", "取消串流"].includes(low)) {
      await patchSettings({ claude_stream: "off" });
      cancelActiveStream(true);
      showToast("已切換為一次全部顯示");
      return;
    }
    if (["開啟串流", "串流模式", "標準串流"].includes(low)) {
      await patchSettings({ claude_stream: "normal" });
      showToast("已開啟 Claude 串流輸出（標準）");
      return;
    }
    if (["快速串流"].includes(low)) {
      await patchSettings({ claude_stream: "fast" });
      showToast("已切換為 Claude 串流輸出（快速）");
      return;
    }
    if (["慢速串流"].includes(low)) {
      await patchSettings({ claude_stream: "slow" });
      showToast("已切換為 Claude 串流輸出（慢速沉浸）");
      return;
    }

    // Jump to chapter number (e.g. "第200章", "跳到150", "ch 12")
    const mJump = norm.match(/^(?:跳[轉转到至]?|看|去|前往)?\s*(?:第\s*(\d+)\s*[章回節节]?|(?:ch|chapter|#)\s*(\d+))$/i);
    if (mJump && state.chapters.length > 0) {
      const targetNum = parseInt(mJump[1] || mJump[2], 10);
      if (!Number.isNaN(targetNum) && targetNum > 0) {
        if (state.bossMode) setBossMode(false);
        state.lastUserPrompt = val;
        await jumpToChapterNumber(targetNum);
        return;
      }
    }

    // Explicit search prefix (e.g. "搜尋 詭秘之主")
    const mSearch = val.match(/^(?:搜尋|搜索|找書|找)\s+(.+)$/);
    if (mSearch) {
      await handleUrlOrSearch(mSearch[1]);
      return;
    }

    state.lastUserPrompt = val.startsWith("http") ? "" : val;
    await handleUrlOrSearch(val);
  }

  async function cycleZhMode() {
    const idx = ZH_ORDER.indexOf(state.settings.zh_convert);
    const next = ZH_ORDER[(idx + 1) % ZH_ORDER.length];
    await patchSettings({ zh_convert: next }, true);
    showToast(ZH_LABELS[next]);
  }

  async function saveCurrentScrollNow(showMsg = true) {
    if (!state.activeBook || !state.chapter) {
      if (showMsg) showToast("目前尚未載入章節");
      return;
    }
    const activeTurn = el("active-chapter-turn");
    const relScroll = activeTurn
      ? Math.max(0, el("reader-scroll").scrollTop - activeTurn.offsetTop)
      : el("reader-scroll").scrollTop;
    await apiCall(
      "save_scroll",
      state.activeBook.book_id,
      state.chapter.index,
      state.chapter.raw_title || state.chapter.title,
      relScroll
    );
    if (showMsg) showToast("已儲存目前閱讀進度");
  }

  function bindEvents() {
    document.querySelectorAll(".side-nav-item[data-panel]").forEach((btn) => {
      btn.addEventListener("click", () => switchLeftPanel(btn.dataset.panel));
    });

    el("btn-side-hamburger").addEventListener("click", () => {
      const sb = el("left-sidebar");
      if (sb.classList.contains("hidden")) {
        sb.classList.remove("hidden");
        el("resizer-left").classList.remove("hidden");
        el("topbar-sidebar-zone").classList.remove("compact");
      }
      const drawer = el("side-more-drawer");
      if (drawer) drawer.classList.toggle("hidden");
    });

    el("btn-nav-search").addEventListener("click", () => {
      switchLeftPanel("toc");
      const filterRow = el("toc-filter-row");
      if (filterRow) {
        const willShow = filterRow.classList.contains("hidden");
        filterRow.classList.toggle("hidden", !willShow);
        if (willShow) {
          setTimeout(() => el("toc-filter").focus(), 40);
        }
      }
    });

    el("btn-nav-more").addEventListener("click", () => {
      const drawer = el("side-more-drawer");
      if (drawer) drawer.classList.toggle("hidden");
    });

    el("btn-footer-device").addEventListener("click", () => {
      el("btn-toc-disguise").click();
    });

    el("btn-toggle-sidebar").addEventListener("click", () => {
      const hidden = el("left-sidebar").classList.toggle("hidden");
      el("resizer-left").classList.toggle("hidden", hidden);
      el("topbar-sidebar-zone").classList.toggle("compact", hidden);
    });
    el("btn-toggle-inspector").addEventListener("click", () => {
      const hidden = el("right-inspector").classList.toggle("hidden");
      el("resizer-right").classList.toggle("hidden", hidden);
    });

    function bindResizer(handleId, side) {
      const handle = el(handleId);
      const isLeft = side === "left";
      const cssVar = isLeft ? "--left-sidebar-w" : "--right-sidebar-w";
      const settingKey = isLeft ? "left_sidebar_width" : "right_sidebar_width";
      const defaultW = isLeft ? 268 : 260;
      const panelEl = el(isLeft ? "left-sidebar" : "right-inspector");
      const otherEl = el(isLeft ? "right-inspector" : "left-sidebar");

      let dragging = false;
      let startX = 0;
      let startW = defaultW;
      let latestW = defaultW;

      handle.addEventListener("mousedown", (e) => {
        if (e.button !== 0 || panelEl.classList.contains("hidden")) return;
        e.preventDefault();
        dragging = true;
        startX = e.clientX;
        startW = panelEl.getBoundingClientRect().width;
        latestW = Math.round(startW);
        document.body.classList.add("resizing");
        handle.classList.add("active");
      });

      document.addEventListener("mousemove", (e) => {
        if (!dragging) return;
        const dx = e.clientX - startX;
        const otherW = otherEl.classList.contains("hidden")
          ? 0
          : otherEl.getBoundingClientRect().width;
        const maxAllowed = Math.max(180, Math.min(480, window.innerWidth - otherW - 320));
        const raw = isLeft ? startW + dx : startW - dx;
        latestW = Math.round(Math.max(180, Math.min(maxAllowed, raw)));
        document.documentElement.style.setProperty(cssVar, `${latestW}px`);
      });

      document.addEventListener("mouseup", () => {
        if (!dragging) return;
        dragging = false;
        document.body.classList.remove("resizing");
        handle.classList.remove("active");
        patchSettings({ [settingKey]: latestW });
      });

      handle.addEventListener("dblclick", () => {
        document.documentElement.style.setProperty(cssVar, `${defaultW}px`);
        patchSettings({ [settingKey]: defaultW });
        showToast(isLeft ? "已重設左側欄寬度" : "已重設右側欄寬度");
      });
    }

    bindResizer("resizer-left", "left");
    bindResizer("resizer-right", "right");

    // Frameless window caption controls & 8-direction resize grips
    el("btn-win-min").addEventListener("click", () => apiCall("win_minimize"));
    const toggleMax = async () => {
      const res = await apiCall("win_toggle_maximize");
      if (res && res.ok) {
        document.body.classList.toggle("is-maximized", Boolean(res.maximized));
      }
    };
    el("btn-win-max").addEventListener("click", toggleMax);
    el("btn-win-close").addEventListener("click", () => apiCall("win_close"));
    el("topbar-drag-area").addEventListener("dblclick", toggleMax);

    document.querySelectorAll(".win-edge").forEach((edgeEl) => {
      edgeEl.addEventListener("mousedown", (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        apiCall("win_start_resize", edgeEl.dataset.edge);
      });
    });

    el("btn-mode-read").addEventListener("click", () => setBossMode(false));
    el("btn-mode-code").addEventListener("click", () => setBossMode(true));
    el("btn-side-boss").addEventListener("click", () => setBossMode(!state.bossMode));
    el("boss-switch").addEventListener("change", (e) => setBossMode(e.target.checked));

    el("btn-side-demo").addEventListener("click", async () => {
      applyStatePayload(await apiCall("open_demo"), 0, { stream: true });
      switchLeftPanel("toc");
    });

    el("btn-stream-skip").addEventListener("click", (e) => {
      e.stopPropagation();
      cancelActiveStream(true);
    });
    el("chapter-meta-pill").addEventListener("click", () => {
      if (state.stream.active) {
        cancelActiveStream(true);
        return;
      }
      const traceEl = el("thinking-trace-box");
      if (traceEl && traceEl.children.length > 0) {
        const nowHidden = traceEl.classList.toggle("hidden");
        el("chapter-meta-pill").classList.toggle("trace-open", !nowHidden);
      }
    });

    el("btn-prev-top").addEventListener("click", goPrevChapter);
    el("btn-next-top").addEventListener("click", goNextChapter);
    el("btn-prev-bottom").addEventListener("click", goPrevChapter);
    el("btn-next-bottom").addEventListener("click", goNextChapter);

    el("toc-filter").addEventListener("input", () => {
      if (state.tocSearchMode === "title") {
        renderToc();
      }
    });
    el("toc-filter").addEventListener("keydown", async (e) => {
      if (e.key !== "Enter" || state.tocSearchMode !== "content") return;
      if (!state.activeBook) {
        showToast("請先開啟小說");
        return;
      }
      const kw = el("toc-filter").value.trim();
      if (!kw) {
        renderTocSearchHits([], "");
        return;
      }
      const res = await apiCall("search_in_book", state.activeBook.book_id, kw);
      if (res && res.ok) {
        renderTocSearchHits(res.hits, kw);
      } else if (res) {
        showToast(res.error || "搜尋失敗");
      }
    });

    el("btn-toc-search-mode").addEventListener("click", () => {
      const next = state.tocSearchMode === "title" ? "content" : "title";
      state.tocSearchMode = next;
      const btn = el("btn-toc-search-mode");
      btn.textContent = next === "content" ? "內文" : "標題";
      btn.classList.toggle("active", next === "content");
      el("toc-filter").placeholder =
        next === "content" ? "搜尋已快取章節內文 (Enter)..." : "過濾章節標題...";
      if (next === "content") {
        renderTocSearchHits([], el("toc-filter").value.trim());
      } else {
        renderToc();
      }
    });

    el("btn-toc-disguise").addEventListener("click", async () => {
      const nextVal = !Boolean(state.settings.toc_disguise);
      await patchSettings({ toc_disguise: nextVal });
      renderChapter();
      renderToc();
      showToast(nextVal ? "已偽裝左側目錄與書名" : "已顯示真實章節目錄");
    });

    el("btn-toc-prefetch").addEventListener("click", async () => {
      if (!state.activeBook) {
        showToast("請先開啟小說");
        return;
      }
      const startIdx = state.chapter ? state.chapter.index + 1 : 0;
      const res = await apiCall("start_prefetch_batch", state.activeBook.book_id, startIdx, 30);
      if (!res || !res.ok) {
        showToast(res ? res.error : "無法啟動預載");
        return;
      }
      if (!res.running) {
        showToast(`接下來 ${res.total} 章皆已在快取中`);
        return;
      }
      el("prefetch-bar").classList.remove("hidden");
      el("prefetch-text").textContent = `背景預載中：${res.done}/${res.total}`;
      clearInterval(state.prefetchTimer);
      state.prefetchTimer = setInterval(async () => {
        const st = await apiCall("get_prefetch_status");
        if (!st || !st.ok) {
          clearInterval(state.prefetchTimer);
          return;
        }
        el("prefetch-text").textContent = `背景預載中：${st.done}/${st.total}`;
        if (!st.running) {
          clearInterval(state.prefetchTimer);
          el("prefetch-bar").classList.add("hidden");
          const downloaded = Math.max(0, st.done - st.cached_skipped - st.failed);
          showToast(`預載完成：新下載 ${downloaded} 章，已快取 ${st.cached_skipped} 章`);
        }
      }, 650);
    });

    el("btn-prefetch-cancel").addEventListener("click", async () => {
      clearInterval(state.prefetchTimer);
      await apiCall("cancel_prefetch_batch");
      el("prefetch-bar").classList.add("hidden");
      showToast("已停止背景預載");
    });

    el("btn-import-local").addEventListener("click", async () => {
      showToast("請選擇本機 .txt 或 .epub 小說檔...", 2000);
      const res = await apiCall("import_local_novel", null);
      if (!res || res.cancelled) return;
      if (!res.ok) {
        showToast(res.error || "匯入失敗", 4000);
        return;
      }
      applyStatePayload(res, 0, { stream: true });
      switchLeftPanel("toc");
      showToast(`已匯入《${res.active_book.title}》（${res.chapters.length} 章）`);
    });

    el("btn-check-updates").addEventListener("click", async () => {
      showToast("正在檢查書架全部線上小說更新...", 3000);
      const res = await apiCall("check_bookshelf_updates");
      if (!res || !res.ok) {
        showToast("更新檢查失敗");
        return;
      }
      if (res.books) state.books = res.books;
      state.bookUpdates = {};
      for (const u of res.updated || []) {
        state.bookUpdates[u.book_id] = u.added;
        if (state.activeBook && state.activeBook.book_id === u.book_id) {
          const rf = await apiCall("refresh_toc", u.book_id);
          if (rf && rf.ok && rf.chapters) state.chapters = rf.chapters;
        }
      }
      renderBookshelf();
      renderToc();
      if ((res.updated || []).length > 0) {
        showToast(`發現 ${res.updated.length} 本小說有新章節！`);
      } else {
        showToast(`已檢查 ${res.checked} 本小說，目前皆為最新章節`);
      }
    });

    el("btn-toc-refresh").addEventListener("click", async () => {
      if (!state.activeBook) return;
      showToast("正在更新目錄...");
      const res = await apiCall("refresh_toc", state.activeBook.book_id);
      if (res && res.ok) {
        if (res.books) state.books = res.books;
        if (res.chapters) state.chapters = res.chapters;
        renderToc();
        renderBookshelf();
        showToast("目錄更新完成");
      } else if (res) {
        showToast(res.error);
      }
    });

    el("btn-side-search-go").addEventListener("click", () => {
      handleUrlOrSearch(el("side-search-input").value);
    });
    el("side-search-input").addEventListener("keydown", (e) => {
      if (e.key === "Enter") handleUrlOrSearch(e.target.value);
    });

    // Settings controls
    el("btn-font-dec").addEventListener("click", () => {
      patchSettings({ font_size: Math.max(12, (state.settings.font_size || 15) - 1) });
    });
    el("btn-font-inc").addEventListener("click", () => {
      patchSettings({ font_size: Math.min(28, (state.settings.font_size || 15) + 1) });
    });
    el("set-font-size").addEventListener("input", (e) => {
      patchSettings({ font_size: Number(e.target.value) });
    });
    el("set-line-height").addEventListener("input", (e) => {
      patchSettings({ line_height: Number(e.target.value) });
    });
    el("set-desktop-width").addEventListener("change", (e) => {
      patchSettings({ desktop_width: e.target.value });
    });
    el("set-desktop-font").addEventListener("change", (e) => {
      patchSettings({ desktop_font: e.target.value });
    });
    el("set-claude-style").addEventListener("change", async (e) => {
      await patchSettings({ claude_style: e.target.value });
      renderChapter();
    });
    el("set-claude-stream").addEventListener("change", async (e) => {
      await patchSettings({ claude_stream: e.target.value });
      if (e.target.value === "off" && state.stream.active) {
        cancelActiveStream(true);
      }
    });
    if (el("set-claude-think")) {
      el("set-claude-think").addEventListener("input", (e) => {
        patchSettings({ claude_think_sec: Number(e.target.value) });
      });
    }
    el("set-toc-disguise").addEventListener("change", async (e) => {
      await patchSettings({ toc_disguise: e.target.value === "true" });
      renderChapter();
      renderToc();
    });
    el("set-disguise-prompt").addEventListener("change", (e) => {
      patchSettings({ disguise_prompt: e.target.value === "true" });
    });
    if (el("set-disguise-input")) {
      el("set-disguise-input").addEventListener("change", (e) => {
        patchSettings({ disguise_input: e.target.value === "true" });
        resetComposerDisguise();
        updateComposerPlaceholder();
      });
    }
    el("set-seamless-next").addEventListener("change", (e) => {
      patchSettings({ seamless_next: e.target.value === "true" });
      resetSeamlessPrime();
      updateSeamlessHintVisibility();
    });
    el("seamless-hint").addEventListener("click", () => {
      if (hasNextChapterAvailable()) {
        triggerSeamlessNextWithSimulatedChat();
      }
    });
    el("set-indent").addEventListener("change", (e) => {
      patchSettings({ desktop_indent: Number(e.target.value) });
    });
    el("set-spacing").addEventListener("change", (e) => {
      patchSettings({ paragraph_spacing: Number(e.target.value) });
    });
    el("set-zh").addEventListener("change", (e) => {
      patchSettings({ zh_convert: e.target.value }, true);
    });
    el("set-theme").addEventListener("change", (e) => {
      patchSettings({ theme: e.target.value });
    });
    el("btn-save-rules").addEventListener("click", async () => {
      const bookId = state.activeBook ? state.activeBook.book_id : null;
      const chIdx = state.chapter ? state.chapter.index : null;
      const res = await apiCall("save_custom_ad_rules", el("set-ad-rules").value, bookId, chIdx);
      if (res && res.ok) {
        if (res.chapter) {
          state.chapter = res.chapter;
          renderChapter({ stream: false });
          showToast("已儲存並即時套用去廣告規則");
        } else {
          showToast("已儲存自訂去廣告規則");
        }
      }
    });

    // More menu
    el("btn-more-menu").addEventListener("click", (e) => {
      e.stopPropagation();
      el("more-menu").classList.toggle("hidden");
    });
    document.addEventListener("click", () => el("more-menu").classList.add("hidden"));
    document.querySelectorAll(".dropdown-item").forEach((item) => {
      item.addEventListener("click", async () => {
        const act = item.dataset.action;
        if (act === "reload") await reloadCurrentChapter();
        else if (act === "refresh-toc") el("btn-toc-refresh").click();
        else if (act === "demo") applyStatePayload(await apiCall("open_demo"), 0, { stream: true });
        else if (act === "copy-chapter" && state.chapter) {
          try {
            await navigator.clipboard.writeText(
              `${state.chapter.title}\n\n${state.chapter.paragraphs.join("\n\n")}`
            );
            showToast("已複製本章全文");
          } catch {
            showToast("複製失敗");
          }
        }
      });
    });

    // Composer & quick buttons
    el("btn-composer-send").addEventListener("click", handleComposerSubmit);
    el("btn-composer-wave").addEventListener("click", goNextChapter);
    el("composer-input").addEventListener("focus", () => {
      if (state.seamlessTyping) cancelSeamlessTyping(false);
    });
    el("composer-input").addEventListener("paste", () => {
      resetComposerDisguise();
      state.composerDisguise.bypass = true;
    });
    el("composer-input").addEventListener("compositionstart", () => {
      state.composerDisguise.composing = true;
      cancelComposerAutoType();
    });
    el("composer-input").addEventListener("compositionend", () => {
      const inp = el("composer-input");
      const cd = state.composerDisguise;
      cd.composing = false;
      if (!isInputDisguiseActive()) return;
      const v = inp.value.trim();
      if (!v) return;
      if (/^(?:\/|https?:\/\/|上一章|上章|前一章|第\s*\d+|跳)/i.test(v)) {
        cd.bypass = true;
      } else {
        cd.target = pickWorkPromptForce();
        cd.pos = cd.target.length;
        inp.value = cd.target;
      }
    });
    el("composer-input").addEventListener("input", () => {
      if (el("composer-input").value === "" && !state.composerDisguise.composing) {
        resetComposerDisguise();
      }
    });
    el("composer-input").addEventListener("keydown", (e) => {
      if (state.seamlessTyping) cancelSeamlessTyping(false);
      const inp = el("composer-input");
      const cd = state.composerDisguise;

      if (e.key === "Tab" && !state.bossMode && state.chapter) {
        e.preventDefault();
        startComposerTabAutoType();
        return;
      }
      if (e.key === "Enter") {
        if (!cd.composing) handleComposerSubmit();
        return;
      }
      if (cd.composing || e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }
      if (e.key === "Backspace") {
        if (isInputDisguiseActive() && cd.target) {
          e.preventDefault();
          cancelComposerAutoType();
          cd.pos = Math.max(0, cd.pos - 2);
          inp.value = cd.target.slice(0, cd.pos);
          if (cd.pos === 0) cd.target = "";
        }
        return;
      }
      if (e.key.length === 1) {
        if (inp.value === "" && e.key === "/") {
          cd.bypass = true;
          return;
        }
        if (isInputDisguiseActive()) {
          e.preventDefault();
          cancelComposerAutoType();
          if (!cd.target) {
            cd.target = pickWorkPromptForce();
            cd.pos = 0;
          }
          cd.pos = Math.min(cd.target.length, cd.pos + 2 + Math.floor(Math.random() * 3));
          inp.value = cd.target.slice(0, cd.pos);
        }
      }
    });
    el("btn-composer-help").addEventListener("click", () => {
      showToast("盲打偽裝：隨便敲鍵或按 Tab 自動打出工作對話，Enter 送出下一章；以 / 開頭（如 /120、/s 書名、/boss）或貼網址可正常輸入", 5000);
    });
    el("btn-quick-zh").addEventListener("click", cycleZhMode);

    // Right Inspector realistic Claude actions
    el("btn-insp-save").addEventListener("click", () => saveCurrentScrollNow(true));
    el("btn-insp-rules").addEventListener("click", () => {
      switchLeftPanel("settings");
      setTimeout(() => el("set-ad-rules").focus(), 40);
    });
    el("btn-insp-memory").addEventListener("click", reloadCurrentChapter);
    el("btn-insp-reconnect").addEventListener("click", () => el("btn-toc-refresh").click());
    el("btn-insp-connect").addEventListener("click", () => el("btn-toc-refresh").click());
    el("btn-insp-more").addEventListener("click", () => {
      const extra = el("insp-extra-list");
      const hidden = extra.classList.toggle("hidden");
      el("btn-insp-more").textContent = hidden ? "Show more" : "Show less";
    });
    el("btn-insp-commit").addEventListener("click", async () => {
      await saveCurrentScrollNow(false);
      if (state.chapter) {
        try {
          await navigator.clipboard.writeText(
            `${state.chapter.title}\n\n${state.chapter.paragraphs.join("\n\n")}`
          );
          showToast("已儲存進度並複製本章內文");
          return;
        } catch {
          // ignore clipboard denial
        }
      }
      showToast("已儲存閱讀進度");
    });

    // Debounced scroll persistence
    el("reader-scroll").addEventListener("scroll", () => {
      if (!state.activeBook || !state.chapter || state.bossMode) return;
      clearTimeout(state.scrollTimer);
      state.scrollTimer = setTimeout(() => {
        saveCurrentScrollNow(false);
      }, 350);
    });

    // Seamless next-chapter continuation on bottom downward wheel nudge
    el("reader-scroll").addEventListener(
      "wheel",
      (e) => {
        if (
          e.deltaY <= 0 ||
          state.bossMode ||
          state.stream.active ||
          state.seamlessTyping ||
          state.settings.seamless_next === false ||
          !hasNextChapterAvailable() ||
          Date.now() < state.seamlessCooldownUntil
        ) {
          return;
        }
        if (!isAtReaderBottom(24)) {
          if (state.seamlessPrimed) resetSeamlessPrime();
          return;
        }
        const hint = el("seamless-hint");
        if (!state.seamlessPrimed) {
          state.seamlessPrimed = true;
          state.seamlessPrimedAt = Date.now();
          if (hint) {
            hint.classList.remove("hidden");
            hint.classList.add("primed");
            hint.textContent = "再向下滾動一次將自動輸入對話並續讀下一章 ›";
          }
          clearTimeout(state.seamlessPrimeTimer);
          state.seamlessPrimeTimer = setTimeout(resetSeamlessPrime, 1600);
          return;
        }
        if (Date.now() - state.seamlessPrimedAt < 180) {
          return;
        }
        triggerSeamlessNextWithSimulatedChat();
      },
      { passive: true }
    );

    // Global keyboard shortcuts
    document.addEventListener("keydown", (e) => {
      if (e.key === "F12" || e.key === "Escape") {
        e.preventDefault();
        setBossMode(!state.bossMode);
        return;
      }

      const tag = (document.activeElement && document.activeElement.tagName) || "";
      const isTyping = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
      if (isTyping) return;

      if (e.key === " " && !state.bossMode) {
        e.preventDefault();
        if (state.seamlessTyping) return;
        if (state.stream.active) {
          cancelActiveStream(true);
        } else if (
          state.settings.seamless_next !== false &&
          hasNextChapterAvailable() &&
          isAtReaderBottom(24)
        ) {
          triggerSeamlessNextWithSimulatedChat();
        } else {
          const scrollEl = el("reader-scroll");
          if (scrollEl) {
            scrollEl.scrollBy({
              top: Math.round(scrollEl.clientHeight * 0.85),
              behavior: "smooth",
            });
          }
        }
      } else if (e.key === "ArrowRight" || e.key === "n") {
        e.preventDefault();
        goNextChapter();
      } else if (e.key === "ArrowLeft" || e.key === "p") {
        e.preventDefault();
        goPrevChapter();
      } else if (e.key === "r") {
        e.preventDefault();
        reloadCurrentChapter();
      } else if (e.key === "/" || (e.ctrlKey && e.key.toLowerCase() === "k")) {
        e.preventDefault();
        el("composer-input").focus();
      }
    });
  }

  async function init() {
    bindEvents();
    const res = await apiCall("get_init_state");
    applyStatePayload(res);
  }

  window.addEventListener("pywebviewready", init);
})();
