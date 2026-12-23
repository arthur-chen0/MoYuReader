"""Tests for the Claude-styled desktop application backend API and UI assets."""

from pathlib import Path

import httpx
import pytest

from novel_reader.desktop.api import DesktopApi
from novel_reader.storage import Storage


def test_desktop_ui_assets_exist_and_parse():
    from bs4 import BeautifulSoup

    ui_dir = Path(__file__).resolve().parent.parent / "src" / "novel_reader" / "desktop" / "ui"
    html_file = ui_dir / "index.html"
    css_file = ui_dir / "style.css"
    js_file = ui_dir / "app.js"

    assert html_file.exists()
    assert css_file.exists()
    assert js_file.exists()

    soup = BeautifulSoup(html_file.read_text(encoding="utf-8"), "html.parser")
    assert soup.title.string == "Claude"
    assert soup.select_one("#left-sidebar") is not None
    assert soup.select_one("#panel-toc") is not None
    assert soup.select_one("#panel-bookshelf") is not None
    assert soup.select_one("#panel-search") is not None
    assert soup.select_one("#panel-settings") is not None
    assert soup.select_one("#boss-view") is not None
    assert soup.select_one("#composer-input") is not None
    assert soup.select_one("#composer-inner") is not None
    assert soup.select_one("#btn-win-min") is not None
    assert soup.select_one("#btn-win-max") is not None
    assert soup.select_one("#btn-win-close") is not None
    assert soup.select_one(".pywebview-drag-region") is not None
    assert soup.select_one("#resizer-left") is not None
    assert soup.select_one("#resizer-right") is not None
    assert soup.select_one("#set-desktop-font") is not None
    assert soup.select_one("#set-claude-style") is not None
    assert soup.select_one("#set-claude-stream") is not None
    assert soup.select_one("#set-claude-think") is not None
    assert soup.select_one("#set-toc-disguise") is not None
    assert soup.select_one("#set-disguise-prompt") is not None
    assert soup.select_one("#set-disguise-input") is not None
    assert soup.select_one("#btn-toc-disguise") is not None
    assert soup.select_one("#btn-toc-prefetch") is not None
    assert soup.select_one("#btn-toc-search-mode") is not None
    assert soup.select_one("#btn-side-hamburger") is not None
    assert soup.select_one("#btn-nav-search") is not None
    assert soup.select_one("#btn-nav-more") is not None
    assert soup.select_one("#side-more-drawer") is not None
    assert soup.select_one("#btn-footer-device") is not None
    assert soup.select_one("#btn-import-local") is not None
    assert soup.select_one("#btn-check-updates") is not None
    assert soup.select_one("#set-seamless-next") is not None
    assert soup.select_one("#seamless-hint") is not None
    assert soup.select_one("#btn-stream-skip") is not None
    assert soup.select_one("#stream-dot") is not None
    assert soup.select_one("#thinking-intro") is not None
    assert soup.select_one("#thinking-trace-box") is not None
    edges = {el.get("data-edge") for el in soup.select(".win-edge")}
    assert edges == {"n", "s", "e", "w", "ne", "nw", "se", "sw"}
    assert soup.select_one("#chat-echo-row") is not None
    assert soup.select_one("#chat-echo-text") is not None
    assert soup.select_one("#chat-history-turns") is not None
    assert soup.select_one("#active-chapter-turn") is not None
    assert soup.select_one("#profile-avatar") is not None
    assert soup.select_one("#profile-name-text") is not None
    assert soup.select_one("#profile-org-text") is not None
    assert soup.select_one("#connector-1-name") is not None
    assert soup.select_one("#connector-2-name") is not None
    assert soup.select_one("#connector-3-name") is not None

    css_text = css_file.read_text(encoding="utf-8")
    assert ".claude-table" in css_text
    assert ".mcp-tool-card" in css_text
    assert ".mcp-issue-row" in css_text
    assert ".claude-term-card" in css_text
    assert ".claude-files-card" in css_text
    assert ".claude-diagram-card" in css_text
    assert ".claude-artifact-card" in css_text
    assert ".claude-callout" in css_text
    assert ".claude-kpi-grid" in css_text
    assert ".claude-timeline" in css_text
    assert ".claude-json-card" in css_text
    assert ".claude-compare-grid" in css_text
    assert ".claude-stream-cursor" in css_text
    assert ".thinking-intro" in css_text
    assert ".thinking-trace" in css_text
    assert ".think-step-row" in css_text
    assert ".step-pending" in css_text
    assert "thinkingShimmer" in css_text
    assert ".claude-code-block" in css_text
    assert ".claude-blockquote" in css_text
    assert ".claude-tool-pill" in css_text
    assert ".claude-file-link" in css_text
    assert ".claude-ol" in css_text
    assert ".seamless-hint" in css_text
    assert ".composer-box.sim-typing" in css_text
    assert ".composer-ico-btn.sim-sending" in css_text
    assert ".history-turn" in css_text

    js_text = js_file.read_text(encoding="utf-8")
    assert "下一章" in js_text
    assert "上一章" in js_text
    assert "jumpToChapterNumber" in js_text
    assert "renderClaudeFormattedBody" in js_text
    assert "applyDisguiseProfile" in js_text
    assert "streamRenderChapter" in js_text
    assert "cancelActiveStream" in js_text
    assert "DEFAULT_THINKING_STEPS" in js_text
    assert "THINKING_ACTION_VERBS" in js_text
    assert "pickThinkingSteps" in js_text
    assert "thinkInterval" in js_text
    assert "CLAUDE_TEMPLATE_IDS" in js_text
    assert "mcp-jira-cards" in js_text
    assert "renderMcpJiraCardsTemplate" in js_text
    assert "createMcpCardElement" in js_text
    assert "terminal-log" in js_text
    assert "pr-checklist" in js_text
    assert "arch-diagram" in js_text
    assert "artifact-doc" in js_text
    assert "renderTerminalLogTemplate" in js_text
    assert "renderPrChecklistTemplate" in js_text
    assert "renderArchDiagramTemplate" in js_text
    assert "renderArtifactDocTemplate" in js_text
    assert "metrics-kpi" in js_text
    assert "timeline-incident" in js_text
    assert "json-payload" in js_text
    assert "decision-matrix" in js_text
    assert "renderMetricsKpiTemplate" in js_text
    assert "renderTimelineIncidentTemplate" in js_text
    assert "renderJsonPayloadTemplate" in js_text
    assert "renderDecisionMatrixTemplate" in js_text
    assert "pickChapterTemplate" in js_text
    assert "DEFAULT_TEMPLATE_PACKS" in js_text
    assert "createCodeBlockElement" in js_text
    assert "DEFAULT_WORK_PROMPTS" in js_text
    assert "DEFAULT_TOC_GROUPS" in js_text
    assert "DEFAULT_BOSS_VIEWS" in js_text
    assert "pickWorkPrompt" in js_text
    assert "isAtReaderBottom" in js_text
    assert "seamless_next" in js_text
    assert "triggerSeamlessNextWithSimulatedChat" in js_text
    assert "cancelSeamlessTyping" in js_text
    assert "archiveCurrentTurnToHistory" in js_text
    assert "clearChatHistoryTurns" in js_text
    assert "composerDisguise" in js_text
    assert "startComposerTabAutoType" in js_text
    assert "resetComposerDisguise" in js_text
    assert "disguise_input" in js_text

    inspector = soup.select_one("#right-inspector")
    assert inspector is not None
    assert "hidden" not in (inspector.get("class") or [])
    insp_text = inspector.get_text(" ", strip=True)
    assert "Environment" in insp_text
    assert "Connectors" in insp_text
    assert "Changes" in insp_text
    assert soup.select_one("#btn-insp-commit") is not None

    main_py = Path(__file__).resolve().parent.parent / "src" / "novel_reader" / "desktop" / "main.py"
    assert "text_select=True" in main_py.read_text(encoding="utf-8")


def test_desktop_api_demo_progress_settings_and_ad_rules(tmp_path):
    store = Storage(data_dir=tmp_path)
    api = DesktopApi(storage=store, demo=True)

    init_state = api.get_init_state()
    assert init_state["ok"] is True
    assert init_state["settings"]["desktop_width"] == "claude"
    assert init_state["settings"]["desktop_indent"] == 0
    assert init_state["settings"]["desktop_font"] == "claude-sans"
    assert init_state["settings"]["claude_style"] == "rich"
    assert init_state["settings"]["claude_stream"] == "normal"
    assert init_state["active_book"] is not None
    assert len(init_state["chapters"]) == 3
    assert init_state["chapter"]["index"] == 0
    assert "青銅羅盤" in "\n".join(init_state["chapter"]["paragraphs"])

    book_id = init_state["active_book"]["book_id"]

    # Switch chapter and save scroll position
    ch2 = api.load_chapter(book_id, 1)
    assert ch2["ok"] is True
    assert ch2["chapter"]["index"] == 1
    api.save_scroll(book_id, 1, ch2["chapter"]["raw_title"], 240.5)

    reopened = api.open_book(book_id)
    assert reopened["ok"] is True
    assert reopened["chapter"]["index"] == 1
    assert reopened["active_book"]["scroll_y"] == 240.5

    # Update desktop typography and OpenCC conversion settings
    updated = api.update_settings(
        {
            "font_size": 20,
            "line_height": 2.1,
            "desktop_width": "medium",
            "zh_convert": "t2s",
        }
    )
    assert updated["settings"]["font_size"] == 20
    assert updated["settings"]["line_height"] == 2.1
    assert updated["settings"]["desktop_width"] == "medium"

    # Sidebar widths persistence & clamping
    sb_res = api.update_settings({"left_sidebar_width": 340, "right_sidebar_width": 220})
    assert sb_res["settings"]["left_sidebar_width"] == 340
    assert sb_res["settings"]["right_sidebar_width"] == 220

    clamped = api.update_settings({"left_sidebar_width": 50, "right_sidebar_width": 900, "desktop_font": "claude-serif", "claude_style": "light"})
    assert clamped["settings"]["left_sidebar_width"] == 180
    assert clamped["settings"]["right_sidebar_width"] == 480
    assert clamped["settings"]["desktop_font"] == "claude-serif"
    assert clamped["settings"]["claude_style"] == "light"

    invalid_style = api.update_settings({"claude_style": "bogus", "claude_stream": "bogus"})
    assert invalid_style["settings"]["claude_style"] == "rich"
    assert invalid_style["settings"]["claude_stream"] == "normal"

    for mode in ("fast", "slow", "off", "normal"):
        stream_res = api.update_settings({"claude_stream": mode})
        assert stream_res["settings"]["claude_stream"] == mode

    assert api.update_settings({"claude_think_sec": 25.5})["settings"]["claude_think_sec"] == 25.5
    assert api.update_settings({"claude_think_sec": -2})["settings"]["claude_think_sec"] == 0.0
    assert api.update_settings({"claude_think_sec": 45})["settings"]["claude_think_sec"] == 30.0

    ch2_simp = api.load_chapter(book_id, 1)
    assert "拾光书屋" in "\n".join(ch2_simp["chapter"]["paragraphs"])

    # Custom ad rules persistence
    rules_res = api.save_custom_ad_rules("# test\n自訂廣告詞\n")
    assert rules_res["ok"] is True
    assert "自訂廣告詞" in rules_res["custom_ad_rules"]

    # Delete book
    del_res = api.delete_book(book_id)
    assert del_res["ok"] is True
    assert del_res["books"] == []

    # Resize API returns ok=False cleanly when invalid edge or no live window
    assert api.win_start_resize("invalid")["ok"] is False
    assert api.win_start_resize("se")["ok"] is False


def test_desktop_api_open_novel543_url_mocked(tmp_path):
    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if url.endswith("/0205713425/"):
            return httpx.Response(
                200,
                text='<meta name="og:novel:author" content="作者甲"/><h1>測試書籍</h1>',
            )
        if url.endswith("/0205713425/dir"):
            return httpx.Response(
                200,
                text='<ul class="all"><li><a href="/0205713425/1_1.html">第1章 開端</a></li></ul>',
            )
        return httpx.Response(
            200,
            text="""
            <h1>第1章 開端</h1>
            <div class="content py-5">
                <div class="gadBlock" data-ad="x">廣告</div>
                <p>第1章 開端清晨微風拂面。</p>
            </div>
            """,
        )

    store = Storage(data_dir=tmp_path)
    api = DesktopApi(storage=store, transport=httpx.MockTransport(handler))
    res = api.open_url("https://www.novel543.com/0205713425/")
    assert res["ok"] is True
    assert res["active_book"]["title"] == "測試書籍"
    assert res["active_book"]["author"] == "作者甲"
    assert res["chapter"]["paragraphs"] == ["清晨微風拂面。"]


def test_desktop_api_loads_local_disguise_profile(tmp_path):
    store = Storage(data_dir=tmp_path)
    api = DesktopApi(storage=store)
    assert api.get_init_state()["disguise"] == {}

    store.save_disguise_profile(
        {
            "user_name": "Demo Dev",
            "repo_name": "demo-repo",
            "tickets": ["DEMO-1"],
        }
    )
    init_state = api.get_init_state()
    assert init_state["disguise"]["user_name"] == "Demo Dev"
    assert init_state["disguise"]["repo_name"] == "demo-repo"
    assert init_state["disguise"]["tickets"] == ["DEMO-1"]

    store.disguise_path.write_text("{invalid json", encoding="utf-8")
    assert store.load_disguise_profile() == {}


def test_desktop_api_import_search_prefetch_updates_and_live_rules(tmp_path):
    import time

    store = Storage(data_dir=tmp_path)
    api = DesktopApi(storage=store)

    # Disguise realism & seamless next settings
    s_res = api.update_settings(
        {"toc_disguise": True, "disguise_prompt": False, "disguise_input": False, "seamless_next": False}
    )
    assert s_res["settings"]["toc_disguise"] is True
    assert s_res["settings"]["disguise_prompt"] is False
    assert s_res["settings"]["disguise_input"] is False
    assert s_res["settings"]["seamless_next"] is False
    s_res_on = api.update_settings({"disguise_input": True})
    assert s_res_on["settings"]["disguise_input"] is True

    from novel_reader.desktop.main import _resolve_ui_index

    assert _resolve_ui_index().exists()

    # 1. Import local TXT and search cached chapters (including OpenCC conversion)
    txt_file = tmp_path / "測試本地書.txt"
    txt_file.write_text(
        "第一章 啟航\n船長望向深藍大海。\n禁止出現自訂廣告詞行。\n\n"
        "第二章 迷霧\n這裡出現了秘密關鍵座標。\n",
        encoding="utf-8",
    )
    imp = api.import_local_novel(str(txt_file))
    assert imp["ok"] is True
    assert len(imp["chapters"]) == 2
    book_id = imp["active_book"]["book_id"]

    search_res = api.search_in_book(book_id, "秘密關鍵")
    assert search_res["ok"] is True
    assert len(search_res["hits"]) == 1
    assert search_res["hits"][0]["chapter_index"] == 1

    # 2. Live ad rule application immediately re-cleans current chapter
    rules_res = api.save_custom_ad_rules("自訂廣告詞\n", book_id=book_id, chapter_index=0)
    assert rules_res["ok"] is True
    assert "chapter" in rules_res
    assert "禁止出現自訂廣告詞行。" not in rules_res["chapter"]["paragraphs"]

    # 3. Mocked web novel batch prefetch & bookshelf update check
    chapter_count = {"n": 2}

    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if url.endswith("/0205713425/"):
            return httpx.Response(200, text='<meta name="og:novel:author" content="作者乙"/><h1>連線小說</h1>')
        if url.endswith("/0205713425/dir"):
            items = "".join(
                f'<li><a href="/0205713425/1_{i}.html">第{i}章</a></li>'
                for i in range(1, chapter_count["n"] + 1)
            )
            return httpx.Response(200, text=f'<ul class="all">{items}</ul>')
        return httpx.Response(200, text='<h1>章節</h1><div class="content py-5"><p>測試正文內容。</p></div>')

    web_api = DesktopApi(storage=store, transport=httpx.MockTransport(handler))
    opened = web_api.open_url("https://www.novel543.com/0205713425/")
    assert opened["ok"] is True
    web_book_id = opened["active_book"]["book_id"]

    # Prefetch remaining chapter in background thread
    pf = web_api.start_prefetch_batch(web_book_id, 0, count=5)
    assert pf["ok"] is True
    for _ in range(30):
        st = web_api.get_prefetch_status()
        if not st["running"]:
            break
        time.sleep(0.05)
    assert st["running"] is False
    assert st["done"] == 2
    assert st["failed"] == 0

    # Simulate remote adding a new chapter and verify check_bookshelf_updates detects +1
    chapter_count["n"] = 3
    upd = web_api.check_bookshelf_updates()
    assert upd["ok"] is True
    assert upd["checked"] == 1
    assert len(upd["updated"]) == 1
    assert upd["updated"][0]["added"] == 1
