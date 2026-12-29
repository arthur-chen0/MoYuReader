"""Data models and settings configuration for novel-reader."""

from __future__ import annotations

from dataclasses import dataclass, field, asdict
from typing import Any

THEMES: dict[str, str] = {
    "eyecare": "護眼綠",
    "dark": "夜間深色",
    "sepia": "暖羊皮紙",
    "light": "日間淺白",
    "minimal": "低調灰黑",
}

ZH_MODES: dict[str, str] = {
    "s2twp": "簡轉繁（台灣慣用）",
    "s2t": "簡轉繁（標準）",
    "t2s": "繁轉簡",
    "none": "保持原文",
}

BOSS_STYLES: dict[str, str] = {
    "pytest": "Pytest 測試紀錄",
    "build": "專案編譯日誌",
    "server": "API 伺服器日誌",
}


@dataclass
class SearchResult:
    """Single novel search hit from a site adapter."""

    title: str
    author: str
    url: str
    source: str
    latest_chapter: str = ""
    summary: str = ""


@dataclass
class ChapterInfo:
    """Entry in a novel's table of contents."""

    index: int
    title: str
    url: str


@dataclass
class ChapterContent:
    """Cleaned chapter text and navigation URLs."""

    title: str
    url: str
    paragraphs: list[str] = field(default_factory=list)
    prev_url: str | None = None
    next_url: str | None = None


@dataclass
class NovelInfo:
    """Complete novel metadata and table of contents."""

    title: str
    author: str
    url: str
    source: str
    chapters: list[ChapterInfo] = field(default_factory=list)
    summary: str = ""
    last_updated: str = ""


@dataclass
class BookshelfEntry:
    """Persisted novel record and reading progress."""

    book_id: str
    title: str
    author: str
    url: str
    source: str
    current_chapter_index: int = 0
    current_chapter_title: str = ""
    scroll_y: float = 0.0
    total_chapters: int = 0
    last_read_at: str = ""


DESKTOP_WIDTHS: tuple[str, ...] = ("claude", "full", "wide", "medium")
DESKTOP_FONTS: tuple[str, ...] = ("claude-sans", "claude-serif", "system")
CLAUDE_STYLES: tuple[str, ...] = ("rich", "light", "plain")
CLAUDE_STREAM_MODES: tuple[str, ...] = ("normal", "fast", "slow", "off")
DOWNLOAD_PACES: tuple[str, ...] = ("gentle", "ultra_slow", "normal")


@dataclass
class ReaderSettings:
    """User-configurable reader typography, theme, and behavior settings."""

    line_width: int = 68
    full_width: bool = True
    indent_chars: int = 2
    paragraph_spacing: int = 1
    theme: str = "eyecare"
    zh_convert: str = "s2twp"
    show_status_bar: bool = True
    boss_mode_style: str = "pytest"
    biquge_base_url: str = "https://www.bqgui.cc"
    font_size: int = 15
    line_height: float = 1.72
    desktop_width: str = "claude"
    desktop_indent: int = 0
    desktop_font: str = "claude-sans"
    claude_style: str = "rich"
    claude_stream: str = "normal"
    claude_think_sec: float = 5.0
    toc_disguise: bool = False
    disguise_prompt: bool = True
    disguise_input: bool = True
    seamless_next: bool = True
    download_pace: str = "gentle"
    left_sidebar_width: int = 268
    right_sidebar_width: int = 260

    def __post_init__(self) -> None:
        self.line_width = max(36, min(240, int(self.line_width)))
        self.full_width = bool(self.full_width)
        self.indent_chars = max(0, min(4, int(self.indent_chars)))
        self.paragraph_spacing = max(0, min(3, int(self.paragraph_spacing)))
        if self.theme not in THEMES:
            self.theme = "eyecare"
        if self.zh_convert not in ZH_MODES:
            self.zh_convert = "s2twp"
        if self.boss_mode_style not in BOSS_STYLES:
            self.boss_mode_style = "pytest"
        if not self.biquge_base_url or not isinstance(self.biquge_base_url, str):
            self.biquge_base_url = "https://www.bqgui.cc"
        else:
            self.biquge_base_url = self.biquge_base_url.rstrip("/")
        self.font_size = max(12, min(28, int(self.font_size)))
        self.line_height = round(max(1.3, min(2.5, float(self.line_height))), 2)
        if self.desktop_width not in DESKTOP_WIDTHS:
            self.desktop_width = "claude"
        self.desktop_indent = max(0, min(4, int(self.desktop_indent)))
        if self.desktop_font not in DESKTOP_FONTS:
            self.desktop_font = "claude-sans"
        if self.claude_style not in CLAUDE_STYLES:
            self.claude_style = "rich"
        if self.claude_stream not in CLAUDE_STREAM_MODES:
            self.claude_stream = "normal"
        self.claude_think_sec = round(max(0.0, min(30.0, float(self.claude_think_sec))), 1)
        self.toc_disguise = bool(self.toc_disguise)
        self.disguise_prompt = bool(self.disguise_prompt)
        self.disguise_input = bool(self.disguise_input)
        self.seamless_next = bool(self.seamless_next)
        if self.download_pace not in DOWNLOAD_PACES:
            self.download_pace = "gentle"
        self.left_sidebar_width = max(180, min(480, int(self.left_sidebar_width)))
        self.right_sidebar_width = max(180, min(480, int(self.right_sidebar_width)))

    def to_dict(self) -> dict[str, Any]:
        """Serialize settings to a plain JSON-friendly dictionary."""
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> ReaderSettings:
        """Create validated ReaderSettings from a dictionary, ignoring unknown keys."""
        if not isinstance(data, dict):
            return cls()
        known = {
            "line_width": data.get("line_width", 68),
            "full_width": bool(data.get("full_width", True)),
            "indent_chars": data.get("indent_chars", 2),
            "paragraph_spacing": data.get("paragraph_spacing", 1),
            "theme": data.get("theme", "eyecare"),
            "zh_convert": data.get("zh_convert", "s2twp"),
            "show_status_bar": bool(data.get("show_status_bar", True)),
            "boss_mode_style": data.get("boss_mode_style", "pytest"),
            "biquge_base_url": data.get("biquge_base_url", "https://www.bqgui.cc"),
            "font_size": data.get("font_size", 15),
            "line_height": data.get("line_height", 1.72),
            "desktop_width": data.get("desktop_width", "claude"),
            "desktop_indent": data.get("desktop_indent", 0),
            "desktop_font": data.get("desktop_font", "claude-sans"),
            "claude_style": data.get("claude_style", "rich"),
            "claude_stream": data.get("claude_stream", "normal"),
            "claude_think_sec": data.get("claude_think_sec", 5.0),
            "toc_disguise": bool(data.get("toc_disguise", False)),
            "disguise_prompt": bool(data.get("disguise_prompt", True)),
            "disguise_input": bool(data.get("disguise_input", True)),
            "seamless_next": bool(data.get("seamless_next", True)),
            "download_pace": data.get("download_pace", "gentle"),
            "left_sidebar_width": data.get("left_sidebar_width", 268),
            "right_sidebar_width": data.get("right_sidebar_width", 260),
        }
        for int_key, default_val in (
            ("line_width", 68),
            ("indent_chars", 2),
            ("paragraph_spacing", 1),
            ("font_size", 15),
            ("desktop_indent", 0),
            ("left_sidebar_width", 268),
            ("right_sidebar_width", 260),
        ):
            try:
                known[int_key] = int(known[int_key])
            except (TypeError, ValueError):
                known[int_key] = default_val
        try:
            known["line_height"] = float(known["line_height"])
        except (TypeError, ValueError):
            known["line_height"] = 1.72
        try:
            known["claude_think_sec"] = float(known["claude_think_sec"])
        except (TypeError, ValueError):
            known["claude_think_sec"] = 5.0
        return cls(**known)
