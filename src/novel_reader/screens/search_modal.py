"""Search and direct-URL modal dialog."""

from __future__ import annotations

from dataclasses import dataclass

from textual import work
from textual.app import ComposeResult
from textual.binding import Binding
from textual.containers import Horizontal, Vertical
from textual.screen import ModalScreen
from textual.widgets import Button, DataTable, Input, Static

from novel_reader.models import SearchResult
from novel_reader.scrapers.base import HttpClient
from novel_reader.scrapers.registry import ScraperRegistry


@dataclass
class SearchAction:
    """Selection returned by SearchModal."""

    url: str
    title: str = ""


class SearchModal(ModalScreen[SearchAction | None]):
    """Modal allowing either keyword search across built-in sites or opening a URL directly."""

    BINDINGS = [
        Binding("escape", "cancel", "關閉"),
    ]

    def __init__(self, registry: ScraperRegistry, initial_query: str = "") -> None:
        super().__init__()
        self._registry = registry
        self._initial_query = initial_query
        self._results: list[SearchResult] = []

    def compose(self) -> ComposeResult:
        with Vertical(classes="modal-box"):
            yield Static(
                "搜尋小說或直接輸入網址（支援 稷下書院 novel543 / 小說狂人 / 筆趣閣 / 飄天文學 / 任意網址）",
                classes="modal-title",
                markup=False,
            )
            with Horizontal(classes="modal-row"):
                yield Input(
                    value=self._initial_query,
                    placeholder="輸入書名關鍵字，或貼上 http(s):// 小說目錄/章節網址...",
                    id="search-input",
                )
            with Horizontal(classes="modal-actions"):
                yield Button("搜尋 / 開啟 (Enter)", variant="primary", id="btn-do-search")
                yield Button("關閉 (Esc)", id="btn-search-close")
            yield Static("", id="search-status", markup=False)
            yield DataTable(id="search-results-table", cursor_type="row")

    def on_mount(self) -> None:
        table = self.query_one("#search-results-table", DataTable)
        table.add_columns("來源", "書名", "作者", "最新章節")
        inp = self.query_one("#search-input", Input)
        inp.focus()
        if self._initial_query.strip():
            self._handle_submit(self._initial_query.strip())

    def on_input_submitted(self, event: Input.Submitted) -> None:
        if event.input.id == "search-input":
            self._handle_submit(event.value.strip())

    def on_button_pressed(self, event: Button.Pressed) -> None:
        if event.button.id == "btn-search-close":
            self.action_cancel()
        elif event.button.id == "btn-do-search":
            val = self.query_one("#search-input", Input).value.strip()
            self._handle_submit(val)

    def _handle_submit(self, query: str) -> None:
        if not query:
            self.query_one("#search-status", Static).update("請輸入書名關鍵字或完整網址。")
            return
        if query.startswith(("http://", "https://")):
            self.dismiss(SearchAction(url=query))
            return
        self.query_one("#search-status", Static).update(f"正在搜尋「{query}」...")
        self._run_search(query)

    @work(exclusive=True)
    async def _run_search(self, keyword: str) -> None:
        async with HttpClient() as client:
            results, errors = await self._registry.search_all(keyword, client)

        self._results = results
        table = self.query_one("#search-results-table", DataTable)
        table.clear()
        for idx, item in enumerate(results):
            table.add_row(
                item.source,
                item.title,
                item.author,
                item.latest_chapter or "-",
                key=str(idx),
            )

        status_parts: list[str] = []
        if results:
            status_parts.append(f"找到 {len(results)} 筆結果（方向鍵選擇後按 Enter 閱讀）。")
            table.focus()
        else:
            status_parts.append("查無符合結果，可改試其他關鍵字或直接貼上小說網址。")
        if errors:
            status_parts.append("部分站點異常：\n" + "\n".join(f"• {err}" for err in errors))

        self.query_one("#search-status", Static).update("\n".join(status_parts))

    def on_data_table_row_selected(self, event: DataTable.RowSelected) -> None:
        if event.row_key.value is None:
            return
        try:
            idx = int(str(event.row_key.value))
        except ValueError:
            return
        if 0 <= idx < len(self._results):
            hit = self._results[idx]
            self.dismiss(SearchAction(url=hit.url, title=hit.title))

    def action_cancel(self) -> None:
        self.dismiss(None)
