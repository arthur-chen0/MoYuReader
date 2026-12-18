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
      paragraph_spacing: 1,
      zh_convert: "s2twp",
      theme: "eyecare",
      left_sidebar_width: 268,
      right_sidebar_width: 260,
    },
    bossMode: false,
    activePanel: "toc",
    scrollTimer: null,
    lastUserPrompt: "",
    disguise: {},
    stream: {
      runId: 0,
      timer: null,
      active: false,
      flush: null,
    },
  };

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
    document.querySelectorAll(".side-nav-item").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.panel === name);
    });
    ["toc", "bookshelf", "search", "settings"].forEach((p) => {
      const sec = el(`panel-${p}`);
      if (sec) sec.classList.toggle("hidden", p !== name);
    });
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

    const bodyEl = el("chapter-body");
    applyBodyParagraphMetrics(bodyEl);

    const fontSize = s.font_size || 15;
    el("set-font-size").value = fontSize;
    el("val-font-size").textContent = `${fontSize}px`;
    el("set-line-height").value = s.line_height || 1.72;
    el("val-line-height").textContent = String(s.line_height || 1.72);
    el("set-desktop-width").value = s.desktop_width || "claude";
    el("set-desktop-font").value = s.desktop_font || "claude-sans";
    el("set-claude-style").value = s.claude_style || "rich";
    el("set-claude-stream").value = s.claude_stream || "normal";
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
      normal: { thinkMs: 360, minChars: 5, maxChars: 11, tickMs: 24, blockPauseMs: 65, tableRowMs: 65 },
      fast: { thinkMs: 180, minChars: 16, maxChars: 28, tickMs: 16, blockPauseMs: 28, tableRowMs: 30 },
      slow: { thinkMs: 500, minChars: 2, maxChars: 5, tickMs: 34, blockPauseMs: 95, tableRowMs: 95 },
    };
    const profile = PROFILES[streamMode] || PROFILES.normal;
    const runId = ++state.stream.runId;
    state.stream.active = true;

    const tempDiv = document.createElement("div");
    renderClaudeFormattedBody(tempDiv, ch, styleMode);

    state.stream.flush = () => {
      el("chapter-title").textContent = ch.title;
      renderClaudeFormattedBody(bodyEl, ch, styleMode);
      el("chapter-meta-text").textContent = finalMetaText;
      el("chapter-nav-footer").classList.remove("hidden");
      applySettingsToDom();
    };

    const titleEl = el("chapter-title");
    const metaEl = el("chapter-meta-text");
    const footerEl = el("chapter-nav-footer");
    titleEl.textContent = "";
    bodyEl.innerHTML = "";
    footerEl.classList.add("hidden");
    el("stream-dot").classList.remove("hidden");
    el("btn-stream-skip").classList.remove("hidden");
    metaEl.textContent = "Thinking…";

    const isCancelled = () => state.stream.runId !== runId;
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
      metaEl.textContent = finalMetaText;
      footerEl.classList.remove("hidden");
      state.stream.active = false;
      state.stream.flush = null;
    };

    // Build flat queue of blocks from tempDiv
    const queue = [];
    for (const node of Array.from(tempDiv.childNodes)) {
      if (node.nodeType !== Node.ELEMENT_NODE) continue;
      if (node.classList.contains("claude-table-wrap")) {
        queue.push({ kind: "table", sourceEl: node });
      } else if (node.tagName === "UL") {
        const ulClone = node.cloneNode(false);
        queue.push({ kind: "mount-ul", listEl: ulClone });
        for (const li of Array.from(node.children)) {
          queue.push({
            kind: "inline",
            targetParent: ulClone,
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

      if (item.kind === "mount-ul") {
        bodyEl.appendChild(item.listEl);
        runNextBlock();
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
      metaEl.textContent = ch.cached ? "Generating response…" : "Analyzing & streaming…";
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

    schedule(startStreamingTitle, profile.thinkMs);
  }

  function renderChapter(options = {}) {
    cancelActiveStream(false);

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
    if (!state.bossMode) {
      el("topbar-title").textContent = `${ch.title} — ${bookTitle}`;
      el("meta-book-text").textContent = bookTitle;
      el("meta-source-text").textContent = book ? book.source : "Local";
      el("meta-branch-text").textContent = total > 0 ? `Ch ${idx + 1}/${total}` : "單章";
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

    el("sidebar-progress").textContent = total > 0 ? `${bookTitle} (${idx + 1}/${total})` : bookTitle;

    el("insp-cache-badge").textContent = ch.cached ? "Cached" : "Fresh";
    el("insp-progress").textContent = total > 0 ? `${idx + 1}/${total}` : "";
    const charCount = ch.paragraphs.join("").length;
    el("insp-diff-add").textContent = state.bossMode
      ? (state.disguise.boss_diff_add || "+1,284")
      : `+${charCount.toLocaleString()}`;

    const bodyEl = el("chapter-body");
    const streamMode = state.settings.claude_stream || "normal";
    const shouldStream = Boolean(options.stream) && !state.bossMode && streamMode !== "off";

    if (shouldStream) {
      applySettingsToDom();
      streamRenderChapter(bodyEl, ch, state.settings.claude_style || "rich", streamMode, finalMetaText);
      return;
    }

    el("chapter-meta-text").textContent = finalMetaText;
    el("chapter-title").textContent = ch.title;
    renderClaudeFormattedBody(bodyEl, ch, state.settings.claude_style || "rich");
    el("chapter-nav-footer").classList.remove("hidden");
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
    const tpl = templates[templateIdx % templates.length];
    const wrap = document.createElement("div");
    wrap.className = "claude-table-wrap";
    const table = document.createElement("table");
    table.className = "claude-table";

    const thead = document.createElement("thead");
    const hr = document.createElement("tr");
    for (const h of tpl.headers) {
      const th = document.createElement("th");
      th.textContent = h;
      hr.appendChild(th);
    }
    thead.appendChild(hr);
    table.appendChild(thead);

    const tbody = document.createElement("tbody");
    for (const r of tpl.rows) {
      const tr = document.createElement("tr");
      r.forEach((cell, cIdx) => {
        const td = document.createElement("td");
        if (cIdx > 0 && cIdx < r.length - 1) td.className = "claude-td-muted";
        td.textContent = cell;
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    wrap.appendChild(table);
    return wrap;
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

    const rng = makeRng(`${ch.title || ""}:${ch.index ?? 0}:${paras.length}`);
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
    const maxTables = mode === "rich" ? 3 : 0;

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
        mode === "rich" &&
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

  function renderToc() {
    const listEl = el("toc-list");
    const kw = (el("toc-filter").value || "").trim().toLowerCase();
    const activeIdx = state.chapter ? state.chapter.index : -1;
    el("toc-book-label").textContent = state.activeBook
      ? `${state.activeBook.display_title || state.activeBook.title} (${state.chapters.length})`
      : "章節目錄";

    listEl.innerHTML = "";
    if (!state.chapters.length) {
      const hint = document.createElement("div");
      hint.className = "side-hint";
      hint.textContent = "目前沒有目錄，請先開啟小說或離線示範。";
      listEl.appendChild(hint);
      return;
    }

    let activeBtn = null;
    for (const ch of state.chapters) {
      if (kw && !ch.title.toLowerCase().includes(kw)) continue;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "toc-item" + (ch.index === activeIdx ? " active" : "");
      btn.textContent = ch.title;
      btn.title = ch.title;
      btn.addEventListener("click", () => {
        state.lastUserPrompt = "";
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
      title.textContent = b.display_title || b.title;
      title.title = b.display_title || b.title;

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

  function applyStatePayload(res, scrollOverride = null, options = {}) {
    if (!res) return;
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
    if (scrollOverride !== null) {
      scrollEl.scrollTop = scrollOverride;
    } else if (state.activeBook && state.activeBook.scroll_y) {
      scrollEl.scrollTop = state.activeBook.scroll_y;
    } else {
      scrollEl.scrollTop = 0;
    }
    if (res.error) showToast(res.error, 4000);
  }

  async function openSavedBook(bookId) {
    state.lastUserPrompt = "";
    showToast("正在載入書籍...");
    const res = await apiCall("open_book", bookId);
    applyStatePayload(res);
  }

  async function loadChapterIndex(index, forceRefresh = false) {
    if (!state.activeBook) return;
    showToast(forceRefresh ? "正在重新抓取章節..." : "載入章節中...", 1500);
    const res = await apiCall("load_chapter", state.activeBook.book_id, index, forceRefresh);
    if (!res || !res.ok) {
      showToast(res ? res.error : "載入失敗", 4000);
      return;
    }
    applyStatePayload(res, 0, { stream: true });
  }

  async function goNextChapter(keepPrompt = false) {
    if (keepPrompt !== true) state.lastUserPrompt = "";
    if (!state.chapter) return;
    if (state.chapters.length > 0) {
      if (state.chapter.index + 1 >= state.chapters.length) {
        showToast("已經是最後一章");
        return;
      }
      await loadChapterIndex(state.chapter.index + 1);
    } else if (state.chapter.next_url) {
      const res = await apiCall("load_chapter_url", state.chapter.next_url, false);
      if (res && res.ok) applyStatePayload(res, 0, { stream: true });
      else if (res) showToast(res.error, 4000);
    }
  }

  async function goPrevChapter(keepPrompt = false) {
    if (keepPrompt !== true) state.lastUserPrompt = "";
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
    const re = new RegExp(`第\\s*0*${num}\\s*[章回節节]`);
    let targetIdx = state.chapters.findIndex((c) => re.test(c.title));
    if (targetIdx < 0) {
      targetIdx = Math.max(0, Math.min(state.chapters.length - 1, num - 1));
    }
    await loadChapterIndex(targetIdx);
  }

  async function reloadCurrentChapter() {
    if (!state.chapter) return;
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
      cancelActiveStream(true);
    }
    el("reading-view").classList.toggle("hidden", state.bossMode);
    el("boss-view").classList.toggle("hidden", !state.bossMode);
    el("btn-mode-read").classList.toggle("active", !state.bossMode);
    el("btn-mode-code").classList.toggle("active", state.bossMode);
    el("boss-switch").checked = state.bossMode;

    if (state.bossMode) {
      const p = state.disguise || {};
      el("topbar-title").textContent = p.boss_title || "版號與功能確認";
      el("composer-input").placeholder = "Type / for commands";
      el("meta-book-text").textContent = p.repo_name || "core-api-service";
      el("meta-source-text").textContent = "Local";
      el("meta-branch-text").textContent = p.branch_name || "main";
      el("insp-diff-add").textContent = p.boss_diff_add || "+1,284";
    } else {
      el("composer-input").placeholder = "輸入「下一章」、「第N章」、貼上網址或 / 指令...";
      renderChapter();
    }
  }

  async function patchSettings(patch, rerenderChapter = false) {
    const res = await apiCall("update_settings", patch);
    if (res && res.ok) {
      state.settings = res.settings;
      if (rerenderChapter && state.activeBook && state.chapter) {
        const chRes = await apiCall("load_chapter", state.activeBook.book_id, state.chapter.index, false);
        if (chRes && chRes.ok) {
          applyStatePayload(chRes, el("reader-scroll").scrollTop);
          return;
        }
      }
      applySettingsToDom();
    }
  }

  async function handleComposerSubmit() {
    const inp = el("composer-input");
    const val = inp.value.trim();
    if (!val) return;
    inp.value = "";

    const norm = val.replace(/[。！!？?，,\s]+$/g, "").trim();
    const low = norm.toLowerCase();

    if (low.startsWith("/")) {
      if (low === "/next" || low === "/n") {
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
      } else {
        showToast("可用指令：/next, /prev, /reload, /toc, /books, /boss, /demo, /zh, /style, /stream");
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
    await apiCall(
      "save_scroll",
      state.activeBook.book_id,
      state.chapter.index,
      state.chapter.raw_title || state.chapter.title,
      el("reader-scroll").scrollTop
    );
    if (showMsg) showToast("已儲存目前閱讀進度");
  }

  function bindEvents() {
    document.querySelectorAll(".side-nav-item").forEach((btn) => {
      btn.addEventListener("click", () => switchLeftPanel(btn.dataset.panel));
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
      if (state.stream.active) cancelActiveStream(true);
    });

    el("btn-prev-top").addEventListener("click", goPrevChapter);
    el("btn-next-top").addEventListener("click", goNextChapter);
    el("btn-prev-bottom").addEventListener("click", goPrevChapter);
    el("btn-next-bottom").addEventListener("click", goNextChapter);

    el("toc-filter").addEventListener("input", renderToc);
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
      const res = await apiCall("save_custom_ad_rules", el("set-ad-rules").value);
      if (res && res.ok) showToast("已儲存自訂去廣告規則（重抓章節後生效）");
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
    el("composer-input").addEventListener("keydown", (e) => {
      if (e.key === "Enter") handleComposerSubmit();
    });
    el("btn-composer-help").addEventListener("click", () => {
      showToast("可直接輸入：下一章、上一章、第100章、重抓、書架、老闆鍵，或貼上網址", 4500);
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

      if (e.key === "ArrowRight" || e.key === "n") {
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
