"""Python backend API bridge exposed to the Claude-styled pywebview UI."""

from __future__ import annotations

import asyncio
import ctypes
import sys
import threading
import time
from pathlib import Path
from typing import Any

if sys.platform == "win32":
    from ctypes import wintypes
else:  # pragma: no cover
    wintypes = None  # type: ignore[assignment]

import httpx

from novel_reader.cleaner import clean_chapter_text
from novel_reader.demo import DEMO_NOVEL_URL, get_demo_chapter, get_demo_novel
from novel_reader.formatter import convert_chinese
from novel_reader.importer import import_local_file
from dataclasses import asdict
from novel_reader.models import (
    BookshelfEntry,
    ChapterContent,
    ChapterInfo,
    NovelInfo,
    ReaderSettings,
)
from novel_reader.scrapers.base import AntiBotError, HttpClient, ScraperError
from novel_reader.scrapers.registry import ScraperRegistry
from novel_reader.storage import Storage


class DesktopApi:
    """Thread-safe JSON-serializable API bridge for the desktop WebView UI."""

    def __init__(
        self,
        storage: Storage | None = None,
        initial_url: str | None = None,
        demo: bool = False,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.storage = storage or Storage()
        self.settings: ReaderSettings = self.storage.load_settings()
        self.registry = ScraperRegistry(biquge_base_url=self.settings.biquge_base_url)
        self._initial_url = initial_url
        self._initial_demo = demo
        self._transport = transport
        self._lock = threading.Lock()
        self._prefetch_lock = threading.Lock()
        self._prefetch_state: dict[str, Any] = {
            "running": False,
            "book_id": "",
            "done": 0,
            "total": 0,
            "cached_skipped": 0,
            "failed": 0,
            "cancel": False,
        }
        self._window: Any = None
        self._is_maximized: bool = False
        self._resizing: bool = False

    def _set_window(self, window: Any) -> None:
        self._window = window

    def _run_async(self, coro: Any) -> Any:
        return asyncio.run(coro)

    def _make_client(self) -> HttpClient:
        return HttpClient(transport=self._transport)

    def _format_chapter_payload(
        self,
        chapter: ChapterContent,
        chapter_index: int = 0,
        cached: bool = False,
    ) -> dict[str, Any]:
        mode = self.settings.zh_convert
        return {
            "title": convert_chinese(chapter.title, mode),
            "raw_title": chapter.title,
            "url": chapter.url,
            "index": chapter_index,
            "paragraphs": [convert_chinese(p, mode) for p in chapter.paragraphs],
            "prev_url": chapter.prev_url,
            "next_url": chapter.next_url,
            "cached": cached,
        }

    def _format_book_payload(self, book: BookshelfEntry) -> dict[str, Any]:
        mode = self.settings.zh_convert
        data = asdict(book)
        data["display_title"] = convert_chinese(book.title, mode)
        data["display_chapter_title"] = convert_chinese(book.current_chapter_title, mode)
        return data

    def _format_chapters_payload(self, chapters: list[ChapterInfo]) -> list[dict[str, Any]]:
        mode = self.settings.zh_convert
        return [
            {
                "index": ch.index,
                "title": convert_chinese(ch.title, mode),
                "url": ch.url,
            }
            for ch in chapters
        ]

    def _list_books_payload(self) -> list[dict[str, Any]]:
        return [self._format_book_payload(b) for b in self.storage.list_books()]

    def _read_ad_rules_text(self) -> str:
        if not self.storage.ad_rules_path.exists():
            return ""
        try:
            return self.storage.ad_rules_path.read_text(encoding="utf-8")
        except OSError:
            return ""

    def _fetch_chapter_sync(
        self,
        url: str,
        force_refresh: bool = False,
    ) -> tuple[ChapterContent, bool]:
        custom_rules = self.storage.load_custom_ad_rules()
        if url.startswith("demo://"):
            ch = get_demo_chapter(url, custom_ad_rules=custom_rules)
            if ch is None:
                raise ScraperError(f"找不到示範章節：{url}")
            return ch, True

        if url.startswith("local://"):
            cached = self.storage.get_cached_chapter(url)
            if cached is None:
                raise ScraperError(f"找不到本地匯入章節：{url}")
            return cached, True

        if not force_refresh:
            cached = self.storage.get_cached_chapter(url)
            if cached is not None:
                return cached, True

        adapter = self.registry.get_adapter(url)

        async def _do_fetch() -> ChapterContent:
            async with self._make_client() as client:
                return await adapter.fetch_chapter(url, client, custom_ad_rules=custom_rules)

        chapter = self._run_async(_do_fetch())
        self.storage.save_cached_chapter(chapter)
        return chapter, False

    def _prefetch_url_async(self, url: str | None) -> None:
        if not url or url.startswith(("demo://", "local://")) or self._transport is not None:
            return
        if self.storage.get_cached_chapter(url) is not None:
            return

        def _worker() -> None:
            try:
                self._fetch_chapter_sync(url, force_refresh=False)
            except Exception:
                pass

        t = threading.Thread(target=_worker, daemon=True)
        t.start()

    def _prefetch_next_for_book(self, book_id: str, chapter_index: int) -> None:
        chapters = self.storage.get_chapters(book_id)
        if 0 <= chapter_index + 1 < len(chapters):
            self._prefetch_url_async(chapters[chapter_index + 1].url)

    def get_init_state(self) -> dict[str, Any]:
        """Return initial bookshelf, settings, ad rules, disguise profile, and reading state."""
        disguise = self.storage.load_disguise_profile()
        if self._initial_demo:
            self._initial_demo = False
            res = self.open_demo()
            res["disguise"] = disguise
            return res

        if self._initial_url:
            target = self._initial_url
            self._initial_url = None
            res = self.open_url(target)
            if res.get("ok"):
                res["disguise"] = disguise
                return res
            state = self._base_state()
            state["error"] = res.get("error", "")
            return state

        books = self.storage.list_books()
        if books:
            opened = self.open_book(books[0].book_id)
            if opened.get("ok"):
                opened["disguise"] = disguise
                return opened

        return self._base_state()

    def _base_state(self) -> dict[str, Any]:
        return {
            "ok": True,
            "error": "",
            "books": self._list_books_payload(),
            "settings": self.settings.to_dict(),
            "active_book": None,
            "chapters": [],
            "chapter": None,
            "custom_ad_rules": self._read_ad_rules_text(),
            "disguise": self.storage.load_disguise_profile(),
        }

    def open_demo(self) -> dict[str, Any]:
        """Load built-in offline demo novel and return complete state."""
        novel = get_demo_novel()
        entry = self.storage.upsert_novel(novel)
        return self.open_book(entry.book_id)

    def open_book(self, book_id: str) -> dict[str, Any]:
        """Open a saved bookshelf entry at its last read chapter and scroll position."""
        entry = self.storage.get_book(book_id)
        if entry is None:
            state = self._base_state()
            state["ok"] = False
            state["error"] = "找不到該書架紀錄。"
            return state

        chapters = self.storage.get_chapters(book_id)
        idx = max(0, min(entry.current_chapter_index, max(0, len(chapters) - 1)))
        target_url = chapters[idx].url if chapters else entry.url

        try:
            chapter_obj, is_cached = self._fetch_chapter_sync(target_url, force_refresh=False)
        except (AntiBotError, ScraperError) as exc:
            state = self._base_state()
            state["ok"] = False
            state["error"] = str(exc)
            state["active_book"] = self._format_book_payload(entry)
            state["chapters"] = self._format_chapters_payload(chapters)
            return state

        self._prefetch_next_for_book(book_id, idx)
        return {
            "ok": True,
            "error": "",
            "books": self._list_books_payload(),
            "settings": self.settings.to_dict(),
            "active_book": self._format_book_payload(entry),
            "chapters": self._format_chapters_payload(chapters),
            "chapter": self._format_chapter_payload(chapter_obj, chapter_index=idx, cached=is_cached),
            "custom_ad_rules": self._read_ad_rules_text(),
        }

    def open_url(self, url: str) -> dict[str, Any]:
        """Scrape and open a novel TOC or direct chapter URL."""
        cleaned_url = (url or "").strip()
        if not cleaned_url:
            return {"ok": False, "error": "請輸入有效的網址。"}
        if cleaned_url.startswith(DEMO_NOVEL_URL):
            return self.open_demo()

        adapter = self.registry.get_adapter(cleaned_url)
        custom_rules = self.storage.load_custom_ad_rules()

        try:
            if adapter.is_chapter_url(cleaned_url):
                async def _fetch_single() -> ChapterContent:
                    async with self._make_client() as client:
                        return await adapter.fetch_chapter(
                            cleaned_url, client, custom_ad_rules=custom_rules
                        )

                chapter_obj = self._run_async(_fetch_single())
                self.storage.save_cached_chapter(chapter_obj)
                novel = NovelInfo(
                    title=chapter_obj.title,
                    author="單章網址",
                    url=cleaned_url,
                    source=adapter.name,
                    chapters=[ChapterInfo(index=0, title=chapter_obj.title, url=cleaned_url)],
                )
                entry = self.storage.upsert_novel(novel)
                self._prefetch_url_async(chapter_obj.next_url)
                chapters = self.storage.get_chapters(entry.book_id)
                return {
                    "ok": True,
                    "error": "",
                    "books": self._list_books_payload(),
                    "settings": self.settings.to_dict(),
                    "active_book": self._format_book_payload(entry),
                    "chapters": self._format_chapters_payload(chapters),
                    "chapter": self._format_chapter_payload(chapter_obj, chapter_index=0, cached=False),
                    "custom_ad_rules": self._read_ad_rules_text(),
                }

            async def _fetch_novel() -> NovelInfo:
                async with self._make_client() as client:
                    return await adapter.fetch_novel(cleaned_url, client)

            novel = self._run_async(_fetch_novel())
        except (AntiBotError, ScraperError) as exc:
            return {"ok": False, "error": str(exc)}

        entry = self.storage.upsert_novel(novel)
        return self.open_book(entry.book_id)

    def search_novels(self, keyword: str) -> dict[str, Any]:
        """Search across supported adapters concurrently."""
        q = (keyword or "").strip()
        if not q:
            return {"ok": False, "results": [], "errors": ["請輸入搜尋關鍵字。"]}

        async def _do_search():
            async with self._make_client() as client:
                return await self.registry.search_all(q, client)

        results, errors = self._run_async(_do_search())
        mode = self.settings.zh_convert
        return {
            "ok": True,
            "results": [
                {
                    "title": convert_chinese(r.title, mode),
                    "author": convert_chinese(r.author, mode),
                    "url": r.url,
                    "source": r.source,
                    "latest_chapter": convert_chinese(r.latest_chapter, mode),
                }
                for r in results
            ],
            "errors": errors,
        }

    def load_chapter(
        self,
        book_id: str,
        chapter_index: int,
        force_refresh: bool = False,
    ) -> dict[str, Any]:
        """Load a specific chapter by index for a bookshelf entry."""
        entry = self.storage.get_book(book_id)
        if entry is None:
            return {"ok": False, "error": "找不到書籍資料。"}

        chapters = self.storage.get_chapters(book_id)
        if not chapters:
            return {"ok": False, "error": "此書沒有章節目錄。"}

        idx = max(0, min(int(chapter_index), len(chapters) - 1))
        target = chapters[idx]

        if force_refresh:
            self.storage.delete_cached_chapter(target.url)

        try:
            chapter_obj, is_cached = self._fetch_chapter_sync(target.url, force_refresh=force_refresh)
        except (AntiBotError, ScraperError) as exc:
            return {"ok": False, "error": str(exc)}

        self.storage.update_progress(book_id, idx, chapter_obj.title, scroll_y=0.0)
        updated_entry = self.storage.get_book(book_id) or entry
        self._prefetch_next_for_book(book_id, idx)

        return {
            "ok": True,
            "error": "",
            "books": self._list_books_payload(),
            "active_book": self._format_book_payload(updated_entry),
            "chapter": self._format_chapter_payload(chapter_obj, chapter_index=idx, cached=is_cached),
        }

    def load_chapter_url(self, url: str, force_refresh: bool = False) -> dict[str, Any]:
        """Load a chapter directly by URL (used for single-chapter next/prev links)."""
        target = (url or "").strip()
        if not target:
            return {"ok": False, "error": "無有效章節網址。"}
        if force_refresh:
            self.storage.delete_cached_chapter(target)
        try:
            chapter_obj, is_cached = self._fetch_chapter_sync(target, force_refresh=force_refresh)
        except (AntiBotError, ScraperError) as exc:
            return {"ok": False, "error": str(exc)}

        self._prefetch_url_async(chapter_obj.next_url)
        return {
            "ok": True,
            "error": "",
            "chapter": self._format_chapter_payload(chapter_obj, chapter_index=0, cached=is_cached),
        }

    def refresh_toc(self, book_id: str) -> dict[str, Any]:
        """Re-fetch a book's table of contents while preserving reading progress."""
        entry = self.storage.get_book(book_id)
        if entry is None:
            return {"ok": False, "error": "找不到書籍資料。"}
        if entry.url.startswith((DEMO_NOVEL_URL, "local://")):
            return {"ok": True, "error": "", "books": self._list_books_payload(), "chapters": self._format_chapters_payload(self.storage.get_chapters(book_id))}

        adapter = self.registry.get_adapter(entry.url)
        try:
            async def _fetch_novel() -> NovelInfo:
                async with self._make_client() as client:
                    return await adapter.fetch_novel(entry.url, client)

            novel = self._run_async(_fetch_novel())
        except (AntiBotError, ScraperError) as exc:
            return {"ok": False, "error": str(exc)}

        updated = self.storage.upsert_novel(novel)
        chapters = self.storage.get_chapters(updated.book_id)
        return {
            "ok": True,
            "error": "",
            "books": self._list_books_payload(),
            "active_book": self._format_book_payload(updated),
            "chapters": self._format_chapters_payload(chapters),
        }

    def delete_book(self, book_id: str) -> dict[str, Any]:
        """Delete a book from the bookshelf."""
        self.storage.delete_book(book_id)
        return {"ok": True, "books": self._list_books_payload()}

    def save_scroll(
        self,
        book_id: str,
        chapter_index: int,
        chapter_title: str,
        scroll_y: float,
    ) -> dict[str, Any]:
        """Persist scroll position for a book."""
        if book_id:
            self.storage.update_progress(book_id, int(chapter_index), chapter_title, float(scroll_y))
        return {"ok": True}

    def update_settings(self, patch: dict[str, Any]) -> dict[str, Any]:
        """Update ReaderSettings fields and persist settings.json."""
        with self._lock:
            merged = self.settings.to_dict()
            for key in (
                "line_width",
                "full_width",
                "indent_chars",
                "paragraph_spacing",
                "theme",
                "zh_convert",
                "boss_mode_style",
                "biquge_base_url",
                "font_size",
                "line_height",
                "desktop_width",
                "desktop_indent",
                "desktop_font",
                "claude_style",
                "claude_stream",
                "claude_think_sec",
                "toc_disguise",
                "disguise_prompt",
                "disguise_input",
                "seamless_next",
                "left_sidebar_width",
                "right_sidebar_width",
            ):
                if key in patch:
                    merged[key] = patch[key]
            self.settings = ReaderSettings.from_dict(merged)
            self.storage.save_settings(self.settings)
            self.registry.update_biquge_base_url(self.settings.biquge_base_url)
        return {"ok": True, "settings": self.settings.to_dict()}

    def save_custom_ad_rules(
        self,
        content: str,
        book_id: str | None = None,
        chapter_index: int | None = None,
    ) -> dict[str, Any]:
        """Save custom ad regex lines to ad_rules.txt and optionally re-clean current chapter."""
        self.storage.ad_rules_path.write_text(content or "", encoding="utf-8")
        new_rules = self.storage.load_custom_ad_rules()
        payload: dict[str, Any] = {
            "ok": True,
            "custom_ad_rules": self._read_ad_rules_text(),
        }
        if book_id and chapter_index is not None:
            chapters = self.storage.get_chapters(book_id)
            idx = int(chapter_index)
            if 0 <= idx < len(chapters):
                target = chapters[idx]
                if target.url.startswith("demo://"):
                    ch = get_demo_chapter(target.url, custom_ad_rules=new_rules)
                    if ch is not None:
                        payload["chapter"] = self._format_chapter_payload(ch, chapter_index=idx, cached=True)
                else:
                    cached = self.storage.get_cached_chapter(target.url)
                    if cached is not None:
                        cleaned_paras = clean_chapter_text(
                            "\n".join(cached.paragraphs),
                            chapter_title=cached.title,
                            custom_patterns=new_rules,
                        )
                        updated_ch = ChapterContent(
                            title=cached.title,
                            url=cached.url,
                            paragraphs=cleaned_paras,
                            prev_url=cached.prev_url,
                            next_url=cached.next_url,
                        )
                        self.storage.save_cached_chapter(updated_ch)
                        payload["chapter"] = self._format_chapter_payload(
                            updated_ch,
                            chapter_index=idx,
                            cached=True,
                        )
        return payload

    def import_local_novel(self, file_path: str | None = None) -> dict[str, Any]:
        """Import a local .txt or .epub novel file into SQLite bookshelf and cache."""
        chosen = (file_path or "").strip()
        if not chosen:
            if self._window is None:
                return {"ok": False, "error": "請提供本地檔案路徑。"}
            import webview

            selected = self._window.create_file_dialog(
                webview.OPEN_DIALOG,
                allow_multiple=False,
                file_types=("小說檔案 (*.txt;*.epub)", "所有檔案 (*.*)"),
            )
            if not selected:
                return {"ok": False, "cancelled": True, "error": ""}
            chosen = selected[0] if isinstance(selected, (list, tuple)) else str(selected)

        try:
            novel, contents = import_local_file(Path(chosen))
        except Exception as exc:
            return {"ok": False, "error": f"匯入失敗：{exc}"}

        entry = self.storage.upsert_novel(novel)
        for ch in contents:
            self.storage.save_cached_chapter(ch)
        res = self.open_book(entry.book_id)
        if res.get("ok"):
            res["disguise"] = self.storage.load_disguise_profile()
        return res

    def start_prefetch_batch(
        self,
        book_id: str,
        start_index: int = 0,
        count: int = 30,
    ) -> dict[str, Any]:
        """Pre-fetch up to `count` uncached chapters in a cancellable background thread."""
        entry = self.storage.get_book(book_id)
        if entry is None:
            return {"ok": False, "error": "找不到書籍資料。"}

        chapters = self.storage.get_chapters(book_id)
        if not chapters:
            return {"ok": False, "error": "此書沒有章節目錄。"}

        start = max(0, int(start_index))
        end = min(len(chapters), start + max(1, min(100, int(count))))
        targets = chapters[start:end]

        if entry.url.startswith((DEMO_NOVEL_URL, "local://")):
            with self._prefetch_lock:
                self._prefetch_state = {
                    "running": False,
                    "book_id": book_id,
                    "done": len(targets),
                    "total": len(targets),
                    "cached_skipped": len(targets),
                    "failed": 0,
                    "cancel": False,
                }
                return {"ok": True, **self._prefetch_state}

        with self._prefetch_lock:
            self._prefetch_state = {
                "running": True,
                "book_id": book_id,
                "done": 0,
                "total": len(targets),
                "cached_skipped": 0,
                "failed": 0,
                "cancel": False,
            }

        def _worker() -> None:
            for ch_info in targets:
                with self._prefetch_lock:
                    if self._prefetch_state["cancel"]:
                        break
                if self.storage.get_cached_chapter(ch_info.url) is not None:
                    with self._prefetch_lock:
                        self._prefetch_state["done"] += 1
                        self._prefetch_state["cached_skipped"] += 1
                    continue
                try:
                    self._fetch_chapter_sync(ch_info.url, force_refresh=False)
                    with self._prefetch_lock:
                        self._prefetch_state["done"] += 1
                except Exception:
                    with self._prefetch_lock:
                        self._prefetch_state["done"] += 1
                        self._prefetch_state["failed"] += 1
            with self._prefetch_lock:
                self._prefetch_state["running"] = False

        threading.Thread(target=_worker, daemon=True).start()
        return self.get_prefetch_status()

    def get_prefetch_status(self) -> dict[str, Any]:
        """Return current batch prefetch progress."""
        with self._prefetch_lock:
            return {"ok": True, **self._prefetch_state}

    def cancel_prefetch_batch(self) -> dict[str, Any]:
        """Cancel running batch prefetch."""
        with self._prefetch_lock:
            self._prefetch_state["cancel"] = True
            self._prefetch_state["running"] = False
            return {"ok": True, **self._prefetch_state}

    def check_bookshelf_updates(self) -> dict[str, Any]:
        """Check all saved web novels for new chapters and update TOC counts."""
        books = self.storage.list_books()
        updated: list[dict[str, Any]] = []
        errors: list[str] = []
        checked = 0

        async def _check_all() -> None:
            nonlocal checked
            async with self._make_client() as client:
                for b in books:
                    if b.url.startswith((DEMO_NOVEL_URL, "local://")):
                        continue
                    checked += 1
                    try:
                        adapter = self.registry.get_adapter(b.url)
                        novel = await adapter.fetch_novel(b.url, client)
                        new_total = len(novel.chapters)
                        if new_total > b.total_chapters:
                            self.storage.upsert_novel(novel)
                            updated.append(
                                {
                                    "book_id": b.book_id,
                                    "title": novel.title,
                                    "added": new_total - b.total_chapters,
                                    "total": new_total,
                                }
                            )
                    except (AntiBotError, ScraperError, Exception) as exc:
                        errors.append(f"{b.title}：{exc}")

        self._run_async(_check_all())
        return {
            "ok": True,
            "checked": checked,
            "updated": updated,
            "errors": errors,
            "books": self._list_books_payload(),
        }

    def search_in_book(self, book_id: str, keyword: str) -> dict[str, Any]:
        """Search cached chapter text inside a book."""
        if not book_id:
            return {"ok": False, "error": "請先開啟小說。"}
        kw = (keyword or "").strip()
        if not kw:
            return {"ok": True, "hits": [], "keyword": ""}
        hits = self.storage.search_cached_chapters(
            book_id,
            kw,
            zh_mode=self.settings.zh_convert,
            limit=30,
        )
        return {"ok": True, "hits": hits, "keyword": kw}

    def win_minimize(self) -> dict[str, Any]:
        """Minimize the desktop window."""
        if self._window is not None:
            self._window.minimize()
        return {"ok": True}

    def win_toggle_maximize(self) -> dict[str, Any]:
        """Toggle maximize / restore for the desktop window."""
        if self._window is not None:
            if self._is_maximized:
                self._window.restore()
                self._is_maximized = False
            else:
                self._window.maximize()
                self._is_maximized = True
        return {"ok": True, "maximized": self._is_maximized}

    def win_close(self) -> dict[str, Any]:
        """Close the desktop window."""
        if self._window is not None:
            self._window.destroy()
        return {"ok": True}

    def _get_hwnd(self) -> int | None:
        if self._window is None or not getattr(self._window, "native", None):
            return None
        handle = getattr(self._window.native, "Handle", None)
        if handle is None:
            return None
        try:
            return int(handle.ToInt64())
        except Exception:
            try:
                return int(handle.ToInt32())
            except Exception:
                return None

    def win_start_resize(self, edge: str) -> dict[str, Any]:
        """Start smooth Win32 8-direction drag resizing for frameless windows."""
        valid_edges = {"n", "s", "e", "w", "ne", "nw", "se", "sw"}
        if edge not in valid_edges or sys.platform != "win32":
            return {"ok": False}
        if self._is_maximized or self._resizing:
            return {"ok": False}
        hwnd = self._get_hwnd()
        if not hwnd:
            return {"ok": False}

        user32 = ctypes.windll.user32
        start_pt = wintypes.POINT()
        start_rect = wintypes.RECT()
        if not user32.GetCursorPos(ctypes.byref(start_pt)):
            return {"ok": False}
        if not user32.GetWindowRect(hwnd, ctypes.byref(start_rect)):
            return {"ok": False}

        try:
            dpi = user32.GetDpiForWindow(hwnd)
            scale = dpi / 96.0 if dpi > 0 else 1.0
        except Exception:
            scale = 1.0

        min_w = int(880 * scale)
        min_h = int(560 * scale)
        self._resizing = True

        def _worker() -> None:
            try:
                prev_rect = (start_rect.left, start_rect.top, start_rect.right, start_rect.bottom)
                cur = wintypes.POINT()
                deadline = time.monotonic() + 30.0
                while time.monotonic() < deadline:
                    if (user32.GetAsyncKeyState(0x01) & 0x8000) == 0:
                        break
                    if not user32.GetCursorPos(ctypes.byref(cur)):
                        break
                    dx = cur.x - start_pt.x
                    dy = cur.y - start_pt.y

                    left = start_rect.left
                    top = start_rect.top
                    right = start_rect.right
                    bottom = start_rect.bottom

                    if "w" in edge:
                        left = min(start_rect.left + dx, right - min_w)
                    if "e" in edge:
                        right = max(start_rect.right + dx, left + min_w)
                    if "n" in edge:
                        top = min(start_rect.top + dy, bottom - min_h)
                    if "s" in edge:
                        bottom = max(start_rect.bottom + dy, top + min_h)

                    new_rect = (left, top, right, bottom)
                    if new_rect != prev_rect:
                        user32.SetWindowPos(
                            hwnd,
                            0,
                            left,
                            top,
                            right - left,
                            bottom - top,
                            0x0014,
                        )
                        prev_rect = new_rect
                    time.sleep(0.008)
            finally:
                self._resizing = False

        threading.Thread(target=_worker, daemon=True).start()
        return {"ok": True}
