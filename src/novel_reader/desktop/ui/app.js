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
    const fontSize = s.font_size || 15;
    bodyEl.style.fontSize = `${fontSize}px`;
    bodyEl.style.lineHeight = String(s.line_height || 1.72);

    const indentPx = (s.desktop_indent ?? 0) * fontSize;
    const spaceEm = (s.paragraph_spacing ?? 1) * 0.62;
    bodyEl.querySelectorAll("p").forEach((p) => {
      p.style.textIndent = indentPx > 0 ? `${indentPx}px` : "0";
      p.style.marginBottom = `${spaceEm}em`;
    });

    el("set-font-size").value = fontSize;
    el("val-font-size").textContent = `${fontSize}px`;
    el("set-line-height").value = s.line_height || 1.72;
    el("val-line-height").textContent = String(s.line_height || 1.72);
    el("set-desktop-width").value = s.desktop_width || "claude";
    el("set-desktop-font").value = s.desktop_font || "claude-sans";
    el("set-claude-style").value = s.claude_style || "rich";
    el("set-indent").value = String(s.desktop_indent ?? 0);
    el("set-spacing").value = String(s.paragraph_spacing ?? 1);
    el("set-zh").value = s.zh_convert || "s2twp";
    el("set-theme").value = s.theme || "eyecare";

    el("btn-quick-zh").textContent = ZH_LABELS[s.zh_convert] || "繁簡切換";
  }

  function renderChapter() {
    const ch = state.chapter;
    const book = state.activeBook;
    const total = state.chapters.length;

    if (!ch) {
      el("topbar-title").textContent = state.bossMode ? "版號與功能確認" : "MoYuReader";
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

    el("chapter-meta-text").textContent =
      `${ch.cached ? "Loaded from local cache" : "Fetched & cleaned ads"} · ${ch.paragraphs.length} paragraphs`;
    const echoRow = el("chat-echo-row");
    if (state.lastUserPrompt) {
      el("chat-echo-text").textContent = state.lastUserPrompt;
      echoRow.classList.remove("hidden");
    } else {
      echoRow.classList.add("hidden");
    }
    el("chapter-title").textContent = ch.title;

    const bodyEl = el("chapter-body");
    renderClaudeFormattedBody(bodyEl, ch, state.settings.claude_style || "rich");

    const footer = el("chapter-nav-footer");
    footer.classList.remove("hidden");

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
    el("insp-diff-add").textContent = state.bossMode ? "+108,824" : `+${charCount.toLocaleString()}`;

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

  function createFakeTableElement(templateIdx) {
    const templates = [
      {
        headers: ["服務模組", "張數", "完成", "剩餘 SP", "重點"],
        rows: [
          ["Core Engine", "27", "3", "23.2", "剩餘 SP 的六成在這裡，有 6 張長期結轉，多語系翻譯可以合成一組處理"],
          ["API Gateway", "12", "3", "4.5", "8 張都卡在 Code Review（Alex），限流中介層的 3488／3489 還要估點"],
          ["Sync Worker", "6", "0", "4.6", "背景排程切換還沒開始；快取同步兩張合計 8 SP，建議分兩個 sprint 做"],
          ["Edge Cache", "5", "0", "3.3", "離線逾時重試 2 張可以沿用 Core Engine 的修法"],
          ["Web Client", "7", "6", "0.3", "✓ 這批快修完了，剩 5931 在等 QA 驗證"],
          ["其他", "3", "1", "2.0", "共用 1 張（6045）、舊版相容 2 張；這段的 Backlog 另外收了腳本舊單"],
        ],
      },
      {
        headers: ["元件", "版本", "狀態", "驗證進度", "備註"],
        rows: [
          ["Power Manager", "v2.4.1", "✓ Passed", "100%", "低電量門檻已寫入，待不同負載環境實測"],
          ["Stream Server", "v2.4.1", "⏳ Review", "85%", "連線暫停時不再重送重複事件（CORE-3376 已結案）"],
          ["Auth / BLE", "v2.4.0", "⚠️ Check", "60%", "需確認 OFF 僅擋第三方用戶端或連帶關閉本地連線"],
          ["Report UI", "v2.5-rc", "✓ Closed", "100%", "API-3174 已完成，待掛入 EPIC-1389 上層規劃"],
        ],
      },
      {
        headers: ["工單編號", "歸屬分類", "負責人員", "優先度", "最新狀態"],
        rows: [
          ["OPS-419", "基礎設施", "Sam", "Unknown", "⚠️ idle 與低功耗模式下背景執行緒未釋放，待指派"],
          ["API-1036", "Core / UI", "Lin", "Medium", "✓ 已於當晚修復文案錯字，目前等待 Kai 驗收"],
          ["CORE-2048", "門檻調整", "Lin", "High", "已轉 review，請 QA 協助錄製不同負載下的切換現象"],
          ["UI-812", "Web Client", "Alex", "Medium", "⚠️ IO 模組相容層已 Done，請確認是否為新版專用"],
        ],
      },
    ];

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
    const HEADINGS = [
      "新 bug（13:51 之後新開）",
      "待處理項目（新增 T61–T64）",
      "昨晚其他進展",
      "EPIC-1391 Core Sync",
      "EPIC-1212 Flow Control（原本就有的 Initiative）",
      "模組同步檢查與異常追蹤",
      "各專案剩餘工作與歸屬確認",
    ];
    const TICKETS = [
      "OPS-419", "API-1036", "CORE-2048", "UI-812",
      "AUTH-149", "SYNC-883", "CORE-2058", "API-1042",
      "CORE-208", "UI-821", "API-1096", "EPIC-1389",
    ];
    const CHIPS = ["v2.4.1", "Core Engine", "Ready for Review", "CACHE_POLICY", "v2.4.0"];
    const LEAD_PREFIXES = ["Issue 同步：完成。", "檢視結果彙整：", "狀態更新確認："];
    const OUTROS = [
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

  function applyStatePayload(res, scrollOverride = null) {
    if (!res) return;
    if (res.books) state.books = res.books;
    if (res.settings) state.settings = res.settings;
    if (res.active_book !== undefined) state.activeBook = res.active_book;
    if (res.chapters !== undefined) state.chapters = res.chapters;
    if (res.chapter !== undefined) state.chapter = res.chapter;
    if (res.custom_ad_rules !== undefined) el("set-ad-rules").value = res.custom_ad_rules;

    renderChapter();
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
    applyStatePayload(res, 0);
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
      if (res && res.ok) applyStatePayload(res, 0);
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
      if (res && res.ok) applyStatePayload(res, 0);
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
      if (res && res.ok) applyStatePayload(res, 0);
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
    el("reading-view").classList.toggle("hidden", state.bossMode);
    el("boss-view").classList.toggle("hidden", !state.bossMode);
    el("btn-mode-read").classList.toggle("active", !state.bossMode);
    el("btn-mode-code").classList.toggle("active", state.bossMode);
    el("boss-switch").checked = state.bossMode;

    if (state.bossMode) {
      el("topbar-title").textContent = "版號與功能確認";
      el("composer-input").placeholder = "Type / for commands";
      el("meta-book-text").textContent = "core-api-service";
      el("meta-source-text").textContent = "Local";
      el("meta-branch-text").textContent = "main";
      el("insp-diff-add").textContent = "+108,824";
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
        applyStatePayload(await apiCall("open_demo"), 0);
      } else if (low === "/zh") {
        await cycleZhMode();
      } else if (low === "/style") {
        const order = ["rich", "light", "plain"];
        const nextStyle = order[(order.indexOf(state.settings.claude_style || "rich") + 1) % order.length];
        await patchSettings({ claude_style: nextStyle });
        renderChapter();
        showToast(`排版風格：${nextStyle}`);
      } else {
        showToast("可用指令：/next, /prev, /reload, /toc, /books, /boss, /demo, /zh, /style");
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
      applyStatePayload(await apiCall("open_demo"), 0);
      switchLeftPanel("toc");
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
        else if (act === "demo") applyStatePayload(await apiCall("open_demo"), 0);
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
