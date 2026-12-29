"""SQLite bookshelf, chapter cache, and JSON settings persistence."""

from __future__ import annotations

import hashlib
import json
import os
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from novel_reader.formatter import convert_chinese
from novel_reader.models import (
    BookshelfEntry,
    ChapterContent,
    ChapterInfo,
    NovelInfo,
    ReaderSettings,
)


def get_data_dir() -> Path:
    """Return and create the application data directory."""
    env_home = os.environ.get("NOVEL_READER_HOME")
    data_dir = Path(env_home) if env_home else Path.home() / ".novel-reader"
    data_dir.mkdir(parents=True, exist_ok=True)
    return data_dir


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class Storage:
    """Persistent storage for bookshelf, TOC, chapter cache, settings, and ad rules."""

    def __init__(self, data_dir: Path | None = None) -> None:
        self.data_dir = data_dir or get_data_dir()
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.db_path = self.data_dir / "library.db"
        self.settings_path = self.data_dir / "settings.json"
        self.ad_rules_path = self.data_dir / "ad_rules.txt"
        self.disguise_path = self.data_dir / "disguise.json"
        self.sync_config_path = self.data_dir / "sync.local.json"
        self._init_db()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path, timeout=10.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        return conn

    def _init_db(self) -> None:
        with self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS books (
                    book_id TEXT PRIMARY KEY,
                    title TEXT NOT NULL,
                    author TEXT NOT NULL DEFAULT '',
                    url TEXT UNIQUE NOT NULL,
                    source TEXT NOT NULL DEFAULT '',
                    summary TEXT NOT NULL DEFAULT '',
                    current_chapter_index INTEGER NOT NULL DEFAULT 0,
                    current_chapter_title TEXT NOT NULL DEFAULT '',
                    scroll_y REAL NOT NULL DEFAULT 0.0,
                    total_chapters INTEGER NOT NULL DEFAULT 0,
                    last_read_at TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL DEFAULT ''
                );

                CREATE TABLE IF NOT EXISTS chapters (
                    book_id TEXT NOT NULL,
                    chapter_index INTEGER NOT NULL,
                    title TEXT NOT NULL,
                    url TEXT NOT NULL,
                    PRIMARY KEY (book_id, chapter_index),
                    FOREIGN KEY (book_id) REFERENCES books(book_id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS chapter_cache (
                    url TEXT PRIMARY KEY,
                    title TEXT NOT NULL,
                    paragraphs_json TEXT NOT NULL,
                    prev_url TEXT,
                    next_url TEXT,
                    cached_at TEXT NOT NULL
                );
                """
            )

    @staticmethod
    def make_book_id(url: str) -> str:
        """Compute deterministic short book ID from normalized URL."""
        normalized = url.strip().rstrip("/")
        return hashlib.sha256(normalized.encode("utf-8")).hexdigest()[:12]

    def upsert_novel(self, novel: NovelInfo) -> BookshelfEntry:
        """Insert or update novel metadata and TOC while preserving reading progress."""
        book_id = self.make_book_id(novel.url)
        now = _utc_now_iso()
        total = len(novel.chapters)
        first_title = novel.chapters[0].title if novel.chapters else ""

        with self._connect() as conn:
            existing = conn.execute(
                "SELECT * FROM books WHERE book_id = ?",
                (book_id,),
            ).fetchone()

            if existing is None:
                conn.execute(
                    """
                    INSERT INTO books (
                        book_id, title, author, url, source, summary,
                        current_chapter_index, current_chapter_title, scroll_y,
                        total_chapters, last_read_at, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        book_id,
                        novel.title,
                        novel.author,
                        novel.url,
                        novel.source,
                        novel.summary,
                        0,
                        first_title,
                        0.0,
                        total,
                        now,
                        now,
                    ),
                )
            else:
                curr_idx = int(existing["current_chapter_index"])
                if total > 0 and curr_idx >= total:
                    curr_idx = total - 1
                curr_title = existing["current_chapter_title"] or (
                    novel.chapters[curr_idx].title if total > 0 else ""
                )
                conn.execute(
                    """
                    UPDATE books
                    SET title = ?, author = ?, source = ?, summary = ?,
                        current_chapter_index = ?, current_chapter_title = ?,
                        total_chapters = ?, last_read_at = ?
                    WHERE book_id = ?
                    """,
                    (
                        novel.title,
                        novel.author,
                        novel.source,
                        novel.summary,
                        curr_idx,
                        curr_title,
                        total,
                        now,
                        book_id,
                    ),
                )

            conn.execute("DELETE FROM chapters WHERE book_id = ?", (book_id,))
            if novel.chapters:
                conn.executemany(
                    "INSERT INTO chapters (book_id, chapter_index, title, url) VALUES (?, ?, ?, ?)",
                    [(book_id, ch.index, ch.title, ch.url) for ch in novel.chapters],
                )

            row = conn.execute("SELECT * FROM books WHERE book_id = ?", (book_id,)).fetchone()
        return self._row_to_entry(row)

    @staticmethod
    def _row_to_entry(row: sqlite3.Row) -> BookshelfEntry:
        return BookshelfEntry(
            book_id=row["book_id"],
            title=row["title"],
            author=row["author"],
            url=row["url"],
            source=row["source"],
            current_chapter_index=int(row["current_chapter_index"]),
            current_chapter_title=row["current_chapter_title"],
            scroll_y=float(row["scroll_y"]),
            total_chapters=int(row["total_chapters"]),
            last_read_at=row["last_read_at"],
        )

    def list_books(self) -> list[BookshelfEntry]:
        """Return all saved books ordered by most recently read."""
        with self._connect() as conn:
            rows = conn.execute("SELECT * FROM books ORDER BY last_read_at DESC, created_at DESC").fetchall()
        return [self._row_to_entry(r) for r in rows]

    def get_book(self, book_id: str) -> BookshelfEntry | None:
        """Fetch a single book entry by ID."""
        with self._connect() as conn:
            row = conn.execute("SELECT * FROM books WHERE book_id = ?", (book_id,)).fetchone()
        return self._row_to_entry(row) if row is not None else None

    def get_chapters(self, book_id: str) -> list[ChapterInfo]:
        """Return cached TOC chapters for a book."""
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT chapter_index, title, url FROM chapters WHERE book_id = ? ORDER BY chapter_index ASC",
                (book_id,),
            ).fetchall()
        return [
            ChapterInfo(index=int(r["chapter_index"]), title=r["title"], url=r["url"])
            for r in rows
        ]

    def update_progress(
        self,
        book_id: str,
        chapter_index: int,
        chapter_title: str,
        scroll_y: float = 0.0,
    ) -> None:
        """Persist current chapter index, title, scroll offset, and timestamp."""
        now = _utc_now_iso()
        with self._connect() as conn:
            conn.execute(
                """
                UPDATE books
                SET current_chapter_index = ?,
                    current_chapter_title = ?,
                    scroll_y = ?,
                    last_read_at = ?
                WHERE book_id = ?
                """,
                (chapter_index, chapter_title, float(scroll_y), now, book_id),
            )

    def delete_book(self, book_id: str) -> None:
        """Remove a book and its chapter list from the bookshelf."""
        with self._connect() as conn:
            conn.execute("DELETE FROM chapters WHERE book_id = ?", (book_id,))
            conn.execute("DELETE FROM books WHERE book_id = ?", (book_id,))

    def get_cached_chapter(self, url: str) -> ChapterContent | None:
        """Return cached chapter content if present."""
        with self._connect() as conn:
            row = conn.execute(
                "SELECT title, url, paragraphs_json, prev_url, next_url FROM chapter_cache WHERE url = ?",
                (url,),
            ).fetchone()
        if row is None:
            return None
        try:
            paragraphs = json.loads(row["paragraphs_json"])
            if not isinstance(paragraphs, list):
                paragraphs = []
        except json.JSONDecodeError:
            paragraphs = []
        return ChapterContent(
            title=row["title"],
            url=row["url"],
            paragraphs=[str(p) for p in paragraphs],
            prev_url=row["prev_url"],
            next_url=row["next_url"],
        )

    def save_cached_chapter(self, chapter: ChapterContent) -> None:
        """Store or overwrite cached chapter content."""
        now = _utc_now_iso()
        paragraphs_json = json.dumps(chapter.paragraphs, ensure_ascii=False)
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO chapter_cache (url, title, paragraphs_json, prev_url, next_url, cached_at)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(url) DO UPDATE SET
                    title = excluded.title,
                    paragraphs_json = excluded.paragraphs_json,
                    prev_url = excluded.prev_url,
                    next_url = excluded.next_url,
                    cached_at = excluded.cached_at
                """,
                (chapter.url, chapter.title, paragraphs_json, chapter.prev_url, chapter.next_url, now),
            )

    def delete_cached_chapter(self, url: str) -> None:
        """Evict a single URL from chapter cache."""
        with self._connect() as conn:
            conn.execute("DELETE FROM chapter_cache WHERE url = ?", (url,))

    def get_book_cache_stats(self, book_id: str) -> dict[str, int]:
        """Return total TOC chapter count and cached chapter count for a book."""
        with self._connect() as conn:
            total_row = conn.execute(
                "SELECT COUNT(*) AS cnt FROM chapters WHERE book_id = ?",
                (book_id,),
            ).fetchone()
            cached_row = conn.execute(
                """
                SELECT COUNT(*) AS cnt
                FROM chapters c
                JOIN chapter_cache cc ON c.url = cc.url
                WHERE c.book_id = ?
                """,
                (book_id,),
            ).fetchone()
        return {
            "total": int(total_row["cnt"]) if total_row else 0,
            "cached": int(cached_row["cnt"]) if cached_row else 0,
        }

    def search_cached_chapters(
        self,
        book_id: str,
        keyword: str,
        zh_mode: str = "none",
        limit: int = 30,
    ) -> list[dict[str, Any]]:
        """Search cached chapter text for a book across raw and converted Chinese variants."""
        kw = (keyword or "").strip()
        if not kw:
            return []
        kw_low = kw.lower()
        kw_alt = convert_chinese(kw, zh_mode).lower() if zh_mode != "none" else kw_low

        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT c.chapter_index, c.title, cc.paragraphs_json
                FROM chapters c
                JOIN chapter_cache cc ON c.url = cc.url
                WHERE c.book_id = ?
                ORDER BY c.chapter_index ASC
                """,
                (book_id,),
            ).fetchall()

        hits: list[dict[str, Any]] = []
        for row in rows:
            try:
                paragraphs = json.loads(row["paragraphs_json"])
            except json.JSONDecodeError:
                continue
            if not isinstance(paragraphs, list):
                continue

            title_str = str(row["title"])
            display_title = convert_chinese(title_str, zh_mode) if zh_mode != "none" else title_str
            for para in paragraphs:
                raw_para = str(para)
                disp_para = convert_chinese(raw_para, zh_mode) if zh_mode != "none" else raw_para
                pos = disp_para.lower().find(kw_low)
                if pos < 0 and kw_alt != kw_low:
                    pos = disp_para.lower().find(kw_alt)
                if pos < 0:
                    pos = raw_para.lower().find(kw_low)
                    target_text = raw_para
                else:
                    target_text = disp_para
                if pos >= 0:
                    start = max(0, pos - 18)
                    end = min(len(target_text), pos + len(kw) + 42)
                    snippet = ("…" if start > 0 else "") + target_text[start:end] + ("…" if end < len(target_text) else "")
                    hits.append(
                        {
                            "chapter_index": int(row["chapter_index"]),
                            "chapter_title": display_title,
                            "snippet": snippet,
                        }
                    )
                    break
            if len(hits) >= limit:
                break
        return hits

    def load_settings(self) -> ReaderSettings:
        """Load reader settings from settings.json, returning defaults on missing/corrupt file."""
        if not self.settings_path.exists():
            return ReaderSettings()
        try:
            raw = self.settings_path.read_text(encoding="utf-8")
            data = json.loads(raw)
            return ReaderSettings.from_dict(data)
        except (OSError, json.JSONDecodeError):
            return ReaderSettings()

    def save_settings(self, settings: ReaderSettings) -> None:
        """Persist reader settings to settings.json."""
        payload = json.dumps(settings.to_dict(), ensure_ascii=False, indent=2)
        self.settings_path.write_text(payload, encoding="utf-8")

    def load_custom_ad_rules(self) -> list[str]:
        """Load user-defined regex lines from ad_rules.txt."""
        if not self.ad_rules_path.exists():
            return []
        try:
            lines = self.ad_rules_path.read_text(encoding="utf-8").splitlines()
        except OSError:
            return []
        rules: list[str] = []
        for line in lines:
            stripped = line.strip()
            if stripped and not stripped.startswith("#"):
                rules.append(stripped)
        return rules

    def load_disguise_profile(self) -> dict[str, Any]:
        """Load optional local-only personal disguise profile from disguise.json."""
        if not self.disguise_path.exists():
            return {}
        try:
            raw = self.disguise_path.read_text(encoding="utf-8")
            data = json.loads(raw)
            return data if isinstance(data, dict) else {}
        except (OSError, json.JSONDecodeError):
            return {}

    def save_disguise_profile(self, profile: dict[str, Any]) -> None:
        """Persist local-only personal disguise profile to disguise.json."""
        payload = json.dumps(profile, ensure_ascii=False, indent=2)
        self.disguise_path.write_text(payload, encoding="utf-8")

    def load_sync_config(self) -> dict[str, Any]:
        """Load optional local-only sync configuration from sync.local.json."""
        if not self.sync_config_path.exists():
            return {}
        try:
            raw = self.sync_config_path.read_text(encoding="utf-8")
            data = json.loads(raw)
            return data if isinstance(data, dict) else {}
        except (OSError, json.JSONDecodeError):
            return {}

    def save_sync_config(self, data: dict[str, Any]) -> None:
        """Persist local-only sync configuration to sync.local.json."""
        payload = json.dumps(data, ensure_ascii=False, indent=2)
        self.sync_config_path.write_text(payload, encoding="utf-8")
