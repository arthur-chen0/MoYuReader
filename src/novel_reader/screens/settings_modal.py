"""Settings modal dialog for typography, theme, conversion, and boss mode."""

from __future__ import annotations

from dataclasses import replace

from textual.app import ComposeResult
from textual.binding import Binding
from textual.containers import Horizontal, Vertical
from textual.screen import ModalScreen
from textual.widgets import Button, Label, Select, Static

from novel_reader.models import BOSS_STYLES, THEMES, ZH_MODES, ReaderSettings


class SettingsModal(ModalScreen[ReaderSettings | None]):
    """Interactive modal for adjusting reader typography and preferences."""

    BINDINGS = [
        Binding("escape", "cancel", "取消"),
    ]

    def __init__(self, current: ReaderSettings) -> None:
        super().__init__()
        self._draft = replace(current)

    def compose(self) -> ComposeResult:
        with Vertical(classes="modal-box"):
            yield Static("閱讀與排版設定", classes="modal-title", markup=False)

            with Horizontal(classes="modal-row"):
                yield Label("版面寬度模式", classes="modal-label")
                yield Select(
                    [("自動滿版（填滿視窗）", True), ("固定欄寬", False)],
                    value=self._draft.full_width,
                    allow_blank=False,
                    id="sel-full-width",
                )

            with Horizontal(classes="modal-row"):
                yield Label("固定行寬（欄）", classes="modal-label")
                yield Button(" - ", id="btn-width-dec")
                yield Label(f"  {self._draft.line_width}  ", id="lbl-width-val")
                yield Button(" + ", id="btn-width-inc")

            with Horizontal(classes="modal-row"):
                yield Label("首行縮排（全形）", classes="modal-label")
                yield Select(
                    [("無縮排 (0)", 0), ("標準兩字 (2)", 2), ("寬鬆四字 (4)", 4)],
                    value=self._draft.indent_chars if self._draft.indent_chars in (0, 2, 4) else 2,
                    allow_blank=False,
                    id="sel-indent",
                )

            with Horizontal(classes="modal-row"):
                yield Label("段落間距（空行）", classes="modal-label")
                yield Select(
                    [("緊湊 (0)", 0), ("標準 (1)", 1), ("寬鬆 (2)", 2)],
                    value=self._draft.paragraph_spacing if self._draft.paragraph_spacing in (0, 1, 2) else 1,
                    allow_blank=False,
                    id="sel-spacing",
                )

            with Horizontal(classes="modal-row"):
                yield Label("配色主題", classes="modal-label")
                yield Select(
                    [(label, key) for key, label in THEMES.items()],
                    value=self._draft.theme,
                    allow_blank=False,
                    id="sel-theme",
                )

            with Horizontal(classes="modal-row"):
                yield Label("繁簡轉換", classes="modal-label")
                yield Select(
                    [(label, key) for key, label in ZH_MODES.items()],
                    value=self._draft.zh_convert,
                    allow_blank=False,
                    id="sel-zh",
                )

            with Horizontal(classes="modal-row"):
                yield Label("老闆鍵偽裝樣式", classes="modal-label")
                yield Select(
                    [(label, key) for key, label in BOSS_STYLES.items()],
                    value=self._draft.boss_mode_style,
                    allow_blank=False,
                    id="sel-boss",
                )

            with Horizontal(classes="modal-actions"):
                yield Button("取消 (Esc)", id="btn-cancel")
                yield Button("套用並儲存", variant="primary", id="btn-save")

    def on_button_pressed(self, event: Button.Pressed) -> None:
        bid = event.button.id
        if bid == "btn-width-dec":
            self._draft.full_width = False
            self._draft.line_width = max(36, self._draft.line_width - 4)
            self.query_one("#lbl-width-val", Label).update(f"  {self._draft.line_width}  ")
            self.query_one("#sel-full-width", Select).value = False
        elif bid == "btn-width-inc":
            self._draft.full_width = False
            self._draft.line_width = min(240, self._draft.line_width + 4)
            self.query_one("#lbl-width-val", Label).update(f"  {self._draft.line_width}  ")
            self.query_one("#sel-full-width", Select).value = False
        elif bid == "btn-cancel":
            self.dismiss(None)
        elif bid == "btn-save":
            self._collect_and_save()

    def _collect_and_save(self) -> None:
        full_width = self.query_one("#sel-full-width", Select).value
        indent = self.query_one("#sel-indent", Select).value
        spacing = self.query_one("#sel-spacing", Select).value
        theme = self.query_one("#sel-theme", Select).value
        zh = self.query_one("#sel-zh", Select).value
        boss = self.query_one("#sel-boss", Select).value

        result = ReaderSettings(
            line_width=self._draft.line_width,
            full_width=bool(full_width) if full_width is not Select.BLANK else self._draft.full_width,
            indent_chars=int(indent) if indent is not Select.BLANK else self._draft.indent_chars,
            paragraph_spacing=int(spacing) if spacing is not Select.BLANK else self._draft.paragraph_spacing,
            theme=str(theme) if theme is not Select.BLANK else self._draft.theme,
            zh_convert=str(zh) if zh is not Select.BLANK else self._draft.zh_convert,
            show_status_bar=self._draft.show_status_bar,
            boss_mode_style=str(boss) if boss is not Select.BLANK else self._draft.boss_mode_style,
            biquge_base_url=self._draft.biquge_base_url,
        )
        self.dismiss(result)

    def action_cancel(self) -> None:
        self.dismiss(None)
