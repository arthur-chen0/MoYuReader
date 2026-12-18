"""Main Textual TUI application for novel-reader."""

from __future__ import annotations

from dataclasses import replace

from textual import work
from textual.app import App, ComposeResult
from textual.binding import Binding
from textual.containers import Horizontal, Vertical, VerticalScroll
from textual.widgets import Input, OptionList, Static
from textual.widgets.option_list import Option

from novel_reader.demo import DEMO_NOVEL_URL, get_demo_chapter, get_demo_novel
from novel_reader.formatter import convert_chinese, format_chapter
from novel_reader.models import (
    THEMES,
    ZH_MODES,
    BookshelfEntry,
    ChapterContent,
    ChapterInfo,
    NovelInfo,
    ReaderSettings,
)
from novel_reader.scrapers.base import AntiBotError, HttpClient, ScraperError
from novel_reader.scrapers.registry import ScraperRegistry
from novel_reader.screens.bookshelf_modal import BookshelfAction, BookshelfModal
from novel_reader.screens.boss_key import BossKeyScreen
from novel_reader.screens.search_modal import SearchAction, SearchModal
from novel_reader.screens.settings_modal import SettingsModal
from novel_reader.storage import Storage

THEME_KEYS = list(THEMES.keys())
ZH_KEYS = list(ZH_MODES.keys())


class NovelReaderApp(App[None]):
    """Full-screen terminal novel reader."""

    CSS_PATH = "styles.tcss"
    TITLE = "Novel Reader"

    BINDINGS = [
        Binding("f12", "boss_key", "老闆鍵", priority=True),
        Binding("ctrl+b", "boss_key", "老闆鍵", priority=True),
        Binding("escape", "boss_key", "老闆鍵"),
        Binding("j,down", "scroll_down", "向下捲動", show=False),
        Binding("k,up", "scroll_up", "向上捲動", show=False),
        Binding("space,pagedown", "page_down", "下一頁", show=False),
        Binding("b,pageup", "page_up", "上一頁", show=False),
        Binding("g", "scroll_top", "章首", show=False),
        Binding("G", "scroll_bottom", "章尾", show=False),
        Binding("n,right", "next_chapter", "下一章"),
        Binding("p,left", "prev_chapter", "上一章"),
        Binding("r", "reload_chapter", "重抓本章"),
        Binding("t", "toggle_toc", "目錄"),
        Binding("l", "open_bookshelf", "書架"),
        Binding("s", "open_search", "搜尋/網址"),
        Binding("o", "open_settings", "設定"),
        Binding("left_square_bracket", "width_dec", "縮窄"),
        Binding("right_square_bracket", "width_inc", "加寬"),
        Binding("c", "cycle_zh", "繁簡切換"),
        Binding("m", "cycle_theme", "主題切換"),
        Binding("q", "quit_app", "離開"),
    ]

    def __init__(
        self,
        url: str | None = None,
        search_query: str | None = None,
        demo: bool = False,
        storage: Storage | None = None,
    ) -> None:
        super().__init__()
        self.initial_url = url
        self.initial_search = search_query
        self.demo_mode = demo
        self.storage = storage or Storage()
        self.settings: ReaderSettings = self.storage.load_settings()
        self.registry = ScraperRegistry(biquge_base_url=self.settings.biquge_base_url)

        self.current_book: BookshelfEntry | None = None
        self.chapters: list[ChapterInfo] = []
        self.current_chapter_index: int = 0
        self.current_chapter: ChapterContent | None = None
        self._loading_notice: str = ""
        self._toc_visible: bool = False

    def compose(self) -> ComposeResult:
        yield Static("載入中...", id="status-bar", markup=False)
        with Horizontal(id="main-body"):
            with Vertical(id="toc-panel", classes="hidden"):
                yield Input(placeholder="過濾章節標題...", id="toc-filter")
                yield OptionList(id="toc-list")
            with VerticalScroll(id="reader-scroll"):
                yield Static("", id="reader-content", markup=False)
        yield Static(
            "n/p 換章 | j/k/Space 捲動 | t 目錄 | l 書架 | s 搜尋/網址 | o 設定 | [/] 寬度 | c 繁簡 | m 主題 | F12 老闆鍵 | q 離開",
            id="hint-bar",
            markup=False,
        )

    def on_mount(self) -> None:
        self._apply_theme(self.settings.theme)
        self._update_status_bar()
        self.query_one("#reader-scroll", VerticalScroll).focus()

        if self.demo_mode:
            self._load_demo_book()
        elif self.initial_url:
            self._open_url_worker(self.initial_url)
        elif self.initial_search:
            self.push_screen(
                SearchModal(self.registry, initial_query=self.initial_search),
                self._on_search_result,
            )
        else:
            books = self.storage.list_books()
            if books:
                self._open_bookshelf_entry(books[0])
            else:
                self._render_welcome()
        self.call_after_refresh(self._render_current_chapter)

    def _render_welcome(self) -> None:
        welcome = (
            "歡迎使用 MoYuReader（終端機小說閱讀器）\n"
            "════════════════════════════════════════\n\n"
            "目前書架尚無書籍。您可以：\n"
            "  • 按 s 搜尋小說（支援小說狂人、筆趣閣、飄天文學）或貼上任意小說網址\n"
            "  • 按 o 調整排版寬度、縮排、繁簡轉換與護眼配色\n"
            "  • 按 F12 / Ctrl+B / Esc 隨時切換老闆鍵偽裝畫面\n"
            "  • 或以 `novel-reader --demo` 離線體驗去廣告與排版示範\n"
        )
        self.query_one("#reader-content", Static).update(welcome)
        self._update_status_bar()

    def _apply_theme(self, theme_name: str) -> None:
        for key in THEME_KEYS:
            self.screen.remove_class(f"theme-{key}")
        self.screen.add_class(f"theme-{theme_name}")

    def _update_status_bar(self) -> None:
        bar = self.query_one("#status-bar", Static)
        zh_label = ZH_MODES.get(self.settings.zh_convert, self.settings.zh_convert)
        theme_label = THEMES.get(self.settings.theme, self.settings.theme)
        width_label = "寬:滿版" if self.settings.full_width else f"寬:{self.settings.line_width}"
        if self.current_book is None and self.current_chapter is None:
            info = f"Novel Reader  |  {width_label}  |  {zh_label}  |  {theme_label}"
            if self._loading_notice:
                info += f"  |  {self._loading_notice}"
            bar.update(info)
            return

        book_title = (
            convert_chinese(self.current_book.title, self.settings.zh_convert)
            if self.current_book
            else "單章閱讀"
        )
        ch_title = (
            convert_chinese(self.current_chapter.title, self.settings.zh_convert)
            if self.current_chapter
            else (self.current_book.current_chapter_title if self.current_book else "")
        )
        total = len(self.chapters)
        pos = f"{self.current_chapter_index + 1}/{total}" if total > 0 else "單章"
        parts = [f"《{book_title}》", ch_title, f"[{pos}]", width_label, zh_label, theme_label]
        if self._loading_notice:
            parts.append(self._loading_notice)
        bar.update("  |  ".join(p for p in parts if p))

    def _load_demo_book(self) -> None:
        novel = get_demo_novel()
        entry = self.storage.upsert_novel(novel)
        self._open_bookshelf_entry(entry)

    def _open_bookshelf_entry(self, entry: BookshelfEntry) -> None:
        self.current_book = entry
        self.chapters = self.storage.get_chapters(entry.book_id)
        idx = max(0, min(entry.current_chapter_index, max(0, len(self.chapters) - 1)))
        self.current_chapter_index = idx
        self._populate_toc()
        if self.chapters:
            self._load_chapter_by_index(idx, restore_scroll=entry.scroll_y)
        else:
            self._load_chapter_url_worker(entry.url, restore_scroll=entry.scroll_y)

    def _populate_toc(self, filter_text: str = "") -> None:
        toc_list = self.query_one("#toc-list", OptionList)
        toc_list.clear_options()
        kw = filter_text.strip().lower()
        for ch in self.chapters:
            display = convert_chinese(ch.title, self.settings.zh_convert)
            if kw and kw not in display.lower() and kw not in ch.title.lower():
                continue
            prefix = "▶ " if ch.index == self.current_chapter_index else "  "
            toc_list.add_option(Option(f"{prefix}{display}", id=str(ch.index)))

    def _get_viewport_width(self) -> int:
        scroll = self.query_one("#reader-scroll", VerticalScroll)
        if scroll.content_size.width > 0:
            return max(24, scroll.content_size.width - 2)
        if scroll.size.width > 0:
            return max(24, scroll.size.width - 4)
        return self.settings.line_width

    def _get_effective_line_width(self) -> int:
        viewport_w = self._get_viewport_width()
        if self.settings.full_width:
            return viewport_w
        return min(self.settings.line_width, viewport_w)

    def _render_current_chapter(self, scroll_y: float | None = None) -> None:
        if self.current_chapter is None:
            return
        scroll = self.query_one("#reader-scroll", VerticalScroll)
        render_settings = replace(self.settings, line_width=self._get_effective_line_width())
        formatted = format_chapter(
            self.current_chapter.title,
            self.current_chapter.paragraphs,
            render_settings,
        )
        self.query_one("#reader-content", Static).update(formatted)
        if scroll_y is not None:
            self.call_after_refresh(lambda: scroll.scroll_to(y=scroll_y, animate=False))
        self._update_status_bar()
        self._populate_toc(self.query_one("#toc-filter", Input).value)

    def on_resize(self) -> None:
        self._render_current_chapter()

    def _save_progress(self) -> None:
        if self.current_book is None:
            return
        scroll = self.query_one("#reader-scroll", VerticalScroll)
        ch_title = (
            self.current_chapter.title
            if self.current_chapter
            else self.current_book.current_chapter_title
        )
        self.storage.update_progress(
            self.current_book.book_id,
            self.current_chapter_index,
            ch_title,
            float(scroll.scroll_y),
        )

    def _load_chapter_by_index(
        self,
        index: int,
        force_refresh: bool = False,
        restore_scroll: float = 0.0,
    ) -> None:
        if not self.chapters:
            return
        index = max(0, min(index, len(self.chapters) - 1))
        self.current_chapter_index = index
        ch_info = self.chapters[index]

        if ch_info.url.startswith("demo://"):
            custom_rules = self.storage.load_custom_ad_rules()
            demo_ch = get_demo_chapter(ch_info.url, custom_ad_rules=custom_rules)
            if demo_ch:
                self.current_chapter = demo_ch
                self._loading_notice = ""
                self._render_current_chapter(scroll_y=restore_scroll)
                self._save_progress()
                return

        if not force_refresh:
            cached = self.storage.get_cached_chapter(ch_info.url)
            if cached is not None:
                self.current_chapter = cached
                self._loading_notice = "快取"
                self._render_current_chapter(scroll_y=restore_scroll)
                self._save_progress()
                self._prefetch_next_chapter()
                return

        self._loading_notice = "載入中..."
        self._update_status_bar()
        self._load_chapter_url_worker(
            ch_info.url,
            force_refresh=force_refresh,
            restore_scroll=restore_scroll,
        )

    @work(exclusive=True, group="chapter-load")
    async def _load_chapter_url_worker(
        self,
        url: str,
        force_refresh: bool = False,
        restore_scroll: float = 0.0,
    ) -> None:
        if url.startswith("demo://"):
            demo_ch = get_demo_chapter(url, custom_ad_rules=self.storage.load_custom_ad_rules())
            if demo_ch:
                self.current_chapter = demo_ch
                self._loading_notice = ""
                self._render_current_chapter(scroll_y=restore_scroll)
                return

        if not force_refresh:
            cached = self.storage.get_cached_chapter(url)
            if cached is not None:
                self.current_chapter = cached
                self._loading_notice = "快取"
                self._render_current_chapter(scroll_y=restore_scroll)
                self._save_progress()
                self._prefetch_next_chapter()
                return

        adapter = self.registry.get_adapter(url)
        custom_rules = self.storage.load_custom_ad_rules()
        try:
            async with HttpClient() as client:
                chapter = await adapter.fetch_chapter(url, client, custom_ad_rules=custom_rules)
        except AntiBotError as exc:
            self._loading_notice = ""
            self._update_status_bar()
            self.notify(str(exc), severity="warning", timeout=6)
            return
        except ScraperError as exc:
            self._loading_notice = ""
            self._update_status_bar()
            self.notify(str(exc), severity="error", timeout=6)
            return

        self.storage.save_cached_chapter(chapter)
        self.current_chapter = chapter
        self._loading_notice = ""
        self._render_current_chapter(scroll_y=restore_scroll)
        self._save_progress()
        self._prefetch_next_chapter()

    @work(exclusive=True, group="prefetch")
    async def _prefetch_next_chapter(self) -> None:
        next_url: str | None = None
        if self.chapters and self.current_chapter_index + 1 < len(self.chapters):
            next_url = self.chapters[self.current_chapter_index + 1].url
        elif self.current_chapter and self.current_chapter.next_url:
            next_url = self.current_chapter.next_url

        if not next_url or next_url.startswith("demo://"):
            return
        if self.storage.get_cached_chapter(next_url) is not None:
            return

        adapter = self.registry.get_adapter(next_url)
        custom_rules = self.storage.load_custom_ad_rules()
        try:
            async with HttpClient() as client:
                chapter = await adapter.fetch_chapter(next_url, client, custom_ad_rules=custom_rules)
            self.storage.save_cached_chapter(chapter)
        except ScraperError:
            pass

    @work(exclusive=True, group="open-url")
    async def _open_url_worker(self, url: str) -> None:
        if url.startswith(DEMO_NOVEL_URL):
            self._load_demo_book()
            return

        self._loading_notice = "解析網址中..."
        self._update_status_bar()
        adapter = self.registry.get_adapter(url)
        custom_rules = self.storage.load_custom_ad_rules()

        try:
            async with HttpClient() as client:
                if adapter.is_chapter_url(url):
                    chapter = await adapter.fetch_chapter(url, client, custom_ad_rules=custom_rules)
                    self.storage.save_cached_chapter(chapter)
                    novel = NovelInfo(
                        title=chapter.title,
                        author="單章網址",
                        url=url,
                        source=adapter.name,
                        chapters=[ChapterInfo(index=0, title=chapter.title, url=url)],
                    )
                    entry = self.storage.upsert_novel(novel)
                    self.current_book = entry
                    self.chapters = self.storage.get_chapters(entry.book_id)
                    self.current_chapter_index = 0
                    self.current_chapter = chapter
                    self._loading_notice = ""
                    self._render_current_chapter(scroll_y=0.0)
                    self._save_progress()
                    self._prefetch_next_chapter()
                    return

                novel = await adapter.fetch_novel(url, client)
        except AntiBotError as exc:
            self._loading_notice = ""
            self._update_status_bar()
            self.notify(str(exc), severity="warning", timeout=6)
            return
        except ScraperError as exc:
            self._loading_notice = ""
            self._update_status_bar()
            self.notify(str(exc), severity="error", timeout=6)
            return

        entry = self.storage.upsert_novel(novel)
        self._loading_notice = ""
        self._open_bookshelf_entry(entry)

    @work(exclusive=True, group="refresh-toc")
    async def _refresh_toc_worker(self, book_id: str) -> None:
        book = self.storage.get_book(book_id)
        if not book:
            return
        if book.url.startswith(DEMO_NOVEL_URL):
            self.notify("示範小說無需更新目錄")
            return
        self._loading_notice = "更新目錄中..."
        self._update_status_bar()
        adapter = self.registry.get_adapter(book.url)
        try:
            async with HttpClient() as client:
                novel = await adapter.fetch_novel(book.url, client)
        except ScraperError as exc:
            self._loading_notice = ""
            self._update_status_bar()
            self.notify(str(exc), severity="error", timeout=6)
            return

        updated = self.storage.upsert_novel(novel)
        self._loading_notice = ""
        self.notify(f"已更新《{updated.title}》，共 {updated.total_chapters} 章")
        self._open_bookshelf_entry(updated)

    # ==================== Event Handlers ====================

    def on_input_changed(self, event: Input.Changed) -> None:
        if event.input.id == "toc-filter":
            self._populate_toc(event.value)

    def on_option_list_option_selected(self, event: OptionList.OptionSelected) -> None:
        if event.option_list.id == "toc-list" and event.option_id is not None:
            try:
                idx = int(event.option_id)
            except ValueError:
                return
            self._save_progress()
            self._load_chapter_by_index(idx, restore_scroll=0.0)
            self.query_one("#reader-scroll", VerticalScroll).focus()

    # ==================== Actions ====================

    def check_action(self, action: str, parameters: tuple[object, ...]) -> bool | None:
        if isinstance(self.focused, Input) and action != "boss_key":
            return False
        return True

    def action_boss_key(self) -> None:
        if isinstance(self.screen, BossKeyScreen):
            self.screen.dismiss(None)
            return
        self.push_screen(BossKeyScreen(style=self.settings.boss_mode_style))

    def action_scroll_down(self) -> None:
        self.query_one("#reader-scroll", VerticalScroll).scroll_relative(y=3, animate=False)

    def action_scroll_up(self) -> None:
        self.query_one("#reader-scroll", VerticalScroll).scroll_relative(y=-3, animate=False)

    def action_page_down(self) -> None:
        scroll = self.query_one("#reader-scroll", VerticalScroll)
        step = max(5, scroll.size.height - 3)
        scroll.scroll_relative(y=step, animate=False)

    def action_page_up(self) -> None:
        scroll = self.query_one("#reader-scroll", VerticalScroll)
        step = max(5, scroll.size.height - 3)
        scroll.scroll_relative(y=-step, animate=False)

    def action_scroll_top(self) -> None:
        self.query_one("#reader-scroll", VerticalScroll).scroll_home(animate=False)

    def action_scroll_bottom(self) -> None:
        self.query_one("#reader-scroll", VerticalScroll).scroll_end(animate=False)

    def action_next_chapter(self) -> None:
        if self.chapters:
            if self.current_chapter_index + 1 >= len(self.chapters):
                self.notify("已經是最後一章")
                return
            self._save_progress()
            self._load_chapter_by_index(self.current_chapter_index + 1, restore_scroll=0.0)
        elif self.current_chapter and self.current_chapter.next_url:
            self._load_chapter_url_worker(self.current_chapter.next_url, restore_scroll=0.0)
        else:
            self.notify("沒有下一章連結")

    def action_prev_chapter(self) -> None:
        if self.chapters:
            if self.current_chapter_index <= 0:
                self.notify("已經是第一章")
                return
            self._save_progress()
            self._load_chapter_by_index(self.current_chapter_index - 1, restore_scroll=0.0)
        elif self.current_chapter and self.current_chapter.prev_url:
            self._load_chapter_url_worker(self.current_chapter.prev_url, restore_scroll=0.0)
        else:
            self.notify("沒有上一章連結")

    def action_reload_chapter(self) -> None:
        if self.chapters:
            ch = self.chapters[self.current_chapter_index]
            self.storage.delete_cached_chapter(ch.url)
            self._load_chapter_by_index(self.current_chapter_index, force_refresh=True, restore_scroll=0.0)
        elif self.current_chapter:
            self.storage.delete_cached_chapter(self.current_chapter.url)
            self._load_chapter_url_worker(self.current_chapter.url, force_refresh=True, restore_scroll=0.0)

    def action_toggle_toc(self) -> None:
        panel = self.query_one("#toc-panel", Vertical)
        self._toc_visible = not self._toc_visible
        if self._toc_visible:
            panel.remove_class("hidden")
            self.query_one("#toc-list", OptionList).focus()
        else:
            panel.add_class("hidden")
            self.query_one("#reader-scroll", VerticalScroll).focus()
        self.call_after_refresh(self._render_current_chapter)

    def action_open_bookshelf(self) -> None:
        self._save_progress()
        books = self.storage.list_books()
        self.push_screen(
            BookshelfModal(books, on_delete=self.storage.delete_book),
            self._on_bookshelf_result,
        )

    def _on_bookshelf_result(self, result: BookshelfAction | None) -> None:
        if result is None:
            return
        if result.action == "search":
            self.action_open_search()
        elif result.action == "open" and result.book_id:
            entry = self.storage.get_book(result.book_id)
            if entry:
                self._open_bookshelf_entry(entry)
        elif result.action == "refresh" and result.book_id:
            self._refresh_toc_worker(result.book_id)

    def action_open_search(self) -> None:
        self._save_progress()
        self.push_screen(SearchModal(self.registry), self._on_search_result)

    def _on_search_result(self, result: SearchAction | None) -> None:
        if result and result.url:
            self._open_url_worker(result.url)

    def action_open_settings(self) -> None:
        self._save_progress()
        self.push_screen(SettingsModal(self.settings), self._on_settings_result)

    def _on_settings_result(self, new_settings: ReaderSettings | None) -> None:
        if new_settings is None:
            return
        self.settings = new_settings
        self.storage.save_settings(self.settings)
        self.registry.update_biquge_base_url(self.settings.biquge_base_url)
        self._apply_theme(self.settings.theme)
        self._render_current_chapter()
        if self.current_book is None:
            self._update_status_bar()

    def action_width_dec(self) -> None:
        if self.settings.full_width:
            new_w = max(36, self._get_viewport_width() - 4)
        else:
            new_w = max(36, self.settings.line_width - 4)
        self.settings = replace(self.settings, full_width=False, line_width=new_w)
        self.storage.save_settings(self.settings)
        self._render_current_chapter()
        if self.current_book is None:
            self._update_status_bar()

    def action_width_inc(self) -> None:
        if self.settings.full_width:
            self.notify("目前已經是滿版寬度")
            return
        viewport_w = self._get_viewport_width()
        new_w = min(240, self.settings.line_width + 4)
        if new_w >= viewport_w:
            self.settings = replace(self.settings, full_width=True, line_width=new_w)
        else:
            self.settings = replace(self.settings, line_width=new_w)
        self.storage.save_settings(self.settings)
        self._render_current_chapter()
        if self.current_book is None:
            self._update_status_bar()

    def action_cycle_zh(self) -> None:
        idx = ZH_KEYS.index(self.settings.zh_convert) if self.settings.zh_convert in ZH_KEYS else 0
        next_mode = ZH_KEYS[(idx + 1) % len(ZH_KEYS)]
        self.settings = replace(self.settings, zh_convert=next_mode)
        self.storage.save_settings(self.settings)
        self._render_current_chapter()
        if self.current_book is None:
            self._update_status_bar()

    def action_cycle_theme(self) -> None:
        idx = THEME_KEYS.index(self.settings.theme) if self.settings.theme in THEME_KEYS else 0
        next_theme = THEME_KEYS[(idx + 1) % len(THEME_KEYS)]
        self.settings = replace(self.settings, theme=next_theme)
        self.storage.save_settings(self.settings)
        self._apply_theme(next_theme)
        self._update_status_bar()

    def action_quit_app(self) -> None:
        self._save_progress()
        self.exit()
