"""Headless Textual TUI integration tests using demo mode."""

import pytest
from textual.widgets import Input, Static

from novel_reader.app import NovelReaderApp
from novel_reader.screens.bookshelf_modal import BookshelfModal
from novel_reader.screens.boss_key import BossKeyScreen
from novel_reader.screens.search_modal import SearchModal
from novel_reader.screens.settings_modal import SettingsModal
from novel_reader.storage import Storage


@pytest.mark.asyncio
async def test_tui_demo_reading_ads_stripped_and_navigation(tmp_path):
    store = Storage(data_dir=tmp_path)
    app = NovelReaderApp(demo=True, storage=store)

    async with app.run_test() as pilot:
        await pilot.pause()

        content = str(app.query_one("#reader-content", Static).render())
        status = str(app.query_one("#status-bar", Static).render())

        # Traditional Chinese conversion applied & ads stripped
        assert "星海初醒" in status
        assert "青銅羅盤" in content
        assert "防盜亂碼" not in content
        assert "筆趣閣最快更新" not in content
        assert "本章未完" not in content
        assert "求推薦票" not in content

        # Next and prev chapter navigation
        await pilot.press("n")
        await pilot.pause()
        status_ch2 = str(app.query_one("#status-bar", Static).render())
        assert "第二章" in status_ch2

        await pilot.press("p")
        await pilot.pause()
        status_ch1 = str(app.query_one("#status-bar", Static).render())
        assert "第一章" in status_ch1


@pytest.mark.asyncio
async def test_tui_typography_controls_toc_filter_modals_and_boss_key(tmp_path):
    store = Storage(data_dir=tmp_path)
    app = NovelReaderApp(demo=True, storage=store)

    async with app.run_test(size=(100, 30)) as pilot:
        await pilot.pause()

        # Width adjustment keys: starts in full-width mode; '[' narrows, ']' widens back
        assert app.settings.full_width is True
        await pilot.press("[")
        await pilot.pause()
        assert app.settings.full_width is False
        narrowed_width = app.settings.line_width

        await pilot.press("]")
        await pilot.pause()
        assert app.settings.line_width >= narrowed_width

        # Cycle zh conversion
        initial_zh = app.settings.zh_convert
        await pilot.press("c")
        await pilot.pause()
        assert app.settings.zh_convert != initial_zh

        # Cycle theme
        initial_theme = app.settings.theme
        await pilot.press("m")
        await pilot.pause()
        assert app.settings.theme != initial_theme

        # Toggle TOC and type 'qnp' in filter input without quitting or switching chapters
        await pilot.press("t")
        await pilot.pause()
        toc_filter = app.query_one("#toc-filter", Input)
        toc_filter.focus()
        await pilot.pause()
        await pilot.press("q", "n", "p")
        await pilot.pause()
        assert toc_filter.value == "qnp"
        assert app.current_chapter_index == 0

        # Return focus to reader and close TOC
        app.query_one("#reader-scroll").focus()
        await pilot.pause()
        await pilot.press("t")
        await pilot.pause()

        # Open & close Settings, Bookshelf, Search modals
        await pilot.press("o")
        await pilot.pause()
        assert isinstance(app.screen, SettingsModal)
        await pilot.press("escape")
        await pilot.pause()

        await pilot.press("l")
        await pilot.pause()
        assert isinstance(app.screen, BookshelfModal)
        await pilot.press("escape")
        await pilot.pause()

        await pilot.press("s")
        await pilot.pause()
        assert isinstance(app.screen, SearchModal)
        await pilot.press("escape")
        await pilot.pause()

        # Boss Key activation & dismissal
        await pilot.press("f12")
        await pilot.pause()
        assert isinstance(app.screen, BossKeyScreen)
        await pilot.press("escape")
        await pilot.pause()
        assert not isinstance(app.screen, BossKeyScreen)


@pytest.mark.asyncio
async def test_tui_search_modal_wraps_long_text_without_clipping(tmp_path):
    store = Storage(data_dir=tmp_path)
    app = NovelReaderApp(demo=True, storage=store)

    async with app.run_test(size=(80, 24)) as pilot:
        await pilot.pause()
        await pilot.press("s")
        await pilot.pause()
        assert isinstance(app.screen, SearchModal)

        modal_box = app.screen.query_one(".modal-box")
        title_widget = app.screen.query_one(".modal-title", Static)
        status_widget = app.screen.query_one("#search-status", Static)

        status_widget.update(
            "查無符合結果，可改試其他關鍵字或直接貼上小說網址。\n"
            "部分站點異常：\n"
            "• 稷下書院 (novel543)：稷下書院搜尋頁啟用人工驗證，請直接貼上 novel543.com 小說網址開啟"
        )
        await pilot.pause()

        max_inner_w = modal_box.content_size.width
        assert title_widget.size.width <= max_inner_w
        assert status_widget.size.width <= max_inner_w
        assert title_widget.size.height >= 2
        assert status_widget.size.height >= 3


@pytest.mark.asyncio
async def test_tui_full_width_layout_eliminates_side_margins(tmp_path):
    from novel_reader.formatter import text_display_width

    store = Storage(data_dir=tmp_path)
    app = NovelReaderApp(demo=True, storage=store)

    async with app.run_test(size=(120, 30)) as pilot:
        await pilot.pause()
        await pilot.pause()

        assert app.settings.full_width is True
        content_widget = app.query_one("#reader-content", Static)
        assert content_widget.region.x <= 2
        assert content_widget.size.width >= 110

        rendered = str(content_widget.render())
        max_line_w = max(text_display_width(line) for line in rendered.splitlines() if line.strip())
        assert max_line_w > 80
