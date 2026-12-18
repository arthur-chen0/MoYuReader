"""Bookshelf modal dialog for managing saved novels and reading progress."""

from __future__ import annotations

from dataclasses import dataclass

from textual.app import ComposeResult
from textual.binding import Binding
from textual.containers import Horizontal, Vertical
from textual.screen import ModalScreen
from textual.widgets import Button, DataTable, Static

from novel_reader.models import BookshelfEntry


@dataclass
class BookshelfAction:
    """Result emitted by BookshelfModal."""

    action: str  # "open", "refresh", "search"
    book_id: str = ""


class BookshelfModal(ModalScreen[BookshelfAction | None]):
    """Modal table listing saved books and reading progress."""

    BINDINGS = [
        Binding("escape", "close", "關閉"),
        Binding("d", "delete_selected", "刪除"),
        Binding("u", "refresh_selected", "更新目錄"),
        Binding("s", "open_search", "搜尋"),
    ]

    def __init__(self, books: list[BookshelfEntry], on_delete=None) -> None:
        super().__init__()
        self._books = list(books)
        self._on_delete = on_delete

    def compose(self) -> ComposeResult:
        with Vertical(classes="modal-box"):
            yield Static("我的書架（Enter 閱讀 / d 刪除 / u 更新目錄 / s 搜尋）", classes="modal-title", markup=False)
            yield Static("", id="bookshelf-status", markup=False)
            yield DataTable(id="bookshelf-table", cursor_type="row")
            with Horizontal(classes="modal-actions"):
                yield Button("搜尋 / 開啟網址 (s)", id="btn-bs-search")
                yield Button("更新目錄 (u)", id="btn-bs-refresh")
                yield Button("刪除 (d)", variant="error", id="btn-bs-delete")
                yield Button("閱讀 (Enter)", variant="primary", id="btn-bs-open")
                yield Button("關閉 (Esc)", id="btn-bs-close")

    def on_mount(self) -> None:
        table = self.query_one("#bookshelf-table", DataTable)
        table.add_columns("書名", "作者", "目前章節", "進度", "來源")
        self._populate_table()
        table.focus()

    def _populate_table(self) -> None:
        table = self.query_one("#bookshelf-table", DataTable)
        table.clear()
        for book in self._books:
            total = max(1, book.total_chapters)
            progress = f"{book.current_chapter_index + 1}/{total}"
            table.add_row(
                book.title,
                book.author,
                book.current_chapter_title or "尚未開始",
                progress,
                book.source,
                key=book.book_id,
            )
        status = self.query_one("#bookshelf-status", Static)
        if not self._books:
            status.update("書架目前是空的，按 s 搜尋小說或貼上小說網址開始閱讀。")
        else:
            status.update(f"共收藏 {len(self._books)} 本小說。")

    def _selected_book_id(self) -> str | None:
        table = self.query_one("#bookshelf-table", DataTable)
        if not self._books or table.cursor_row < 0 or table.cursor_row >= len(self._books):
            return None
        return self._books[table.cursor_row].book_id

    def on_data_table_row_selected(self, event: DataTable.RowSelected) -> None:
        if event.row_key.value:
            self.dismiss(BookshelfAction(action="open", book_id=str(event.row_key.value)))

    def on_button_pressed(self, event: Button.Pressed) -> None:
        bid = event.button.id
        if bid == "btn-bs-close":
            self.action_close()
        elif bid == "btn-bs-search":
            self.action_open_search()
        elif bid == "btn-bs-open":
            book_id = self._selected_book_id()
            if book_id:
                self.dismiss(BookshelfAction(action="open", book_id=book_id))
        elif bid == "btn-bs-refresh":
            self.action_refresh_selected()
        elif bid == "btn-bs-delete":
            self.action_delete_selected()

    def action_close(self) -> None:
        self.dismiss(None)

    def action_open_search(self) -> None:
        self.dismiss(BookshelfAction(action="search"))

    def action_refresh_selected(self) -> None:
        book_id = self._selected_book_id()
        if book_id:
            self.dismiss(BookshelfAction(action="refresh", book_id=book_id))

    def action_delete_selected(self) -> None:
        book_id = self._selected_book_id()
        if not book_id:
            return
        if self._on_delete is not None:
            self._on_delete(book_id)
        self._books = [b for b in self._books if b.book_id != book_id]
        self._populate_table()
