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
      download_pace: "gentle",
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

  const THINKING_ACTION_VERBS = [
    "Loading tools  Issue Tracker MCP: Get Wiki content",
    "Running a command",
    "Searching workspace files",
    "Loading tools  CI Pipeline: Fetch build status",
    "Analyzing module output",
  ];

  const DEFAULT_THINKING_STEPS = [
    {
      intro: "本機工作區目前沒有對應的參考分支，我先改查團隊 Wiki 與近期變更紀錄，確認目前的選項與影響範圍。",
      steps: [
        "Read design notes and release spec",
        "Compare requests with current service logic",
        "Update tracking list with affected modules",
      ],
    },
    {
      intro: "",
      steps: [
        "Inspect workspace files and current status",
        "Check open issues and recent diffs",
        "Requery active sprint tickets and updates",
        "Summarize findings and pending actions",
        "Verify outputs and update local notes",
        "Check release status and prepare report",
      ],
    },
    {
      intro: "已定位到相關設定檔與測試紀錄，接著逐項比對預設值與例外處理分支。",
      steps: [
        "Parse recent logs and configuration state",
        "Compare branch changes against main",
        "Verify retry and timeout edge cases",
        "Run local regression test checks",
      ],
    },
    {
      intro: "",
      steps: [
        "Scan repository layout and entry points",
        "Cross-check ticket links and owners",
        "Inspect API response payloads and codes",
        "Validate schema compatibility rules",
        "Review pending follow-up action items",
        "Assemble final response checklist",
      ],
    },
  ];

  function pickThinkingPlan() {
    const custom = state.disguise && state.disguise.thinking_steps;
    const pool = Array.isArray(custom) && custom.length > 0 ? custom : DEFAULT_THINKING_STEPS;
    const picked = pool[Math.floor(Math.random() * pool.length)];
    if (Array.isArray(picked)) {
      return { intro: "", steps: picked.map((s) => String(s)) };
    }
    if (picked && typeof picked === "object" && Array.isArray(picked.steps)) {
      return {
        intro: String(picked.intro || ""),
        steps: picked.steps.map((s) => String(s)),
      };
    }
    return DEFAULT_THINKING_STEPS[0];
  }

  function pickThinkingSteps() {
    return pickThinkingPlan().steps;
  }

  function pickThinkingActionVerb(idx = 0) {
    const custom = state.disguise && state.disguise.thinking_actions;
    const pool = Array.isArray(custom) && custom.length > 0 ? custom : THINKING_ACTION_VERBS;
    return String(pool[idx % pool.length]);
  }

  function formatThoughtLabel(ms) {
    return `Thought for ${Math.max(1, Math.round(ms / 1000))}s`;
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
    "mcp-jira-cards",
    "terminal-log",
    "pr-checklist",
    "arch-diagram",
    "artifact-doc",
    "metrics-kpi",
    "timeline-incident",
    "json-payload",
    "decision-matrix",
    "mail-digest",
    "npd-schedule",
    "weekly-project-brief",
    "dqa-test-matrix",
    "confluence-wiki",
    "git-commit-log",
    "serial-debug-log",
    "sprint-board",
    "meeting-action-items",
    "memory-rules",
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
    if (el("set-download-pace")) {
      el("set-download-pace").value = s.download_pace || "gentle";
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
    if (!flush && el("thinking-intro")) {
      el("thinking-intro").classList.add("hidden");
      el("thinking-intro").textContent = "";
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
    const thoughtPlan = useThinking ? pickThinkingPlan() : { intro: "", steps: [] };
    const thoughtLines = thoughtPlan.steps;
    const thoughtIntro = thoughtPlan.intro;
    const runId = ++state.stream.runId;
    state.stream.active = true;

    const tempDiv = document.createElement("div");
    renderClaudeFormattedBody(tempDiv, ch, styleMode);

    const titleEl = el("chapter-title");
    const metaEl = el("chapter-meta-text");
    const metaPill = el("chapter-meta-pill");
    const introEl = el("thinking-intro");
    const traceEl = el("thinking-trace-box");
    const footerEl = el("chapter-nav-footer");

    const DONE_CHECK_SVG =
      '<svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';

    const renderTaskStepRows = (activeIdx, allDone = false) => {
      if (!traceEl) return;
      if (traceEl.children.length !== thoughtLines.length) {
        traceEl.innerHTML = "";
        for (const line of thoughtLines) {
          const row = document.createElement("div");
          row.className = "think-step-row step-pending";
          const ico = document.createElement("span");
          ico.className = "think-step-icon";
          const txt = document.createElement("span");
          txt.className = "think-step-text";
          txt.textContent = line;
          row.appendChild(ico);
          row.appendChild(txt);
          traceEl.appendChild(row);
        }
      }
      Array.from(traceEl.children).forEach((row, idx) => {
        const ico = row.querySelector(".think-step-icon");
        const isDone = allDone || idx < activeIdx;
        const isActive = !allDone && idx === activeIdx;
        row.classList.toggle("step-done", isDone);
        row.classList.toggle("step-active", isActive);
        row.classList.toggle("step-pending", !isDone && !isActive);
        if (ico) ico.innerHTML = isDone ? DONE_CHECK_SVG : "";
      });
    };

    const setThinkingStatus = (verb, elapsedMs) => {
      const secs = Math.floor(elapsedMs / 1000);
      metaEl.innerHTML = "";
      metaEl.appendChild(document.createTextNode(verb));
      const sp = document.createElement("span");
      sp.className = "think-elapsed";
      sp.textContent = `${secs}s`;
      metaEl.appendChild(sp);
    };

    const stopThinkingPhase = () => {
      if (state.stream.thinkInterval !== null) {
        clearInterval(state.stream.thinkInterval);
        state.stream.thinkInterval = null;
      }
      if (metaPill) metaPill.classList.remove("is-thinking", "trace-open");
      if (introEl) {
        introEl.classList.add("hidden");
        introEl.textContent = "";
      }
      if (traceEl) {
        if (thoughtLines.length > 0) {
          renderTaskStepRows(thoughtLines.length, true);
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
    if (useThinking) {
      setThinkingStatus(pickThinkingActionVerb(0), 0);
    } else {
      metaEl.textContent = finalMetaText;
    }
    if (metaPill) {
      metaPill.classList.toggle("is-thinking", useThinking);
      metaPill.classList.toggle("trace-open", thoughtLines.length > 0);
    }
    if (introEl) {
      introEl.textContent = thoughtIntro;
      introEl.classList.toggle("hidden", !thoughtIntro);
    }
    if (traceEl) {
      traceEl.innerHTML = "";
      traceEl.classList.toggle("hidden", thoughtLines.length === 0);
    }

    const isCancelled = () => state.stream.runId !== runId;
    if (useThinking) {
      renderTaskStepRows(0, false);
      state.stream.thinkInterval = setInterval(() => {
        if (isCancelled()) {
          clearInterval(state.stream.thinkInterval);
          state.stream.thinkInterval = null;
          return;
        }
        const elapsed = performance.now() - thinkStartedAt;
        const n = Math.max(1, thoughtLines.length);
        const activeIdx = Math.min(n - 1, Math.floor((elapsed / Math.max(1, thinkDurationMs)) * n));
        renderTaskStepRows(activeIdx, false);
        setThinkingStatus(pickThinkingActionVerb(activeIdx), elapsed);
      }, 150);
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
      } else if (node.classList.contains("mcp-tool-card")) {
        queue.push({ kind: "mcp-card", sourceEl: node });
      } else if (node.classList.contains("claude-term-card")) {
        queue.push({ kind: "term-card", sourceEl: node });
      } else if (node.classList.contains("claude-files-card")) {
        queue.push({ kind: "files-card", sourceEl: node });
      } else if (node.classList.contains("claude-diagram-card")) {
        queue.push({ kind: "diagram-card", sourceEl: node });
      } else if (node.classList.contains("claude-kpi-grid")) {
        queue.push({ kind: "kpi-grid", sourceEl: node });
      } else if (node.classList.contains("claude-timeline")) {
        queue.push({ kind: "timeline", sourceEl: node });
      } else if (node.classList.contains("claude-json-card")) {
        queue.push({ kind: "json-card", sourceEl: node });
      } else if (node.classList.contains("claude-compare-grid")) {
        queue.push({ kind: "compare-grid", sourceEl: node });
      } else if (node.classList.contains("claude-mail-card")) {
        queue.push({ kind: "rows-card", sourceEl: node, headerSel: ".claude-mail-header", rowSel: ".claude-mail-row" });
      } else if (node.classList.contains("claude-gate-card")) {
        queue.push({ kind: "rows-card", sourceEl: node, headerSel: ".claude-gate-header", rowSel: ".claude-gate-row" });
      } else if (node.classList.contains("claude-brief-card")) {
        queue.push({ kind: "rows-card", sourceEl: node, headerSel: ".claude-brief-crumb", rowSel: ".claude-brief-sec" });
      } else if (node.classList.contains("claude-qa-card")) {
        queue.push({ kind: "rows-card", sourceEl: node, headerSel: ".claude-qa-header", rowSel: ".claude-qa-row" });
      } else if (
        node.classList.contains("claude-artifact-card") ||
        node.classList.contains("claude-callout")
      ) {
        queue.push({ kind: "atomic-block", sourceEl: node });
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
        if (blockClone.classList.contains("claude-artifact-card")) {
          const hdr = blockClone.querySelector(".claude-artifact-header");
          const prev = blockClone.querySelector(".claude-artifact-preview");
          if (hdr && prev) {
            hdr.addEventListener("click", () => prev.classList.toggle("hidden"));
          }
        }
        bodyEl.appendChild(blockClone);
        schedule(runNextBlock, profile.blockPauseMs);
        return;
      }

      if (item.kind === "term-card" || item.kind === "diagram-card") {
        const cardClone = item.sourceEl.cloneNode(false);
        const isTerm = item.kind === "term-card";
        const srcHdr = item.sourceEl.querySelector(
          isTerm ? ".claude-term-header" : ".claude-diagram-header"
        );
        if (srcHdr) cardClone.appendChild(srcHdr.cloneNode(true));
        const srcBody = item.sourceEl.querySelector(
          isTerm ? ".claude-term-body" : ".claude-diagram-pre"
        );
        const bodyClone = srcBody ? srcBody.cloneNode(false) : null;
        if (bodyClone) cardClone.appendChild(bodyClone);
        cardClone.classList.add("stream-row-in");
        bodyEl.appendChild(cardClone);

        const lines = srcBody
          ? Array.from(srcBody.querySelectorAll(isTerm ? ".claude-term-line" : ".claude-diagram-line"))
          : [];
        let lIdx = 0;
        const pumpLine = () => {
          if (isCancelled()) return;
          if (lIdx >= lines.length) {
            schedule(runNextBlock, profile.blockPauseMs);
            return;
          }
          const lineClone = lines[lIdx++].cloneNode(true);
          lineClone.classList.add("stream-row-in");
          if (bodyClone) bodyClone.appendChild(lineClone);
          schedule(pumpLine, Math.max(25, Math.round(profile.tableRowMs * 0.75)));
        };
        pumpLine();
        return;
      }

      if (item.kind === "files-card") {
        const cardClone = item.sourceEl.cloneNode(false);
        const srcHdr = item.sourceEl.querySelector(".claude-files-header");
        if (srcHdr) cardClone.appendChild(srcHdr.cloneNode(true));
        cardClone.classList.add("stream-row-in");
        bodyEl.appendChild(cardClone);

        const rows = Array.from(item.sourceEl.querySelectorAll(".claude-file-row"));
        let rIdx = 0;
        const pumpFile = () => {
          if (isCancelled()) return;
          if (rIdx >= rows.length) {
            schedule(runNextBlock, profile.blockPauseMs);
            return;
          }
          const rowClone = rows[rIdx++].cloneNode(true);
          rowClone.classList.add("stream-row-in");
          cardClone.appendChild(rowClone);
          schedule(pumpFile, profile.tableRowMs);
        };
        pumpFile();
        return;
      }

      if (item.kind === "rows-card") {
        const cardClone = item.sourceEl.cloneNode(false);
        const srcHdr = item.sourceEl.querySelector(item.headerSel);
        if (srcHdr) cardClone.appendChild(srcHdr.cloneNode(true));
        cardClone.classList.add("stream-row-in");
        bodyEl.appendChild(cardClone);

        const rows = Array.from(item.sourceEl.querySelectorAll(item.rowSel));
        let rIdx = 0;
        const pumpRowItem = () => {
          if (isCancelled()) return;
          if (rIdx >= rows.length) {
            schedule(runNextBlock, profile.blockPauseMs);
            return;
          }
          const rClone = rows[rIdx++].cloneNode(true);
          rClone.classList.add("stream-row-in");
          cardClone.appendChild(rClone);
          schedule(pumpRowItem, profile.tableRowMs);
        };
        pumpRowItem();
        return;
      }

      if (item.kind === "kpi-grid" || item.kind === "compare-grid") {
        const gridClone = item.sourceEl.cloneNode(false);
        bodyEl.appendChild(gridClone);
        const cards = Array.from(item.sourceEl.children);
        let cIdx = 0;
        const pumpCard = () => {
          if (isCancelled()) return;
          if (cIdx >= cards.length) {
            schedule(runNextBlock, profile.blockPauseMs);
            return;
          }
          const cClone = cards[cIdx++].cloneNode(true);
          cClone.classList.add("stream-row-in");
          gridClone.appendChild(cClone);
          schedule(pumpCard, profile.tableRowMs);
        };
        pumpCard();
        return;
      }

      if (item.kind === "timeline") {
        const tlClone = item.sourceEl.cloneNode(false);
        const srcHdr = item.sourceEl.querySelector(".claude-tl-header");
        if (srcHdr) tlClone.appendChild(srcHdr.cloneNode(true));
        const listClone = document.createElement("div");
        listClone.className = "claude-tl-list";
        tlClone.appendChild(listClone);
        tlClone.classList.add("stream-row-in");
        bodyEl.appendChild(tlClone);

        const items = Array.from(item.sourceEl.querySelectorAll(".claude-tl-item"));
        let iIdx = 0;
        const pumpTl = () => {
          if (isCancelled()) return;
          if (iIdx >= items.length) {
            schedule(runNextBlock, profile.blockPauseMs);
            return;
          }
          const elItem = items[iIdx++].cloneNode(true);
          elItem.classList.add("stream-row-in");
          listClone.appendChild(elItem);
          schedule(pumpTl, profile.tableRowMs);
        };
        pumpTl();
        return;
      }

      if (item.kind === "json-card") {
        const jClone = item.sourceEl.cloneNode(false);
        const srcHdr = item.sourceEl.querySelector(".claude-json-header");
        if (srcHdr) jClone.appendChild(srcHdr.cloneNode(true));
        const bodyClone = document.createElement("div");
        bodyClone.className = "claude-json-body";
        jClone.appendChild(bodyClone);
        jClone.classList.add("stream-row-in");
        bodyEl.appendChild(jClone);

        const lines = Array.from(item.sourceEl.querySelectorAll(".claude-json-line"));
        let lIdx = 0;
        const pumpJson = () => {
          if (isCancelled()) return;
          if (lIdx >= lines.length) {
            schedule(runNextBlock, profile.blockPauseMs);
            return;
          }
          const ln = lines[lIdx++].cloneNode(true);
          ln.classList.add("stream-row-in");
          bodyClone.appendChild(ln);
          schedule(pumpJson, Math.max(22, Math.round(profile.tableRowMs * 0.65)));
        };
        pumpJson();
        return;
      }

      if (item.kind === "mcp-card") {
        const cardClone = item.sourceEl.cloneNode(false);
        const srcHeader = item.sourceEl.querySelector(".mcp-card-header");
        const srcBody = item.sourceEl.querySelector(".mcp-card-body");
        if (srcHeader) {
          const hdrClone = srcHeader.cloneNode(true);
          cardClone.appendChild(hdrClone);
        }
        if (!srcBody) {
          cardClone.classList.add("stream-row-in");
          bodyEl.appendChild(cardClone);
          schedule(runNextBlock, profile.blockPauseMs);
          return;
        }
        const bodyClone = srcBody.cloneNode(false);
        const srcBar = srcBody.querySelector(".mcp-results-bar");
        if (srcBar) bodyClone.appendChild(srcBar.cloneNode(true));
        const srcList = srcBody.querySelector(".mcp-results-list");
        const listClone = srcList ? srcList.cloneNode(false) : null;
        if (listClone) bodyClone.appendChild(listClone);
        const srcFooter = srcBody.querySelector(".mcp-card-footer");
        if (srcFooter) bodyClone.appendChild(srcFooter.cloneNode(true));
        cardClone.appendChild(bodyClone);
        cardClone.classList.add("stream-row-in");
        const mountedHeader = cardClone.querySelector(".mcp-card-header");
        if (mountedHeader) {
          mountedHeader.addEventListener("click", () => {
            bodyClone.classList.toggle("hidden");
          });
        }
        bodyEl.appendChild(cardClone);

        const rows = srcList ? Array.from(srcList.querySelectorAll(".mcp-issue-row")) : [];
        let rIdx = 0;
        const pumpIssueRow = () => {
          if (isCancelled()) return;
          if (rIdx >= rows.length) {
            schedule(runNextBlock, profile.blockPauseMs);
            return;
          }
          const rowClone = rows[rIdx++].cloneNode(true);
          rowClone.classList.add("stream-row-in");
          if (listClone) listClone.appendChild(rowClone);
          schedule(pumpIssueRow, profile.tableRowMs);
        };
        pumpIssueRow();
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
    if (el("thinking-intro")) {
      el("thinking-intro").classList.add("hidden");
      el("thinking-intro").textContent = "";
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
    "mcp-jira-cards": {
      topPill: "Ran a command on your computer, ran 2 commands, and 3 more steps ›",
      toolTitle: "Search issues using query",
      provider: "Issue Tracker MCP",
      footerText: "Open in Tracker",
      headings: ["查詢結果整理", "待追蹤項目說明", "近期狀態與結案進度"],
      links: ["sync_worker.py:142", "metrics_calc.ts:88"],
      codes: ["API-208", "CORE-112", "v2.4.1", "In Progress"],
      cards: [
        {
          rows: [
            {
              key: "API-208",
              summary: "[Service][v2.4.1][Metrics] Active counter jumping large values on reconnect...",
              status: "NEW",
              tone: "new-solid",
              avatar: "A",
              warm: true,
            },
          ],
        },
        {
          collapsed: true,
        },
        {
          warn: true,
          rows: [
            {
              key: "CORE-112",
              summary: "[Service][v2.4.0][Auth] Verification token doesn't refresh after idle...",
              status: "Analyzing/Fixing Bug (R&D)",
              tone: "progress",
            },
            {
              checked: true,
              key: "CORE-105",
              summary: "Worker 後端排程流程確認",
              status: "In Progress",
              tone: "progress",
            },
            {
              checked: true,
              key: "CORE-109",
              summary: "自動化測試執行流程",
              status: "In Progress",
              tone: "progress",
            },
            {
              key: "OPS-402",
              summary: "Service Pairing Integration",
              status: "In Progress",
              tone: "progress",
            },
            {
              key: "API-208",
              summary: "[Service][v2.4.1][Metrics] Active counter jumping large values on reconnect...",
              status: "New",
              tone: "new-outline",
              avatar: "A",
              warm: true,
            },
          ],
        },
        {
          rows: [
            {
              key: "CORE-114",
              summary: "[Web][v2.3.3] When paused, pressing the menu button displays stale summary...",
              status: "CLOSED",
              tone: "closed",
              avatar: "R",
              warm: true,
            },
            {
              checked: true,
              key: "UI-309",
              summary: "[Client] Batch config updater dialog flow review",
              status: "READY FOR CODE REVIEW",
              tone: "review",
              avatar: "K",
            },
          ],
        },
      ],
    },
    "terminal-log": {
      topPill: "Ran 3 bash commands (0 failed) ›",
      headings: ["執行紀錄與輸出確認", "測試覆蓋率觀察", "後續驗證步驟"],
      links: ["runner.py:88", "test_sync.py:142"],
      codes: ["pytest -q", "EXIT_OK", "timeout=30", "cache_hit"],
      terminals: [
        {
          cmd: "uv run pytest tests/test_sync.py -v",
          exitCode: 0,
          lines: [
            { text: "collected 14 items", tone: "dim" },
            { text: "tests/test_sync.py::test_retry_backoff PASSED      [ 28%]", tone: "ok" },
            { text: "tests/test_sync.py::test_cache_ttl_expiry PASSED     [ 64%]", tone: "ok" },
            { text: "tests/test_sync.py::test_empty_payload PASSED        [100%]", tone: "ok" },
            { text: "WARN  slow fixture detected: mock_broker (412ms)", tone: "warn" },
            { text: "================== 14 passed in 1.84s ==================", tone: "ok" },
          ],
        },
        {
          cmd: "git log -n 4 --oneline",
          exitCode: 0,
          lines: [
            { text: "a81c4f2 fix(sync): guard idle socket close on timeout", tone: "info" },
            { text: "5d90e1b feat(cache): expose TTL metrics counter", tone: "dim" },
            { text: "3b21a04 refactor(config): unify default retry policy", tone: "dim" },
            { text: "19f7d82 test(worker): add boundary assertions for batch=0", tone: "dim" },
          ],
        },
      ],
    },
    "pr-checklist": {
      topPill: "Reviewed 5 changed files, 2 suggestions ›",
      headings: ["主要審查意見", "次要與風格建議", "合併前確認清單"],
      links: ["api_handler.py:63", "retry_policy.py:29", "worker.ts:118"],
      codes: ["PR #142", "MAX_RETRIES", "Idempotency-Key", "v2.4.2"],
      filesCard: {
        title: "Changed files (4)",
        summary: "+184 -37",
        files: [
          { path: "src/core/retry_policy.py", add: 64, del: 12 },
          { path: "src/api/sync_handler.py", add: 52, del: 18 },
          { path: "src/config/defaults.yaml", add: 14, del: 7 },
          { path: "tests/test_retry_policy.py", add: 54, del: 0 },
        ],
      },
      callout: {
        title: "Review Summary",
        lines: ["整體方向正確，重試退避與例外清理邏輯清楚；建議先處理下方 1 個 P1 邊界條件再合併。"],
      },
      badges: ["P1", "P2", "Nit"],
    },
    "arch-diagram": {
      topPill: "Analyzed module call graph (4 files) ›",
      headings: ["狀態轉換說明", "關鍵限制與風險點", "建議觀察指標"],
      links: ["state_machine.py:51", "event_bus.ts:104"],
      codes: ["IDLE", "SYNCING", "BACKOFF", "ack_seq"],
      diagram: {
        title: "Sync State Flow (v2.4)",
        lines: [
          "┌────────────┐   enqueue    ┌────────────┐",
          "│    IDLE    │ ───────────► │   SYNCING  │",
          "└────────────┘              └─────┬──────┘",
          "       ▲                          │ timeout / 5xx",
          "       │ ack_ok                   ▼",
          "┌──────┴─────┐  retry_due   ┌────────────┐",
          "│  COMPLETE  │ ◄─────────── │  BACKOFF   │",
          "└────────────┘              └────────────┘",
        ],
      },
      callout: {
        title: "Design Note",
        lines: ["`BACKOFF` 狀態必須保留前一筆 `ack_seq`，避免重新連線時重複寫入同一批事件。"],
      },
    },
    "artifact-doc": {
      topPill: "Created artifact release_checklist.md ›",
      headings: ["整理重點", "部署順序與回滾策略", "注意事項"],
      links: ["CHANGELOG.md:14", "deploy.yml:72"],
      codes: ["v2.4.2", "smoke-test", "rollback", "feature_flag"],
      artifact: {
        title: "release_checklist_v2.4.md",
        subtitle: "Markdown · 86 lines · v2",
        preview: [
          "# Release Checklist — v2.4.2",
          "- [x] All unit & integration checks green",
          "- [x] Backward-compatible config migration verified",
          "- [ ] Monitor p95 latency for 30m post-deploy",
          "- [ ] Flip feature_flag to 100% after smoke test",
        ].join("\n"),
      },
      callout: {
        title: "Rollout Window",
        lines: ["建議於低峰時段先切 10% 流量觀察 15 分鐘，確認錯誤率無異常後再全量發布。"],
      },
    },
    "metrics-kpi": {
      topPill: "Queried telemetry snapshot (last 24h) ›",
      headings: ["指標趨勢分析", "異常區間與對照說明", "後續監控建議"],
      links: ["metrics_collector.py:64", "dashboard.ts:210"],
      codes: ["p95_latency", "error_rate", "cache_hit", "RSS"],
      kpis: [
        { label: "p95 Latency", value: "42 ms", delta: "▼ 18%", tone: "ok" },
        { label: "Cache Hit", value: "96.4%", delta: "▲ 2.1%", tone: "ok" },
        { label: "Error Rate", value: "0.18%", delta: "⚠ +0.06%", tone: "warn" },
        { label: "Avg RSS", value: "92 MB", delta: "STABLE", tone: "info" },
      ],
      callout: {
        title: "Benchmark Note",
        lines: ["整體延遲與快取命中率皆優於基準值；建議持續觀察 `0.18%` 逾時重試比例是否來自外部端點尖峰。"],
      },
    },
    "timeline-incident": {
      topPill: "Reconstructed event timeline from 3 logs ›",
      headings: ["事件脈絡整理", "根因判定與恢復驗證", "預防措施"],
      links: ["event_log.py:129", "healthcheck.py:45"],
      codes: ["TIMEOUT_RETRY", "ACK_OK", "grace_period"],
      timeline: {
        title: "Event Trace · Session #482",
        meta: "UTC+8",
        events: [
          { time: "14:02:18", tone: "info", msg: "Client session connected; negotiated protocol v2.4." },
          { time: "14:05:09", tone: "warn", msg: "No signal window detected (3 consecutive heartbeats missed)." },
          { time: "14:05:11", tone: "err", msg: "Upstream retry limit reached; fallback flag cleared prematurely." },
          { time: "14:05:19", tone: "info", msg: "Re-sync triggered with last acknowledged sequence number." },
          { time: "14:05:24", tone: "ok", msg: "Session recovered; metrics stream returned to steady state." },
        ],
      },
    },
    "json-payload": {
      topPill: "Inspected protocol payload schema ›",
      headings: ["欄位定義說明", "邊界條件檢查", "相容性注意事項"],
      links: ["payload_schema.py:38", "serializer.ts:91"],
      codes: ["protocol_ver", "seq_id", "keep_alive", "status"],
      payload: {
        method: "POST",
        endpoint: "/v2/sync/heartbeat",
        status: "200 OK · 14ms",
        lines: [
          "{",
          '  "session_id": "sess_94a1c8e2",',
          '  "protocol_ver": "2.4.2",',
          '  "seq_id": 10842,',
          '  "keep_alive": true,',
          '  "metrics": {',
          '    "latency_ms": 14,',
          '    "retry_count": 0,',
          '    "status": "CONNECTED"',
          "  }",
          "}",
        ],
      },
    },
    "decision-matrix": {
      topPill: "Compared 2 implementation options ›",
      headings: ["方案權衡說明", "影響範圍評估", "建議落地順序"],
      links: ["adapter_base.py:55", "config_defaults.yaml:18"],
      codes: ["Option A", "Option B", "feature_flag", "rollback"],
      options: [
        {
          title: "Option A · Preserve State Flag",
          sub: "Minimal patch in handler",
          recommended: true,
          points: [
            "Only touches 1 branch in retry handler",
            "Zero protocol schema breaking changes",
            "Easy regression coverage & fast rollback",
          ],
        },
        {
          title: "Option B · Extend Grace Window",
          sub: "Timer-based debounce layer",
          recommended: false,
          points: [
            "Handles brief RF dropouts uniformly",
            "Requires tuning per device profile",
            "Delays real disconnect detection by 2–5s",
          ],
        },
      ],
      callout: {
        title: "Recommendation",
        lines: ["建議先採用 **Option A** 快速止血並補上單元測試；若後續壓測仍出現抖動，再評估導入 **Option B** 的可調式寬限期。"],
      },
    },
    "mail-digest": {
      topPill: "Synced inbox digest (12 archived, 3 action items) ›",
      headings: ["待回覆信件彙整", "同步通知摘要", "後續追蹤事項"],
      links: ["mail_sync.py:92", "triage_rules.yaml:18"],
      codes: ["ACTION", "URGENT", "W51", "follow-up"],
      mailCard: {
        title: "Mail Sync · Weekly Digest",
        meta: "3 action · 12 archived",
        rows: [
          { time: "12/22 11:25", sender: "Product PM", subj: "Updated requirements draft for next release", tag: "ACTION", tone: "action" },
          { time: "12/22 09:10", sender: "QA Automation", subj: "Nightly test suite summary — 2 flaky cases", tag: "URGENT", tone: "urgent" },
          { time: "12/21 18:55", sender: "Platform Team", subj: "Re: Protocol compatibility check on v2.4", tag: "ACTION", tone: "action" },
          { time: "12/21 14:20", sender: "Release Bot", subj: "Staging build deployed successfully", tag: "FYI", tone: "fyi" },
        ],
      },
    },
    "npd-schedule": {
      topPill: "Checked project milestone tracker (4 active) ›",
      headings: ["里程碑進度說明", "延遲風險與相依項", "本週推進重點"],
      links: ["milestones.xlsx", "release_plan.md:44"],
      codes: ["Design Frozen", "Trial Run", "Pilot Run"],
      gateCard: {
        title: "Project Milestones · Gate Tracker",
        meta: "2026 Q4 – 2027 Q1",
        rows: [
          { name: "Service Core v2", next: "Trial Run Review", date: "2027/01/15", pct: 75, badge: "On Track", tone: "ok" },
          { name: "Client Portal", next: "Spec Frozen", date: "2026/12/28", pct: 55, badge: "On Track", tone: "ok" },
          { name: "Edge Gateway", next: "Pilot Build Eval", date: "2027/02/01", pct: 68, badge: "+21d", tone: "warn" },
          { name: "Legacy Migrator", next: "Production Permit", date: "2026/12/31", pct: 85, badge: "+45d", tone: "late" },
        ],
      },
    },
    "weekly-project-brief": {
      topPill: "Drafted weekly wiki update (2 sections updated) ›",
      headings: ["跨團隊同步重點", "尚待確認項目 (TBC)", "下週預期目標"],
      links: ["weekly_update_draft.md", "roadmap_q1.md"],
      codes: ["TBC", "NEW", "EPIC-501", "v2.4.2"],
      briefCard: {
        crumb: "wiki / spaces / ENG / Weekly-Update-Draft",
        meta: "Draft",
        sections: [
          {
            title: "Core Service",
            key: "EPIC-501",
            isNew: true,
            bullets: [
              { text: "QA round completed; 2 minor issues fixed in v2.4.2 and returned for verification." },
              { text: "Next integration test window scheduled for Dec 21–26.", tbc: true },
            ],
          },
          {
            title: "Client UI & Auth",
            key: "EPIC-504",
            isNew: true,
            bullets: [
              { text: "Updated login timeout flow and confirmation dialog per design review." },
              { text: "External partner sandbox credentials pending confirmation.", tbc: true },
            ],
          },
        ],
      },
    },
    "dqa-test-matrix": {
      topPill: "Compiled QA schedule & defect ratios ›",
      headings: ["測試排程概況", "阻塞項目分析", "驗證收斂建議"],
      links: ["qa_schedule_w51.xlsx", "defect_matrix.csv"],
      codes: ["Round 3", "Blocked", "PASS", "QA Review"],
      qaCard: {
        title: "QA Testing Plan · Active Rounds",
        meta: "W51 Schedule",
        rows: [
          { proj: "Core Service", round: "Test Round 3", dates: "12/21–12/26", owner: "QA-A", pass: 68, open: 22, block: 10 },
          { proj: "Client Web", round: "Regression R2", dates: "12/21–12/26", owner: "QA-B", pass: 76, open: 18, block: 6 },
          { proj: "Sync Worker", round: "Stress Round 2", dates: "12/24–01/02", owner: "QA-C", pass: 55, open: 35, block: 10 },
          { proj: "API Gateway", round: "Smoke Check", dates: "12/28–01/04", owner: "QA-A", pass: 84, open: 16, block: 0 },
        ],
      },
      callout: {
        title: "QA Note",
        lines: ["目前阻塞項目集中於外部相依端點測試環境，建議於下一輪回歸前先完成Mock設定驗證。"],
      },
    },
    "confluence-wiki": {
      topPill: "Fetched wiki page via Docs MCP ›",
      headings: ["文件重點摘要", "介面規格與差異", "待補充事項"],
      links: ["wiki/arch/cache-v2", "spec_notes.md:28"],
      codes: ["v2.4.2", "retry_policy", "grace_period", "TTL"],
      wikiCard: {
        crumb: "wiki / spaces / ENG / Architecture / Cache Policy v2",
        meta: "Docs MCP",
        title: "Cache Policy & Reconnection Handling Spec",
        badges: ["Updated 2d ago", "Owner: Platform Team", "Status: Draft"],
        bullets: [
          "Temporary heartbeat loss keeps the active session state during the configurable grace window.",
          "Explicit disconnect events clear ephemeral counters and emit a structured recovery audit entry.",
          "Backward-compatible fallback stays enabled when older client firmware omits the session token.",
        ],
        tags: ["cache-v2", "session-api", "protocol-spec", "v2.4.2"],
      },
    },
    "git-commit-log": {
      topPill: "Ran git log across 2 branches ›",
      headings: ["近期提交追蹤", "版本包含範圍確認", "合併前注意事項"],
      links: ["CHANGELOG.md:22", "pyproject.toml:3"],
      codes: ["origin/main", "HEAD~5", "cherry-pick", "tag"],
      gitCard: {
        title: "git log · origin/main (last 4 commits)",
        meta: "4 commits",
        rows: [
          { hash: "a81c4f2", msg: "fix(sync): preserve session flag during brief timeout", ticket: "CORE-108", author: "Alex", date: "2h ago", add: "+28", del: "-6" },
          { hash: "5d90e1b", msg: "feat(cache): expose hit-ratio counter in telemetry", ticket: "API-204", author: "Lin", date: "1d ago", add: "+64", del: "-12" },
          { hash: "3b21a04", msg: "refactor(config): unify default retry backoff policy", ticket: "OPS-401", author: "Sam", date: "2d ago", add: "+41", del: "-39" },
          { hash: "19f7d82", msg: "test(worker): cover empty payload and reconnect edge", ticket: "UI-309", author: "Kai", date: "3d ago", add: "+95", del: "-4" },
        ],
      },
    },
    "serial-debug-log": {
      topPill: "Parsed captured debug log (412 lines) ›",
      headings: ["異常區段分析", "時間序列判讀", "建議驗證步驟"],
      links: ["session_trace.log:184", "transport_mgr.py:92"],
      codes: ["ERR_TIMEOUT", "ACK_SEQ", "RETRY=2", "RSSI"],
      logCard: {
        title: "debug_trace.log · 115200 bps",
        meta: "filter: INFO|WARN|ERR",
        rows: [
          { ts: "14:02:18.10", lvl: "INFO", msg: "session_mgr: handshake ok, proto=v2.4.2 seq=1024" },
          { ts: "14:02:19.44", lvl: "INFO", msg: "heartbeat: tx ping ok (rtt=14ms)" },
          { ts: "14:02:21.80", lvl: "WARN", msg: "transport: missed 2 consecutive ack packets, entering grace" },
          { ts: "14:02:23.02", lvl: "ERR", msg: "session_mgr: fallback flag cleared prematurely (code=0x0002)" },
          { ts: "14:02:24.15", lvl: "INFO", msg: "recovery: re-synced using last_ack_seq=1026" },
        ],
      },
    },
    "sprint-board": {
      topPill: "Loaded active sprint board snapshot ›",
      headings: ["衝刺進度概況", "風險與阻塞項目", "本週收斂重點"],
      links: ["sprint_summary.md", "board_export.csv"],
      codes: ["To Do", "In Progress", "Review", "SP"],
      sprintCard: {
        title: "Sprint Board · Current Cycle",
        meta: "58% complete",
        pct: 58,
        columns: [
          {
            name: "To Do",
            tone: "todo",
            items: [
              { key: "API-209", title: "Audit rate-limit burst config" },
              { key: "OPS-406", title: "Document retry backoff defaults" },
            ],
          },
          {
            name: "In Progress",
            tone: "prog",
            items: [
              { key: "CORE-112", title: "Keep state on brief dropout" },
              { key: "UI-311", title: "Export dialog keyboard focus" },
            ],
          },
          {
            name: "Review & Done",
            tone: "done",
            items: [
              { key: "CORE-108", title: "Guard idle socket close" },
              { key: "API-204", title: "Add cache hit metric counter" },
            ],
          },
        ],
      },
    },
    "meeting-action-items": {
      topPill: "Summarized meeting notes (4 action items) ›",
      headings: ["決議事項整理", "待辦追蹤與分工", "下次會議確認點"],
      links: ["meeting_notes_w51.md", "action_tracker.xlsx"],
      codes: ["Owner", "Due", "Follow-up", "Sync"],
      meetingCard: {
        title: "Cross-Functional Engineering Sync",
        meta: "Dec 28 · 45m",
        attendees: ["PM Lead", "Platform", "QA Team", "Client Eng"],
        decisions: [
          "Keep current fallback default behind a feature flag until regression round completes.",
          "Share updated protocol test matrix before the next scheduled integration window.",
        ],
        actions: [
          { done: true, text: "Attach reproduction log for reconnect edge case", owner: "Alex", due: "12/29" },
          { done: false, text: "Confirm timeout threshold with client team", owner: "Lin", due: "01/03" },
          { done: false, text: "Publish updated smoke-test checklist", owner: "QA", due: "01/05" },
        ],
      },
    },
    "memory-rules": {
      topPill: "Added to memory ›",
      headings: ["已記錄的檢查規則", "套用情境說明", "後續協作方式"],
      links: ["MEMORY.md", "workspace_rules.md"],
      codes: ["rule", "checklist", "auto-verify", "context"],
      memoryCard: {
        title: "Added to memory",
        undoLabel: "Undo",
        items: [
          { tag: "NEW", tone: "new", text: "When checking whether a fix shipped, inspect both git branch tags and local dist artifacts before concluding it is missing." },
          { tag: "NEW", tone: "new", text: "Always filter out transient timeout noise before classifying an event as a hard session disconnect." },
          { tag: "UPDATED", tone: "upd", text: "Prefer concise status tables with ticket keys and owner tags when summarizing weekly engineering updates." },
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

  function createMcpCardElement(cardSpec, pack) {
    const card = document.createElement("div");
    card.className = "mcp-tool-card";
    const rows = Array.isArray(cardSpec && cardSpec.rows) ? cardSpec.rows : [];
    const isCollapsedOnly = Boolean(cardSpec && cardSpec.collapsed) || rows.length === 0;

    const header = document.createElement("div");
    header.className = "mcp-card-header" + (isCollapsedOnly ? " is-static" : "");

    const left = document.createElement("div");
    left.className = "mcp-card-header-left";
    const provIcon = document.createElement("span");
    provIcon.className = "mcp-provider-icon";
    provIcon.innerHTML =
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M7.2 12.6L2.5 21h5.1l2.8-5-3.2-3.4zm5.1-9.6L8.8 9.2l5.8 11.8H20L12.3 3z"/></svg>';
    const titleSpan = document.createElement("span");
    titleSpan.className = "mcp-card-title";
    titleSpan.textContent = (cardSpec && cardSpec.title) || (pack && pack.toolTitle) || "Search issues using query";
    const provSpan = document.createElement("span");
    provSpan.className = "mcp-card-provider";
    provSpan.textContent = `· ${(cardSpec && cardSpec.provider) || (pack && pack.provider) || "Issue Tracker MCP"}`;
    const infoDot = document.createElement("span");
    infoDot.className = "mcp-info-dot";
    infoDot.textContent = "i";
    left.appendChild(provIcon);
    left.appendChild(titleSpan);
    left.appendChild(provSpan);
    left.appendChild(infoDot);

    const right = document.createElement("div");
    right.className = "mcp-card-header-right";
    right.innerHTML =
      '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>' +
      '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/></svg>';

    header.appendChild(left);
    header.appendChild(right);
    card.appendChild(header);

    if (isCollapsedOnly) {
      return card;
    }

    const body = document.createElement("div");
    body.className = "mcp-card-body";

    const bar = document.createElement("div");
    bar.className = "mcp-results-bar";
    const barLeft = document.createElement("div");
    barLeft.className = "mcp-results-title-wrap";
    const badge = document.createElement("span");
    badge.className = "mcp-results-badge-icon";
    badge.innerHTML =
      '<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><path d="M12.2 2.2l-1.9 1.9 7.6 7.6-7.6 7.6 1.9 1.9 9.5-9.5-9.5-9.5zm-4.6 4.6L5.7 8.7 11 14l-5.3 5.3 1.9 1.9 7.2-7.2-7.2-7.2z"/></svg>';
    const barTitle = document.createElement("span");
    barTitle.textContent = (cardSpec && cardSpec.resultsLabel) || "Search results";
    barLeft.appendChild(badge);
    barLeft.appendChild(barTitle);

    const barMeta = document.createElement("div");
    barMeta.className = "mcp-results-meta";
    const refreshWrap = document.createElement("span");
    refreshWrap.className = "mcp-results-refresh";
    refreshWrap.innerHTML =
      'Just now <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>';
    barMeta.appendChild(refreshWrap);
    if (cardSpec && cardSpec.warn) {
      const warn = document.createElement("span");
      warn.className = "mcp-warn-diamond";
      warn.innerHTML =
        '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2L2 12l10 10 10-10L12 2zm1 14h-2v-2h2v2zm0-4h-2V7h2v5z"/></svg>';
      barMeta.appendChild(warn);
    }

    bar.appendChild(barLeft);
    bar.appendChild(barMeta);
    body.appendChild(bar);

    const list = document.createElement("div");
    list.className = "mcp-results-list";

    for (const r of rows) {
      const rowEl = document.createElement("div");
      rowEl.className = "mcp-issue-row";

      if (r.checked) {
        const chk = document.createElement("span");
        chk.className = "mcp-issue-check";
        chk.innerHTML =
          '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
        rowEl.appendChild(chk);
      } else {
        const sp = document.createElement("span");
        sp.className = "mcp-issue-spacer";
        rowEl.appendChild(sp);
      }

      const keyEl = document.createElement("span");
      keyEl.className = "mcp-issue-key";
      keyEl.textContent = r.key || "";
      rowEl.appendChild(keyEl);

      const sumEl = document.createElement("span");
      sumEl.className = "mcp-issue-summary";
      sumEl.textContent = r.summary || "";
      rowEl.appendChild(sumEl);

      const tone = r.tone || "new-outline";
      const pill = document.createElement("span");
      pill.className = `mcp-status-pill mcp-status-${tone}`;
      if (tone === "progress" || tone === "new-outline") {
        const dot = document.createElement("span");
        dot.className = "mcp-status-dot";
        pill.appendChild(dot);
      }
      pill.appendChild(document.createTextNode(r.status || "NEW"));
      rowEl.appendChild(pill);

      const av = document.createElement("span");
      av.className = "mcp-avatar" + (r.warm ? " warm" : "");
      if (r.avatar) {
        av.textContent = r.avatar;
      } else {
        av.innerHTML =
          '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="8" r="4"/><path d="M5 20c0-3.5 3.1-6 7-6s7 2.5 7 6"/></svg>';
      }
      rowEl.appendChild(av);

      list.appendChild(rowEl);
    }

    body.appendChild(list);

    const footer = document.createElement("div");
    footer.className = "mcp-card-footer";
    footer.textContent = (cardSpec && cardSpec.footerText) || (pack && pack.footerText) || "Open in Tracker";
    body.appendChild(footer);

    card.appendChild(body);
    header.addEventListener("click", () => {
      body.classList.toggle("hidden");
    });

    return card;
  }

  function renderMcpJiraCardsTemplate(bodyEl, paras, rng, isRich) {
    const pack = getTemplatePack("mcp-jira-cards");
    const cards = Array.isArray(pack.cards) ? pack.cards : [];
    let cardIdx = 0;

    if (isRich && pack.topPill) {
      bodyEl.appendChild(createToolPillElement(pack.topPill));
    }
    if (isRich && cardIdx < cards.length) {
      bodyEl.appendChild(createMcpCardElement(cards[cardIdx++], pack));
    }

    const totalParas = paras.length;
    const targetSections = Math.max(1, Math.min(totalParas, Math.max(cards.length - cardIdx + 1, 2)));
    const chunkBase = Math.max(1, Math.floor(totalParas / targetSections));
    let i = 0;
    let secIdx = 0;

    while (i < totalParas) {
      if (secIdx > 0 && secIdx % 2 === 1 && Array.isArray(pack.headings) && pack.headings.length > 0) {
        const hText = pack.headings[Math.floor(secIdx / 2) % pack.headings.length];
        bodyEl.appendChild(makeClaudeHeading(hText));
      }

      const maxTake = totalParas - i;
      const take =
        cardIdx < cards.length
          ? Math.min(maxTake, Math.max(1, Math.min(5, chunkBase)))
          : Math.min(maxTake, 3 + Math.floor(rng() * 3));

      if (secIdx === 1 && take >= 2) {
        const ul = document.createElement("ul");
        ul.className = "claude-list";
        for (let k = 0; k < take; k++) {
          const li = document.createElement("li");
          appendDecoratedParagraph(li, paras[i + k], rng, pack, k === 0);
          ul.appendChild(li);
        }
        bodyEl.appendChild(ul);
      } else {
        for (let k = 0; k < take; k++) {
          const p = document.createElement("p");
          appendDecoratedParagraph(p, paras[i + k], rng, pack, k === 0);
          bodyEl.appendChild(p);
        }
      }

      i += take;
      secIdx += 1;

      if (isRich && cardIdx < cards.length) {
        bodyEl.appendChild(createMcpCardElement(cards[cardIdx++], pack));
      }
    }

    while (isRich && cardIdx < cards.length) {
      bodyEl.appendChild(createMcpCardElement(cards[cardIdx++], pack));
    }

    if (isRich) {
      bodyEl.appendChild(createMsgActionsElement("Just now"));
    }
  }

  function createTerminalCardElement(spec) {
    const card = document.createElement("div");
    card.className = "claude-term-card";
    const hdr = document.createElement("div");
    hdr.className = "claude-term-header";
    const cmd = document.createElement("span");
    cmd.className = "claude-term-cmd";
    cmd.textContent = (spec && spec.cmd) || "pytest -q";
    const exit = document.createElement("span");
    exit.className = "claude-term-exit";
    exit.textContent = `Exit ${spec && spec.exitCode !== undefined ? spec.exitCode : 0}`;
    hdr.appendChild(cmd);
    hdr.appendChild(exit);
    card.appendChild(hdr);

    const body = document.createElement("div");
    body.className = "claude-term-body";
    for (const line of (spec && spec.lines) || []) {
      const div = document.createElement("div");
      const tone = typeof line === "object" && line.tone ? ` term-${line.tone}` : "";
      div.className = `claude-term-line${tone}`;
      div.textContent = typeof line === "object" ? line.text || "" : String(line);
      body.appendChild(div);
    }
    card.appendChild(body);
    return card;
  }

  function createFilesSummaryCardElement(spec) {
    const card = document.createElement("div");
    card.className = "claude-files-card";
    const hdr = document.createElement("div");
    hdr.className = "claude-files-header";
    const t = document.createElement("span");
    t.textContent = (spec && spec.title) || "Changed files";
    const meta = document.createElement("span");
    meta.className = "claude-files-header-meta";
    meta.textContent = (spec && spec.summary) || "";
    hdr.appendChild(t);
    hdr.appendChild(meta);
    card.appendChild(hdr);

    for (const f of (spec && spec.files) || []) {
      const row = document.createElement("div");
      row.className = "claude-file-row";
      const pathEl = document.createElement("span");
      pathEl.className = "claude-file-path";
      pathEl.textContent = f.path || "";

      const stats = document.createElement("span");
      stats.className = "claude-file-stats";
      const addNum = Number(f.add || 0);
      const delNum = Number(f.del || 0);
      if (addNum > 0) {
        const a = document.createElement("span");
        a.className = "code-diff-add";
        a.textContent = `+${addNum}`;
        stats.appendChild(a);
      }
      if (delNum > 0) {
        const d = document.createElement("span");
        d.className = "code-diff-del";
        d.textContent = `-${delNum}`;
        stats.appendChild(d);
      }
      const pips = document.createElement("span");
      pips.className = "claude-diff-pips";
      const total = Math.max(1, addNum + delNum);
      const addPips = Math.round((addNum / total) * 5);
      const delPips = Math.min(5 - addPips, Math.round((delNum / total) * 5));
      for (let i = 0; i < 5; i++) {
        const p = document.createElement("span");
        p.className = i < addPips ? "pip-add" : i < addPips + delPips ? "pip-del" : "pip-empty";
        pips.appendChild(p);
      }
      stats.appendChild(pips);

      row.appendChild(pathEl);
      row.appendChild(stats);
      card.appendChild(row);
    }
    return card;
  }

  function createDiagramCardElement(spec) {
    const card = document.createElement("div");
    card.className = "claude-diagram-card";
    const hdr = document.createElement("div");
    hdr.className = "claude-diagram-header";
    hdr.textContent = (spec && spec.title) || "Architecture Flow";
    card.appendChild(hdr);

    const pre = document.createElement("div");
    pre.className = "claude-diagram-pre";
    for (const line of (spec && spec.lines) || []) {
      const div = document.createElement("div");
      div.className = "claude-diagram-line";
      div.textContent = line;
      pre.appendChild(div);
    }
    card.appendChild(pre);
    return card;
  }

  function createArtifactCardElement(spec) {
    const card = document.createElement("div");
    card.className = "claude-artifact-card";
    const hdr = document.createElement("div");
    hdr.className = "claude-artifact-header";

    const ico = document.createElement("div");
    ico.className = "claude-artifact-icon";
    ico.innerHTML =
      '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg>';

    const meta = document.createElement("div");
    meta.className = "claude-artifact-meta";
    const title = document.createElement("div");
    title.className = "claude-artifact-title";
    title.textContent = (spec && spec.title) || "summary_report.md";
    const sub = document.createElement("div");
    sub.className = "claude-artifact-sub";
    sub.textContent = (spec && spec.subtitle) || "Markdown · v1";
    meta.appendChild(title);
    meta.appendChild(sub);

    const btn = document.createElement("span");
    btn.className = "claude-artifact-btn";
    btn.textContent = "Preview ⌄";

    hdr.appendChild(ico);
    hdr.appendChild(meta);
    hdr.appendChild(btn);
    card.appendChild(hdr);

    if (spec && spec.preview) {
      const prev = document.createElement("div");
      prev.className = "claude-artifact-preview hidden";
      prev.textContent = Array.isArray(spec.preview) ? spec.preview.join("\n") : String(spec.preview);
      card.appendChild(prev);
      hdr.addEventListener("click", () => {
        const hidden = prev.classList.toggle("hidden");
        btn.textContent = hidden ? "Preview ⌄" : "Hide ⌃";
      });
    }
    return card;
  }

  function createCalloutElement(spec) {
    const box = document.createElement("div");
    box.className = "claude-callout";
    if (spec && spec.title) {
      const t = document.createElement("div");
      t.className = "claude-callout-title";
      t.textContent = spec.title;
      box.appendChild(t);
    }
    for (const line of (spec && spec.lines) || []) {
      const p = document.createElement("p");
      appendRichInline(p, line);
      box.appendChild(p);
    }
    return box;
  }

  function renderTerminalLogTemplate(bodyEl, paras, rng, isRich) {
    const pack = getTemplatePack("terminal-log");
    const terms = Array.isArray(pack.terminals) ? pack.terminals : [];
    let tIdx = 0;

    if (isRich && pack.topPill) {
      bodyEl.appendChild(createToolPillElement(pack.topPill));
    }
    if (isRich && tIdx < terms.length) {
      bodyEl.appendChild(createTerminalCardElement(terms[tIdx++]));
    }

    let i = 0;
    let secIdx = 0;
    while (i < paras.length) {
      if (secIdx > 0 && Array.isArray(pack.headings) && pack.headings.length > 0) {
        bodyEl.appendChild(makeClaudeHeading(pack.headings[(secIdx - 1) % pack.headings.length]));
      }
      const take = Math.min(paras.length - i, 3 + Math.floor(rng() * 3));
      for (let k = 0; k < take; k++) {
        const p = document.createElement("p");
        appendDecoratedParagraph(p, paras[i + k], rng, pack, k === 0);
        bodyEl.appendChild(p);
      }
      i += take;
      secIdx += 1;
      if (isRich && tIdx < terms.length && (secIdx >= 2 || i >= paras.length)) {
        bodyEl.appendChild(createTerminalCardElement(terms[tIdx++]));
      }
    }
    while (isRich && tIdx < terms.length) {
      bodyEl.appendChild(createTerminalCardElement(terms[tIdx++]));
    }
    if (isRich) bodyEl.appendChild(createMsgActionsElement("Just now"));
  }

  function renderPrChecklistTemplate(bodyEl, paras, rng, isRich) {
    const pack = getTemplatePack("pr-checklist");
    if (isRich && pack.topPill) {
      bodyEl.appendChild(createToolPillElement(pack.topPill));
    }
    if (isRich && pack.filesCard) {
      bodyEl.appendChild(createFilesSummaryCardElement(pack.filesCard));
    }
    if (isRich && pack.callout) {
      bodyEl.appendChild(createCalloutElement(pack.callout));
    }

    const badges = Array.isArray(pack.badges) && pack.badges.length > 0 ? pack.badges : ["P1", "P2", "Nit"];
    let i = 0;
    let secIdx = 0;
    let badgeIdx = 0;
    while (i < paras.length) {
      if (Array.isArray(pack.headings) && pack.headings.length > 0) {
        bodyEl.appendChild(makeClaudeHeading(pack.headings[secIdx % pack.headings.length]));
      }
      const take = Math.min(paras.length - i, 3 + Math.floor(rng() * 3));
      if (secIdx % 2 === 0) {
        const ul = document.createElement("ul");
        ul.className = "claude-list";
        for (let k = 0; k < take; k++) {
          const li = document.createElement("li");
          if (isRich && badgeIdx < 4 && (k === 0 || rng() < 0.45)) {
            const label = badges[badgeIdx++ % badges.length];
            const b = document.createElement("span");
            const cls = label.toLowerCase() === "p1" ? "sev-p1" : label.toLowerCase() === "p2" ? "sev-p2" : "sev-nit";
            b.className = `claude-sev-badge ${cls}`;
            b.textContent = label;
            li.appendChild(b);
          }
          appendDecoratedParagraph(li, paras[i + k], rng, pack, k === 0);
          ul.appendChild(li);
        }
        bodyEl.appendChild(ul);
      } else {
        for (let k = 0; k < take; k++) {
          const p = document.createElement("p");
          appendDecoratedParagraph(p, paras[i + k], rng, pack, k === 0);
          bodyEl.appendChild(p);
        }
      }
      i += take;
      secIdx += 1;
    }
    if (isRich) bodyEl.appendChild(createMsgActionsElement("Just now"));
  }

  function renderArchDiagramTemplate(bodyEl, paras, rng, isRich) {
    const pack = getTemplatePack("arch-diagram");
    if (isRich && pack.topPill) {
      bodyEl.appendChild(createToolPillElement(pack.topPill));
    }
    if (isRich && pack.diagram) {
      bodyEl.appendChild(createDiagramCardElement(pack.diagram));
    }

    let i = 0;
    let secIdx = 0;
    let placedCallout = false;
    while (i < paras.length) {
      if (Array.isArray(pack.headings) && pack.headings.length > 0) {
        bodyEl.appendChild(makeClaudeHeading(pack.headings[secIdx % pack.headings.length]));
      }
      const take = Math.min(paras.length - i, 3 + Math.floor(rng() * 3));
      if (secIdx === 0) {
        const ol = document.createElement("ol");
        ol.className = "claude-ol";
        for (let k = 0; k < take; k++) {
          const li = document.createElement("li");
          appendDecoratedParagraph(li, paras[i + k], rng, pack, k === 0);
          ol.appendChild(li);
        }
        bodyEl.appendChild(ol);
      } else {
        for (let k = 0; k < take; k++) {
          const p = document.createElement("p");
          appendDecoratedParagraph(p, paras[i + k], rng, pack, k === 0);
          bodyEl.appendChild(p);
        }
      }
      i += take;
      secIdx += 1;
      if (isRich && !placedCallout && pack.callout && (secIdx >= 1 || i >= paras.length)) {
        bodyEl.appendChild(createCalloutElement(pack.callout));
        placedCallout = true;
      }
    }
    if (isRich && !placedCallout && pack.callout) {
      bodyEl.appendChild(createCalloutElement(pack.callout));
    }
    if (isRich) bodyEl.appendChild(createMsgActionsElement("Just now"));
  }

  function renderArtifactDocTemplate(bodyEl, paras, rng, isRich) {
    const pack = getTemplatePack("artifact-doc");
    if (isRich && pack.topPill) {
      bodyEl.appendChild(createToolPillElement(pack.topPill));
    }
    if (isRich && pack.artifact) {
      bodyEl.appendChild(createArtifactCardElement(pack.artifact));
    }

    let i = 0;
    let secIdx = 0;
    let placedCallout = false;
    while (i < paras.length) {
      if (secIdx > 0 && Array.isArray(pack.headings) && pack.headings.length > 0) {
        bodyEl.appendChild(makeClaudeHeading(pack.headings[(secIdx - 1) % pack.headings.length]));
      }
      const take = Math.min(paras.length - i, 3 + Math.floor(rng() * 3));
      for (let k = 0; k < take; k++) {
        const p = document.createElement("p");
        appendDecoratedParagraph(p, paras[i + k], rng, pack, k === 0);
        bodyEl.appendChild(p);
      }
      i += take;
      secIdx += 1;
      if (isRich && !placedCallout && pack.callout && (secIdx >= 2 || i >= paras.length)) {
        bodyEl.appendChild(createCalloutElement(pack.callout));
        placedCallout = true;
      }
    }
    if (isRich && !placedCallout && pack.callout) {
      bodyEl.appendChild(createCalloutElement(pack.callout));
    }
    if (isRich) bodyEl.appendChild(createMsgActionsElement("Just now"));
  }

  function createKpiGridElement(items) {
    const grid = document.createElement("div");
    grid.className = "claude-kpi-grid";
    for (const item of items || []) {
      const card = document.createElement("div");
      card.className = "claude-kpi-card";
      const lbl = document.createElement("div");
      lbl.className = "claude-kpi-label";
      lbl.textContent = item.label || "";
      const val = document.createElement("div");
      val.className = "claude-kpi-val";
      val.textContent = item.value || "";
      card.appendChild(lbl);
      card.appendChild(val);
      if (item.delta) {
        const delta = document.createElement("div");
        const tone = item.tone || "info";
        delta.className = `claude-kpi-delta delta-${tone}`;
        delta.textContent = item.delta;
        card.appendChild(delta);
      }
      grid.appendChild(card);
    }
    return grid;
  }

  function createTimelineElement(spec) {
    const box = document.createElement("div");
    box.className = "claude-timeline";
    const hdr = document.createElement("div");
    hdr.className = "claude-tl-header";
    const title = document.createElement("span");
    title.textContent = (spec && spec.title) || "Event Timeline";
    hdr.appendChild(title);
    if (spec && spec.meta) {
      const m = document.createElement("span");
      m.style.color = "#87857f";
      m.style.fontWeight = "400";
      m.textContent = spec.meta;
      hdr.appendChild(m);
    }
    box.appendChild(hdr);

    const list = document.createElement("div");
    list.className = "claude-tl-list";
    for (const ev of (spec && spec.events) || []) {
      const item = document.createElement("div");
      item.className = "claude-tl-item";
      const t = document.createElement("span");
      t.className = "claude-tl-time";
      t.textContent = ev.time || "";
      const dot = document.createElement("span");
      dot.className = `claude-tl-dot tl-${ev.tone || "info"}`;
      const msg = document.createElement("span");
      msg.className = "claude-tl-msg";
      msg.textContent = ev.msg || "";
      item.appendChild(t);
      item.appendChild(dot);
      item.appendChild(msg);
      list.appendChild(item);
    }
    box.appendChild(list);
    return box;
  }

  function appendJsonHighlightedLine(container, line) {
    const str = String(line || "");
    const mKey = str.match(/^(\s*)("[^"]+")(\s*:\s*)(.*)$/);
    if (!mKey) {
      container.textContent = str;
      return;
    }
    container.appendChild(document.createTextNode(mKey[1]));
    const k = document.createElement("span");
    k.className = "json-key";
    k.textContent = mKey[2];
    container.appendChild(k);
    container.appendChild(document.createTextNode(mKey[3]));

    const rest = mKey[4];
    const mStr = rest.match(/^("(?:[^"\\]|\\.)*")([,]?)$/);
    const mNum = rest.match(/^(-?\d+(?:\.\d+)?)([,]?)$/);
    const mBool = rest.match(/^(true|false|null)([,]?)$/);
    if (mStr) {
      const v = document.createElement("span");
      v.className = "json-str";
      v.textContent = mStr[1];
      container.appendChild(v);
      if (mStr[2]) container.appendChild(document.createTextNode(mStr[2]));
    } else if (mNum) {
      const v = document.createElement("span");
      v.className = "json-num";
      v.textContent = mNum[1];
      container.appendChild(v);
      if (mNum[2]) container.appendChild(document.createTextNode(mNum[2]));
    } else if (mBool) {
      const v = document.createElement("span");
      v.className = "json-bool";
      v.textContent = mBool[1];
      container.appendChild(v);
      if (mBool[2]) container.appendChild(document.createTextNode(mBool[2]));
    } else {
      container.appendChild(document.createTextNode(rest));
    }
  }

  function createJsonCardElement(spec) {
    const card = document.createElement("div");
    card.className = "claude-json-card";
    const hdr = document.createElement("div");
    hdr.className = "claude-json-header";

    const ep = document.createElement("span");
    ep.className = "claude-json-endpoint";
    const method = document.createElement("span");
    method.className = "claude-json-method";
    method.textContent = (spec && spec.method) || "GET";
    const path = document.createElement("span");
    path.textContent = (spec && spec.endpoint) || "/api/status";
    ep.appendChild(method);
    ep.appendChild(path);

    const status = document.createElement("span");
    status.className = "claude-json-status";
    status.textContent = (spec && spec.status) || "200 OK";

    hdr.appendChild(ep);
    hdr.appendChild(status);
    card.appendChild(hdr);

    const body = document.createElement("div");
    body.className = "claude-json-body";
    for (const ln of (spec && spec.lines) || []) {
      const div = document.createElement("div");
      div.className = "claude-json-line";
      appendJsonHighlightedLine(div, ln);
      body.appendChild(div);
    }
    card.appendChild(body);
    return card;
  }

  function createCompareGridElement(options) {
    const grid = document.createElement("div");
    grid.className = "claude-compare-grid";
    for (const opt of options || []) {
      const card = document.createElement("div");
      card.className = "claude-compare-card" + (opt.recommended ? " is-rec" : "");
      const head = document.createElement("div");
      head.className = "claude-compare-head";
      const t = document.createElement("span");
      t.className = "claude-compare-title";
      t.textContent = opt.title || "";
      head.appendChild(t);
      if (opt.recommended) {
        const pill = document.createElement("span");
        pill.className = "claude-rec-pill";
        pill.textContent = "Recommended";
        head.appendChild(pill);
      }
      card.appendChild(head);
      if (opt.sub) {
        const sub = document.createElement("div");
        sub.className = "claude-compare-sub";
        sub.textContent = opt.sub;
        card.appendChild(sub);
      }
      if (Array.isArray(opt.points) && opt.points.length > 0) {
        const ul = document.createElement("ul");
        ul.className = "claude-compare-list";
        for (const pt of opt.points) {
          const li = document.createElement("li");
          li.textContent = pt;
          ul.appendChild(li);
        }
        card.appendChild(ul);
      }
      grid.appendChild(card);
    }
    return grid;
  }

  function renderMetricsKpiTemplate(bodyEl, paras, rng, isRich) {
    const pack = getTemplatePack("metrics-kpi");
    if (isRich && pack.topPill) bodyEl.appendChild(createToolPillElement(pack.topPill));
    if (isRich && Array.isArray(pack.kpis)) bodyEl.appendChild(createKpiGridElement(pack.kpis));

    let i = 0;
    let secIdx = 0;
    let placedCallout = false;
    while (i < paras.length) {
      if (Array.isArray(pack.headings) && pack.headings.length > 0) {
        bodyEl.appendChild(makeClaudeHeading(pack.headings[secIdx % pack.headings.length]));
      }
      const take = Math.min(paras.length - i, 3 + Math.floor(rng() * 3));
      for (let k = 0; k < take; k++) {
        const p = document.createElement("p");
        appendDecoratedParagraph(p, paras[i + k], rng, pack, k === 0);
        bodyEl.appendChild(p);
      }
      i += take;
      secIdx += 1;
      if (isRich && !placedCallout && pack.callout && (secIdx >= 1 || i >= paras.length)) {
        bodyEl.appendChild(createCalloutElement(pack.callout));
        placedCallout = true;
      }
    }
    if (isRich && !placedCallout && pack.callout) bodyEl.appendChild(createCalloutElement(pack.callout));
    if (isRich) bodyEl.appendChild(createMsgActionsElement("Just now"));
  }

  function renderTimelineIncidentTemplate(bodyEl, paras, rng, isRich) {
    const pack = getTemplatePack("timeline-incident");
    if (isRich && pack.topPill) bodyEl.appendChild(createToolPillElement(pack.topPill));
    if (isRich && pack.timeline) bodyEl.appendChild(createTimelineElement(pack.timeline));

    let i = 0;
    let secIdx = 0;
    while (i < paras.length) {
      if (Array.isArray(pack.headings) && pack.headings.length > 0) {
        bodyEl.appendChild(makeClaudeHeading(pack.headings[secIdx % pack.headings.length]));
      }
      const take = Math.min(paras.length - i, 3 + Math.floor(rng() * 3));
      if (secIdx === 1) {
        const ul = document.createElement("ul");
        ul.className = "claude-list";
        for (let k = 0; k < take; k++) {
          const li = document.createElement("li");
          appendDecoratedParagraph(li, paras[i + k], rng, pack, k === 0);
          ul.appendChild(li);
        }
        bodyEl.appendChild(ul);
      } else {
        for (let k = 0; k < take; k++) {
          const p = document.createElement("p");
          appendDecoratedParagraph(p, paras[i + k], rng, pack, k === 0);
          bodyEl.appendChild(p);
        }
      }
      i += take;
      secIdx += 1;
    }
    if (isRich) bodyEl.appendChild(createMsgActionsElement("Just now"));
  }

  function renderJsonPayloadTemplate(bodyEl, paras, rng, isRich) {
    const pack = getTemplatePack("json-payload");
    if (isRich && pack.topPill) bodyEl.appendChild(createToolPillElement(pack.topPill));
    if (isRich && pack.payload) bodyEl.appendChild(createJsonCardElement(pack.payload));

    let i = 0;
    let secIdx = 0;
    while (i < paras.length) {
      if (Array.isArray(pack.headings) && pack.headings.length > 0) {
        bodyEl.appendChild(makeClaudeHeading(pack.headings[secIdx % pack.headings.length]));
      }
      const take = Math.min(paras.length - i, 3 + Math.floor(rng() * 3));
      if (secIdx === 0 && take >= 2) {
        const ol = document.createElement("ol");
        ol.className = "claude-ol";
        for (let k = 0; k < take; k++) {
          const li = document.createElement("li");
          appendDecoratedParagraph(li, paras[i + k], rng, pack, k === 0);
          ol.appendChild(li);
        }
        bodyEl.appendChild(ol);
      } else {
        for (let k = 0; k < take; k++) {
          const p = document.createElement("p");
          appendDecoratedParagraph(p, paras[i + k], rng, pack, k === 0);
          bodyEl.appendChild(p);
        }
      }
      i += take;
      secIdx += 1;
    }
    if (isRich) bodyEl.appendChild(createMsgActionsElement("Just now"));
  }

  function renderDecisionMatrixTemplate(bodyEl, paras, rng, isRich) {
    const pack = getTemplatePack("decision-matrix");
    if (isRich && pack.topPill) bodyEl.appendChild(createToolPillElement(pack.topPill));
    if (isRich && Array.isArray(pack.options)) bodyEl.appendChild(createCompareGridElement(pack.options));

    let i = 0;
    let secIdx = 0;
    let placedCallout = false;
    while (i < paras.length) {
      if (Array.isArray(pack.headings) && pack.headings.length > 0) {
        bodyEl.appendChild(makeClaudeHeading(pack.headings[secIdx % pack.headings.length]));
      }
      const take = Math.min(paras.length - i, 3 + Math.floor(rng() * 3));
      for (let k = 0; k < take; k++) {
        const p = document.createElement("p");
        appendDecoratedParagraph(p, paras[i + k], rng, pack, k === 0);
        bodyEl.appendChild(p);
      }
      i += take;
      secIdx += 1;
      if (isRich && !placedCallout && pack.callout && (secIdx >= 1 || i >= paras.length)) {
        bodyEl.appendChild(createCalloutElement(pack.callout));
        placedCallout = true;
      }
    }
    if (isRich && !placedCallout && pack.callout) bodyEl.appendChild(createCalloutElement(pack.callout));
    if (isRich) bodyEl.appendChild(createMsgActionsElement("Just now"));
  }

  function createMailDigestCardElement(spec) {
    const card = document.createElement("div");
    card.className = "claude-mail-card";
    const hdr = document.createElement("div");
    hdr.className = "claude-mail-header";
    const t = document.createElement("span");
    t.textContent = (spec && spec.title) || "Mail Sync · Digest";
    const m = document.createElement("span");
    m.className = "claude-mail-meta";
    m.textContent = (spec && spec.meta) || "";
    hdr.appendChild(t);
    hdr.appendChild(m);
    card.appendChild(hdr);

    for (const r of (spec && spec.rows) || []) {
      const row = document.createElement("div");
      row.className = "claude-mail-row";
      const tm = document.createElement("span");
      tm.className = "claude-mail-time";
      tm.textContent = r.time || "";
      const sd = document.createElement("span");
      sd.className = "claude-mail-sender";
      sd.textContent = r.sender || "";
      const sb = document.createElement("span");
      sb.className = "claude-mail-subj";
      sb.textContent = r.subj || "";
      const tg = document.createElement("span");
      tg.className = `claude-mail-tag tag-${r.tone || "fyi"}`;
      tg.textContent = r.tag || "FYI";
      row.appendChild(tm);
      row.appendChild(sd);
      row.appendChild(sb);
      row.appendChild(tg);
      card.appendChild(row);
    }
    return card;
  }

  function createGateScheduleCardElement(spec) {
    const card = document.createElement("div");
    card.className = "claude-gate-card";
    const hdr = document.createElement("div");
    hdr.className = "claude-gate-header";
    const t = document.createElement("span");
    t.textContent = (spec && spec.title) || "Project Milestones";
    const m = document.createElement("span");
    m.className = "claude-mail-meta";
    m.textContent = (spec && spec.meta) || "";
    hdr.appendChild(t);
    hdr.appendChild(m);
    card.appendChild(hdr);

    for (const r of (spec && spec.rows) || []) {
      const row = document.createElement("div");
      row.className = "claude-gate-row";
      const name = document.createElement("span");
      name.className = "claude-gate-name";
      name.textContent = r.name || "";
      const next = document.createElement("span");
      next.className = "claude-gate-next";
      next.textContent = r.next || "";
      const dt = document.createElement("span");
      dt.className = "claude-gate-date";
      dt.textContent = r.date || "";
      const bar = document.createElement("div");
      bar.className = "claude-gate-bar";
      const fill = document.createElement("div");
      fill.className = "claude-gate-fill";
      fill.style.width = `${Math.max(5, Math.min(100, Number(r.pct || 50)))}%`;
      bar.appendChild(fill);
      const badge = document.createElement("span");
      badge.className = `claude-gate-badge gate-${r.tone || "ok"}`;
      badge.textContent = r.badge || "OK";
      row.appendChild(name);
      row.appendChild(next);
      row.appendChild(dt);
      row.appendChild(bar);
      row.appendChild(badge);
      card.appendChild(row);
    }
    return card;
  }

  function createWeeklyBriefCardElement(spec) {
    const card = document.createElement("div");
    card.className = "claude-brief-card";
    const crumb = document.createElement("div");
    crumb.className = "claude-brief-crumb";
    const cLeft = document.createElement("span");
    cLeft.textContent = (spec && spec.crumb) || "wiki / weekly-update";
    const cRight = document.createElement("span");
    cRight.textContent = (spec && spec.meta) || "Draft";
    crumb.appendChild(cLeft);
    crumb.appendChild(cRight);
    card.appendChild(crumb);

    for (const sec of (spec && spec.sections) || []) {
      const box = document.createElement("div");
      box.className = "claude-brief-sec";
      const head = document.createElement("div");
      head.className = "claude-brief-sec-head";
      const st = document.createElement("span");
      st.textContent = sec.title || "";
      head.appendChild(st);
      if (sec.key) {
        const k = document.createElement("span");
        k.className = "claude-brief-key";
        k.textContent = sec.key;
        head.appendChild(k);
      }
      if (sec.isNew) {
        const nw = document.createElement("span");
        nw.className = "claude-brief-new";
        nw.textContent = "NEW";
        head.appendChild(nw);
      }
      box.appendChild(head);

      const ul = document.createElement("ul");
      ul.className = "claude-brief-list";
      for (const b of sec.bullets || []) {
        const li = document.createElement("li");
        if (typeof b === "object") {
          li.textContent = b.text || "";
          if (b.tbc) {
            const tb = document.createElement("span");
            tb.className = "claude-brief-tbc";
            tb.textContent = "TBC";
            li.appendChild(tb);
          }
        } else {
          li.textContent = String(b);
        }
        ul.appendChild(li);
      }
      box.appendChild(ul);
      card.appendChild(box);
    }
    return card;
  }

  function createQaMatrixCardElement(spec) {
    const card = document.createElement("div");
    card.className = "claude-qa-card";
    const hdr = document.createElement("div");
    hdr.className = "claude-qa-header";
    const t = document.createElement("span");
    t.textContent = (spec && spec.title) || "QA Testing Plan";
    const m = document.createElement("span");
    m.className = "claude-mail-meta";
    m.textContent = (spec && spec.meta) || "";
    hdr.appendChild(t);
    hdr.appendChild(m);
    card.appendChild(hdr);

    for (const r of (spec && spec.rows) || []) {
      const row = document.createElement("div");
      row.className = "claude-qa-row";
      const pj = document.createElement("span");
      pj.className = "claude-qa-proj";
      pj.textContent = r.proj || "";
      const rd = document.createElement("span");
      rd.className = "claude-qa-round";
      rd.textContent = r.round || "";
      const dt = document.createElement("span");
      dt.className = "claude-qa-dates";
      dt.textContent = r.dates || "";
      const ow = document.createElement("span");
      ow.className = "claude-qa-owner";
      ow.textContent = r.owner || "QA";
      const bar = document.createElement("div");
      bar.className = "claude-qa-bar";
      const addSeg = (cls, pct) => {
        if (pct > 0) {
          const s = document.createElement("span");
          s.className = cls;
          s.style.width = `${pct}%`;
          bar.appendChild(s);
        }
      };
      addSeg("qa-seg-pass", Number(r.pass || 0));
      addSeg("qa-seg-open", Number(r.open || 0));
      addSeg("qa-seg-block", Number(r.block || 0));

      row.appendChild(pj);
      row.appendChild(rd);
      row.appendChild(dt);
      row.appendChild(ow);
      row.appendChild(bar);
      card.appendChild(row);
    }
    return card;
  }

  function renderMailDigestTemplate(bodyEl, paras, rng, isRich) {
    const pack = getTemplatePack("mail-digest");
    if (isRich && pack.topPill) bodyEl.appendChild(createToolPillElement(pack.topPill));
    if (isRich && pack.mailCard) bodyEl.appendChild(createMailDigestCardElement(pack.mailCard));

    let i = 0;
    let secIdx = 0;
    while (i < paras.length) {
      if (Array.isArray(pack.headings) && pack.headings.length > 0) {
        bodyEl.appendChild(makeClaudeHeading(pack.headings[secIdx % pack.headings.length]));
      }
      const take = Math.min(paras.length - i, 3 + Math.floor(rng() * 3));
      if (secIdx === 1) {
        const ul = document.createElement("ul");
        ul.className = "claude-list";
        for (let k = 0; k < take; k++) {
          const li = document.createElement("li");
          appendDecoratedParagraph(li, paras[i + k], rng, pack, k === 0);
          ul.appendChild(li);
        }
        bodyEl.appendChild(ul);
      } else {
        for (let k = 0; k < take; k++) {
          const p = document.createElement("p");
          appendDecoratedParagraph(p, paras[i + k], rng, pack, k === 0);
          bodyEl.appendChild(p);
        }
      }
      i += take;
      secIdx += 1;
    }
    if (isRich) bodyEl.appendChild(createMsgActionsElement("Just now"));
  }

  function renderNpdScheduleTemplate(bodyEl, paras, rng, isRich) {
    const pack = getTemplatePack("npd-schedule");
    if (isRich && pack.topPill) bodyEl.appendChild(createToolPillElement(pack.topPill));
    if (isRich && pack.gateCard) bodyEl.appendChild(createGateScheduleCardElement(pack.gateCard));

    let i = 0;
    let secIdx = 0;
    while (i < paras.length) {
      if (Array.isArray(pack.headings) && pack.headings.length > 0) {
        bodyEl.appendChild(makeClaudeHeading(pack.headings[secIdx % pack.headings.length]));
      }
      const take = Math.min(paras.length - i, 3 + Math.floor(rng() * 3));
      for (let k = 0; k < take; k++) {
        const p = document.createElement("p");
        appendDecoratedParagraph(p, paras[i + k], rng, pack, k === 0);
        bodyEl.appendChild(p);
      }
      i += take;
      secIdx += 1;
    }
    if (isRich) bodyEl.appendChild(createMsgActionsElement("Just now"));
  }

  function renderWeeklyProjectBriefTemplate(bodyEl, paras, rng, isRich) {
    const pack = getTemplatePack("weekly-project-brief");
    if (isRich && pack.topPill) bodyEl.appendChild(createToolPillElement(pack.topPill));
    if (isRich && pack.briefCard) bodyEl.appendChild(createWeeklyBriefCardElement(pack.briefCard));

    let i = 0;
    let secIdx = 0;
    while (i < paras.length) {
      if (Array.isArray(pack.headings) && pack.headings.length > 0) {
        bodyEl.appendChild(makeClaudeHeading(pack.headings[secIdx % pack.headings.length]));
      }
      const take = Math.min(paras.length - i, 3 + Math.floor(rng() * 3));
      if (secIdx === 0 && take >= 2) {
        const ul = document.createElement("ul");
        ul.className = "claude-list";
        for (let k = 0; k < take; k++) {
          const li = document.createElement("li");
          appendDecoratedParagraph(li, paras[i + k], rng, pack, k === 0);
          ul.appendChild(li);
        }
        bodyEl.appendChild(ul);
      } else {
        for (let k = 0; k < take; k++) {
          const p = document.createElement("p");
          appendDecoratedParagraph(p, paras[i + k], rng, pack, k === 0);
          bodyEl.appendChild(p);
        }
      }
      i += take;
      secIdx += 1;
    }
    if (isRich) bodyEl.appendChild(createMsgActionsElement("Just now"));
  }

  function renderDqaTestMatrixTemplate(bodyEl, paras, rng, isRich) {
    const pack = getTemplatePack("dqa-test-matrix");
    if (isRich && pack.topPill) bodyEl.appendChild(createToolPillElement(pack.topPill));
    if (isRich && pack.qaCard) bodyEl.appendChild(createQaMatrixCardElement(pack.qaCard));

    let i = 0;
    let secIdx = 0;
    let placedCallout = false;
    while (i < paras.length) {
      if (Array.isArray(pack.headings) && pack.headings.length > 0) {
        bodyEl.appendChild(makeClaudeHeading(pack.headings[secIdx % pack.headings.length]));
      }
      const take = Math.min(paras.length - i, 3 + Math.floor(rng() * 3));
      for (let k = 0; k < take; k++) {
        const p = document.createElement("p");
        appendDecoratedParagraph(p, paras[i + k], rng, pack, k === 0);
        bodyEl.appendChild(p);
      }
      i += take;
      secIdx += 1;
      if (isRich && !placedCallout && pack.callout && (secIdx >= 1 || i >= paras.length)) {
        bodyEl.appendChild(createCalloutElement(pack.callout));
        placedCallout = true;
      }
    }
    if (isRich && !placedCallout && pack.callout) bodyEl.appendChild(createCalloutElement(pack.callout));
    if (isRich) bodyEl.appendChild(createMsgActionsElement("Just now"));
  }

  function createWikiCardElement(spec) {
    const card = document.createElement("div");
    card.className = "claude-wiki-card";
    const hdr = document.createElement("div");
    hdr.className = "claude-wiki-header";
    const crumb = document.createElement("span");
    crumb.className = "claude-wiki-crumb";
    crumb.innerHTML =
      '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>';
    const cText = document.createElement("span");
    cText.textContent = (spec && spec.crumb) || "wiki / spaces / ENG";
    crumb.appendChild(cText);
    const meta = document.createElement("span");
    meta.className = "claude-mail-meta";
    meta.textContent = (spec && spec.meta) || "Docs MCP";
    hdr.appendChild(crumb);
    hdr.appendChild(meta);
    card.appendChild(hdr);

    const body = document.createElement("div");
    body.className = "claude-wiki-body";
    const title = document.createElement("div");
    title.className = "claude-wiki-title";
    title.textContent = (spec && spec.title) || "Technical Specification";
    body.appendChild(title);

    if (Array.isArray(spec && spec.badges) && spec.badges.length > 0) {
      const bWrap = document.createElement("div");
      bWrap.className = "claude-wiki-meta";
      for (const b of spec.badges) {
        const sp = document.createElement("span");
        sp.textContent = b;
        bWrap.appendChild(sp);
      }
      body.appendChild(bWrap);
    }

    if (Array.isArray(spec && spec.bullets) && spec.bullets.length > 0) {
      const ul = document.createElement("ul");
      ul.className = "claude-wiki-list";
      for (const txt of spec.bullets) {
        const li = document.createElement("li");
        li.textContent = txt;
        ul.appendChild(li);
      }
      body.appendChild(ul);
    }

    if (Array.isArray(spec && spec.tags) && spec.tags.length > 0) {
      const tWrap = document.createElement("div");
      tWrap.className = "claude-wiki-tags";
      for (const tg of spec.tags) {
        const sp = document.createElement("span");
        sp.className = "claude-wiki-tag";
        sp.textContent = `#${tg}`;
        tWrap.appendChild(sp);
      }
      body.appendChild(tWrap);
    }
    card.appendChild(body);
    return card;
  }

  function renderConfluenceWikiTemplate(bodyEl, paras, rng, isRich) {
    const pack = getTemplatePack("confluence-wiki");
    if (isRich && pack.topPill) bodyEl.appendChild(createToolPillElement(pack.topPill));
    if (isRich && pack.wikiCard) bodyEl.appendChild(createWikiCardElement(pack.wikiCard));

    let i = 0;
    let secIdx = 0;
    while (i < paras.length) {
      if (Array.isArray(pack.headings) && pack.headings.length > 0) {
        bodyEl.appendChild(makeClaudeHeading(pack.headings[secIdx % pack.headings.length]));
      }
      const take = Math.min(paras.length - i, 3 + Math.floor(rng() * 3));
      if (secIdx === 1 && take >= 2) {
        const ul = document.createElement("ul");
        ul.className = "claude-list";
        for (let k = 0; k < take; k++) {
          const li = document.createElement("li");
          appendDecoratedParagraph(li, paras[i + k], rng, pack, k === 0);
          ul.appendChild(li);
        }
        bodyEl.appendChild(ul);
      } else {
        for (let k = 0; k < take; k++) {
          const p = document.createElement("p");
          appendDecoratedParagraph(p, paras[i + k], rng, pack, k === 0);
          bodyEl.appendChild(p);
        }
      }
      i += take;
      secIdx += 1;
    }
    if (isRich) bodyEl.appendChild(createMsgActionsElement("Just now"));
  }

  function createGitLogCardElement(spec) {
    const card = document.createElement("div");
    card.className = "claude-git-card";
    const hdr = document.createElement("div");
    hdr.className = "claude-git-header";
    const t = document.createElement("span");
    t.textContent = (spec && spec.title) || "git log";
    const m = document.createElement("span");
    m.className = "claude-mail-meta";
    m.textContent = (spec && spec.meta) || "";
    hdr.appendChild(t);
    hdr.appendChild(m);
    card.appendChild(hdr);

    for (const r of (spec && spec.rows) || []) {
      const row = document.createElement("div");
      row.className = "claude-git-row";
      const hash = document.createElement("span");
      hash.className = "claude-git-hash";
      hash.textContent = r.hash || "0000000";

      const main = document.createElement("div");
      main.className = "claude-git-main";
      const msg = document.createElement("div");
      msg.className = "claude-git-msg";
      msg.textContent = r.msg || "";
      const meta = document.createElement("div");
      meta.className = "claude-git-meta";
      if (r.ticket) {
        const tk = document.createElement("span");
        tk.className = "claude-git-ticket";
        tk.textContent = r.ticket;
        meta.appendChild(tk);
      }
      const ad = document.createElement("span");
      ad.textContent = [r.author, r.date].filter(Boolean).join(" · ");
      meta.appendChild(ad);
      main.appendChild(msg);
      main.appendChild(meta);

      const stats = document.createElement("span");
      stats.className = "claude-git-stats";
      const add = document.createElement("span");
      add.className = "diff-add";
      add.textContent = r.add || "+0";
      const del = document.createElement("span");
      del.className = "diff-del";
      del.textContent = r.del || "-0";
      stats.appendChild(add);
      stats.appendChild(del);

      row.appendChild(hash);
      row.appendChild(main);
      row.appendChild(stats);
      card.appendChild(row);
    }
    return card;
  }

  function renderGitCommitLogTemplate(bodyEl, paras, rng, isRich) {
    const pack = getTemplatePack("git-commit-log");
    if (isRich && pack.topPill) bodyEl.appendChild(createToolPillElement(pack.topPill));
    if (isRich && pack.gitCard) bodyEl.appendChild(createGitLogCardElement(pack.gitCard));

    let i = 0;
    let secIdx = 0;
    while (i < paras.length) {
      if (Array.isArray(pack.headings) && pack.headings.length > 0) {
        bodyEl.appendChild(makeClaudeHeading(pack.headings[secIdx % pack.headings.length]));
      }
      const take = Math.min(paras.length - i, 3 + Math.floor(rng() * 3));
      for (let k = 0; k < take; k++) {
        const p = document.createElement("p");
        appendDecoratedParagraph(p, paras[i + k], rng, pack, k === 0);
        bodyEl.appendChild(p);
      }
      i += take;
      secIdx += 1;
    }
    if (isRich) bodyEl.appendChild(createMsgActionsElement("Just now"));
  }

  function createSerialLogCardElement(spec) {
    const card = document.createElement("div");
    card.className = "claude-log-card";
    const hdr = document.createElement("div");
    hdr.className = "claude-log-header";
    const t = document.createElement("span");
    t.textContent = (spec && spec.title) || "debug_trace.log";
    const m = document.createElement("span");
    m.className = "claude-mail-meta";
    m.textContent = (spec && spec.meta) || "";
    hdr.appendChild(t);
    hdr.appendChild(m);
    card.appendChild(hdr);

    const body = document.createElement("div");
    body.className = "claude-log-body";
    for (const r of (spec && spec.rows) || []) {
      const lvl = String(r.lvl || "INFO").toUpperCase();
      const row = document.createElement("div");
      row.className =
        "claude-log-row" +
        (lvl === "ERR" || lvl === "ERROR"
          ? " log-row-err"
          : lvl === "WARN"
          ? " log-row-warn"
          : "");
      const ts = document.createElement("span");
      ts.className = "claude-log-ts";
      ts.textContent = r.ts || "00:00:00.00";
      const badge = document.createElement("span");
      const lvlCls = lvl === "ERR" || lvl === "ERROR" ? "lvl-err" : lvl === "WARN" ? "lvl-warn" : "lvl-info";
      badge.className = `claude-log-lvl ${lvlCls}`;
      badge.textContent = lvl === "ERROR" ? "ERR" : lvl;
      const msg = document.createElement("span");
      msg.className = "claude-log-msg";
      msg.textContent = r.msg || "";
      row.appendChild(ts);
      row.appendChild(badge);
      row.appendChild(msg);
      body.appendChild(row);
    }
    card.appendChild(body);
    return card;
  }

  function renderSerialDebugLogTemplate(bodyEl, paras, rng, isRich) {
    const pack = getTemplatePack("serial-debug-log");
    if (isRich && pack.topPill) bodyEl.appendChild(createToolPillElement(pack.topPill));
    if (isRich && pack.logCard) bodyEl.appendChild(createSerialLogCardElement(pack.logCard));

    let i = 0;
    let secIdx = 0;
    while (i < paras.length) {
      if (Array.isArray(pack.headings) && pack.headings.length > 0) {
        bodyEl.appendChild(makeClaudeHeading(pack.headings[secIdx % pack.headings.length]));
      }
      const take = Math.min(paras.length - i, 3 + Math.floor(rng() * 3));
      if (secIdx === 1 && take >= 2) {
        const ol = document.createElement("ol");
        ol.className = "claude-ol";
        for (let k = 0; k < take; k++) {
          const li = document.createElement("li");
          appendDecoratedParagraph(li, paras[i + k], rng, pack, k === 0);
          ol.appendChild(li);
        }
        bodyEl.appendChild(ol);
      } else {
        for (let k = 0; k < take; k++) {
          const p = document.createElement("p");
          appendDecoratedParagraph(p, paras[i + k], rng, pack, k === 0);
          bodyEl.appendChild(p);
        }
      }
      i += take;
      secIdx += 1;
    }
    if (isRich) bodyEl.appendChild(createMsgActionsElement("Just now"));
  }

  function createSprintBoardCardElement(spec) {
    const card = document.createElement("div");
    card.className = "claude-sprint-card";
    const hdr = document.createElement("div");
    hdr.className = "claude-sprint-header";
    const t = document.createElement("span");
    t.textContent = (spec && spec.title) || "Sprint Board";
    const m = document.createElement("span");
    m.className = "claude-mail-meta";
    m.textContent = (spec && spec.meta) || "";
    hdr.appendChild(t);
    hdr.appendChild(m);
    card.appendChild(hdr);

    const bar = document.createElement("div");
    bar.className = "claude-sprint-bar";
    const fill = document.createElement("div");
    fill.className = "claude-sprint-fill";
    fill.style.width = `${Math.max(4, Math.min(100, Number((spec && spec.pct) || 50)))}%`;
    bar.appendChild(fill);
    card.appendChild(bar);

    const cols = document.createElement("div");
    cols.className = "claude-sprint-cols";
    for (const col of (spec && spec.columns) || []) {
      const colEl = document.createElement("div");
      colEl.className = "claude-sprint-col";
      const items = Array.isArray(col.items) ? col.items : [];
      const head = document.createElement("div");
      head.className = "claude-sprint-col-head";
      const hn = document.createElement("span");
      hn.textContent = col.name || "";
      const hc = document.createElement("span");
      hc.textContent = String(col.count !== undefined ? col.count : items.length);
      head.appendChild(hn);
      head.appendChild(hc);
      colEl.appendChild(head);

      const dotCls = col.tone === "done" ? "dot-done" : col.tone === "prog" ? "dot-prog" : "dot-todo";
      for (const it of items) {
        const box = document.createElement("div");
        box.className = "claude-sprint-item";
        const keyRow = document.createElement("div");
        keyRow.className = "claude-sprint-key";
        const dot = document.createElement("span");
        dot.className = `claude-sprint-dot ${dotCls}`;
        const kt = document.createElement("span");
        kt.textContent = it.key || "";
        keyRow.appendChild(dot);
        keyRow.appendChild(kt);
        const ti = document.createElement("div");
        ti.className = "claude-sprint-title";
        ti.textContent = it.title || "";
        box.appendChild(keyRow);
        box.appendChild(ti);
        colEl.appendChild(box);
      }
      cols.appendChild(colEl);
    }
    card.appendChild(cols);
    return card;
  }

  function renderSprintBoardTemplate(bodyEl, paras, rng, isRich) {
    const pack = getTemplatePack("sprint-board");
    if (isRich && pack.topPill) bodyEl.appendChild(createToolPillElement(pack.topPill));
    if (isRich && pack.sprintCard) bodyEl.appendChild(createSprintBoardCardElement(pack.sprintCard));

    let i = 0;
    let secIdx = 0;
    while (i < paras.length) {
      if (Array.isArray(pack.headings) && pack.headings.length > 0) {
        bodyEl.appendChild(makeClaudeHeading(pack.headings[secIdx % pack.headings.length]));
      }
      const take = Math.min(paras.length - i, 3 + Math.floor(rng() * 3));
      for (let k = 0; k < take; k++) {
        const p = document.createElement("p");
        appendDecoratedParagraph(p, paras[i + k], rng, pack, k === 0);
        bodyEl.appendChild(p);
      }
      i += take;
      secIdx += 1;
    }
    if (isRich) bodyEl.appendChild(createMsgActionsElement("Just now"));
  }

  function createMeetingCardElement(spec) {
    const card = document.createElement("div");
    card.className = "claude-meeting-card";
    const hdr = document.createElement("div");
    hdr.className = "claude-meeting-header";
    const t = document.createElement("span");
    t.textContent = (spec && spec.title) || "Meeting Notes";
    const m = document.createElement("span");
    m.className = "claude-mail-meta";
    m.textContent = (spec && spec.meta) || "";
    hdr.appendChild(t);
    hdr.appendChild(m);
    card.appendChild(hdr);

    if (Array.isArray(spec && spec.attendees) && spec.attendees.length > 0) {
      const chips = document.createElement("div");
      chips.className = "claude-meeting-chips";
      for (const name of spec.attendees) {
        const ch = document.createElement("span");
        ch.className = "claude-meeting-chip";
        ch.textContent = name;
        chips.appendChild(ch);
      }
      card.appendChild(chips);
    }

    if (Array.isArray(spec && spec.decisions) && spec.decisions.length > 0) {
      const sec = document.createElement("div");
      sec.className = "claude-meeting-sec";
      const st = document.createElement("div");
      st.className = "claude-meeting-sec-title";
      st.textContent = "Decisions";
      sec.appendChild(st);
      const ul = document.createElement("ul");
      ul.className = "claude-meeting-decisions";
      for (const d of spec.decisions) {
        const li = document.createElement("li");
        li.textContent = d;
        ul.appendChild(li);
      }
      sec.appendChild(ul);
      card.appendChild(sec);
    }

    if (Array.isArray(spec && spec.actions) && spec.actions.length > 0) {
      const sec = document.createElement("div");
      sec.className = "claude-meeting-sec";
      const st = document.createElement("div");
      st.className = "claude-meeting-sec-title";
      st.textContent = "Action Items";
      sec.appendChild(st);
      for (const act of spec.actions) {
        const row = document.createElement("div");
        row.className = "claude-meeting-item";
        const box = document.createElement("span");
        box.className = "claude-meeting-box" + (act.done ? " done" : "");
        box.textContent = act.done ? "✓" : "";
        const txt = document.createElement("span");
        txt.textContent = act.text || "";
        const ow = document.createElement("span");
        ow.className = "claude-meeting-owner";
        ow.textContent = act.owner || "TBD";
        const due = document.createElement("span");
        due.className = "claude-meeting-due";
        due.textContent = act.due || "";
        row.appendChild(box);
        row.appendChild(txt);
        row.appendChild(ow);
        row.appendChild(due);
        sec.appendChild(row);
      }
      card.appendChild(sec);
    }
    return card;
  }

  function renderMeetingActionItemsTemplate(bodyEl, paras, rng, isRich) {
    const pack = getTemplatePack("meeting-action-items");
    if (isRich && pack.topPill) bodyEl.appendChild(createToolPillElement(pack.topPill));
    if (isRich && pack.meetingCard) bodyEl.appendChild(createMeetingCardElement(pack.meetingCard));

    let i = 0;
    let secIdx = 0;
    while (i < paras.length) {
      if (Array.isArray(pack.headings) && pack.headings.length > 0) {
        bodyEl.appendChild(makeClaudeHeading(pack.headings[secIdx % pack.headings.length]));
      }
      const take = Math.min(paras.length - i, 3 + Math.floor(rng() * 3));
      if (secIdx === 0 && take >= 2) {
        const ul = document.createElement("ul");
        ul.className = "claude-list";
        for (let k = 0; k < take; k++) {
          const li = document.createElement("li");
          appendDecoratedParagraph(li, paras[i + k], rng, pack, k === 0);
          ul.appendChild(li);
        }
        bodyEl.appendChild(ul);
      } else {
        for (let k = 0; k < take; k++) {
          const p = document.createElement("p");
          appendDecoratedParagraph(p, paras[i + k], rng, pack, k === 0);
          bodyEl.appendChild(p);
        }
      }
      i += take;
      secIdx += 1;
    }
    if (isRich) bodyEl.appendChild(createMsgActionsElement("Just now"));
  }

  function createMemoryRulesCardElement(spec) {
    const card = document.createElement("div");
    card.className = "claude-memory-card";
    const hdr = document.createElement("div");
    hdr.className = "claude-memory-header";
    const left = document.createElement("span");
    left.className = "claude-memory-title";
    left.innerHTML =
      '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
    const lt = document.createElement("span");
    lt.textContent = (spec && spec.title) || "Added to memory";
    left.appendChild(lt);
    const undo = document.createElement("span");
    undo.className = "claude-memory-undo";
    undo.textContent = (spec && spec.undoLabel) || "Undo";
    hdr.appendChild(left);
    hdr.appendChild(undo);
    card.appendChild(hdr);

    for (const it of (spec && spec.items) || []) {
      const row = document.createElement("div");
      row.className = "claude-memory-row";
      const badge = document.createElement("span");
      const cls = it.tone === "upd" ? "mem-upd" : "mem-new";
      badge.className = `claude-memory-badge ${cls}`;
      badge.textContent = it.tag || "NEW";
      const txt = document.createElement("span");
      txt.className = "claude-memory-text";
      txt.textContent = it.text || "";
      row.appendChild(badge);
      row.appendChild(txt);
      card.appendChild(row);
    }
    return card;
  }

  function renderMemoryRulesTemplate(bodyEl, paras, rng, isRich) {
    const pack = getTemplatePack("memory-rules");
    if (isRich && pack.memoryCard) bodyEl.appendChild(createMemoryRulesCardElement(pack.memoryCard));

    let i = 0;
    let secIdx = 0;
    while (i < paras.length) {
      if (secIdx > 0 && Array.isArray(pack.headings) && pack.headings.length > 0) {
        bodyEl.appendChild(makeClaudeHeading(pack.headings[(secIdx - 1) % pack.headings.length]));
      }
      const take = Math.min(paras.length - i, 3 + Math.floor(rng() * 3));
      for (let k = 0; k < take; k++) {
        const p = document.createElement("p");
        appendDecoratedParagraph(p, paras[i + k], rng, pack, k === 0);
        bodyEl.appendChild(p);
      }
      i += take;
      secIdx += 1;
    }
    if (isRich) bodyEl.appendChild(createMsgActionsElement("Just now"));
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
      case "mcp-jira-cards":
        renderMcpJiraCardsTemplate(bodyEl, paras, rng, isRich);
        break;
      case "terminal-log":
        renderTerminalLogTemplate(bodyEl, paras, rng, isRich);
        break;
      case "pr-checklist":
        renderPrChecklistTemplate(bodyEl, paras, rng, isRich);
        break;
      case "arch-diagram":
        renderArchDiagramTemplate(bodyEl, paras, rng, isRich);
        break;
      case "artifact-doc":
        renderArtifactDocTemplate(bodyEl, paras, rng, isRich);
        break;
      case "metrics-kpi":
        renderMetricsKpiTemplate(bodyEl, paras, rng, isRich);
        break;
      case "timeline-incident":
        renderTimelineIncidentTemplate(bodyEl, paras, rng, isRich);
        break;
      case "json-payload":
        renderJsonPayloadTemplate(bodyEl, paras, rng, isRich);
        break;
      case "decision-matrix":
        renderDecisionMatrixTemplate(bodyEl, paras, rng, isRich);
        break;
      case "mail-digest":
        renderMailDigestTemplate(bodyEl, paras, rng, isRich);
        break;
      case "npd-schedule":
        renderNpdScheduleTemplate(bodyEl, paras, rng, isRich);
        break;
      case "weekly-project-brief":
        renderWeeklyProjectBriefTemplate(bodyEl, paras, rng, isRich);
        break;
      case "dqa-test-matrix":
        renderDqaTestMatrixTemplate(bodyEl, paras, rng, isRich);
        break;
      case "confluence-wiki":
        renderConfluenceWikiTemplate(bodyEl, paras, rng, isRich);
        break;
      case "git-commit-log":
        renderGitCommitLogTemplate(bodyEl, paras, rng, isRich);
        break;
      case "serial-debug-log":
        renderSerialDebugLogTemplate(bodyEl, paras, rng, isRich);
        break;
      case "sprint-board":
        renderSprintBoardTemplate(bodyEl, paras, rng, isRich);
        break;
      case "meeting-action-items":
        renderMeetingActionItemsTemplate(bodyEl, paras, rng, isRich);
        break;
      case "memory-rules":
        renderMemoryRulesTemplate(bodyEl, paras, rng, isRich);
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
      .querySelectorAll(".stream-dot, .stream-skip-btn, .claude-stream-cursor, .thinking-intro, .thinking-trace")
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
      } else if (low === "/download-all") {
        await triggerDownloadBook();
      } else if (low === "/export-txt") {
        await triggerExportTxt(true);
      } else if (low === "/export-cached") {
        await triggerExportTxt(false);
      } else if (low === "/import") {
        el("btn-import-local").click();
      } else if (low === "/updates") {
        el("btn-check-updates").click();
      } else if (low === "/sync-disguise") {
        await runDisguiseSync(false);
      } else {
        showToast("可用指令：/next, /prev, /reload, /<章號>, /s <關鍵字>, /toc, /books, /boss, /demo, /zh, /style, /stream, /toc-disguise, /input-disguise, /prefetch, /download-all, /export-txt, /export-cached, /import, /updates, /sync-disguise");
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

    function updatePrefetchBar(st, labelPrefix) {
      const done = Number(st.done || 0);
      const total = Math.max(1, Number(st.total || 1));
      const dl = Number(st.downloaded ?? Math.max(0, done - Number(st.cached_skipped || 0) - Number(st.failed || 0)));
      const skip = Number(st.cached_skipped || 0);
      const pct = Math.max(0, Math.min(100, Math.round((done / total) * 100)));
      el("prefetch-bar").classList.remove("hidden");
      const note = st.status_note ? ` · ${st.status_note}` : "";
      el("prefetch-text").textContent = `${labelPrefix}：${done}/${st.total}（新抓 ${dl} · 略過 ${skip}）${note}`;
      if (el("prefetch-progress-fill")) {
        el("prefetch-progress-fill").style.width = `${pct}%`;
      }
    }

    function startPrefetchMonitor(labelPrefix) {
      clearInterval(state.prefetchTimer);
      state.prefetchTimer = setInterval(async () => {
        const st = await apiCall("get_prefetch_status");
        if (!st || !st.ok) {
          clearInterval(state.prefetchTimer);
          return;
        }
        updatePrefetchBar(st, labelPrefix);
        if (!st.running) {
          clearInterval(state.prefetchTimer);
          el("prefetch-bar").classList.add("hidden");
          if (el("prefetch-progress-fill")) el("prefetch-progress-fill").style.width = "0%";
          const dl = Number(st.downloaded ?? Math.max(0, st.done - st.cached_skipped - st.failed));
          if (st.stopped_reason) {
            showToast(st.stopped_reason, 5500);
          } else if (st.exported_chapters > 0 && st.export_path) {
            showToast(`匯出完成：${st.export_path}（共 ${st.exported_chapters} 章）`, 5000);
          } else if (st.cancel) {
            showToast(`已停止下載（保留新抓 ${dl} 章，下次可續傳）`, 3600);
          } else {
            const failNote = st.failed > 0 ? `，失敗 ${st.failed} 章` : "";
            showToast(`${labelPrefix}完成：新下載 ${dl} 章，已快取 ${st.cached_skipped} 章${failNote}`, 4200);
          }
        }
      }, 650);
    }

    async function triggerDownloadBook() {
      if (!state.activeBook) {
        showToast("請先開啟小說");
        return;
      }
      const res = await apiCall("start_download_book", state.activeBook.book_id, null, null, null);
      if (!res || !res.ok) {
        showToast(res ? res.error : "無法啟動整本下載", 3500);
        return;
      }
      if (!res.running) {
        showToast(`本書共 ${res.total} 章皆已在離線快取中`);
        return;
      }
      switchLeftPanel("toc");
      updatePrefetchBar(res, "下載整本");
      showToast("已開始慢慢下載整本（支援斷點續傳）", 2600);
      startPrefetchMonitor("下載整本");
    }

    async function triggerExportTxt(downloadMissing = true) {
      if (!state.activeBook) {
        showToast("請先開啟小說");
        return;
      }
      const res = await apiCall("export_book_txt", state.activeBook.book_id, null, downloadMissing);
      if (!res || res.cancelled) return;
      if (!res.ok) {
        showToast(res.error || "匯出失敗", 4000);
        return;
      }
      if (res.downloading) {
        switchLeftPanel("toc");
        updatePrefetchBar(res, "下載並匯出");
        showToast("偵測到尚未快取章節，將於背景慢慢補抓後自動匯出 TXT", 3500);
        startPrefetchMonitor("下載並匯出");
      } else {
        const missNote = res.missing > 0 ? `（略過未快取 ${res.missing} 章）` : "";
        showToast(`匯出完成：${res.path}（共 ${res.exported} 章）${missNote}`, 5000);
      }
    }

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
      updatePrefetchBar(res, "背景預載");
      startPrefetchMonitor("背景預載");
    });

    if (el("btn-download-book")) {
      el("btn-download-book").addEventListener("click", () => {
        const drawer = el("side-more-drawer");
        if (drawer) drawer.classList.add("hidden");
        triggerDownloadBook();
      });
    }
    if (el("btn-export-txt")) {
      el("btn-export-txt").addEventListener("click", () => {
        const drawer = el("side-more-drawer");
        if (drawer) drawer.classList.add("hidden");
        triggerExportTxt(true);
      });
    }

    el("btn-prefetch-cancel").addEventListener("click", async () => {
      clearInterval(state.prefetchTimer);
      await apiCall("cancel_prefetch_batch");
      el("prefetch-bar").classList.add("hidden");
      if (el("prefetch-progress-fill")) el("prefetch-progress-fill").style.width = "0%";
      showToast("已停止下載（已抓章節已保留，下次可續傳）");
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
    if (el("set-download-pace")) {
      el("set-download-pace").addEventListener("change", (e) => {
        patchSettings({ download_pace: e.target.value });
        showToast("已更新整本下載節流速度");
      });
    }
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

    if (el("btn-sync-save")) {
      el("btn-sync-save").addEventListener("click", async () => {
        const res = await apiCall("save_sync_config", readSyncPatchFromDom());
        if (res && res.ok) {
          applySyncConfigToDom(res);
          showToast("已儲存本機同步設定（Token 不會進入 Git）");
        } else {
          showToast((res && res.error) || "儲存失敗");
        }
      });
    }
    if (el("btn-sync-now")) {
      el("btn-sync-now").addEventListener("click", () => runDisguiseSync(true));
    }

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
        else if (act === "download-book") await triggerDownloadBook();
        else if (act === "export-txt") await triggerExportTxt(true);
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

      if (e.ctrlKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        el("composer-input").focus();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;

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
      } else if (e.key === "/") {
        e.preventDefault();
        el("composer-input").focus();
      }
    });
  }

  function applySyncConfigToDom(cfg) {
    if (!cfg || !el("sync-jira-url")) return;
    el("sync-jira-url").value = cfg.jira_base_url || "";
    el("sync-jira-email").value = cfg.jira_email || "";
    el("sync-jira-token").value = "";
    el("sync-jira-jql").value = cfg.jira_jql || "";
    el("sync-export-dir").value = cfg.export_dir || "";
    const hintEl = el("sync-token-hint");
    if (hintEl) {
      hintEl.textContent = cfg.has_token ? `已存 (${cfg.token_hint || "••••"})` : "未設定";
    }
    const statusEl = el("sync-status");
    if (statusEl) {
      if (cfg.last_synced_at) {
        const srcText = (cfg.sources || []).join(", ") || "local";
        const c = cfg.counts || {};
        statusEl.textContent = `上次同步：${cfg.last_synced_at.replace("T", " ").replace("Z", " UTC")}\n來源：${srcText} · 工單 ${c.tickets ?? 0} / 信件 ${c.mail_rows ?? 0} / 週報 ${c.brief_sections ?? 0}`;
      } else {
        statusEl.textContent = "尚未同步（設定只存於本機 sync.local.json）";
      }
    }
  }

  function readSyncPatchFromDom() {
    return {
      jira_base_url: el("sync-jira-url") ? el("sync-jira-url").value.trim() : "",
      jira_email: el("sync-jira-email") ? el("sync-jira-email").value.trim() : "",
      jira_api_token: el("sync-jira-token") ? el("sync-jira-token").value.trim() : "",
      jira_jql: el("sync-jira-jql") ? el("sync-jira-jql").value.trim() : "",
      export_dir: el("sync-export-dir") ? el("sync-export-dir").value.trim() : "",
    };
  }

  async function runDisguiseSync(includeDomPatch = true) {
    const statusEl = el("sync-status");
    const btn = el("btn-sync-now");
    if (btn) btn.disabled = true;
    if (statusEl) statusEl.textContent = "正在同步偽裝資料...";
    showToast("正在同步本機偽裝資料...", 2200);
    try {
      const patch = includeDomPatch ? readSyncPatchFromDom() : null;
      const res = await apiCall("sync_disguise_now", patch);
      if (!res) return;
      if (res.sync_config) applySyncConfigToDom(res.sync_config);
      if (res.disguise) {
        applyDisguiseProfile(res.disguise);
        renderChapter({ stream: false });
        renderToc();
      }
      const warns = Array.isArray(res.warnings) && res.warnings.length ? `\n提醒：${res.warnings.join("；")}` : "";
      if (res.ok) {
        const c = res.counts || {};
        if (statusEl) {
          statusEl.textContent = `同步完成：工單 ${c.tickets ?? 0}、信件 ${c.mail_rows ?? 0}、週報 ${c.brief_sections ?? 0}${warns}`;
        }
        showToast("已同步並套用最新偽裝模板");
      } else {
        if (statusEl) statusEl.textContent = `同步未完成${warns}`;
        showToast((res.warnings && res.warnings[0]) || "沒有找到可同步的資料", 4000);
      }
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function init() {
    bindEvents();
    const res = await apiCall("get_init_state");
    applyStatePayload(res);
    const syncCfg = await apiCall("get_sync_config");
    if (syncCfg && syncCfg.ok) applySyncConfigToDom(syncCfg);
  }

  window.addEventListener("pywebviewready", init);
})();
